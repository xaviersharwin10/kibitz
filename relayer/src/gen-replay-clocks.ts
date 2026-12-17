// Generates web/src/lib/replay-clocks.json: for each showcase replay, each
// player's recorded clock (seconds left, from %clk) after every ply, so the
// web app can show the real clocks during a replay. Games recorded without
// clocks are left out.
//
// Usage: node relayer/src/gen-replay-clocks.ts

import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { clkSeconds, parsePgn } from "./pgn.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const showcase = JSON.parse(readFileSync(join(root, "web", "src", "lib", "showcase.json"), "utf8")) as { games: { label: string; pgn: string }[] };
const out: Record<string, (number | null)[]> = {};
for (const g of showcase.games) {
  const plies = parsePgn(readFileSync(join(root, g.pgn), "utf8")).plies;
  if (!plies.some((p) => p.clk)) continue;
  out[g.label] = plies.map((p) => (p.clk ? clkSeconds(p.clk) : null));
}
writeFileSync(join(root, "web", "src", "lib", "replay-clocks.json"), JSON.stringify(out) + "\n");
console.log(Object.entries(out).map(([k, v]) => `${k}: ${v.length} plies`).join("\n") || "no clocks");
