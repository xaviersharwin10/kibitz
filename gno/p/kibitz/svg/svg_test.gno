package svg

import (
	"encoding/base64"
	"strings"
	"testing"
)

const startFEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

func TestBoardStartPosition(t *testing.T) {
	s := Board(startFEN, "", 40)
	if !strings.HasPrefix(s, `<svg xmlns="http://www.w3.org/2000/svg" width="333" height="333"`) || !strings.HasSuffix(s, "</svg>") {
		t.Fatalf("bad svg envelope: %.120s", s)
	}
	if n := strings.Count(s, "︎</text>"); n != 32 {
		t.Fatalf("want 32 pieces, got %d", n)
	}
	if n := strings.Count(s, `fill="#fff" stroke`); n != 16 {
		t.Fatalf("want 16 white pieces, got %d", n)
	}
	if n := strings.Count(s, `fill="`+darkSq+`"`); n != 32 {
		t.Fatalf("want 32 dark squares, got %d", n)
	}
	// a1 (dark, bottom-left) holds a white rook at x=13+20, y=7*40+20.
	if !strings.Contains(s, `<text x="33" y="300" font-size="32" text-anchor="middle" dominant-baseline="central" fill="#fff" stroke="#111" stroke-width="1.00">`+"♜") {
		t.Fatal("white rook not on a1")
	}
	// e8 holds the black king.
	if !strings.Contains(s, `<text x="193" y="20" font-size="32" text-anchor="middle" dominant-baseline="central" fill="#111">`+"♚") {
		t.Fatal("black king not on e8")
	}
}

func TestBoardLastMoveHighlight(t *testing.T) {
	fen := "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1"
	s := Board(fen, "e2e4", 40)
	// e2 is a light square, e4 a light square too: (rank+file)%2 = (1+4)%2 = 1 -> light, (3+4)%2 -> light
	if n := strings.Count(s, lastLight); n != 2 {
		t.Fatalf("want 2 highlighted squares, got %d", n)
	}
	if strings.Count(s, "︎</text>") != 32 {
		t.Fatal("piece count")
	}
}

func TestBoardInvalidFENIsEmpty(t *testing.T) {
	for _, bad := range []string{"", "8/8/8", "rnbqkbnr/pppppppp/9/8/8/8/PPPPPPPP/RNBQKBNR w", "xxxxxxxx/8/8/8/8/8/8/8"} {
		s := Board(bad, "zz", 40)
		if strings.Contains(s, "︎</text>") || !strings.HasSuffix(s, "</svg>") {
			t.Fatalf("%q: want empty board", bad)
		}
	}
}

func TestBarsSnapshot(t *testing.T) {
	got := Bars([]Bar{
		{Label: "Nf3", Bps: 5000, Caption: "50.0% · 1 GNOT", Highlight: true},
		{Label: "<b>", Bps: 20000, Caption: "x&y"},
	}, 300)
	want := `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="64" viewBox="0 0 300 64" font-family="` + fontStack + `" font-size="14">` +
		`<text x="4" y="17" dominant-baseline="central" font-weight="bold" fill="#222">Nf3</text>` +
		`<rect x="70" y="7" width="80" height="20" rx="4" fill="#e4e4e4"/>` +
		`<rect x="70" y="7" width="40" height="20" rx="4" fill="#3fa34d"/>` +
		`<text x="158" y="17" dominant-baseline="central" fill="#222">50.0% · 1 GNOT</text>` +
		`<text x="4" y="47" dominant-baseline="central" font-weight="bold" fill="#222">&lt;b&gt;</text>` +
		`<rect x="70" y="37" width="80" height="20" rx="4" fill="#e4e4e4"/>` +
		`<rect x="70" y="37" width="80" height="20" rx="4" fill="#7a9cc6"/>` +
		`<text x="158" y="47" dominant-baseline="central" fill="#222">x&amp;y</text>` +
		`</svg>`
	if got != want {
		t.Fatalf("snapshot mismatch:\n got  %s\n want %s", got, want)
	}
}

func TestImage(t *testing.T) {
	img := Image("board [x]", "<svg></svg>")
	if !strings.HasPrefix(img, "![board (x)](data:image/svg+xml;base64,") {
		t.Fatalf("bad image: %s", img)
	}
	enc := strings.TrimSuffix(strings.TrimPrefix(img, "![board (x)](data:image/svg+xml;base64,"), ")")
	dec, err := base64.StdEncoding.DecodeString(enc)
	if err != nil || string(dec) != "<svg></svg>" {
		t.Fatalf("roundtrip: %q %v", dec, err)
	}
}

func TestEscapeAndDecimal(t *testing.T) {
	if Escape(`<a href="x">'&'</a>`) != "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;" {
		t.Fatal(Escape(`<a href="x">'&'</a>`))
	}
	if decimal2(5) != "0.05" || decimal2(113) != "1.13" || decimal2(200) != "2.00" {
		t.Fatal("decimal2")
	}
}
