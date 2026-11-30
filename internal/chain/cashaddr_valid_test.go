package chain

import (
	"strings"
	"testing"
)

func TestValidCashaddr(t *testing.T) {
	valid := []string{
		"bitcoincash:qp63uahgrxged4z5jswyt5dn5v3lzsem6cy4spdc2h",
		"bchtest:qp63uahgrxged4z5jswyt5dn5v3lzsem6cq85x00dt",
	}
	for _, address := range valid {
		if !ValidCashaddr(address) {
			t.Fatalf("expected valid: %s", address)
		}
	}
	invalid := []string{
		"", "bitcoincash:", "bitcoincash:qp63uahgrxged4z5jswyt5dn5v3lzsem6cy4spdc2x",
		"ethereum:0x0000000000000000000000000000000000000000",
		"qp63uahgrxged4z5jswyt5dn5v3lzsem6cy4spdc2h",
	}
	for _, address := range invalid {
		if ValidCashaddr(address) {
			t.Fatalf("expected invalid: %s", address)
		}
	}
}

// TestValidCashaddrRejectsDegenerateEmptyPayload guards against accepting a
// payload with zero data symbols (just the 8 checksum symbols). The checksum
// equation is solvable for empty data like any other, so a checksum-only
// check would accept this string as "valid" while it decodes to no hash at
// all. This builds that exact self-consistent 8-symbol string the same way
// EncodeCashaddrForNetwork would, but with no data payload.
func TestValidCashaddrRejectsDegenerateEmptyPayload(t *testing.T) {
	prefix := "bitcoincash"
	expanded := append(prefixExpand(prefix), make([]byte, 8)...)
	mod := polymod(expanded) ^ 1
	var addr strings.Builder
	addr.WriteString(prefix + ":")
	for i := 0; i < 8; i++ {
		addr.WriteByte(cashCharset[byte((mod>>uint(5*(7-i)))&31)])
	}
	if ValidCashaddr(addr.String()) {
		t.Fatalf("degenerate zero-data payload should not be a valid address: %s", addr.String())
	}
}
