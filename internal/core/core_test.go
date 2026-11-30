package core

import (
	"strings"
	"testing"
)

const (
	testAddressA = "bitcoincash:qp63uahgrxged4z5jswyt5dn5v3lzsem6cy4spdc2h"
	testAddressB = "bchtest:qp63uahgrxged4z5jswyt5dn5v3lzsem6cq85x00dt"
)

func TestParsePayroll(t *testing.T) {
	in := "name,address,amount\nAda," + testAddressA + ",1000\nBob," + testAddressB + ",250\n"
	rows, err := ParsePayroll(strings.NewReader(in))
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 2 || rows[0].Amount != 1000 {
		t.Fatalf("unexpected rows: %#v", rows)
	}
}

func TestParsePayrollRejectsBadAmount(t *testing.T) {
	in := "name,address,amount\nAda," + testAddressA + ",abc\n"
	if _, err := ParsePayroll(strings.NewReader(in)); err == nil {
		t.Fatal("expected error")
	}
}

func TestParsePayrollRejectsBadAddress(t *testing.T) {
	in := "name,address,amount\nAda,bitcoincash:qtest,1000\n"
	if _, err := ParsePayroll(strings.NewReader(in)); err == nil {
		t.Fatal("expected error for a malformed address")
	}
}

func TestProofSignVerify(t *testing.T) {
	s := NewSigner()
	anchor := &ProofAnchor{Txid: "d34a9391d4ac6eb5ff695bfb9aafa8f4e0aa8aa4cac3702a9c7de957fce0d18a", Vout: 0, Amount: 25000}
	p := s.NewProof("Lender X", 1000, 30, anchor)
	if !VerifyProof(p) {
		t.Fatal("signature failed")
	}
	if p.SignerFingerprint != s.Fingerprint() || len(p.SignerFingerprint) != 64 {
		t.Fatalf("bad fingerprint: %s", p.SignerFingerprint)
	}
	if !strings.Contains(p.Claim, p.AnchorCommitment) {
		t.Fatal("anchor commitment is not inside the signed claim")
	}
	if strings.Contains(p.Claim, anchor.Txid) {
		t.Fatal("raw anchor txid should not be inside the public claim")
	}
	if !VerifyAnchor(p, anchor) {
		t.Fatal("revealed anchor does not match the commitment")
	}
	if VerifyAnchor(p, &ProofAnchor{Txid: "other", Vout: 0, Amount: 1}) {
		t.Fatal("wrong anchor matched the commitment")
	}
	p.Claim += " tampered"
	if VerifyProof(p) {
		t.Fatal("tampered claim verified")
	}
}

// TestVerifyProofRejectsStructuredFieldTamper guards against editing the
// display fields (Threshold, Subject, ExpiresAt, AnchorCommitment) while
// leaving Claim and Signature untouched. Before VerifyProof cross-checked
// Claim against those fields, this kind of edit kept the signature valid
// while showing a false threshold/subject/expiry next to it.
func TestVerifyProofRejectsStructuredFieldTamper(t *testing.T) {
	s := NewSigner()
	p := s.NewProof("Lender X", 1000, 30, nil)
	if !VerifyProof(p) {
		t.Fatal("untampered proof should verify")
	}
	tampered := *p
	tampered.Threshold = 100000000
	if VerifyProof(&tampered) {
		t.Fatal("verification should fail when Threshold is edited without updating Claim")
	}
	tampered = *p
	tampered.Subject = "Someone Else"
	if VerifyProof(&tampered) {
		t.Fatal("verification should fail when Subject is edited without updating Claim")
	}
}

func TestProofFingerprintMismatchIsRejected(t *testing.T) {
	s := NewSigner()
	p := s.NewProof("Lender X", 1000, 30, nil)
	p.SignerFingerprint = "0000000000000000000000000000000000000000000000000000000000000000"
	if VerifyProof(p) {
		t.Fatal("fingerprint mismatch was accepted")
	}
}

func TestVerificationUsesEmbeddedKey(t *testing.T) {
	a := NewSigner()
	b := NewSigner()
	p := a.NewProof("Lender X", 1000, 30, nil)
	if !VerifyProof(p) {
		t.Fatal("public verification should use the embedded key")
	}
	if !b.Verify(p) {
		t.Fatal("a verifier without the private key should still verify the signature")
	}
}
