package chain

import "testing"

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
