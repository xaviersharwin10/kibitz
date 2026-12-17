"use client";

import { useCallback, useEffect, useMemo, useRef, useState, Fragment } from "react";
import { api, gnot, shortAddr, type Claimable, type Game, type Leaderboard, type Market, type Params } from "@/lib/chain";
import { callRealm, connect, disconnect, existing, hasAdena } from "@/lib/adena";
import { callStats, useCalls } from "@/lib/calls";
import { config, realmWebPath, switchNetwork, txUrl } from "@/lib/config";
import { useNetwork } from "@/lib/useNetwork";
import NetworkSwitch from "./NetworkSwitch";
import { useBoardTheme } from "@/lib/prefs";
import { cleanLabel, material, moveNumber, plyMove, surname } from "@/lib/moves";
import { Board } from "./Board";
import { CallPanel } from "./CallPanel";
import { activityOf, busiestGame, etaText, pickerGames, secondsToNext, upNext, type Activity } from "@/lib/showcase";
import { EventCard, Scoresheet, ThemePicker, UpNext } from "./Broadcast";
import { GamesPanel } from "./Schedule";
import { useClocks } from "@/lib/clocks";
import { Intro } from "./Intro";
import { MyBets } from "./MyBets";
import { useMyBets, type MyBet } from "@/lib/mybets";
import { inHours, useRelayerWake } from "@/lib/wake";
import { LeaderTable } from "./LeaderTable";
import { Confetti, PlayerPlate, RevealOverlay } from "./Stage";

