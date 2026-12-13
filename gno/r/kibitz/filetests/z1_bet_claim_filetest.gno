// End-to-end through the real entry points: coins attached to Bet, the
// betting window measured in block time, and Claim paying out via the banker.

// PKGPATH: gno.land/r/demo/main

package main

import (
	"chain"
	"chain/banker"
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz"
)

const startFEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

func main(cur realm) {
	// the deployer (origin caller at realm init) administers the realm
	js := kibitz.ParamsJSON()
	admin := address(strings.SplitN(strings.SplitN(js, `"admin":"`, 2)[1], `"`, 2)[0])
	alice := testutils.TestAddress("alice")
	bob := testutils.TestAddress("bob")
	realmAddr := chain.PackageAddress("gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz")
	bank := banker.NewReadonlyBanker()

	testing.SetRealm(testing.NewUserRealm(admin))
	kibitz.SetParams(cross(cur), 10, 0, 100000, 10000000, 1000000, 1, 0) // 10s window, no dispute delay
	gid := kibitz.CreateGame(cross(cur), "Filetest", "replay", "W", "B", 1, 0)
	mid := kibitz.OpenMarket(cross(cur), gid, 1, startFEN, "e2e4,d2d4", "e4,d4")

	// (inlined: testing.SetRealm inside a closure does not change the
	// identity that cross(cur) carries in filetests)
	testing.SetRealm(testing.NewUserRealm(alice))
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 3000000}})
	testing.IssueCoins(realmAddr, chain.Coins{{Denom: "ugnot", Amount: 3000000}}) // bank credits the realm
	kibitz.Bet(cross(cur), mid, 0) // e4

	testing.SetRealm(testing.NewUserRealm(bob))
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 1000000}})
	testing.IssueCoins(realmAddr, chain.Coins{{Denom: "ugnot", Amount: 1000000}})
	kibitz.Bet(cross(cur), mid, 1) // d4
	testing.SetOriginSend(nil)
	println("realm holds:", bank.GetCoins(realmAddr))

	testing.SkipHeights(3) // 15s of block time: betting window over
	testing.SetRealm(testing.NewUserRealm(admin))
	kibitz.ReportMove(cross(cur), gid, 1, "e2e4", "e4", 0)
	kibitz.Resolve(cross(cur), mid)

	testing.SetRealm(testing.NewUserRealm(alice))
	paid := kibitz.Claim(cross(cur), mid)
	println("alice claimed:", paid)
	println("alice balance:", bank.GetCoins(alice))
	println("realm holds:", bank.GetCoins(realmAddr))
}

// Output:
// realm holds: 4000000ugnot
// alice claimed: 4000000
// alice balance: 4000000ugnot
// realm holds:
