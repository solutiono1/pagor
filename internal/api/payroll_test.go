package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"usepagor.xyz/pagor/internal/core"
	"usepagor.xyz/pagor/internal/store"
)

func TestPayrollResultAndExport(t *testing.T) {
	s := &Server{Store: store.New()}
	owner := &store.User{Sub: "email:owner@example.com", Email: "owner@example.com", Name: "Owner", Status: "active"}
	s.Store.UpsertUser(owner)
	s.Store.PutSession("owner-token", owner.Sub)

	run := core.NewPayrollRun([]core.PayrollRow{
		{Name: "Ada", Address: "bitcoincash:qp63uahgrxged4z5jswyt5dn5v3lzsem6cy4spdc2h", Amount: 1000},
	})
	run.OwnerSub = owner.Sub
	s.Store.PutRun(run)
	path := "/api/payroll/" + run.ID

	post := func(body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, path+"/result", bytes.NewBufferString(body))
		req.SetPathValue("id", run.ID)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer owner-token")
		rec := httptest.NewRecorder()
		s.PayrollResult(rec, req)
		return rec
	}

	first := post(`{"index":0,"status":"broadcast","txid":"abc123"}`)
	if first.Code != http.StatusOK {
		t.Fatalf("result status = %d: %s", first.Code, first.Body.String())
	}
	var payload map[string]any
	if err := json.Unmarshal(first.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if payload["done"] != true || payload["status"] != "complete" {
		t.Fatalf("run not marked complete: %v", payload)
	}

	duplicate := post(`{"index":0,"status":"broadcast","txid":"different"}`)
	if duplicate.Code != http.StatusBadRequest {
		t.Fatalf("duplicate result status = %d, want 400", duplicate.Code)
	}

	req := httptest.NewRequest(http.MethodGet, path+"/export", nil)
	req.SetPathValue("id", run.ID)
	req.Header.Set("Authorization", "Bearer owner-token")
	rec := httptest.NewRecorder()
	s.PayrollExport(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("export status = %d", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), "abc123") {
		t.Fatalf("export missing txid: %s", rec.Body.String())
	}
	if !strings.HasPrefix(rec.Header().Get("Content-Type"), "text/csv") {
		t.Fatalf("bad content type: %s", rec.Header().Get("Content-Type"))
	}
}

func TestPayrollRejectsOtherOwner(t *testing.T) {
	s := &Server{Store: store.New()}
	owner := &store.User{Sub: "email:owner@example.com", Email: "owner@example.com", Name: "Owner", Status: "active"}
	stranger := &store.User{Sub: "email:stranger@example.com", Email: "stranger@example.com", Name: "Stranger", Status: "active"}
	s.Store.UpsertUser(owner)
	s.Store.UpsertUser(stranger)
	s.Store.PutSession("owner-token", owner.Sub)
	s.Store.PutSession("stranger-token", stranger.Sub)

	run := core.NewPayrollRun([]core.PayrollRow{
		{Name: "Ada", Address: "bitcoincash:qp63uahgrxged4z5jswyt5dn5v3lzsem6cy4spdc2h", Amount: 1000},
	})
	run.OwnerSub = owner.Sub
	s.Store.PutRun(run)
	path := "/api/payroll/" + run.ID

	getReq := httptest.NewRequest(http.MethodGet, path, nil)
	getReq.SetPathValue("id", run.ID)
	getReq.Header.Set("Authorization", "Bearer stranger-token")
	getRec := httptest.NewRecorder()
	s.GetPayroll(getRec, getReq)
	if getRec.Code != http.StatusNotFound {
		t.Fatalf("other owner GetPayroll status = %d, want 404", getRec.Code)
	}

	resultReq := httptest.NewRequest(http.MethodPost, path+"/result", bytes.NewBufferString(`{"index":0,"status":"broadcast","txid":"evil"}`))
	resultReq.SetPathValue("id", run.ID)
	resultReq.Header.Set("Content-Type", "application/json")
	resultReq.Header.Set("Authorization", "Bearer stranger-token")
	resultRec := httptest.NewRecorder()
	s.PayrollResult(resultRec, resultReq)
	if resultRec.Code != http.StatusNotFound {
		t.Fatalf("other owner PayrollResult status = %d, want 404", resultRec.Code)
	}

	exportReq := httptest.NewRequest(http.MethodGet, path+"/export", nil)
	exportReq.SetPathValue("id", run.ID)
	exportReq.Header.Set("Authorization", "Bearer stranger-token")
	exportRec := httptest.NewRecorder()
	s.PayrollExport(exportRec, exportReq)
	if exportRec.Code != http.StatusNotFound {
		t.Fatalf("other owner PayrollExport status = %d, want 404", exportRec.Code)
	}
}
