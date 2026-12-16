package kibitz

import (
	"strings"
	"testing"

	"gno.land/p/nt/avl/v0"
	"gno.land/p/nt/testutils/v0"
)

var (
	relay = testutils.TestAddress("relay")
	alice = testutils.TestAddress("alice")
	bob   = testutils.TestAddress("bob")
	carol = testutils.TestAddress("carol")
	dave  = testutils.TestAddress("dave")
	frank = testutils.TestAddress("frank")
	eve   = testutils.TestAddress("eve")
)

const t0 = int64(1_800_000_000)

// reset gives every test a fresh realm with a separate relayer.
func reset(t *testing.T) {
	t.Helper()
	games, saved, players, audit = avl.Tree{}, avl.Tree{}, avl.Tree{}, avl.Tree{}
	lastGameID, lastMarketID, auditSeq = 0, 0, 0
	totalDust, forfeitedBonds = 0, 0
	paused = false
	replayBets = true
	params = Params{BetWindowSec: 60, DisputeWindowSec: 600, MinBet: 100_000, MaxBet: 10_000_000,
		DisputeBond: 1_000_000, DefaultStartPly: 16, FeeBps: 0}
	relayer = admin
	setRelayer(admin, relay, t0)
}

func mustPanic(t *testing.T, want string, f func()) {
	t.Helper()
	defer func() {
		r := recover()
		if r == nil {
			t.Fatalf("expected panic containing %q", want)
		}
		if msg, _ := r.(string); !strings.Contains(msg, want) {
			t.Fatalf("panic %q does not contain %q", r, want)
		}
	}()
	f()
}

// newGame creates a replay game whose markets start at ply 1.
func newGame(t *testing.T) *Game {
	t.Helper()
	return getGame(createGame(relay, "Test game", "replay", "W", "B", 1, 0, t0))
}

// open1 opens the ply-1 market with e4, d4, Nf3 (+ Other).
func open1(t *testing.T, g *Game) *Market {
	t.Helper()
	id := openMarket(relay, g.ID, g.Ply+1, g.FEN, []string{"e2e4", "d2d4", "g1f3"}, []string{"e4", "d4", "Nf3"}, t0, 10)
	return getMarket(id)
}

func TestHappyPath(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	if len(m.outcomes()) != 4 || m.outcomes()[3].SAN != "Other" {
		t.Fatalf("outcomes %+v", m.outcomes())
	}
	placeBet(alice, m.ID, 0, 3_000_000, t0+5) // e4
	placeBet(bob, m.ID, 1, 1_000_000, t0+6)   // d4
	placeBet(dave, m.ID, 0, 1_000_000, t0+7)  // e4
	placeBet(frank, m.ID, 2, 5_000_000, t0+8) // Nf3

	reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0+61)
	if m.Status != StatusReported || m.Winner != 0 || g.Ply != 1 || g.LastSAN != "e4" {
		t.Fatalf("after report: status %s winner %d ply %d", m.Status, m.Winner, g.Ply)
	}
	mustPanic(t, "dispute window open", func() { resolveMarket(m.ID, t0+100) })
	resolveMarket(m.ID, t0+61+600)

	// pool 10 GNOT, e4 backed by 4 GNOT: alice 3/4, dave 1/4
	if a := m.stake(alice).Payout; a != 7_500_000 {
		t.Fatalf("alice payout %d", a)
	}
	if s := m.stake(dave).Payout; s != 2_500_000 {
		t.Fatalf("dave payout %d", s)
	}
	if m.stake(bob).Payout != 0 || m.stake(frank).Payout != 0 {
		t.Fatal("losers must get 0")
	}
	if m.Dust != 0 || m.Distributed != 10_000_000 {
		t.Fatalf("dust %d distributed %d", m.Dust, m.Distributed)
	}
	if got := claim(alice, m.ID); got != 7_500_000 {
		t.Fatalf("claim %d", got)
	}
	mustPanic(t, "already claimed", func() { claim(alice, m.ID) })
	mustPanic(t, "nothing to claim", func() { claim(bob, m.ID) })
	mustPanic(t, "no bet", func() { claim(eve, m.ID) })

	// leaderboard: alice +4.5, bob -1, dave +1.5, frank -5
	if p := getPlayer(alice); p.PnL != 4_500_000 || p.Wins != 1 || p.Bets != 1 {
		t.Fatalf("alice %+v", p)
	}
	if p := getPlayer(frank); p.PnL != -5_000_000 || p.Wins != 0 {
		t.Fatalf("frank %+v", p)
	}
}

