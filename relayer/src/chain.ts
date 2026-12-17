// Talking to the realm: read-only queries over RPC (vm/qeval) and
// transactions signed with gnokey (shelled out, keys stay in gnokey's
// encrypted keybase). Transactions from the same key are serialized so
// account sequence numbers never collide; failures retry with backoff.

import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config, keyPassword } from "./config.ts";

const log = (...a: unknown[]) => console.log(new Date().toISOString(), "[chain]", ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Public testnet RPC nodes sometimes hang a request or drop it for a minute.
// Reads are idempotent, so every query gets a deadline and is retried with
// backoff; only an error raised by the realm itself is final.
const QUERY_TIMEOUT_MS = 15_000;
const QUERY_ATTEMPTS = 8;

// The node in use. Sticky: stay on a node while it works, move to the next
// in the list when it fails (network error, 5xx, timeout), wrap around.
let rpcIdx = 0;
export const rpc = () => config.rpcs[rpcIdx];
function failover(from: string, why: string) {
  // Several requests in flight fail together; only the first one moves on.
  if (config.rpcs.length < 2 || from !== rpc()) return;
  rpcIdx = (rpcIdx + 1) % config.rpcs.length;
  log(`RPC ${from} failing (${why.slice(0, 80)}); switching to ${rpc()}`);
}
// gnokey POSTs to the URL as given; nodes behind a path prefix redirect
// without the trailing slash, which breaks the POST.
const gnokeyRemote = (u: string) => (new URL(u).pathname.length > 1 ? u + "/" : u);
const NETWORK_ERR = /unable to (call|send|unmarshal)|deadline exceeded|timeout|timed out|connection|EOF|HTTP 5\d\d|Bad Gateway|no such host|tls/i;

async function abciQuery(path: string, data: string): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const node = rpc();
    try {
      return await abciQueryOnce(node, path, data);
    } catch (e) {
      const msg = (e as Error).message;
      if (/kibitz: /.test(msg) || attempt >= QUERY_ATTEMPTS) throw e;
      failover(node, msg);
      const wait = Math.min(1000 * 2 ** (attempt - 1), 15_000);
      log(`query ${path} failed (${msg.slice(0, 120)}); retry ${attempt}/${QUERY_ATTEMPTS - 1} in ${wait}ms`);
      await sleep(wait);
    }
  }
}

