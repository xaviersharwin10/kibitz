// Move sources: where the relayer learns the real moves.
//   ReplaySource: a PGN file (e.g. data/captures/*.pgn), moves released on a
//                 schedule derived from the players' real %clk think times.
//   LiveSource:   a Lichess broadcast round stream.

import { readFileSync } from "node:fs";
import { clkSeconds, parsePgn, replay, type PgnGame, type Ply } from "./pgn.ts";

export interface MoveSource {
  white: string;
  black: string;
  /** Short display title, e.g. "WCC 2026 G12: Gukesh-Sindarov". */
  title: string;
  /** Resolves with ply n (1-based) when it has been played, or null if the game ended before it. */
  get(n: number): Promise<Ply | null>;
  /** Final result once known ("1-0", "0-1", "1/2-1/2"), else "*". */
  result(): string;
  /** False when ply n will never come (a replay past its last move). Live sources can't know. */
  has?(n: number): boolean;
  /** True when ply n has already been played (a live source catching up). */
  played?(n: number): boolean;
  close(): void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function names(g: PgnGame) {
  return { white: g.headers.White ?? "White", black: g.headers.Black ?? "Black" };
}

// "Sindarov, Javokhir" -> "Sindarov"; "Gukesh D" -> "Gukesh".
const surname = (n: string) => (n.includes(",") ? n.split(",")[0] : n.split(" ")[0]).trim();

/** Short display title from PGN headers, e.g. "WCC 2026 G12: Gukesh-Sindarov". */
export function gameTitle(h: Record<string, string>): string {
  const players = `${surname(h.White ?? "White")}-${surname(h.Black ?? "Black")}`;
  const round = (h.Round ?? "").split(".")[0];
  const year = (h.Date ?? "").slice(0, 4);
  const event = h.Event ?? "";
  if (/world chess championship/i.test(event) && round && round !== "?") {
    return `WCC ${/^\d{4}$/.test(year) ? year + " " : ""}G${round}: ${players}`;
  }
  return event ? `${event}${round && round !== "?" ? " R" + round : ""}: ${players}` : players;
}

/** Think time of ply i (0-based) in seconds from the clocks, or null. */
export function thinkSeconds(plies: Ply[], i: number, incrementFromMove = 41, incrementSec = 30): number | null {
  const cur = plies[i]?.clk;
  const before = i >= 2 ? plies[i - 2]?.clk : i < 2 ? "2:00:00" : null; // first moves start from 2h
  if (!cur || !before) return null;
  const moveNo = Math.floor(i / 2) + 1;
  const inc = moveNo >= incrementFromMove ? incrementSec : 0;
  return Math.max(0, clkSeconds(before) - clkSeconds(cur) + inc);
}

export class ReplaySource implements MoveSource {
  white: string;
  black: string;
  title: string;
  private plies: Ply[];
  private res: string;
  private opts: { scale: number; minSec: number; maxSec: number; bookSec: number; marketFrom: number };

  /**
   * @param scale   multiplies real think times (0.25 = 4x faster)
   * @param minSec  floor for a market ply's delay (must exceed the betting window)
   * @param maxSec  cap for a market ply's delay
   * @param bookSec delay for plies without a market (opening)
   */
  constructor(
    file: string,
    opts: { scale: number; minSec: number; maxSec: number; bookSec: number; marketFrom: number },
  ) {
    this.opts = opts;
    const g = parsePgn(readFileSync(file, "utf8"));
    this.plies = replay(g);
    this.res = g.result;
    ({ white: this.white, black: this.black } = names(g));
    this.title = gameTitle(g.headers);
  }

  get length() {
    return this.plies.length;
  }

  has(n: number) {
    return n >= 1 && n <= this.plies.length;
  }

  async get(n: number): Promise<Ply | null> {
    const p = this.plies[n - 1];
    if (!p) return null;
    await sleep(this.delaySec(n) * 1000);
    return p;
  }

  /** Seconds to wait before releasing ply n, measured from when it is requested. */
  delaySec(n: number): number {
    if (n < this.opts.marketFrom) return this.opts.bookSec;
    const think = thinkSeconds(this.plies, n - 1) ?? 60;
    return Math.min(this.opts.maxSec, Math.max(this.opts.minSec, think * this.opts.scale));
  }

