// The live schedule: which real games Kibitz will open markets on next.
//
// Shared by the web app (the "Live & upcoming" banner) and the relayer
// (which goes live on the first of these once it starts), so both read the
// same list from the same Lichess data. Plain TypeScript with no imports:
// it runs in the browser and under Node's type stripping.
//
// Like the replay showcase, Kibitz runs one real game at a time: a handful
// of visitors in one market beat many empty markets. So the schedule takes
// board 1 of the top classical broadcasts on Lichess, soonest first, and
// marks which get markets (one ordinary game per slot, see Match.markets). Matches that draw a crowd (super-GMs, famous
// players, Lichess's best-tier events) are marked featured: they are
// highlighted in the app, never dropped for overlapping, and the relayer
// goes live on them even while another game runs.

export type Match = {
  /** Lichess broadcast round id (the stream to follow). */
  roundId: string;
  /** Lichess game (chapter) id of board 1, once pairings are out. */
  gameId?: string;
  event: string;
  round: string;
  /** Scheduled start, unix seconds. */
  startsAt: number;
  white?: string;
  black?: string;
  whiteElo?: number;
  blackElo?: number;
  /** The event's headline players, for rounds without pairings yet. */
  players?: string;
  /** The round has started. */
  live: boolean;
  /** Lichess broadcast page. */
  url: string;
  /** The game's label on chain, once both players are known. */
  label?: string;
  /** A match that draws a crowd, and why (shown as a badge). */
  featured?: string;
  /** Kibitz opens markets on it: one ordinary game per time slot (the
   *  strongest), plus every featured one. The rest are listed to watch. */
  markets: boolean;
};

type TopEntry = {
  tour: { id: string; name: string; tier?: number; info?: { fideTC?: string; players?: string } };
  round?: { id: string; name: string; startsAt?: number; ongoing?: boolean; finished?: boolean; url: string };
};
type RoundGame = { id: string; status?: string; players?: { name: string; rating?: number }[] };

/** How long a classical game is assumed to take, for "doesn't overlap". */
export const SLOT_SEC = 5 * 3600;
const HORIZON_SEC = 7 * 86400;
const MAX_MATCHES = 10;
const MAX_FETCH = 12;
/** Both players at least this (FIDE classical) is a super-GM game. */
export const SUPER_GM_ELO = 2700;
/** Lichess broadcast tiers: 3 normal, 4 high, 5 best. */
const BEST_TIER = 5;
/** Names that fill a broadcast's chat on their own: current elite and
 *  household names (surnames, lower case). */
const STARS = new Set([
  "carlsen", "nakamura", "caruana", "gukesh", "firouzja", "nepomniachtchi", "ding", "praggnanandhaa",
  "erigaisi", "abdusattorov", "sindarov", "giri", "so", "vachier-lagrave", "aronian", "anand",
  "keymer", "rapport", "duda", "mamedyarov", "wei", "niemann", "dubov", "vidit", "hou", "ju",
]);
const isStar = (name?: string) => !!name && STARS.has(lastName(name).toLowerCase());

/** Why a match is featured, or undefined. */
function featuredWhy(e: TopEntry, white?: { name: string; rating?: number }, black?: { name: string; rating?: number }): string | undefined {
  if (white && black && Math.min(white.rating ?? 0, black.rating ?? 0) >= SUPER_GM_ELO) return "Super-GM clash";
  if (isStar(white?.name) || isStar(black?.name)) return "Star player";
  if (!white && e.tour.info?.players?.split(",").some((n) => isStar(n.trim()))) return "Star players";
  if ((e.tour.tier ?? 0) >= BEST_TIER) return "Top event";
  return undefined;
}

/** "Sindarov, Javokhir" -> "Sindarov"; "Gukesh D" -> "Gukesh". */
export const lastName = (n: string) => (n.includes(",") ? n.split(",")[0] : n.split(" ")[0]).trim();

/** Keeps what the realm keeps in a label (it drops other characters, e.g.
 *  "|" and accents), so the label we send is the label stored. */
