# VERIFY — Step zero findings

Checked 2026-12-05 against onyx-1 (block ~1,632,400) and `gnolang/gno@master` (latest release v1.8.1, 2026-12-02).
Method: raw RPC `abci_query` (`vm/qpaths`, `vm/qfile`, `vm/qrender`) on `https://rpc.onyx.testnets.gno.land:443`, source/docs from GitHub, Lichess public API.

## TL;DR

| Question | Answer |
|---|---|
| `gno.land/p/morgan/chess` on onyx-1? | **No.** Not deployed. Upstream moved it to `examples/quarantined/` (not in the onyx genesis set). |
| Decision | **Vendored** from `gnolang/gnochess` (GPL-3.0) into `gno/p/kibitz/chess/` + `zobrist`. Dropped `glicko2` (floats, not needed). Builds and passes tests on v1.8.1. See §5. |
| Biggest Gno change vs. old tutorials | No `std` package. It's now `chain`, `chain/banker`, `chain/runtime`, `chain/runtime/unsafe`. Exported calls are `func F(cur realm, ...)`, cross-called as `F(cross(cur), ...)`. |
| Stdlib paths are versioned | e.g. `gno.land/p/nt/avl/v0`, `gno.land/p/nt/ufmt/v0` (`p/demo/avl` no longer exists). |
| Namespace | Deploy under our address: `gno.land/{p,r}/<g1addr>/kibitz/...` (hundreds of Onyx packages do this). |
| SVG in gnoweb | Works: `![alt](data:image/svg+xml;base64,...)`. Confirmed rendered as `<img>` on onyx gnoweb. |
| WCC 2026 on Lichess | Tour `qfkdt8mn`; round IDs below; stream endpoint works; PGN has `%clk` (and `%eval`). |

---

## 1. Chess engine package

### What exists on onyx-1
- `gno.land/p/morgan/chess`, `r/morgan/chess`, `p/demo/chess`: **not available** (`InvalidPackageError`).
- Third-party packages found by scanning all `gno.land/p/` paths:
  - `gno.land/p/g1g7dna0gp4nec5rza4q25htj0cjgswrxefp37ep/chess`: small (~700 LOC), `[8][8]string` board, UCI only, **no FEN, no SAN, no license file**. Not usable.
  - `gno.land/p/g1um2pwwnx3gn8p3ryfdert8mhpu4u4up49sc9ru/minichess`: claims FEN, full legality, game end. **Unknown author/license** (likely another hackathon entrant). Not usable because we can't credit or license it properly.

### Upstream source (to vendor)
- Location: `gnolang/gno` → `examples/quarantined/gno.land/p/morgan/chess/` (`engine.gno` 1197 LOC, `engine_test.gno` 600 LOC, `zobrist/`, `glicko2/`).
- Why quarantined: commit #5726 (2026-06) "extract non-test-13 example packages to examples/quarantined/", so it's excluded from genesis, not necessarily broken. It was last touched 2026-11-24 (#6208, the `cur` deploy-gate fix), so it is being kept compiling against current Gno.
- Module file is already the current format: `module = "gno.land/p/morgan/chess"`, `gno = "0.9"`.
- **License:** `gnolang/gno` is under the **GNO Network General Public License v6+** (copyleft, © NewTendermint). The original `gnolang/gnochess` repo (last push Feb 2024) is **GPL-3.0**. Vendoring means Kibitz's Gno code must be distributed under a compatible copyleft license. ⚠️ **Decision needed:** license the repo GNO GPL (simplest) or GPL-3.0 and vendor from `gnolang/gnochess` instead. Either way we keep headers and credit it in the README.

### Capability check vs. our requirements

| Need | morgan/chess | Plan |
|---|---|---|
| Start position / replay | `NewPosition()` + `Position.ValidateMove(Move)` returns new Position | Realm keeps a `Position` per game and applies every ply from the start. |
| Load from FEN | **Missing** (only `EncodeFEN`) | Not needed if we replay from the start. Realm compares the relayer-supplied FEN with `EncodeFEN()`. Add `DecodeFEN` only if needed. |
| Parse UCI | `Move{From,To,Promotion}`, `SquareFromString`; `Move.String()` gives UCI | Add a tiny `ParseUCI(string) (Move, error)` helper. |
| Parse SAN | **Missing** | Not needed on-chain. Relayer converts SAN→UCI with chess.js. Realm stores the SAN label only for display. |
| Legality | `ValidateMove` (FIDE rules incl. castling, e.p., promotion, check) | Use as-is. |
| Output FEN | `EncodeFEN()` | Use as-is. |
| Game end | `IsFinished()` → Checkmate/Stalemate/75-move/5-fold + "can claim" flags | Use as-is. **Gas risk:** it runs `GenMoves`. Measure the cost per call and only call it when needed. |