  result() {
    return this.res;
  }

  close() {}
}

export class LiveSource implements MoveSource {
  white = "White";
  black = "Black";
  title = "Live game";
  private plies: Ply[] = [];
  private res = "*";
  private waiters: (() => void)[] = [];
  private stopped = false;
  private roundId: string;
  private gameId?: string;
  private warned = false;
  private seen = false;

  /** @param gameId the Lichess game (chapter) to follow; a round streams
   *  every board, and without one only a single-board round makes sense. */
  constructor(roundId: string, gameId?: string) {
    this.roundId = roundId;
    this.gameId = gameId;
    void this.loop();
  }

  played(n: number) {
    return n <= this.plies.length;
  }

  /** Resolves once the game's first PGN has arrived (names, moves so far). */
  async first(timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!this.seen && Date.now() < deadline) await sleep(500);
    if (!this.seen) throw new Error(`no PGN for ${this.gameId ?? this.roundId} within ${timeoutMs / 1000}s`);
  }

  private async loop() {
    let backoff = 2000;
    while (!this.stopped && this.res === "*") {
      try {
        const res = await fetch(`https://lichess.org/api/stream/broadcast/round/${this.roundId}.pgn`, {
          headers: { "User-Agent": "kibitz-relayer/0.1 (hackathon project)" },
        });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        backoff = 2000;
        let buf = "";
        const dec = new TextDecoder();
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          buf += dec.decode(chunk, { stream: true });
          let sep: number;
          while ((sep = buf.indexOf("\n\n\n")) !== -1) {
            const pgn = buf.slice(0, sep).trim();
            buf = buf.slice(sep + 3);
            if (pgn) this.update(pgn);
          }
          if (this.stopped || this.res !== "*") break;
        }
      } catch (e) {
        console.log(new Date().toISOString(), "[live] stream error:", (e as Error).message);
      }
      if (this.res === "*" && !this.stopped) {
        await sleep(backoff);
        backoff = Math.min(backoff * 2, 60000);
      }
    }
  }

  private update(pgn: string) {
    const g = parsePgn(pgn);
    const url = g.headers.GameURL ?? g.headers.Site ?? "";
    if (this.gameId && !url.endsWith("/" + this.gameId)) return; // another board
    // The realm's move checker plays standard chess from the start position.
    if ((g.headers.Variant && g.headers.Variant !== "Standard") || g.headers.FEN) {
      if (!this.warned) console.log(new Date().toISOString(), `[live] ${url}: not standard chess from the start; ignoring`);
      this.warned = true;
      return;
    }
    ({ white: this.white, black: this.black } = names(g));
    this.title = gameTitle(g.headers);
    this.seen = true;
    const plies = replay(g);
    // Never go backwards: a shorter PGN is an upstream correction we cannot undo on chain.
    if (plies.length > this.plies.length) {
      // Stamp each new move with when we first saw it: the realm voids a
      // market whose move was played before betting closed. (After a
      // reconnect the stamp is late, never early, so it can't void unfairly.)
      const seenAt = Math.floor(Date.now() / 1000);
      for (let i = 0; i < plies.length; i++) plies[i].seenAt = this.plies[i]?.seenAt ?? seenAt;
      for (let i = 0; i < this.plies.length; i++) {
        if (plies[i].uci !== this.plies[i].uci) {
          console.log(new Date().toISOString(), `[live] WARNING: ply ${i + 1} changed upstream (${this.plies[i].uci} -> ${plies[i].uci})`);
          break;
        }
      }
      this.plies = plies;
    }
    this.res = g.result;
    this.waiters.splice(0).forEach((w) => w());
  }

  async get(n: number): Promise<Ply | null> {
    for (;;) {
      if (this.plies[n - 1]) return this.plies[n - 1];
      if (this.res !== "*" || this.stopped) return null;
      await new Promise<void>((r) => this.waiters.push(r));
    }
  }

  result() {
    return this.res;
  }

  close() {
    this.stopped = true;
    this.waiters.splice(0).forEach((w) => w());
  }
}
