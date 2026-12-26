package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestClientIPUsesOnlyConfiguredHeader(t *testing.T) {
	oldTrust, oldHeader := trustProxyHeaders, clientIPHeader
	t.Cleanup(func() { trustProxyHeaders, clientIPHeader = oldTrust, oldHeader })

	r := httptest.NewRequest(http.MethodPost, "/api/auth/login", nil)
	r.RemoteAddr = "10.0.0.1:1234"
	r.Header.Set("X-Forwarded-For", "6.6.6.6, 203.0.113.7")
	r.Header.Set("Fly-Client-IP", "203.0.113.7")

	trustProxyHeaders, clientIPHeader = true, "Fly-Client-IP"
	if got := clientIP(r); got != "203.0.113.7" {
		t.Errorf("fly: got %q, want the proxy-set address", got)
	}
	clientIPHeader = headerOrDefault("")
	if got := clientIP(r); got != "6.6.6.6" {
		t.Errorf("default: got %q, want first X-Forwarded-For entry", got)
	}
	trustProxyHeaders = false
	if got := clientIP(r); got != "10.0.0.1" {
		t.Errorf("untrusted: got %q, want socket address", got)
	}
}
