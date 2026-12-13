# Kibitz: call the next move

**Per-move chess prediction markets on Gno.land.** While a grandmaster is
thinking, you bet testnet GNOT on what their next move will be. Everyone who
called the right move splits the pool. The realm checks on-chain that every
reported move is legal before it settles a market, and two AI agents seed
every market so there is always something to win, even when you are the only
one watching.

![Kibitz: a market opens, the move lands, the pool pays out](docs/img/kibitz.gif)

- **Play (web):** <https://kibitz-tau.vercel.app>
- **Play (gnoweb, no frontend needed):** <https://onyx.testnets.gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz>
- **Network:** Gno.land testnet `onyx-1`. Testnet GNOT only.

## Why per-move markets

Prediction markets on chess usually ask one question per game: who wins? That
question gets settled hours later, and the answer is mostly "draw". Kibitz asks
a new question every move, *"what will they play now?"*, and settles it within
a minute or two. A five-hour World Championship game turns into dozens of
small, fast markets. That is what spectators do anyway: they *kibitz*, guessing
the next move out loud. Kibitz lets them put a price on it and keeps score.

![Kibitz web app: board, scoresheet and the market for the next move](docs/img/web.png)

## How it works

```
Lichess broadcast (live PGN)          data/captures/*.pgn (replay)
               \                          /
                v                        v
        ┌──────────── relayer (Node/TS) ─────────────┐
        │ parse PGN → new ply → Stockfish top-3 →     │
        │ OpenMarket / ReportMove / Resolve (gnokey)  │
        └───────────────┬────────────────────────────┘
                        │ txs
                        v
 ┌──────────── gno.land/r/<addr>/kibitz (realm) ─────────────┐      agents/ (Node/TS)
 │ games, markets, bets, disputes, payouts, leaderboard,      │ <── Stockfish agent (stockfish wasm)
 │ audit log, Render() → gnoweb pages with SVG board + odds   │ <── Intuition agent (Gemini)
 │ imports:                                                   │     both place seed bets with notes
 │   p/<addr>/kibitz/chess  FIDE-rules move validation, FEN   │
 │   p/<addr>/kibitz/pool   parimutuel math (generic)         │
 │   p/<addr>/kibitz/svg    FEN → SVG board, odds bars        │
 └────────────────────────────────────────────────────────────┘
                        ^  qeval / Render over RPC, txs via Adena
                        │
                 web/ (Next.js + Tailwind + react-chessboard)
```

### One market per ply

1. **Open.** When it is a player's turn (from ply 16 on, so instant opening moves are skipped), the relayer asks Stockfish for its top 3 moves and calls `OpenMarket(game, ply, fen, candidates)`. The realm checks that the FEN matches **its own** stored position for the game and that every candidate is **legal** in it. The outcomes are those 3 moves plus **Other**.
2. **Bet.** For a fixed window (default 60 s) anyone can call `Bet(market, outcome)` with GNOT attached. The agents bet in the same window and attach a short note ("SF d17: c4 +0.29").
3. **Report.** When the real move arrives, the relayer calls `ReportMove(game, ply, uci)`. The realm **plays the move with its own chess engine**, refuses it if it is illegal, and updates the position. A report also tells the realm which outcome won.
4. **Dispute window.** Anyone can dispute a report by posting a bond. The admin decides disputes (see Trust model).
5. **Resolve and claim.** After the window anyone can call `Resolve`. Winners pull their payout with `Claim`. The realm never loops over sends.

### Money

Parimutuel, integer-only (`p/kibitz/pool`):
`payout = stake × (pool − fee) / winning stake`, rounded down. The rounding
dust is counted, never lost: the sum of payouts plus dust always equals the
pool, which is unit-tested and shown on market pages. Fee is 0%. If nobody
backed the winning move, everyone is refunded. `p/kibitz/pool` knows nothing
about chess and can be reused by any realm that runs pooled markets.

### The AI agents: liquidity, not opponents

A parimutuel market needs money on more than one move, and a quiet room
has little. Two agents bet a small amount on every market: a **Stockfish**
agent (probabilities from a softmax over its centipawn scores) and an
**Intuition** agent (Gemini, given the position, recent moves and the
players). So the first visitor already has a pool to win from.

They are ordinary bettors that the admin flagged as agents for display.
The web app keeps them in the background by default; the **AI insights**
switch shows their picks, their reasoning notes and a humans-vs-AI score,
which the realm tracks per side.

## Trust model (honest version)

