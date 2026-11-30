package store

import (
	"testing"
	"time"
)

func TestSessionExpiresAfterInactivity(t *testing.T) {
	m := New()
	m.PutSession("token", "user-1")

	if sub, ok := m.Session("token"); !ok || sub != "user-1" {
		t.Fatal("fresh session should be valid")
	}

	m.mu.Lock()
	m.sessionSeen["token"] = time.Now().Add(-SessionTTL - time.Minute)
	m.mu.Unlock()

	if _, ok := m.Session("token"); ok {
		t.Fatal("session older than the TTL should be rejected")
	}
	if _, ok := m.sessions["token"]; ok {
		t.Fatal("expired session should be deleted")
	}
}
