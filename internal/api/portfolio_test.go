package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"usepagor.xyz/pagor/internal/core"
	"usepagor.xyz/pagor/internal/store"
)

func TestPortfolioCountsOnlyTheSignedInUser(t *testing.T) {
	s := &Server{Store: store.New()}
	m := s.Store.(*store.Memory)
	m.UpsertUser(&store.User{Sub: "user-a", Email: "a@example.com", Name: "A", Status: "active"})
	m.UpsertUser(&store.User{Sub: "user-b", Email: "b@example.com", Name: "B", Status: "active"})
	m.PutSession("session-a", "user-a")
	m.PutLink(&core.Link{ID: "link-a", OwnerSub: "user-a"})
	m.PutLink(&core.Link{ID: "link-b", OwnerSub: "user-b"})
	m.PutRun(&core.PayrollRun{ID: "run-a", OwnerSub: "user-a"})
	m.PutRun(&core.PayrollRun{ID: "run-b", OwnerSub: "user-b"})
	m.PutProof(&core.DisclosureProof{ID: "proof-a", OwnerSub: "user-a"})
	m.PutProof(&core.DisclosureProof{ID: "proof-b", OwnerSub: "user-b"})

	req := httptest.NewRequest(http.MethodGet, "/api/portfolio", nil)
	req.Header.Set("Authorization", "Bearer session-a")
	rec := httptest.NewRecorder()
	s.Portfolio(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body.String())
	}
	var data struct {
		Links       int `json:"links"`
		PayrollRuns int `json:"payrollRuns"`
		Proofs      int `json:"proofs"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &data); err != nil {
		t.Fatal(err)
	}
	if data.Links != 1 || data.PayrollRuns != 1 || data.Proofs != 1 {
		t.Fatalf("portfolio = %+v, want 1/1/1", data)
	}
}
