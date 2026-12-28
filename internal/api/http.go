package api

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"usepagor.xyz/pagor/internal/chain"
	"usepagor.xyz/pagor/internal/core"
	"usepagor.xyz/pagor/internal/store"
)

type portfolioActivity struct {
	Type      string `json:"type"`
	ID        string `json:"id"`
	Title     string `json:"title"`
	Detail    string `json:"detail"`
	CreatedAt string `json:"createdAt,omitempty"`
}

// bchNetwork is what the API needs from a Bitcoin Cash node.
type bchNetwork interface {
	GetUtxos(address string) ([]chain.ElectrumUtxo, error)
	GetTransaction(txid string) (string, error)
	ConfirmedBalance(address string) (int64, error)
	Broadcast(rawTx string) (string, error)
}

type Server struct {
	Chain    chain.Chain
	Store    store.Store
	Signer   core.ProofSigner
	Electrum bchNetwork

	dbMu        sync.Mutex
	dbCheckedAt time.Time
	dbStatus    string
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]any{"error": map[string]string{"code": "ERROR", "message": msg}})
}

func (s *Server) Health(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "engine": "pagor", "database": s.databaseStatus()})
}

// pinger is implemented by stores backed by a remote database.
type pinger interface {
	Ping() error
}

const databaseCheckInterval = 5 * time.Minute

// databaseStatus returns the last known database state and, at most once per
// databaseCheckInterval, starts a fresh check in the background. The check is
// a real query, so a monitor on /api/health also keeps a free Supabase project
// from being paused for inactivity. It never delays or fails the health
// response: restarting the API cannot fix a database outage.
func (s *Server) databaseStatus() string {
	db, ok := s.Store.(pinger)
	if !ok {
		return "local"
	}
	s.dbMu.Lock()
	defer s.dbMu.Unlock()
	if s.dbStatus == "" {
		s.dbStatus = "checking"
	}
	if time.Since(s.dbCheckedAt) >= databaseCheckInterval {
		s.dbCheckedAt = time.Now()
		go func() {
			status := "ok"
			if err := db.Ping(); err != nil {
				log.Printf("database check failed: %v", err)
				status = "error"
			}
			s.dbMu.Lock()
			s.dbStatus = status
			s.dbMu.Unlock()
		}()
	}
	return s.dbStatus
}

type linkRequest struct {
	Chain  string  `json:"chain"`
	Amount int64   `json:"amount"`
	Token  *string `json:"token"`
	Note   string  `json:"note"`
}

// addressForChain returns the signed-in user's own registered address for a
// chain. A link always pays into the creating user's own wallet, never an
// operator-wide address: that is what makes it non-custodial.
func addressForChain(u *store.User, chainID string) string {
	switch chainID {
	case "bch":
		return u.WalletAddress
	case "arc", "base":
		return u.EvmAddress
	default:
		return ""
	}
}

func (s *Server) CreateLink(w http.ResponseWriter, r *http.Request) {
	u, _, ok := s.userFromRequest(r)
	if !ok {
		fail(w, http.StatusUnauthorized, "not signed in")
		return
	}
	var req linkRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Amount <= 0 {
		fail(w, http.StatusBadRequest, "invalid amount")
		return
	}
	chainID := strings.ToLower(strings.TrimSpace(req.Chain))
	if chainID != "bch" && chainID != "arc" && chainID != "base" {
		fail(w, http.StatusBadRequest, "chain must be bch, arc, or base")
		return
	}
	addr := addressForChain(u, chainID)
	if addr == "" {
		fail(w, http.StatusConflict, "No "+chainID+" address is registered on your account yet. Unlock or create a wallet for it, or add an external address in Settings, then try again.")
		return
	}
	l := core.NewLink(chainID, addr, req.Amount, req.Token, req.Note)
	l.OwnerSub = u.Sub
	s.Store.PutLink(l)
	writeJSON(w, http.StatusCreated, map[string]any{
		"id": l.ID, "claimUrl": "/l/" + l.ID, "address": l.Address,
		"chain": l.Chain, "status": l.Status,
	})
}

func (s *Server) GetLink(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	l, ok := s.Store.GetLink(id)
	if !ok {
		fail(w, http.StatusNotFound, "link not found")
		return
	}
	writeJSON(w, http.StatusOK, l)
}

