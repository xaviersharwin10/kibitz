// Kibitz agents: AI bettors that seed every market, so humans always play
// against the machines.
//
//   node agents/src/agent.ts sf     # Stockfish: prices moves from engine scores
//   node agents/src/agent.ts llm    # "Intuition": asks an LLM for a human-style read
//
// Each agent polls the realm for open markets, splits a fixed budget across
// the outcomes in proportion to its probabilities, bets with a short public
// note, and claims its winnings. Reasoning is logged to agents/logs/.
//
// Env: KIBITZ_NETWORK (local|onyx), AGENT_BUDGET_UGNOT (default 1000000 = 1 GNOT),
//      GEMINI_API_KEY + GEMINI_MODEL for the llm agent.

import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { call, listKeys, qjson, TxError } from "../../relayer/src/chain.ts";
import { config } from "../../relayer/src/config.ts";
import { Engine, softmax } from "../../relayer/src/engine.ts";
import { intuition } from "./intuition.ts";

const mode = process.argv[2];
if (mode !== "sf" && mode !== "llm") {
  console.log("usage: agent.ts sf|llm");
  process.exit(2);
}
const keyName = mode === "sf" ? config.keys.agentSf : config.keys.agentLlm;
const budget = Number(process.env.AGENT_BUDGET_UGNOT ?? 1_000_000);
const OTHER_PROB = 0.15; // GMs often play outside the engine's top 3
const here = dirname(fileURLToPath(import.meta.url));
const logDir = join(here, "..", "logs");
mkdirSync(logDir, { recursive: true });
const logFile = join(logDir, `${mode}-${config.network}.jsonl`);

const log = (...a: unknown[]) => console.log(new Date().toISOString(), `[agent:${mode}]`, ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Outcome = { san: string; uci: string; pool: number; shareBps: number };
type Market = {
  id: number; gameId: number; ply: number; fen: string; whiteToMove: boolean; outcomes: Outcome[];
  bettingOpen: boolean; closeAt: number; now: number; bettors: { addr: string }[];
};
type Game = { id: number; label: string; white: string; black: string; status: string; openMarket: number; lastSan: string; ply: number };

const out = listKeys();
const myAddr = out.match(new RegExp(`\\b${keyName} \\(local\\) - addr: (g1[0-9a-z]+)`))?.[1];
if (!myAddr) throw new Error(`key ${keyName} not in keybase`);

const engine = mode === "sf" ? new Engine() : null;
const done = new Set<number>();

/** Probabilities for the market's outcomes (last one is Other) plus a short note. */
async function price(m: Market, g: Game): Promise<{ probs: number[]; note: string }> {
  const cands = m.outcomes.slice(0, -1);
  if (engine) {
    const lines = await engine.analyse(m.fen, 1200, 5);
    const byUci = new Map(lines.map((l) => [l.uci, l]));
    // score each candidate; one the engine did not list is treated as clearly worse
    const scored = cands.map((c) => byUci.get(c.uci) ?? { ...lines[lines.length - 1], uci: c.uci, cp: (lines.at(-1)?.cp ?? 0) - 150 });
    const p = softmax(scored as any).map((x) => x * (1 - OTHER_PROB));
    const best = lines[0];
    const ev = best ? (best.mate !== null ? `#${best.mate}` : `${best.cp >= 0 ? "+" : ""}${(best.cp / 100).toFixed(2)}`) : "?";
    return { probs: [...p, OTHER_PROB], note: `SF d${best?.depth ?? "?"}: ${best?.san ?? "?"} ${ev}` };
  }
  return intuition({
    fen: m.fen,
    white: g.white,
    black: g.black,
    sideToMove: m.whiteToMove ? "white" : "black",
    lastMove: g.lastSan,
    moveNumber: Math.floor((m.ply + 1) / 2),
    outcomes: m.outcomes.map((o) => o.san),
  });
}

async function handle(m: Market, g: Game) {
  done.add(m.id);
  if (m.bettors.some((b) => b.addr === myAddr)) return; // already bet (restart)
  const t0 = Date.now();
  const { probs, note } = await price(m, g);
  const amounts = probs.map((p) => Math.floor((budget * p) / 100_000) * 100_000); // whole 0.1 GNOT steps
  const plan = m.outcomes.map((o, i) => `${o.san} ${(probs[i] * 100).toFixed(0)}%`).join(", ");
  log(`market #${m.id} ply ${m.ply}: ${plan} | ${note}`);
  appendFileSync(logFile, JSON.stringify({ t: new Date().toISOString(), market: m.id, game: g.id, ply: m.ply, fen: m.fen,
    outcomes: m.outcomes.map((o) => o.san), probs, amounts, note, ms: Date.now() - t0 }) + "\n");
  // biggest stake first, so the note sits on the agent's main pick
  const order = amounts.map((a, i) => [a, i]).filter(([a]) => a >= 100_000).sort((a, b) => b[0] - a[0]);
  for (const [amount, i] of order) {
    try {
      await call(keyName, "BetWithNote", [m.id, i, note], { send: `${amount}ugnot`, retries: 1 });
    } catch (e) {
      log(`bet on #${m.id}/${i} failed: ${(e as Error).message}`);
      if (e instanceof TxError && /closed|not open|is reported|is voided/.test(e.reason)) return;
    }
  }
}

async function claimAll() {
  const items = await qjson<{ market: number; amount: number }[]>(`ClaimableJSON("${myAddr}")`);
  for (const it of items) {
    try {
      await call(keyName, "Claim", [it.market]);
      log(`claimed ${it.amount / 1e6} GNOT from market #${it.market}`);
    } catch (e) {
      log(`claim #${it.market} failed: ${(e as Error).message}`);
    }
  }
}

async function main() {
  log(`address ${myAddr}, budget ${budget / 1e6} GNOT per market, network ${config.network}`);
  let lastClaim = 0;
  for (;;) {
    try {
      const games = await qjson<Game[]>("GamesJSON(20)");
      for (const g of games) {
        if (g.status !== "live" || !g.openMarket || done.has(g.openMarket)) continue;
        const m = await qjson<Market>(`MarketJSON(${g.openMarket})`);
        if (!m.bettingOpen || m.closeAt - m.now < 4) continue; // too late to get a tx in
        void handle(m, g).catch((e) => log(`market #${m.id}: ${e.message}`));
      }
      if (Date.now() - lastClaim > 60_000) {
        lastClaim = Date.now();
        await claimAll();
      }
    } catch (e) {
      log("poll error:", (e as Error).message);
    }
    await sleep(2000);
  }
}

main();