Vendored path will be `gno.land/p/<g1addr>/kibitz/chess` (+ `/zobrist`), with the import inside `engine.gno` rewritten.

## 2. Current Gno idioms (verified from stdlib source + a deployed Onyx betting realm)

Reference realm on Onyx doing exactly our pattern (bet with attached ugnot, pull-based claim): `gno.land/r/g1f32nmr66mmu8yu3kty2z9y9pvsmwtymx7yz595/tavernbets`.

### Imports
```go
import (
    "chain"                // chain.Coins, chain.NewCoin(s), chain.Emit, chain.PackageAddress
    "chain/banker"         // banker.NewBanker, banker.NewReadonlyBanker
    "chain/runtime"        // runtime.ChainHeight(), runtime.ChainID(), runtime.AssertOriginCall()
    "chain/runtime/unsafe" // unsafe.OriginSend(), unsafe.OriginCaller()  (deliberately "unsafe"-named)
    "time"                 // time.Now() == block time (deterministic)

    "gno.land/p/nt/avl/v0"
    "gno.land/p/nt/ufmt/v0"
    "gno.land/p/nt/mux/v0"  // optional Render router
)
```

### Crossing functions (every MsgCall entry point)
```go
// Exported entry points must take `cur realm` first. Only /r/ packages may declare them.
func Bet(cur realm, marketID uint64, outcome int) { ... }

// Cross-realm call:            other.Fn(cross(cur), args...)
// Same-realm call, no crossing: Fn(cur, args...)
```
- `cur` is a capability token. It **cannot be persisted** (panics at finalize). Store `cur.Address()` / `cur.PkgPath()` strings instead.
- `cur.Previous()` = the caller realm. `IsUserCall()` is true for a direct `gnokey maketx call` / Adena MsgCall.
- `/p/` packages can't declare crossing functions or keep mutable state. That fits pool/svg/chess, which are pure.

### Caller address
```go
caller := cur.Previous().Address() // preferred: statically scoped, can't be spoofed by intermediaries
```
`unsafe.OriginCaller()` is tx.origin. Use it only together with `cur.Previous().IsUserCall()` (as tavernbets does).

### Receiving coins (bet)
```go
if !cur.Previous().IsUserCall() { panic("call Bet directly from a wallet") }
sent := unsafe.OriginSend()
if len(sent) != 1 || sent[0].Denom != "ugnot" || sent[0].Amount <= 0 {
    panic("attach a single ugnot amount")
}
amt := sent[0].Amount // already credited to the realm's address by the time the call runs
```
Security note from stdlib docs: the OriginSend envelope is shared along the call chain, so require `IsUserCall()` (not `IsUser()`, which also accepts MsgRun ephemeral realms that could consume it first).

### Sending coins (claim/refund), checks-effects-interactions
```go
bet.Claimed = true // effect first
banker.NewBanker(banker.BankerTypeRealmSend, cur).
    SendCoins(cur.Address(), caller, chain.NewCoins(chain.NewCoin("ugnot", payout)))
```
- `NewBanker(bt, rlm realm)` now takes the realm token and panics unless it's the live current realm.
- **Never store a banker in a package var.** It's an irrevocable spending grant (stdlib doc warning). Create one per call.
- Balance reads from Render: `banker.NewReadonlyBanker().GetCoins(addr)`.

### Block height / time
```go
h := runtime.ChainHeight()
now := time.Now() // block time; use .Unix() for the 60s betting window and 10-min dispute window
```

### Events (audit log)
```go
chain.Emit("MarketOpened", "game", gid, "ply", strconv.Itoa(ply))
```
We also append to an on-chain audit log (avl.Tree) so Render can show it. Events alone aren't queryable from Render.

### Storage
`avl.Tree` from `gno.land/p/nt/avl/v0`. effective-gno recommends it over `map` (O(log n) dirty nodes vs whole-map rewrite). Keys are strings, so zero-pad numeric IDs for ordered iteration.

