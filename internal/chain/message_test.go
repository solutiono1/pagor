package chain

import (
	"strings"
	"testing"
)

// The signatures below were made by the browser wallet code
// (wallet/private-pay.js, key 07 repeated), so this also proves the two
// implementations agree.
func TestVerifyMessageAgainstBrowserWallet(t *testing.T) {
	const address = "bitcoincash:qz3udv0wffyanu408vuq9968gna6jfqkfgvmw4xv9k"
	const message = "Pagor test é\nline two"
	const signature = "H3c1DrewfGZQrR03m5BTFuDxuKwLOnv5GD5WLC/WCuiGC8tVcRrCTWaOdXwr7brajgnlxWlh+dq0ObajiKM5Oxc="
	if err := VerifyMessage(address, message, signature); err != nil {
		t.Fatal(err)
	}
	if err := VerifyMessage(address, strings.Repeat("x", 300), "H1KdUa1DbdE2LtJfe6eYfdgPmYx2uKLWSQIHpu0GNHLTKb9vDBOUywsVQoJi3y70qyOqouzW0DnWCFet62LMzGs="); err != nil {
		t.Fatalf("long message: %v", err)
	}
	if VerifyMessage(address, message+".", signature) == nil {
		t.Fatal("accepted a changed message")
	}
	if VerifyMessage("bitcoincash:qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqfnhks603", message, signature) == nil {
		t.Fatal("accepted another address")
	}
	for _, bad := range []string{"", "AAAA", signature[:20]} {
		if VerifyMessage(address, message, bad) == nil {
			t.Fatalf("accepted signature %q", bad)
		}
	}
}