func TestOtherWins(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	placeBet(alice, m.ID, 3, 1_000_000, t0+1) // Other
	placeBet(bob, m.ID, 0, 1_000_000, t0+1)
	reportMove(relay, g.ID, 1, "c2c4", "c4", 0, t0+60) // not a candidate
	if m.Winner != 3 {
		t.Fatalf("winner %d, want Other", m.Winner)
	}
	resolveMarket(m.ID, t0+660)
	if m.stake(alice).Payout != 2_000_000 {
		t.Fatal("Other backer must win the pool")
	}
}

func TestNobodyOnWinnerRefunds(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	placeBet(alice, m.ID, 1, 2_000_000, t0+1)
	placeBet(bob, m.ID, 2, 1_000_000, t0+1)
	reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0+60)
	resolveMarket(m.ID, t0+660)
	if !m.Refund || m.stake(alice).Payout != 2_000_000 || m.stake(bob).Payout != 1_000_000 {
		t.Fatal("expected full refunds")
	}
	if getPlayer(alice).PnL != 0 || getPlayer(alice).Wins != 0 {
		t.Fatal("refunds must not change P&L or the score")
	}
	if claim(bob, m.ID) != 1_000_000 {
		t.Fatal("refund claim")
	}
}

func TestEarlyReportVoids(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	placeBet(alice, m.ID, 0, 1_000_000, t0+1)
	reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0+30) // window still open
	if m.Status != StatusVoided || !strings.Contains(m.VoidReason, "played before betting closed") {
		t.Fatalf("status %s reason %q", m.Status, m.VoidReason)
	}
	if g.Ply != 1 || g.OpenMarket != 0 {
		t.Fatal("the move itself still applies to the game")
	}
	if claim(alice, m.ID) != 1_000_000 {
		t.Fatal("voided market must refund")
	}
	mustPanic(t, "not reported", func() { resolveMarket(m.ID, t0+9999) })
}

// A live move played inside the window voids the market even when its
// report only lands after betting closed (a slow feed must not hide it).
func TestEarlyPlayedLateReportVoids(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	placeBet(alice, m.ID, 0, 1_000_000, t0+1)
	reportMove(relay, g.ID, 1, "e2e4", "e4", t0+50, t0+70) // played at 50s of a 60s window
	if m.Status != StatusVoided || !strings.Contains(m.VoidReason, "played before betting closed") {
		t.Fatalf("status %s reason %q", m.Status, m.VoidReason)
	}
	if claim(alice, m.ID) != 1_000_000 {
		t.Fatal("voided market must refund")
	}
}

// A move played after the window settles normally; a playedAt in the
// future is treated as "now", so a skewed relayer clock cannot forge it.
func TestPlayedAtAfterCloseAndClamp(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	placeBet(alice, m.ID, 0, 1_000_000, t0+1)
	reportMove(relay, g.ID, 1, "e2e4", "e4", t0+65, t0+80)
	if m.Status != StatusReported || m.PlayedAt != t0+65 || m.ReportedAt != t0+80 {
		t.Fatalf("status %s playedAt %d reportedAt %d", m.Status, m.PlayedAt, m.ReportedAt)
	}
	m2 := getMarket(openMarket(relay, g.ID, 2, g.FEN, []string{"e7e5", "c7c5", "e7e6"}, []string{"e5", "c5", "e6"}, t0+80, 10))
	placeBet(bob, m2.ID, 0, 1_000_000, t0+81) // a bet keeps it open to disputes
	reportMove(relay, g.ID, 2, "e7e5", "e5", t0+9999, t0+150)
	if m2.Status != StatusReported || m2.PlayedAt != t0+150 {
		t.Fatalf("future playedAt must clamp to now: %s %d", m2.Status, m2.PlayedAt)
	}
}

