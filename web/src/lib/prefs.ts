// Viewer preferences kept in localStorage.
import { useCallback, useEffect, useState } from "react";

export type BoardTheme = "walnut" | "tournament" | "slate";
export const BOARD_THEMES: Record<BoardTheme, { name: string; light: string; dark: string }> = {
  walnut: { name: "Walnut", light: "#ecd6b3", dark: "#a8794f" },
  tournament: { name: "Tournament", light: "#ebecd0", dark: "#739552" },
  slate: { name: "Slate", light: "#e4e9ef", dark: "#7c8fa8" },
};
const THEME_KEY = "kibitz.board.v1";

/** Board colours, like every chess site lets you pick. Walnut by default. */
export function useBoardTheme(): [BoardTheme, (t: BoardTheme) => void] {
  const [theme, setTheme] = useState<BoardTheme>("walnut");
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const v = localStorage.getItem(THEME_KEY) as BoardTheme | null;
        if (v && v in BOARD_THEMES) setTheme(v);
      } catch { /* keep default */ }
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const set = useCallback((t: BoardTheme) => {
    setTheme(t);
    try { localStorage.setItem(THEME_KEY, t); } catch { /* ignore */ }
  }, []);
  return [theme, set];
}
