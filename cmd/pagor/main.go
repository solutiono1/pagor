package main

import (
	"log"
	"net/http"
	"os"
	"time"

	"usepagor.xyz/pagor/internal/api"
	"usepagor.xyz/pagor/internal/chain"
	"usepagor.xyz/pagor/internal/core"
	"usepagor.xyz/pagor/internal/store"
)

func main() {
	addr := os.Getenv("ADDR")
	if addr == "" {
		if port := os.Getenv("PORT"); port != "" {
			addr = ":" + port
		} else {
			addr = ":8080"
		}
	}
	var storeImpl store.Store
	var signer core.ProofSigner
	var err error
	kmsURL := os.Getenv("PAGOR_KMS_SIGN_URL")
	if supabaseURL := os.Getenv("SUPABASE_URL"); supabaseURL != "" {
		key := os.Getenv("SUPABASE_SERVICE_ROLE_KEY")
		if key == "" {
			log.Fatal("SUPABASE_SERVICE_ROLE_KEY is required when SUPABASE_URL is set")
		}
		if kmsURL != "" {
			storeImpl, err = store.NewSupabaseNoSigner(supabaseURL, key)
		} else {
			var local *core.Signer
			storeImpl, local, err = store.NewSupabase(supabaseURL, key)
			signer = local
		}
	} else {
		dataFile := os.Getenv("PAGOR_DATA_FILE")
		if dataFile == "" {
			dataFile = "data/pagor.json"
		}
		if kmsURL != "" {
			storeImpl, err = store.NewPersistentNoSigner(dataFile)
		} else {
			var memory *store.Memory
			var local *core.Signer
			memory, local, err = store.NewPersistent(dataFile)
			storeImpl = memory
			signer = local
		}
	}
	if err != nil {
		log.Fatalf("open store: %v", err)
	}
	if kmsURL != "" {
		signer = core.NewKMSClient(kmsURL, os.Getenv("PAGOR_KMS_TOKEN"))
		if signer.PublicKeyBase64() == "" {
			log.Fatal("KMS signer did not return a public key")
		}
	}
	s := &api.Server{
		Chain: chain.BCH{
			ReceiveAddress: os.Getenv("PAGOR_RECEIVE_ADDRESS"),
			TokenAddress:   os.Getenv("PAGOR_TOKEN_ADDRESS"),
		},
		Store:  storeImpl,
		Signer: signer,
	}
	if host := os.Getenv("PAGOR_ELECTRUM_HOST"); host != "" {
		s.Electrum = chain.NewElectrum(host)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", s.Health)
	mux.HandleFunc("GET /api/config", s.Config)
	mux.HandleFunc("GET /api/keys", s.SigningKey)
	mux.HandleFunc("POST /api/auth/google", s.GoogleAuth)
	mux.HandleFunc("POST /api/auth/signup", s.EmailSignup)
	mux.HandleFunc("POST /api/auth/login", s.EmailLogin)
	mux.HandleFunc("GET /api/me", s.Me)
	mux.HandleFunc("GET /api/account", s.GetAccount)
	mux.HandleFunc("POST /api/account/disable", s.RequireUser(s.DisableAccount))
	mux.HandleFunc("POST /api/account/delete", s.RequireUser(s.ScheduleDelete))
	mux.HandleFunc("POST /api/account/restore", s.RestoreAccount)
	mux.HandleFunc("GET /api/portfolio", s.RequireUser(s.Portfolio))
	mux.HandleFunc("POST /api/wallet/link", s.RequireUser(s.LinkWallet))
	mux.HandleFunc("GET /api/wallet/utxos", s.WalletUtxos)
	mux.HandleFunc("GET /api/wallet/tx/{txid}", s.WalletTransaction)
	mux.HandleFunc("POST /api/wallet/broadcast", s.WalletBroadcast)
	mux.HandleFunc("POST /api/logout", s.Logout)
	mux.HandleFunc("GET /api/notifications", s.RequireUser(s.Notifications))
	mux.HandleFunc("POST /api/assistant", s.Assistant)
	mux.HandleFunc("POST /api/links", s.RequireUser(s.CreateLink))
	mux.HandleFunc("GET /api/links/{id}", s.GetLink)
	mux.HandleFunc("POST /api/payroll/upload", s.RequireUser(s.UploadPayroll))
	mux.HandleFunc("POST /api/private-payroll", s.RequireUser(s.UploadPrivatePayroll))
	mux.HandleFunc("GET /api/private-payroll/{id}", s.RequireUser(s.GetPrivatePayroll))
	mux.HandleFunc("GET /api/payroll/{id}", s.RequireUser(s.GetPayroll))
	mux.HandleFunc("POST /api/payroll/{id}/result", s.RequireUser(s.PayrollResult))
	mux.HandleFunc("GET /api/payroll/{id}/export", s.RequireUser(s.PayrollExport))
	mux.HandleFunc("POST /api/disclose", s.RequireUser(s.CreateProof))
	mux.HandleFunc("GET /api/proofs/{id}", s.GetProof)
	mux.HandleFunc("POST /api/proofs/{id}/reveal", s.RequireUser(s.RevealProof))

	static := http.FileServer(http.Dir("web/static"))
	mux.Handle("GET /static/", http.StripPrefix("/static/", static))

	serve := func(name string) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			http.ServeFile(w, r, "web/"+name)
		}
	}
	mux.HandleFunc("GET /", serve("index.html"))
	mux.HandleFunc("GET /login", serve("login.html"))
	mux.HandleFunc("GET /signup", serve("signup.html"))
	mux.HandleFunc("GET /onboarding", serve("onboarding.html"))
	for _, p := range []string{"/portfolio", "/links", "/payroll", "/proofs", "/transactions", "/wallet", "/notifications", "/profile", "/settings"} {
		mux.HandleFunc("GET "+p, serve("app.html"))
	}
	mux.HandleFunc("GET /link/new", serve("link/new.html"))
	mux.Handle("GET /payroll/new", http.RedirectHandler("/payroll", http.StatusFound))
	mux.HandleFunc("GET /payroll/{id}", serve("app.html"))
	mux.Handle("GET /proof/new", http.RedirectHandler("/proofs", http.StatusFound))
	mux.HandleFunc("GET /payslip", serve("payslip.html"))
	mux.HandleFunc("GET /proof/{id}", serve("proof/view.html"))
	mux.HandleFunc("GET /l/{id}", serve("l/claim.html"))
	mux.HandleFunc("GET /terms", serve("legal.html"))
	mux.HandleFunc("GET /privacy", serve("legal.html"))
	mux.HandleFunc("GET /delete", serve("legal.html"))
	mux.HandleFunc("GET /docs", serve("docs.html"))
	mux.HandleFunc("GET /transparency", serve("transparency.html"))
	mux.HandleFunc("GET /faq", serve("index.html"))
	mux.HandleFunc("GET /support", serve("index.html"))

	go func() {
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()
		for range ticker.C {
			cutoff := time.Now().UTC().Add(-30 * 24 * time.Hour)
			if n := storeImpl.PurgeAccountsBefore(cutoff); n > 0 {
				log.Printf("purged %d accounts after the 30-day window", n)
			}
		}
	}()

	log.Printf("pagor listening on %s", addr)
	origin := os.Getenv("PAGOR_PUBLIC_ORIGIN")
	if origin == "" {
		origin = "*"
	}
	log.Fatal(http.ListenAndServe(addr, withCORS(origin, mux)))
}

func withCORS(origin string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Vary", "Origin")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}
