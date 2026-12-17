# Kibitz: call the next move

**Per-move chess prediction markets on Gno.land.** While a grandmaster is
thinking, you bet GNOT on what they'll play next. Everyone who called the
right move splits the pool. The chain checks that every reported move is
legal before a single coin moves. There is no house and there are no bots:
every pool is other players' money.

![Kibitz: a market opens, the move lands, the pool pays out](docs/img/kibitz.gif)

**▶ Demo video (2:47):** <https://youtu.be/CKN3C9qKabg>

| | Testnet (`onyx-1`, free GNOT) | **Mainnet (`gnoland-1`, real GNOT)** |
|---|---|---|
| Web app | <https://kibitz-tau.vercel.app> | <https://kibitz-tau.vercel.app/?net=mainnet> |
| gnoweb (no frontend needed) | [`r/…/kibitz/v5`](https://onyx.testnets.gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/v5) | [`r/…/kibitz`](https://gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz) |
| What you can bet on | live games and famous replays | live games only (replays are free to play) |
| Code | <https://github.com/xaviersharwin10/kibitz> | same repo |

---

## The opportunity

Chess is one of the largest audiences in the world, and it has no in-play market.

| | Number | Source |
|---|---|---|
| People who play chess | **~605 million adults** play regularly (an estimate, not a census) | [FIDE / YouGov, 2012](https://www.fide.com/images/stories/NEWS_2012/FIDE/120806_YouGovPressRelease.pdf) |
| Chess.com members | **267 million+** (30 Jun 2026), up from 250M in February | [Chess.com Q2 2026 report](https://www.chess.com/board-reports/2026-q2), [Chess.com News](https://www.chess.com/news/view/chesscom-reaches-250-million-members) |
| Games on Chess.com | **2.5 billion in one quarter** from 10.2M daily players (Q2 2026) | [Chess.com Q2 2026 board report](https://www.chess.com/board-reports/2026-q2) |
| World Championship 2026 (Gukesh vs Sindarov) | **788,855 peak concurrent viewers**, reported as the most-watched title match ever (+28.6% on 2021) | [Kursiv, 10 Dec 2026](https://uz.kursiv.media/en/2026-12-10/world-chess-championship-2026-viewership-record/) |
| In-play share of sports betting | **more than half** of all US sports wagers are placed during the game (2024) | [SBC Americas / Optimove](https://sbcamericas.com/2025/01/17/in-play-betting-report-optimove/) |
| Prediction markets | **~$44 billion** traded on Kalshi + Polymarket in 2025 | [The Block](https://www.theblock.co/news/ecosystems/2025-12-31-prediction-markets-kalshi-polymarket-duopoly-2025-383733) |

Sports fans have shown they want to bet *during* the action, on the next
moment rather than the final score. Chess fans already do this for free: every
broadcast chat is full of people guessing the next move. That habit has a name,
**kibitzing**. Kibitz gives it a price, a scoreboard, and a chain that keeps
everyone honest.

## Value proposition

### One World Championship game, two ways to bet on it

Numbers below are from the 2026 World Championship, captured live by our relayer
(`data/captures/`: all 13 games played, 7 of them with complete move records).

| | "Who wins?" market (sportsbooks, Polymarket) | **Kibitz** |
|---|---|---|
| Questions per game | **1** (white / draw / black) | **~74**: one per move from move 16 (a game averaged 88.7 moves; Game 13 had 137) |
| Questions over the whole match | ~14 (each game + the match) | **~960** (13 games × ~74) |
| How often the answer was "draw" | **9 of 13 games** (69%) | never: there is always a move |
| Time from bet to result | ~5 hours per game, ~3 weeks for the match | **~4 minutes** (60 s to bet, the move, a 3-minute dispute window) |
| Who sets the odds | a bookmaker, with its margin built in | the crowd, parimutuel, **0% fee** |
| Proof that the result is right | trust the operator | every move is **checked for legality on chain**, by an engine anyone can read |
| Can anyone build on it? | no | `p/kibitz/pool` and `p/kibitz/svg` are open, generic packages |

### What it can grow into

Illustrative arithmetic, not a forecast: one classical game, ~74 markets.

| If… | Players per market | Stake | Volume per game |
|---|---|---|---|
| 0.1% of the WCC 2026 peak audience joined in | 789 | 1 GNOT | **~58,000 GNOT** |
| 1% of that audience joined in | 7,889 | 1 GNOT | **~584,000 GNOT** |
| One busy Lichess broadcast room joined in | 200 | 0.5 GNOT | **~7,400 GNOT** |

For context: the longest think in WCC 2026 was **40 minutes on a single move** (Game 13).
That is 40 minutes of a global audience doing nothing but guessing. Kibitz turns that
waiting into a game.

### What it costs to run

Measured on chain, not estimated:

| | Cost |
|---|---|
| Gas per move (report the move, open the next market, settle) | **~0.06 GNOT** |
| A full classical game, relayer side | **~2–3 GNOT** (down from ~25 in the first version) |
| Mainnet relayer, first live session (game created + catch-up + 7 markets) | **2.10 GNOT**, of which ~1.3 is a storage deposit, mostly returned when markets are cleaned up |
| Moves checked for legality on onyx-1 so far | **1,514** |

---

## What you can do

- **Bet on the next move of a real game.** The relayer follows top classical broadcasts on Lichess (board 1, both players 2600+) and opens a market on every move.
- **Play famous replays any time:** Gukesh vs Sindarov (WCC 2026 G10), Anand vs Carlsen (WCC 2013 G9), Kasparov's Immortal (1999). Real think times, sped up.
- **Call it for free** without a wallet: free calls build your streak and accuracy.
- **Track every bet in "My bets"**: won, lost or refunded, net GNOT, and a link to the bet and payout transactions on [gnoscan](https://gnoscan.io).
- **Get paid automatically.** Winnings arrive in your wallet a few minutes after the move; a toast tells you, with the transaction link.
- **Climb the leaderboard** by profit or by accuracy, under a name you choose.
- **Use it on a phone**: the board fills the screen and the market is one tap away.
- **Skip the frontend entirely**: every game, market and the leaderboard render as native gnoweb pages with an SVG board.

![Kibitz web app: board, scoresheet and the market for the next move](docs/img/web.png)

## How it works

![Kibitz architecture: Lichess and replays feed the relayer; the relayer opens, reports and settles markets in the r/kibitz realm, which checks every move with p/kibitz/chess; players bet from the web app with Adena, or straight from gnoweb](docs/img/architecture.svg)

- **The game.** The relayer follows a live Lichess broadcast (or replays a famous game) and sees each new move.
- **The chain.** For every move the realm opens a market on three legal candidates plus "something else", takes bets for 60 seconds, checks the reported move is legal with its own chess engine, and pays the winners after a 3-minute dispute window.
- **The players.** They bet from the web app through Adena, or straight from gnoweb. Bet and payout history comes from the chain's tx-indexer, with links to gnoscan.
- **Mainnet.** The relayer only runs while someone has the app open, within a rolling GNOT budget.

### One market per move

1. **Open.** When it is a player's turn (from move 16, so instant opening moves are skipped), the relayer asks Stockfish for its top 3 moves and calls `OpenMarket(game, ply, fen, candidates)`. The realm checks that the FEN matches **its own** stored position and that every candidate is **legal** in it. Outcomes: those 3 moves plus **Something else**.
2. **Bet.** For 60 seconds anyone can call `Bet(market, outcome)` with GNOT attached, straight from their wallet. The relayer and admin keys are refused, because they see each move first.
3. **Report.** When the real move arrives, the relayer calls `ReportMove(game, ply, uci)`. The realm **plays the move with its own chess engine**, refuses it if it is illegal, and updates the position.
4. **Dispute.** For 3 minutes anyone can dispute the report by posting a bond. The admin decides disputes (see the trust model).
5. **Resolve and pay.** `Resolve` records every payout; `Payout(market, max)` sends them in bounded batches, each only to its own bettor. The relayer calls both right away, so winners do nothing. `Claim` remains as a fallback.

### Money

Parimutuel and integer-only (`p/kibitz/pool`):
`payout = stake × (pool − fee) / winning stake`, rounded down. Rounding dust
is counted, never lost: payouts plus dust always equal the pool (unit-tested,
and shown on market pages). The fee is 0%. If nobody backed the winning move,
everyone is refunded. `p/kibitz/pool` knows nothing about chess, so any realm
that runs pooled markets can import it.

### People only

Stockfish only chooses which three moves get their own outcome; it never bets.
The realm has no agent role, the relayer and admin keys cannot bet, and bets
must come directly from a wallet, not through another realm.

## Trust model (the honest version)

| What | Guarantee |
| --- | --- |
| Move legality | **On chain.** Every candidate and every reported move is checked by the vendored GnoChess engine against the realm's own position. The relayer cannot report an illegal move or open a market on a position that isn't the real game state. |
| Which legal move was played | **Trusted relayer, plus a dispute window.** The relayer could report a legal move that wasn't played. Anyone can dispute with a bond during the window; in this version the **admin** decides disputes. |
| Front-running | If a move was **played** before the betting window closed, the market is **voided and refunded**: someone could have seen it on a faster feed. `ReportMove` carries the time the relayer first saw the move, so a late report can't hide an early move. That time is relayer-supplied and only as early as the broadcast itself. Replays send no time: their moves are public history. |
| Funds | Payouts are recorded at resolution and sent in bounded batches, only to the rightful bettor; checks-effects-interactions on every payout; at most 100 bettors per market, so settlement is bounded; a market is deleted only once settled and fully paid. |
| Admin powers | Set the relayer, params, pause, void a market (refund), decide disputes. Each is written to a public audit log (`:audit`). |

Next step to remove the trusted reporter: several bonded reporters must agree
on each move, and a disagreement escalates to a vote.

## Mainnet

Kibitz is live on Gno.land mainnet (`gnoland-1`) with the same realm and packages.
Real GNOT changes three things:

- **Live games only.** The admin called `SetReplayBets(false)`: the realm rejects bets on replays, and the app offers free calls on them instead.
- **A relayer that only runs when someone is watching.** Following a game costs gas on every move. On mainnet the relayer sleeps until the web app asks for it (`POST /wake`, sent while a mainnet tab is open and visible), catches up the moves it missed in one batched transaction (each still checked on chain), and goes back to sleep 10 minutes after the last visitor leaves.
- **A rolling budget, so it never runs dry.** The relayer may spend 7 GNOT up front plus 0.85 GNOT a day; unspent budget carries over, and a session in progress may overdraw by 1 GNOT so nobody is cut off mid-game. The budget is computed from the wallet balance itself, so a restart can't reset it. When it's spent, the app says when markets resume and points to testnet.

## On chain

| Path | Testnet `onyx-1` | Mainnet `gnoland-1` |
| --- | --- | --- |
| Realm | [`gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/v5`](https://onyx.testnets.gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/v5) | [`gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz`](https://gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz) |
| Chess engine (vendored GnoChess + UCI/FEN helpers) | `gno.land/p/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/chess` | [same path](https://gno.land/p/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/chess) |
| Zobrist hashing (repetition detection) | `…/kibitz/chess/zobrist` | [same path](https://gno.land/p/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/chess/zobrist) |
| Parimutuel math | `…/kibitz/pool` | [same path](https://gno.land/p/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/pool) |
| SVG board and odds bars | `…/kibitz/svg` | [same path](https://gno.land/p/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/svg) |

gnoweb pages: `:` (home), `:game/{id}`, `:market/{id}`, `:leaderboard`, `:audit`.
Earlier testnet realms (`…/kibitz` to `…/kibitz/v4`) are kept for history: v4 stored
every market forever, v3 used 2–3x the storage per market, v2 needed a manual
Claim, and the first had betting bots.

![gnoweb game page](docs/img/gnoweb-game.png)

## How to play

1. Install the [Adena](https://adena.app) wallet and create an account.
2. **Testnet:** get free GNOT at <https://faucet.gno.land> (choose onyx-1). **Mainnet:** you need real GNOT.
3. Open the web app, pick **Testnet** or **Mainnet** at the top, and press **Connect wallet**. Adena switches to the right network.
4. When a market is open, tap a move (or drag the piece on the board), choose an amount, and **Lock in**. The arrows on the board show the candidates.
5. Your winnings or refund arrive automatically a few minutes after the move. **My bets** shows every result with its transactions.

<img src="docs/img/web-mobile.png" alt="Kibitz on a phone" width="260">

No wallet? Free calls still count for your streak. No web app? Everything works
from gnoweb: open a game page, click **Bet** next to a move, and send ugnot with the call.

## Run it locally

Requirements: Go toolchain with `gno`, `gnodev` and `gnokey` (Gno v1.8.1), Node 22+.

```bash
# 1. Tests
cd gno
gno test ./p/kibitz/pool ./p/kibitz/svg ./r/kibitz
gno test ./p/kibitz/chess        # includes 991 plies of WCC 2026 + perft (slow, ~4 min)
cd ../relayer && npm install && npm test

# 2. Local chain with the realm (gnoweb at http://127.0.0.1:8888)
gnodev local -C gno -paths gno.land/r/<your-g1-address>/kibitz \
  -deploy-key <your-g1-address> -add-account <relayer-address>=1000000000000ugnot

# 3. Relayer: point the realm at the relayer key, replay a game
KIBITZ_NETWORK=local node src/relayer.ts setup
KIBITZ_NETWORK=local node src/relayer.ts replay ../data/captures/wcc2026-game-12-vRbnvNEi.pgn \
  --start-ply 30 --window 60 --min 75 --max 120

# 4. Web
cd ../web && npm install
NEXT_PUBLIC_KIBITZ_RPC=http://127.0.0.1:26657 NEXT_PUBLIC_KIBITZ_CHAIN_ID=dev npm run dev
```

The realm path in `gno/r/kibitz/gnomod.toml` uses the deployer's namespace:
change it to yours when you deploy under another key. Settings are in
`.env.example` and `web/.env.example` (use `node --env-file=../.env …`; Node
doesn't read `.env` by itself).

- **Showcase** (what the hosted relayers run): `node src/relayer.ts showcase --window 60`. Goes live on the next qualifying real game from Lichess's schedule, and plays the replay playlist ([`web/src/lib/showcase.json`](web/src/lib/showcase.json)) in between. Mainnet adds `--replays off --on-demand on` and the budget flags.
- **Live mode** for one Lichess round: `node src/relayer.ts live <roundId>`.
- **Capture** a broadcast with timestamps: `scripts/capture.ts` (writes to `data/captures/`).

## Engineering notes

- **No floats** in Gno code. Payout math is 128-bit `mulDiv` (`math/bits`), with explicit round-down and a dust counter.
- **Storage is money.** Gno.land locks 100 ugnot per stored byte. A market nobody bets on costs ~34 bytes (one history line). A market with bets is stored until it's settled and paid, then deleted, and its deposit returns to the relayer. No arrays of structs in stored state, and the game position keeps no move list.
- **Gas is money.** The whole offered fee is charged, whatever is used, so each call's gas limit sits just above its measured use (over 1,500 testnet calls). gnokey simulates first, so a move that needs more fails for free and retries with double the gas.
- **Crash-safe relayer.** All progress lives on chain. On restart the relayer finds its game, reads the ply and open market, and continues. The realm refuses a ply twice, so a move can never be reported twice.
- **FEN comparison** ignores the en-passant field and move counters (`chess.FENKey`): the engine always writes the en-passant square, chess.js only when a capture is possible.
- **RPC failover.** Both the relayer and the web app fail over between public nodes (Onbloc first on onyx-1, then the official, Apollo Validator and Cumulo nodes), because single nodes have outages while the chain keeps running.
- **Hosting.** Web on Vercel. Each relayer runs in a Docker container ([`Dockerfile`](Dockerfile), [`deploy/worker.ts`](deploy/worker.ts)) on a free Render service that imports its key from a secret file at boot, restarts the relayer if it dies, and serves `/health`, `/wake` and `/status`.
- **Tests.** `gno test` covers every failure path: wrong relayer, illegal move, bet after close, double claim, voided-market refund, early-report void, disputes, the bettor cap, and payouts with real coins. 64 Gno tests plus filetests; 13 relayer tests, including the mainnet budget maths.

## Repository

```
gno/p/kibitz/chess   vendored GnoChess engine + uci.gno (UCI parsing, FENKey) + WCC replay tests
gno/p/kibitz/pool    parimutuel math (generic, 13 tests)
gno/p/kibitz/svg     FEN → SVG board, odds bars (6 tests)
gno/r/kibitz         realm: state, logic, public API, JSON views, Render (25 tests + filetests)
relayer/             PGN parsing, replay/live sources, Stockfish candidates, showcase, budget, tx sender
web/                 Next.js app (Adena, react-chessboard): board, market, My bets, games panel
scripts/capture.ts   Lichess broadcast capture
data/captures/       WCC 2026 games 1–13 (PGN + timestamped stream)
data/classics/       Anand–Carlsen 2013 G9, Kasparov–Topalov 1999 (featured replays)
deploy/worker.ts     hosted runner: relayer in one container, /health /wake /status
docs/                VERIFY.md (Gno v1.8 idioms, onyx facts, Lichess API), DEMO.md (video), SUBMISSION.md
```

## Roadmap

- **Betting open until the move**, with bets in the last minute before it refunded: markets live for the whole think instead of 60 seconds.
- **Trustless reporting**: several bonded reporters agree on each move; disagreements escalate to a vote.
- **More events**: every top classical broadcast, with featured games picked by audience.
- **A small fee** on mainnet pools to fund the relayer, so it can follow every game, all the time.

## Credits

- **GnoChess** engine by Morgan Bazalgette and contributors ([gnolang/gnochess](https://github.com/gnolang/gnochess), GPL-3.0). Vendored and modified; every change is marked `Kibitz:`.
- **Lichess** broadcast API for the live and World Championship PGNs, and the Lichess masters database for the 1999 and 2013 classics.
- **Stockfish** ([stockfishchess.org](https://stockfishchess.org)) through [stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0).
- **gnoscan** for transaction links, and the Gno.land **tx-indexer** for bet history.
- Public onyx-1 RPC nodes run by **Onbloc**, **Apollo Validator** and **Cumulo**.
- [chess.js](https://github.com/jhlywa/chess.js) (BSD-2), [react-chessboard](https://github.com/Clariity/react-chessboard) (MIT), Next.js, Tailwind.

Full attributions are in [NOTICE](NOTICE).

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).
