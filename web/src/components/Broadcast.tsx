"use client";

// Chess-broadcast furniture around the board: the event card, the scoresheet,
// the crowd bar (an eval bar for the crowd), what's up next, and the board-theme picker.

import { useEffect, useRef } from "react";
import type { Game, Market } from "@/lib/chain";
import type { Call } from "@/lib/calls";
import { displayName, eventInfo, figurine, plyMove, surname } from "@/lib/moves";
import type { ShowcaseGame } from "@/lib/showcase";
import { BOARD_THEMES, type BoardTheme } from "@/lib/prefs";
import { OUTCOME_COLORS } from "./Board";

/** Event header, like the top of a tournament crosstable. */
export function EventCard({ game }: { game: Game }) {
  const { event, round } = eventInfo(game.label);
  const live = game.status === "live";
  return (
    <div className="glass relative overflow-hidden rounded-2xl p-4">
      <div className="checker pointer-events-none absolute inset-0 opacity-[0.05]" />
      <div className="relative">
        <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em]">
          {live && game.mode === "replay" ? (
            <span className="text-sky-300">↺ Replay</span>
          ) : live ? (
            <span className="flex items-center gap-1.5 text-rose-300">
              <span className="live-dot h-1.5 w-1.5 rounded-full bg-rose-400" /> Live now
            </span>
          ) : (
            <span className="text-white/40">Final</span>
          )}
          {round && <span className="text-white/35">· {round}</span>}
        </div>
        <div className="mt-1 font-display text-lg font-bold leading-tight text-white">{event}</div>
        <div className="mt-3 space-y-1.5 text-sm">
          <PlayerRow name={game.white} white result={resultFor(game, true)} />
          <PlayerRow name={game.black} white={false} result={resultFor(game, false)} />
        </div>
      </div>
    </div>
  );
}

/**
 * What's on next. Compact in the sidebar while a game plays; the main card
 * in the market column once the game is over.
 */
export function UpNext({ item, eta, big }: { item: ShowcaseGame; eta: string; big?: boolean }) {
  const { event, round } = eventInfo(item.label);
  const names = (
    <>
      {surname(item.white)} <span className="font-normal text-white/35">vs</span> {surname(item.black)}
    </>
  );
  if (!big) {
    return (
      <div className="glass rounded-2xl px-4 py-3">
        <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.2em] text-white/40">
          <span>Up next</span>
          <span className="normal-case tracking-normal font-semibold text-white/45">{eta}</span>
        </div>
        <div className="mt-1 text-sm font-semibold text-white/85">{names}</div>
        <div className="truncate text-[11px] text-white/40">{event}{round && ` · ${round}`}</div>
      </div>
    );
  }
  return (
    <div className="glass relative overflow-hidden rounded-2xl p-6">
      <div className="checker pointer-events-none absolute inset-0 opacity-[0.05]" />
      <div className="relative">
        <div className="text-[10px] font-bold uppercase tracking-[0.22em] text-gold/80">Next on the board</div>
        <div className="mt-2 font-display text-3xl font-bold leading-tight text-white">{names}</div>
        <div className="mt-1 text-sm text-white/50">{event}{round && ` · ${round}`}</div>
        <p className="mt-3 text-sm text-white/70">{item.blurb}</p>
        <div className="mt-4 flex items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2.5 text-sm ring-1 ring-white/10">
          <span className="live-dot h-2 w-2 rounded-full bg-gold" />
          <span className="text-white/75">Starts <b className="font-mono text-white">{eta}</b>. Stay here: the board switches over by itself.</span>
        </div>
      </div>
    </div>
  );
}

function PlayerRow({ name, white, result }: { name: string; white: boolean; result?: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className={`h-3 w-3 rounded-sm ring-1 ${white ? "bg-[#f4f1ea] ring-black/30" : "bg-[#15171f] ring-white/30"}`} />
      <span className="truncate font-semibold text-white/85">{displayName(name)}</span>
      {result && <span className="ml-auto font-mono font-bold text-gold">{result}</span>}
    </div>
  );
}

function resultFor(g: Game, white: boolean): string | undefined {
  if (g.status !== "finished") return undefined;
  if (g.result === "1-0") return white ? "1" : "0";
  if (g.result === "0-1") return white ? "0" : "1";
  if (g.result === "1/2-1/2") return "½";
  return undefined;
}

type Cell = { ply: number; san: string; market?: Market; pending?: boolean };

/**
 * The scoresheet: every move in figurine notation, two columns like a printed
 * game score. Moves that had a market carry a dot: green when the crowd's
 * favourite was right, plus a gold ring for the visitor's own correct calls.
 */
