package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"usepagor.xyz/pagor/internal/core"
	"usepagor.xyz/pagor/internal/store"
)

func TestSigningKeyEndpoint(t *testing.T) {
	s := &Server{Store: store.New(), Signer: core.NewSigner()}
	rec := httptest.NewRecorder()
	s.SigningKey(rec, httptest.NewRequest(http.MethodGet, "/api/keys", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	var body map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &body)
	pub, _ := body["publicKey"].(string)
	fp, _ := body["fingerprint"].(string)
	if pub == "" || len(fp) != 64 {
		t.Fatalf("bad key response: %v", body)
	}
}

func TestAnchoredProofIsSignedAndSelectivelyRevealed(t *testing.T) {
	s := &Server{Store: store.New(), Signer: core.NewSigner()}
	u := &store.User{Sub: "email:owner@example.com", Email: "owner@example.com", Name: "Owner", Status: "active"}
	s.Store.UpsertUser(u)
	s.Store.PutSession("owner-token", u.Sub)

	// Anchored statements can no longer be created, but old ones must still work.
	made, err := core.NewProof(s.Signer, "Lender X", 1000, 30, &core.ProofAnchor{Txid: "abc123", Vout: 1, Amount: 25000})
	if err != nil {
		t.Fatal(err)
	}
	made.OwnerSub = u.Sub
	s.Store.PutProof(made)
	id := made.ID

	get := func() core.DisclosureProof {
		getReq := httptest.NewRequest(http.MethodGet, "/api/proofs/"+id, nil)
		getReq.SetPathValue("id", id)
		getRec := httptest.NewRecorder()
		s.GetProof(getRec, getReq)
		if getRec.Code != http.StatusOK {
			t.Fatalf("get status = %d", getRec.Code)
		}
		var proof core.DisclosureProof
		if err := json.Unmarshal(getRec.Body.Bytes(), &proof); err != nil {
			t.Fatal(err)
		}
		return proof
	}

	hidden := get()
	if !core.VerifyProof(&hidden) {
		t.Fatal("public verification failed")
	}
	if hidden.BalanceChecked {
		t.Fatal("an old statement was shown as balance checked")
	}
	if hidden.Anchor != nil {
		t.Fatal("raw anchor was public before reveal")
	}
	if hidden.AnchorCommitment == "" {
		t.Fatal("commitment missing")
	}

	revealReq := httptest.NewRequest(http.MethodPost, "/api/proofs/"+id+"/reveal", nil)
	revealReq.SetPathValue("id", id)
	revealReq.Header.Set("Authorization", "Bearer owner-token")
	revealRec := httptest.NewRecorder()
	s.RevealProof(revealRec, revealReq)
	if revealRec.Code != http.StatusOK {
		t.Fatalf("reveal status = %d", revealRec.Code)
	}

	shown := get()
	if shown.Anchor == nil || shown.Anchor.Txid != "abc123" || !core.VerifyAnchor(&shown, shown.Anchor) {
		t.Fatalf("revealed anchor not verifiable: %+v", shown.Anchor)
	}
	if shown.SignerFingerprint != s.Signer.Fingerprint() {
		t.Fatal("fingerprint mismatch")
	}
}
