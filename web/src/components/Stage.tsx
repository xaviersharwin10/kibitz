"use client";

import type { Market } from "@/lib/chain";
import { displayName } from "@/lib/moves";
import { fmtClock } from "@/lib/clocks";

/** Name plate above/below the board, like a broadcast lower-third. */
export function PlayerPlate({ name, white, toMove, thinking, result, captured = [], plus = 0, clock, ticking = false }: {
  name: string; white: boolean; toMove: boolean; thinking: boolean; result?: string;
  captured?: string[]; plus?: number; // pieces this player has taken, material lead
  clock?: number; ticking?: boolean; // seconds left on the player's clock, and whether it's running
}) {
  return (
    <div className={`flex items-center gap-3 rounded-xl px-3 py-2 transition ${toMove ? "bg-white/[0.06] ring-1 ring-gold/40" : "bg-white/[0.02] ring-1 ring-white/5"}`}>
      <span className={`h-7 w-7 shrink-0 rounded-md ring-1 ${white ? "bg-[#f4f1ea] ring-black/20" : "bg-[#15171f] ring-white/20"}`} />
      <div className="min-w-0">
        <div className="truncate text-[15px] font-semibold text-white">{displayName(name)}</div>
        <div className="flex h-4 items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-white/40">
          {white ? "White" : "Black"}
          {captured.length > 0 && (
            <span className="truncate text-[15px] normal-case leading-none tracking-[-0.12em] text-white/70" aria-label="Captured pieces">{captured.join("")}</span>
          )}
          {plus > 0 && <span className="font-mono text-xs font-bold tracking-normal text-white/60">+{plus}</span>}
        </div>
      </div>
      <div className="ml-auto shrink-0 text-right">
        {result ? (
          <span className="font-mono text-lg font-bold text-gold">{result}</span>
        ) : toMove ? (
          thinking ? (
            <span className="thinking whitespace-nowrap text-sm font-semibold text-gold">thinking<span>.</span><span>.</span><span>.</span></span>
          ) : (
            <span className="text-xs font-semibold uppercase tracking-wider text-gold/80">to move</span>
          )
        ) : null}
      </div>
      {clock != null && <ChessClock secs={clock} running={ticking} active={toMove && !result} />}
    </div>
  );
}

/** The player's game clock, like a broadcast's: gold while it runs, red under five minutes. */
function ChessClock({ secs, running, active }: { secs: number; running: boolean; active: boolean }) {
  const low = secs < 300;
  return (
    <span title={running ? "Clock running (from the Lichess broadcast)" : "Time left after this player's last move"}
      className={`shrink-0 rounded-lg px-2 py-1 font-mono text-sm font-bold tabular-nums ring-1 sm:px-2.5 sm:text-base ${
        active ? (low ? "bg-rose-500/20 text-rose-200 ring-rose-400/50" : "bg-gold/15 text-gold ring-gold/45") : "bg-black/30 text-white/55 ring-white/10"
      }`}>
      {running && <span className="live-dot mr-1.5 inline-block h-1.5 w-1.5 -translate-y-0.5 rounded-full bg-current" />}
      {fmtClock(secs)}
    </span>
  );
}

/**
 * The big moment: the move lands on the board. Shown for a few seconds after
 * a market's move is reported, with confetti if the visitor called it.
 */
export function RevealOverlay({ market, mover, verdict }: {
  market: Market; mover: string; verdict: "win" | "loss" | null;
}) {
  const crowdTop = market.total > 0 ? market.outcomes.reduce((b, o, i) => (o.pool > market.outcomes[b].pool ? i : b), 0) : -1;
  const crowdHit = crowdTop >= 0 && crowdTop === market.winner;
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-black/55 backdrop-blur-[2px]">
      <div className="reveal-in text-center">
        <div className="text-xs font-bold uppercase tracking-[0.3em] text-white/70">{mover} plays</div>
        <div className="font-display text-[88px] font-black leading-none text-gold-gradient drop-shadow-[0_8px_30px_rgba(245,196,81,0.45)] sm:text-[120px]">
          {market.reportedSan}
        </div>
        {verdict === "win" && <div className="mt-3 inline-block rounded-full bg-emerald-400 px-4 py-1.5 text-sm font-black uppercase tracking-wider text-black">You called it! 🎯</div>}
        {verdict === "loss" && <div className="mt-3 inline-block rounded-full bg-white/15 px-4 py-1.5 text-sm font-bold text-white">Not your call this time</div>}
        {verdict === null && market.total > 0 && (
          <div className="mt-3 text-sm font-semibold text-white/80">{crowdHit ? "The crowd saw it coming." : "Nobody's favourite. A surprise!"}</div>
        )}
      </div>
    </div>
  );
}

const CONFETTI_COLORS = ["#f5c451", "#4cc9f0", "#f472b6", "#34d399", "#ffffff", "#ff7a59"];

/** CSS-only confetti burst; positions come from the index so renders stay pure. */
export function Confetti({ burstKey }: { burstKey: number }) {
  return (
    <div key={burstKey} className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {Array.from({ length: 70 }, (_, i) => {
        const left = (i * 37) % 100;
        const dx = (((i * 53) % 40) - 20) * 4;
        const style = {
          left: `${left}%`,
          background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          "--dx": `${dx}px`,
          // Staggered start heights so the burst reads as a shower, not a sheet.
          "--y0": `${-10 - ((i * 29) % 45)}vh`,
          "--rot": `${((i * 97) % 720) - 360}deg`,
          "--dur": `${2.4 + ((i * 13) % 14) / 10}s`,
          "--delay": `${((i * 7) % 10) / 10}s`,
        } as React.CSSProperties;
        return <span key={i} className="confetti-piece" style={style} />;
      })}
    </div>
  );
}