const realmSafe = (s: string) =>
  s.normalize("NFD").replace(/[^a-zA-Z0-9 +\-=.,:;%/#!?@()']/g, "").replace(/\s+/g, " ").trim();

/** Labels compare equal if they differ only in spacing (older games were
 *  stored with the realm's own cleanup, which can leave double spaces). */
export const sameLabel = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/** On-chain label, e.g. "Sunway Sitges 2026 Group A R2: Jacobson-Moussard". */
export function matchLabel(event: string, round: string, white: string, black: string): string {
  const r = round.match(/^Round (\d+)$/i);
  const head = realmSafe(r ? `${event} R${r[1]}` : `${event} ${round}`);
  const players = realmSafe(`: ${lastName(white)}-${lastName(black)}`);
  return (head.slice(0, 80 - players.length).trim() + players).slice(0, 80);
}

/** Classical, standard chess only: faster games void most markets, and the
 *  on-chain move checker plays standard chess, not Chess960. */
function eligible(e: TopEntry): boolean {
  return (
    !!e.round?.startsAt &&
    !e.round.finished &&
    (e.tour.tier ?? 0) >= 3 &&
    e.tour.info?.fideTC === "standard" &&
    !/freestyle|960|fischer/i.test(e.tour.name)
  );
}

const LICHESS = "https://lichess.org";

/**
 * Fetches the schedule from Lichess. `get` is fetch, or a wrapper that adds
 * a User-Agent on the server. A round that has started but whose board 1 is
 * already over is skipped.
 */
export async function fetchSchedule(
  get: (url: string) => Promise<Response> = (u) => fetch(u),
  now = Math.floor(Date.now() / 1000),
): Promise<Match[]> {
  const res = await get(`${LICHESS}/api/broadcast/top?page=1`);
  if (!res.ok) throw new Error(`lichess broadcast/top: HTTP ${res.status}`);
  const top = (await res.json()) as { active?: TopEntry[]; upcoming?: TopEntry[] };
  const entries = [...(top.active ?? []), ...(top.upcoming ?? [])].filter(eligible);
  const start = (e: TopEntry) => Math.floor(e.round!.startsAt! / 1000);
  const candidates = entries
    .filter((e) => start(e) <= now + HORIZON_SEC && start(e) > now - SLOT_SEC)
    // Likely crowd-pullers first (known before fetching pairings), then
    // bettable now, then the strongest events, then the soonest.
    .sort((a, b) => Number(!!featuredWhy(b)) - Number(!!featuredWhy(a)) || Number(start(b) <= now) - Number(start(a) <= now) ||
      (b.tour.tier ?? 0) - (a.tour.tier ?? 0) || start(a) - start(b))
    .slice(0, MAX_FETCH); // one Lichess request each: stay polite

  const picked: Match[] = [];
  for (const e of candidates) {
    const s = start(e);
    const r = e.round!;
    const m: Match = {
      roundId: r.id, event: e.tour.name, round: r.name, startsAt: s, live: s <= now,
      players: e.tour.info?.players, url: r.url, markets: false,
    };
    const board = await boardOne(get, r.id).catch(() => null);
    if (m.live && board && board.status && board.status !== "*") continue; // that game is over
    const [w, b] = board?.players ?? [];
    const paired = !!(board && w?.name && b?.name);
    m.featured = featuredWhy(e, paired ? w : undefined, paired ? b : undefined);
    if (!m.featured && picked.length >= MAX_MATCHES) continue;
    // Markets: one ordinary game per slot, and every featured one.
    m.markets = !!m.featured || !picked.some((x) => x.markets && !x.featured && Math.abs(x.startsAt - s) < SLOT_SEC);
    if (paired) {
      Object.assign(m, {
        gameId: board.id, white: w.name, black: b.name, whiteElo: w.rating, blackElo: b.rating,
        label: matchLabel(m.event, m.round, w.name, b.name),
      });
    }
    picked.push(m);
  }
  return picked.sort((a, b) => a.startsAt - b.startsAt);
}

async function boardOne(get: (url: string) => Promise<Response>, roundId: string): Promise<RoundGame | null> {
  const res = await get(`${LICHESS}/api/broadcast/-/-/${roundId}`);
  if (!res.ok) return null;
  const body = (await res.json()) as { games?: RoundGame[] };
  return body.games?.[0] ?? null;
}

let cache: { at: number; list: Promise<Match[]> } | null = null;

/** fetchSchedule for the browser, shared by everything on the page for up to `maxAgeMs`. */
export function cachedSchedule(maxAgeMs = 4 * 60_000): Promise<Match[]> {
  if (!cache || Date.now() - cache.at > maxAgeMs) {
    const list = fetchSchedule();
    cache = { at: Date.now(), list };
    list.catch(() => (cache = null)); // retry on the next call
  }
  return cache.list;
}