func TestBetRules(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	mustPanic(t, "between", func() { placeBet(alice, m.ID, 0, 99_999, t0+1) })
	mustPanic(t, "between", func() { placeBet(alice, m.ID, 0, 10_000_001, t0+1) })
	mustPanic(t, "outcome must be", func() { placeBet(alice, m.ID, 4, 1_000_000, t0+1) })
	mustPanic(t, "outcome must be", func() { placeBet(alice, m.ID, -1, 1_000_000, t0+1) })
	mustPanic(t, "betting closed", func() { placeBet(alice, m.ID, 0, 1_000_000, t0+60) })
	mustPanic(t, "not found", func() { placeBet(alice, 999, 0, 1_000_000, t0+1) })
	mustPanic(t, "relayer and admin cannot bet", func() { placeBet(relay, m.ID, 0, 1_000_000, t0+1) })
	mustPanic(t, "relayer and admin cannot bet", func() { placeBet(admin, m.ID, 0, 1_000_000, t0+1) })
	// several bets by one bettor accumulate
	placeBet(alice, m.ID, 0, 1_000_000, t0+1)
	placeBet(alice, m.ID, 1, 500_000, t0+2)
	st := m.stake(alice)
	if st.Total != 1_500_000 || len(m.Stakes) != 1 {
		t.Fatalf("stake %+v", st)
	}
	reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0+60)
	mustPanic(t, "market is reported", func() { placeBet(bob, m.ID, 0, 1_000_000, t0+61) })
}

func TestRelayerOnly(t *testing.T) {
	reset(t)
	mustPanic(t, "relayer only", func() { createGame(eve, "x", "live", "a", "b", 0, 0, t0) })
	g := newGame(t)
	mustPanic(t, "relayer only", func() {
		openMarket(eve, g.ID, 1, g.FEN, []string{"e2e4"}, []string{"e4"}, t0, 1)
	})
	mustPanic(t, "relayer only", func() { reportMove(eve, g.ID, 1, "e2e4", "e4", 0, t0) })
	mustPanic(t, "relayer only", func() { endGame(eve, g.ID, "1-0", t0) })
	// admin may act as relayer
	reportMove(admin, g.ID, 1, "e2e4", "e4", 0, t0)
}

func TestOpenMarketValidation(t *testing.T) {
	reset(t)
	g := newGame(t)
	fen := g.FEN
	mustPanic(t, "not legal", func() {
		openMarket(relay, g.ID, 1, fen, []string{"e2e5"}, []string{"e5"}, t0, 1)
	})
	mustPanic(t, "duplicate", func() {
		openMarket(relay, g.ID, 1, fen, []string{"e2e4", "e2e4"}, []string{"e4", "e4"}, t0, 1)
	})
	mustPanic(t, "1 to 3 candidates", func() {
		openMarket(relay, g.ID, 1, fen, []string{"e2e4", "d2d4", "g1f3", "c2c4"}, []string{"a", "b", "c", "d"}, t0, 1)
	})
	mustPanic(t, "1 to 3 candidates", func() { openMarket(relay, g.ID, 1, fen, nil, nil, t0, 1) })
	mustPanic(t, "does not match", func() {
		openMarket(relay, g.ID, 1, "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1", []string{"e7e5"}, []string{"e5"}, t0, 1)
	})
	mustPanic(t, "next ply", func() {
		openMarket(relay, g.ID, 2, fen, []string{"e2e4"}, []string{"e4"}, t0, 1)
	})
	open1(t, g)
	mustPanic(t, "already open", func() {
		openMarket(relay, g.ID, 1, fen, []string{"e2e4"}, []string{"e4"}, t0, 1)
	})
	// a game with the default start ply skips book moves
	g2 := getGame(createGame(relay, "G2", "live", "W", "B", 0, 0, t0))
	mustPanic(t, "markets start at ply 16", func() {
		openMarket(relay, g2.ID, 1, g2.FEN, []string{"e2e4"}, []string{"e4"}, t0, 1)
	})
}

func TestReportValidation(t *testing.T) {
	reset(t)
	g := newGame(t)
	mustPanic(t, "illegal move", func() { reportMove(relay, g.ID, 1, "e2e5", "e5", 0, t0) })
	mustPanic(t, "malformed", func() { reportMove(relay, g.ID, 1, "e4", "e4", 0, t0) })
	mustPanic(t, "expected ply 1", func() { reportMove(relay, g.ID, 2, "e2e4", "e4", 0, t0) })
	reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0)
	mustPanic(t, "expected ply 2", func() { reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0) }) // never double-report
	if g.Ply != 1 {
		t.Fatal("failed reports must not advance the game")
	}
}

