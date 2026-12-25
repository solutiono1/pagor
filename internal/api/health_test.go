package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"usepagor.xyz/pagor/internal/store"
)

func healthDatabase(t *testing.T, s *Server) string {
	t.Helper()
	rec := httptest.NewRecorder()
	s.Health(rec, httptest.NewRequest(http.MethodGet, "/api/health", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	var out map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out["database"]
}

func TestHealthQueriesDatabaseOncePerInterval(t *testing.T) {
	for _, tc := range []struct {
		code int
		want string
	}{{http.StatusOK, "ok"}, {http.StatusServiceUnavailable, "error"}} {
		var hits atomic.Int32
		db := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			hits.Add(1)
			if r.URL.Path != "/rest/v1/meta" || r.URL.Query().Get("select") != "key" {
				t.Errorf("unexpected query %s", r.URL)
			}
			w.WriteHeader(tc.code)
			_, _ = w.Write([]byte("[]"))
		}))
		st, err := store.NewSupabaseNoSigner(db.URL, "key")
		if err != nil {
			t.Fatal(err)
		}
		s := &Server{Store: st}
		deadline := time.Now().Add(3 * time.Second)
		got := healthDatabase(t, s)
		for got == "checking" && time.Now().Before(deadline) {
			time.Sleep(5 * time.Millisecond)
			got = healthDatabase(t, s)
		}
		if got != tc.want {
			t.Errorf("database = %q, want %q", got, tc.want)
		}
		if n := hits.Load(); n != 1 {
			t.Errorf("queries = %d, want 1", n)
		}
		db.Close()
	}
}

func TestHealthWithLocalStore(t *testing.T) {
	if got := healthDatabase(t, &Server{Store: store.New()}); got != "local" {
		t.Fatalf("database = %q, want local", got)
	}
}
