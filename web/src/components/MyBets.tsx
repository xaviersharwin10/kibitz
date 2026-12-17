"use client";
// "My bets" drawer: every bet this wallet placed on this network, newest first,
// with what happened. Opened from the wallet menu.
import { useEffect } from "react";
import { gnot, signedGnot, type Game } from "@/lib/chain";
import { config, txUrl } from "@/lib/config";
import { surname } from "@/lib/moves";
import { betTotals, type MyBet } from "@/lib/mybets";

const BADGE: Record<MyBet["state"], { text: string; cls: string }> = {
  open: { text: "Betting open", cls: "bg-sky-400/15 text-sky-200 ring-sky-300/30" },
  waiting: { text: "Waiting for the move", cls: "bg-white/5 text-white/60 ring-white/10" },
  won: { text: "Won", cls: "bg-emerald-400/15 text-emerald-200 ring-emerald-300/40" },
  lost: { text: "Lost", cls: "bg-rose-500/15 text-rose-200 ring-rose-400/30" },
  refund: { text: "Refunded", cls: "bg-white/5 text-white/70 ring-white/15" },
  unknown: { text: "Checking…", cls: "bg-white/5 text-white/45 ring-white/10" },
};

/** Market ply (1-based, the move being called) → "47…" / "47." */
const moveLabel = (ply: number) => `${Math.floor((ply + 1) / 2)}${ply % 2 === 0 ? "…" : "."}`;

export function MyBets({ bets, error, games, onClose, onPick }: {
  bets: MyBet[] | null; error: string | null; games: Game[];
  onClose: () => void; onPick: (gameId: number) => void;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);
  const t = bets ? betTotals(bets) : null;
  const gameOf = (id: number | null) => games.find((g) => g.id === id);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm" onMouseDown={onClose}>
      <aside
        role="dialog" aria-label="My bets"
        onMouseDown={(e) => e.stopPropagation()}
        className="fade-up flex h-full w-[min(100vw,420px)] flex-col bg-ink-800/95 shadow-2xl ring-1 ring-white/10"
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="font-display text-2xl italic text-white">My bets</h2>
            <p className="text-xs text-white/45">On {config.chainName} ({config.chainId}), read from the chain.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-full px-2 py-1 text-white/40 hover:bg-white/10 hover:text-white">✕</button>
        </div>

        {t && bets && bets.length > 0 && (
          <div className="grid grid-cols-3 gap-2 border-b border-white/10 px-5 py-3 text-center">
            <div>
              <div className={`font-mono text-lg font-bold ${t.net > 0 ? "text-emerald-300" : t.net < 0 ? "text-rose-300" : "text-white"}`}>{signedGnot(t.net)}</div>
              <div className="text-[10px] uppercase tracking-widest text-white/40">GNOT net</div>
            </div>
            <div>
              <div className="font-mono text-lg font-bold text-white">{t.won}<span className="text-white/35"> / </span>{t.won + t.lost}</div>
              <div className="text-[10px] uppercase tracking-widest text-white/40">Calls won</div>
            </div>
            <div>
              <div className="font-mono text-lg font-bold text-white">{gnot(t.pending)}</div>
              <div className="text-[10px] uppercase tracking-widest text-white/40">GNOT in play</div>
            </div>
          </div>
        )}

        <div className="flex-1 space-y-2 overflow-y-auto px-4 py-3">
          {bets == null && !error && <p className="px-1 py-6 text-center text-sm text-white/50">Loading your bets…</p>}
          {error && !bets && <p className="px-1 py-6 text-center text-sm text-rose-200">Couldn&apos;t load your bets ({error}). Retrying…</p>}
          {bets && bets.length === 0 && (
            <p className="px-1 py-6 text-center text-sm text-white/50">No bets yet on {config.chainName}. Pick a move on an open market to place one.</p>
          )}
          {bets?.map((b) => {
            const g = gameOf(b.gameId);
            const badge = BADGE[b.state];
            const net = b.payout - b.staked;
            return (
              <div key={b.market} className="rounded-xl bg-white/[0.03] ring-1 ring-white/5 transition hover:bg-white/[0.06]">
              <button
                disabled={b.gameId == null}
                onClick={() => b.gameId != null && onPick(b.gameId)}
                className="w-full px-4 pb-1.5 pt-3 text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs text-white/50">
                    {g ? <>{surname(g.white)} vs {surname(g.black)}</> : b.gameId != null ? `Game #${b.gameId}` : "Market"}
                    {b.ply != null && <> · move {moveLabel(b.ply)}</>}
                    <span className="text-white/30"> · #{b.market}</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1 ${badge.cls}`}>{badge.text}</span>
                </div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="text-sm text-white">
                    <b>{b.picks.join(" + ")}</b>
                    <span className="text-white/50"> · {gnot(b.staked, 4)} GNOT</span>
                  </span>
                  {(b.state === "won" || b.state === "lost") && (
                    <span className={`font-mono text-sm font-bold ${net > 0 ? "text-emerald-300" : net < 0 ? "text-rose-300" : "text-white/70"}`}>{signedGnot(net, 4)}</span>
                  )}
                </div>
                {(b.playedSan || b.state === "refund") && (
                  <div className="mt-0.5 text-xs text-white/45">
                    {b.playedSan && <>Played: <b className="text-white/75">{b.playedSan}</b></>}
                    {b.state === "won" && <> · {gnot(b.payout, 4)} GNOT {b.final ? "paid back" : "coming to your wallet"}</>}
                    {b.state === "refund" && <>{b.playedSan && " · "}{b.voided ? "Market voided" : "Nobody called it"}, stake {b.final ? "returned" : "being returned"}</>}
                  </div>
                )}
              </button>
              <div className="flex flex-wrap gap-x-3 gap-y-1 px-4 pb-2.5 text-[11px] font-semibold">
                {b.betTxs.map((h, i) => (
                  <a key={h} href={txUrl(h)} target="_blank" rel="noreferrer" className="text-sky-300/80 hover:text-sky-200 hover:underline">
                    {b.betTxs.length > 1 ? `Bet ${i + 1} tx ↗` : "Bet tx ↗"}
                  </a>
                ))}
                {b.payoutTx ? (
                  <a href={txUrl(b.payoutTx)} target="_blank" rel="noreferrer" className="text-emerald-300/90 hover:text-emerald-200 hover:underline">
                    {b.state === "refund" ? "Refund tx ↗" : "Payout tx ↗"}
                  </a>
                ) : (b.state === "won" || b.state === "refund") && (
                  <span className="font-normal text-white/35">payout pending…</span>
                )}
              </div>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