func TestCheckmateEndsGame(t *testing.T) {
	reset(t)
	g := newGame(t)
	for i, mv := range []string{"f2f3", "e7e5", "g2g4", "d8h4"} {
		reportMove(relay, g.ID, i+1, mv, mv, 0, t0)
	}
	if g.Status != GameFinished || g.Result != "0-1" {
		t.Fatalf("status %s result %s", g.Status, g.Result)
	}
	mustPanic(t, "not live", func() {
		openMarket(relay, g.ID, 5, g.FEN, []string{"e1f2"}, []string{"Kf2"}, t0, 1)
	})
}

func TestEndGameVoidsOpenMarket(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	placeBet(alice, m.ID, 0, 1_000_000, t0+1)
	mustPanic(t, "result must be", func() { endGame(relay, g.ID, "2-0", t0+2) })
	endGame(relay, g.ID, "1-0", t0+2)
	if m.Status != StatusVoided || g.Status != GameFinished || g.OpenMarket != 0 {
		t.Fatal("open market must be voided when the game ends")
	}
	mustPanic(t, "already finished", func() { endGame(relay, g.ID, "1-0", t0+3) })
}

func TestDisputeUpheld(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	placeBet(alice, m.ID, 0, 1_000_000, t0+1) // e4
	placeBet(bob, m.ID, 1, 1_000_000, t0+1)   // d4
	reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0+60)
	mustPanic(t, "exactly", func() { openDispute(bob, m.ID, "d2d4", 5, t0+70) })
	mustPanic(t, "that is the reported move", func() { openDispute(bob, m.ID, "e2e4", 1_000_000, t0+70) })
	mustPanic(t, "malformed", func() { openDispute(bob, m.ID, "xx", 1_000_000, t0+70) })
	openDispute(bob, m.ID, "d2d4", 1_000_000, t0+70)
	mustPanic(t, "disputed", func() { resolveMarket(m.ID, t0+9999) })
	mustPanic(t, "admin only", func() { decideDispute(relay, m.ID, true, t0+80) })
	to, amt := decideDispute(admin, m.ID, true, t0+80)
	if to != bob || amt != 1_000_000 || m.Winner != 1 {
		t.Fatalf("refund %s %d winner %d", to, amt, m.Winner)
	}
	resolveMarket(m.ID, t0+80) // resolvable immediately after the decision
	if m.stake(bob).Payout != 2_000_000 {
		t.Fatal("upheld dispute must pay the disputed move's backers")
	}
}

func TestDisputeRejectedAndWindow(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	placeBet(alice, m.ID, 0, 1_000_000, t0+5) // disputes need something at stake
	reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0+60)
	mustPanic(t, "window closed", func() { openDispute(eve, m.ID, "d2d4", 1_000_000, t0+660) })
	openDispute(eve, m.ID, "d2d4", 1_000_000, t0+100)
	_, amt := decideDispute(admin, m.ID, false, t0+200)
	if amt != 0 || forfeitedBonds != 1_000_000 || m.Winner != 0 {
		t.Fatal("rejected dispute forfeits the bond and keeps the report")
	}
	// the decision closes the window: one dispute per market
	mustPanic(t, "window closed", func() { openDispute(eve, m.ID, "c2c4", 1_000_000, t0+200) })
	resolveMarket(m.ID, t0+200)
	mustPanic(t, "only a reported market", func() { openDispute(eve, m.ID, "c2c4", 1_000_000, t0+200) })
}

func TestDustConservation(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	placeBet(alice, m.ID, 0, 100_000, t0+1)
	placeBet(bob, m.ID, 0, 100_000, t0+1)
	placeBet(carol, m.ID, 0, 100_000, t0+1)
	placeBet(eve, m.ID, 1, 100_001, t0+1)
	reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0+60)
	resolveMarket(m.ID, t0+660)
	// 400001 shared by three equal stakes: 133333 each, dust 2
	if m.stake(alice).Payout != 133_333 || m.Dust != 2 || totalDust != 2 {
		t.Fatalf("payout %d dust %d total %d", m.stake(alice).Payout, m.Dust, totalDust)
	}
	if m.Distributed+m.Dust != m.book().Total() {
		t.Fatal("payouts + dust must equal the pool")
	}
}

