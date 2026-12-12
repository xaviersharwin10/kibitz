"use client";

import type { Bettor, Market } from "@/lib/chain";
import { gnot } from "@/lib/chain";
import type { Call } from "@/lib/calls";
import { OUTCOME_COLORS } from "./Board";

const AGENT_STYLE: Record<string, { icon: string; color: string; role: string }> = {
  Stockfish: { icon: "⚙️", color: "#4cc9f0", role: "Engine · calculates" },
  Intuition: { icon: "✨", color: "#c084fc", role: "AI · thinks like a human" },
};

/** The machines' calls, shown as commentary-box chat. */
export function Commentary({ market, agents }: { market: Market; agents: Bettor[] }) {
  return (
    <div className="glass rounded-2xl p-5">
      <div className="mb-3 flex items-baseline justify-between">
        <h3 className="font-display text-xl italic text-white">The commentary box</h3>
        <span className="text-xs text-white/40">who you&apos;re up against</span>
      </div>
      {agents.length === 0 ? (
        <p className="text-sm text-white/50">The machines are still thinking about this one…</p>
      ) : (
        <ul className="space-y-3">
          {agents.map((b) => {
            const top = b.amounts.indexOf(Math.max(...b.amounts));
            const st = AGENT_STYLE[b.name] ?? { icon: "🤖", color: "#94a3b8", role: "Agent" };
            const san = market.outcomes[top]?.san;
            const note = prettyNote(b.note);
            return (
              <li key={b.addr} className="fade-up flex gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg ring-1" style={{ background: `${st.color}18`, boxShadow: `inset 0 0 0 1px ${st.color}55` }}>
                  {st.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="font-semibold" style={{ color: st.color }}>{b.name}</span>
                    <span className="text-[11px] text-white/40">{st.role}</span>
                  </div>
                  <div className="mt-1 rounded-xl rounded-tl-sm bg-white/[0.04] px-3 py-2 text-sm text-white/85 ring-1 ring-white/5">
                    {note ? <>&ldquo;{note}&rdquo;</> : <>I&apos;m going with {san}.</>}
                    <div className="mt-1.5 flex items-center gap-2 text-xs text-white/50">
                      <span className="h-2 w-2 rounded-full" style={{ background: OUTCOME_COLORS[top] }} />
                      backs <b className="text-white/80">{top === market.outcomes.length - 1 ? "something else" : san}</b> with {gnot(b.total)} GNOT
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Strip of the last settled moves: what was played, and whether the crowd and you saw it. */
export function CallHistory({ markets, calls }: { markets: Market[]; calls: Record<number, Call> }) {
  const done = markets.filter((m) => m.reportedSan || m.status === "voided");
  return (
    <div className="glass rounded-2xl p-5">
      <div className="mb-3 flex items-baseline justify-between">
        <h3 className="font-display text-xl italic text-white">Recent moves</h3>
        <span className="text-xs text-white/40">✓ the crowd called it</span>
      </div>
      {done.length === 0 ? (
        <p className="text-sm text-white/50">Settled moves will appear here.</p>
      ) : (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {done.map((m) => {
            const fav = m.total > 0 ? m.outcomes.reduce((b, o, i) => (o.pool > m.outcomes[b].pool ? i : b), 0) : -1;
            const crowdHit = fav >= 0 && fav === m.winner;
            const mine = calls[m.id];
            return (
              <div key={m.id} className="w-[104px] shrink-0 rounded-xl bg-white/[0.03] p-2.5 ring-1 ring-white/8">
                <div className="text-[10px] uppercase tracking-wider text-white/40">Move {Math.floor(m.ply / 2) + 1}</div>
                <div className="font-display text-xl font-bold text-white">{m.status === "voided" ? "void" : m.reportedSan}</div>
                <div className="mt-1 flex items-center gap-1.5 text-[11px]">
                  {m.status !== "voided" && fav >= 0 && (
                    <span className={crowdHit ? "text-emerald-300" : "text-white/35"}>{crowdHit ? "✓ crowd" : "✗ crowd"}</span>
                  )}
                  {mine?.result === "win" && <span className="text-gold">· you ✓</span>}
                  {mine?.result === "loss" && <span className="text-white/35">· you ✗</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** "SF d20: Qe4+ +0.70" → "Depth-20 search: Qe4+ is best (+0.70)". */
function prettyNote(note: string): string {
  const sf = note.match(/^SF d(\d+):\s*(\S+)\s*([+-]?[\d.]+|#-?\d+)?/);
  if (sf) return `Depth-${sf[1]} search: ${sf[2]} is best${sf[3] ? ` (${sf[3]})` : ""}`;
  return note.replace(/^LLM:\s*/, "").replace(/^Heuristic \(no LLM key\):\s*/, "");
}
