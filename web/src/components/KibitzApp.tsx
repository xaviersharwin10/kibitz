"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, gnot, shortAddr, type Claimable, type Game, type Leaderboard, type Market, type Params } from "@/lib/chain";
import { callRealm, connect, hasAdena } from "@/lib/adena";
import { config, realmWebPath } from "@/lib/config";
import { Board, OUTCOME_COLORS } from "./Board";

const POLL_MS = 3000;
const AMOUNTS = [0.1, 0.5, 1, 5];

// chainClock keeps a local estimate of chain time (seconds), so the betting
// countdown follows block time, not the visitor's clock.
function useChainClock(serverNow: number | undefined) {
  const skew = useRef(0);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (serverNow) skew.current = serverNow - Date.now() / 1000;
  }, [serverNow]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000 + skew.current), 250);
    return () => clearInterval(t);
  }, []);
  return now;
}

export default function KibitzApp() {
  const [params, setParams] = useState<Params | null>(null);
  const [games, setGames] = useState<Game[]>([]);
  const [gameId, setGameId] = useState<number | null>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [market, setMarket] = useState<Market | null>(null);
  const [recent, setRecent] = useState<Market[]>([]);
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [addr, setAddr] = useState<string | null>(null);
  // window.adena only exists in the browser (and the extension may inject it
  // late), so read it after mount; reading it during render breaks hydration.
  const [walletFound, setWalletFound] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [claims, setClaims] = useState<Claimable[]>([]);
  const [pick, setPick] = useState<number | null>(null);
  const [amount, setAmount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const now = useChainClock(market?.now ?? game?.now);

  const loadGames = useCallback(async () => {
    const [p, gs, lb] = await Promise.all([api.params(), api.games(20), api.leaderboard()]);
    setParams(p);
    setGames(gs);
    setBoard(lb);
    // Game selection: ?game=N, else the newest live game, else the newest.
    const fromUrl = Number(new URLSearchParams(window.location.search).get("game"));
    setGameId((cur) => cur ?? (fromUrl > 0 ? fromUrl : null) ?? (gs.find((g) => g.status === "live") ?? gs[0])?.id ?? null);
  }, []);

  const loadGame = useCallback(async (id: number) => {
    const g = await api.game(id);
    setGame(g);
    const current = g.openMarket || g.markets[g.markets.length - 1];
    if (current) {
      const m = await api.market(current);
      setMarket((prev) => {
        if (prev?.id !== m.id) setPick(null);
        return m;
      });
    } else {
      setMarket(null);
    }
  }, []);

  const loadRecent = useCallback(async (g: Game) => {
    const ids = g.markets.filter((id) => id !== g.openMarket).slice(-8).reverse();
    setRecent(await Promise.all(ids.map((id) => api.market(id))));
  }, []);

  const loadWallet = useCallback(async (a: string) => {
    const [b, c] = await Promise.all([api.balance(a), api.claimable(a)]);
    setBalance(b);
    setClaims(c);
  }, []);

  useEffect(() => {
    const check = () => setWalletFound(hasAdena());
    const ts = [0, 1000, 3000].map((ms) => setTimeout(check, ms));
    return () => ts.forEach(clearTimeout);
  }, []);

  // Polling loops.
  useEffect(() => {
    let stop = false;
    const run = async () => {
      try {
        await loadGames();
        setRpcError(null);
      } catch (e) {
        setRpcError(String((e as Error).message));
      }
      if (!stop) setTimeout(run, 15000);
    };
    run();
    return () => { stop = true; };
  }, [loadGames]);

  useEffect(() => {
    if (!gameId) return;
    let stop = false;
    const run = async () => {
      try {
        await loadGame(gameId);
        setRpcError(null);
      } catch (e) {
        setRpcError(String((e as Error).message));
      }
      if (!stop) setTimeout(run, POLL_MS);
    };
    run();
    return () => { stop = true; };
  }, [gameId, loadGame]);

  const marketCount = game?.markets.length ?? 0;
  const gameStatus = game?.status;
  useEffect(() => {
    if (!game) return;
    const t = setTimeout(() => loadRecent(game).catch(() => {}), 0);
    return () => clearTimeout(t);
    // Refresh the history when a market is added or a report lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.id, marketCount, game?.ply, gameStatus, loadRecent]);

  useEffect(() => {
    if (!addr) return;
    const first = setTimeout(() => loadWallet(addr).catch(() => {}), 0);
    const t = setInterval(() => loadWallet(addr).catch(() => {}), 10000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [addr, loadWallet]);

  const flash = (kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
    setTimeout(() => setToast(null), 6000);
  };

  async function onConnect() {
    try {
      setAddr(await connect());
    } catch (e) {
      flash("err", (e as Error).message);
    }
  }

  async function onBet() {
    if (!addr || !market || pick == null) return;
    setBusy(true);
    try {
      const ugnot = Math.round(amount * 1_000_000);
      await callRealm(addr, "Bet", [String(market.id), String(pick)], ugnot);
      flash("ok", `Bet ${amount} GNOT on ${market.outcomes[pick].san}`);
      await Promise.all([loadGame(market.gameId), loadWallet(addr)]);
    } catch (e) {
      flash("err", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onClaim(id: number) {
    if (!addr) return;
    setBusy(true);
    try {
      await callRealm(addr, "Claim", [String(id)]);
      flash("ok", `Claimed market #${id}`);
      await loadWallet(addr);
    } catch (e) {
      flash("err", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const open = market && market.status === "open" && now > 0 && now < market.closeAt;
  const secsLeft = market ? Math.max(0, Math.ceil(market.closeAt - now)) : 0;
  const windowSec = market ? market.closeAt - market.openedAt : 60;
  const showFen = market && market.status === "open" ? market.fen : game?.fen;

  const myStake = useMemo(() => market?.bettors.find((b) => b.addr === addr), [market, addr]);
  const agents = useMemo(() => market?.bettors.filter((b) => b.agent) ?? [], [market]);

  // Payout multiplier if the user adds `amount` to outcome i.
  const multiplier = (i: number) => {
    if (!market) return 0;
    const x = amount * 1_000_000;
    const pool = market.outcomes[i].pool + x;
    return ((market.total + x) * (1 - (params?.feeBps ?? 0) / 10000)) / pool;
  };

  return (
    <div className="min-h-screen bg-[#161512] text-stone-100">
      <header className="border-b border-white/10 bg-[#1f1d1a]">
        <div className="mx-auto max-w-6xl px-4 py-3 flex items-center gap-4">
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-black tracking-tight">♞ Kibitz</span>
            <span className="hidden sm:inline text-sm text-stone-400">Call the next move.</span>
          </div>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden md:inline rounded-full bg-emerald-900/40 px-2 py-0.5 text-emerald-300 ring-1 ring-emerald-700/50">
              {config.chainId}
            </span>
            {addr ? (
              <span className="rounded-md bg-white/5 px-3 py-1.5 font-mono">
                {shortAddr(addr)} · {balance == null ? "…" : gnot(balance)} GNOT
              </span>
            ) : (
              <button onClick={onConnect} className="rounded-md bg-emerald-600 px-3 py-1.5 font-semibold hover:bg-emerald-500">
                {walletFound ? "Connect Adena" : "Connect wallet"}
              </button>
            )}
          </div>
        </div>
      </header>

      {toast && (
        <div className={`fixed right-4 top-16 z-50 max-w-sm rounded-md px-4 py-3 text-sm shadow-xl ${toast.kind === "ok" ? "bg-emerald-700" : "bg-rose-700"}`}>
          {toast.text}
        </div>
      )}

      <main className="mx-auto max-w-6xl px-4 py-6 space-y-6">
        {rpcError && (
          <div className="rounded-md bg-rose-900/40 px-4 py-2 text-sm text-rose-200 ring-1 ring-rose-700/50">
            Can&apos;t reach the chain right now ({rpcError}). Retrying…
          </div>
        )}

        <GamePicker games={games} gameId={gameId} onPick={(id) => { setGameId(id); setRecent([]); setMarket(null); window.history.replaceState(null, "", `?game=${id}`); }} />

        {!game ? (
          <div className="py-24 text-center text-stone-400">{games.length === 0 && params ? "No games yet. The relayer opens one when a broadcast or replay starts." : "Loading the board from the chain…"}</div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
            <section className="space-y-3">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <div className="text-xs uppercase tracking-wider text-stone-400">{game.mode === "replay" ? "Replay" : "Live"} · game #{game.id}</div>
                  <h1 className="text-xl font-bold">
                    <span className="text-white">{game.white}</span> <span className="text-stone-500">vs</span> <span className="text-stone-300">{game.black}</span>
                  </h1>
                </div>
                <div className="text-right text-sm text-stone-400">
                  ply {game.ply}
                  {game.lastSan && <> · last <span className="font-semibold text-stone-200">{game.lastSan}</span></>}
                  {game.status === "finished" && <div className="font-bold text-amber-300">Final: {game.result || "ended"}</div>}
                </div>
              </div>
              <Board
                fen={showFen || "start"}
                lastUci={game.lastUci}
                candidates={market?.status === "open" ? market.outcomes.map((o) => o.uci) : []}
                selected={pick}
              />
            </section>

            <section className="space-y-4">
              {market ? (
                <MarketCard
                  market={market}
                  open={!!open}
                  secsLeft={secsLeft}
                  windowSec={windowSec}
                  pick={pick}
                  setPick={setPick}
                  multiplier={multiplier}
                />
              ) : (
                <div className="rounded-xl bg-[#262421] p-5 text-stone-400 ring-1 ring-white/10">
                  Markets open from ply {game.startPly}. Opening moves are played instantly.
                </div>
              )}

              {market && open && (
                <div className="rounded-xl bg-[#262421] p-4 ring-1 ring-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Bet slip</span>
                    {myStake && <span className="text-xs text-stone-400">your stake: {gnot(myStake.total)} GNOT</span>}
                  </div>
                  <div className="flex gap-2">
                    {AMOUNTS.map((a) => (
                      <button key={a} onClick={() => setAmount(a)}
                        className={`flex-1 rounded-md py-1.5 text-sm font-semibold ring-1 ${amount === a ? "bg-emerald-600 ring-emerald-400" : "bg-white/5 ring-white/10 hover:bg-white/10"}`}>
                        {a}
                      </button>
                    ))}
                  </div>
                  <input type="number" min={(params?.minBet ?? 100000) / 1e6} max={(params?.maxBet ?? 1e7) / 1e6} step={0.1}
                    value={amount} onChange={(e) => setAmount(Number(e.target.value))}
                    className="w-full rounded-md bg-black/30 px-3 py-2 text-right font-mono ring-1 ring-white/10" />
                  {!addr ? (
                    <button onClick={onConnect} className="w-full rounded-md bg-emerald-600 py-2.5 font-bold hover:bg-emerald-500">
                      Connect Adena to bet
                    </button>
                  ) : (
                    <button disabled={busy || pick == null} onClick={onBet}
                      className="w-full rounded-md bg-emerald-600 py-2.5 font-bold enabled:hover:bg-emerald-500 disabled:opacity-40">
                      {pick == null ? "Pick a move" : busy ? "Signing…" : `Bet ${amount} GNOT on ${market.outcomes[pick].san} · pays ×${multiplier(pick).toFixed(2)}`}
                    </button>
                  )}
                  <p className="text-xs text-stone-500">
                    Parimutuel: winners split the whole pool pro-rata. If the move is reported before betting closes, the market is voided and refunded.
                  </p>
                </div>
              )}

              {agents.length > 0 && (
                <div className="rounded-xl bg-[#262421] p-4 ring-1 ring-white/10">
                  <div className="mb-2 font-semibold">🤖 The machines say</div>
                  <ul className="space-y-2 text-sm">
                    {agents.map((b) => {
                      const top = b.amounts.indexOf(Math.max(...b.amounts));
                      return (
                        <li key={b.addr} className="flex items-start gap-2">
                          <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: OUTCOME_COLORS[top] }} />
                          <div>
                            <span className="font-semibold">{b.name || shortAddr(b.addr)}</span>{" "}
                            <span className="text-stone-400">backs {market?.outcomes[top]?.san} ({gnot(b.total)} GNOT)</span>
                            {b.note && <div className="text-xs text-stone-500 italic">“{b.note}”</div>}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {addr && claims.length > 0 && (
                <div className="rounded-xl bg-emerald-950/60 p-4 ring-1 ring-emerald-700/50">
                  <div className="mb-2 font-semibold text-emerald-300">💰 Winnings to claim</div>
                  <ul className="space-y-1.5 text-sm">
                    {claims.map((c) => (
                      <li key={c.market} className="flex items-center justify-between">
                        <span>market #{c.market}: {gnot(c.amount, 4)} GNOT</span>
                        <button disabled={busy} onClick={() => onClaim(c.market)}
                          className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-bold enabled:hover:bg-emerald-500 disabled:opacity-40">Claim</button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
          <RecentMarkets markets={recent} />
          {board && <Scoreboard lb={board} me={addr} />}
        </div>

        <footer className="pt-6 pb-10 text-xs text-stone-500 space-y-1">
          <p>
            Everything here lives on Gno.land: the realm checks every reported move is legal before settling.
            Also playable without this site, straight from{" "}
            <a className="underline hover:text-stone-300" href={realmWebPath()} target="_blank" rel="noreferrer">gnoweb</a>.
          </p>
          <p>Testnet GNOT only · get some at <a className="underline hover:text-stone-300" href={config.faucet} target="_blank" rel="noreferrer">faucet.gno.land</a> · realm <span className="font-mono">{config.realm}</span></p>
        </footer>
      </main>
    </div>
  );
}

function GamePicker({ games, gameId, onPick }: { games: Game[]; gameId: number | null; onPick: (id: number) => void }) {
  if (games.length <= 1) return null;
  return (
    <div className="flex gap-2 overflow-x-auto pb-1">
      {games.map((g) => (
        <button key={g.id} onClick={() => onPick(g.id)}
          className={`shrink-0 rounded-lg px-3 py-2 text-left text-sm ring-1 ${g.id === gameId ? "bg-emerald-900/50 ring-emerald-600" : "bg-[#262421] ring-white/10 hover:bg-white/5"}`}>
          <div className="flex items-center gap-1.5">
            {g.status === "live" ? <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" /> : <span className="text-stone-500">■</span>}
            <span className="font-semibold">{g.white.split(",")[0]} – {g.black.split(",")[0]}</span>
          </div>
          <div className="text-xs text-stone-400">{g.mode} · ply {g.ply}{g.result ? ` · ${g.result}` : ""}</div>
        </button>
      ))}
    </div>
  );
}

function statusLine(m: Market, open: boolean, secsLeft: number) {
  if (open) return { text: `Betting open · ${secsLeft}s`, cls: "text-emerald-300" };
  switch (m.status) {
    case "open": return { text: "Betting closed · waiting for the move", cls: "text-amber-300" };
    case "reported": return { text: `Played ${m.reportedSan} · dispute window`, cls: "text-sky-300" };
    case "disputed": return { text: "Disputed · admin reviewing", cls: "text-rose-300" };
    case "resolved": return { text: `Played ${m.reportedSan} · settled`, cls: "text-stone-300" };
    case "voided": return { text: `Voided · ${m.voidReason}`, cls: "text-stone-400" };
  }
}

function MarketCard({ market: m, open, secsLeft, windowSec, pick, setPick, multiplier }: {
  market: Market; open: boolean; secsLeft: number; windowSec: number;
  pick: number | null; setPick: (i: number | null) => void; multiplier: (i: number) => number;
}) {
  const st = statusLine(m, open, secsLeft);
  const pct = windowSec > 0 ? Math.min(100, (secsLeft / windowSec) * 100) : 0;
  return (
    <div className="rounded-xl bg-[#262421] p-4 ring-1 ring-white/10">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs uppercase tracking-wider text-stone-400">Market #{m.id} · ply {m.ply}</div>
          <div className="text-lg font-bold">{m.whiteToMove ? "White" : "Black"} to move. What&apos;s next?</div>
        </div>
        <div className="text-right">
          <div className="text-xs text-stone-400">pool</div>
          <div className="font-mono font-bold">{gnot(m.total)} GNOT</div>
        </div>
      </div>
      <div className={`mt-1 text-sm font-semibold ${st.cls}`}>{st.text}</div>
      {open && (
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div className={`h-full transition-all duration-300 ${secsLeft <= 10 ? "bg-rose-500" : "bg-emerald-500"}`} style={{ width: `${pct}%` }} />
        </div>
      )}
      <div className="mt-4 space-y-2">
        {m.outcomes.map((o, i) => {
          const won = (m.status === "reported" || m.status === "resolved") && m.winner === i;
          const lost = (m.status === "reported" || m.status === "resolved") && m.winner !== i;
          const share = o.shareBps / 100;
          return (
            <button key={i} disabled={!open} onClick={() => setPick(pick === i ? null : i)}
              className={`relative w-full overflow-hidden rounded-lg px-3 py-2.5 text-left ring-1 transition
                ${pick === i ? "ring-2 ring-white" : "ring-white/10"} ${open ? "hover:ring-white/40" : ""} ${lost ? "opacity-50" : ""} ${won ? "ring-2 ring-amber-300" : ""}`}>
              <div className="absolute inset-y-0 left-0 opacity-30 transition-all duration-500" style={{ width: `${share}%`, background: OUTCOME_COLORS[i] }} />
              <div className="relative flex items-center gap-3">
                <span className="h-3 w-3 rounded-full" style={{ background: OUTCOME_COLORS[i] }} />
                <span className="text-lg font-bold">{o.san}</span>
                {won && <span className="text-xs font-bold text-amber-300">✓ PLAYED</span>}
                <span className="ml-auto text-right text-sm">
                  <span className="font-semibold">{share.toFixed(0)}%</span>
                  <span className="text-stone-400"> · {gnot(o.pool)}</span>
                  {open && <span className="block text-xs text-stone-400">pays ×{multiplier(i).toFixed(2)}</span>}
                </span>
              </div>
            </button>
          );
        })}
      </div>
      {(m.status === "reported" || m.status === "resolved") && m.winner === m.outcomes.length - 1 && (
        <p className="mt-2 text-sm text-stone-300">The real move <b>{m.reportedSan}</b> wasn&apos;t in the top 3. <b>Other</b> wins.</p>
      )}
    </div>
  );
}

function RecentMarkets({ markets }: { markets: Market[] }) {
  return (
    <div className="rounded-xl bg-[#262421] p-4 ring-1 ring-white/10">
      <div className="mb-3 font-semibold">Recent markets</div>
      {markets.length === 0 ? (
        <div className="text-sm text-stone-500">None settled yet.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-stone-400">
            <tr><th className="pb-2">Ply</th><th>Crowd favourite</th><th>Played</th><th className="text-right">Pool</th><th className="text-right">Status</th></tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {markets.map((m) => {
              const fav = m.outcomes.reduce((b, o, i) => (o.pool > m.outcomes[b].pool ? i : b), 0);
              const hit = m.winner >= 0 && fav === m.winner && m.total > 0;
              return (
                <tr key={m.id}>
                  <td className="py-1.5 text-stone-400">{m.ply}</td>
                  <td>{m.total > 0 ? m.outcomes[fav].san : "—"}</td>
                  <td className="font-semibold">{m.reportedSan || "…"} {m.winner >= 0 && m.total > 0 && (hit ? "✅" : "❌")}</td>
                  <td className="text-right font-mono">{gnot(m.total)}</td>
                  <td className="text-right text-xs text-stone-400">{m.status}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Scoreboard({ lb, me }: { lb: Leaderboard; me: string | null }) {
  const top = [...lb.players].sort((a, b) => b.pnl - a.pnl).slice(0, 8);
  const side = (label: string, s: Leaderboard["humans"], color: string) => (
    <div className="flex-1 rounded-lg bg-black/20 p-3">
      <div className="text-xs uppercase tracking-wider text-stone-400">{label}</div>
      <div className={`text-2xl font-black ${s.pnl >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{s.pnl >= 0 ? "+" : ""}{gnot(s.pnl)}</div>
      <div className="text-xs text-stone-400">
        <span style={{ color }}>■</span> {s.wins}/{s.markets} markets won
      </div>
    </div>
  );
  return (
    <div className="rounded-xl bg-[#262421] p-4 ring-1 ring-white/10">
      <div className="mb-3 font-semibold">Humans vs Machines</div>
      <div className="flex gap-3">
        {side("🧠 Humans", lb.humans, "#34d399")}
        {side("🤖 Machines", lb.machines, "#60a5fa")}
      </div>
      <table className="mt-4 w-full text-sm">
        <tbody className="divide-y divide-white/5">
          {top.map((p) => (
            <tr key={p.addr} className={p.addr === me ? "text-emerald-300" : ""}>
              <td className="py-1.5">{p.agent ? "🤖" : "🧠"} {p.name || shortAddr(p.addr)}</td>
              <td className="text-right text-xs text-stone-400">{p.wins}/{p.bets} bets</td>
              <td className={`text-right font-mono ${p.pnl >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{p.pnl >= 0 ? "+" : ""}{gnot(p.pnl)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
