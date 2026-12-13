"use client";

import type { Leaderboard } from "@/lib/chain";
import { shortAddr, signedGnot } from "@/lib/chain";

/** Top players by realized profit. */
export function LeaderTable({ lb, me }: { lb: Leaderboard; me: string | null }) {
  const top = [...lb.players].sort((a, b) => b.pnl - a.pnl).slice(0, 8);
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
