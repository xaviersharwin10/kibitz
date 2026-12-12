// "My calls": every prediction a visitor makes, wallet or not, kept in
// localStorage. Free calls cost nothing and build a streak, so newcomers can
// play before they ever touch a wallet.
import { useCallback, useEffect, useState } from "react";
import { config } from "./config";

export type Call = {
  market: number;
  pick: number;
  san: string;
  kind: "free" | "bet";
  amount?: number; // GNOT, for bets
  result?: "win" | "loss" | "void";
  at: number; // ms since epoch, for ordering
};

// Per chain: market ids are only unique within one chain (local dev vs onyx).
const KEY = `kibitz.calls.v1.${config.chainId}`;

function read(): Record<number, Call> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
}

export function useCalls() {
  const [calls, setCalls] = useState<Record<number, Call>>({});

  useEffect(() => {
    const t = setTimeout(() => setCalls(read()), 0);
    return () => clearTimeout(t);
  }, []);

  const update = useCallback((fn: (c: Record<number, Call>) => Record<number, Call>) => {
    setCalls((prev) => {
      const next = fn(prev);
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* private mode: calls just won't persist */
      }
      return next;
    });
  }, []);

  const makeCall = useCallback(
    (c: Omit<Call, "at">) => update((prev) => ({ ...prev, [c.market]: { ...prev[c.market], ...c, at: Date.now() } })),
    [update],
  );

  /** Settle calls against markets that now have a result. */
  const settle = useCallback(
    (results: { market: number; winner: number; voided: boolean }[]) =>
      update((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const r of results) {
          const c = next[r.market];
          if (!c || c.result) continue;
          if (!r.voided && r.winner < 0) continue;
          next[r.market] = { ...c, result: r.voided ? "void" : c.pick === r.winner ? "win" : "loss" };
          changed = true;
        }
        return changed ? next : prev;
      }),
    [update],
  );

  return { calls, makeCall, settle };
}

export function callStats(calls: Record<number, Call>) {
  const settled = Object.values(calls)
    .filter((c) => c.result === "win" || c.result === "loss")
    .sort((a, b) => b.market - a.market);
  const wins = settled.filter((c) => c.result === "win").length;
  let streak = 0;
  for (const c of settled) {
    if (c.result !== "win") break;
    streak++;
  }
  let best = 0;
  let run = 0;
  for (const c of [...settled].reverse()) {
    run = c.result === "win" ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { made: settled.length, wins, streak, best };
}
