package core

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// DisclosureProof is a signed statement, NOT a zero-knowledge proof.
// It carries the signer's key fingerprint and an optional anchor to a
// confirmed on-chain output, so a verifier can check both who signed and
// which UTXO the statement claims to relate to. No central registry is
// implied: the verifier decides which keys they trust.
type DisclosureProof struct {
	ID                string       `json:"id"`
	OwnerSub          string       `json:"-"`
	Subject           string       `json:"subject"`
	Threshold         int64        `json:"threshold"`
	ExpiresAt         time.Time    `json:"expiresAt"`
	CreatedAt         time.Time    `json:"createdAt"`
	Signature         string       `json:"signature"`
	PublicKey         string       `json:"publicKey"`
	SignerFingerprint string       `json:"signerFingerprint"`
	AnchorCommitment  string       `json:"anchorCommitment,omitempty"`
	Anchor            *ProofAnchor `json:"anchor,omitempty"`
	Revealed          bool         `json:"revealed,omitempty"`
	Claim             string       `json:"claim"`
	// BalanceChecked is worked out from the signed claim, never stored or
	// trusted on its own. Statements made before the check existed are false.
	BalanceChecked bool `json:"balanceChecked"`
}

// ProofAnchor points to an on-chain output. The amount is in satoshis.
type ProofAnchor struct {
	Txid   string `json:"txid"`
	Vout   int    `json:"vout"`
	Amount int64  `json:"amount"`
}

type Signer struct {
	pub  ed25519.PublicKey
	priv ed25519.PrivateKey
}

func NewSigner() *Signer {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		panic(err)
	}
	return &Signer{pub: pub, priv: priv}
}

// PrivateKey returns a copy of the signing key so it can be persisted across restarts.
func (s *Signer) PrivateKey() ed25519.PrivateKey {
	return append(ed25519.PrivateKey(nil), s.priv...)
}

// NewSignerFromKey rebuilds the signer from a persisted Ed25519 private key.
func NewSignerFromKey(priv ed25519.PrivateKey) (*Signer, error) {
	if len(priv) != ed25519.PrivateKeySize {
		return nil, fmt.Errorf("invalid signing key length")
	}
	pub, ok := priv.Public().(ed25519.PublicKey)
	if !ok {
		return nil, fmt.Errorf("invalid signing key")
	}
	return &Signer{pub: pub, priv: append(ed25519.PrivateKey(nil), priv...)}, nil
}

// Fingerprint identifies a signing key without exposing a central authority.
func Fingerprint(pub ed25519.PublicKey) string {
	sum := sha256.Sum256(pub)
	return hex.EncodeToString(sum[:])
}

// PublicKeyBase64 returns the raw public key for /api/keys.
func (s *Signer) PublicKeyBase64() string {
	return base64.RawURLEncoding.EncodeToString(s.pub)
}

func (s *Signer) Fingerprint() string {
	return Fingerprint(s.pub)
}

