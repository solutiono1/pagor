package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"usepagor.xyz/pagor/internal/store"
)

// authedUser creates a signed-in user in s.Store and returns an Authorization
// header value for it.
func authedUser(t *testing.T, s *Server, sub string) string {
	t.Helper()
	if _, ok := s.Store.CreateEmailUser(&store.User{Sub: sub, Email: sub + "@example.com", Name: "Test"}, "hash"); !ok {
		t.Fatalf("could not create test user %s", sub)
	}
	token := "tok_" + sub
	s.Store.PutSession(token, sub)
	return "Bearer " + token
}

func createLink(t *testing.T, s *Server, auth, body string) (*httptest.ResponseRecorder, map[string]any) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/links", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if auth != "" {
		req.Header.Set("Authorization", auth)
	}
	rec := httptest.NewRecorder()
	s.CreateLink(rec, req)
	var parsed map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &parsed)
	return rec, parsed
}

func TestCreateLinkRequiresAuth(t *testing.T) {
	s := &Server{Store: store.New()}
	rec, _ := createLink(t, s, "", `{"chain":"bch","amount":25000}`)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", rec.Code)
	}
}

func TestCreateLinkRejectsUnknownChain(t *testing.T) {
	s := &Server{Store: store.New()}
	auth := authedUser(t, s, "U_unknown_chain")
	rec, _ := createLink(t, s, auth, `{"chain":"doge","amount":25000}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rec.Code)
	}
}

func TestCreateLinkRefusesWithoutRegisteredAddress(t *testing.T) {
	s := &Server{Store: store.New()}
	auth := authedUser(t, s, "U_no_addr")
	rec, _ := createLink(t, s, auth, `{"chain":"bch","amount":25000}`)
	if rec.Code != http.StatusConflict {
		t.Fatalf("status = %d, want 409 (no registered address should not silently fall back)", rec.Code)
	}
}

func TestCreateLinkUsesUsersOwnBchAddress(t *testing.T) {
	s := &Server{Store: store.New()}
	sub := "U_bch_addr"
	auth := authedUser(t, s, sub)
	u, _ := s.Store.User(sub)
	u.WalletAddress = "bitcoincash:qp63uahgrxged4z5jswyt5dn5v3lzsem6cy4spdc2h"
	s.Store.UpdateUser(u)

	rec, body := createLink(t, s, auth, `{"chain":"bch","amount":25000,"note":"Invoice 42"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body.String())
	}
	if body["address"] != u.WalletAddress {
		t.Fatalf("address = %v, want the user's own registered address %v", body["address"], u.WalletAddress)
	}
	if body["chain"] != "bch" {
		t.Fatalf("chain = %v, want bch", body["chain"])
	}

	l, ok := s.Store.GetLink(body["id"].(string))
	if !ok {
		t.Fatal("link was not stored")
	}
	if l.OwnerSub != sub {
		t.Fatalf("link owner = %q, want %q", l.OwnerSub, sub)
	}
}

func TestCreateLinkUsesUsersOwnEvmAddress(t *testing.T) {
	s := &Server{Store: store.New()}
	sub := "U_evm_addr"
	auth := authedUser(t, s, sub)
	u, _ := s.Store.User(sub)
	u.EvmAddress = "0x" + strings.Repeat("1", 40)
	s.Store.UpdateUser(u)

	for _, chainID := range []string{"arc", "base"} {
		rec, body := createLink(t, s, auth, `{"chain":"`+chainID+`","amount":1000}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("[%s] status = %d: %s", chainID, rec.Code, rec.Body.String())
		}
		if body["address"] != u.EvmAddress {
			t.Fatalf("[%s] address = %v, want %v", chainID, body["address"], u.EvmAddress)
		}
	}
}

func TestLinkWalletBch(t *testing.T) {
	s := &Server{Store: store.New()}
	sub := "U_link_bch"
	auth := authedUser(t, s, sub)
	req := httptest.NewRequest(http.MethodPost, "/api/wallet/link", strings.NewReader(`{"chain":"bch","address":"bitcoincash:qp63uahgrxged4z5jswyt5dn5v3lzsem6cy4spdc2h"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", auth)
	rec := httptest.NewRecorder()
	s.LinkWallet(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body.String())
	}
	u, _ := s.Store.User(sub)
	if u.WalletAddress != "bitcoincash:qp63uahgrxged4z5jswyt5dn5v3lzsem6cy4spdc2h" {
		t.Fatalf("WalletAddress not saved: %q", u.WalletAddress)
	}
}

func TestLinkWalletEvm(t *testing.T) {
	s := &Server{Store: store.New()}
	sub := "U_link_evm"
	auth := authedUser(t, s, sub)
	evmAddr := "0x" + strings.Repeat("1", 40)
	req := httptest.NewRequest(http.MethodPost, "/api/wallet/link", strings.NewReader(`{"chain":"base","address":"`+evmAddr+`"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", auth)
	rec := httptest.NewRecorder()
	s.LinkWallet(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body.String())
	}
	u, _ := s.Store.User(sub)
	if u.EvmAddress != evmAddr {
		t.Fatalf("EvmAddress not saved: %q", u.EvmAddress)
	}
}

func TestLinkWalletRejectsInvalidEvmAddress(t *testing.T) {
	s := &Server{Store: store.New()}
	auth := authedUser(t, s, "U_link_evm_bad")
	req := httptest.NewRequest(http.MethodPost, "/api/wallet/link", strings.NewReader(`{"chain":"arc","address":"not-an-address"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", auth)
	rec := httptest.NewRecorder()
	s.LinkWallet(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rec.Code)
	}
}
