// "My bets": every bet a wallet placed on this network, with its result.
//
// The realm keeps bettor lists only while a market is live; once a market is
// settled it moves to the game's history without them (storage costs GNOT).
// So the bets themselves come from the chain's BetPlaced events, served by
// the network's tx-indexer, and the results from the realm: MarketJSON for a
// market still live, the game's HistoryJSON for a settled one.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Game, type Market } from "./chain";
import { config } from "./config";

export type BetState =
  | "open" // betting window still open
  | "waiting" // window closed, waiting for the move
  | "won" | "lost" | "refund" // result known (paying out, or done)
  | "unknown"; // market not found (yet)

export type MyBet = {
  market: number;
  gameId: number | null;
  ply: number | null;
  /** Stake per outcome index, in ugnot. */
  amounts: number[];
  staked: number;
  /** Picks, as SAN ("Other" for the catch-all). */
  picks: string[];
  playedSan: string;
  state: BetState;
  /** What came (or comes) back to the wallet, in ugnot. 0 when lost. */
  payout: number;
  /** True once the market is resolved or voided: the numbers are final. */
  final: boolean;
  /** Voided (e.g. the move came inside the betting window): everyone refunded. */
  voided: boolean;
  height: number;
  /** The bet transaction(s), base64 hashes (see txUrl). */
  betTxs: string[];
  /** The transaction that paid this wallet (auto Payout or Claim), once it has. */
  payoutTx: string | null;
};

type BetEvent = { market: number; outcome: number; amount: number; height: number; hash: string };

// Both BetPlaced and Claimed (a payout) carry the bettor's address.
// One query for both event types (bets and payouts carry the bettor), from a
// block before the realm's first bet: the mainnet indexer rate-limits by
// server time per client, and an unbounded scan costs ~8 s.
const QUERY = `query($realm: String!, $addr: String!, $from: Int!) {
  getTransactions(
    where: { success: { eq: true }, block_height: { gt: $from }, response: { events: { GnoEvent: {
      pkg_path: { eq: $realm },
      attrs: { key: { eq: "bettor" }, value: { eq: $addr } } } } } }
    order: { heightAndIndex: DESC }, limit: 200
  ) { hash block_height response { events { ... on GnoEvent { type pkg_path attrs { key value } } } } }
}`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** This wallet's BetPlaced and Claimed events in the realm. */
async function walletEvents(addr: string): Promise<{ bets: BetEvent[]; paid: BetEvent[] }> {
  let body: { data?: { getTransactions?: unknown[] }; errors?: { message?: string; extensions?: { retryAfterSeconds?: number } }[] } = {};
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(config.indexer, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: QUERY, variables: { realm: config.realm, addr, from: config.indexerFrom } }),
      signal: AbortSignal.timeout(25_000),
    });
    body = await res.json().catch(() => ({}));
    const wait = body.errors?.[0]?.extensions?.retryAfterSeconds;
    if (res.status === 429 && attempt === 0 && wait != null && wait <= 15) {
      await sleep(wait * 1000 + 250); // the indexer says when to come back
      continue;
    }
    if (!res.ok) throw new Error(`indexer HTTP ${res.status}`);
    break;
  }
  if (body.errors) throw new Error(body.errors[0]?.message ?? "indexer error");
  const bets: BetEvent[] = [];
  const paid: BetEvent[] = [];
  type Ev = { type?: string; pkg_path?: string; attrs?: { key: string; value: string }[] };
  type Tx = { hash: string; block_height: number; response?: { events?: Ev[] } };
  for (const tx of (body.data?.getTransactions ?? []) as Tx[]) {
    for (const e of tx.response?.events ?? []) {
      if (e.pkg_path !== config.realm || (e.type !== "BetPlaced" && e.type !== "Claimed")) continue;
      const a = Object.fromEntries((e.attrs ?? []).map((x) => [x.key, x.value]));
      // The filter matches the transaction; check the event is this wallet's.
      if (a.bettor !== addr) continue;
      (e.type === "BetPlaced" ? bets : paid).push({ market: Number(a.market), outcome: Number(a.outcome ?? -1), amount: Number(a.amount), height: tx.block_height, hash: tx.hash });
    }
  }
  return { bets, paid };
}

/** The same rule as p/kibitz/pool: stake * (total - fee) / winning stake, rounded down. */
function payoutOf(m: Market, amounts: number[], feeBps: number): { state: BetState; payout: number } {
  const staked = amounts.reduce((t, x) => t + x, 0);
  if (m.status === "voided") return { state: "refund", payout: staked };
  if (m.status === "open") return { state: m.bettingOpen ? "open" : "waiting", payout: 0 };
  if (m.winner < 0) return { state: "waiting", payout: 0 };
  const winPool = m.outcomes[m.winner]?.pool ?? 0;
  if (winPool === 0 || m.refund) return { state: "refund", payout: staked };
  const mine = amounts[m.winner] ?? 0;
  if (mine === 0) return { state: "lost", payout: 0 };
  const fee = Math.floor((m.total * feeBps) / 10_000);
  // BigInt: stake * total can pass 2^53 for large pools.
  const payout = Number((BigInt(mine) * BigInt(m.total - fee)) / BigInt(winPool));
  return { state: "won", payout };
}

const pickSan = (m: Market | null, i: number) =>
  !m ? `#${i + 1}` : i === m.outcomes.length - 1 ? "Other" : m.outcomes[i]?.san ?? `#${i + 1}`;

/**
 * Polls a wallet's bets. onSettled fires once per bet whose result becomes
 * known while the page is open (not for results already known on first load).
 */
