package store

import (
	"strings"
	"sync"
	"time"

	"usepagor.xyz/pagor/internal/core"
)

type User struct {
	Sub           string     `json:"sub"`
	Email         string     `json:"email"`
	Name          string     `json:"name"`
	WalletAddress string     `json:"walletAddress,omitempty"`
	EvmAddress    string     `json:"evmAddress,omitempty"`
	Status        string     `json:"status,omitempty"`
	DeletedAt     *time.Time `json:"deletedAt,omitempty"`
}

func (u *User) Active() bool {
	return u != nil && (u.Status == "" || u.Status == "active")
}

type Notification struct {
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"createdAt"`
	Read      bool      `json:"read"`
}

type Memory struct {
	mu              sync.RWMutex
	path            string
	signerKey       string
	links           map[string]*core.Link
	runs            map[string]*core.PayrollRun
	privateRuns     map[string]*core.PrivatePayroll
	proofs          map[string]*core.DisclosureProof
	users           map[string]*User
	passwords       map[string]string
	sessions        map[string]string
	sessionSeen     map[string]time.Time
	lastSessionSave time.Time
	notifications   []Notification
}

func New() *Memory {
	return &Memory{
		links:       map[string]*core.Link{},
		runs:        map[string]*core.PayrollRun{},
		privateRuns: map[string]*core.PrivatePayroll{},
		proofs:      map[string]*core.DisclosureProof{},
		users:       map[string]*User{},
		passwords:   map[string]string{},
		sessions:    map[string]string{},
		sessionSeen: map[string]time.Time{},
		notifications: []Notification{
			{ID: "N_1", Title: "Welcome to pagor", Body: "Your private receiving address is ready in Wallet settings.", CreatedAt: time.Now().UTC(), Read: false},
			{ID: "N_2", Title: "BLAZE 2026", Body: "Submissions close 22 November, 14:00 UTC. Ship early and post your demo.", CreatedAt: time.Now().UTC(), Read: false},
		},
	}
}

func (m *Memory) PutLink(l *core.Link) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.links[l.ID] = l
	m.saveLocked()
}

func (m *Memory) GetLink(id string) (*core.Link, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	l, ok := m.links[id]
	return l, ok
}

func (m *Memory) Links() []*core.Link {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make([]*core.Link, 0, len(m.links))
	for _, l := range m.links {
		out = append(out, l)
	}
	return out
}

func (m *Memory) PutRun(r *core.PayrollRun) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.runs[r.ID] = r
	m.saveLocked()
}

func (m *Memory) GetRun(id string) (*core.PayrollRun, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	r, ok := m.runs[id]
	return r, ok
}

func (m *Memory) Runs() []*core.PayrollRun {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make([]*core.PayrollRun, 0, len(m.runs))
	for _, r := range m.runs {
		out = append(out, r)
	}
	return out
}

func (m *Memory) PutPrivatePayroll(p *core.PrivatePayroll) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.privateRuns[p.ID] = p
	_ = m.saveLocked()
}

func (m *Memory) GetPrivatePayroll(id string) (*core.PrivatePayroll, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	p, ok := m.privateRuns[id]
	return p, ok
}

func (m *Memory) PutProof(p *core.DisclosureProof) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.proofs[p.ID] = p
	m.saveLocked()
}

func (m *Memory) GetProof(id string) (*core.DisclosureProof, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	p, ok := m.proofs[id]
	return p, ok
}

func (m *Memory) Proofs() []*core.DisclosureProof {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make([]*core.DisclosureProof, 0, len(m.proofs))
	for _, p := range m.proofs {
		out = append(out, p)
	}
	return out
}

func (m *Memory) UpsertUser(u *User) (*User, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	existing, exists := m.users[u.Sub]
	if exists && u.WalletAddress == "" {
		u.WalletAddress = existing.WalletAddress
	}
	if exists && u.EvmAddress == "" {
		u.EvmAddress = existing.EvmAddress
	}
	m.users[u.Sub] = u
	m.saveLocked()
	return u, !exists
}

func (m *Memory) User(sub string) (*User, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	u, ok := m.users[sub]
	return u, ok
}

func (m *Memory) UserByEmail(email string) (*User, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	for _, u := range m.users {
		if strings.EqualFold(u.Email, email) {
			return u, true
		}
	}
	return nil, false
}

func (m *Memory) CreateEmailUser(u *User, hash string) (*User, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, exists := m.users[u.Sub]; exists {
		return nil, false
	}
	for _, existing := range m.users {
		if strings.EqualFold(existing.Email, u.Email) {
			return nil, false
		}
	}
	m.users[u.Sub] = u
	m.passwords[u.Sub] = hash
	_ = m.saveLocked()
	return u, true
}

func (m *Memory) PasswordHash(sub string) (string, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	h, ok := m.passwords[sub]
	return h, ok
}

func (m *Memory) PutSession(token, sub string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sessions[token] = sub
	m.sessionSeen[token] = time.Now().UTC()
	m.saveLocked()
}

func (m *Memory) Session(token string) (string, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	sub, ok := m.sessions[token]
	if !ok {
		return "", false
	}
	seen, hasSeen := m.sessionSeen[token]
	if hasSeen && time.Since(seen) > SessionTTL {
		delete(m.sessions, token)
		delete(m.sessionSeen, token)
		m.saveLocked()
		return "", false
	}
	m.sessionSeen[token] = time.Now().UTC()
	if time.Since(m.lastSessionSave) > 5*time.Minute {
		m.lastSessionSave = time.Now().UTC()
		m.saveLocked()
	}
	return sub, true
}

func (m *Memory) DeleteSession(token string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.sessions, token)
	delete(m.sessionSeen, token)
	m.saveLocked()
}

func (m *Memory) UpdateUser(u *User) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.users[u.Sub]; !ok {
		return
	}
	m.users[u.Sub] = u
	_ = m.saveLocked()
}

func (m *Memory) DeleteSessionsForSub(sub string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for token, owner := range m.sessions {
		if owner == sub {
			delete(m.sessions, token)
			delete(m.sessionSeen, token)
		}
	}
	_ = m.saveLocked()
}

func (m *Memory) PurgeAccountsBefore(before time.Time) int {
	m.mu.Lock()
	defer m.mu.Unlock()
	count := 0
	for sub, u := range m.users {
		if u.Status != "deleted" || u.DeletedAt == nil || !u.DeletedAt.Before(before) {
			continue
		}
		delete(m.users, sub)
		for token, owner := range m.sessions {
			if owner == sub {
				delete(m.sessions, token)
			}
		}
		for id, link := range m.links {
			if link.OwnerSub == sub {
				delete(m.links, id)
			}
		}
		for id, run := range m.runs {
			if run.OwnerSub == sub {
				delete(m.runs, id)
			}
		}
		for id, proof := range m.proofs {
			if proof.OwnerSub == sub {
				delete(m.proofs, id)
			}
		}
		for id, run := range m.privateRuns {
			if run.OwnerSub == sub {
				delete(m.privateRuns, id)
			}
		}
		count++
	}
	if count > 0 {
		_ = m.saveLocked()
	}
	return count
}

func (m *Memory) Notifications() []Notification {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return append([]Notification(nil), m.notifications...)
}
