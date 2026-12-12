// Kibitz test (new file, not part of the original GnoChess source).

package chess

import (
	"strings"
	"testing"
)

func play(t *testing.T, p Position, moves string) Position {
	t.Helper()
	for _, m := range strings.Fields(moves) {
		np, err := p.PlayUCI(m)
		if err != nil {
			t.Fatalf("move %s: %v (fen %s)", m, err, p.EncodeFEN())
		}
		p = np
	}
	return p
}

func TestParseUCI(t *testing.T) {
	for _, bad := range []string{"", "e2", "e2e", "e2e4qq", "i2e4", "e9e4", "e2e4k", "E2E4", "e2e4 "} {
		if _, err := ParseUCI(bad); err != ErrBadUCI {
			t.Errorf("ParseUCI(%q): want ErrBadUCI, got %v", bad, err)
		}
	}
	m, err := ParseUCI("e7e8n")
	if err != nil || m.Promotion != PieceKnight || m.String() != "e7e8n" {
		t.Fatalf("ParseUCI(e7e8n) = %v, %v", m, err)
	}
}

func TestPlayUCIIllegal(t *testing.T) {
	p := NewPosition()
	for _, bad := range []string{"e2e5", "e7e5", "g1g3", "e1g1", "a1a3", "d1h5"} {
		if _, err := p.PlayUCI(bad); err != ErrIllegalMove {
			t.Errorf("%s from start: want ErrIllegalMove, got %v", bad, err)
		}
	}
	if !p.IsLegalUCI("g1f3") || p.IsLegalUCI("g1g3") {
		t.Fatal("IsLegalUCI disagrees with PlayUCI")
	}
}

func TestPromotion(t *testing.T) {
	// White pawn marches to b7 and captures on a8 with promotion.
	p := play(t, NewPosition(), "b2b4 h7h6 b4b5 h6h5 b5b6 h5h4 b6c7 h4h3")
	if p.IsLegalUCI("c7b8") {
		t.Fatal("promotion without a piece must be rejected (no implicit queening)")
	}
	for _, promo := range []string{"q", "r", "b", "n"} {
		np, err := p.PlayUCI("c7b8" + promo)
		if err != nil {
			t.Fatalf("c7b8%s: %v", promo, err)
		}
		want := map[string]string{"q": "Q", "r": "R", "b": "B", "n": "N"}[promo]
		if !strings.HasPrefix(np.EncodeFEN(), "r"+want) {
			t.Fatalf("c7b8%s gave %s", promo, np.EncodeFEN())
		}
	}
}

func TestEnPassant(t *testing.T) {
	p := play(t, NewPosition(), "e2e4 a7a6 e4e5 d7d5")
	np, err := p.PlayUCI("e5d6")
	if err != nil {
		t.Fatalf("en passant: %v", err)
	}
	if got := FENKey(np.EncodeFEN()); got != "rnbqkbnr/1pp1pppp/p2P4/8/8/8/PPPP1PPP/RNBQKBNR b KQkq" {
		t.Fatalf("after e.p.: %s", got)
	}
	// The right expires after one move.
	p = play(t, p, "g1f3 g8f6")
	if p.IsLegalUCI("e5d6") {
		t.Fatal("stale en passant accepted")
	}
}

func TestCastling(t *testing.T) {
	p := play(t, NewPosition(), "e2e4 e7e5 g1f3 b8c6 f1c4 g8f6")
	np, err := p.PlayUCI("e1g1")
	if err != nil {
		t.Fatalf("O-O: %v", err)
	}
	if got := FENKey(np.EncodeFEN()); got != "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 b kq" {
		t.Fatalf("after O-O: %s", got)
	}
	// Castling out of check is illegal.
	p = play(t, NewPosition(), "e2e4 e7e5 g1f3 d7d6 f1c4 c8g4 d2d3 f8e7 c4f7")
	if p.IsLegalUCI("e8g8") {
		t.Fatal("castled out of check")
	}
}

func TestCheckmateDetection(t *testing.T) {
	p := play(t, NewPosition(), "f2f3 e7e5 g2g4 d8h4")
	if p.IsFinished() != Checkmate {
		t.Fatalf("fool's mate not detected: %d", p.IsFinished())
	}
}

func TestFENKey(t *testing.T) {
	a := "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1"
	b := "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
	if FENKey(a) != FENKey(b) {
		t.Fatal("FENKey must ignore the en passant field")
	}
	if FENKey(NewPosition().EncodeFEN()) != "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq" {
		t.Fatalf("start key: %s", FENKey(NewPosition().EncodeFEN()))
	}
}
