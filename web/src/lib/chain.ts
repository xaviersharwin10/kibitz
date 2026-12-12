// Read-only access to the realm over Tendermint RPC (vm/qeval on the
// realm's *JSON() views). No wallet needed to watch.
import { config } from "./config";

export type Params = {
  admin: string; relayer: string; paused: boolean;
  betWindowSec: number; disputeWindowSec: number;
  minBet: number; maxBet: number; disputeBond: number;
  defaultStartPly: number; feeBps: number; now: number;
  lastGameId: number; lastMarketId: number;
};

export type Game = {
  id: number; label: string; mode: string; white: string; black: string;
  fen: string; ply: number; startPly: number; windowSec: number;
  status: "live" | "finished"; result: string; lastUci: string; lastSan: string;
  openMarket: number; markets: number[]; createdAt: number; now: number;
};

export type Outcome = { san: string; uci: string; pool: number; shareBps: number };
export type Bettor = {
  addr: string; name: string; agent: boolean; amounts: number[];
  total: number; payout: number; claimed: boolean; note: string;
};
export type Market = {
  id: number; gameId: number; ply: number; fen: string; whiteToMove: boolean;
  outcomes: Outcome[]; total: number; openedAt: number; closeAt: number;
  status: "open" | "reported" | "disputed" | "resolved" | "voided";
  bettingOpen: boolean; reportedUci: string; reportedSan: string; reportedAt: number;
  winner: number; disputeUntil: number; refund: boolean; distributed: number;
  paid: number; dust: number; voidReason: string; bettors: Bettor[]; now: number;
};

export type Side = { pnl: number; staked: number; markets: number; wins: number };
export type Leaderboard = {
  players: { addr: string; name: string; agent: boolean; pnl: number; staked: number; bets: number; wins: number }[];
  humans: Side; machines: Side;
};
export type Claimable = { market: number; amount: number };

function b64(s: string) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(s)));
}
function unb64(s: string) {
  return new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
}

// Testnet RPC nodes occasionally hang a request; never let one stall the UI.
// The app polls, so a timed-out read is simply retried on the next tick.
async function abciQuery(path: string, data: string): Promise<string> {
  const url = `${config.rpc}/abci_query?path=${encodeURIComponent(JSON.stringify(path))}&data=${encodeURIComponent(b64(data))}`;
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
  const body = await res.json();
  const r = body?.result?.response?.ResponseBase;
  if (!r) throw new Error("RPC: bad response");
  if (r.Error) throw new Error(String(r.Log || "query failed").split("\n")[2] ?? "query failed");
  return r.Data ? unb64(r.Data) : "";
}

/** Evaluates a realm expression returning a string, e.g. GameJSON(1). */
export async function qeval(expr: string): Promise<string> {
  const out = await abciQuery("vm/qeval", `${config.realm}.${expr}`);
  const m = out.match(/^\("((?:[^"\\]|\\[\s\S])*)" string\)/);
  if (!m) throw new Error(`unexpected qeval result: ${out.slice(0, 80)}`);
  return JSON.parse(`"${m[1]}"`);
}

export async function qjson<T>(expr: string): Promise<T> {
  return JSON.parse(await qeval(expr)) as T;
}

export const api = {
  params: () => qjson<Params>("ParamsJSON()"),
  games: (limit = 20) => qjson<Game[]>(`GamesJSON(${limit})`),
  game: (id: number) => qjson<Game>(`GameJSON(${id})`),
  market: (id: number) => qjson<Market>(`MarketJSON(${id})`),
  leaderboard: () => qjson<Leaderboard>("LeaderboardJSON()"),
  claimable: (addr: string) => qjson<Claimable[]>(`ClaimableJSON("${addr}")`),
  balance: async (addr: string) => {
    const out = await abciQuery(`bank/balances/${addr}`, "");
    const m = out.match(/(\d+)ugnot/);
    return m ? Number(m[1]) : 0;
  },
};

export const gnot = (ugnot: number, digits = 2) =>
  (ugnot / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: digits });

export const shortAddr = (a: string) => (a.length > 14 ? `${a.slice(0, 7)}…${a.slice(-4)}` : a);

/** Signed GNOT for profit/loss: "+2.39", "-1.2", and "±0" for rounding dust. */
export const signedGnot = (ugnot: number, digits = 2) => {
  if (Math.abs(ugnot) < 0.5 * 10 ** (6 - digits)) return "±0";
  return (ugnot > 0 ? "+" : "") + gnot(ugnot, digits);
};