async function abciQueryOnce(node: string, path: string, data: string): Promise<string> {
  const url = `${node}/abci_query?path=${encodeURIComponent(JSON.stringify(path))}&data=${encodeURIComponent(Buffer.from(data).toString("base64"))}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(QUERY_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`abci_query ${path}: HTTP ${res.status}`);
  const body = (await res.json()) as any;
  if (body.error) throw new Error(`abci_query ${path}: ${JSON.stringify(body.error)}`);
  const r = body.result.response.ResponseBase;
  if (r.Error) throw new Error(`abci_query ${path}: ${(r.Log || JSON.stringify(r.Error)).split("\n")[0]}`);
  return Buffer.from(r.Data ?? "", "base64").toString("utf8");
}

/** Evaluates an expression in the realm, e.g. qeval("GameJSON(1)"), returning the raw string result. */
export async function qeval(expr: string): Promise<string> {
  const out = await abciQuery("vm/qeval", `${config.realm}.${expr}`);
  // qeval formats results as ("...go-quoted..." string)
  const m = out.match(/^\("((?:[^"\\]|\\.)*)" string\)/s);
  if (!m) throw new Error(`qeval ${expr}: unexpected result ${out.slice(0, 200)}`);
  return JSON.parse(`"${m[1]}"`);
}

/** qeval for the realm's *JSON() views. */
export async function qjson<T = any>(expr: string): Promise<T> {
  return JSON.parse(await qeval(expr)) as T;
}

export async function render(path: string): Promise<string> {
  return abciQuery("vm/qrender", `${config.realm}:${path}`);
}

export async function balance(addr: string): Promise<bigint> {
  const out = await abciQuery("bank/balances/" + addr, "");
  const m = JSON.parse(out || '""').match(/(\d+)ugnot/);
  return m ? BigInt(m[1]) : 0n;
}

export type TxResult = { ok: true; gasUsed: number; storageFee: number; data: string; hash: string };

// Gas budgets per function. The fee is gasWanted at the network minimum
// price, so tight budgets keep the relayer cheap.
// Gas limits ~1.5-2x what each call was measured to use. The whole offered
// fee (gas-wanted / 1000 ugnot) is charged whatever is used, so generous
// limits cost real GNOT on every move. gnokey simulates before it
// broadcasts, so a call that would run out fails for free and is retried
// with double the gas (see callNow).
const GAS: Record<string, number> = {
  CreateGame: 22_000_000, // median 18.9M, max 21.4M
  OpenMarket: 22_000_000, // median 19.5M, p99 21.2M (Onyx, 579 calls)
  ReportMove: 22_000_000, // median 19.1M, p90 20.9M (Onyx, 900 calls); ~10% retry at 44M
  EndGame: 19_000_000, // median 13.7M, max 17.4M
  Prune: 25_000_000, // ~11M for one market
  Bet: 20_000_000, // ~12M
  Claim: 20_000_000,
  SetName: 15_000_000,
  SetRelayer: 20_000_000,
  SetParams: 20_000_000,
  SetPaused: 20_000_000,
  VoidMarket: 40_000_000,
  DecideDispute: 30_000_000,
  Dispute: 30_000_000,
};

/** Resolve settles every bettor in one loop: budget grows with bettor count. */
export function resolveGas(bettors: number): number {
  return 15_000_000 + bettors * 2_000_000; // ~14M for two
}

/** Payout sends one bank transfer per bettor paid. */
export function payoutGas(bettors: number): number {
  return 12_000_000 + bettors * 1_500_000; // ~8M for one
}

const queues = new Map<string, Promise<unknown>>();

/** Calls a realm function as keyName. Serialized per key, retried on transient errors. */
export function call(
  keyName: string,
  func: string,
  args: (string | number | boolean)[],
  opts: { send?: string; gas?: number; retries?: number } = {},
): Promise<TxResult> {
  const prev = queues.get(keyName) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(() => callNow(keyName, func, args, opts));
  queues.set(keyName, next);
  return next;
}

// Errors that will not go away on retry: the realm rejected the call.
// ("invalid sequence" is deliberately not here: it is transient.)
const KEYBASE_LOCKED = /error initializing DB: resource temporarily unavailable/;
const PERMANENT = /kibitz: |insufficient funds|unauthorized|does not exist/i;
const OUT_OF_GAS = /out of gas/i;

async function callNow(
  keyName: string,
  func: string,
  args: (string | number | boolean)[],
  opts: { send?: string; gas?: number; retries?: number },
): Promise<TxResult> {
  let gas = opts.gas ?? GAS[func] ?? 50_000_000;
  const fee = () => `${Math.ceil((gas / 1000) * config.gasPricePer1000)}ugnot`;
  const argv = [
    "maketx", "call",
    "-pkgpath", config.realm,
    "-func", func,
    ...args.flatMap((a) => ["-args", String(a)]),
    "-gas-fee", fee(),
    "-gas-wanted", String(gas),
    "-max-deposit", config.maxDeposit,
    "-chainid", config.chainId,
    "-remote", "", // filled per attempt: the node may change between tries
    "-home", config.gnoHome,
    "-insecure-password-stdin",
    ...(opts.send ? ["-send", opts.send] : []),
    keyName,
  ];
  const retries = opts.retries ?? 4;
  const remoteAt = argv.indexOf("-remote") + 1;
  for (let attempt = 0; ; attempt++) {
    const node = rpc();
    argv[remoteAt] = gnokeyRemote(node);
    let { code, out } = await run(config.gnokey, argv, keyPassword(keyName) + "\n");
    // gnokey's keybase is a single-process LevelDB: when two gnokey
    // processes sign at the same moment one of them fails to open it. That
    // happens before anything is signed or sent, so just try again.
    for (let i = 0; i < 40 && KEYBASE_LOCKED.test(out); i++) {
      await sleep(250 + Math.random() * 750);
      ({ code, out } = await run(config.gnokey, argv, keyPassword(keyName) + "\n"));
    }
    if (code === 0 && /OK!/.test(out)) {
      const num = (re: RegExp) => Number(out.match(re)?.[1] ?? 0);
      const res: TxResult = {
        ok: true,
        gasUsed: num(/GAS USED:\s+(\d+)/),
        // negative when the call freed storage (the deposit came back)
        storageFee: num(/STORAGE FEE:\s+(\d+)ugnot/) - num(/STORAGE REFUND:\s+(\d+)ugnot/),
        data: out.match(/^\(([^\n]*)\)\s*$/m)?.[1] ?? "",
        hash: out.match(/TX HASH:\s+(\S+)/)?.[1] ?? "",
      };
      log(`${keyName} ${func}(${args.join(", ")}) ok gas=${res.gasUsed} storage=${res.storageFee}ugnot`);
      return res;
    }
    const msg = extractError(out);
    if (OUT_OF_GAS.test(msg) && gas < 400_000_000) {
      // Caught by gnokey's simulation, so no fee was paid: try again with more.
      gas *= 2;
      argv[argv.indexOf("-gas-wanted") + 1] = String(gas);
      argv[argv.indexOf("-gas-fee") + 1] = fee();
      log(`${keyName} ${func} needs more gas; retrying with ${gas}`);
      continue;
    }
    if (PERMANENT.test(msg) || attempt >= retries) {
      throw new TxError(func, msg);
    }
    if (NETWORK_ERR.test(msg)) failover(node, msg);
    const wait = 1500 * 2 ** attempt;
    log(`${keyName} ${func} failed (${msg}); retry ${attempt + 1}/${retries} in ${wait}ms`);
    await sleep(wait);
  }
}

/**
 * Several calls to one realm function in a single transaction, e.g. the
 * moves of a live game the relayer joined late. Each message is still an
 * ordinary direct call that the realm checks on its own; the transaction is
 * atomic, so either every call lands or none does. Shares the per-key queue
 * with call(), so sequence numbers never collide.
 */
export function callBatch(keyName: string, func: string, argsList: (string | number | boolean)[][], gasEach = GAS[func] ?? 50_000_000): Promise<TxResult> {
  const prev = queues.get(keyName) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(() => callBatchNow(keyName, func, argsList, gasEach));
  queues.set(keyName, next);
  return next;
}

const addrCache = new Map<string, string>();
function keyAddr(name: string): string {
  if (!addrCache.has(name)) {
    const m = listKeys().match(new RegExp(`\\d+\\. ${name} \\([^)]*\\) - addr: (g1[0-9a-z]+)`));
    if (!m) throw new Error(`key ${name} not found in gnokey`);
    addrCache.set(name, m[1]);
  }
  return addrCache.get(name)!;
}

async function callBatchNow(keyName: string, func: string, argsList: (string | number | boolean)[][], gasEach: number): Promise<TxResult> {
  const caller = keyAddr(keyName);
  const gas = gasEach * argsList.length;
  const tx = {
    msg: argsList.map((args) => ({
      "@type": "/vm.m_call", caller, send: "", max_deposit: config.maxDeposit,
      pkg_path: config.realm, func, args: args.map(String),
    })),
    fee: { gas_wanted: String(gas), gas_fee: `${Math.ceil((gas / 1000) * config.gasPricePer1000)}ugnot` },
    signatures: null,
    memo: "",
  };
  const dir = mkdtempSync(join(tmpdir(), "kibitz-tx-"));
  const file = join(dir, "tx.json");
  try {
    for (let attempt = 0; ; attempt++) {
      const node = rpc();
      let msg: string;
      try {
        const acc = JSON.parse(await abciQuery("auth/accounts/" + caller, "")).BaseAccount;
        writeFileSync(file, JSON.stringify(tx));
        let r = await run(config.gnokey, ["sign", "-tx-path", file, "-chainid", config.chainId, "-account-number", acc.account_number,
          "-account-sequence", acc.sequence, "-home", config.gnoHome, "-insecure-password-stdin", keyName], keyPassword(keyName) + "\n");
        for (let i = 0; i < 40 && KEYBASE_LOCKED.test(r.out); i++) {
          await sleep(250 + Math.random() * 750);
          r = await run(config.gnokey, ["sign", "-tx-path", file, "-chainid", config.chainId, "-account-number", acc.account_number,
            "-account-sequence", acc.sequence, "-home", config.gnoHome, "-insecure-password-stdin", keyName], keyPassword(keyName) + "\n");
        }
        if (r.code !== 0) throw new Error(extractError(r.out));
        const b = await run(config.gnokey, ["broadcast", file, "-remote", gnokeyRemote(node)], "");
        if (b.code === 0 && /TX HASH:\s+\S+/.test(b.out) && !/--= Error =--/.test(b.out)) {
          const num = (re: RegExp) => Number(b.out.match(re)?.[1] ?? 0);
          const res: TxResult = { ok: true, gasUsed: num(/GAS USED:\s+(\d+)/), storageFee: num(/STORAGE FEE:\s+(\d+)ugnot/), data: "", hash: b.out.match(/TX HASH:\s+(\S+)/)?.[1] ?? "" };
          log(`${keyName} ${func} x${argsList.length} (${argsList[0].join(", ")} .. ply ${argsList[argsList.length - 1][1]}) ok gas=${res.gasUsed}`);
          return res;
        }
        msg = extractError(b.out);
      } catch (e) {
        msg = (e as Error).message;
      }
      if (PERMANENT.test(msg) || attempt >= 4) throw new TxError(func, msg);
      if (NETWORK_ERR.test(msg)) failover(node, msg);
      const wait = 1500 * 2 ** attempt;
      log(`${keyName} ${func} x${argsList.length} failed (${msg}); retry ${attempt + 1}/4 in ${wait}ms`);
      await sleep(wait);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export class TxError extends Error {
  func: string;
  reason: string;
  constructor(func: string, reason: string) {
    super(`${func}: ${reason}`);
    this.func = func;
    this.reason = reason;
  }
}

function extractError(out: string): string {
  const realm = out.match(/kibitz: [^\n"]*/);
  if (realm) return realm[0];
  // gnokey prints "--= Error =--" then "Data: <the actual reason>".
  const data = out.match(/^Data:\s*(.+)$/m)?.[1];
  if (data) return data.trim().slice(0, 300);
  const line = out.split("\n").find((l) => /error|panic|Error/.test(l) && !/--= ?\/?Error/.test(l));
  return (line ?? out.trim().split("\n").pop() ?? "unknown error").trim().slice(0, 300);
}

function run(bin: string, argv: string[], stdin: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const p = spawn(bin, argv, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => resolve({ code: code ?? 1, out }));
    p.on("error", (e) => resolve({ code: 1, out: String(e) }));
    p.stdin.end(stdin);
  });
}

/** Chain time (last block), in unix seconds. */
export async function chainNow(): Promise<number> {
  return (await qjson<{ now: number }>("ParamsJSON()")).now;
}

/** Output of `gnokey list`, retrying while another process holds the keybase lock. */
export function listKeys(): string {
  for (let i = 0; ; i++) {
    try {
      return execFileSync(config.gnokey, ["list", "-home", config.gnoHome], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      if (i >= 40 || !KEYBASE_LOCKED.test(String((e as { stderr?: string }).stderr ?? e))) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250 + Math.random() * 750);
    }
  }
}