func AnchorCommitment(anchor *ProofAnchor) string {
	if anchor == nil || anchor.Txid == "" {
		return ""
	}
	raw := anchor.Txid + ":" + strconv.Itoa(anchor.Vout) + ":" + strconv.FormatInt(anchor.Amount, 10)
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func anchorTextFromCommitment(commitment string) string {
	if commitment == "" {
		return "anchor:none"
	}
	return "anchor:" + commitment
}

// buildClaim deterministically reconstructs the exact sentence NewProof
// signs, from the structured fields alone (using the anchor commitment
// rather than the raw anchor, since GetProof redacts the raw anchor to nil
// until the owner reveals it, while the commitment always stays present).
// VerifyProof uses this to confirm the structured fields actually match what
// was signed, instead of trusting them just because they ride alongside a
// signature that only covers a separate free-text field.
func buildClaim(subject string, threshold int64, exp time.Time, anchorCommitment string) string {
	return "holds at least " + strconv.FormatInt(threshold, 10) + " for " + subject + " until " + exp.Format(time.RFC3339) + " " + anchorTextFromCommitment(anchorCommitment)
}

// checkedPrefix opens every claim that was made after a balance check. Older
// claims open with "holds at least", so the two can never be confused.
const checkedPrefix = "Pagor checked the Bitcoin Cash chain on "

func rfc(t time.Time) string {
	return t.UTC().Truncate(time.Second).Format(time.RFC3339)
}

// ValidSubject keeps the free-text part of a statement to one readable line.
func ValidSubject(subject string) bool {
	if strings.TrimSpace(subject) == "" || len(subject) > 200 || !utf8.ValidString(subject) {
		return false
	}
	for _, r := range subject {
		if !unicode.IsPrint(r) {
			return false
		}
	}
	return true
}

var subjectEscaper = strings.NewReplacer(`\`, `\\`, `"`, `\"`)

func quoteSubject(subject string) string { return `"` + subjectEscaper.Replace(subject) + `"` }

// buildCheckedClaim is the exact sentence signed for a checked statement. The
// subject is free text from the user, so it is quoted: it cannot pretend to be
// part of the sentence around it.
func buildCheckedClaim(subject string, sats int64, checkedAt, exp time.Time) string {
	return checkedPrefix + rfc(checkedAt) + ". The person making this statement signed with a wallet that held at least " +
		strconv.FormatInt(sats, 10) + " sats, confirmed. Valid until " + rfc(exp) + ". Made for: " + quoteSubject(subject)
}

// IsBalanceChecked reports whether the signed claim says a balance was checked.
func IsBalanceChecked(claim string) bool {
	return strings.HasPrefix(claim, checkedPrefix)
}

// VerifyAnchor checks a revealed anchor against the commitment inside the
// signed claim. It does not check that the output exists; the verifier does
// that on a block explorer of their choice.
func VerifyAnchor(p *DisclosureProof, anchor *ProofAnchor) bool {
	if p == nil || p.AnchorCommitment == "" || anchor == nil {
		return false
	}
	return AnchorCommitment(anchor) == p.AnchorCommitment
}

// NewProof signs "holds at least X for subject until expiry" with an optional
// on-chain anchor. The anchor is inside the signed claim, so changing it
// invalidates the signature.
func (s *Signer) NewProof(subject string, threshold int64, days int, anchor *ProofAnchor) *DisclosureProof {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	now := time.Now().UTC()
	exp := now.Add(time.Duration(days) * 24 * time.Hour)
	commitment := AnchorCommitment(anchor)
	claim := buildClaim(subject, threshold, exp, commitment)
	sig := ed25519.Sign(s.priv, []byte(claim))
	return &DisclosureProof{
		ID:                "DP_" + base64.RawURLEncoding.EncodeToString(b),
		Subject:           subject,
		Threshold:         threshold,
		ExpiresAt:         exp,
		CreatedAt:         now,
		Signature:         base64.RawURLEncoding.EncodeToString(sig),
		PublicKey:         base64.RawURLEncoding.EncodeToString(s.pub),
		SignerFingerprint: s.Fingerprint(),
		AnchorCommitment:  commitment,
		Anchor:            anchor,
		Claim:             claim,
	}
}

// VerifyProof checks the signature against the key embedded in the proof and
// confirms the fingerprint matches that key. It does not decide whether the
// verifier trusts the key or the anchor.
func VerifyProof(p *DisclosureProof) bool {
	if p == nil {
		return false
	}
	// The signature only ever covers p.Claim. Subject/Threshold/ExpiresAt/
	// AnchorCommitment ride alongside it in the same JSON object purely for
	// display, so without this check someone holding a validly-signed proof
	// could edit those display fields (bump the threshold, change the
	// subject, extend the expiry) while leaving Claim and Signature
	// untouched: the signature would still verify, showing a cryptographically
	// "valid" signature next to a false claim.
	want := buildClaim(p.Subject, p.Threshold, p.ExpiresAt, p.AnchorCommitment)
	if IsBalanceChecked(p.Claim) {
		want = buildCheckedClaim(p.Subject, p.Threshold, p.CreatedAt, p.ExpiresAt)
	}
	if p.Claim != want {
		return false
	}
	pub, err := base64.RawURLEncoding.DecodeString(p.PublicKey)
	if err != nil || len(pub) != ed25519.PublicKeySize {
		return false
	}
	if Fingerprint(pub) != p.SignerFingerprint {
		return false
	}
	sig, err := base64.RawURLEncoding.DecodeString(p.Signature)
	if err != nil {
		return false
	}
	return ed25519.Verify(pub, []byte(p.Claim), sig)
}

func (s *Signer) Verify(p *DisclosureProof) bool {
	return VerifyProof(p)
}
