// On mainnet the relayer follows a live game only while someone has the site
// open (it spends real GNOT on every move). While this page is visible it
// pings the relayer's /wake every minute; the answer says what the relayer
// is doing, so the page can explain a board that is still catching up.
// See relayer/src/budget.ts.
import { useEffect, useState } from "react";
import { config } from "./config";

export type RelayerState = "starting" | "following" | "waking" | "asleep" | "out-of-budget" | "no-game";
export type RelayerStatus = {
  state: RelayerState;
  awake?: boolean;
  following?: string[];
  budget?: string | null;
  refillSec?: number;
  at?: string;
};

const PING_MS = 60_000;

/** Null on networks whose relayer is always on (testnet), or before the first answer. */
export function useRelayerWake(): RelayerStatus | null {
  const [status, setStatus] = useState<RelayerStatus | null>(null);
  useEffect(() => {
    const url = config.relayerUrl;
    if (!url) return;
    let stop = false;
    const ping = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        // A free host may be asleep itself: its first answer can take a minute.
        const r = await fetch(`${url}/wake`, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(90_000) });
        if (r.ok && !stop) setStatus(await r.json());
      } catch { /* try again next minute */ }
    };
    const first = setTimeout(ping, 0);
    const t = setInterval(ping, PING_MS);
    const vis = () => document.visibilityState === "visible" && ping();
    document.addEventListener("visibilitychange", vis);
    return () => { stop = true; clearTimeout(first); clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, []);
  return status;
}

/** "3 h 20 min" / "12 min". */
export function inHours(sec: number): string {
  const m = Math.max(1, Math.round(sec / 60));
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
  return `${Math.round(h / 24)} days`;
}
