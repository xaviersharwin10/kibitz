// Bets must come straight from a wallet: an intermediate realm could
// otherwise reuse the caller's send envelope.

// PKGPATH: gno.land/r/demo/main

package main

import (
	"gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz"
)

func main(cur realm) {
	// no SetRealm: the caller is the code realm gno.land/r/demo/main
	kibitz.Bet(cross(cur), 1, 0)
}

// Error:
// kibitz: call this directly from a wallet
