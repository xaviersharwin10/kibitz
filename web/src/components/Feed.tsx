"use client";

import type { Bettor, Market } from "@/lib/chain";
import { gnot } from "@/lib/chain";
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

/** "SF d20: Qe4+ +0.70" → "Depth-20 search: Qe4+ is best (+0.70)". */
function prettyNote(note: string): string {
  const sf = note.match(/^SF d(\d+):\s*(\S+)\s*([+-]?[\d.]+|#-?\d+)?/);
  if (sf) return `Depth-${sf[1]} search: ${sf[2]} is best${sf[3] ? ` (${sf[3]})` : ""}`;
  return note.replace(/^LLM:\s*/, "").replace(/^Heuristic \(no LLM key\):\s*/, "");
}
