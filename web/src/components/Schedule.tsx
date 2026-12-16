"use client";

// "Live & upcoming": the real games Kibitz opens markets on, from the live
// schedule (board 1 of the top classical broadcasts on Lichess). The relayer
// reads the same schedule and goes live on each game when it starts; until
// then the board plays famous replays.

import { useEffect, useState } from "react";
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

const matchup = (m: Match) => (m.white && m.black ? `${lastName(m.white)} vs ${lastName(m.black)}` : m.players ? `${m.event} (with ${m.players})` : m.event);

export function ScheduleBanner({ games, gameId, onPick }: { games: Game[]; gameId: number | null; onPick: (id: number) => void }) {
  const list = useSchedule();
  const now = useNow();
  if (!list?.length) return null;
  const star = list.find((m) => m.featured && m.startsAt > now);
  return (
    <section className="glass rounded-2xl p-3 sm:p-4">
      {star && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-gradient-to-r from-gold/20 to-gold/5 px-3 py-2 ring-1 ring-gold/40">
          <span className="text-[10px] font-black uppercase tracking-[0.2em] text-gold">★ Don&apos;t miss</span>
          <span className="text-sm font-semibold text-white">{matchup(star)}</span>
          <span className="text-xs text-white/55">{star.featured} · {when(star.startsAt)} ({startsIn(star.startsAt - now)})</span>
          <a href={calendarUrl(star)} target="_blank" rel="noreferrer" className="ml-auto rounded-full bg-gold px-3 py-1 text-xs font-black text-black hover:brightness-110">
            Add to calendar
          </a>
        </div>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-1">
        <h2 className="text-[10px] font-bold uppercase tracking-[0.22em] text-white/55">
          Real games, live on Kibitz
        </h2>
        <p className="text-[11px] text-white/40">
          Board 1 of top classical events, from Lichess. ★ marks the big ones. Kibitz opens markets on the featured games and one other at a time; famous replays fill the gaps.
        </p>
      </div>
      <div className="mt-3 flex snap-x gap-2.5 overflow-x-auto pb-1 [scrollbar-width:thin] xl:grid xl:grid-cols-5 xl:overflow-visible">
        {list.map((m) => (
          <MatchCard key={m.roundId} m={m} now={now}
            game={m.label ? games.find((g) => g.mode === "live" && sameLabel(g.label, m.label!)) : undefined}
            gameId={gameId} onPick={onPick} />
        ))}
      </div>
    </section>
  );
}

function MatchCard({ m, now, game, gameId, onPick }: {
  m: Match; now: number; game?: Game; gameId: number | null; onPick: (id: number) => void;
}) {
  const onChain = game?.status === "live";
  const watching = game && game.id === gameId;
  const started = m.live || m.startsAt <= now;
  return (
    <div className={`flex min-w-[220px] snap-start flex-col justify-between rounded-xl px-3 py-2.5 ring-1 xl:min-w-0
      ${!m.markets && !onChain ? "opacity-70 " : ""}${onChain ? "bg-rose-500/10 ring-rose-400/40" : m.featured ? "bg-gradient-to-b from-gold/15 to-gold/[0.03] ring-gold/50" : "bg-white/[0.03] ring-white/10"}`}>
      <div>
        {m.featured && <div className="mb-1 text-[10px] font-black uppercase tracking-[0.18em] text-gold">★ {m.featured}</div>}
        <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-[0.18em]">
          {onChain ? (
            <span className="flex items-center gap-1.5 text-rose-300"><span className="live-dot h-1.5 w-1.5 rounded-full bg-rose-400" />Live</span>
          ) : started ? (
            <span className="flex items-center gap-1.5 text-gold/90"><span className="live-dot h-1.5 w-1.5 rounded-full bg-gold" />Starting</span>
          ) : (
            <span className="text-white/45">{startsIn(m.startsAt - now)}</span>
          )}
          <span className="truncate normal-case tracking-normal font-semibold text-white/35">{started ? m.round : when(m.startsAt)}</span>
        </div>
        <div className="mt-1.5 truncate text-sm font-semibold text-white/90">
          {m.white && m.black ? (
            <>
              {lastName(m.white)}{m.whiteElo ? <span className="ml-1 font-mono text-[10px] text-white/35">{m.whiteElo}</span> : null}
              <span className="mx-1 font-normal text-white/35">vs</span>
              {lastName(m.black)}{m.blackElo ? <span className="ml-1 font-mono text-[10px] text-white/35">{m.blackElo}</span> : null}
            </>
          ) : (
            <span className="text-white/60">Pairings soon</span>
          )}
        </div>
        <div className="truncate text-[11px] text-white/40" title={`${m.event} · ${m.round}`}>
          {m.event}{started ? "" : ` · ${m.round}`}
        </div>
        {!m.white && m.players && <div className="truncate text-[11px] text-white/30">with {m.players}</div>}
      </div>
      <div className="mt-2">
        {onChain ? (
          watching ? (
            <span className="text-xs font-semibold text-rose-200/80">On your board now</span>
          ) : (
            <button onClick={() => onPick(game.id)} className="rounded-full bg-rose-500 px-3 py-1 text-xs font-black text-white hover:brightness-110">
              Bet on it →
            </button>
          )
        ) : started && m.markets ? (
          <span className="text-[11px] text-white/45">Markets open in a minute or two</span>
        ) : started ? (
          <a href={m.url} target="_blank" rel="noreferrer" className="text-[11px] text-white/45 hover:text-white/75">Watch on Lichess ↗ <span className="text-white/30">· no markets</span></a>
        ) : (
          <span className="flex items-center gap-3">
            {m.featured && (
              <a href={calendarUrl(m)} target="_blank" rel="noreferrer" className="text-[11px] font-semibold text-gold hover:text-gold-soft">+ Calendar</a>
            )}
            <a href={m.url} target="_blank" rel="noreferrer" className="text-[11px] text-white/40 hover:text-white/75">On Lichess ↗</a>
            {!m.markets && <span className="text-[11px] text-white/30">watch only</span>}
          </span>
        )}
      </div>
    </div>
  );
}