func TestBettorCap(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	for i := 0; i < MaxBettorsPerMarket; i++ {
		placeBet(testutils.TestAddress("b"+itoa(i)), m.ID, i%4, 100_000, t0+1)
	}
	mustPanic(t, "market is full", func() { placeBet(alice, m.ID, 0, 100_000, t0+1) })
	placeBet(testutils.TestAddress("b0"), m.ID, 1, 100_000, t0+1) // existing bettors may add
	reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0+60)
	resolveMarket(m.ID, t0+660) // bounded settlement loop
}

func TestAdminControls(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	mustPanic(t, "admin only", func() { setPaused(relay, true, t0) })
	setPaused(admin, true, t0)
	mustPanic(t, "paused", func() { placeBet(alice, m.ID, 0, 1_000_000, t0+1) })
	mustPanic(t, "paused", func() { createGame(relay, "x", "live", "a", "b", 0, 0, t0) })
	setPaused(admin, false, t0)
	placeBet(alice, m.ID, 0, 1_000_000, t0+1)

	mustPanic(t, "admin only", func() { setParams(relay, params, t0) })
	bad := params
	bad.MinBet = 0
	mustPanic(t, "min bet", func() { setParams(admin, bad, t0) })
	p := params
	p.BetWindowSec = 30
	setParams(admin, p, t0)
	if params.BetWindowSec != 30 {
		t.Fatal("params not applied")
	}

	mustPanic(t, "admin only", func() { adminVoidMarket(relay, m.ID, "x", t0) })
	adminVoidMarket(admin, m.ID, "test", t0+2)
	if m.Status != StatusVoided || g.OpenMarket != 0 || claim(alice, m.ID) != 1_000_000 {
		t.Fatal("admin void must refund")
	}

	setName(alice, "Alice [the] <great>")
	if getPlayer(alice).Name != "Alice the great" {
		t.Fatalf("name %q", getPlayer(alice).Name)
	}
	if !strings.Contains(renderAudit(), "SetPaused true") {
		t.Fatal("privileged actions must be in the audit log")
	}
}

func TestRenderAndJSON(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	placeBet(alice, m.ID, 0, 1_000_000, t0+1)
	placeBet(dave, m.ID, 1, 2_000_000, t0+1)
	for _, path := range []string{"", "game/1", "market/1", "leaderboard", "audit", "game/99", "nope/x"} {
		out := Render(path)
		if out == "" {
			t.Fatalf("empty render for %q", path)
		}
	}
	if !strings.Contains(Render("game/1"), "data:image/svg+xml;base64,") {
		t.Fatal("game page must include the SVG board")
	}
	if !strings.Contains(Render("market/1"), short(dave.String())) {
		t.Fatal("market page must list bettors")
	}
	if realmLink != "/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz" || !strings.Contains(Render(""), "]("+realmLink+":leaderboard)") {
		t.Fatalf("realm link %q must come from the package path", realmLink)
	}
	if !strings.Contains(Render("nope"), "Not found") {
		t.Fatal("unknown path")
	}
	js := MarketJSON(m.ID)
	for _, want := range []string{`"id":1`, `"san":"Other"`, `"total":3000000`, `"payout":0`} {
		if !strings.Contains(js, want) {
			t.Fatalf("MarketJSON missing %s: %s", want, js)
		}
	}
	if !strings.Contains(GameJSON(g.ID), `"openMarket":1`) || !strings.Contains(GamesJSON(5), `"label":"Test game"`) {
		t.Fatal("game json")
	}
	if !strings.Contains(ParamsJSON(), `"relayer":"`+relay.String()+`"`) {
		t.Fatal("params json")
	}
	reportMove(relay, g.ID, 1, "d2d4", "d4", 0, t0+60)
	resolveMarket(m.ID, t0+660)
	if ClaimableJSON(dave.String()) != `[{"market":1,"amount":3000000}]` {
		t.Fatalf("claimable: %s", ClaimableJSON(dave.String()))
	}
	if !strings.Contains(LeaderboardJSON(), `"pnl":1000000`) || strings.Contains(LeaderboardJSON(), "agent") {
		t.Fatalf("leaderboard: %s", LeaderboardJSON())
	}
	// A people-only market: no bots, no house, nothing framed as humans vs machines.
	for _, path := range []string{"", "leaderboard", "market/1"} {
		out := Render(path)
		for _, bad := range []string{"Machines", "machines", "🤖", "agent"} {
			if strings.Contains(out, bad) {
				t.Fatalf("%q mentions %q", path, bad)
			}
		}
	}
}