### Render
```go
func Render(path string) string // NOT crossing; read-only; returns Markdown
```
- gnoweb markdown sanitizer (`gno.land/pkg/gnoweb/markdown/SANITIZE.md`): `data:image/svg+xml` image URLs **accepted**, `data:text/html` rejected. GFM tables, `<gno-columns>`, `<gno-details>`, alerts and forms extensions exist.
- `gno.land/p/nt/svg/v0` renders as `![alt](data:image/svg+xml;base64,...)`. We do the same in `p/kibitz/svg`.
- Verified live: `gno.land/r/g16rrpy3jkzf0c52pmxjue93ed7dtcjzlwemdaa3/bigsvg` (~53 KB render) shows up as `<img src="data:image/svg+xml;base64,...">` on `https://onyx.testnets.gno.land`.
- Implication: the SVG is an image, so it has no clickable links inside. Put navigation links in markdown around it.

### Tests (`gno test`)
`testing` helpers (`gnovm/tests/stdlibs/testing`): `SetOriginCaller`, `SetOriginSend`, `SetRealm`, `NewUserRealm`, `NewCodeRealm`, `SetHeight`, `SkipHeights` (also advances block time 5 s per height), `IssueCoins`. Filetests (`z_*_filetest.gno`) are still supported.

### Module file
```toml
module = "gno.land/p/<g1addr>/kibitz/pool"
gno = "0.9"
```
(Deployed copies get an `[addpkg]` section with creator/height/max_deposit, so a storage deposit applies on deploy.)

## 3. Lichess — FIDE World Chess Championship 2026

