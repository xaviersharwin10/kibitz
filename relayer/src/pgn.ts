// Minimal, robust PGN reading for Lichess broadcast output.
//
// chess.js's loadPgn rejects some Lichess PGNs (several comment blocks per
// move, annotation comments), so we extract the mainline SAN ourselves and
// let chess.js replay it move by move. Comments may contain SAN-like text
// ("h5 was best") and %clk may sit in any of a move's comment blocks, so this
// tokenizes instead of regex-matching moves.

import { Chess } from "chess.js";

export type PgnPly = { san: string; clk: string | null };
export type PgnGame = { headers: Record<string, string>; plies: PgnPly[]; result: string };

const SAN_RE = /^(?:[NBRQK]?[a-h]?[1-8]?x?[a-h][1-8](?:=[NBRQ])?|O-O-O|O-O)[+#]?[!?]*$/;

export function parsePgn(pgn: string): PgnGame {
  const headers: Record<string, string> = {};
  for (const m of pgn.matchAll(/^\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm)) headers[m[1]] = m[2];
  const headerEnd = pgn.search(/\n\s*\n/);
  const text = headerEnd === -1 ? pgn : pgn.slice(headerEnd);
  const plies: PgnPly[] = [];
  let depth = 0; // variation nesting; only depth 0 is the mainline
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    if (c === "{") {
      const end = text.indexOf("}", i);
      const body = text.slice(i + 1, end === -1 ? text.length : end);
      const clk = body.match(/%clk\s+([0-9:]+)/)?.[1];
      if (clk && depth === 0 && plies.length) plies[plies.length - 1].clk = clk;
      i = end === -1 ? text.length : end + 1;
    } else if (c === ";") {
      const end = text.indexOf("\n", i);
      i = end === -1 ? text.length : end + 1;
    } else if (c === "(") {
      depth++, i++;
    } else if (c === ")") {
      depth = Math.max(0, depth - 1), i++;
    } else if (/\s/.test(c)) {
      i++;
    } else {
      let j = i;
      while (j < text.length && !/[\s{}();]/.test(text[j])) j++;
      const tok = text.slice(i, j).replace(/^\d+\.(\.\.)?/, "");
      if (depth === 0 && SAN_RE.test(tok)) plies.push({ san: tok.replace(/[!?]+$/, ""), clk: null });
      i = j;
    }
  }
  return { headers, plies, result: headers.Result ?? "*" };
}

/** A ply with everything the relayer needs: SAN, UCI, the FEN before and after. */
export type Ply = {
  ply: number; // 1-based
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  clk: string | null;
  /** Live only: unix seconds when the relayer first saw this move on the feed. */
  seenAt?: number;
};

/** Replays a parsed game with chess.js, validating every move. */
export function replay(game: PgnGame): Ply[] {
  const chess = new Chess();
  return game.plies.map((p, i) => {
    const fenBefore = chess.fen();
    const m = chess.move(p.san); // throws on an illegal move
    return {
      ply: i + 1,
      san: m.san,
      uci: m.from + m.to + (m.promotion ?? ""),
      fenBefore,
      fenAfter: chess.fen(),
      clk: p.clk,
    };
  });
}

/** Parses "h:mm:ss" (or "m:ss") into seconds. */
export function clkSeconds(clk: string): number {
  return clk.split(":").reduce((acc, part) => acc * 60 + Number(part), 0);
}
