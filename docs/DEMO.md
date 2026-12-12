# Kibitz demo video script (about 2:45)

Record at 1920×1080. Before you start:

- Run the web app pointing at onyx-1 and make sure a featured game is live with a market about to open. The board must be showing, not "Setting up the board…".
- Have Adena unlocked on onyx-1 with a few testnet GNOT.
- Open these tabs:
  - gnoweb game page (`…/kibitz:game/<id>`)
  - the `:audit` page
  - the README architecture diagram
  - a terminal in `gno/`
- Turn **AI insights** off at the start.

Timings are targets. The voiceover is what you say; **On screen** is what the viewer sees.

---

### 0:00–0:15 · Hook

**On screen:** the web app, full screen. A featured game is on the board, with the clock ring counting down and arrows on the board.

**Voiceover:**
> "A grandmaster is thinking. Millions of people watching are guessing the
> next move. Kibitz lets you put money on that guess: every move of a
> top-level chess game becomes its own prediction market, on Gno.land."

### 0:15–0:50 · Make a call

**On screen:**
- Point at the three candidate cards and the "Something else" card.
- Drag the piece on the board for the move you pick: the card lights up.
- Set 1 GNOT and press **Bet**. Adena pops up; sign.
- The toast appears and the pool updates.

**Voiceover:**
> "When it's a player's turn, a market opens with the engine's top three
> candidate moves, plus 'something else'. You can tap a card or just drag
> the piece on the board. The odds are the crowd's: each move's share of the
> pool. I'll back this one with one testnet GNOT, signed with Adena."

### 0:50–1:15 · The reveal

**On screen:**
- The clock runs out: "Betting closed".
- The move lands: the reveal overlay shows "You called it!" with confetti, or "Not your call this time".
- The new row appears in the scoresheet.

**Voiceover:**
> "Betting closes before the move is played. Then the real move comes in,
> and the market settles: everyone who called it splits the whole pool. It's
> parimutuel, so there's no house, and the rounding dust is counted on-chain,
> never lost."

If it was a win, also show the **You won! Claim** card and press **Claim**.

### 1:15–1:40 · Why it's built this way

**On screen:**
- The sidebar: the event card, the **Up next** card and the scoresheet.
- Turn **AI insights** on: agent badges and commentary appear. Turn it off again.

**Voiceover:**
> "There's no catalogue of games. With a handful of visitors, a thousand games
> would be a thousand empty markets. So Kibitz runs a few famous games on one
> board, like a TV channel: World Championship 2026, Anand against Carlsen in
> Chennai, and Kasparov's Immortal. Everyone lands on the same move.
> And so a quiet room still has a pool, a Stockfish agent and an LLM agent seed every
> market. They're liquidity, and you can see their reasoning if you want."

### 1:40–2:15 · The chain does the work (technical)

**On screen:**
- Switch to the gnoweb game page: the SVG board, the odds bars, and the **Bet** links.
- Then switch to the terminal and run `gno test -v -run "Validation|EarlyReport" ./r/kibitz` (illegal moves and early reports are refused).
- Show the `:audit` page.

**Voiceover:**
> "Everything lives in a Gno realm. gnoweb renders the board, the odds and
> the bet links straight from the realm, with no frontend needed. The realm
> runs a full chess engine: it refuses a market on a position that isn't the
> real game, refuses any illegal move, and if a move is reported before
> betting closed, it voids the market and refunds everyone. Every privileged
> action is in a public audit log."

### 2:15–2:35 · Architecture and trust

**On screen:** the README architecture diagram, then the trust-model table.

**Voiceover:**
> "A relayer streams moves from the Lichess broadcast, or replays captured
> games on a schedule from the players' real clock times. Legality is
> guaranteed on-chain. Which legal move was played is trusted to the relayer,
> backed by a dispute window with a bond, and the roadmap is a quorum of
> independent reporters."

### 2:35–2:45 · Close

**On screen:** back to the board, as the next market opens.

**Voiceover:**
> "Kibitz. Call the next move. It's live on Gno.land testnet onyx-1, and the
> code is open source."

---

## Shot checklist

- [ ] A market opens, then you drag a piece and bet with Adena
- [ ] The reveal, ideally a win, then Claim
- [ ] The Up next card and the AI insights switch
- [ ] gnoweb game page with the SVG board and Bet links
- [ ] `gno test -v -run "Validation|EarlyReport" ./r/kibitz` in the terminal
- [ ] The audit page
- [ ] Architecture diagram and trust table