func (s *Server) UploadPayroll(w http.ResponseWriter, r *http.Request) {
	u, _, ok := s.userFromRequest(r)
	if !ok {
		fail(w, http.StatusUnauthorized, "not signed in")
		return
	}
	if err := r.ParseMultipartForm(8 << 20); err != nil {
		fail(w, http.StatusBadRequest, "invalid upload")
		return
	}
	f, _, err := r.FormFile("csv")
	if err != nil {
		fail(w, http.StatusBadRequest, "missing csv")
		return
	}
	defer f.Close()
	rows, err := core.ParsePayroll(f)
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	run := core.NewPayrollRun(rows)
	run.OwnerSub = u.Sub
	s.Store.PutRun(run)
	writeJSON(w, http.StatusCreated, map[string]any{"id": run.ID, "rows": len(rows), "total": run.Total, "reviewUrl": "/payroll/" + run.ID})
}

type privatePayrollRequest struct {
	Salt       string `json:"salt"`
	IV         string `json:"iv"`
	Ciphertext string `json:"ciphertext"`
	RowCount   int    `json:"rowCount"`
}

// UploadPrivatePayroll accepts an opaque blob encrypted on the device. The
// server never receives names, addresses or amounts in this flow.
func (s *Server) UploadPrivatePayroll(w http.ResponseWriter, r *http.Request) {
	var req privatePayrollRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		fail(w, http.StatusBadRequest, "invalid request")
		return
	}
	if req.Salt == "" || req.IV == "" || req.Ciphertext == "" || req.RowCount < 1 || req.RowCount > 1000 {
		fail(w, http.StatusBadRequest, "invalid encrypted payroll")
		return
	}
	u, _, ok := s.userFromRequest(r)
	if !ok {
		fail(w, http.StatusUnauthorized, "not signed in")
		return
	}
	p := core.NewPrivatePayroll(req.Salt, req.IV, req.Ciphertext, req.RowCount)
	p.OwnerSub = u.Sub
	s.Store.PutPrivatePayroll(p)
	writeJSON(w, http.StatusCreated, map[string]any{
		"id": p.ID, "rowCount": p.RowCount, "status": p.Status,
	})
}

