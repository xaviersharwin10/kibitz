"use client";

import { Chess, type Square } from "chess.js";
import { useState } from "react";
import { Chessboard, defaultArrowOptions } from "react-chessboard";
import { BOARD_THEMES, type BoardTheme } from "@/lib/prefs";

// One colour per outcome, used for arrows, cards and bars; "Other" is neutral.
// Chosen to read on light and dark squares of every board theme.
export const OUTCOME_COLORS = ["#f5c451", "#38bdf8", "#f472b6", "#94a3b8"];

const LAST_FROM = "rgba(245, 196, 81, 0.28)";
const LAST_TO = "rgba(245, 196, 81, 0.45)";
// A flat colour layered over the square's own colour (setting `background`
// would replace the square colour).
const tint = (c: string) => `linear-gradient(${c}, ${c})`;

/**
 * The stage board. While betting is open the side to move can drag a piece to
 * make a call: a listed candidate selects its card, any other legal move
 * selects "Other". The piece always snaps back: the real move comes from the
 * game, not from us.
 */
export function Board({
  fen,
  lastUci,
  candidates,
  selected,
  hovered,
  interactive,
  onCall,
  theme = "walnut",
}: {
  fen: string;
  lastUci?: string;
  candidates?: string[]; // UCI per outcome; "" for Other
  selected?: number | null;
  hovered?: number | null;
  interactive?: boolean;
  onCall?: (outcome: number, san: string) => void;
  theme?: BoardTheme;
}) {
  const colors = BOARD_THEMES[theme];
  const focus = hovered ?? selected ?? null;
  const squareStyles: Record<string, React.CSSProperties> = {};
  if (lastUci && lastUci.length >= 4) {
    squareStyles[lastUci.slice(0, 2)] = { backgroundImage: tint(LAST_FROM) };
    squareStyles[lastUci.slice(2, 4)] = { backgroundImage: tint(LAST_TO) };
  }
  const list = candidates ?? [];
  // Promotions to different pieces share squares (d2d1q, d2d1r): one arrow
  // per square pair, or the board library sees duplicate keys.
  const seen = new Set<string>();
  const arrows = list
    .map((uci, i) => ({ uci, i }))
    .filter(({ uci, i }) => uci.length >= 4 && (focus == null || focus === i))
    .filter(({ uci }) => !seen.has(uci.slice(0, 4)) && !!seen.add(uci.slice(0, 4)))
    .map(({ uci, i }) => ({
      startSquare: uci.slice(0, 2),
      endSquare: uci.slice(2, 4),
      color: OUTCOME_COLORS[i],
    }));
  if (focus != null && list[focus]?.length >= 4) {
    const to = list[focus].slice(2, 4);
    squareStyles[to] = {
      ...squareStyles[to],
      boxShadow: `inset 0 0 0 4px ${OUTCOME_COLORS[focus]}, inset 0 0 28px ${OUTCOME_COLORS[focus]}88`,
    };
  }

  const sideToMove = fen.split(" ")[1] === "b" ? "b" : "w";

  // Tap-to-move: tap one of your pieces to see its legal moves, tap a target
  // to call it. The selection belongs to this position only.
  const [tap, setTap] = useState<{ fen: string; from: string } | null>(null);
  const from = interactive && tap?.fen === fen ? tap.from : null;
  const targets = new Set<string>();
  if (from) {
    try {
      for (const mv of new Chess(fen).moves({ square: from as Square, verbose: true })) targets.add(mv.to);
    } catch { /* bad square */ }
    squareStyles[from] = { ...squareStyles[from], backgroundImage: tint("rgba(245, 196, 81, 0.6)") };
    for (const t of targets) {
      const under = squareStyles[t]?.backgroundImage;
      squareStyles[t] = {
        ...squareStyles[t],
        backgroundImage: `radial-gradient(circle, rgba(12,14,21,0.4) 20%, transparent 22%)${under ? ", " + under : ""}`,
        cursor: "pointer",
      };
    }
  }

  function call(fromSq: string, toSq: string): boolean {
    if (!onCall) return false;
    try {
      const mv = new Chess(fen).move({ from: fromSq, to: toSq, promotion: "q" });
      const idx = list.findIndex((c) => c.slice(0, 4) === mv.from + mv.to);
      onCall(idx >= 0 ? idx : list.length - 1, mv.san);
      return true;
    } catch {
      return false; // illegal move: ignore
    }
  }

  function onPieceDrop({ sourceSquare, targetSquare }: { sourceSquare: string; targetSquare: string | null }) {
    if (targetSquare) call(sourceSquare, targetSquare);
    setTap(null);
    return false; // always snap back: the real move comes from the game
  }

  function onSquareClick({ piece, square }: { piece: { pieceType: string } | null; square: string }) {
    if (!interactive) return;
    if (from && targets.has(square)) {
      call(from, square);
      setTap(null);
    } else if (piece && piece.pieceType[0] === sideToMove && square !== from) {
      setTap({ fen, from: square });
    } else {
      setTap(null);
    }
  }

  return (
    <div className="relative w-full aspect-square overflow-hidden rounded-xl shadow-[0_40px_80px_-30px_rgba(0,0,0,0.9)] ring-1 ring-white/10">
      <Chessboard
        options={{
          id: "kibitz-board",
          position: fen,
          allowDragging: !!interactive,
          canDragPiece: ({ piece }) => !!interactive && piece.pieceType[0] === sideToMove,
          onPieceDrop,
          onSquareClick,
          allowDrawingArrows: false,
          arrows,
          arrowOptions: { ...defaultArrowOptions, opacity: 0.75, activeOpacity: 0.95, arrowWidthDenominator: 6 },
          squareStyles,
          darkSquareStyle: { backgroundColor: colors.dark },
          lightSquareStyle: { backgroundColor: colors.light },
          darkSquareNotationStyle: { color: colors.light, fontWeight: 700, opacity: 0.85 },
          lightSquareNotationStyle: { color: colors.dark, fontWeight: 700, opacity: 0.95 },
          dropSquareStyle: { boxShadow: "inset 0 0 0 3px #f5c451" },
          animationDurationInMs: 300,
        }}
      />
    </div>
  );
}
