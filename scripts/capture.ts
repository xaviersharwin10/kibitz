// Kibitz capture daemon: records the Lichess WCC 2026 broadcast stream with
// receive timestamps, so replays can reproduce real think times and we can
// measure the broadcast delay.
//
// Usage: node scripts/capture.ts            (run forever, follow the match)
//        node scripts/capture.ts --once ID  (capture one round, then exit)
//
// Output per round in data/captures/:
//   <slug>.raw.jsonl    every raw chunk: {"t": recv ISO time, "ms": epoch ms, "chunk": "..."}
//   <slug>.plies.jsonl  one line per new ply seen: {"t","ms","ply","san","clk"}
//   <slug>.pgn          latest full PGN snapshot
// Raw chunks are the source of truth; the other two files are conveniences.
//
// Zero dependencies (Node >= 22.18 runs this TypeScript directly).

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const TOUR_ID = process.env.KIBITZ_TOUR_ID ?? "qfkdt8mn"; // FIDE World Chess Championship 2026
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "captures");
const UA = "kibitz-capture/0.1 (hackathon project)";
const LEAD_MS = 15 * 60_000; // connect this long before a round's scheduled start
const MAX_ROUND_MS = 9 * 3600_000; // give up on a round this long after its start
const IDLE_POLL_MS = 30 * 60_000; // re-check the schedule at least this often

type Round = { id: string; slug: string; name: string; startsAt?: number; finished?: boolean };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

async function fetchRounds(): Promise<Round[]> {
  const res = await fetch(`https://lichess.org/api/broadcast/${TOUR_ID}`, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`tour fetch: HTTP ${res.status}`);
  const body = (await res.json()) as { rounds: Round[] };
  return body.rounds;
}

const SAN_RE = /^(?:[NBRQK]?[a-h]?[1-8]?x?[a-h][1-8](?:=[NBRQ])?|O-O-O|O-O)[+#]?[!?]*$/;

// Mainline plies with their clocks. Comments can hold SAN-looking text
// ("Inaccuracy. h5 was best.") and a move can have several comment blocks
// with %clk in any of them, so tokenize instead of regex-matching moves.
function parsePlies(pgn: string): { san: string; clk: string | null }[] {
  const headerEnd = pgn.search(/\n\s*\n/);
  const text = headerEnd === -1 ? pgn : pgn.slice(headerEnd);
  const plies: { san: string; clk: string | null }[] = [];
  let depth = 0; // variation nesting; only depth 0 is the mainline
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    if (c === "{") {
      const end = text.indexOf("}", i);
      const body = text.slice(i + 1, end === -1 ? text.length : end);
      const clk = body.match(/%clk\s+([0-9:]+)/)?.[1];
      if (clk && depth === 0 && plies.length) plies[plies.length - 1].clk = clk;
      i = end === -1 ? text.length : end + 1;
    } else if (c === "(") {
      depth++, i++;
    } else if (c === ")") {
      depth = Math.max(0, depth - 1), i++;
    } else if (/\s/.test(c)) {
      i++;
    } else {
      let j = i;
      while (j < text.length && !/[\s{}()]/.test(text[j])) j++;
      const tok = text.slice(i, j).replace(/^\d+\.(\.\.)?/, ""); // "12.Nf3" / "12...Nf3"
      if (depth === 0 && SAN_RE.test(tok)) plies.push({ san: tok.replace(/[!?]+$/, ""), clk: null });
      i = j;
    }
  }
  return plies;
}

const resultOf = (pgn: string) => pgn.match(/\[Result "([^"]*)"\]/)?.[1] ?? "*";