func (s *Server) GetPrivatePayroll(w http.ResponseWriter, r *http.Request) {
	u, _, ok := s.userFromRequest(r)
	if !ok {
		fail(w, http.StatusUnauthorized, "not signed in")
		return
	}
	p, ok := s.Store.GetPrivatePayroll(r.PathValue("id"))
	if !ok || p.OwnerSub != u.Sub {
		fail(w, http.StatusNotFound, "payroll not found")
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (s *Server) GetPayroll(w http.ResponseWriter, r *http.Request) {
	u, _, ok := s.userFromRequest(r)
	if !ok {
		fail(w, http.StatusUnauthorized, "not signed in")
		return
	}
	run, ok := s.Store.GetRun(r.PathValue("id"))
	if !ok || run.OwnerSub != u.Sub {
		fail(w, http.StatusNotFound, "run not found")
		return
	}
	writeJSON(w, http.StatusOK, run)
}

// payrollResultMu serializes read-modify-write access to a payroll run's
// results. GetRun/PutRun only guard the map lookup itself, not the mutation
// this handler performs in between, so without a lock here two concurrent
// reports for the same run could both pass RecordResult's check-then-act
// guard and corrupt or double-apply a payout result.
var payrollResultMu sync.Mutex

// PayrollResult records a wallet-reported payout outcome. It is deliberately
// not a signing endpoint: the wallet signs and broadcasts, the server only
// keeps a resume-safe record of what happened.
func (s *Server) PayrollResult(w http.ResponseWriter, r *http.Request) {
	u, _, ok := s.userFromRequest(r)
	if !ok {
		fail(w, http.StatusUnauthorized, "not signed in")
		return
	}
	var req struct {
		Index  int    `json:"index"`
		Status string `json:"status"`
		Txid   string `json:"txid"`
		Error  string `json:"error"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		fail(w, http.StatusBadRequest, "invalid result")
		return
	}

	payrollResultMu.Lock()
	defer payrollResultMu.Unlock()

	run, ok := s.Store.GetRun(r.PathValue("id"))
	if !ok || run.OwnerSub != u.Sub {
		fail(w, http.StatusNotFound, "run not found")
		return
	}
	if !run.RecordResult(req.Index, req.Status, req.Txid, req.Error) {
		fail(w, http.StatusBadRequest, "invalid or already recorded result")
		return
	}
	if run.Done() {
		run.Status = "complete"
	} else if run.Status == "draft" {
		run.Status = "in progress"
	}
	s.Store.PutRun(run)
	writeJSON(w, http.StatusOK, map[string]any{
		"id": run.ID, "status": run.Status, "done": run.Done(), "result": run.Results[req.Index],
	})
}

func (s *Server) PayrollExport(w http.ResponseWriter, r *http.Request) {
	u, _, ok := s.userFromRequest(r)
	if !ok {
		fail(w, http.StatusUnauthorized, "not signed in")
		return
	}
	run, ok := s.Store.GetRun(r.PathValue("id"))
	if !ok || run.OwnerSub != u.Sub {
		fail(w, http.StatusNotFound, "run not found")
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", "attachment; filename=\"pagor-payroll-"+run.ID+".csv\"")
	w.WriteHeader(http.StatusOK)
	_, _ = io.WriteString(w, core.ExportPayrollCSV(run))
}

type proofRequest struct {
	Subject   string `json:"subject"`
	Threshold int64  `json:"threshold"` // sats
	Days      int    `json:"expiresInDays"`
	Address   string `json:"address"`
	SignedAt  string `json:"signedAt"`
	Signature string `json:"signature"`
}

// proofMessage is what the wallet signs to show it owns the address. It names
// the account and every term, so a signature given for one statement cannot be
// reused by someone else or for a different amount.
func proofMessage(sub string, req proofRequest) string {
	return fmt.Sprintf("Pagor balance proof\nAccount: %s\nMade for: %s\nAt least: %d sats\nValid for: %d days\nWallet: %s\nTime: %s",
		sub, req.Subject, req.Threshold, req.Days, req.Address, req.SignedAt)
}

const proofSignatureWindow = 10 * time.Minute

func (s *Server) SigningKey(w http.ResponseWriter, r *http.Request) {
	if s.Signer == nil {
		fail(w, http.StatusServiceUnavailable, "signing key not configured")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"publicKey":   s.Signer.PublicKeyBase64(),
		"fingerprint": s.Signer.Fingerprint(),
		"note":        "A verifier must decide whether to trust this key. Pin it on first use.",
	})
}

// CreateProof signs a statement only after two checks: the wallet signed this
// exact request, and the chain shows that wallet holds at least the amount.
// The address and balance are used for the check and are not stored or shown.
func (s *Server) CreateProof(w http.ResponseWriter, r *http.Request) {
	u, _, ok := s.userFromRequest(r)
	if !ok {
		fail(w, http.StatusUnauthorized, "not signed in")
		return
	}
	var req proofRequest
	if err := json.NewDecoder(io.LimitReader(r.Body, 16<<10)).Decode(&req); err != nil {
		fail(w, http.StatusBadRequest, "invalid proof request")
		return
	}
	if !core.ValidSubject(req.Subject) {
		fail(w, http.StatusBadRequest, "Say who this proof is for, in one line.")
		return
	}
	if req.Threshold <= 0 {
		fail(w, http.StatusBadRequest, "Enter an amount greater than zero.")
		return
	}
	if req.Days < 1 || req.Days > 365 {
		fail(w, http.StatusBadRequest, "A proof can last between 1 and 365 days.")
		return
	}
	if req.Address == "" || req.Signature == "" || req.SignedAt == "" {
		fail(w, http.StatusBadRequest, "Sign with your wallet to create a proof.")
		return
	}
	signedAt, err := time.Parse(time.RFC3339, req.SignedAt)
	if err != nil || time.Since(signedAt).Abs() > proofSignatureWindow {
		fail(w, http.StatusBadRequest, "That signature has expired. Check your device's clock and try again.")
		return
	}
	if err := chain.VerifyMessage(req.Address, proofMessage(u.Sub, req), req.Signature); err != nil {
		fail(w, http.StatusForbidden, "The wallet signature does not match this request.")
		return
	}
	if s.Electrum == nil {
		fail(w, http.StatusServiceUnavailable, "Balance checks are not available right now.")
		return
	}
	balance, err := s.Electrum.ConfirmedBalance(req.Address)
	if err != nil {
		fail(w, http.StatusBadGateway, "Could not read the balance from the network. Try again.")
		return
	}
	if balance < req.Threshold {
		fail(w, http.StatusUnprocessableEntity, "This wallet does not hold that much confirmed BCH.")
		return
	}
	p, err := core.NewCheckedProof(s.Signer, req.Subject, req.Threshold, req.Days)
	if err != nil {
		fail(w, http.StatusServiceUnavailable, "proof signing failed")
		return
	}
	p.OwnerSub = u.Sub
	s.Store.PutProof(p)
	writeJSON(w, http.StatusCreated, map[string]any{"id": p.ID, "proof": p.Signature, "claim": p.Claim, "verifyUrl": "/proof/" + p.ID})
}

func (s *Server) GetProof(w http.ResponseWriter, r *http.Request) {
	p, ok := s.Store.GetProof(r.PathValue("id"))
	if !ok {
		fail(w, http.StatusNotFound, "proof not found")
		return
	}
	out := *p
	out.BalanceChecked = core.IsBalanceChecked(p.Claim)
	if !p.Revealed {
		// The raw txid stays private until the owner reveals it on dispute.
		out.Anchor = nil
	}
	writeJSON(w, http.StatusOK, out)
}

// RevealProof discloses the raw anchor behind a commitment. Only the owner
// can do this, and the act is recorded so a verifier knows it was disclosed.
func (s *Server) RevealProof(w http.ResponseWriter, r *http.Request) {
	u, _, ok := s.userFromRequest(r)
	if !ok {
		fail(w, http.StatusUnauthorized, "not signed in")
		return
	}
	p, ok := s.Store.GetProof(r.PathValue("id"))
	if !ok || p.OwnerSub != u.Sub {
		fail(w, http.StatusNotFound, "proof not found")
		return
	}
	if p.Anchor == nil || p.Anchor.Txid == "" {
		fail(w, http.StatusBadRequest, "this proof has no anchor")
		return
	}
	p.Revealed = true
	s.Store.PutProof(p)
	writeJSON(w, http.StatusOK, map[string]any{
		"anchor": p.Anchor, "anchorCommitment": p.AnchorCommitment, "revealed": true,
	})
}

// Portfolio reports real saved data. No balance is invented: pagor does not
// hold funds, so the amounts are the totals of created requests and drafts.
// Portfolio returns counts only. Balances and amounts are deliberately not
// computed here: the browser reads the user's own UTXOs, and Pagor must not
// be able to see how much a user holds or was paid.
func (s *Server) Portfolio(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.userFromRequest(r)
	if !ok {
		fail(w, http.StatusUnauthorized, "not signed in")
		return
	}
	links, runs, proofs := 0, 0, 0
	recent := make([]portfolioActivity, 0, 12)
	for _, link := range s.Store.Links() {
		if link.OwnerSub != user.Sub {
			continue
		}
		links++
		title := link.Note
		if title == "" {
			title = "Private link"
		}
		detail := link.Status
		if link.Token != nil {
			detail = fmt.Sprintf("%.2f %s · %s", float64(link.Amount)/100, *link.Token, link.Status)
		} else {
			detail = fmt.Sprintf("%d sats · %s", link.Amount, link.Status)
		}
		recent = append(recent, portfolioActivity{
			Type: "link", ID: link.ID, Title: title, Detail: detail,
			CreatedAt: link.CreatedAt.UTC().Format(time.RFC3339),
		})
	}
	for _, run := range s.Store.Runs() {
		if run.OwnerSub != user.Sub {
			continue
		}
		runs++
		recent = append(recent, portfolioActivity{
			Type: "payroll", ID: run.ID, Title: "Payroll draft",
			Detail:    fmt.Sprintf("%d rows · %s", len(run.Rows), run.Status),
			CreatedAt: run.CreatedAt.UTC().Format(time.RFC3339),
		})
	}
	for _, proof := range s.Store.Proofs() {
		if proof.OwnerSub != user.Sub {
			continue
		}
		proofs++
		recent = append(recent, portfolioActivity{
			Type: "proof", ID: proof.ID, Title: proof.Subject,
			Detail:    fmt.Sprintf("threshold %d", proof.Threshold),
			CreatedAt: proof.CreatedAt.UTC().Format(time.RFC3339),
		})
	}
	sort.SliceStable(recent, func(i, j int) bool {
		return recent[i].CreatedAt > recent[j].CreatedAt
	})
	if len(recent) > 12 {
		recent = recent[:12]
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"links":       links,
		"payrollRuns": runs,
		"proofs":      proofs,
		"recent":      recent,
		"balances":    "local-only",
	})
}

func (s *Server) WalletUtxos(w http.ResponseWriter, r *http.Request) {
	if s.Electrum == nil {
		fail(w, http.StatusServiceUnavailable, "electrum not configured")
		return
	}
	address := r.URL.Query().Get("address")
	if address == "" {
		fail(w, http.StatusBadRequest, "address is required")
		return
	}
	utxos, err := s.Electrum.GetUtxos(address)
	if err != nil {
		fail(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, utxos)
}

var txidPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

// WalletTransaction returns a public transaction by id. A payslip is opened
// from the whole transaction, so Pagor cannot tell which pieces someone owns.
func (s *Server) WalletTransaction(w http.ResponseWriter, r *http.Request) {
	if s.Electrum == nil {
		fail(w, http.StatusServiceUnavailable, "electrum not configured")
		return
	}
	txid := r.PathValue("txid")
	if !txidPattern.MatchString(txid) {
		fail(w, http.StatusBadRequest, "invalid transaction id")
		return
	}
	rawTx, err := s.Electrum.GetTransaction(txid)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "no such") {
			fail(w, http.StatusNotFound, "transaction not found")
			return
		}
		fail(w, http.StatusBadGateway, "Could not reach the Bitcoin Cash network. Try again.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"rawTx": rawTx})
}

// LinkWallet registers the address a user's Links (and payroll, for EVM) pay
// into for one chain family: either their Pagor-held key's own address
// (registered automatically once that key is created or unlocked) or an
// external address they paste in themselves (Paytaca, OKX, MetaMask, etc.).
func (s *Server) LinkWallet(w http.ResponseWriter, r *http.Request) {
	u, _, ok := s.userFromRequest(r)
	if !ok {
		fail(w, http.StatusUnauthorized, "not signed in")
		return
	}
	var req struct {
		Chain   string `json:"chain"`
		Address string `json:"address"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		fail(w, http.StatusBadRequest, "Invalid request.")
		return
	}
	address := strings.TrimSpace(req.Address)
	chainID := strings.ToLower(strings.TrimSpace(req.Chain))
	if chainID == "" {
		chainID = "bch" // pre-existing clients call this with no chain field
	}
	switch chainID {
	case "bch":
		if !chain.ValidCashaddr(address) {
			fail(w, http.StatusBadRequest, "Enter a valid Bitcoin Cash address.")
			return
		}
		u.WalletAddress = address
	case "arc", "base":
		if !chain.ValidEvmAddress(address) {
			fail(w, http.StatusBadRequest, "Enter a valid address (0x followed by 40 hex characters).")
			return
		}
		u.EvmAddress = address
	default:
		fail(w, http.StatusBadRequest, "chain must be bch, arc, or base")
		return
	}
	s.Store.UpdateUser(u)
	writeJSON(w, http.StatusOK, map[string]string{"chain": chainID, "address": address})
}

func (s *Server) WalletBroadcast(w http.ResponseWriter, r *http.Request) {
	if s.Electrum == nil {
		fail(w, http.StatusServiceUnavailable, "electrum not configured")
		return
	}
	var req struct {
		RawTx string `json:"rawTx"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.RawTx == "" {
		fail(w, http.StatusBadRequest, "rawTx is required")
		return
	}
	txid, err := s.Electrum.Broadcast(req.RawTx)
	if err != nil {
		fail(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"txid": txid})
}
