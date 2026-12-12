// Viewer preferences kept in localStorage.
import { useCallback, useEffect, useState } from "react";

const AI_KEY = "kibitz.showAI.v1";

/**
 * "AI insights": whether to show the seeding agents' side of the market
 * (their badges on move cards, their commentary, the agents on the
 * leaderboard). Off by default so Kibitz reads as a plain prediction market;
 * the agents still trade either way, they just stay in the background.
 */
export function useShowAI(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        setOn(localStorage.getItem(AI_KEY) === "1");
      } catch {
        /* private mode: keep the default */
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const set = useCallback((v: boolean) => {
    setOn(v);
    try {
      localStorage.setItem(AI_KEY, v ? "1" : "0");
    } catch {
      /* private mode: the choice lasts for this visit */
    }
  }, []);

  return [on, set];
}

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
