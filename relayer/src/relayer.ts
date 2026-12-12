// Kibitz relayer.
//
//   node src/relayer.ts setup                      # admin: set relayer, register agents
//   node src/relayer.ts replay <file.pgn> [opts]   # play a captured game onto the chain
//   node src/relayer.ts live <lichessRoundId> [opts]
//   node src/relayer.ts resolve                    # settle markets whose dispute window passed
//
// Options: --game-id N (resume), --label "...", --start-ply 16, --window 60,
//          --scale 0.25 (replay speed), --min 0 (min replay delay, s), --max 150,
//          --book 2 (delay for opening plies), --movetime 1500 (Stockfish ms)
//
// Crash-safe: all progress lives on chain. On restart with --game-id the
// relayer reads the game's ply and open market from the realm and carries
// on; the realm itself refuses a ply twice, so a move is never double-reported.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { call, chainNow, listKeys, qjson, resolveGas, TxError } from "./chain.ts";
import { config } from "./config.ts";
import { Engine } from "./engine.ts";
import { LiveSource, ReplaySource, type MoveSource } from "./sources.ts";

const log = (...a: unknown[]) => console.log(new Date().toISOString(), "[relayer]", ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const here = dirname(fileURLToPath(import.meta.url));
const stateFile = join(here, "..", "state", `${config.network}.json`);

type GameView = {
  id: number; label: string; fen: string; ply: number; startPly: number; windowSec: number;
  status: string; result: string; openMarket: number; lastUci: string;
};
type MarketView = { id: number; closeAt: number; status: string; bettors: unknown[]; ply: number };

function parseArgs(argv: string[]) {
  const pos: string[] = [];
  const opt: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) opt[argv[i].slice(2)] = argv[++i] ?? "";
    else pos.push(argv[i]);
  }
  return { pos, opt };
}

function keyAddress(name: string): string {
  const out = listKeys();
  const m = out.match(new RegExp(`\\b${name} \\(local\\) - addr: (g1[0-9a-z]+)`));
  if (!m) throw new Error(`key ${name} not found in gnokey keybase`);
  return m[1];
}

function loadState(): Record<string, number> {
  return existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : {};
}
function saveState(s: Record<string, number>) {
  mkdirSync(dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, JSON.stringify(s, null, 2) + "\n");
}

// ---- setup ---------------------------------------------------------------

async function setup() {
  const p = await qjson<{ admin: string; relayer: string }>("ParamsJSON()");
  const deployer = keyAddress(config.keys.deployer);
  if (p.admin !== deployer) throw new Error(`realm admin is ${p.admin}, but ${config.keys.deployer} is ${deployer}`);
  const relayerAddr = keyAddress(config.keys.relayer);
  if (p.relayer !== relayerAddr) await call(config.keys.deployer, "SetRelayer", [relayerAddr]);
  const lb = await qjson<{ players: { addr: string; agent: boolean }[] }>("LeaderboardJSON()");
  const agents: [string, string][] = [
    [config.keys.agentSf, "Stockfish"],
    [config.keys.agentLlm, "Intuition"],
  ];
  for (const [key, name] of agents) {
    const addr = keyAddress(key);
    if (!lb.players.some((pl) => pl.addr === addr && pl.agent)) {
      await call(config.keys.deployer, "RegisterAgent", [addr, name]);
    }
  }
  if (process.env.KIBITZ_PARAMS) {
    // window,dispute,minBet,maxBet,bond,startPly,feeBps
    await call(config.keys.deployer, "SetParams", process.env.KIBITZ_PARAMS.split(",").map(Number));
  }
  log("setup done:", await qjson("ParamsJSON()"));
}

// ---- resolver --------------------------------------------------------------

let resolving = false;

/** Settles every market whose dispute window has passed. */
async function resolveDue(): Promise<number> {
  if (resolving) return 0;
  resolving = true;
  let n = 0;
  try {
    const ids = await qjson<number[]>("ResolvableJSON()");
    for (const id of ids) {
      const m = await qjson<MarketView>(`MarketJSON(${id})`);
      try {
        await call(config.keys.relayer, "Resolve", [id], { gas: resolveGas(m.bettors.length) });
        n++;
      } catch (e) {
        log(`resolve #${id} failed: ${(e as Error).message}`);
      }
    }
  } finally {
    resolving = false;
  }
  return n;
}

// ---- the game loop -----------------------------------------------------------

