"use client";

import type { Bettor, Market } from "@/lib/chain";
import { gnot } from "@/lib/chain";
import type { Call } from "@/lib/calls";
import { describeMove, pieceGlyph, plyMove } from "@/lib/moves";
import { OUTCOME_COLORS } from "./Board";

const AMOUNTS = [0.1, 0.5, 1, 5];

export function CountdownRing({ secsLeft, windowSec, open, size = 88 }: { secsLeft: number; windowSec: number; open: boolean; size?: number }) {
  const r = size / 2 - 6;
  const c = 2 * Math.PI * r;
  const frac = open && windowSec > 0 ? Math.max(0, Math.min(1, secsLeft / windowSec)) : 0;
  const hot = open && secsLeft <= 10;
  const color = hot ? "#ff4d4d" : "#f5c451";
  return (
    <div className={`relative h-16 w-16 shrink-0 sm:h-[var(--ring)] sm:w-[var(--ring)] ${open && secsLeft <= 5 ? "urgent" : ""}`} style={{ "--ring": `${size}px` } as React.CSSProperties}>
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={6} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={6} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)}
          style={{ transition: "stroke-dashoffset 0.25s linear, stroke 0.3s", filter: `drop-shadow(0 0 6px ${color}99)` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        {open ? (
          <>
            <span className={`font-mono text-2xl font-bold tabular-nums sm:text-3xl ${hot ? "text-[#ff4d4d]" : "text-white"}`}>{secsLeft}</span>
            <span className="mt-0.5 text-[9px] uppercase tracking-[0.2em] text-white/50 sm:mt-1 sm:text-[10px]">sec</span>
          </>
        ) : (
          <span className="text-xl sm:text-2xl">⏳</span>
        )}
      </div>
    </div>
  );
}

type Props = {
  market: Market;
  mover: string; // surname of the player to move
  open: boolean;
  secsLeft: number;
  windowSec: number;
  now: number;
  pick: number | null;
  setPick: (i: number | null) => void;
  setHovered: (i: number | null) => void;
  amount: number;
  setAmount: (a: number) => void;
  multiplier: (i: number) => number;
  addr: string | null;
  walletFound: boolean;
  busy: boolean;
  myCall?: Call;
  myStake?: Bettor;
  onConnect: () => void;
  onBet: () => void;
  onFreeCall: () => void;
  /** Real-money bets are off for this game (a replay on mainnet): free calls only. */
  watchOnly?: boolean;
};