Tour: **`qfkdt8mn`** ("FIDE World Chess Championship 2026", Geneva, TC 120'/40 + 30' + 30"/move from move 41). One board per round.

| Round | Round ID | Starts (UTC) | Status (2026-12-05) |
|---|---|---|---|
| Game 1 | `xLgOJ6cb` | 2026-11-24 14:00 | finished |
| Game 2 | `L3j03TZq` | 2026-11-25 14:00 | finished |
| Game 3 | `fnmEB1kH` | 2026-11-26 14:00 | finished |
| Game 4 | `wIwJtPqz` | 2026-11-28 14:00 | finished |
| Game 5 | `ueVpeXxW` | 2026-11-29 14:00 | finished |
| Game 6 | `b0ACq4LF` | 2026-11-30 14:00 | finished |
| Game 7 | `OZYNuhhF` | 2026-12-02 14:00 | finished |
| Game 8 | `K9grUNXr` | 2026-12-03 14:00 | finished |
| Game 9 | `gBI5kKDi` | 2026-12-04 14:00 | finished |
| **Game 10** | **`NhfhTSep`** | **2026-12-06 14:00** (19:30 IST) | upcoming. Board pre-created: Gukesh (W) vs Sindarov |
| Game 11 | `bAU22Apj` | 2026-12-07 14:00 | upcoming |
| Game 12 | `vRbnvNEi` | 2026-12-08 14:00 | upcoming |
| Game 13 | `S4C6oJ1k` | 2026-12-10 14:00 | upcoming |
| Game 14 | `MDkKXuQD` | 2026-12-11 14:00 | upcoming |
| Tiebreaks | — | — | no round created yet. Re-query `GET /api/broadcast/qfkdt8mn` on 11 Dec |

### Endpoints tested
- `GET https://lichess.org/api/broadcast/round/{roundId}.pgn`: full PGN (used for replay data).
- `GET https://lichess.org/api/stream/broadcast/round/{roundId}.pgn`: HTTP 200, `application/x-chess-pgn`, CORS `*`. It **immediately sends the current full PGN, then holds the connection open** (tested on G9). Per Lichess docs, each update re-sends that game's **full** PGN, so the relayer must diff by ply count, not append.
- Move comments look like `{ [%eval 0.18] [%clk 1:59:57] }`. **`%clk` present** on every move. No `%emt`. Think time = Δclk of the same side (+30 s increment after move 40).
- Lichess also embeds `%eval`. That's a public engine eval, so a human could read the "engine favourite" off the stream. That's acceptable (our outcomes are SF top-3 anyway), but worth noting in the trust model.

### Caveats
- **Broadcast delay is not exposed** in the public tour/round JSON (no `delay` field; only the broadcast owner sees it). Measure it during G10: compare our capture timestamps with `%clk` and the official FIDE feed. The 60 s betting window + "void if reported early" rule protects us either way.
- PGN header `Date`/`UTCDate`/`UTCTime` are stale/wrong (e.g. G9 shows `2026.11.11`). Use round `startsAt` for timing, not PGN date tags.
- G10 `Event` tag is "Salesforce FIDE World Championship 2026" while G1–G9 say "FIDE World Chess Championship Match". Don't key on `Event`.

## 4. Environment / tooling status

- Onyx RPC reachable. `/status` → network `onyx-1`, node `v1.0.0-rc.0`. gnoweb at `https://onyx.testnets.gno.land`.
- Raw `abci_query` over HTTP GET needs **base64 `data`** (quoted strings are rejected: "illegal base64 data").
- `vm/qpaths` caps results at 1000 (the `gno.land/r/` listing was truncated). Use narrower prefixes.
- **Local toolchain missing:** no `go`, `gno`, `gnokey` or `gnodev` on this machine. Install Go and build gno at the release matching onyx (v1.8.x) before step 2. Required for `gno test`.
- **gnomcp: not installed.** I read the install script: it downloads a prebuilt binary from GitHub releases, verifies its sha256 against `checksums.txt`, installs it to `~/.local/bin`, and runs `claude mcp add gnomcp --scope user`. It looks fine, but it needs a session restart. Direct RPC queries covered everything for this step. Install it if you want it for later steps.

## 5. Decisions and follow-up (updated 2026-12-05)
1. **License: GPL-3.0 for the whole repo.** The chess engine is vendored from `gnolang/gnochess@99d9d49` (GPL-3.0), **not** from the monorepo. Re-checked on-chain before vendoring: nothing exists under `p/morgan`, `r/morgan` or `p/demo/chess` on onyx-1, so importing wasn't an option. See `NOTICE`.
2. **Vendored engine builds on v1.8.1.** It lives at `gno/p/kibitz/chess` (+ `/zobrist`) under module `gno.land/p/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/chess`. Three source fixes were needed, each marked `Kibitz:`:
   - array conversion `zobrist.Board(p.B)` → per-square copy
   - local identifiers `cross`, `cur`, `max` renamed (builtins can't be shadowed now)
   - `strconv.Atoi` → `uint16` in the test helper.
   Also, `maxHashCount` now sorts a copy instead of the caller's slice. `gno test` passes all tests including perft (~4 min), and `gno lint` is clean.
   Local resolution of our own packages needs `gno/gnowork.toml` (workspace marker); without it `gno test` tries to download them from chain.
3. **Deployer key:** `kibitz-deployer` = `g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz`, in the local gnokey keybase (`~/.config/gno`). Password and mnemonic are in `~/.config/kibitz/deployer.secret` (mode 600, outside the repo). Funded with 50 GNOT from the **agent faucet** `POST https://faucet-agent.onyx.testnets.gno.land/fund {"address","chain_id":"onyx-1"}`, which has no captcha and allows 50 GNOT per address per 24 h (`GET /limits`). The web faucet needs reCAPTCHA.
4. **Toolchain installed:** Go 1.25.9 in `~/.local/go` (sha256 verified); `gno`, `gnokey`, `gnodev` built from tag **v1.8.1** (= the commit onyx runs as v1.8.1-rc.1) into `~/go/bin`. Add `export PATH=$HOME/.local/go/bin:$HOME/go/bin:$PATH` to your shell.
5. **Testnet keys** (all in the gnokey keybase, secrets in `~/.config/kibitz/<name>.secret` as `PASSWORD=`/`MNEMONIC=`, mode 600), each funded with 50 GNOT:
   | key | address |
   |---|---|
   | kibitz-deployer (admin) | `g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz` |
   | kibitz-relayer | `g1xtncp0q7c63dtur6pqg87hl3yqt38x799lk55y` |
   | kibitz-agent-sf | `g1z7xytz7gpprsu02vd4sh93v9z5jlnnv64fa5qa` |
   | kibitz-agent-llm | `g1nkxzu63mwc7mrwqhauzz7ljs5kx6agugujx73v` |
6. **Capture is running** as the systemd user service `kibitz-capture` (`scripts/capture.ts`), with linger enabled. It follows tour `qfkdt8mn`, connects 15 min before each round, reconnects on drops, stops at the game result, and picks up tiebreak rounds automatically. Output and format are in `data/captures/README.md`. G1–G9 are already archived there. The parser was cross-checked: ply count == `%clk` count for all 9 games.
