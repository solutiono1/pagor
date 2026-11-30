package store

import (
	"time"

	"usepagor.xyz/pagor/internal/core"
)

// SessionTTL is how long a session stays valid without activity.
const SessionTTL = 12 * time.Hour

type Store interface {
	PutLink(*core.Link)
	GetLink(string) (*core.Link, bool)
	Links() []*core.Link
	PutRun(*core.PayrollRun)
	GetRun(string) (*core.PayrollRun, bool)
	Runs() []*core.PayrollRun
	PutPrivatePayroll(*core.PrivatePayroll)
	GetPrivatePayroll(string) (*core.PrivatePayroll, bool)
	PutProof(*core.DisclosureProof)
	GetProof(string) (*core.DisclosureProof, bool)
	Proofs() []*core.DisclosureProof
	UpsertUser(*User) (*User, bool)
	UpdateUser(*User)
	User(string) (*User, bool)
	UserByEmail(string) (*User, bool)
	CreateEmailUser(*User, string) (*User, bool)
	PasswordHash(string) (string, bool)
	PutSession(string, string)
	Session(string) (string, bool)
	DeleteSession(string)
	DeleteSessionsForSub(string)
	PurgeAccountsBefore(time.Time) int
	Notifications() []Notification
}
