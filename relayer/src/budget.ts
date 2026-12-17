// On-demand spending for a network where GNOT is real (mainnet).
//
// Two rules keep the relayer's wallet alive for weeks:
//
// 1. Wake on demand. The relayer follows a live game only while someone has
//    the site open on this network: the web app pings /wake (deploy/worker.ts
//    touches a file), and after `idleSec` without a ping the relayer stops
//    reporting moves and opening markets. The game stays on chain; the next
//    wake reports the moves it missed (each still checked legal on chain)
//    and carries on.
//
// 2. A rolling budget, computed from the wallet balance alone, so a restart
//    (free hosts restart often) never resets it:
//
//        floor(t) = from - initial - perDay * days since start
//        budget   = balance - max(floor(t), hardFloor)
//
//    Unspent allowance carries over (the balance simply stays higher), a
//    top-up raises the budget by the same amount, and a session already in
//    progress may run `overdraft` into the red so nobody is cut off mid-game.
//    A new session needs a positive budget.

import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const STATE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "state");
export const WAKE_FILE = join(STATE_DIR, "wake");
export const STATUS_FILE = join(STATE_DIR, "status.json");

export type BudgetOpts = {
  start: number; // unix seconds the budget started
  from: bigint; // wallet balance at start (ugnot)
  initial: bigint; // spendable straight away (ugnot)
  perDay: bigint; // added every day (ugnot)
  overdraft: bigint; // a running session may go this far below zero
  hardFloor: bigint; // never spend below this balance
};

const DAY = 86_400;

export function budgetAt(o: BudgetOpts, balance: bigint, now: number) {
  const days = Math.max(0, now - o.start) / DAY;
  let floor = o.from - o.initial - BigInt(Math.floor(Number(o.perDay) * days));
  if (floor < o.hardFloor) floor = o.hardFloor;
  const budget = balance - floor;
  // Seconds until a spent-out budget is positive again (perDay > 0).
  const refillSec = budget > 0n || o.perDay <= 0n ? 0 : Math.ceil((Number(-budget) + 1) / Number(o.perDay) * DAY);
  return { floor, budget, refillSec };
}

/** Parses "--budget-*" options (GNOT amounts, ISO start). */
export function budgetOpts(opt: Record<string, string>, balanceNow: bigint): BudgetOpts | null {
  if (!opt["budget-per-day"]) return null;
  const g = (k: string, d: number) => BigInt(Math.round(Number(opt[k] ?? d) * 1e6));
  const start = opt["budget-start"] ? Math.floor(Date.parse(opt["budget-start"]) / 1000) : Math.floor(Date.now() / 1000);
  if (!Number.isFinite(start)) throw new Error("--budget-start: not a date");
  return {
    start,
    from: opt["budget-from"] ? g("budget-from", 0) : balanceNow,
    initial: g("budget-initial", 2),
    perDay: g("budget-per-day", 0.7),
    overdraft: g("overdraft", 1),
    hardFloor: g("hard-floor", 0.5),
  };
}

/** Seconds since the web app last asked for the relayer (Infinity if never). */
export function sinceWake(): number {
  try {
    return (Date.now() - statSync(WAKE_FILE).mtimeMs) / 1000;
  } catch {
    return Infinity;
  }
}

export type Status = {
  onDemand: boolean;
  awake: boolean;
  following: string[];
  balance: string; // GNOT
  budget: string | null; // GNOT, may be negative
  refillSec: number;
  state: "following" | "waking" | "asleep" | "out-of-budget" | "no-game";
  at: string;
};

export function writeStatus(s: Status) {
  if (!existsSync(STATE_DIR)) mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(STATUS_FILE, JSON.stringify(s));
}

export const gnotStr = (u: bigint) => (Number(u) / 1e6).toFixed(3);
