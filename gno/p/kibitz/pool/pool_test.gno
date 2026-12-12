package pool

import (
	"testing"
)

func mustNew(t *testing.T, n int, fee int64) *Pool {
	t.Helper()
	p, err := New(n, fee)
	if err != nil {
		t.Fatalf("New(%d, %d): %v", n, fee, err)
	}
	return p
}

func mustAdd(t *testing.T, p *Pool, o int, amt int64) {
	t.Helper()
	if err := p.Add(o, amt); err != nil {
		t.Fatalf("Add(%d, %d): %v", o, amt, err)
	}
}

func mustPayout(t *testing.T, s Settlement, stake int64) int64 {
	t.Helper()
	v, err := s.Payout(stake)
	if err != nil {
		t.Fatalf("Payout(%d): %v", stake, err)
	}
	return v
}

func TestNewValidation(t *testing.T) {
	for _, n := range []int{-1, 0, 1, MaxOutcomes + 1} {
		if _, err := New(n, 0); err != ErrOutcomes {
			t.Errorf("New(%d): want ErrOutcomes, got %v", n, err)
		}
	}
	for _, f := range []int64{-1, BpsDenominator + 1} {
		if _, err := New(2, f); err != ErrFee {
			t.Errorf("New(2, fee %d): want ErrFee, got %v", f, err)
		}
	}
	if _, err := New(MaxOutcomes, BpsDenominator); err != nil {
		t.Errorf("max params rejected: %v", err)
	}
}

func TestAddValidation(t *testing.T) {
	p := mustNew(t, 4, 0)
	if err := p.Add(-1, 10); err != ErrOutcome {
		t.Errorf("negative outcome: %v", err)
	}
	if err := p.Add(4, 10); err != ErrOutcome {
		t.Errorf("outcome past end: %v", err)
	}
	if err := p.Add(0, 0); err != ErrAmount {
		t.Errorf("zero amount: %v", err)
	}
	if err := p.Add(0, -5); err != ErrAmount {
		t.Errorf("negative amount: %v", err)
	}
	if p.Total() != 0 {
		t.Errorf("failed adds changed total: %d", p.Total())
	}
}

func TestAddOverflow(t *testing.T) {
	p := mustNew(t, 2, 0)
	mustAdd(t, p, 0, maxInt64-10)
	if err := p.Add(1, 11); err != ErrOverflow {
		t.Fatalf("want ErrOverflow, got %v", err)
	}
	mustAdd(t, p, 1, 10) // exactly fits
	if p.Total() != maxInt64 {
		t.Fatalf("total %d", p.Total())
	}
}

func TestSingleBettor(t *testing.T) {
	p := mustNew(t, 4, 0)
	mustAdd(t, p, 2, 1_000_000)
	s, err := p.Settle(2)
	if err != nil {
		t.Fatal(err)
	}
	if s.Refund {
		t.Fatal("unexpected refund")
	}
	if got := mustPayout(t, s, 1_000_000); got != 1_000_000 {
		t.Fatalf("single bettor should get stake back, got %d", got)
	}
	if s.Dust(1_000_000) != 0 {
		t.Fatalf("dust %d", s.Dust(1_000_000))
	}
}

func TestProRata(t *testing.T) {
	// 3 on A, 1 on B, 6 on C. A wins: pool 10 shared 3:... only A's backers.
	p := mustNew(t, 3, 0)
	mustAdd(t, p, 0, 300) // alice on A
	mustAdd(t, p, 0, 100) // bob on A
	mustAdd(t, p, 1, 100)
	mustAdd(t, p, 2, 500)
	s, _ := p.Settle(0)
	a := mustPayout(t, s, 300)
	b := mustPayout(t, s, 100)
	if a != 750 || b != 250 {
		t.Fatalf("want 750/250, got %d/%d", a, b)
	}
	if s.Dust(a+b) != 0 {
		t.Fatalf("dust %d", s.Dust(a+b))
	}
}

func TestAllOnOneOutcome(t *testing.T) {
	p := mustNew(t, 4, 0)
	mustAdd(t, p, 1, 7)
	mustAdd(t, p, 1, 13)
	// winner is the only backed outcome: everyone gets their stake back
	s, _ := p.Settle(1)
	if mustPayout(t, s, 7) != 7 || mustPayout(t, s, 13) != 13 {
		t.Fatal("all-on-winner should return stakes")
	}
	// a different outcome wins: nobody backed it -> refund mode
	s, _ = p.Settle(3)
	if !s.Refund || s.Fee != 0 || s.Distributable != 20 {
		t.Fatalf("want refund of 20, got %+v", s)
	}
	if mustPayout(t, s, 7) != 7 {
		t.Fatal("refund must return stake")
	}
}