const POLL_MS = 3000;
const REVEAL_SECS = 6;
const INTRO_KEY = "kibitz.intro.closed";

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
  const net = useNetwork();
  const [params, setParams] = useState<Params | null>(null);
  const [games, setGames] = useState<Game[]>([]);
  const [gameId, setGameId] = useState<number | null>(null);
  // Players and money in each live game's open market (routing + social proof).
  const [activity, setActivity] = useState<Record<number, Activity>>({});
  // Like a TV channel: until the visitor picks a game (or comes in on a
  // ?game= link), the app follows the busiest live game by itself.
  const follow = useRef(true);
  const gameIdRef = useRef<number | null>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [market, setMarket] = useState<Market | null>(null);
  // Every settled market of the selected game, oldest first (the scoresheet).
  const [history, setHistory] = useState<Market[]>([]);
  const marketCache = useRef(new Map<number, Market>());
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [addr, setAddr] = useState<string | null>(null);
  // window.adena only exists in the browser (and the extension may inject it
  // late), so read it after mount; reading it during render breaks hydration.
  const [walletFound, setWalletFound] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [claims, setClaims] = useState<Claimable[]>([]);
  const owed = useRef<Claimable[]>([]); // claims at the last wallet poll
  const claimedHere = useRef(new Set<number>()); // markets claimed with the button
  const [pick, setPick] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [amount, setAmount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "err" | "info"; text: string; tx?: string } | null>(null);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const [introOpen, setIntroOpen] = useState(false);
  const { calls, makeCall, settle } = useCalls();
  const [theme, setTheme] = useBoardTheme();
  const now = useChainClock(market?.now ?? game?.now);

  const switchGame = useCallback((id: number) => {
    if (gameIdRef.current === id) return;
    gameIdRef.current = id;
    setGameId(id);
    setHistory([]);
    setMarket(null);
    setPick(null);
  }, []);

  const loadGames = useCallback(async () => {
    const [p, gs, lb] = await Promise.all([api.params(), api.games(20), api.leaderboard()]);
    const live = gs.filter((g) => g.status === "live" && g.openMarket);
    const open = await Promise.all(live.map((g) => api.market(g.openMarket).catch(() => null)));
    const act: Record<number, Activity> = {};
    live.forEach((g, i) => (act[g.id] = activityOf(open[i])));
    setParams(p);
    setGames(gs);
    setBoard(lb);
    setActivity(act);
    // Game selection: ?game=N, else the busiest live game, else the newest.
    // While following, move on when the game we're on ends and another is live.
    const cur = gameIdRef.current;
    if (cur == null) {
      const fromUrl = Number(new URLSearchParams(window.location.search).get("game"));
      if (fromUrl > 0) follow.current = false;
      const id = fromUrl > 0 ? fromUrl : busiestGame(gs, act)?.id;
      if (id) switchGame(id);
    } else if (follow.current) {
      // Move on when our game ends, or when a real game goes live while we watch a replay.
      const g = gs.find((x) => x.id === cur);
      const best = busiestGame(gs, act);
      if (best && best.status === "live" && best.id !== cur &&
          (g?.status !== "live" || (best.mode === "live" && g.mode !== "live"))) switchGame(best.id);
    }
  }, [switchGame]);

  const loadGame = useCallback(async (id: number) => {
    const g = await api.game(id);
    setGame(g);
    const current = g.openMarket || g.lastMarket;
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

  // Finished markets come from the game's history (one query; settled
  // markets are pruned from chain state, their summary stays). Markets still
  // settling (reported, in the dispute window) are fetched one by one.
  const loadHistory = useCallback(async (g: Game) => {
    const cache = marketCache.current;
    const done = await api.history(g.id);
    done.forEach((m) => cache.set(m.id, m));
    const doneIds = new Set(done.map((m) => m.id));
    const pending = g.markets.filter((id) => id !== g.openMarket && !doneIds.has(id));
    for (let i = 0; i < pending.length; i += 8) {
      const batch = await Promise.all(pending.slice(i, i + 8).map((id) => api.market(id).catch(() => null)));
      batch.forEach((m) => m && cache.set(m.id, m));
    }
    const all = [...done, ...pending.map((id) => cache.get(id)).filter((m): m is Market => !!m)];
    setHistory(all.sort((a, b) => a.ply - b.ply));
  }, []);
  const recent = useMemo(() => history.slice(-10).reverse(), [history]);

  const loadWallet = useCallback(async (a: string) => {
    const [b, c] = await Promise.all([api.balance(a), api.claimable(a)]);
    // Tell a refund (nobody called the move, or a voided market) from a win.
    const withKind = await Promise.all(c.map(async (x) => {
      const m = await api.market(x.market).catch(() => null);
      return { ...x, refund: !!m && (m.refund || m.status === "voided") };
    }));
    // A payout the relayer sent (no Claim from us): say so when it lands.
    const before = owed.current;
    const gone = before.filter((x) => !withKind.some((y) => y.market === x.market) && !claimedHere.current.has(x.market));
    if (before.length && gone.length) {
      const sum = gone.reduce((t, x) => t + x.amount, 0);
      setToast({ kind: "ok", text: `+${gnot(sum, 4)} GNOT paid to your wallet` });
      setTimeout(() => setToast(null), 6000);
    }
    owed.current = withKind;
    setBalance(b);
    setClaims(withKind);
  }, []);

  useEffect(() => {
    const check = () => {
      setWalletFound(hasAdena());
      existing().then((a) => a && setAddr((cur) => cur ?? a)).catch(() => {});
    };
    const ts = [0, 1000, 3000].map((ms) => setTimeout(check, ms));
    const intro = setTimeout(() => setIntroOpen(localStorage.getItem(INTRO_KEY) !== "1"), 0);
    return () => { ts.forEach(clearTimeout); clearTimeout(intro); };
  }, []);

  // Polling loops.
  useEffect(() => {
    let stop = false;
    const run = async () => {
      let ok = true;
      try {
        await loadGames();
        setRpcError(null);
      } catch (e) {
        ok = false;
        setRpcError(String((e as Error).message));
      }
      // After a failed read, try again soon: the node's hiccups are often brief.
      if (!stop) setTimeout(run, ok ? 15000 : 4000);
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

  const marketCount = (game?.historyCount ?? 0) + (game?.markets.length ?? 0);
  const gameStatus = game?.status;
  useEffect(() => {
    if (!game) return;
    const t = setTimeout(() => loadHistory(game).catch(() => {}), 0);
    return () => clearTimeout(t);
    // Refresh the history when a market is added or a report lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.id, marketCount, game?.ply, gameStatus, loadHistory]);

  // Score this visitor's calls as results come in.
  useEffect(() => {
    const all = market ? [market, ...recent] : recent;
    const t = setTimeout(() => settle(all.map((m) => ({ market: m.id, winner: m.winner, voided: m.status === "voided" }))), 0);
    return () => clearTimeout(t);
  }, [market, recent, settle]);

  // Follow the wallet: switching accounts in Adena (or locking it) must not
  // leave the app betting as the previous account.
  // Adena can answer late after a reload, so keep asking (no popup: this
  // only reads a connection the player already approved).
  useEffect(() => {
    if (!walletFound) return;
    const t = setInterval(() => {
      existing().then((a) => setAddr((cur) => (a && a !== cur ? a : cur))).catch(() => {});
    }, 2000);
    return () => clearInterval(t);
  }, [walletFound]);

  useEffect(() => {
    if (!addr) return;
    const first = setTimeout(() => loadWallet(addr).catch(() => {}), 0);
    const t = setInterval(() => loadWallet(addr).catch(() => {}), 10000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [addr, loadWallet]);

  // tx: a transaction hash to link on gnoscan. Those toasts stay a bit longer, to be tapped.
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = (kind: "ok" | "err" | "info", text: string, tx?: string) => {
    setToast({ kind, text, tx });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), tx ? 9000 : 5000);
  };

  // My bets: read from the chain, so results reach you on any game, any device.
  const [betsOpen, setBetsOpen] = useState(false);
  // Mainnet: keep the on-demand relayer awake while this page is open.
  const relayer = useRelayerWake();
  const onBetSettled = (b: MyBet) => {
    const pick = b.picks.join(" + ");
    // Already paid by the time we noticed? Link the payout; else the bet (the payout toast follows).
    const tx = b.payoutTx ?? b.betTxs[b.betTxs.length - 1];
    if (b.state === "won") flash("ok", `🎯 ${pick} was right! +${gnot(b.payout - b.staked, 4)} GNOT (${gnot(b.payout, 4)} back to your wallet)`, tx);
    else if (b.state === "lost") flash("err", `${pick} lost: the move was ${b.playedSan}. −${gnot(b.staked, 4)} GNOT`, tx);
    else flash("info", `${gnot(b.staked, 4)} GNOT refunded on ${pick}: ${b.voided ? "market voided" : `nobody called ${b.playedSan}`}.`, tx);
  };
  const onBetPaid = (b: MyBet) => {
    if (b.payoutTx) flash("ok", `💸 ${gnot(b.payout, 4)} GNOT ${b.state === "refund" ? "refunded" : "paid"} to your wallet (market #${b.market}).`, b.payoutTx);
  };
  const { bets, error: betsError, refresh: refreshBets } = useMyBets(addr, games, onBetSettled, onBetPaid);
  const betsPending = bets?.filter((b) => b.state === "open" || b.state === "waiting").length ?? 0;

  async function onConnect() {
    try {
      setAddr(await connect());
    } catch (e) {
      flash("err", (e as Error).message);
    }
  }

  async function onDisconnect() {
    await disconnect();
    setAddr(null);
    setBalance(null);
    setClaims([]);
    flash("info", "Wallet disconnected.");
  }

  const outcomeSan = (m: Market, i: number) => (i === m.outcomes.length - 1 ? "something else" : m.outcomes[i].san);

  async function onBet() {
    if (!addr || !market || pick == null) return;
    setBusy(true);
    try {
      const ugnot = Math.round(amount * 1_000_000);
      const res = await callRealm(addr, "Bet", [String(market.id), String(pick)], ugnot);
      makeCall({ market: market.id, pick, san: outcomeSan(market, pick), kind: "bet", amount });
      flash("ok", `Locked in: ${amount} GNOT on ${outcomeSan(market, pick)}`, res?.hash);
      await Promise.all([loadGame(market.gameId), loadWallet(addr)]);
      // The indexer lags a block or two behind.
      setTimeout(refreshBets, 4000);
    } catch (e) {
      flash("err", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function onFreeCall() {
    if (!market || pick == null) return;
    makeCall({ market: market.id, pick, san: outcomeSan(market, pick), kind: "free" });
    flash("ok", `Called it: ${outcomeSan(market, pick)}. Now watch the board.`);
  }

  function onBoardCall(i: number, san: string) {
    if (!market) return;
    setPick(i);
    if (i === market.outcomes.length - 1) flash("info", `${san} isn't in the top three, so that's "Something else".`);
  }

  async function onClaim(id: number) {
    if (!addr) return;
    setBusy(true);
    try {
      claimedHere.current.add(id);
      const res = await callRealm(addr, "Claim", [String(id)]);
      flash("ok", "Winnings claimed. Sent to your wallet.", res?.hash);
      await loadWallet(addr);
    } catch (e) {
      flash("err", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onSetName(name: string) {
    if (!addr) return;
    setBusy(true);
    try {
      await callRealm(addr, "SetName", [name]);
      flash("ok", `You're on the board as ${name}`);
      setBoard(await api.leaderboard());
    } catch (e) {
      flash("err", (e as Error).message);
      throw e;
    } finally {
      setBusy(false);
    }
  }

  function pickGame(id: number) {
    follow.current = false;
    switchGame(id);
    window.history.replaceState(null, "", `?game=${id}`);
  }

  function closeIntro() {
    setIntroOpen(false);
    try { localStorage.setItem(INTRO_KEY, "1"); } catch { /* ignore */ }
  }

  const open = !!market && market.status === "open" && now > 0 && now < market.closeAt;
  const secsLeft = market ? Math.max(0, Math.ceil(market.closeAt - now)) : 0;
  const windowSec = market ? market.closeAt - market.openedAt : 60;
  const showFen = market && market.status === "open" ? market.fen : game?.fen;
  const myStake = useMemo(() => market?.bettors.find((b) => b.addr === addr), [market, addr]);
  const stats = callStats(calls);

  // Payout multiplier if the user adds `amount` to outcome i.
  const multiplier = (i: number) => {
    if (!market) return 0;
    const x = amount * 1_000_000;
    const pool = market.outcomes[i].pool + x;
    return ((market.total + x) * (1 - (params?.feeBps ?? 0) / 10000)) / pool;
  };

  // The reveal: the most recent move that landed in the last few seconds.
  const reveal = useMemo(() => {
    if (!game || now <= 0) return null;
    const cands = market ? [market, ...recent] : recent;
    return cands.find((m) => m.gameId === game.id && m.reportedAt > 0 && m.status !== "voided" && now - m.reportedAt < REVEAL_SECS) ?? null;
  }, [game, market, recent, now]);
  const revealVerdict = useMemo((): "win" | "loss" | null => {
    if (!reveal) return null;
    const picks = new Set<number>();
    if (calls[reveal.id]) picks.add(calls[reveal.id].pick);
    reveal.bettors.find((b) => b.addr === addr)?.amounts.forEach((a, i) => a > 0 && picks.add(i));
    if (picks.size === 0) return null;
    return picks.has(reveal.winner) ? "win" : "loss";
  }, [reveal, calls, addr]);

  const whiteToMove = (showFen ?? "").split(" ")[1] !== "b";
  const mat = material(showFen ?? "");
  const clocks = useClocks(game ?? undefined, showFen);
  const mover = market ? surname(market.whiteToMove ? game?.white ?? "" : game?.black ?? "") : "";
  const [wRes, bRes] = splitResult(game?.status === "finished" ? game.result : "");
  const picker = useMemo(() => pickerGames(games, gameId), [games, gameId]);
  const next = useMemo(() => upNext(games), [games]);
  const liveElsewhere = game?.status === "finished" ? busiestGame(games, activity) : undefined;
  const nextEta = etaText(secondsToNext(game, history, now));

  return (
    <div className="relative z-10 min-h-screen text-white">
      <Header
        addr={addr} balance={balance} walletFound={walletFound} onConnect={onConnect} onDisconnect={onDisconnect}
        onMyBets={() => setBetsOpen(true)} betsPending={betsPending}
        streak={stats.streak} made={stats.made} wins={stats.wins}
        live={game?.status === "live"} mode={game?.mode} onHelp={() => setIntroOpen(true)}
      />

      {toast && (
        <div className={`fade-up fixed left-1/2 top-20 z-50 w-[min(92vw,420px)] -translate-x-1/2 rounded-xl px-4 py-3 text-sm font-semibold shadow-2xl ring-1
          ${toast.kind === "ok" ? "bg-emerald-500/95 text-black ring-emerald-300" : toast.kind === "err" ? "bg-rose-600/95 ring-rose-400" : "bg-ink-700/95 ring-white/15"}`}>
          {toast.text}
          {toast.tx && (
            <a href={txUrl(toast.tx, net)} target="_blank" rel="noreferrer"
              className={`mt-1 block text-xs font-bold underline underline-offset-2 ${toast.kind === "ok" ? "text-black/70 hover:text-black" : "text-white/80 hover:text-white"}`}>
              View transaction ↗
            </a>
          )}
        </div>
      )}
      {betsOpen && addr && (
        <MyBets bets={bets} error={betsError} games={games} onClose={() => setBetsOpen(false)}
          onPick={(id) => { setBetsOpen(false); pickGame(id); }} />
      )}
      {reveal && revealVerdict === "win" && <Confetti burstKey={reveal.id} />}

      <main className="mx-auto w-full max-w-[1920px] space-y-4 px-3 pb-28 pt-3 sm:space-y-5 sm:px-5 sm:pt-5 lg:pb-10 2xl:px-8">
        {rpcError && (
          <div className="rounded-xl bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200 ring-1 ring-rose-400/30">
            {net.real ? "Gno.land" : "The testnet"} is slow to answer right now. Retrying automatically…
          </div>
        )}

        {relayer && (relayer.state === "out-of-budget" ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-amber-500/10 px-4 py-2.5 text-sm text-amber-100 ring-1 ring-amber-400/30">
            <span>
              Mainnet markets are taking a break: the relayer&apos;s GNOT budget for now is used up.
              {relayer.refillSec && relayer.refillSec < 3 * 86400
                ? <> They resume in about <b>{inHours(relayer.refillSec)}</b>.</>
                : <> More budget is on its way.</>}
            </span>
            <button onClick={() => switchNetwork("testnet")} className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold hover:bg-white/20">
              Play free on testnet →
            </button>
          </div>
        ) : relayer.state === "waking" || relayer.state === "starting" || !relayer.awake ? (
          <div className="flex items-center gap-2 rounded-xl bg-sky-500/10 px-4 py-2.5 text-sm text-sky-100 ring-1 ring-sky-400/30">
            <span className="live-dot h-2 w-2 shrink-0 rounded-full bg-sky-300" />
            <span>
              Waking the mainnet relayer for you. It follows live games only while someone is watching, to save real GNOT.
              It catches up with the live board, then markets open from the next move (about a minute).
            </span>
          </div>
        ) : null)}

        {introOpen && <Intro onClose={closeIntro} />}

        <div className="xl:hidden"><GameTabs games={picker} gameId={gameId} onPick={pickGame} activity={activity} /></div>

        {liveElsewhere && liveElsewhere.status === "live" && liveElsewhere.id !== game?.id && (
          <div className="fade-up flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rose-500/10 px-4 py-2.5 text-sm ring-1 ring-rose-400/30">
            <span className="flex items-center gap-2 text-white/80">
              <span className="live-dot h-2 w-2 rounded-full bg-rose-400" />
              This game is over. <b className="text-white">{surname(liveElsewhere.white)} vs {surname(liveElsewhere.black)}</b> is on the board now.
            </span>
            <button onClick={() => pickGame(liveElsewhere.id)} className="rounded-full bg-rose-500 px-4 py-1.5 text-xs font-black text-white hover:brightness-110">
              Watch live →
            </button>
          </div>
        )}

        {!game ? (
          <div className="glass flex flex-col items-center justify-center rounded-2xl py-28 text-center">
            <div className="font-display text-6xl text-white/20">♞</div>
            <p className="mt-3 text-white/50">
              {rpcError && !params
                ? `Can't reach ${net.chainName} (${net.chainId}) right now. Retrying every few seconds…`
                : games.length === 0 && params
                  ? net.real ? "No live game on mainnet right now. Markets open when the next real game starts." : "No games yet. One starts when a broadcast or replay begins."
                  : "Setting up the board…"}
            </p>
            {net.real && games.length === 0 && params && (
              <button onClick={() => switchNetwork("testnet")} className="mt-3 rounded-full bg-white/10 px-4 py-1.5 text-xs font-bold hover:bg-white/20">
                Play replays on testnet →
              </button>
            )}
            {rpcError && !params && (
              <p className="mt-1 max-w-md text-xs text-white/35">
                The public node is having a moment. The game carries on on chain; the board appears as soon as the node answers.
              </p>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[270px_minmax(0,1fr)_400px] 2xl:grid-cols-[320px_minmax(0,1fr)_440px]">
            {/* Left: the event and the game score, like a broadcast sidebar. */}
            <aside className="order-3 grid gap-4 sm:gap-5 sm:grid-cols-[280px_minmax(0,1fr)] lg:col-span-2 xl:sticky xl:top-[84px] xl:order-1 xl:col-span-1 xl:flex xl:h-[calc(100vh-104px)] xl:flex-col">
              <GamesPanel games={games} className="hidden xl:flex xl:max-h-[46vh] xl:shrink-0"
                betNow={picker.length ? <GameTabs games={picker} gameId={gameId} onPick={pickGame} activity={activity} vertical /> : undefined} />
              <EventCard game={game} />
              {next && game.status === "live" && game.mode !== "live" && <UpNext item={next} eta={nextEta} />}
              <div className="flex max-h-80 min-h-0 xl:max-h-none xl:flex-1 [&>*]:flex-1">
                <Scoresheet game={game} history={history} current={market} calls={calls} />
              </div>
            </aside>

            {/* Centre: the board, as big as the screen allows. */}
            <section className="order-1 min-w-0 xl:order-2">
              <div className="mx-auto w-full max-w-[calc(100vh-215px)] space-y-2.5">
                <PlayerPlate name={game.black} white={false} toMove={game.status === "live" && !whiteToMove} thinking={open || market?.status === "open"} result={bRes}
                  captured={mat.byBlack} plus={Math.max(0, -mat.diff)} clock={clocks.black} ticking={clocks.ticking === "b"} />
                <div>
                  <div className="relative">
                    <Board
                      fen={showFen || "start"}
                      lastUci={game.lastUci}
                      candidates={market?.status === "open" ? market.outcomes.map((o) => o.uci) : []}
                      selected={pick}
                      hovered={hovered}
                      interactive={open}
                      onCall={onBoardCall}
                      theme={theme}
                    />
                    {reveal && <RevealOverlay market={reveal} mover={surname(reveal.whiteToMove ? game.white : game.black)} verdict={revealVerdict} />}
                  </div>
                </div>
                <PlayerPlate name={game.white} white toMove={game.status === "live" && whiteToMove} thinking={open || market?.status === "open"} result={wRes}
                  captured={mat.byWhite} plus={Math.max(0, mat.diff)} clock={clocks.white} ticking={clocks.ticking === "w"} />
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-1 text-xs text-white/45">
                  <span>
                    {game.mode === "replay"
                      ? <b className="mr-1 rounded bg-sky-500/15 px-1.5 py-0.5 font-semibold text-sky-300 ring-1 ring-sky-400/30" title="Moves come from the real game's record, at their real think times, sped up">↺ Replay<span className="hidden sm:inline"> of a past game</span></b>
                      : <b className="mr-1 rounded bg-rose-500/15 px-1.5 py-0.5 font-semibold text-rose-300 ring-1 ring-rose-400/30">● Live from Lichess</b>}{" "}
                    <span className="hidden sm:inline">{cleanLabel(game.label)} · </span>move {moveNumber(game.ply)}
                    {game.lastSan && <> · last <b className="text-white/75">{game.lastSan}</b></>}
                  </span>
                  <span className="flex items-center gap-4">
                    <ThemePicker theme={theme} setTheme={setTheme} />
                    <a className="hover:text-white/80" href={realmWebPath(`game/${game.id}`, net)} target="_blank" rel="noreferrer">
                      View on-chain ↗
                    </a>
                  </span>
                </div>
              </div>
            </section>

            {/* Right: the market. */}
            <aside className="order-2 space-y-4 xl:order-3">
              {addr && claims.length > 0 && (
                <div className="glow-pulse fade-up rounded-2xl bg-gradient-to-br from-gold/25 to-gold/5 p-4 ring-1 ring-gold/50">
                  {/* A refund (nobody called the move, or a voided market) is not a win. */}
                  <div className="font-display text-xl italic text-gold-soft">
                    {claims.every((c) => c.refund) ? "Your stake is back" : "You won! 🏆"}
                  </div>
                  <p className="mt-1 text-xs text-white/60">Paying out to your wallet automatically, usually within a minute. Or claim it now.</p>
                  <ul className="mt-2 space-y-2">
                    {claims.map((c) => (
                      <li key={c.market} className="flex items-center justify-between gap-3">
                        <span className="text-sm text-white/80">Market #{c.market}: <b className="font-mono text-white">{gnot(c.amount, 4)} GNOT</b>{c.refund && <span className="text-white/50"> refund</span>}</span>
                        <button disabled={busy} onClick={() => onClaim(c.market)}
                          className="rounded-lg bg-gold px-3 py-1.5 text-sm font-black text-black transition enabled:hover:brightness-110 disabled:opacity-40">
                          Claim now
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {game.status === "finished" && next && !(liveElsewhere?.status === "live") && <UpNext item={next} eta={nextEta} big />}

              {market ? (
                <div id="call-panel" className="scroll-mt-20">
                <CallPanel
                  market={market} mover={mover} open={open} secsLeft={secsLeft} windowSec={windowSec} now={now}
                  pick={pick} setPick={setPick} setHovered={setHovered}
                  amount={amount} setAmount={setAmount} multiplier={multiplier}
                  addr={addr} walletFound={walletFound} busy={busy}
                  myCall={calls[market.id]} myStake={myStake}
                  onConnect={onConnect} onBet={onBet} onFreeCall={onFreeCall}
                  watchOnly={game.mode === "replay" && params?.replayBets === false}
                />
                </div>
              ) : game.lastMarket > 0 ? (
                <div className="glass h-80 animate-pulse rounded-2xl" aria-label="Loading the market" />
              ) : game.mode === "live" && game.ply >= game.startPly ? (
                // Joined a game already under way: the relayer is sending the
                // moves so far (the realm checks each one) before opening calls.
                <div className="glass rounded-2xl p-6 text-white/60">
                  <div className="font-display text-2xl italic text-white">Syncing with the live board</div>
                  <p className="mt-2 text-sm">Every move so far is being checked on-chain (move {plyMove(game.ply)} done). Calls open as soon as the board here matches the real one.</p>
                </div>
              ) : (
                <div className="glass rounded-2xl p-6 text-white/60">
                  <div className="font-display text-2xl italic text-white">The opening</div>
                  <p className="mt-2 text-sm">Opening moves come straight from preparation, so they&apos;re played instantly. Calls open from move {plyMove(game.startPly)}.</p>
                </div>
              )}

              {board && <div className="hidden lg:block"><LeaderTable lb={board} me={addr} busy={busy} onSetName={onSetName} /></div>}
            </aside>

            {/* Phones: who's winning, and what else is on, come after the game. */}
            <div className="order-4 min-w-0 space-y-4 lg:col-span-2 xl:hidden">
              {board && <div className="lg:hidden"><LeaderTable lb={board} me={addr} busy={busy} onSetName={onSetName} /></div>}
              <GamesPanel games={games} />
            </div>
          </div>
        )}

        <footer className="space-y-1 pt-4 text-center text-xs text-white/35">
          <p>
            Every market lives on Gno.land: the chain checks each reported move is legal before anyone gets paid.{" "}
            <a className="underline hover:text-white/70" href={realmWebPath("", net)} target="_blank" rel="noreferrer">Play straight from gnoweb</a>.
          </p>
          <p>
            {net.real ? (
              <>Real GNOT on Gno.land mainnet; replays are watch-only. Want to practise? <button className="underline hover:text-white/70" onClick={() => switchNetwork("testnet")}>Play on testnet</button></>
            ) : (
              <>Testnet GNOT only, free at <a className="underline hover:text-white/70" href={config.faucet} target="_blank" rel="noreferrer">faucet.gno.land</a></>
            )}
            {" · "}<span className="font-mono">{net.chainId}</span>
          </p>
        </footer>
      </main>

      {/* Phones: the board fills the screen, so keep the clock and the call one tap away. */}
      {market && game?.status === "live" && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-ink-950/90 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl lg:hidden">
          {open ? (
            <div className="flex items-center gap-3">
              <span className={`w-12 font-mono text-2xl font-bold tabular-nums ${secsLeft <= 10 ? "text-[#ff4d4d]" : "text-gold"}`}>{secsLeft}s</span>
              <span className="min-w-0 flex-1 truncate text-sm text-white/75">
                {calls[market.id] ? <>Your call: <b className="text-white">{calls[market.id].san}</b></> : pick != null ? <>Picked <b className="text-white">{outcomeSan(market, pick)}</b></> : <>What does {mover} play?</>}
              </span>
              <a href="#call-panel" className="shrink-0 rounded-full bg-gold px-4 py-2 text-sm font-black text-black">
                {calls[market.id] ? "View" : "Call it"}
              </a>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <span className="text-lg">{market.status === "open" ? "⏳" : market.status === "voided" ? "↩️" : "♟️"}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-white/70">
                {market.status === "open"
                  ? <><b className="text-white">{mover}</b> is thinking…</>
                  : market.status === "voided"
                    ? <>Market voided · stakes refunded</>
                    : <>{mover} played <b className="text-gold-soft">{market.reportedSan}</b>{calls[market.id] && <> · {market.winner === calls[market.id].pick ? "you called it 🎯" : "not your call"}</>}</>}
              </span>
              <a href="#call-panel" className="shrink-0 rounded-full bg-white/10 px-4 py-2 text-sm font-bold text-white ring-1 ring-white/15">Market</a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function eventName(g: Game): string {
  const l = cleanLabel(g.label);
  return l.includes(":") ? l.split(":")[0] : g.mode === "replay" ? "Replay" : "Live";
}

function splitResult(r: string): [string | undefined, string | undefined] {
  if (r === "1-0") return ["1", "0"];
  if (r === "0-1") return ["0", "1"];
  if (r === "1/2-1/2") return ["½", "½"];
  return [undefined, undefined];
}

function Header({ addr, balance, walletFound, onConnect, onDisconnect, onMyBets, betsPending, streak, made, wins, live, mode, onHelp }: {
  addr: string | null; balance: number | null; walletFound: boolean; onConnect: () => void; onDisconnect: () => void;
  onMyBets: () => void; betsPending: number;
  streak: number; made: number; wins: number; live: boolean; mode?: string; onHelp: () => void;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-white/5 bg-ink-950/75 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1920px] items-center gap-2 px-3 py-2.5 sm:gap-3 sm:py-3 sm:px-5 2xl:px-8">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-b from-[#ffd877] to-[#d99a1e] text-xl text-black shadow-[0_6px_20px_-6px_rgba(245,196,81,0.8)]">♞</div>
          <div className={`leading-none ${addr ? "max-sm:hidden" : ""}`}>
            <div className="font-display text-xl font-bold tracking-tight">Kibitz</div>
            <div className="hidden text-[10px] uppercase tracking-[0.22em] text-white/40 sm:block">call the next move</div>
          </div>
        </div>
        {live && (mode === "replay" ? (
          <span className="ml-2 hidden items-center gap-1.5 rounded-full bg-sky-500/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-sky-300 ring-1 ring-sky-400/30 sm:flex" title="A past game, re-run move by move">
            ↺ Replay
          </span>
        ) : (
          <span className="ml-2 hidden items-center gap-1.5 rounded-full bg-rose-500/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-rose-300 ring-1 ring-rose-400/30 sm:flex" title="A game being played right now">
            <span className="live-dot h-1.5 w-1.5 rounded-full bg-rose-400" /> Live now
          </span>
        ))}
        <div className="ml-auto flex min-w-0 items-center gap-1.5 sm:gap-2">
          {made > 0 && (
            <span className="hidden items-center gap-2 rounded-full bg-white/5 px-3 py-1.5 text-xs font-semibold ring-1 ring-white/10 sm:flex" title="Your calls on this device">
              <span>🎯 {wins}/{made}</span>
              {streak > 0 && <span className="text-gold">🔥 {streak}</span>}
            </span>
          )}
          <NetworkSwitch />
          <button onClick={onHelp} className="hidden rounded-full px-3 py-1.5 text-xs font-semibold text-white/60 hover:bg-white/5 hover:text-white sm:block">How to play</button>
          {addr ? (
            <>
              <button onClick={onMyBets} aria-label="My bets" className="relative flex items-center whitespace-nowrap rounded-full bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-white/80 ring-1 ring-white/10 transition hover:bg-white/10 hover:text-white sm:px-3">
                <span className="sm:hidden">🎟️</span><span className="max-sm:hidden">My bets</span>
                {betsPending > 0 && (
                  <span className="ml-1.5 rounded-full bg-gold px-1.5 py-px text-[10px] font-black text-black" title="Bets waiting for a result">{betsPending}</span>
                )}
              </button>
              <WalletMenu addr={addr} balance={balance} onDisconnect={onDisconnect} onMyBets={onMyBets} />
            </>
          ) : (
            <button onClick={onConnect} className="whitespace-nowrap rounded-full bg-white px-3.5 py-2 text-xs font-bold text-black transition hover:bg-gold sm:px-4">
              <span className="sm:hidden">Connect</span><span className="max-sm:hidden">{walletFound ? "Connect Adena" : "Connect wallet"}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

/** The connected wallet: a chip that opens a small menu (copy, disconnect). */
function WalletMenu({ addr, balance, onDisconnect, onMyBets }: { addr: string; balance: number | null; onDisconnect: () => void; onMyBets: () => void }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(addr); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
  };
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white/5 py-1 pl-1 pr-2.5 text-xs ring-1 ring-white/10 transition hover:bg-white/10 sm:gap-2 sm:pr-3"
      >
        <span className="h-6 w-6 shrink-0 rounded-full bg-gradient-to-br from-[#ff7a59] to-[#f5c451]" />
        <span className="font-mono text-white/70 max-sm:hidden">{shortAddr(addr)}</span>
        <span className="font-mono font-bold text-gold-soft">{balance == null ? "…" : gnot(balance)} GNOT</span>
        <span className={`text-[9px] text-white/40 transition ${open ? "rotate-180" : ""}`}>▼</span>
      </button>
      {open && (
        <div role="menu" className="fade-up absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-xl bg-ink-800/95 p-1 text-sm shadow-2xl ring-1 ring-white/10 backdrop-blur-xl">
          <div className="px-3 py-2 font-mono text-[11px] text-white/45 break-all">{addr}</div>
          <button role="menuitem" onClick={() => { setOpen(false); onMyBets(); }} className="w-full rounded-lg px-3 py-2 text-left text-white/80 hover:bg-white/5">
            My bets
          </button>
          <button role="menuitem" onClick={copy} className="w-full rounded-lg px-3 py-2 text-left text-white/80 hover:bg-white/5">
            {copied ? "✓ Copied" : "Copy address"}
          </button>
          <button role="menuitem" onClick={() => { setOpen(false); onDisconnect(); }} className="w-full rounded-lg px-3 py-2 text-left font-semibold text-rose-300 hover:bg-rose-500/10">
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}

function GameTabs({ games, gameId, onPick, vertical, activity }: {
  games: Game[]; gameId: number | null; onPick: (id: number) => void; vertical?: boolean; activity: Record<number, Activity>;
}) {
  if (games.length <= 1 && !vertical) return null;
  return (
    <div className={vertical ? "flex flex-col gap-1.5 [&>button]:w-full" : "-mx-3 flex snap-x scroll-px-3 gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden [&>button]:snap-start"}>
      {games.map((g, idx) => {
        const active = g.id === gameId;
        // In the side panel, finished games are one-liners under their own heading.
        if (vertical && g.status !== "live") {
          return (
            <Fragment key={g.id}>
              {(idx === 0 || games[idx - 1].status === "live") && (
                <div className="px-1 pt-2 text-[10px] font-bold uppercase tracking-[0.2em] text-white/30">Finished</div>
              )}
              <button onClick={() => onPick(g.id)}
                className={`flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-xs transition ${active ? "bg-white/[0.08] ring-1 ring-gold/50" : "hover:bg-white/[0.05]"}`}>
                <span className={`min-w-0 truncate ${active ? "text-white" : "text-white/65"}`}>{surname(g.white)} <span className="text-white/35">vs</span> {surname(g.black)}</span>
                <span className="shrink-0 font-mono text-[10px] text-white/40">{g.result || "ended"}</span>
              </button>
            </Fragment>
          );
        }
        return (
          <button key={g.id} onClick={() => onPick(g.id)}
            className={`shrink-0 rounded-xl px-3 py-2 text-left transition sm:px-4 sm:py-2.5 ${active ? "bg-white/[0.08] ring-1 ring-gold/50" : "bg-white/[0.02] ring-1 ring-white/5 hover:bg-white/[0.05]"}`}>
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em]">
              {g.status === "live" ? (
                g.mode === "replay"
                  ? <span className="text-sky-300">↺ Replay</span>
                  : <span className="flex items-center gap-1.5 text-rose-300"><span className="live-dot h-1.5 w-1.5 rounded-full bg-rose-400" />Live now</span>
              ) : (
                <span className="text-white/35">Final · {g.result || "ended"}</span>
              )}
            </div>
            <div className={`mt-0.5 text-sm font-semibold ${active ? "text-white" : "text-white/70"}`}>
              {surname(g.white)} <span className="text-white/35">vs</span> {surname(g.black)}
            </div>
            <div className={`truncate text-[11px] text-white/40 ${vertical ? "" : "max-w-[180px] sm:max-w-[220px]"}`}>
              {g.status === "live" && activity[g.id]?.players
                ? <><b className="text-white/70">{activity[g.id].players} {activity[g.id].players === 1 ? "player" : "players"}</b> · {gnot(activity[g.id].total, 1)} GNOT in play</>
                : <>{eventName(g)} · move {moveNumber(g.ply)}</>}
            </div>
          </button>
        );
      })}
    </div>
  );
}