export function Scoresheet({ game, history, current, calls }: {
  game: Game; history: Market[]; current: Market | null; calls: Record<number, Call>;
}) {
  const byPly = new Map(history.map((m) => [m.ply, m]));
  const cells: Cell[] = [];
  for (let ply = game.startPly; ply <= game.ply; ply++) {
    const m = byPly.get(ply);
    // The last move may predate its market's refresh; fall back to the game.
    const san = m?.reportedSan || (ply === game.ply ? game.lastSan : "");
    cells.push({ ply, san: san || "…", market: m });
  }
  if (current && current.status === "open") cells.push({ ply: current.ply, san: "?", market: current, pending: true });

  // Group into rows of (white, black). A row can start with Black ("25… Qe6").
  const rows: { n: number; w?: Cell; b?: Cell }[] = [];
  for (const c of cells) {
    const n = plyMove(c.ply);
    const white = c.ply % 2 === 1;
    let row = rows[rows.length - 1];
    if (!row || row.n !== n) rows.push((row = { n }));
    if (white) row.w = c;
    else row.b = c;
  }

  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = end.current?.parentElement;
    if (el) el.scrollTop = el.scrollHeight;
  }, [cells.length]);

  const skipped = game.startPly > 1;
  return (
    <div className="glass flex min-h-0 flex-col rounded-2xl">
      <div className="flex items-baseline justify-between px-4 pb-2 pt-4">
        <h3 className="font-display text-lg font-bold text-white">Scoresheet</h3>
        <span className="flex items-center gap-1.5 text-[11px] text-white/40">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> crowd called it
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 font-mono text-[13px]">
        {skipped && (
          <div className="mx-2 mb-1 rounded-lg bg-white/[0.03] px-3 py-2 text-xs text-white/45">
            Moves 1–{plyMove(game.startPly - 1)}: opening preparation, no markets.
          </div>
        )}
        {rows.length === 0 && <p className="px-2 py-3 text-xs text-white/45">The first market opens at move {plyMove(game.startPly)}.</p>}
        {rows.map((r) => (
          <div key={r.n} className="grid grid-cols-[2.5rem_1fr_1fr] items-center rounded-md odd:bg-white/[0.025]">
            <span className="py-1 pl-2 text-white/35">{r.n}.</span>
            <MoveCell cell={r.w} calls={calls} />
            <MoveCell cell={r.b} calls={calls} />
          </div>
        ))}
        <div ref={end} />
      </div>
    </div>
  );
}

function MoveCell({ cell, calls }: { cell?: Cell; calls: Record<number, Call> }) {
  if (!cell) return <span className="py-1 pl-2 text-white/20">…</span>;
  if (cell.pending) {
    return (
      <span className="mr-2 flex items-center justify-center rounded bg-gold/15 py-1 font-bold text-gold ring-1 ring-gold/40">
        <span className="live-dot">?</span>
      </span>
    );
  }
  const m = cell.market;
  const fav = m && m.total > 0 ? m.outcomes.reduce((b, o, i) => (o.pool > m.outcomes[b].pool ? i : b), 0) : -1;
  const settled = m && m.reportedSan && m.status !== "voided";
  const crowdHit = settled && fav >= 0 && fav === m.winner;
  const mine = m ? calls[m.id] : undefined;
  return (
    <span className="flex items-center gap-1.5 py-1 pl-2 text-white/85" title={m?.status === "voided" ? "Market voided, refunded" : undefined}>
      <span className={mine?.result === "win" ? "rounded px-1 text-gold ring-1 ring-gold/50" : ""}>{figurine(cell.san)}</span>
      {m?.status === "voided" && <span className="text-[10px] text-white/35">void</span>}
      {settled && fav >= 0 && <span className={`h-1.5 w-1.5 rounded-full ${crowdHit ? "bg-emerald-400" : "bg-white/15"}`} />}
    </span>
  );
}

/**
 * An eval bar for the crowd: the pool split between the candidate moves,
 * stacked in their arrow colours beside the board.
 */
export function CrowdBar({ market }: { market: Market | null }) {
  const live = market && market.total > 0 && (market.status === "open" || market.status === "reported" || market.status === "resolved");
  const parts = live ? market.outcomes.map((o, i) => ({ i, share: o.shareBps / 100, san: o.san })) : [];
  const top = parts.reduce<(typeof parts)[number] | null>((b, p) => (!b || p.share > b.share ? p : b), null);
  return (
    <div className="flex w-5 shrink-0 flex-col items-center gap-1.5 sm:w-6" aria-label="Crowd bar: share of the pool per move">
      <div className="relative flex w-full flex-1 flex-col overflow-hidden rounded-md bg-white/[0.06] ring-1 ring-white/10">
        {parts.map((p) => (
          <div key={p.i} className="transition-all duration-700 ease-out" style={{ height: `${p.share}%`, background: OUTCOME_COLORS[p.i] }} title={`${p.san}: ${Math.round(p.share)}%`} />
        ))}
      </div>
      <span className="font-mono text-[10px] font-bold text-white/60">{top ? `${Math.round(top.share)}` : "–"}</span>
    </div>
  );
}

export function ThemePicker({ theme, setTheme }: { theme: BoardTheme; setTheme: (t: BoardTheme) => void }) {
  return (
    <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Board colours">
      {(Object.keys(BOARD_THEMES) as BoardTheme[]).map((t) => {
        const c = BOARD_THEMES[t];
        return (
          <button key={t} role="radio" aria-checked={theme === t} onClick={() => setTheme(t)} title={c.name}
            className={`grid h-5 w-5 grid-cols-2 overflow-hidden rounded ring-1 transition ${theme === t ? "ring-2 ring-gold" : "ring-white/20 hover:ring-white/50"}`}>
            <span style={{ background: c.light }} /><span style={{ background: c.dark }} />
            <span style={{ background: c.dark }} /><span style={{ background: c.light }} />
          </button>
        );
      })}
    </div>
  );
}
