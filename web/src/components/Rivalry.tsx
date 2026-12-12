"use client";

import type { Leaderboard } from "@/lib/chain";
import { shortAddr, signedGnot } from "@/lib/chain";

/** The headline rivalry: a tug-of-war between humans and the two machines. */
export function VersusBar({ lb, mine }: { lb: Leaderboard; mine?: { made: number; wins: number; streak: number } }) {
  const h = lb.humans;
  const m = lb.machines;
  const hRate = h.markets ? h.wins / h.markets : 0;
  const mRate = m.markets ? m.wins / m.markets : 0;
  // Bar position: share of "wins" between the sides, 50/50 when nobody played.
  const total = h.wins + m.wins;
  const humanShare = total > 0 ? (h.wins / total) * 100 : 50;
  return (
    <div className="glass rounded-2xl p-5">
      <div className="flex items-center justify-between gap-4">
        <Side label="Humans" emoji="🧠" color="#ff7a59" wins={h.wins} markets={h.markets} pnl={h.pnl} rate={hRate} />
        <div className="text-center">
          <div className="font-display text-2xl italic text-white/90">vs</div>
          <div className="text-[10px] uppercase tracking-[0.2em] text-white/40">markets won</div>
        </div>
        <Side label="Machines" emoji="🤖" color="#4cc9f0" wins={m.wins} markets={m.markets} pnl={m.pnl} rate={mRate} right />
      </div>
      <div className="relative mt-4 h-3 overflow-hidden rounded-full bg-[#4cc9f0]/25">
        <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#ff9f80] to-[#ff7a59] transition-all duration-1000"
          style={{ width: `${humanShare}%` }} />
        <div className="absolute inset-y-0 right-0 rounded-full bg-gradient-to-l from-[#8be3ff] to-[#4cc9f0] transition-all duration-1000"
          style={{ width: `${100 - humanShare}%` }} />
        <div className="absolute inset-y-[-3px] w-1 rounded-full bg-white shadow-[0_0_10px_white] transition-all duration-1000" style={{ left: `calc(${humanShare}% - 2px)` }} />
      </div>
      {mine && mine.made > 0 && (
        <p className="mt-3 text-center text-xs text-white/45">
          Your free calls on this device: <b className="text-white/80">{mine.wins}/{mine.made}</b>
          {mine.streak > 0 && <> · <span className="text-gold">🔥 {mine.streak} in a row</span></>}
        </p>
      )}
      <p className="mt-2 text-center text-sm text-white/55">
        {h.markets === 0
          ? "The machines haven't faced a single human yet. Be the first."
          : hRate > mRate
            ? "Humanity is ahead. Keep it that way."
            : "The machines are winning. Can you out-read a grandmaster better than Stockfish?"}
      </p>
    </div>
  );
}

function Side({ label, emoji, color, wins, markets, pnl, rate, right }: {
  label: string; emoji: string; color: string; wins: number; markets: number; pnl: number; rate: number; right?: boolean;
}) {
  return (
    <div className={right ? "text-right" : ""}>
      <div className="whitespace-nowrap text-xs font-bold uppercase tracking-[0.2em]" style={{ color }}>{emoji} {label}</div>
      <div className="font-mono text-4xl font-black text-white tabular-nums">{wins}</div>
      <div className="text-xs text-white/45">{markets ? `${Math.round(rate * 100)}% hit rate` : "no calls yet"}</div>
      <div className={`whitespace-nowrap font-mono text-xs ${pnl >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{signedGnot(pnl)} GNOT</div>
    </div>
  );
}

export function LeaderTable({ lb, me, showAI }: { lb: Leaderboard; me: string | null; showAI: boolean }) {
  // With AI insights off, the seeding agents are market plumbing, not players.
  const top = lb.players.filter((p) => showAI || !p.agent).sort((a, b) => b.pnl - a.pnl).slice(0, 8);
  return (
    <div className="glass rounded-2xl p-5">
      <div className="mb-3 flex items-baseline justify-between">
        <h3 className="font-display text-xl italic text-white">Leaderboard</h3>
        <span className="text-xs text-white/40">profit in GNOT</span>
      </div>
      {top.length === 0 ? (
        <p className="text-sm text-white/50">No one on the board yet. Make the first call.</p>
      ) : (
        <ol className="space-y-1.5">
          {top.map((p, i) => (
            <li key={p.addr} className={`flex items-center gap-3 rounded-lg px-2.5 py-2 ${p.addr === me ? "bg-gold/10 ring-1 ring-gold/40" : "bg-white/[0.02]"}`}>
              <span className={`w-5 text-center font-mono text-sm font-bold ${i === 0 ? "text-gold" : "text-white/40"}`}>{i + 1}</span>
              {showAI && <span className="text-lg">{p.agent ? "🤖" : "🧠"}</span>}
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
                {p.name || shortAddr(p.addr)}{p.addr === me && <span className="ml-1.5 text-xs text-gold">you</span>}
              </span>
              <span className="text-xs text-white/40">{p.wins}/{p.bets}</span>
              <span className={`w-16 text-right font-mono text-sm font-bold ${p.pnl >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                {signedGnot(p.pnl)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
