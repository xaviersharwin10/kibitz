// Hosted runner: one container that runs the relayer's showcase loop,
// restarts it if it dies, and answers GET /health so a
// free web-service host (Render) sees traffic and an outside cron ping can
// keep it awake.
//
//   node deploy/worker.ts
//
// Secrets, each as an env var or as a secret file /etc/secrets/<NAME>
// (Render's secret files), never in the image:
//   KIBITZ_MNEMONIC_RELAYER    required
//   RELAYER_ARGS               default "--window 60"
//   PORT                       set by the host
//   KEEPALIVE                  "on": ping our own public URL (RENDER_EXTERNAL_URL)
//                              every 10 min, so the free tier never idles us out
//
// The key is imported into a fresh gnokey keybase on every boot under a
// random password, and the mnemonics are removed from the environment the
// children see. Nothing is written outside GNO_HOME and the app's log dirs.

import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, utimesSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = process.env;
const gnokey = env.GNOKEY_BIN ?? "gnokey";
const gnoHome = (env.GNO_HOME ??= "/tmp/gno");
const log = (...a: unknown[]) => console.log(new Date().toISOString(), "[worker]", ...a);

// ---- keys ------------------------------------------------------------------------

/** A secret from env or /etc/secrets/<name>, without surrounding quotes.
 *  A file may also be a KEY=value file: then its MNEMONIC= line is used. */
function secret(name: string): string | undefined {
  const file = join(env.SECRETS_DIR ?? "/etc/secrets", name);
  let v = env[name] ?? (existsSync(file) ? readFileSync(file, "utf8") : undefined);
  delete env[name];
  v = v?.match(/^MNEMONIC=(.*)$/m)?.[1] ?? v;
  // Pasted values often keep the quotes from a .env file.
  return v?.trim().replace(/^(["'])(.*)\1$/s, "$2").trim() || undefined;
}

const KEYS = [
  { name: "kibitz-relayer", secret: "KIBITZ_MNEMONIC_RELAYER", required: true },
];

const imported = new Set<string>();
for (const k of KEYS) {
  const mnemonic = secret(k.secret);
  if (!mnemonic) {
    if (k.required) throw new Error(`${k.secret} is not set`);
    log(`${k.secret} not set; skipping ${k.name}`);
    continue;
  }
  const pw = randomBytes(24).toString("base64url");
  env["KIBITZ_PW_" + k.name.replace(/[^A-Za-z0-9]/g, "_").toUpperCase()] = pw;
  execFileSync(gnokey, ["add", "--recover", "-insecure-password-stdin", "-force", "-quiet", "-home", gnoHome, k.name], {
    input: `${mnemonic}\n${pw}\n${pw}\n`,
    stdio: ["pipe", "ignore", "pipe"],
  });
  imported.add(k.name);
}
const addrs = execFileSync(gnokey, ["list", "-home", gnoHome], { encoding: "utf8" });
for (const name of imported) log(`key ${name}: ${addrs.match(new RegExp(`${name} \\(local\\) - addr: (g1[0-9a-z]+)`))?.[1]}`);

// ---- children --------------------------------------------------------------------

type Child = {
  name: string; args: string[]; proc?: ChildProcess; startedAt?: number;
  restarts: number; lastExit?: string; tail: string[];
};

const children: Child[] = [
  { name: "relayer", args: ["relayer/src/relayer.ts", "showcase", ...(env.RELAYER_ARGS ?? "--window 60").split(/\s+/).filter(Boolean)] },
].map((c) => ({ ...c, restarts: 0, tail: [] }));

let stopping = false;

function start(c: Child) {
  const p = spawn(process.execPath, c.args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  c.proc = p;
  c.startedAt = Date.now();
  const onData = (d: Buffer) => {
    for (const line of d.toString().split("\n")) {
      if (!line.trim()) continue;
      console.log(line.startsWith("20") ? line : `${new Date().toISOString()} [${c.name}] ${line}`);
      c.tail.push(line.slice(0, 300));
      if (c.tail.length > 8) c.tail.shift();
    }
  };
  p.stdout!.on("data", onData);
  p.stderr!.on("data", onData);
  p.on("exit", (code, sig) => {
    c.proc = undefined;
    c.lastExit = `${new Date().toISOString()} code=${code} signal=${sig}`;
    if (stopping) return;
    // Back off if it keeps dying right away (e.g. RPC down), reset after a good run.
    const ranMs = Date.now() - (c.startedAt ?? 0);
    if (ranMs > 10 * 60_000) c.restarts = 0;
    const wait = Math.min(300, 15 * 2 ** Math.min(c.restarts, 5));
    c.restarts++;
    log(`${c.name} exited (${c.lastExit}); restarting in ${wait}s`);
    setTimeout(() => start(c), wait * 1000);
  });
  log(`started ${c.name} (pid ${p.pid})`);
}

children.forEach(start);

// ---- health ----------------------------------------------------------------------

const bootedAt = Date.now();
// On demand (mainnet): the web app calls /wake while someone has the site
// open; the relayer follows live games only then (relayer/src/budget.ts).
// /status says whether it is following, asleep, or out of budget.
const stateDir = join(root, "relayer", "state");
const wakeFile = join(stateDir, "wake");
const cors = { "access-control-allow-origin": "*", "cache-control": "no-store", "content-type": "application/json" };
function status() {
  try {
    return JSON.parse(readFileSync(join(stateDir, "status.json"), "utf8"));
  } catch {
    return { state: "starting" };
  }
}
createServer((req, res) => {
  const path = (req.url ?? "/").split("?")[0];
  if (path === "/wake" || path === "/status") {
    if (path === "/wake") {
      try {
        mkdirSync(stateDir, { recursive: true });
        const now = new Date();
        closeSync(openSync(wakeFile, "a"));
        utimesSync(wakeFile, now, now);
      } catch (e) {
        log("wake:", (e as Error).message);
      }
    }
    res.writeHead(200, cors).end(JSON.stringify(status()));
    return;
  }
  if (path !== "/" && path !== "/health") {
    res.writeHead(404).end();
    return;
  }
  const body = {
    ok: true,
    network: env.KIBITZ_NETWORK ?? "local",
    uptimeSec: Math.round((Date.now() - bootedAt) / 1000),
    children: children.map((c) => ({
      name: c.name, running: !!c.proc, pid: c.proc?.pid ?? null, restarts: c.restarts,
      upSec: c.proc && c.startedAt ? Math.round((Date.now() - c.startedAt) / 1000) : 0,
      lastExit: c.lastExit ?? null, recent: c.tail.slice(-4),
    })),
  };
  res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body, null, 2));
}).listen(Number(env.PORT ?? 10000), () => log(`health on :${env.PORT ?? 10000}/health`));

// Render idles a free web service after 15 min without inbound traffic. A
// request to our own public URL goes out through Render's edge and back in,
// so it counts; GitHub's scheduled pings arrive hours apart, not every 10 min.
const selfUrl = env.RENDER_EXTERNAL_URL;
if (env.KEEPALIVE === "on" && selfUrl) {
  setInterval(() => {
    fetch(`${selfUrl}/health`, { signal: AbortSignal.timeout(30_000) })
      .catch((e) => log("keepalive:", (e as Error).message));
  }, 10 * 60_000);
  log(`keepalive: pinging ${selfUrl}/health every 10 min`);
}

function shutdown() {
  stopping = true;
  log("stopping");
  for (const c of children) c.proc?.kill("SIGTERM");
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
