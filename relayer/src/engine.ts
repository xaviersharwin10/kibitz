// Stockfish (WASM build from the `stockfish` npm package, GPL-3.0) driven
// over UCI in a child process. Used by the relayer to pick each market's
// top-3 candidate moves, and by the Stockfish agent to price them.

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { readdirSync } from "node:fs";
import { Chess } from "chess.js";

export type Line = {
  uci: string;
  san: string;
  cp: number; // centipawns from the side to move's view (mate mapped to ±100000)
  mate: number | null;
  depth: number;
  pv: string[];
};

function engineScript(): string {
  const require = createRequire(import.meta.url);
  const dir = join(dirname(require.resolve("stockfish/package.json")), "src");
  const f = readdirSync(dir).find((n) => /^stockfish-.*-lite-single-.*\.js$/.test(n));
  if (!f) throw new Error("stockfish lite-single build not found in " + dir);
  return join(dir, f);
}

export class Engine {
  private p: ChildProcessWithoutNullStreams;
  private buf = "";
  private waiters: { test: (line: string) => boolean; resolve: (line: string) => void }[] = [];
  private lines: string[] = [];
  private busy: Promise<unknown> = Promise.resolve();

  constructor() {
    this.p = spawn(process.execPath, [engineScript()], { stdio: ["pipe", "pipe", "pipe"] });
    this.p.stdout.on("data", (d) => {
      this.buf += d;
      let i: number;
      while ((i = this.buf.indexOf("\n")) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        this.lines.push(line);
        this.waiters = this.waiters.filter((w) => (w.test(line) ? (w.resolve(line), false) : true));
      }
    });
    this.send("uci");
  }

  private send(cmd: string) {
    this.p.stdin.write(cmd + "\n");
  }

  private waitFor(test: (line: string) => boolean): Promise<string> {
    return new Promise((resolve) => this.waiters.push({ test, resolve }));
  }

  /** Top `multipv` moves for fen, searched for movetimeMs. Calls are serialized. */
  analyse(fen: string, movetimeMs = 1500, multipv = 3): Promise<Line[]> {
    const job = this.busy.then(() => this.analyseNow(fen, movetimeMs, multipv));
    this.busy = job.catch(() => {});
    return job;
  }

  private async analyseNow(fen: string, movetimeMs: number, multipv: number): Promise<Line[]> {
    this.send(`setoption name MultiPV value ${multipv}`);
    this.send("isready");
    await this.waitFor((l) => l === "readyok");
    this.lines = [];
    this.send(`position fen ${fen}`);
    this.send(`go movetime ${movetimeMs}`);
    await this.waitFor((l) => l.startsWith("bestmove"));

    // Group exact (non-bound) lines by depth, then use the deepest iteration
    // in which every slot finished. Mixing slots from different depths can
    // duplicate a move and lose a candidate.
    type Raw = { depth: number; cp: number; mate: number | null; pv: string[] };
    const byDepth = new Map<number, Map<number, Raw>>();
    let slots = 1;
    for (const l of this.lines) {
      const m = l.match(/^info .*?depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+) .*?\bpv (.+)$/);
      if (!m || /(lower|upper)bound/.test(l)) continue; // bound scores are incomplete
      const [depth, slot, kind, val] = [Number(m[1]), Number(m[2]), m[3], Number(m[4])];
      const mate = kind === "mate" ? val : null;
      const cp = mate === null ? val : Math.sign(mate) * (100000 - Math.abs(mate));
      if (!byDepth.has(depth)) byDepth.set(depth, new Map());
      byDepth.get(depth)!.set(slot, { depth, cp, mate, pv: m[5].trim().split(/\s+/) });
      slots = Math.max(slots, slot);
    }
    const depths = [...byDepth.keys()].sort((a, b) => b - a);
    const full = depths.find((d) => byDepth.get(d)!.size >= slots) ?? depths[0];
    const best = full === undefined ? new Map<number, Raw>() : byDepth.get(full)!;
    const chess = new Chess(fen);
    const out: Line[] = [];
    for (const slot of [...best.keys()].sort((a, b) => a - b)) {
      const b = best.get(slot)!;
      const uci = b.pv[0];
      const mv = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      chess.undo();
      if (out.some((x) => x.uci === uci)) continue;
      out.push({ uci, san: mv.san, cp: b.cp, mate: b.mate, depth: b.depth, pv: b.pv });
    }
    return out.sort((a, b) => b.cp - a.cp);
  }

  quit() {
    this.send("quit");
    this.p.kill();
  }
}

/** Softmax over centipawn scores: probabilities (summing to 1) for each line. */
export function softmax(lines: Line[], temperatureCp = 60): number[] {
  if (!lines.length) return [];
  const top = Math.max(...lines.map((l) => l.cp));
  const w = lines.map((l) => Math.exp((Math.max(l.cp, top - 2000) - top) / temperatureCp));
  const s = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / s);
}