export function useMyBets(addr: string | null, games: Game[], onSettled?: (b: MyBet) => void, onPaid?: (b: MyBet) => void) {
  // Keyed by wallet, so switching accounts never shows the last one's bets.
  const [state, setState] = useState<{ addr: string; bets: MyBet[] | null; error: string | null } | null>(null);
  // Settled markets never change: keep them. Histories of finished games too.
  const finalCache = useRef(new Map<number, Market>());
  const histCache = useRef(new Map<number, Market[]>());
  const known = useRef<Map<number, BetState> | null>(null);
  const gamesRef = useRef(games);
  const settledRef = useRef(onSettled);
  const paidRef = useRef(onPaid);
  const knownPaid = useRef<Set<number> | null>(null);
  useEffect(() => {
    gamesRef.current = games;
    settledRef.current = onSettled;
    paidRef.current = onPaid;
  });
  const feeBps = useRef<number | null>(null);
  // Payout txs found so far: a slow or failed indexer query must not turn a
  // paid bet back into "payout pending".
  const payTxs = useRef(new Map<number, string>());

  const load = useCallback(async (a: string) => {
    const { bets: evs, paid } = await walletEvents(a);
    if (feeBps.current == null) feeBps.current = (await api.params()).feeBps;
    const byMarket = new Map<number, { amounts: number[]; height: number; txs: string[] }>();
    for (const e of evs) {
      const cur = byMarket.get(e.market) ?? { amounts: [0, 0, 0, 0], height: e.height, txs: [] };
      cur.amounts[e.outcome] = (cur.amounts[e.outcome] ?? 0) + e.amount;
      cur.height = Math.max(cur.height, e.height);
      if (!cur.txs.includes(e.hash)) cur.txs.push(e.hash);
      byMarket.set(e.market, cur);
    }
    const payTx = payTxs.current;
    for (const e of paid) if (!payTx.has(e.market)) payTx.set(e.market, e.hash);
    const ids = [...byMarket.keys()];
    const markets = new Map<number, Market>();
    const missing: number[] = [];
    await Promise.all(ids.map(async (id) => {
      const hit = finalCache.current.get(id);
      if (hit) return void markets.set(id, hit);
      try {
        const m = await api.market(id);
        markets.set(id, m);
        if (m.status === "resolved" || m.status === "voided") finalCache.current.set(id, m);
      } catch {
        missing.push(id); // settled and moved to its game's history
      }
    }));
    if (missing.length) {
      const want = new Set(missing);
      for (const g of gamesRef.current) {
        if (!want.size) break;
        let h = histCache.current.get(g.id);
        if (!h) {
          h = await api.history(g.id).catch(() => [] as Market[]);
          if (g.status === "finished") histCache.current.set(g.id, h);
        }
        for (const m of h) {
          if (!want.has(m.id)) continue;
          markets.set(m.id, m);
          finalCache.current.set(m.id, m);
          want.delete(m.id);
        }
      }
    }
    const list: MyBet[] = ids.map((id) => {
      const { amounts, height, txs } = byMarket.get(id)!;
      const m = markets.get(id) ?? null;
      const staked = amounts.reduce((t, x) => t + x, 0);
      const r = m ? payoutOf(m, amounts, feeBps.current ?? 0) : { state: "unknown" as BetState, payout: 0 };
      return {
        market: id, gameId: m?.gameId ?? null, ply: m?.ply ?? null, amounts, staked,
        picks: amounts.flatMap((x, i) => (x > 0 ? [pickSan(m, i)] : [])),
        playedSan: m?.reportedSan ?? "", state: r.state, payout: r.payout,
        final: !!m && (m.status === "resolved" || m.status === "voided"),
        voided: m?.status === "voided", height,
        betTxs: [...txs].reverse(), payoutTx: payTx.get(id) ?? null,
      };
    }).sort((x, y) => y.height - x.height || y.market - x.market);

    const done = (s: BetState) => s === "won" || s === "lost" || s === "refund";
    if (known.current) {
      for (const b of list) {
        const before = known.current.get(b.market);
        if (done(b.state) && before !== undefined && !done(before)) settledRef.current?.(b);
      }
    }
    known.current = new Map(list.map((b) => [b.market, b.state]));
    {
      if (knownPaid.current) for (const b of list) if (b.payoutTx && !knownPaid.current.has(b.market)) paidRef.current?.(b);
      knownPaid.current = new Set(list.filter((b) => b.payoutTx).map((b) => b.market));
    }
    setState({ addr: a, bets: list, error: null });
  }, []);

  useEffect(() => {
    known.current = null;
    knownPaid.current = null;
    payTxs.current = new Map();
    if (!addr) return;
    const run = () => load(addr).catch((e) =>
      setState((s) => ({ addr, bets: s?.addr === addr ? s.bets : null, error: (e as Error).message })));
    const first = setTimeout(run, 0);
    const t = setInterval(run, 30_000); // the mainnet indexer rate-limits
    return () => { clearTimeout(first); clearInterval(t); };
  }, [addr, load]);

  /** Re-read now (after placing a bet). */
  const refresh = useCallback(() => { if (addr) load(addr).catch(() => {}); }, [addr, load]);
  const mine = state?.addr === addr ? state : null;
  return { bets: mine?.bets ?? null, error: mine?.error ?? null, refresh };
}

/** Totals over settled bets: net is what came back minus what went in. */
export function betTotals(bets: MyBet[]) {
  let staked = 0, back = 0, won = 0, lost = 0, pending = 0;
  for (const b of bets) {
    if (b.state === "open" || b.state === "waiting" || b.state === "unknown") { pending += b.staked; continue; }
    staked += b.staked;
    back += b.payout;
    if (b.state === "won") won++;
    if (b.state === "lost") lost++;
  }
  return { net: back - staked, won, lost, pending };
}
