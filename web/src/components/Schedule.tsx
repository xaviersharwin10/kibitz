"use client";

// "Live & upcoming": the real games Kibitz opens markets on, from the live
// schedule (board 1 of the top classical broadcasts on Lichess). The relayer
// reads the same schedule and goes live on each game when it starts; until
// then the board plays famous replays.

import { useEffect, useState, type ReactNode } from "react";
import type { Game } from "@/lib/chain";
import { config } from "@/lib/config";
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

/**
 * Google Calendar "add event" link for a match (no account data in it).
 * Mainnet only: that's where real games get real-GNOT markets, so the
 * reminder links straight to the mainnet app.
 *
 * A template link can't carry an image or a colour, so the event stands out
 * with what it can carry: an emoji-led title and a formatted description
 * (Google renders <b>, <i>, <br>, <a>, <ul>/<li> there).
 */
function calendarUrl(m: Match): string {
  const fmt = (t: number) => new Date(t * 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const paired = !!(m.white && m.black);
  const who = paired ? `${lastName(m.white!)} vs ${lastName(m.black!)}` : m.event;
  const site = typeof window !== "undefined" ? `${window.location.origin}/?net=mainnet` : "";
  const elo = (e?: number) => (e ? ` (${e})` : "");
  const players = paired
    ? `<b>${m.white}</b>${elo(m.whiteElo)} <i>vs</i> <b>${m.black}</b>${elo(m.blackElo)}`
    : m.players ? `with ${m.players}` : "";
  const details = [
    `<b>♟️ KIBITZ · CALL THE NEXT MOVE</b>`,
    ``,
    `🏆 <b>${m.event}</b> · ${m.round}${m.featured ? ` · ★ ${m.featured}` : ""}`,
    players ? `⚔️ ${players}` : null,
    ``,
    `Every move of this game is its own 60-second market on Gno.land:`,
    `<ul><li>👀 Watch the board, live from the broadcast</li><li>🎯 Call the move before it's played</li><li>💰 Right? Split the pot with everyone who saw it</li></ul>`,
    `👉 <a href="${site}"><b>Open Kibitz and play</b></a>`,
    ``,
    `<i>Every move is checked for legality on chain, and winners are paid automatically.</i>`,
    `📺 Follow on Lichess: <a href="${m.url}">${m.url}</a>`,
  ].filter((l) => l !== null).join("<br>");
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: `♟️ ${who} · Call the next move on Kibitz`,
    dates: `${fmt(m.startsAt)}/${fmt(m.startsAt + 5 * 3600)}`,
    details,
    location: site,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

/**
 * The games panel: what you can bet on now (the games on chain, passed in as
 * betNow), the real games Kibitz goes live on next, with a countdown, and
 * everything else on Lichess folded into one line. Replaces a full-width
 * strip of chips, most of which could not be bet on.
 */
export function GamesPanel({ games, betNow, className = "" }: { games: Game[]; betNow?: ReactNode; className?: string }) {
  const list = useSchedule();
  const now = useNow();
  const onChain = (m: Match) => !!m.label && games.some((g) => g.mode === "live" && g.status === "live" && sameLabel(g.label, m.label!));
  const rest = (list ?? []).filter((m) => !onChain(m));
  // Kibitz opens markets on these (featured, or the strongest game of a slot).
  const soon = rest.filter((m) => m.markets).sort((a, b) => a.startsAt - b.startsAt).slice(0, 4);
  const others = rest.filter((m) => !soon.includes(m)).sort((a, b) => Number(b.live) - Number(a.live) || a.startsAt - b.startsAt);
  if (!betNow && !soon.length && !others.length) return null;
  return (
    <section className={`glass flex min-h-0 flex-col rounded-2xl ${className}`}>
      <div className="min-h-0 space-y-4 overflow-y-auto p-3 [scrollbar-width:thin]">
        {betNow && (
          <div>
            <Heading>Bet now</Heading>
            {betNow}
          </div>
        )}
        {soon.length > 0 && (
          <div>
            <Heading hint="Real games from the Lichess broadcasts. Kibitz goes live on each one when it starts.">Starting soon</Heading>
            <ul className="space-y-1.5">
              {soon.map((m) => <SoonRow key={m.roundId} m={m} now={now} />)}
            </ul>
          </div>
        )}
        {others.length > 0 && (
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-2 py-1.5 text-xs text-white/50 hover:bg-white/5 hover:text-white/80">
              <span>+{others.length} more {others.length === 1 ? "game" : "games"} on Lichess <span className="text-white/30">(watch only)</span></span>
              <span className="text-[10px] transition group-open:rotate-180">▼</span>
            </summary>
            <ul className="mt-1 space-y-0.5">
              {others.map((m) => (
                <li key={m.roundId}>
                  <a href={m.url} target="_blank" rel="noreferrer" title={`${m.event} · ${m.round} · ${when(m.startsAt)}`}
                    className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs hover:bg-white/5">
                    <span className="min-w-0 truncate text-white/65">{matchTitle(m)}</span>
                    <span className="shrink-0 text-[10px] text-white/35">{m.live || m.startsAt <= now ? "playing ↗" : startsIn(m.startsAt - now)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}

function Heading({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-[0.2em] text-white/40" title={hint}>
      {children}{hint && <span className="ml-1 text-white/25">ⓘ</span>}
    </div>
  );
}

/** Players once pairings are out; until then the event's headline names, or just the event. */
function matchTitle(m: Match): ReactNode {
  if (m.white && m.black) return <>{lastName(m.white)} <span className="text-white/35">vs</span> {lastName(m.black)}</>;
  return m.event;
}

function SoonRow({ m, now }: { m: Match; now: number }) {
  const started = m.live || m.startsAt <= now;
  const paired = !!(m.white && m.black);
  return (
    <li className={`rounded-xl px-3 py-2 ring-1 ${m.featured ? "bg-gradient-to-b from-gold/[0.12] to-gold/[0.02] ring-gold/35" : "bg-white/[0.03] ring-white/8"}`}
      title={`${m.event} · ${m.round} · ${when(m.startsAt)}`}>
      <div className="flex items-center justify-between gap-2">
        <span className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] ${started ? "text-gold" : "text-white/55"}`}>
          {started && <span className="live-dot h-1.5 w-1.5 rounded-full bg-gold" />}
          {started ? "Going live" : startsIn(m.startsAt - now)}
          {m.featured && <span className="truncate font-black normal-case tracking-normal text-gold">★ {m.featured}</span>}
        </span>
        {!started ? ( /* TEMP: testnet too, for testing; restore "&& config.real" */
          <a href={calendarUrl(m)} target="_blank" rel="noreferrer" title="Add to Google Calendar"
            className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white/80 hover:bg-gold hover:text-black">+ Calendar</a>
        ) : (
          <a href={m.url} target="_blank" rel="noreferrer" className="shrink-0 text-[10px] text-white/40 hover:text-white/80">Lichess ↗</a>
        )}
      </div>
      <div className="mt-0.5 truncate text-sm font-semibold text-white/90">
        {matchTitle(m)}
        {paired && (m.whiteElo || m.blackElo) ? <span className="ml-1.5 font-mono text-[10px] font-normal text-white/35">{m.whiteElo ?? "?"}–{m.blackElo ?? "?"}</span> : null}
      </div>
      <div className="truncate text-[11px] text-white/40">
        {paired ? m.event : m.players ? `with ${m.players}` : m.round} · {when(m.startsAt)}
      </div>
    </li>
  );
}
