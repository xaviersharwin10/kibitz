"use client";

// "Live & upcoming": the real games Kibitz opens markets on, from the live
// schedule (board 1 of the top classical broadcasts on Lichess). The relayer
// reads the same schedule and goes live on each game when it starts; until
// then the board plays famous replays.

import { useEffect, useRef, useState } from "react";
import type { Game } from "@/lib/chain";
import { fetchSchedule, lastName, sameLabel, type Match } from "@/lib/schedule";

const REFRESH_MS = 5 * 60_000;

function useSchedule(): Match[] | null {
  const [list, setList] = useState<Match[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => fetchSchedule().then((m) => alive && setList(m)).catch(() => {}); // keep the last list
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  return list;
}

function useNow(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function startsIn(sec: number): string {
  if (sec < 60) return "starting";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h >= 48) return `in ${Math.round(h / 24)} days`;
  return h ? `in ${h}h ${m}m` : `in ${m} min`;
}

function when(ts: number): string {
  const d = new Date(ts * 1000);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return sameDay ? `Today ${time}` : `${d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} ${time}`;
}

/** Google Calendar "add event" link for a match (no account data in it). */
function calendarUrl(m: Match): string {
  const fmt = (t: number) => new Date(t * 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const who = m.white && m.black ? `${lastName(m.white)} vs ${lastName(m.black)}` : m.event;
  const site = typeof window !== "undefined" ? window.location.origin : "";
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: `${who}: call the moves on Kibitz`,
    dates: `${fmt(m.startsAt)}/${fmt(m.startsAt + 5 * 3600)}`,
    details: `${m.event} · ${m.round}. Bet on every move while it's played: ${site}`,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

/** Order in the strip: on chain now, then about to get markets, then
 *  featured, then the rest by start time. */
function rank(m: Match, now: number, onChain: boolean): number {
  if (onChain) return 0;
  if (m.markets && m.startsAt <= now) return 1;
  if (m.featured) return 2;
  return 3;
}

/** "Live & upcoming" as one compact, sideways-scrolling strip, so the
 *  board stays fully on screen when someone lands. */
export function ScheduleBanner({ games, gameId, onPick }: { games: Game[]; gameId: number | null; onPick: (id: number) => void }) {
  const list = useSchedule();
  const now = useNow();
  const strip = useRef<HTMLDivElement>(null);
  if (!list?.length) return null;
  const chainGame = (m: Match) => (m.label ? games.find((g) => g.mode === "live" && g.status === "live" && sameLabel(g.label, m.label!)) : undefined);
  const items = list
    .map((m) => ({ m, game: chainGame(m) }))
    .sort((a, b) => rank(a.m, now, !!a.game) - rank(b.m, now, !!b.game) || a.m.startsAt - b.m.startsAt);
  const scroll = (dir: number) => strip.current?.scrollBy({ left: dir * strip.current.clientWidth * 0.8, behavior: "smooth" });
  return (
    <section className="glass relative flex items-stretch gap-2 rounded-2xl p-1.5">
      <div className="hidden shrink-0 flex-col justify-center px-2.5 sm:flex"
        title="Board 1 of top classical events, from Lichess. ★ marks the big ones. Kibitz opens markets on featured games and one other at a time; famous replays fill the gaps.">
        <span className="text-[10px] font-bold uppercase leading-tight tracking-[0.2em] text-white/55">Real<br />games</span>
        <span className="mt-0.5 text-[10px] text-white/30">ⓘ</span>
      </div>
      <button onClick={() => scroll(-1)} aria-label="Scroll left" className="hidden shrink-0 rounded-lg px-1.5 text-white/40 hover:bg-white/5 hover:text-white lg:block">‹</button>
      <div ref={strip} className="flex min-w-0 flex-1 snap-x gap-1.5 overflow-x-auto [mask-image:linear-gradient(to_right,transparent,black_12px,black_calc(100%-24px),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map(({ m, game }) => (
          <MatchChip key={m.roundId} m={m} now={now} game={game} gameId={gameId} onPick={onPick} />
        ))}
      </div>
      <button onClick={() => scroll(1)} aria-label="Scroll right" className="hidden shrink-0 rounded-lg px-1.5 text-white/40 hover:bg-white/5 hover:text-white lg:block">›</button>
    </section>
  );
}

function MatchChip({ m, now, game, gameId, onPick }: {
  m: Match; now: number; game?: Game; gameId: number | null; onPick: (id: number) => void;
}) {
  const onChain = !!game;
  const watching = game && game.id === gameId;
  const started = m.live || m.startsAt <= now;
  const players = m.white && m.black ? (
    <>
      {lastName(m.white)}{m.whiteElo ? <span className="ml-0.5 font-mono text-[9px] text-white/35">{m.whiteElo}</span> : null}
      <span className="mx-1 font-normal text-white/35">vs</span>
      {lastName(m.black)}{m.blackElo ? <span className="ml-0.5 font-mono text-[9px] text-white/35">{m.blackElo}</span> : null}
    </>
  ) : <span className="text-white/55">Pairings soon</span>;
  const status = onChain ? (
    <span className="flex items-center gap-1 text-rose-300"><span className="live-dot h-1.5 w-1.5 rounded-full bg-rose-400" />Live</span>
  ) : started ? (
    <span className={m.markets ? "flex items-center gap-1 text-gold/90" : "text-white/40"}>
      {m.markets && <span className="live-dot h-1.5 w-1.5 rounded-full bg-gold" />}{m.markets ? "Starting" : "Playing"}
    </span>
  ) : (
    <span className="text-white/45" title={when(m.startsAt)}>{startsIn(m.startsAt - now)}</span>
  );
  const action = onChain ? (
    watching ? <span className="text-[10px] font-semibold text-rose-200/80">on your board</span>
      : <button onClick={() => onPick(game.id)} className="rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-black text-white hover:brightness-110">Bet →</button>
  ) : m.featured && !started ? (
    <a href={calendarUrl(m)} target="_blank" rel="noreferrer" className="rounded-full bg-gold px-2 py-0.5 text-[10px] font-black text-black hover:brightness-110" title="Add to Google Calendar">+ Calendar</a>
  ) : (
    <a href={m.url} target="_blank" rel="noreferrer" className="text-[10px] text-white/35 hover:text-white/75" title={m.markets ? "On Lichess" : "Watch on Lichess (no markets on Kibitz)"}>
      {m.markets ? "Lichess ↗" : "watch ↗"}
    </a>
  );
  return (
    <div title={`${m.event} · ${m.round}${m.players && !m.white ? ` · with ${m.players}` : ""} · ${when(m.startsAt)}${m.markets ? "" : " · watch only, no markets"}`}
      className={`flex w-[214px] shrink-0 snap-start flex-col justify-center rounded-xl px-2.5 py-1.5 ring-1
      ${onChain ? "bg-rose-500/10 ring-rose-400/40" : m.featured ? "bg-gradient-to-b from-gold/15 to-gold/[0.03] ring-gold/50" : "bg-white/[0.03] ring-white/10"}
      ${!m.markets && !onChain ? "opacity-60" : ""}`}>
      <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-[0.14em]">
        <span className="flex min-w-0 items-center gap-1.5">
          {status}
          {m.featured && <span className="truncate text-gold">★ {m.featured}</span>}
        </span>
        {action}
      </div>
      <div className="mt-0.5 truncate text-[13px] font-semibold text-white/90">{players}</div>
      <div className="truncate text-[10px] text-white/40">{m.event}</div>
    </div>
  );
}
