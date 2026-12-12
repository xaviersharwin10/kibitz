// Kibitz test (new file, not part of the original GnoChess source).

package chess

import (
	"strings"
	"testing"
)

// TestWCCGames replays every move of the captured WCC 2026 games through the
// engine and checks each resulting position against chess.js.
func TestWCCGames(t *testing.T) {
	total := 0
	for _, g := range wccGames {
		p := NewPosition()
		moves := strings.Fields(g.moves)
		if len(moves) != len(g.fens) {
			t.Fatalf("%s: %d moves but %d fens", g.name, len(moves), len(g.fens))
		}
		for i, uci := range moves {
			np, err := p.PlayUCI(uci)
			if err != nil {
				t.Fatalf("%s ply %d %s: %v", g.name, i+1, uci, err)
			}
			p = np
			if got, want := FENKey(p.EncodeFEN()), FENKey(g.fens[i]); got != want {
				t.Fatalf("%s ply %d %s:\n got  %s\n want %s", g.name, i+1, uci, got, want)
			}
			total++
		}
		// Every game ended by resignation or agreement, never on the board.
		if o := p.IsFinished(); o == Checkmate || o == Stalemate {
			t.Errorf("%s: unexpected terminal outcome %d", g.name, o)
		}
	}
	if total < 900 {
		t.Fatalf("only %d plies checked", total)
	}
}
