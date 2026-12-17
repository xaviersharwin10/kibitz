// Kibitz relayer.
//
//   node src/relayer.ts setup                      # admin: point the realm at the relayer key
//   node src/relayer.ts replay <file.pgn> [opts]   # play a captured game onto the chain
//   node src/relayer.ts live <lichessRoundId> [--board <lichessGameId>] [opts]
//   node src/relayer.ts resolve                    # settle markets whose dispute window passed
//   node src/relayer.ts showcase [opts]            # the featured playlist, one game at a time, forever,
//                                                  # plus each scheduled real game while it is played
//                                                  # (--live off for replays only,
//                                                  #  --replays off for live games only)
//
// Options: --game-id N (resume), --label "...", --start-ply 16, --window 60,
//          --scale 0.25 (replay speed), --min 0 (min replay delay, s), --max 150,
//          --book 2 (delay for opening plies), --movetime 1500 (Stockfish ms),
//          --live off (showcase without real games), --live-start-ply N,
//          --replays off (live games only, for mainnet), --min-balance 8 (GNOT:
//          start no new live game below it),
//          --on-demand on (follow live games only while the site is open: see
//          budget.ts) --idle 600 (s without a visitor before it sleeps),
//          --budget-per-day 0.7 --budget-initial 2 --budget-start ISO
//          --budget-from G --overdraft 1 --hard-floor 0.5 (GNOT; rolling budget)
//
// Crash-safe: all progress lives on chain. On restart with --game-id the
// relayer reads the game's ply and open market from the realm and carries
// on; the realm itself refuses a ply twice, so a move is never double-reported.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { balance, call, callBatch, chainNow, listKeys, payoutGas, qjson, resolveGas, TxError } from "./chain.ts";
import { config } from "./config.ts";
import { Engine } from "./engine.ts";
import { budgetAt, budgetOpts, gnotStr, sinceWake, writeStatus, type BudgetOpts, type Status } from "./budget.ts";
import { LiveSource, ReplaySource, type MoveSource } from "./sources.ts";
import { fetchSchedule, sameLabel, type Match } from "../../web/src/lib/schedule.ts";

const log = (...a: unknown[]) => console.log(new Date().toISOString(), "[relayer]", ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const here = dirname(fileURLToPath(import.meta.url));
const stateFile = join(here, "..", "state", `${config.network}.json`);

type GameView = {
  id: number; label: string; mode: string; fen: string; ply: number; startPly: number; windowSec: number;
  status: string; result: string; openMarket: number; lastUci: string;
};
type MarketView = { id: number; closeAt: number; status: string; bettors: { payout: number; claimed: boolean }[]; ply: number };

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

/** The 50 newest games on chain, newest first. The chain, not the state
 *  file, is the source of truth: a hosted relayer starts each boot with an
 *  empty disk and must find its place again from the realm alone. */
const recentGames = () => qjson<GameView[]>("GamesJSON(50)");

// ---- setup ---------------------------------------------------------------

async function setup() {
  const p = await qjson<{ admin: string; relayer: string }>("ParamsJSON()");
  const deployer = keyAddress(config.keys.deployer);
  if (p.admin !== deployer) throw new Error(`realm admin is ${p.admin}, but ${config.keys.deployer} is ${deployer}`);
  const relayerAddr = keyAddress(config.keys.relayer);
  if (p.relayer !== relayerAddr) await call(config.keys.deployer, "SetRelayer", [relayerAddr]);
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
    // Pay winners (and refunds) straight to their wallets, so nobody has
    // to come back and claim. Claim stays as the fallback.
    let paidAny = false;
    for (const id of await qjson<number[]>("UnpaidJSON()")) {
      try {
        for (;;) {
          const owed = (await qjson<MarketView>(`MarketJSON(${id})`)).bettors.filter((b) => b.payout > 0 && !b.claimed).length;
          const r = await call(config.keys.relayer, "Payout", [id, PAYOUT_BATCH], { gas: payoutGas(Math.min(PAYOUT_BATCH, Math.max(1, owed))) });
          const paid = Number(r.data.match(/^(\d+)/)?.[1] ?? 0);
          if (paid) log(`paid out market #${id} to ${paid} bettor(s)`);
          if (paid) paidAny = true;
          if (paid < PAYOUT_BATCH) break;
        }
      } catch (e) {
        log(`payout #${id} failed: ${(e as Error).message}`);
      }
    }
    // Delete settled, fully paid markets: their storage deposit comes back
    // to the relayer, and their history stays in the game record. (OpenMarket
    // prunes a few as well; this catches up when a game has ended.)
    if (paidAny) {
      try {
        const r = await call(config.keys.relayer, "Prune", [20], { gas: 40_000_000 });
        const n = Number(r.data.match(/^(\d+)/)?.[1] ?? 0);
        if (n) log(`pruned ${n} settled market(s); storage deposit back: ${Math.max(0, -r.storageFee)}ugnot`);
      } catch (e) {
        log(`prune failed: ${(e as Error).message}`);
      }
    }
  } finally {
    resolving = false;
  }
  return n;
}