async function runGame(source: MoveSource, gameId: number, opts: { movetime: number; mode: "replay" | "live" }) {
  const engine = new Engine();
  const resolver = setInterval(() => void resolveDue().catch((e) => log("resolver:", e.message)), 15_000);
  try {
    for (;;) {
      const g = await qjson<GameView>(`GameJSON(${gameId})`);
      if (g.status !== "live") {
        log(`game #${gameId} is ${g.status} ${g.result}`);
        break;
      }
      const next = g.ply + 1;

      // 1. open the market for the next ply (top 3 Stockfish candidates)
      let market: MarketView | null = g.openMarket ? await qjson<MarketView>(`MarketJSON(${g.openMarket})`) : null;
      if (!market && next >= g.startPly) {
        const lines = await engine.analyse(g.fen, opts.movetime, 3);
        if (lines.length) {
          const id = await openMarket(g, next, lines.map((l) => l.uci), lines.map((l) => l.san));
          market = id ? await qjson<MarketView>(`MarketJSON(${id})`) : null;
          log(`ply ${next}: market #${id} [${lines.map((l) => `${l.san} ${(l.cp / 100).toFixed(2)}`).join(", ")}]`);
        }
      }

      // 2. wait for the real move
      const ply = await source.get(next);
      if (!ply) {
        const result = source.result();
        log(`source has no ply ${next}; ending game with ${result}`);
        await call(config.keys.relayer, "EndGame", [gameId, result === "*" ? "*" : result]);
        break;
      }

      // 3. replay never reports early: wait until betting has closed on chain.
      //    (Live reports as soon as the move is played; an early move voids the market.)
      if (market && opts.mode === "replay") {
        for (;;) {
          const now = await chainNow();
          if (now > market.closeAt) break;
          await sleep(Math.min(5000, (market.closeAt - now + 1) * 1000));
        }
      }

      // 4. report it
      try {
        await call(config.keys.relayer, "ReportMove", [gameId, next, ply.uci, ply.san]);
        log(`ply ${next}: reported ${ply.san} (${ply.uci})`);
      } catch (e) {
        if (e instanceof TxError && /expected ply/.test(e.reason)) {
          log(`ply ${next} already reported (resumed run), continuing`);
        } else {
          throw e;
        }
      }
    }
    // settle what is left: wait out the last dispute windows
    log("game over; settling remaining markets");
    const p = await qjson<{ disputeWindowSec: number }>("ParamsJSON()");
    const deadline = Date.now() + (p.disputeWindowSec + 120) * 1000;
    while (Date.now() < deadline && (await pendingMarkets(gameId)) > 0) {
      await resolveDue();
      await sleep(15_000);
    }
  } finally {
    clearInterval(resolver);
    engine.quit();
    source.close();
  }
}

async function openMarket(g: GameView, ply: number, ucis: string[], sans: string[]): Promise<number> {
  const res = await call(config.keys.relayer, "OpenMarket", [g.id, ply, g.fen, ucis.join(","), sans.join(",")]);
  return Number(res.data.match(/^(\d+)/)?.[1] ?? 0);
}

async function pendingMarkets(gameId: number): Promise<number> {
  const g = await qjson<{ markets: number[] }>(`GameJSON(${gameId})`);
  let n = 0;
  for (const id of g.markets.slice(-20)) {
    const m = await qjson<MarketView>(`MarketJSON(${id})`);
    if (m.status === "reported" || m.status === "disputed") n++;
  }
  return n;
}

async function ensureGame(label: string, mode: "live" | "replay", white: string, black: string, opt: Record<string, string>): Promise<number> {
  if (opt["game-id"]) return Number(opt["game-id"]);
  const state = loadState();
  const stateKey = `${mode}:${label}`;
  if (state[stateKey]) {
    // Only a realm answer ("kibitz: ...", e.g. unknown game) means start a new
    // game. A network failure must not: that would open a duplicate game.
    const g = await qjson<GameView>(`GameJSON(${state[stateKey]})`).catch((e: Error) => {
      if (/kibitz: /.test(e.message)) return null;
      throw e;
    });
    if (g && g.status === "live") {
      log(`resuming game #${g.id} (${label}) at ply ${g.ply}`);
      return g.id;
    }
  }
  const res = await call(config.keys.relayer, "CreateGame", [
    label, mode, white, black, Number(opt["start-ply"] ?? 0), Number(opt["window"] ?? 0),
  ]);
  const id = Number(res.data.match(/^(\d+)/)?.[1]);
  if (!id) throw new Error("CreateGame returned no id: " + res.data);
  state[stateKey] = id;
  saveState(state);
  log(`created game #${id}: ${label}`);
  return id;
}

// ---- main ------------------------------------------------------------------------

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { pos, opt } = parseArgs(rest);
  log(`network=${config.network} rpc=${config.rpc} realm=${config.realm}`);
  switch (cmd) {
    case "setup":
      return setup();
    case "resolve":
      for (;;) {
        await resolveDue();
        await sleep(15_000);
      }
    case "replay": {
      const file = pos[0];
      if (!file) throw new Error("usage: replay <file.pgn>");
      const startPly = Number(opt["start-ply"] ?? 16);
      const p = await qjson<{ betWindowSec: number }>("ParamsJSON()");
      const window = Number(opt["window"] ?? p.betWindowSec);
      const src = new ReplaySource(file, {
        scale: Number(opt["scale"] ?? 0.25),
        minSec: Number(opt["min"] ?? 0),
        maxSec: Number(opt["max"] ?? 150),
        bookSec: Number(opt["book"] ?? 2),
        marketFrom: startPly,
      });
      const label = opt["label"] ?? src.title;
      const gameId = await ensureGame(label, "replay", src.white, src.black, { ...opt, "start-ply": String(startPly), window: String(window) });
      log(`replaying ${src.length} plies into game #${gameId}, markets from ply ${startPly}, ${window}s windows`);
      return runGame(src, gameId, { movetime: Number(opt["movetime"] ?? 1500), mode: "replay" });
    }
    case "live": {
      const round = pos[0];
      if (!round) throw new Error("usage: live <lichessRoundId>");
      const src = new LiveSource(round);
      await sleep(5000); // let the first PGN arrive for player names
      const label = opt["label"] ?? src.title;
      const gameId = await ensureGame(label, "live", src.white, src.black, opt);
      return runGame(src, gameId, { movetime: Number(opt["movetime"] ?? 1500), mode: "live" });
    }
    default:
      console.log("usage: relayer.ts setup | replay <file.pgn> [--start-ply N --window S --scale X] | live <roundId> | resolve");
      process.exit(2);
  }
}

main().catch((e) => {
  log("fatal:", e.message ?? e);
  process.exit(1);
});
