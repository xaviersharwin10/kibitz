// The live schedule: which real games Kibitz will open markets on next.
//
// Shared by the web app (the "Live & upcoming" banner) and the relayer
// (which goes live on the first of these once it starts), so both read the
// same list from the same Lichess data. Plain TypeScript with no imports:
// it runs in the browser and under Node's type stripping.
//
// Like the replay showcase, Kibitz runs one real game at a time: a handful
// of visitors in one market beat many empty markets. So the schedule takes
// board 1 of the top-tier classical broadcasts on Lichess, keeps games
// where both players are rated MIN_ELO+, and drops overlaps: at most five,
// soonest first.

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
};

type TopEntry = {
  tour: { id: string; name: string; tier?: number; info?: { fideTC?: string; players?: string } };
  round?: { id: string; name: string; startsAt?: number; ongoing?: boolean; finished?: boolean; url: string };
};
type RoundGame = { id: string; status?: string; players?: { name: string; rating?: number }[] };

/** How long a classical game is assumed to take, for "doesn't overlap". */
export const SLOT_SEC = 5 * 3600;
const HORIZON_SEC = 7 * 86400;
const MAX_MATCHES = 5;
/** Elite games only: Lichess's top editorial tier, and both players on
 *  board 1 rated at least this (FIDE classical). */
const MIN_TIER = 4;
export const MIN_ELO = 2600;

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
    (e.tour.tier ?? 0) >= MIN_TIER &&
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
    // Bettable now first, then the strongest events, then the soonest.
    .sort((a, b) => Number(start(b) <= now) - Number(start(a) <= now) || (b.tour.tier ?? 0) - (a.tour.tier ?? 0) || start(a) - start(b));

  const picked: Match[] = [];
  for (const e of candidates) {
    if (picked.length >= MAX_MATCHES) break;
    const s = start(e);
    if (picked.some((m) => Math.abs(m.startsAt - s) < SLOT_SEC)) continue;
    const r = e.round!;
    const m: Match = {
      roundId: r.id, event: e.tour.name, round: r.name, startsAt: s, live: s <= now,
      players: e.tour.info?.players, url: r.url,
    };
    const board = await boardOne(get, r.id).catch(() => null);
    if (m.live && board && board.status && board.status !== "*") continue; // that game is over
    const [w, b] = board?.players ?? [];
    // Once pairings are out, keep only elite games (an unrated player fails).
    if (board && w?.name && b?.name && Math.min(w.rating ?? 0, b.rating ?? 0) < MIN_ELO) continue;
    if (board && w?.name && b?.name) {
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