| What | Guarantee |
| --- | --- |
| Move legality | **On-chain.** Every candidate and every reported move is checked by the vendored GnoChess engine against the realm's own position. A relayer cannot report an illegal move or open a market on a position that is not the real game state. |
| Which legal move was played | **Trusted relayer, plus a dispute window.** The relayer could report a legal move that was not played. Anyone can dispute with a bond during the window (default 10 min, 3 min on our onyx deployment for faster replays); in this MVP the **admin** decides disputes. |
| Front-running | If a move is reported **before** the betting window closes, the market is **voided and refunded**: someone might have seen the move on a faster feed. Opening moves (before the start ply) get no market. |
| Funds | Pull-based claims; checks-effects-interactions on every payout; the bettor count per market is capped (100) so settlement is bounded. |
| Admin powers | Set relayer, params, pause, void a market (refund), decide disputes. Each one is written to a public audit log (`:audit`). |

Roadmap to remove the trusted reporter: a quorum of independent reporters
with bonds, then optimistic resolution where a dispute escalates to a vote.

## Roadmap

- **Trustless reporting:** several bonded reporters must agree on each move; disagreements escalate to a vote.
- **More events:** any Lichess broadcast works today in live mode; next is a schedule of top tournaments with featured games picked by audience.
- **Move history on chain**, so gnoweb and the scoresheet can show the whole game, not only the moves since betting started.
- **Mainnet** once Gno.land launches it, with a small fee to fund the relayer's storage deposits.

## On-chain (onyx-1)

| Path | What |
| --- | --- |
| `gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz` | the realm |
| `gno.land/p/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/chess` | chess engine (vendored GnoChess + UCI/FEN helpers) |
| `gno.land/p/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/chess/zobrist` | Zobrist hashing for repetition detection |
| `gno.land/p/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/pool` | parimutuel math |
| `gno.land/p/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/svg` | SVG board and odds bars |

gnoweb pages: `:` (home), `:game/{id}`, `:market/{id}`, `:leaderboard`, `:audit`.

![gnoweb game page](docs/img/gnoweb-game.png)

## How to play on onyx-1

