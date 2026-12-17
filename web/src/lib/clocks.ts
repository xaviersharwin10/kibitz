"use client";

// Players' clocks, read straight from the source PGN rather than the chain
// (the realm doesn't store clock times, and doesn't need to: they don't
// decide any market). The clocks always follow the position on the board,
// so they never run ahead of what the chain has reported.
//
//   live    Lichess broadcast: the game's PGN (%clk after every move) plus
//           the round's thinkTime, so the side to move ticks down in real time.
//   replay  the showcase game's recorded %clk, frozen at the shown move:
//           replays are sped up, so a ticking clock would be wrong.

import { useEffect, useState } from "react";
import type { Game } from "./chain";
import { cachedSchedule, sameLabel } from "./schedule";
import replayClocks from "./replay-clocks.json";

export type Clocks = { white?: number; black?: number; ticking?: "w" | "b" };

/** Seconds from "1:23:45" / "23:45". */
function secs(c: string): number {
  return c.split(":").reduce((a, p) => a * 60 + Number(p), 0);
}

/** Clock (seconds left) after each ply, from a PGN's [%clk] comments. Mainline only. */
export function parseClocks(pgn: string): (number | null)[] {
  const body = pgn.replace(/^\[.*\]\s*$/gm, "");
  const clocks: (number | null)[] = [];
  let depth = 0;
  for (const tok of body.match(/\{[^}]*\}|\(|\)|[^\s(){}]+/g) ?? []) {
    if (tok === "(") depth++;
    else if (tok === ")") depth--;
    else if (depth > 0) continue;
    else if (tok.startsWith("{")) {
      const c = tok.match(/%clk\s+([0-9:]+)/)?.[1];
      if (c && clocks.length) clocks[clocks.length - 1] = secs(c);
    } else if (/^[a-hKQRBNO][a-h1-8xO=+#QRBN-]*[+#!?]*$/.test(tok) && !/^\d/.test(tok)) clocks.push(null);
  }
  return clocks;
}

/** Plies played before a FEN (from its move counters). */
export function pliesOf(fen: string): number {
  const f = fen.split(" ");
  return Math.max(0, (Number(f[5]) || 1) - 1) * 2 + (f[1] === "b" ? 1 : 0);
}

/**
 * Each side's clock after `plies` plies (from the latest of its own moves).
 * None before a side's first move: the PGN TimeControl header is too
 * inconsistent across broadcasts ("90+30" in minutes, "120'/40m + ...") to
 * read a starting time from, and markets only open from ply 16 anyway.
 */
export function clocksAt(clocks: (number | null)[], plies: number): { white?: number; black?: number } {
  const last = (side: 0 | 1) => {
    // The side's latest move only: Lichess can post a move a few seconds
    // before its clock, and an older reading would show a stale time.
    for (let i = Math.min(plies, clocks.length) - 1; i >= 0; i--) if (i % 2 === side) return clocks[i] ?? undefined;
    return undefined;
  };
  return { white: last(0), black: last(1) };
}

type LiveFeed = { label: string; clocks: (number | null)[]; ongoing: boolean; think: number; at: number };

const LICHESS = "https://lichess.org";
const POLL_MS = 15_000;

async function loadLive(label: string, roundId: string, gameId: string): Promise<LiveFeed> {
  const [pgn, round] = await Promise.all([
    fetch(`${LICHESS}/api/study/${roundId}/${gameId}.pgn?clocks=true&comments=false&variations=false`).then((r) => {
      if (!r.ok) throw new Error(`pgn ${r.status}`);
      return r.text();
    }),
    fetch(`${LICHESS}/api/broadcast/-/-/${roundId}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  const g = (round?.games as { id: string; status?: string; thinkTime?: number }[] | undefined)?.find((x) => x.id === gameId);
  return { label, clocks: parseClocks(pgn), ongoing: !g || g.status === "*", think: g?.thinkTime ?? 0, at: Date.now() };
}

/** The players' clocks for the position `fen` of `game`, ticking on live games. */
export function useClocks(game: Game | undefined, fen: string | undefined): Clocks {
  const [live, setLive] = useState<LiveFeed | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const label = game?.label;
  const isLive = game?.mode === "live" && game.status === "live";

  useEffect(() => {
    if (!label || !isLive) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        if (document.visibilityState === "visible") {
          const m = (await cachedSchedule()).find((x) => x.label && sameLabel(x.label, label));
          if (m?.gameId) {
            const feed = await loadLive(label, m.roundId, m.gameId);
            if (alive) setLive(feed);
          }
        }
      } catch {
        // keep the last clocks; Lichess may be briefly unreachable
      }
      if (alive) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [label, isLive]);

  // Re-render every second while a clock is running.
  const running = !!live?.ongoing && isLive;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);

  if (!game || !fen) return {};
  const plies = pliesOf(fen);

  if (game.mode === "replay") {
    const rec = (replayClocks as Record<string, (number | null)[]>)[game.label];
    return rec ? clocksAt(rec, plies) : {};
  }
  if (!live || live.label !== game.label) return {}; // nothing yet, or another game's feed
  const at = clocksAt(live.clocks, plies);
  // Only tick when the board is at Lichess's latest move: if the chain is a
  // move behind, the true clock for that position is the recorded one.
  if (!isLive || !live.ongoing || plies !== live.clocks.length) return at;
  const side = plies % 2 === 0 ? "w" : "b";
  const elapsed = live.think + Math.max(0, now - live.at) / 1000;
  const key = side === "w" ? "white" : "black";
  const left = at[key];
  return left == null ? at : { ...at, [key]: Math.max(0, left - elapsed), ticking: side };
}

/** 1:23:45, or 4:05 under an hour. */
export function fmtClock(s: number): string {
  const t = Math.floor(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