func TestHelpers(t *testing.T) {
	if gnot(1_500_000) != "1.5 GNOT" || gnot(-100_000) != "-0.1 GNOT" || gnot(7) != "0.000007 GNOT" || gnot(0) != "0 GNOT" {
		t.Fatal("gnot formatting")
	}
	if moveLabel(1) != "1." || moveLabel(2) != "1..." || moveLabel(33) != "17." {
		t.Fatal("move labels")
	}
	if clean("  a|b`c[d]\ne  ", 100) != "abcd e" {
		t.Fatalf("clean: %q", clean("  a|b`c[d]\ne  ", 100))
	}
}

func TestPayoutPaysEveryoneOnce(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	placeBet(alice, m.ID, 0, 3_000_000, t0+5) // e4, wins
	placeBet(bob, m.ID, 1, 1_000_000, t0+6)   // d4, loses
	placeBet(dave, m.ID, 0, 1_000_000, t0+7)  // e4, wins
	mustPanic(t, "not settled", func() { payout(m.ID, 0) })
	reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0+61)
	resolveMarket(m.ID, t0+61+600)
	if !m.unpaid() {
		t.Fatal("resolved market with winners should be unpaid")
	}

	// Dave claims by hand first; Payout must skip him.
	if got := claim(dave, m.ID); got != 1_250_000 {
		t.Fatalf("dave claim %d", got)
	}
	ps := payout(m.ID, 1) // batch of one: alice, bob (lost) is skipped
	if len(ps) != 1 || ps[0].To != alice || ps[0].Amount != 3_750_000 {
		t.Fatalf("payments %+v", ps)
	}
	if m.unpaid() || m.Paid != m.Distributed {
		t.Fatalf("paid %d distributed %d", m.Paid, m.Distributed)
	}
	if ps := payout(m.ID, 0); len(ps) != 0 {
		t.Fatalf("second payout paid again: %+v", ps)
	}
	mustPanic(t, "already claimed", func() { claim(alice, m.ID) })
	if !strings.Contains(UnpaidJSON(), "[]") {
		t.Fatalf("UnpaidJSON %s", UnpaidJSON())
	}
}

func TestPayoutBatchesAndRefunds(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	placeBet(alice, m.ID, 0, 1_000_000, t0+5)
	placeBet(bob, m.ID, 1, 2_000_000, t0+6)
	placeBet(carol, m.ID, 2, 3_000_000, t0+7)
	reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0+10) // before close: voided, all refunded
	if m.Status != StatusVoided {
		t.Fatalf("status %s", m.Status)
	}
	if UnpaidJSON() != "["+itoa(m.ID)+"]" {
		t.Fatalf("UnpaidJSON %s", UnpaidJSON())
	}
	a, b := payout(m.ID, 2), payout(m.ID, 2)
	if len(a) != 2 || len(b) != 1 || b[0].To != carol || b[0].Amount != 3_000_000 {
		t.Fatalf("batches %+v %+v", a, b)
	}
	if m.unpaid() {
		t.Fatal("still unpaid")
	}
}

func TestReplayBetsSwitch(t *testing.T) {
	reset(t)
	g := newGame(t) // a replay
	m := open1(t, g)
	mustPanic(t, "admin", func() { setReplayBets(alice, false, t0) })
	setReplayBets(admin, false, t0)
	mustPanic(t, "watch-only", func() { placeBet(alice, m.ID, 0, 1_000_000, t0+5) })
	if !strings.Contains(ParamsJSON(), `"replayBets":false`) {
		t.Fatal(ParamsJSON())
	}
	live := getGame(createGame(relay, "Live game", "live", "W", "B", 1, 0, t0))
	lm := open1(t, live)
	placeBet(alice, lm.ID, 0, 1_000_000, t0+5) // live games still take bets
	setReplayBets(admin, true, t0)
	placeBet(alice, m.ID, 0, 1_000_000, t0+5)
}

