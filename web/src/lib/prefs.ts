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
