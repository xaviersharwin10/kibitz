# Kibitz: call the next move

**Per-move chess prediction markets on Gno.land.** While a grandmaster is
thinking, you bet testnet GNOT on what their next move will be. Everyone who
called the right move splits the pool. The realm checks on-chain that every
reported move is legal before it settles a market. Only people bet: there is
no house and there are no bots, so every pool is other players' money.

![Kibitz: a market opens, the move lands, the pool pays out](docs/img/kibitz.gif)

- **Play (web):** <https://kibitz-tau.vercel.app>
- **Play (gnoweb, no frontend needed):** <https://onyx.testnets.gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/v5>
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
 ┌──────────── gno.land/r/<addr>/kibitz (realm) ─────────────┐
 │ games, markets, bets, disputes, payouts, leaderboard,      │
 │ audit log, Render() → gnoweb pages with SVG board + odds   │
 │ imports:                                                   │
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
2. **Bet.** For a fixed window (default 30 s) any player can call `Bet(market, outcome)` with GNOT attached, straight from their wallet. The relayer and admin keys are refused, because they see each move first.
3. **Report.** When the real move arrives, the relayer calls `ReportMove(game, ply, uci)`. The realm **plays the move with its own chess engine**, refuses it if it is illegal, and updates the position. A report also tells the realm which outcome won.
4. **Dispute window.** Anyone can dispute a report by posting a bond. The admin decides disputes (see Trust model).
5. **Resolve and pay out.** After the window anyone can call `Resolve`, which records every payout. Then anyone can call `Payout(market, max)`: it sends up to `max` payouts, each to its own bettor, and remembers where it stopped, so a market is paid in bounded steps. The relayer calls it right after resolving, so winners don't have to do anything. `Claim` stays as a fallback for anyone it hasn't reached.

### Money

Parimutuel, integer-only (`p/kibitz/pool`):
`payout = stake × (pool − fee) / winning stake`, rounded down. The rounding
dust is counted, never lost: the sum of payouts plus dust always equals the
pool, which is unit-tested and shown on market pages. Fee is 0%. If nobody
backed the winning move, everyone is refunded. `p/kibitz/pool` knows nothing
about chess and can be reused by any realm that runs pooled markets.

### People only

Every stake comes from a player. Stockfish only chooses which three moves
get their own outcome; it never bets. The realm has no agent role, the
relayer and admin keys cannot bet, and bets must come directly from a
wallet, not through another realm. If you are the only one who called the
move, you get your stake back plus everything the others put on the wrong
moves; if nobody else bet, you get your stake back.

## Trust model (honest version)

| What | Guarantee |
| --- | --- |
| Move legality | **On-chain.** Every candidate and every reported move is checked by the vendored GnoChess engine against the realm's own position. A relayer cannot report an illegal move or open a market on a position that is not the real game state. |
| Which legal move was played | **Trusted relayer, plus a dispute window.** The relayer could report a legal move that was not played. Anyone can dispute with a bond during the window (default 10 min, 3 min on our onyx deployment for faster replays); in this MVP the **admin** decides disputes. |
| Front-running | If a move was **played** before the betting window closed, the market is **voided and refunded**: someone might have seen it on a faster feed. `ReportMove` carries the time the relayer first saw the move on the Lichess feed, so a report that arrives late cannot hide an early move. That time is relayer-supplied (a future time counts as "now"), and it is only as early as the broadcast itself, which may be delayed. Replays send no time: their moves are public history. Opening moves (before the start ply) get no market. |
| Funds | Payouts are recorded at resolution and sent in bounded batches by `Payout` (callable by anyone, paying only the rightful bettor), with `Claim` as a pull-based fallback; a market is deleted only once settled and fully paid; checks-effects-interactions on every payout; the bettor count per market is capped (100) so settlement is bounded. |
| Who bets | Players only. The relayer and admin keys are refused by the realm, and bets must come directly from a wallet. |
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
| `gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/v5` | the realm (earlier versions: `…/kibitz/v4` stored every market forever, `…/kibitz/v3` 2-3x the storage per market, `…/kibitz/v2` needed a manual Claim, `…/kibitz` had betting bots) |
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
5. After the move is played and the dispute window passes, your winnings (or refund) arrive in your wallet automatically. **Claim** is there as a fallback.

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

# 3. Relayer: point the realm at the relayer key, replay a game
cd relayer && npm install
KIBITZ_NETWORK=local node src/relayer.ts setup
KIBITZ_NETWORK=local node src/relayer.ts replay ../data/captures/wcc2026-game-12-vRbnvNEi.pgn \
  --start-ply 30 --window 60 --min 75 --max 120

# 4. Web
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

**Which real games go live.** The showcase picks them itself from Lichess's
top broadcasts: classical only (no rapid, blitz or Chess960, which end too
fast or that the on-chain checker can't validate), Lichess's top tier only, and board 1
only when both players are rated 2600+ (`web/src/lib/schedule.ts`). One real
game runs at a time; replays fill the gaps.

**Replays and real money.** Replays are for trying Kibitz any time. On
testnet anyone can bet on them. On mainnet the admin calls
`SetReplayBets(false)`: the realm then rejects bets on replayed games, and
the app offers free calls on them instead, so real GNOT only ever goes on
live games.

**Storage on chain.** Gno.land locks a storage deposit of 100 ugnot for
every byte a realm keeps, and gives it back to whoever deletes the data.
Kibitz keeps state small so the relayer can run every move of every game:

- A market lives in its game's two slots (the open market and the
  previous one, for the reveal). One that nobody bets on is never stored
  anywhere else: it costs about 34 bytes, its line in the game history.
- A market that takes a bet is saved until it is settled and every winner
  is paid; then the relayer deletes it (`Prune`, and on each `OpenMarket`),
  and its deposit comes back to the relayer. Deleting happens only in
  relayer calls: a freed deposit goes to whoever frees it.
- What stays: one history line per move (move played, candidates and pools
  if anyone bet, number of bettors) for the scoresheet and gnoweb, the
  leaderboard, and the audit log. Every bet and payout also stays in the
  chain's transaction history and events.
- No arrays of structs in stored state (each is a separate stored object),
  and the game position keeps no move list.
- Gas limits sit close to measured use (the whole offered fee is charged),
  with an automatic retry when a move needs more.

A full classical game costs the relayer about 2-3 GNOT (gas plus a small
history), down from about 25 in the first version.

**Crash safety.** All progress lives on chain. On restart the relayer finds
its game on chain (by label, or `--game-id`), reads the ply and open market
from the realm and continues; it needs no local state. The realm refuses a
ply twice, so a move can never be reported twice.

**Hosting.** The web app is on Vercel. The relayer runs in a Docker
container ([`Dockerfile`](Dockerfile), [`deploy/worker.ts`](deploy/worker.ts))
on a free Render web service: the worker imports the relayer key from a secret
file into a fresh keybase on every boot, restarts the relayer if it dies and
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
web/                 Next.js app (Adena, react-chessboard): board, market, scoresheet, featured-game routing
scripts/capture.ts   Lichess broadcast capture
data/captures/       WCC 2026 games 1–13 (PGN + timestamped stream)
data/classics/       Anand–Carlsen 2013 G9, Kasparov–Topalov 1999 (featured replays)
deploy/worker.ts     hosted runner: relayer in one container, /health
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
