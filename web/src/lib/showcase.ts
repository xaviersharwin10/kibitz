// The featured playlist and the "TV channel" logic around it.
//
// With only a few visitors at a time, one shared market beats many empty
// ones: a parimutuel pool needs people on different moves. So the app
// offers a handful of featured games played one at a time (the relayer's
// `showcase` command plays them in order, forever), sends everyone to the
// busiest board, and says what is coming next.

import list from "./showcase.json";
import type { Game, Market } from "./chain";

export type ShowcaseGame = (typeof list.games)[number];
export const SHOWCASE: ShowcaseGame[] = list.games;
export const INTERMISSION_SEC = list.intermissionSec;

const byLabel = new Map(SHOWCASE.map((g, i) => [g.label, i]));

export function showcaseIndex(label: string): number {
  return byLabel.get(label) ?? -1;
}

/** Players and money in a live game's open market, for social proof and routing. */
export type Activity = { players: number; total: number };

export function activityOf(m: Market | null | undefined): Activity {
  if (!m || m.status !== "open") return { players: 0, total: 0 };
  return { players: m.bettors.length, total: m.total };
}

/**
 * The game a newcomer should land on: a real game being played right now,
 * else the live game with the most people in its market (then the most
 * money, then the newest), else the newest game.
 */
export function busiestGame(games: Game[], act: Record<number, Activity>): Game | undefined {
  const live = games.filter((g) => g.status === "live");
  if (!live.length) return games[0];
  return [...live].sort((a, b) => {
    const x = act[a.id] ?? { players: 0, total: 0 };
    const y = act[b.id] ?? { players: 0, total: 0 };
    const real = Number(b.mode === "live") - Number(a.mode === "live");
    return real || y.players - x.players || y.total - x.total || b.id - a.id;
  })[0];
}

/**
 * The game picker's list: live games first, then each featured game's most
 * recent finished run. Old one-off replays stay reachable by link only, so
 * the choice never grows into a catalogue.
 */
export function pickerGames(games: Game[], selected: number | null): Game[] {
  const live = games.filter((g) => g.status === "live");
  const seen = new Set(live.map((g) => g.label));
  const done: Game[] = [];
  for (const g of games) {
    if (g.status === "live" || seen.has(g.label)) continue;
    if (showcaseIndex(g.label) < 0 && g.id !== selected) continue;
    seen.add(g.label);
    done.push(g);
  }
  return [...live, ...done];
}

/** The featured game after the one playing now (or after the last one played). */
export function upNext(games: Game[]): ShowcaseGame | null {
  if (!SHOWCASE.length) return null;
  const latest = games.find((g) => showcaseIndex(g.label) >= 0); // games are newest first
  if (!latest) return SHOWCASE[0];
  const next = SHOWCASE[(showcaseIndex(latest.label) + 1) % SHOWCASE.length];
  // A playlist of one: nothing is "next" while it plays.
  return next.label === latest.label && latest.status === "live" ? null : next;
}

/**
 * Rough seconds until the next featured game starts. While a featured game
 * plays: its remaining moves at the recent pace, plus the intermission.
 * Between games: the intermission measured from the last move.
 */
export function secondsToNext(game: Game | null, history: Market[], now: number): number | null {
  if (!game || showcaseIndex(game.label) < 0 || now <= 0) return null;
  const item = SHOWCASE[showcaseIndex(game.label)];
  const reported = history.map((m) => m.reportedAt).filter((t) => t > 0).sort((a, b) => a - b);
  const last = reported[reported.length - 1] ?? 0;
  if (game.status !== "live") return last ? Math.max(0, last + INTERMISSION_SEC + 20 - now) : null;
  // Median gap between recent moves, so one stall (a relayer restart, a
  // testnet outage) doesn't turn the estimate into hours.
  const gaps = reported.slice(-9).map((t, i, a) => (i ? t - a[i - 1] : 0)).slice(1).sort((a, b) => a - b);
  const typical = gaps.length ? gaps[Math.floor(gaps.length / 2)] : game.windowSec + 30;
  const pace = Math.min(Math.max(typical, game.windowSec), game.windowSec * 4);
  const left = Math.max(0, item.plies - game.ply);
  return Math.round(left * pace + INTERMISSION_SEC);
}

/** "about 25 min", "1:20", "any moment now". */
export function etaText(sec: number | null): string {
  if (sec == null) return "soon";
  if (sec <= 5) return "any moment now";
  if (sec < 600) return `in ${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
  return `in about ${Math.round(sec / 60)} min`;
}