export function CallPanel(p: Props) {
  const m = p.market;
  const settled = m.status === "reported" || m.status === "resolved";
  const callers = m.bettors.length;
  const crowdTop = m.total > 0 ? m.outcomes.reduce((b, o, i) => (o.pool > m.outcomes[b].pool ? i : b), 0) : -1;
  const myOutcomes = new Set<number>();
  p.myStake?.amounts.forEach((a, i) => a > 0 && myOutcomes.add(i));
  if (p.myCall) myOutcomes.add(p.myCall.pick);

  return (
    <div className="glass relative overflow-hidden rounded-2xl p-4 sm:p-5">
      {p.open && <div className="pointer-events-none absolute inset-x-0 top-0 h-px shimmer" />}

      {/* Headline */}
      <div className="flex items-center gap-3 sm:gap-4">
        <CountdownRing secsLeft={p.secsLeft} windowSec={p.windowSec} open={p.open} />
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/50">
            <span className="font-mono text-gold/90">{plyMove(m.ply)}{m.whiteToMove ? "." : "…"}</span> {m.whiteToMove ? "White" : "Black"} to play
          </div>
          <h2 className="font-display text-[22px] leading-tight italic text-white sm:text-[28px]">
            {settled ? (
              <>{p.mover} played <span className="not-italic text-gold-gradient font-bold">{m.reportedSan}</span></>
            ) : m.status === "voided" ? (
              <>Market voided</>
            ) : (
              <>What does {p.mover} play?</>
            )}
          </h2>
          <div className="mt-0.5 text-[13px] text-white/55 sm:text-sm">
            <StatusLine {...p} />
          </div>
        </div>
      </div>

      {/* Pool */}
      <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-black/30 px-3 py-2 ring-1 ring-white/5 sm:mt-4 sm:px-4 sm:py-2.5">
        <span className="text-xs uppercase tracking-[0.18em] text-white/45">Prize pool</span>
        <span className="text-right font-mono text-base font-bold text-gold-soft sm:text-lg">
          {gnot(m.total)} <span className="text-xs font-semibold text-white/50">GNOT</span>
          <span className="ml-2 text-xs font-normal text-white/40">· {callers === 0 ? "no one in yet" : `${callers} ${callers === 1 ? "player" : "players"} in`}</span>
        </span>
      </div>

      {/* Move cards */}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:mt-4 sm:gap-3">
        {m.outcomes.map((o, i) => {
          const isOther = i === m.outcomes.length - 1;
          const won = settled && m.winner === i;
          const lost = settled && m.winner !== i;
          const share = o.shareBps / 100;
          const selected = p.pick === i;
          const mine = myOutcomes.has(i);
          const color = OUTCOME_COLORS[i];
          return (
            <button
              key={i}
              disabled={!p.open}
              onClick={() => p.setPick(selected ? null : i)}
              onMouseEnter={() => p.setHovered(i)}
              onMouseLeave={() => p.setHovered(null)}
              className={`group relative overflow-hidden rounded-xl p-3 text-left sm:p-3.5 transition-all duration-200
                ${selected ? "bg-white/[0.09] ring-2 glow-pulse" : "bg-white/[0.03] ring-1 ring-white/8"}
                ${p.open ? "hover:-translate-y-0.5 hover:bg-white/[0.07] cursor-pointer" : "cursor-default"}
                ${lost ? "opacity-40 saturate-50" : ""} ${won ? "ring-2 glow-pulse" : ""}`}
              style={selected || won ? ({ "--tw-ring-color": won ? "#f5c451" : color } as React.CSSProperties) : undefined}
            >
              {/* crowd share fill */}
              <div className="absolute inset-y-0 left-0 transition-all duration-700 ease-out"
                style={{ width: `${share}%`, background: `linear-gradient(90deg, ${color}22, ${color}10)` }} />
              <div className="relative">
                <div className="flex items-center gap-1.5">
                  <span className="text-xl leading-none" style={{ color }}>{pieceGlyph(o.san, m.whiteToMove)}</span>
                  <div className="ml-auto flex gap-1">
                    {i === crowdTop && <Tag color="#ff7a59">Crowd</Tag>}
                  </div>
                </div>
                <div className={`mt-1.5 font-display font-bold leading-none ${isOther ? "text-xl italic text-white/80 sm:text-2xl" : "text-[28px] text-white sm:text-[34px]"}`}>
                  {isOther ? "Something else" : o.san}
                </div>
                <div className="mt-1 h-4 truncate text-xs text-white/50">{describeMove(o.san)}</div>
                <div className="mt-2 flex items-end justify-between sm:mt-3">
                  <div className="text-xs text-white/55">
                    <span className="font-mono font-semibold text-white/85">{share.toFixed(0)}%</span> of pool
                  </div>
                  {p.open ? (
                    <div className="text-right">
                      <div className="text-[10px] uppercase tracking-wider text-white/40">pays</div>
                      <div className="font-mono text-base font-bold" style={{ color }}>×{p.multiplier(i).toFixed(2)}</div>
                    </div>
                  ) : won ? (
                    <span className="rounded-full bg-gold px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-black">Played ✓</span>
                  ) : null}
                </div>
              </div>
              {mine && (
                <span className="absolute inset-x-0 bottom-0 bg-white py-0.5 text-center text-[9px] font-black uppercase tracking-[0.2em] text-black">
                  ★ Your call
                </span>
              )}
            </button>
          );
        })}
      </div>

      {settled && m.winner === m.outcomes.length - 1 && (
        <p className="mt-3 text-sm text-white/60">
          <b className="text-white">{m.reportedSan}</b> wasn&apos;t in the top three, so <b className="text-white">Something else</b> wins.
        </p>
      )}

      {/* Bet slip */}
      {p.open && <BetSlip {...p} />}
      {!p.open && p.myCall && <Ticket call={p.myCall} market={m} />}
    </div>
  );
}