func TestNobodyOnWinnerRefunds(t *testing.T) {
	p := mustNew(t, 4, 500) // fee must not apply on refunds
	mustAdd(t, p, 0, 100)
	mustAdd(t, p, 1, 200)
	s, _ := p.Settle(3)
	if !s.Refund {
		t.Fatal("expected refund")
	}
	if s.Fee != 0 {
		t.Fatalf("fee on refund: %d", s.Fee)
	}
	if mustPayout(t, s, 100)+mustPayout(t, s, 200) != p.Total() {
		t.Fatal("refunds must sum to the pool")
	}
}

func TestDustConservation(t *testing.T) {
	// Three winners with stakes that do not divide the pool evenly.
	p := mustNew(t, 2, 0)
	winners := []int64{1, 1, 1}
	for _, w := range winners {
		mustAdd(t, p, 0, w)
	}
	mustAdd(t, p, 1, 7) // losers: pool = 10
	s, _ := p.Settle(0)
	var paid int64
	for _, w := range winners {
		paid += mustPayout(t, s, w) // floor(1*10/3) = 3 each
	}
	if paid != 9 {
		t.Fatalf("paid %d", paid)
	}
	dust := s.Dust(paid)
	if dust != 1 {
		t.Fatalf("dust %d", dust)
	}
	if paid+dust+s.Fee != p.Total() {
		t.Fatal("payouts + dust + fee must equal the pool")
	}
	if dust >= int64(len(winners)) {
		t.Fatal("dust must be smaller than the number of winners")
	}
}

func TestDustConservationMany(t *testing.T) {
	// Deterministic pseudo-random stakes; check conservation for every winner.
	p := mustNew(t, 4, 0)
	type bet struct {
		o   int
		amt int64
	}
	var bets []bet
	x := uint64(88172645463325252)
	for i := 0; i < 60; i++ {
		x ^= x << 13
		x ^= x >> 7
		x ^= x << 17
		b := bet{int(x % 4), int64(x%999_983) + 1}
		bets = append(bets, b)
		mustAdd(t, p, b.o, b.amt)
	}
	for w := 0; w < 4; w++ {
		s, _ := p.Settle(w)
		var paid int64
		winners := 0
		for _, b := range bets {
			if b.o == w {
				paid += mustPayout(t, s, b.amt)
				winners++
			}
		}
		if s.Refund {
			continue
		}
		d := s.Dust(paid)
		if d < 0 || d >= int64(winners) {
			t.Fatalf("winner %d: dust %d with %d winners", w, d, winners)
		}
		if paid+d+s.Fee != p.Total() {
			t.Fatalf("winner %d: conservation broken", w)
		}
	}
}

func TestFee(t *testing.T) {
	p := mustNew(t, 2, 250) // 2.5%
	mustAdd(t, p, 0, 1000)
	mustAdd(t, p, 1, 1000)
	s, _ := p.Settle(0)
	if s.Fee != 50 || s.Distributable != 1950 {
		t.Fatalf("fee %d distributable %d", s.Fee, s.Distributable)
	}
	if got := mustPayout(t, s, 1000); got != 1950 {
		t.Fatalf("payout %d", got)
	}
}

func TestMaxValues(t *testing.T) {
	// Product stake*distributable is ~2^126: must not overflow.
	p := mustNew(t, 2, 0)
	big := maxInt64 / 2
	mustAdd(t, p, 0, big)
	mustAdd(t, p, 1, big)
	s, _ := p.Settle(0)
	if got := mustPayout(t, s, big); got != 2*big {
		t.Fatalf("payout %d want %d", got, 2*big)
	}
	// Partial stakes of a huge pool.
	if got := mustPayout(t, s, big/3); got != mulDiv(big/3, 2*big, big) {
		t.Fatalf("partial payout %d", got)
	}
}

func TestPayoutValidation(t *testing.T) {
	p := mustNew(t, 2, 0)
	mustAdd(t, p, 0, 10)
	mustAdd(t, p, 1, 10)
	s, _ := p.Settle(0)
	if _, err := s.Payout(11); err != ErrStake {
		t.Errorf("stake above winning stake: %v", err)
	}
	if _, err := s.Payout(-1); err != ErrStake {
		t.Errorf("negative stake: %v", err)
	}
	if _, err := p.Settle(2); err != ErrOutcome {
		t.Errorf("settle invalid outcome: %v", err)
	}
}

func TestShareBps(t *testing.T) {
	p := mustNew(t, 4, 0)
	if p.ShareBps(0) != 0 {
		t.Fatal("empty pool share must be 0")
	}
	mustAdd(t, p, 0, 1)
	mustAdd(t, p, 1, 2)
	if p.ShareBps(0) != 3333 || p.ShareBps(1) != 6666 || p.ShareBps(3) != 0 {
		t.Fatalf("shares %d %d %d", p.ShareBps(0), p.ShareBps(1), p.ShareBps(3))
	}
	if p.ShareBps(-1) != 0 || p.ShareBps(9) != 0 {
		t.Fatal("invalid outcome share must be 0")
	}
}
