// Coins attached to a call that does not take payment must revert the tx,
// instead of being locked in the realm.

// PKGPATH: gno.land/r/demo/main

package main

import (
	"chain"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz"
)

func main(cur realm) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("alice")))
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 5}})
	kibitz.SetName(cross(cur), "alice")
}

// Error:
// kibitz: this call does not take coins