// v5 storage rules: markets nobody bets on live only in their game's two
// slots; saved markets are deleted by the relayer once settled and paid.
func TestEmptyMarketsAreNotSaved(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	if m.Saved || saved.Size() != 0 || g.Cur != m {
		t.Fatal("an open market without bets must stay in the game slot")
	}
	reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0+61)
	// settled at once, so there is no dispute window to use
	mustPanic(t, "only a reported market", func() { openDispute(alice, m.ID, "d2d4", params.DisputeBond, t0+62) })
	if m.Status != StatusResolved || !m.Final || g.HistN != 1 {
		t.Fatalf("empty market after report: status %s final %v hist %d", m.Status, m.Final, g.HistN)
	}
	h := g.history()[0]
	if h.ID != m.ID || h.Ply != 1 || h.SAN != "e4" || h.Winner != 0 || h.Bettors != 0 || len(h.Outs) != 0 {
		t.Fatalf("history entry %+v", h)
	}
	if !strings.Contains(ResolvableJSON(), "[]") || !strings.Contains(UnpaidJSON(), "[]") {
		t.Fatal("empty markets need no resolve or payout")
	}
	// The next two markets push it out of the slots; then it is history only.
	m2 := getMarket(openMarket(relay, g.ID, 2, g.FEN, []string{"e7e5"}, []string{"e5"}, t0+70, 11))
	if g.Prev != m || g.Cur != m2 || getMarket(m.ID) != m {
		t.Fatal("previous market should still be found in the Prev slot")
	}
	reportMove(relay, g.ID, 2, "e7e5", "e5", 0, t0+140)
	openMarket(relay, g.ID, 3, g.FEN, []string{"g1f3"}, []string{"Nf3"}, t0+150, 12)
	mustPanic(t, "kept as game history", func() { getMarket(m.ID) })
	if hasMarket(m.ID) || !strings.Contains(HistoryJSON(g.ID), `"reportedSan":"e4"`) {
		t.Fatal(HistoryJSON(g.ID))
	}
}

func TestSettledMarketsArePrunedByRelayerOnly(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	placeBet(alice, m.ID, 0, 3_000_000, t0+5)
	placeBet(bob, m.ID, 1, 1_000_000, t0+6)
	if !m.Saved || saved.Size() != 1 || len(g.Saved) != 1 {
		t.Fatal("a market with bets must be saved")
	}
	reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0+61)
	if m.Final || g.HistN != 0 {
		t.Fatal("a market with bets is final only once resolved")
	}
	mustPanic(t, "relayer only", func() { pruneSettled(alice, 5) })
	resolveMarket(m.ID, t0+61+600)
	if !m.Final || g.HistN != 1 {
		t.Fatal("resolved market must be in the history")
	}
	h := g.history()[0]
	if h.Bettors != 2 || len(h.Outs) != 4 || h.Pools[0] != 3_000_000 || h.Pools[1] != 1_000_000 || h.total() != 4_000_000 {
		t.Fatalf("history entry %+v", h)
	}
	if n := pruneSettled(relay, 5); n != 0 {
		t.Fatal("must not delete a market that still owes a payout")
	}
	payout(m.ID, 0)
	// Opening two more markets moves it out of the slots; the relayer's
	// OpenMarket also prunes, so it is gone from the saved tree.
	openMarket(relay, g.ID, 2, g.FEN, []string{"e7e5"}, []string{"e5"}, t0+700, 11)
	if saved.Size() != 0 || len(g.Saved) != 0 {
		t.Fatalf("paid market should be pruned: saved %d, game %v", saved.Size(), g.Saved)
	}
	if getPlayer(alice).PnL != 1_000_000 || getPlayer(bob).PnL != -1_000_000 {
		t.Fatal("leaderboard must survive pruning")
	}
	if g.Prev != m || getMarket(m.ID) != m {
		t.Fatal("pruned market is still readable while in a slot")
	}
}

func TestVoidedMarketsGoToHistory(t *testing.T) {
	reset(t)
	g := newGame(t)
	m := open1(t, g)
	placeBet(alice, m.ID, 0, 1_000_000, t0+5)
	reportMove(relay, g.ID, 1, "e2e4", "e4", 0, t0+10) // too early: voided
	if m.Status != StatusVoided || !m.Final || !g.history()[0].Voided || !g.history()[0].Refund {
		t.Fatalf("voided market history %+v", g.history())
	}
	payout(m.ID, 0)
	if pruneSettled(relay, 5) != 1 || saved.Size() != 0 {
		t.Fatal("refunded voided market should be prunable")
	}
}