// Streams one round until its game has a result (or the time budget runs out),
// reconnecting with backoff whenever Lichess closes the stream.
async function captureRound(r: Round): Promise<void> {
  const base = join(OUT_DIR, `wcc2026-${r.slug}-${r.id}`);
  // Budget from the later of scheduled start and now, so a restart mid-game
  // (crash, reboot) still gets a full window.
  const deadline = Math.max(r.startsAt ?? 0, Date.now()) + MAX_ROUND_MS;
  let seenPlies = 0;
  let backoff = 2_000;
  log(`capturing ${r.name} (${r.id}) -> ${base}.*`);

  while (Date.now() < deadline) {
    let buf = "";
    let finished = false;
    try {
      const res = await fetch(`https://lichess.org/api/stream/broadcast/round/${r.id}.pgn`, {
        headers: { "User-Agent": UA },
      });
      if (!res.ok || !res.body) throw new Error(`stream: HTTP ${res.status}`);
      log(`stream open for ${r.id}`);
      backoff = 2_000;
      const decoder = new TextDecoder();
      for await (const bytes of res.body as unknown as AsyncIterable<Uint8Array>) {
        const now = Date.now();
        const chunk = decoder.decode(bytes, { stream: true });
        appendFileSync(`${base}.raw.jsonl`, JSON.stringify({ t: new Date(now).toISOString(), ms: now, chunk }) + "\n");
        buf += chunk;
        // Each update is a full PGN terminated by a blank-line separator.
        let sep: number;
        while ((sep = buf.indexOf("\n\n\n")) !== -1) {
          const pgn = buf.slice(0, sep).trim();
          buf = buf.slice(sep + 3);
          if (!pgn) continue;
          writeFileSync(`${base}.pgn`, pgn + "\n");
          const plies = parsePlies(pgn);
          for (let i = seenPlies; i < plies.length; i++) {
            appendFileSync(
              `${base}.plies.jsonl`,
              JSON.stringify({ t: new Date(now).toISOString(), ms: now, ply: i + 1, ...plies[i] }) + "\n",
            );
          }
          if (plies.length > seenPlies) log(`${r.id}: ply ${plies.length} ${plies.at(-1)?.san}`);
          // A shorter PGN means a correction upstream; record it but keep the high-water mark.
          if (plies.length < seenPlies) log(`${r.id}: PGN shrank to ${plies.length} plies (correction?)`);
          seenPlies = Math.max(seenPlies, plies.length);
          const result = resultOf(pgn);
          if (result !== "*") {
            log(`${r.id}: result ${result}`);
            finished = true;
          }
        }
        if (finished) break;
      }
    } catch (e) {
      log(`stream error for ${r.id}: ${(e as Error).message}`);
    }
    if (finished) return;
    log(`stream for ${r.id} closed; reconnecting in ${backoff / 1000}s`);
    await sleep(backoff);
    backoff = Math.min(backoff * 2, 60_000);
  }
  log(`time budget exhausted for ${r.id}`);
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const onceIdx = process.argv.indexOf("--once");
  if (onceIdx !== -1) {
    const id = process.argv[onceIdx + 1];
    const r = (await fetchRounds()).find((x) => x.id === id);
    if (!r) throw new Error(`round ${id} not in tour ${TOUR_ID}`);
    await captureRound(r);
    return;
  }

  const done = new Set<string>();
  for (;;) {
    let rounds: Round[];
    try {
      rounds = await fetchRounds();
    } catch (e) {
      log(`schedule fetch failed: ${(e as Error).message}`);
      await sleep(60_000);
      continue;
    }
    const pending = rounds
      .filter((r) => !r.finished && !done.has(r.id) && r.startsAt)
      .sort((a, b) => a.startsAt! - b.startsAt!);
    const next = pending[0];
    if (!next) {
      // Tiebreak rounds may be added later, so keep polling instead of exiting.
      log("no upcoming rounds; checking again later");
      await sleep(IDLE_POLL_MS * 4);
      continue;
    }
    const wait = next.startsAt! - LEAD_MS - Date.now();
    if (wait > 0) {
      log(`next: ${next.name} (${next.id}) at ${new Date(next.startsAt!).toISOString()}, sleeping ${Math.round(wait / 60000)} min`);
      await sleep(Math.min(wait, IDLE_POLL_MS));
      continue; // re-fetch: schedules change
    }
    await captureRound(next);
    done.add(next.id);
  }
}

main().catch((e) => {
  log("fatal:", e);
  process.exit(1);
});
