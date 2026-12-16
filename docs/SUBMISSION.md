# Kibitz: submission text (DoraHacks, Gnome Tavern)

Copy each section into the matching DoraHacks field. Fill in the `TODO` link once the video is uploaded.

---

## Name

Kibitz

## Tagline (one line)

Call the next move: every move of a top-level chess game becomes its own prediction market on Gno.land.

## Short description (about 280 characters)

Kibitz turns each move of a grandmaster chess game into a tiny parimutuel market. Spectators bet testnet GNOT on the next move. A Gno realm checks every move is legal on-chain, settles the pool, and renders the board and odds in gnoweb.

## Links

- Web app: https://kibitz-tau.vercel.app
- Play in gnoweb, no frontend needed: https://onyx.testnets.gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/v4
- Code: https://github.com/xaviersharwin10/kibitz
- Demo video: TODO

## Description

**The idea.** Chess prediction markets usually ask one question per game, "who wins?", which settles hours later and is mostly "draw". Kibitz asks a new question every move: *what will they play now?* Each market settles within a minute or two, so a five-hour game becomes dozens of small, fast markets. That's what chess fans do anyway: they *kibitz*, guessing the next move out loud. Kibitz lets them put a price on it.

**How a market works.**
1. When it is a player's turn, a relayer opens a market with Stockfish's top three candidate moves plus "something else". The realm checks the position matches its own copy of the game and that every candidate is legal.
2. For a fixed window (30 seconds by default) anyone can bet, from the web app (with Adena) or straight from gnoweb. The odds are each move's share of the pool.
3. The real move arrives. The realm plays it with its own chess engine, refuses it if illegal, and settles. Winners split the whole pool, pro rata. There is no house, and the fee is 0%.
4. A move played before betting closed voids the market and refunds everyone, even if its report arrives later, because someone might have seen it on a faster feed. A dispute window with a bond guards against a wrong (but legal) report.

**Built for a small crowd.** A parimutuel pool needs people on different moves, and a new app has few visitors.
- Kibitz has no catalogue of games. It runs a few famous games on one board, one at a time, like a TV channel:
  - Gukesh–Sindarov, World Championship 2026
  - Anand–Carlsen, Chennai 2013
  - Kasparov's Immortal, 1999
- Every visitor lands on the same move, and the app shows how many players are in and what's up next.
- Real games too: a banner shows the next five classical games from the top Lichess broadcasts (board 1 of each event). When one starts, the relayer follows it move by move and opens a market on every move, and the app switches everyone to it.
- People only: there is no house and there are no bots. The relayer and admin keys are barred from betting by the realm, so every pool is other players' money.

**The Gno component.**
- `r/…/kibitz/v4` is the realm. It holds games, markets, bets, disputes, automatic payouts (with Claim as a fallback), the leaderboard, a public audit log of every privileged action, and `Render()` pages with an SVG board, odds bars and Bet links.
- `p/…/kibitz/chess` is a FIDE-rules move validator, vendored and updated from GnoChess, with tests that replay 991 plies of real World Championship games.
- `p/…/kibitz/pool` is generic parimutuel math: integer-only, 128-bit mulDiv, and a dust counter, so the payouts plus dust always equal the pool. It is reusable by any realm.
- `p/…/kibitz/svg` renders a FEN as an SVG board, plus odds bars.

**Quality.**
- Tests cover every failure path: wrong relayer, illegal move, bet after close, double claim, voided-market refund, early-report void, disputes, the bettor cap, and payouts with real coins (filetests).
- There are no floats.
- Every payout follows checks-effects-interactions.
- Storage was measured and cut by about a third for onyx's deposit costs.

**Trust model (honest).**
- Legality is guaranteed on-chain.
- Which legal move was played is trusted to the relayer, backed by the dispute window. In this MVP the admin decides disputes.
- Roadmap: a quorum of bonded reporters, then optimistic resolution.

## Tech stack

Gno (realm and 3 packages) on Gno.land testnet onyx-1 · gnoweb · Node/TypeScript relayer (Lichess broadcast API, chess.js, Stockfish 17 WASM) · Next.js, Tailwind, react-chessboard, Adena wallet.

## Credits

GnoChess engine by Morgan Bazalgette and contributors (GPL-3.0, vendored with changes marked). Lichess broadcast API and masters database. Stockfish via stockfish.js. Full list in the repo's NOTICE.
