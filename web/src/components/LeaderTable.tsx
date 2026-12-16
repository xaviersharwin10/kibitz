"use client";

import { useState } from "react";
import type { Leaderboard } from "@/lib/chain";
import { shortAddr, signedGnot } from "@/lib/chain";

type Player = Leaderboard["players"][number];
type Tab = "profit" | "accuracy";

const TOP = 8;
/** Accuracy needs a few calls to mean anything. */
const MIN_BETS = 5;
const NAME_MAX = 24;

/** What the realm keeps of a name (it drops other characters), so the
 *  preview matches what gets stored. */
const cleanName = (s: string) => s.replace(/[^a-zA-Z0-9 +\-=.,:;%/#!?@()']/g, "").slice(0, NAME_MAX).trim();

const accuracy = (p: Player) => (p.bets ? p.wins / p.bets : 0);

/** Top players by realized profit or by how often they call it right,
 *  with your own rank always shown and a way to name yourself. */
export function LeaderTable({ lb, me, busy, onSetName }: {
  lb: Leaderboard; me: string | null; busy?: boolean; onSetName?: (name: string) => Promise<void>;
}) {
  const [tab, setTab] = useState<Tab>("profit");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const ranked = tab === "profit"
    ? lb.players.filter((p) => p.bets > 0).sort((a, b) => b.pnl - a.pnl || b.wins - a.wins)
    : lb.players.filter((p) => p.bets >= MIN_BETS).sort((a, b) => accuracy(b) - accuracy(a) || b.wins - a.wins);
  const top = ranked.slice(0, TOP);
  const myIdx = me ? ranked.findIndex((p) => p.addr === me) : -1;
  const mine = me ? lb.players.find((p) => p.addr === me) : undefined;

  async function save() {
    const n = cleanName(draft);
    if (!n || !onSetName) return;
    try {
      await onSetName(n);
      setEditing(false);
    } catch {
      /* the caller shows the error; keep the form open */
    }
  }

  const row = (p: Player, rank: number) => (
    <li key={p.addr} className={`flex items-center gap-3 rounded-lg px-2.5 py-2 ${p.addr === me ? "bg-gold/10 ring-1 ring-gold/40" : "bg-white/[0.02]"}`}>
      <span className={`w-6 text-center font-mono text-sm font-bold ${rank === 1 ? "text-gold" : "text-white/40"}`}>{rank}</span>
      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
        {p.name || shortAddr(p.addr)}{p.addr === me && <span className="ml-1.5 text-xs text-gold">you</span>}
      </span>
      {tab === "profit" ? (
        <>
          <span className="text-xs text-white/40" title="markets won / bets placed">{p.wins}/{p.bets}</span>
          <span className={`w-16 text-right font-mono text-sm font-bold ${p.pnl >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{signedGnot(p.pnl)}</span>
        </>
      ) : (
        <>
          <span className="text-xs text-white/40" title="markets won / bets placed">{p.wins}/{p.bets}</span>
          <span className="w-16 text-right font-mono text-sm font-bold text-sky-300">{Math.round(accuracy(p) * 100)}%</span>
        </>
      )}
    </li>
  );

  return (
    <div className="glass rounded-2xl p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="font-display text-xl italic text-white">Leaderboard</h3>
        <div className="flex rounded-full bg-white/5 p-0.5 text-xs font-semibold ring-1 ring-white/10">
          {(["profit", "accuracy"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`rounded-full px-3 py-1 transition ${tab === t ? "bg-white text-black" : "text-white/60 hover:text-white"}`}>
              {t === "profit" ? "Profit" : "Accuracy"}
            </button>
          ))}
        </div>
      </div>
      <p className="mb-2 text-[11px] text-white/40">
        {tab === "profit" ? "GNOT won minus GNOT staked, over settled markets." : `Share of bets that called the move, among players with ${MIN_BETS}+ bets.`}
      </p>

      {top.length === 0 ? (
        <p className="text-sm text-white/50">
          {tab === "profit" ? "No one on the board yet. Make the first call." : `Nobody has ${MIN_BETS} bets yet.`}
        </p>
      ) : (
        <ol className="space-y-1.5">
          {top.map((p, i) => row(p, i + 1))}
          {myIdx >= TOP && (
            <>
              <li className="text-center text-xs leading-none text-white/25">⋯</li>
              {row(ranked[myIdx], myIdx + 1)}
            </>
          )}
        </ol>
      )}
      {me && myIdx < 0 && (
        <p className="mt-2 text-xs text-white/45">
          {tab === "accuracy" && mine && mine.bets > 0
            ? `You're on the accuracy board after ${MIN_BETS} bets (${mine.bets} so far).`
            : "You're not ranked yet: place a bet to get on the board."}
        </p>
      )}

      {me && onSetName && (
        <div className="mt-3 border-t border-white/8 pt-3">
          {editing ? (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
              <input autoFocus value={draft} maxLength={NAME_MAX} onChange={(e) => setDraft(e.target.value)} placeholder="Your name"
                className="min-w-0 flex-1 rounded-lg bg-white/5 px-3 py-1.5 text-sm text-white ring-1 ring-white/15 outline-none placeholder:text-white/30 focus:ring-gold/60" />
              <button type="submit" disabled={busy || !cleanName(draft)}
                className="rounded-lg bg-gold px-3 py-1.5 text-sm font-black text-black transition enabled:hover:brightness-110 disabled:opacity-40">
                {busy ? "Confirm…" : "Save"}
              </button>
              <button type="button" onClick={() => setEditing(false)} className="px-1 text-xs text-white/50 hover:text-white">Cancel</button>
            </form>
          ) : (
            <button onClick={() => { setDraft(mine?.name ?? ""); setEditing(true); }}
              className="text-xs font-semibold text-white/55 underline-offset-2 hover:text-white hover:underline">
              {mine?.name ? `✎ Change your name (${mine.name})` : "✎ Put your name on the board"}
            </button>
          )}
          {editing && draft && cleanName(draft) !== draft.trim() && (
            <p className="mt-1 text-[11px] text-white/40">Saved as “{cleanName(draft)}” (letters, digits and simple punctuation only).</p>
          )}
        </div>
      )}
    </div>
  );
}