1. Install the [Adena](https://adena.app) wallet and create an account.
2. Get testnet GNOT at <https://faucet.gno.land> (choose onyx-1).
3. Open the web app and press **Connect wallet**. It switches Adena to onyx-1, adding the network if needed.
4. When a market is open, pick a move (tap a card, or drag the piece on the board), choose an amount, and **Bet**. The arrows on the board show the candidate moves. No wallet? A free call still counts towards your streak.
5. After the move is played and the dispute window passes, use **Claim** to collect your winnings.

On a phone the board fills the screen and the clock and **Call it** button stay pinned to the bottom:

<img src="docs/img/web-mobile.png" alt="Kibitz on a phone" width="260">

Without the web app you can do all of this from gnoweb: open a game page, click **Bet** next to a move, and send ugnot with the call.

### The featured games

There is no catalogue of games to pick from. With only a few visitors at a time,
a thousand games would mean a thousand empty markets, and a parimutuel pool
with a single bettor just refunds. Instead onyx runs a short playlist on one
board, one game at a time and on a loop, like a TV channel:

| # | Game | Why |
|---|------|-----|
| 1 | **Gukesh vs Sindarov**, World Championship 2026, Game 10 | The match this project was built during; a sharp, tactical draw |
| 2 | **Anand vs Carlsen**, World Championship 2013, Game 9 (Chennai) | Carlsen's win that all but sealed his first title |
| 3 | **Kasparov vs Topalov**, Wijk aan Zee 1999 | "Kasparov's Immortal", a king hunt across the board |

The web app sends every visitor to the busiest live game, follows the channel
automatically when a game ends, shows how many people are in the current
market, and says what is up next. The playlist is
[`web/src/lib/showcase.json`](web/src/lib/showcase.json); the relayer's
`showcase` command plays it (below).

## Run it locally

Requirements: Go toolchain with `gno`, `gnodev` and `gnokey` (Gno v1.8.1), Node 22+.

```bash
# 1. Tests
cd gno
gno test ./p/kibitz/pool ./p/kibitz/svg ./r/kibitz
gno test ./p/kibitz/chess        # includes 991 plies of WCC 2026 + perft (slow, ~4 min)

# 2. Local chain with the realm
gnodev local -C gno -paths gno.land/r/<your-g1-address>/kibitz \
  -deploy-key <your-g1-address> -add-account <relayer-address>=1000000000000ugnot ...
#    gnoweb at http://127.0.0.1:8888

# 3. Relayer: point the realm at the relayer key, register agents, replay a game
cd relayer && npm install
KIBITZ_NETWORK=local node src/relayer.ts setup
KIBITZ_NETWORK=local node src/relayer.ts replay ../data/captures/wcc2026-game-12-vRbnvNEi.pgn \
  --start-ply 30 --window 60 --min 75 --max 120

# 4. Agents (in two more terminals)
cd agents && npm install
KIBITZ_NETWORK=local node src/agent.ts sf
KIBITZ_NETWORK=local GEMINI_API_KEY=... node src/agent.ts llm

# 5. Web
cd web && npm install
NEXT_PUBLIC_KIBITZ_RPC=http://127.0.0.1:26657 NEXT_PUBLIC_KIBITZ_CHAIN_ID=dev npm run dev
```

The realm path in `gno/r/kibitz/gnomod.toml` (and `realmLink` in
`render.gno`) uses the deployer's address namespace. Change it to yours
when you deploy under another key. Settings are listed in `.env.example`
and `web/.env.example`. Node does not read `.env` by itself: use
`node --env-file=../.env ...`.

**The featured playlist** runs with
`node src/relayer.ts showcase [--window 60 --intermission 90]`: it plays each
game in `showcase.json`, pauses, starts the next, and loops. Restarted, it
resumes the game that is still live on chain. `npm test` in `relayer/` checks
every playlist PGN replays legally and matches the playlist.

**Live mode** follows a Lichess broadcast round:
`node src/relayer.ts live <roundId>`. `scripts/capture.ts` records a
broadcast's raw stream with timestamps to `data/captures/`. Any of the 13
captured WCC 2026 games can be replayed with `replay <file.pgn>`.

**Crash safety.** All progress lives on chain. On restart the relayer finds
its game on chain (by label, or `--game-id`), reads the ply and open market
from the realm and continues; it needs no local state. The realm refuses a
ply twice, so a move can never be reported twice.

**Hosting.** The web app is on Vercel. The relayer and both agents run in one
Docker container ([`Dockerfile`](Dockerfile), [`deploy/worker.ts`](deploy/worker.ts))
on a free Render web service: the worker imports the three keys from secret
files into a fresh keybase on every boot, restarts any process that dies and
serves `/health`, which an outside cron pings so the free instance never
sleeps. Both the relayer and the web app use Onbloc's onyx-1 RPC first and fail
over to the official, Apollo Validator and Cumulo nodes, because single public
nodes have outages while the chain itself keeps running. `docker build -t kibitz-worker .` builds the same image locally.

## Repository

```
gno/p/kibitz/chess   vendored GnoChess engine + uci.gno (UCI parsing, FENKey) + WCC replay tests
gno/p/kibitz/pool    parimutuel math, 13 tests
gno/p/kibitz/svg     FEN → SVG board, odds bars, 6 tests
gno/r/kibitz         realm: state, logic, public API, JSON views, Render; 17 unit tests + filetests
relayer/             PGN parsing, replay/live sources, Stockfish candidates, showcase playlist, tx sender
agents/              Stockfish agent and Intuition (LLM) agent
web/                 Next.js app (Adena, react-chessboard): board, market, scoresheet, featured-game routing
scripts/capture.ts   Lichess broadcast capture
data/captures/       WCC 2026 games 1–13 (PGN + timestamped stream)
data/classics/       Anand–Carlsen 2013 G9, Kasparov–Topalov 1999 (featured replays)
deploy/worker.ts     hosted runner: relayer + agents in one container, /health
docs/VERIFY.md       verification notes: Gno v1.8 idioms, onyx facts, Lichess API
```

## Engineering notes

- **No floats** in Gno code. Payout math is 128-bit `mulDiv` (`math/bits`), with explicit round-down and a dust counter.
- **Storage costs.** Onyx charges a 100 ugnot/byte storage deposit. We measured every call and cut a market's footprint by about a third by storing outcomes, pools and stakes inline as fixed arrays and value slices instead of separate objects. Current cost on onyx: about 0.69 GNOT to open a market (paid by the relayer), 0.07 GNOT per reported move, and 0.16 GNOT for a bettor's first bet in a market.
- **FEN comparison** ignores the en-passant field and move counters (`chess.FENKey`), because the engine always writes the en-passant square and chess.js only writes it when a capture is possible.
- **Tests** cover every failure path: wrong relayer, illegal move, bet after close, double claim, voided-market refund, early-report void, disputes, the bettor cap, and payouts that carry real coins (filetests).

## Credits

- **GnoChess** engine by Morgan Bazalgette and contributors ([gnolang/gnochess](https://github.com/gnolang/gnochess), GPL-3.0). It is vendored and modified; every change is marked `Kibitz:`.
- **Lichess** broadcast API for the World Championship PGNs, and the Lichess masters database for the 1999 and 2013 classics (`data/classics/`).
- **Stockfish** ([stockfishchess.org](https://stockfishchess.org)) through [stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0).
- Public onyx-1 RPC nodes run by **Onbloc** (the primary node), **Apollo Validator** and **Cumulo**: the relayer and web app fail over between them and the official RPC.
- [chess.js](https://github.com/jhlywa/chess.js) (BSD-2), [react-chessboard](https://github.com/Clariity/react-chessboard) (MIT), Next.js, Tailwind.

Full attributions are in [NOTICE](NOTICE).

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).
