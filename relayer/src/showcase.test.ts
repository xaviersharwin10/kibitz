// Checks the featured playlist (web/src/lib/showcase.json) against its PGNs,
// so a typo there can't stall the channel mid-game.   node --test src/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePgn, replay } from "./pgn.ts";
import { ReplaySource } from "./sources.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const list = JSON.parse(readFileSync(join(root, "web", "src", "lib", "showcase.json"), "utf8"));

test("the playlist is short: a few shared games, not a catalogue", () => {
  assert.ok(list.games.length >= 1 && list.games.length <= 5);
  assert.ok(list.intermissionSec > 0);
  assert.equal(new Set(list.games.map((g: { label: string }) => g.label)).size, list.games.length, "labels must be unique");
});

for (const item of list.games) {
  test(`${item.label}: PGN replays legally and matches the playlist`, () => {
    const g = parsePgn(readFileSync(join(root, item.pgn), "utf8"));
    const plies = replay(g); // throws on an illegal move
    assert.equal(plies.length, item.plies, "plies");
    assert.equal(g.headers.White, item.white);
    assert.equal(g.headers.Black, item.black);
    assert.match(g.result, /^(1-0|0-1|1\/2-1\/2)$/, "a finished game");
    assert.ok(item.startPly >= 1 && item.startPly < item.plies, "markets start inside the game");
    // the label must parse in the web app as "<event>: <White>-<Black>"
    assert.match(item.label, /^.+: [^:]+-[^:]+$/);
  });

  test(`${item.label}: replay schedule keeps every market's move after its window`, () => {
    const window = 60;
    const src = new ReplaySource(join(root, item.pgn), { scale: 0.25, minSec: window + 15, maxSec: window + 60, bookSec: 2, marketFrom: item.startPly });
    assert.equal(src.has(item.plies), true);
    assert.equal(src.has(item.plies + 1), false, "no market after the last move");
    for (let n = item.startPly; n <= item.plies; n++) assert.ok(src.delaySec(n) > window);
    assert.equal(src.delaySec(1), 2);
  });
}
