package api

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"crypto/sha256"

	"github.com/btcsuite/btcd/btcutil"
	"github.com/decred/dcrd/dcrec/secp256k1/v4"
	"github.com/decred/dcrd/dcrec/secp256k1/v4/ecdsa"

	"usepagor.xyz/pagor/internal/chain"
	"usepagor.xyz/pagor/internal/core"
	"usepagor.xyz/pagor/internal/store"
)

type fakeNetwork struct {
	balances map[string]int64
	txs      map[string]string
	err      error
}

func (f fakeNetwork) GetUtxos(string) ([]chain.ElectrumUtxo, error) { return nil, f.err }
func (f fakeNetwork) ConfirmedBalance(a string) (int64, error)      { return f.balances[a], f.err }
func (f fakeNetwork) Broadcast(string) (string, error)              { return "", f.err }
func (f fakeNetwork) GetTransaction(id string) (string, error) {
	if raw, ok := f.txs[id]; ok {
		return raw, nil
	}
	return "", errors.New("electrum: No such mempool or blockchain transaction")
}

func signFor(key *secp256k1.PrivateKey, message string) string {
	data := append([]byte("\x18Bitcoin Signed Message:\n"), 0)
	if len(message) < 253 {
		data[len(data)-1] = byte(len(message))
	} else {
		data[len(data)-1] = 253
		data = binary.LittleEndian.AppendUint16(data, uint16(len(message)))
	}
	first := sha256.Sum256(append(data, message...))
	second := sha256.Sum256(first[:])
	return base64.StdEncoding.EncodeToString(ecdsa.SignCompact(key, second[:], true))
}

func addressOf(key *secp256k1.PrivateKey) string {
	var hash [20]byte
	copy(hash[:], btcutil.Hash160(key.PubKey().SerializeCompressed()))
	address, _ := chain.EncodeCashaddr(hash, false)
	return address
}

func TestProofNeedsWalletAndBalance(t *testing.T) {
	key := secp256k1.PrivKeyFromBytes(bytes.Repeat([]byte{7}, 32))
	other := secp256k1.PrivKeyFromBytes(bytes.Repeat([]byte{8}, 32))
	address := addressOf(key)
	network := fakeNetwork{balances: map[string]int64{address: 150000000, addressOf(other): 1}}
	s := &Server{Store: store.New(), Signer: core.NewSigner(), Electrum: network}
	for _, name := range []string{"owner", "thief"} {
		s.Store.UpsertUser(&store.User{Sub: "email:" + name, Email: name + "@example.com", Status: "active"})
		s.Store.PutSession(name+"-token", "email:"+name)
	}
	good := func() proofRequest {
		return proofRequest{Subject: `Lender "X" é`, Threshold: 150000000, Days: 30, Address: address, SignedAt: time.Now().UTC().Format(time.RFC3339)}
	}
	send := func(user string, req proofRequest) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(req)
		r := httptest.NewRequest(http.MethodPost, "/api/disclose", bytes.NewReader(raw))
		r.Header.Set("Authorization", "Bearer "+user+"-token")
		rec := httptest.NewRecorder()
		s.CreateProof(rec, r)
		return rec
	}
	sign := func(req proofRequest) proofRequest {
		req.Signature = signFor(key, proofMessage("email:owner", req))
		return req
	}

	rec := send("owner", sign(good()))
	if rec.Code != http.StatusCreated {
		t.Fatalf("valid proof refused: %d %s", rec.Code, rec.Body)
	}
	if strings.Contains(rec.Body.String(), address) {
		t.Fatal("response leaks the wallet address")
	}
	var made struct{ ID string }
	_ = json.Unmarshal(rec.Body.Bytes(), &made)
	r := httptest.NewRequest(http.MethodGet, "/", nil)
	r.SetPathValue("id", made.ID)
	view := httptest.NewRecorder()
	s.GetProof(view, r)
	var proof core.DisclosureProof
	_ = json.Unmarshal(view.Body.Bytes(), &proof)
	if !proof.BalanceChecked || !core.VerifyProof(&proof) || strings.Contains(view.Body.String(), address) {
		t.Fatalf("bad public proof: %s", view.Body)
	}
	proof.Threshold++
	if core.VerifyProof(&proof) {
		t.Fatal("edited amount still verifies")
	}

	cases := []struct {
		name string
		user string
		code int
		req  func() proofRequest
	}{
		{"typed number, no wallet", "owner", http.StatusBadRequest, good},
		{"one sat too much", "owner", http.StatusUnprocessableEntity, func() proofRequest { q := good(); q.Threshold++; return sign(q) }},
		{"signature reused by another account", "thief", http.StatusForbidden, func() proofRequest { return sign(good()) }},
		{"amount raised after signing", "owner", http.StatusForbidden, func() proofRequest { q := sign(good()); q.Threshold = 1; return q }},
		{"someone else's rich wallet", "owner", http.StatusForbidden, func() proofRequest {
			q := good()
			q.Signature = signFor(other, proofMessage("email:owner", q))
			return q
		}},
		{"old signature", "owner", http.StatusBadRequest, func() proofRequest {
			q := good()
			q.SignedAt = time.Now().Add(-11 * time.Minute).UTC().Format(time.RFC3339)
			return sign(q)
		}},
		{"second line in the subject", "owner", http.StatusBadRequest, func() proofRequest { q := good(); q.Subject = "A\nB"; return sign(q) }},
		{"too long", "owner", http.StatusBadRequest, func() proofRequest { q := good(); q.Days = 366; return sign(q) }},
	}
	for _, c := range cases {
		if rec := send(c.user, c.req()); rec.Code != c.code {
			t.Errorf("%s: got %d %s, want %d", c.name, rec.Code, rec.Body, c.code)
		}
	}
	s.Electrum = fakeNetwork{err: errors.New("down")}
	if rec := send("owner", sign(good())); rec.Code != http.StatusBadGateway {
		t.Errorf("signed without reading the chain: %d", rec.Code)
	}
	s.Electrum = nil
	if rec := send("owner", sign(good())); rec.Code != http.StatusServiceUnavailable {
		t.Errorf("signed without a network: %d", rec.Code)
	}
}

func TestWalletTransaction(t *testing.T) {
	id := strings.Repeat("ab", 32)
	s := &Server{Electrum: fakeNetwork{txs: map[string]string{id: "0200"}}}
	for txid, want := range map[string]int{id: 200, strings.Repeat("0", 64): 404, "nope": 400} {
		r := httptest.NewRequest(http.MethodGet, "/", nil)
		r.SetPathValue("txid", txid)
		rec := httptest.NewRecorder()
		s.WalletTransaction(rec, r)
		if rec.Code != want {
			t.Errorf("%s: %d, want %d", txid, rec.Code, want)
		}
	}
}