const PAYOUT_BATCH = 25;

// ---- the game loop -----------------------------------------------------------

// Catch-up batches: a block allows 3B gas. Inside a batch a ReportMove
// measured ~7.5M gas (the realm is loaded once per tx), and the whole
// offered fee is charged, so budget 12M each; a batch that runs out falls
// back to one move at a time, which retries with more gas.
const CATCHUP_BATCH = 16;
const CATCHUP_GAS = 12_000_000; // per message

async function runGame(source: MoveSource, gameId: number, opts: {
  movetime: number; mode: "replay" | "live"; settle?: boolean;
  /** On demand: checked before each step; false pauses (the game stays live on chain). */
  keepGoing?: () => Promise<boolean>;
}) {
  const engine = new Engine();
  const resolver = setInterval(() => void resolveDue().catch((e) => log("resolver:", e.message)), 15_000);
  try {
    for (;;) {
      if (opts.keepGoing && !(await opts.keepGoing())) {
        log(`game #${gameId}: pausing (no visitors, or budget spent); the next wake catches up`);
        return;
      }
      const g = await qjson<GameView>(`GameJSON(${gameId})`);
      if (g.status !== "live") {
        log(`game #${gameId} is ${g.status} ${g.result}`);
        break;
      }
      const next = g.ply + 1;

      // 0. a live game joined late: the realm checks every move from the start
      //    position, so send the moves already on the board, many per
      //    transaction, until it has caught up with the real board.
      if (opts.mode === "live" && !g.openMarket && source.played?.(next + 1)) {
        const batch: (string | number)[][] = [];
        for (let n = next; batch.length < CATCHUP_BATCH && source.played(n); n++) {
          const p = await source.get(n);
          if (!p) break;
          batch.push([gameId, n, p.uci, p.san, p.seenAt ?? 0]);
        }
        if (batch.length > 1) {
          try {
            await callBatch(config.keys.relayer, "ReportMove", batch, CATCHUP_GAS);
            log(`catching up: reported plies ${next}..${next + batch.length - 1} in one tx`);
            continue;
          } catch (e) {
            log(`catch-up batch failed (${(e as Error).message}); one move at a time instead`);
          }
        }
      }

      // 1. open the market for the next ply (top 3 Stockfish candidates)
      let market: MarketView | null = g.openMarket ? await qjson<MarketView>(`MarketJSON(${g.openMarket})`) : null;
      // (A replay knows when it has run out: no market for a move that never comes.
      // A live game joined late skips markets for moves already on the board.)
      if (!market && next >= g.startPly && (source.has?.(next) ?? true) && !source.played?.(next)) {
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
        // Live sends when the move appeared on the feed; replay sends 0 ("now"),
        // since a replay's moves are public history anyway.
        await call(config.keys.relayer, "ReportMove", [gameId, next, ply.uci, ply.san, ply.seenAt ?? 0]);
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
    // (the showcase skips this: its own resolver keeps running between games)
    if (opts.settle === false) return;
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
  const onChain = (await recentGames()).find((g) => sameLabel(g.label, label) && g.mode === mode && g.status === "live");
  if (onChain) {
    state[stateKey] = onChain.id;
    saveState(state);
    log(`resuming game #${onChain.id} (${label}) at ply ${onChain.ply}, found on chain`);
    return onChain.id;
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

// ---- showcase -------------------------------------------------------------------
//
// A handful of famous games on one board, one at a time, like a TV channel.
// With few visitors, one shared market is worth far more than many empty
// ones (a parimutuel pool with a single bettor just refunds), so the app
// never offers a catalogue: everyone lands on the same game and move.

type ShowcaseGame = { label: string; pgn: string; white: string; black: string; plies: number; startPly: number };
type Showcase = { intermissionSec: number; games: ShowcaseGame[] };

const repoRoot = join(here, "..", "..");
const showcaseFile = join(repoRoot, "web", "src", "lib", "showcase.json");

async function showcase(opt: Record<string, string>) {
  const list = JSON.parse(readFileSync(showcaseFile, "utf8")) as Showcase;
  if (!list.games.length) throw new Error("showcase.json has no games");
  const p = await qjson<{ betWindowSec: number }>("ParamsJSON()");
  const window = Number(opt["window"] ?? p.betWindowSec);
  const intermission = Number(opt["intermission"] ?? list.intermissionSec);

  // Resume from the chain: the newest playlist game decides where we are.
  // Still live: carry on with it. Finished: the one after it is next.
  let i = 0;
  if (opt["from"] !== undefined) i = Number(opt["from"]);
  else {
    const labels = list.games.map((g) => g.label);
    const last = (await recentGames()).find((g) => labels.includes(g.label));
    if (last) i = labels.indexOf(last.label) + (last.status === "live" ? 0 : 1);
  }

  if (opt["live"] !== "off") {
    void liveDirector({
      window, movetime: Number(opt["movetime"] ?? 1500),
      startPly: opt["live-start-ply"] ? Number(opt["live-start-ply"]) : undefined,
      minBalance: BigInt(Math.round(Number(opt["min-balance"] ?? 0) * 1e6)),
      idleSec: opt["on-demand"] !== undefined ? Number(opt["idle"] ?? 600) : undefined,
      budget: budgetOpts(opt, await balance(keyAddress(config.keys.relayer))),
    });
  }

  const resolver = setInterval(() => void resolveDue().catch((e) => log("resolver:", e.message)), 15_000);
  // --replays off (mainnet): live games only. Replays there would spend real
  // gas on games nobody can bet on.
  if (opt["replays"] === "off") {
    log("showcase: replays off; live games only");
    return new Promise<void>(() => {});
  }
  try {
    for (;; i++) {
      const item = list.games[i % list.games.length];
      log(`showcase: now playing ${item.label}`);
      // A flaky RPC node can kill a game mid-way; the realm holds the
      // progress, so retrying simply resumes it at the right ply.
      for (let attempt = 1; ; attempt++) {
        try {
          const src = new ReplaySource(join(repoRoot, item.pgn), {
            scale: Number(opt["scale"] ?? 0.25),
            minSec: Number(opt["min"] ?? window + 15),
            maxSec: Number(opt["max"] ?? window + 60),
            bookSec: Number(opt["book"] ?? 2),
            marketFrom: item.startPly,
          });
          const gameId = await ensureGame(item.label, "replay", src.white, src.black, {
            "start-ply": String(item.startPly), window: String(window),
          });
          await runGame(src, gameId, { movetime: Number(opt["movetime"] ?? 1500), mode: "replay", settle: false });
          break;
        } catch (e) {
          const wait = Math.min(300, 20 * attempt);
          log(`showcase: ${item.label} stopped (${(e as Error).message}); retrying in ${wait}s`);
          await sleep(wait * 1000);
        }
      }
      const next = list.games[(i + 1) % list.games.length];
      log(`showcase: intermission ${intermission}s, up next ${next.label}`);
      await sleep(intermission * 1000);
    }
  } finally {
    clearInterval(resolver);
  }
}

// ---- live director ----------------------------------------------------------------
//
// Alongside the replays, the relayer watches the live schedule (the same
// list the web app's banner shows) and, once a scheduled game starts, opens
// markets on it move by move. One real game at a time, like the showcase.

const lichessGet = (u: string) =>
  fetch(u, { headers: { "User-Agent": "kibitz-relayer/0.1 (hackathon project)" }, signal: AbortSignal.timeout(20_000) });

async function liveDirector(opt: {
  window: number; movetime: number; startPly?: number; minBalance?: bigint;
  /** On demand (mainnet): follow games only while the site is open, within a rolling budget. */
  idleSec?: number; budget?: BudgetOpts | null;
}) {
  // Usually one real game at a time (one busy market beats several empty
  // ones), but a featured game (super-GMs, star players) goes live as soon
  // as it starts, even next to another.
  const running = new Set<string>();
  const onDemand = opt.idleSec != null;
  const me = keyAddress(config.keys.relayer);

  // Spending gate. A game already running may borrow up to the overdraft,
  // so a visitor is never cut off mid-session; a new one needs budget left.
  let last: { at: number; bal: bigint } | null = null;
  const wallet = async () => {
    if (!last || Date.now() - last.at > 20_000) last = { at: Date.now(), bal: await balance(me) };
    return last.bal;
  };
  const awake = () => !onDemand || sinceWake() < opt.idleSec!;
  const budget = async () => (opt.budget ? budgetAt(opt.budget, await wallet(), Math.floor(Date.now() / 1000)) : null);
  const mayContinue = async () => {
    if (!awake()) return false;
    const b = await budget();
    return !b || b.budget > -opt.budget!.overdraft;
  };

  let schedule: Match[] = [];
  let scheduleAt = 0;
  let quietLogged = "";
  for (;;) {
    try {
      if (Date.now() - scheduleAt > 120_000) {
        schedule = await fetchSchedule(lichessGet);
        scheduleAt = Date.now();
      }
      const labels = schedule.map((m) => m.label).filter((l): l is string => !!l);
      // A live game left on chain by an earlier run that is no longer on
      // the schedule (its game ended while we were down): close it, so
      // the app doesn't show a frozen "live" board.
      if (running.size === 0 && awake()) {
        for (const g of (await recentGames()).filter((g) => g.mode === "live" && g.status === "live")) {
          if (labels.some((l) => sameLabel(l, g.label))) continue;
          log(`live: closing stale game #${g.id} (${g.label})`);
          await call(config.keys.relayer, "EndGame", [g.id, "*"]);
        }
      }
      const live = schedule.filter((m) => m.markets && m.live && m.gameId && m.label && !running.has(m.label));
      const pick = [...live.filter((m) => m.featured), ...(running.size === 0 ? live.filter((m) => !m.featured).slice(0, 1) : [])];
      const b = await budget();
      let state: Status["state"] = running.size ? "following" : "no-game";
      if (pick.length) {
        // Nobody watching: start nothing (and spend nothing).
        if (!awake()) {
          state = running.size ? "following" : "asleep";
          pick.length = 0;
        } else if (b && b.budget <= 0n) {
          state = running.size ? "following" : "out-of-budget";
          if (quietLogged !== "budget") log(`live: budget spent (${gnotStr(b.budget)} GNOT); next session in ${Math.round(b.refillSec / 60)} min`);
          quietLogged = "budget";
          pick.length = 0;
        } else if (opt.minBalance && (await wallet()) < opt.minBalance) {
          // Spending cap: below the floor, finish the games already running
          // but start no new ones (each costs a few GNOT in gas and history).
          log(`live: relayer balance ${Number(await wallet()) / 1e6} GNOT is under the ${Number(opt.minBalance) / 1e6} GNOT floor; not starting ${pick.length} game(s)`);
          state = running.size ? "following" : "out-of-budget";
          pick.length = 0;
        } else {
          state = "waking";
          quietLogged = "";
        }
      }
      for (const m of pick) {
        const label = m.label!;
        running.add(label);
        if (m.featured) log(`live: featured (${m.featured}): ${label}`);
        void runLive(m, { ...opt, keepGoing: onDemand || opt.budget ? mayContinue : undefined })
          .catch((e) => log(`live: ${label} stopped (${(e as Error).message}); will pick it up again`))
          .finally(() => running.delete(label));
      }
      if (running.size === 0 && !pick.length && schedule[0] && state === "no-game") {
        const s = schedule[0];
        const msg = `live: nothing on now; next ${s.label ?? s.event + " " + s.round} at ${new Date(s.startsAt * 1000).toISOString()}`;
        if (quietLogged !== msg) log(msg);
        quietLogged = msg;
      }
      if (onDemand || opt.budget) {
        writeStatus({
          onDemand, awake: awake(), following: [...running], state,
          balance: gnotStr(await wallet()), budget: b ? gnotStr(b.budget) : null, refillSec: b?.refillSec ?? 0,
          at: new Date().toISOString(),
        });
      }
    } catch (e) {
      log("live: schedule:", (e as Error).message);
    }
    // On demand: look often, so a visitor's wake starts a game within seconds.
    await sleep(onDemand ? 10_000 : 120_000);
  }
}

async function runLive(m: Match, opt: { window: number; movetime: number; startPly?: number; keepGoing?: () => Promise<boolean> }) {
  log(`live: going live on ${m.label} (lichess ${m.roundId}/${m.gameId})`);
  const src = new LiveSource(m.roundId, m.gameId);
  try {
    await src.first(60_000);
  } catch (e) {
    src.close();
    throw e;
  }
  const gameId = await ensureGame(m.label!, "live", m.white!, m.black!, {
    "start-ply": String(opt.startPly ?? 0), window: String(opt.window),
  });
  await runGame(src, gameId, { movetime: opt.movetime, mode: "live", settle: false, keepGoing: opt.keepGoing });
}

// ---- main ------------------------------------------------------------------------

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { pos, opt } = parseArgs(rest);
  log(`network=${config.network} rpcs=${config.rpcs.join(" ")} realm=${config.realm}`);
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
    case "showcase":
      return showcase(opt);
    case "live": {
      const round = pos[0];
      if (!round) throw new Error("usage: live <lichessRoundId>");
      const src = new LiveSource(round, opt["board"] || undefined);
      await src.first(60_000); // player names and the moves so far
      const label = opt["label"] ?? src.title;
      const gameId = await ensureGame(label, "live", src.white, src.black, opt);
      return runGame(src, gameId, { movetime: Number(opt["movetime"] ?? 1500), mode: "live" });
    }
    default:
      console.log("usage: relayer.ts setup | replay <file.pgn> [--start-ply N --window S --scale X] | showcase [--window S --intermission S --from i --replays off --min-balance G] | live <roundId> [--board gameId] | resolve");
      process.exit(2);
  }
}

main().catch((e) => {
  log("fatal:", e.message ?? e);
  process.exit(1);
});