function BetSlip(p: Props) {
  const m = p.market;
  const san = p.pick != null ? (p.pick === m.outcomes.length - 1 ? "something else" : m.outcomes[p.pick].san) : "";
  const canBet = !!p.addr && !p.watchOnly;
  const win = p.pick != null ? p.amount * p.multiplier(p.pick) : 0;
  return (
    <div className="mt-4 space-y-3 border-t border-white/8 pt-4 sm:mt-5">
      {p.pick == null ? (
        <div className="rounded-xl border border-dashed border-white/15 px-4 py-4 text-center text-sm text-white/55">
          Tap a move above, or <b className="text-white/80">drag a piece on the board</b> to make your call.
        </div>
      ) : (
        <>
          {canBet && (
            <div className="flex items-center gap-2">
              {AMOUNTS.map((a) => (
                <button key={a} onClick={() => p.setAmount(a)}
                  className={`flex-1 rounded-lg py-2 font-mono text-sm font-bold transition ${p.amount === a ? "bg-white text-black" : "bg-white/5 text-white/80 ring-1 ring-white/10 hover:bg-white/10"}`}>
                  {a}
                </button>
              ))}
              <span className="pl-1 text-xs text-white/40">GNOT</span>
            </div>
          )}
          {canBet ? (
            <button disabled={p.busy} onClick={p.onBet}
              className="group relative w-full overflow-hidden rounded-xl bg-gradient-to-b from-[#ffd877] to-[#e8a92a] py-3.5 text-black shadow-[0_10px_30px_-10px_rgba(245,196,81,0.8)] transition enabled:hover:brightness-110 enabled:active:scale-[0.99] disabled:opacity-50">
              <span className="relative z-10 block text-base font-black tracking-tight">
                {p.busy ? "Confirm in Adena…" : `Lock in ${san} · ${p.amount} GNOT`}
              </span>
              {!p.busy && <span className="relative z-10 block text-xs font-semibold text-black/60">wins ≈ {win.toFixed(2)} GNOT if {p.market.whiteToMove ? "White" : "Black"} plays it</span>}
              <span className="absolute inset-0 shimmer opacity-60" />
            </button>
          ) : (
            <>
              {p.myCall?.pick === p.pick ? (
                <div className="w-full rounded-xl bg-emerald-400/15 py-3.5 text-center ring-1 ring-emerald-400/40">
                  <span className="block text-base font-black text-emerald-300">✓ You called {san}</span>
                  <span className="block text-xs text-white/55">Changed your mind? Pick another move.</span>
                </div>
              ) : (
                <button onClick={p.onFreeCall}
                  className="relative w-full overflow-hidden rounded-xl bg-gradient-to-b from-[#ffd877] to-[#e8a92a] py-3.5 text-black shadow-[0_10px_30px_-10px_rgba(245,196,81,0.8)] transition hover:brightness-110 active:scale-[0.99]">
                  <span className="relative z-10 block text-base font-black tracking-tight">{p.myCall ? `Switch my call to ${san}` : `Call ${san}: free`}</span>
                  <span className="relative z-10 block text-xs font-semibold text-black/60">build your streak · no wallet needed</span>
                  <span className="absolute inset-0 shimmer opacity-60" />
                </button>
              )}
              {p.watchOnly ? (
                <p className="text-center text-xs text-white/50">
                  Replays are free to play here. Real GNOT goes on <b className="text-white/75">live games</b> only.
                </p>
              ) : (
                <button onClick={p.onConnect}
                  className="w-full rounded-xl bg-white/5 py-2.5 text-sm font-semibold text-white/85 ring-1 ring-white/10 transition hover:bg-white/10">
                  {p.walletFound ? "Connect Adena" : "Connect a wallet"} to put GNOT on it
                </button>
              )}
            </>
          )}
          {canBet && (
            <button onClick={p.onFreeCall} className="w-full text-center text-xs text-white/40 underline-offset-2 hover:text-white/70 hover:underline">
              or just call it for free
            </button>
          )}
        </>
      )}
      {p.myStake && (
        <div className="text-center text-xs text-white/50">
          You have <b className="text-white/80">{gnot(p.myStake.total)} GNOT</b> in this market.
        </div>
      )}
    </div>
  );
}

function Ticket({ call, market: m }: { call: Call; market: Market }) {
  const settled = m.status === "reported" || m.status === "resolved";
  const hit = settled && m.winner === call.pick;
  return (
    <div className={`mt-5 flex items-center gap-3 rounded-xl px-4 py-3 ring-1 ${settled ? (hit ? "bg-emerald-500/10 ring-emerald-400/40" : "bg-white/[0.03] ring-white/10") : "bg-white/[0.04] ring-white/10"}`}>
      <span className="text-2xl">{settled ? (hit ? "🎯" : "🫠") : "🎟️"}</span>
      <div className="text-sm">
        <div className="font-semibold text-white">
          Your call: {call.san}{call.kind === "bet" && call.amount ? ` · ${call.amount} GNOT` : " · free"}
        </div>
        <div className="text-white/55">
          {!settled ? "Locked in. Waiting for the move…" : hit ? "You called it!" : `Not this time: it was ${m.reportedSan}.`}
        </div>
      </div>
    </div>
  );
}

function StatusLine(p: Props) {
  const m = p.market;
  if (p.open) return <>Call it before the clock runs out.</>;
  switch (m.status) {
    case "open":
      return <span className="thinking">Betting closed. {p.mover} is thinking<span>.</span><span>.</span><span>.</span></span>;
    case "reported": {
      const left = Math.max(0, Math.ceil(m.disputeUntil - p.now));
      return <>Settling in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} (dispute window)</>;
    }
    case "disputed":
      return <>Disputed: under review</>;
    case "resolved":
      return <>Settled. Winners are paid automatically.</>;
    case "voided":
      return <>{m.voidReason}. Every stake is refunded.</>;
  }
}

function Tag({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="rounded-full px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider" style={{ color, background: `${color}1f`, boxShadow: `inset 0 0 0 1px ${color}55` }}>
      {children}
    </span>
  );
}

