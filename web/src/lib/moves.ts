// Small chess helpers for display: plain-English move names for people who
// don't read algebraic notation, piece glyphs, and player names.

const PIECE_NAMES: Record<string, string> = { K: "King", Q: "Queen", R: "Rook", B: "Bishop", N: "Knight" };
const WHITE_GLYPHS: Record<string, string> = { K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙" };
const BLACK_GLYPHS: Record<string, string> = { K: "♚", Q: "♛", R: "♜", B: "♝", N: "♞", P: "♟" };

/** "Qxe6+" → "Queen takes e6, check". "Other" → "Any other move". */
export function describeMove(san: string): string {
  if (!san || san === "Other") return "Any move that isn't listed";
  const check = san.endsWith("#") ? ", checkmate" : san.includes("+") ? ", check" : "";
  const core = san.replace(/[+#!?]/g, "");
  if (core.startsWith("O-O-O")) return `Castles long${check}`;
  if (core.startsWith("O-O")) return `Castles short${check}`;
  const promo = core.match(/=([QRBN])/);
  const body = core.replace(/=[QRBN]/, "");
  const piece = PIECE_NAMES[body[0]] ?? "Pawn";
  const target = body.match(/[a-h][1-8]$/)?.[0] ?? "";
  const verb = body.includes("x") ? "takes" : "to";
  const promoText = promo ? `, promotes to ${PIECE_NAMES[promo[1]]}` : "";
  return `${piece} ${verb} ${target}${promoText}${check}`;
}

export function pieceGlyph(san: string, white: boolean): string {
  if (!san || san === "Other") return "?";
  const set = white ? WHITE_GLYPHS : BLACK_GLYPHS;
  if (san.startsWith("O-O")) return set.K;
  return set[san[0]] ?? set.P;
}

/** "Sindarov, Javokhir" → "Sindarov"; "Gukesh D" → "Gukesh". */
export function surname(name: string): string {
  if (!name) return "";
  if (name.includes(",")) return name.split(",")[0].trim();
  return name.split(" ")[0];
}

/** "Sindarov, Javokhir" → "Javokhir Sindarov" for display. */
export function displayName(name: string): string {
  if (name.includes(",")) {
    const [last, first] = name.split(",").map((s) => s.trim());
    return `${first} ${last}`;
  }
  return name;
}

/** Ply → "Move 50" (full-move number the side to move is playing). */
export function moveNumber(ply: number): number {
  return Math.floor(ply / 2) + 1;
}

/** Tidy a game label: older games carry "Replay: X vs Y (file-slug)". */
export function cleanLabel(label: string): string {
  return label.replace(/^Replay:\s*/, "").replace(/\s*\([^)]*\)\s*$/, "").trim();
}

const FIGURINES: Record<string, string> = { K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘" };

/** Figurine algebraic notation, as printed in chess books: "Nf3" → "♘f3". */
export function figurine(san: string): string {
  if (!san) return san;
  const g = FIGURINES[san[0]];
  return g ? g + san.slice(1) : san.replace(/=([QRBN])/, (_, p) => "=" + FIGURINES[p]);
}

/** "WCC 2026 G13: Sindarov-Gukesh" → { event: "World Championship 2026", round: "Game 13" }. */
export function eventInfo(label: string): { event: string; round: string } {
  const l = cleanLabel(label);
  const m = l.match(/^WCC (\d{4}) G(\d+)/i);
  if (m) return { event: `World Championship ${m[1]}`, round: `Game ${m[2]}` };
  const head = l.includes(":") ? l.split(":")[0] : l;
  const r = head.match(/^(.*\S)\s+R(\d+)$/); // "Wijk aan Zee 1999 R4"
  if (r) return { event: r[1], round: `Round ${r[2]}` };
  return { event: head, round: "" };
}

const START: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const ORDER = ["q", "r", "b", "n", "p"];

/**
 * Captured pieces and material balance from a FEN, like the strip next to a
 * player's name on any chess site. `byWhite` are black pieces White has taken.
 */
export function material(fen: string): { byWhite: string[]; byBlack: string[]; diff: number } {
  const board = (fen || "").split(" ")[0];
  const count: Record<string, number> = {};
  for (const c of board) if (/[pnbrqPNBRQ]/.test(c)) count[c] = (count[c] ?? 0) + 1;
  const byWhite: string[] = [];
  const byBlack: string[] = [];
  let diff = 0;
  for (const p of ORDER) {
    const w = count[p.toUpperCase()] ?? 0;
    const b = count[p] ?? 0;
    diff += (w - b) * VALUE[p];
    // Promotions can push a count past the start; never show negative captures.
    for (let i = 0; i < Math.max(0, START[p] - b); i++) byWhite.push(BLACK_GLYPHS[p.toUpperCase()]);
    for (let i = 0; i < Math.max(0, START[p] - w); i++) byBlack.push(WHITE_GLYPHS[p.toUpperCase()]);
  }
  return { byWhite, byBlack, diff };
}

/** A market's ply is 1-based (the ply being played): ply 49 is White's 25th move, ply 50 Black's 25th. */
export function plyMove(ply: number): number {
  return Math.ceil(ply / 2);
}
