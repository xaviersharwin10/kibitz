"use client";

import { Chessboard } from "react-chessboard";

export const OUTCOME_COLORS = ["#3b82f6", "#f59e0b", "#a855f7", "#64748b"];

/** Read-only board: the market position, candidate arrows, last move highlight. */
export function Board({
  fen,
  lastUci,
  candidates,
  selected,
}: {
  fen: string;
  lastUci?: string;
  candidates?: string[]; // UCI per outcome; "" for Other
  selected?: number | null;
}) {
  const squareStyles: Record<string, React.CSSProperties> = {};
  if (lastUci && lastUci.length >= 4) {
    squareStyles[lastUci.slice(0, 2)] = { background: "rgba(246, 246, 105, 0.55)" };
    squareStyles[lastUci.slice(2, 4)] = { background: "rgba(246, 246, 105, 0.8)" };
  }
  const arrows = (candidates ?? [])
    .map((uci, i) => ({ uci, i }))
    .filter(({ uci, i }) => uci.length >= 4 && (selected == null || selected === i))
    .map(({ uci, i }) => ({
      startSquare: uci.slice(0, 2),
      endSquare: uci.slice(2, 4),
      color: OUTCOME_COLORS[i] + (selected == null ? "aa" : "ee"),
    }));

  return (
    <div className="w-full aspect-square rounded-lg overflow-hidden shadow-2xl ring-1 ring-white/10">
      <Chessboard
        options={{
          id: "kibitz-board",
          position: fen,
          allowDragging: false,
          allowDrawingArrows: false,
          arrows,
          squareStyles,
          darkSquareStyle: { backgroundColor: "#769656" },
          lightSquareStyle: { backgroundColor: "#eeeed2" },
          animationDurationInMs: 250,
        }}
      />
    </div>
  );
}
