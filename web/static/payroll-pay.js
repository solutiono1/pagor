// Payroll run review + pay. There are two kinds of run this page can open:
//
//   PP_... -- a private payroll (the one the in-app /payroll form creates).
//   The server only ever holds an opaque encrypted blob -- no name, address
//   or amount. This page decrypts it locally with the passphrase the user
//   typed at upload, then tracks pay status for that device, in that
//   device's storage only. The server never learns it either.
//
//   PR_... -- a plain payroll run (created via the SDK's uploadPayroll,
//   which stores rows in the clear for teams that don't need the private
//   path). The server already tracks status for these, so this page just
//   reads and reports through the existing payroll API.
//
// Either way, paying signs and broadcasts for real with window.PagorSigner,
// one row at a time, after the usual contextual wallet unlock.

import { decryptRows } from './private-payroll.js';

const API = () => window.PAGOR_API_BASE || '';

const runMatch = /^\/payroll\/(?!new$)([^/]+)$/.exec(location.pathname);
const runId = runMatch ? decodeURIComponent(runMatch[1]) : null;
const subEl = document.getElementById('run-sub');
const rowsEl = document.getElementById('run-rows');
const payAllBtn = document.getElementById('run-pay-all');
const exportLink = document.getElementById('run-export');
const statusEl = document.getElementById('run-pay-status');

if (runId && subEl && rowsEl) {
  const token = localStorage.getItem('pagor_session');
  const H = { Authorization: 'Bearer ' + token };
  const isPrivate = runId.startsWith('PP_');
  const LOCAL_KEY = 'pagor_private_payroll_' + runId;

  let rows = null; // [{name, address, amount}]
  let results = null; // [{index, status, txid, error}]

  const money = (sats) => (Number(sats) / 100000000).toFixed(8) + ' BCH';
  const total = () => rows.reduce((sum, row) => sum + row.amount, 0);

  function loadLocalResults() {
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed) && parsed.length === rows.length) return parsed;
    } catch (error) {}
    return rows.map((_, index) => ({ index, status: 'pending', txid: '', error: '' }));
  }

  function saveLocalResults() {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(results)); } catch (error) {}
  }

  function exportCsv() {
    const lines = ['name,address,amount,status,txid'];
    rows.forEach((row, index) => {
      const result = results[index] || {};
      lines.push([row.name, row.address, row.amount, result.status || 'pending', result.txid || ''].join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    return URL.createObjectURL(blob);
  }

  function renderStatus(result) {
    if (result.status === 'broadcast') return 'Paid · ' + (result.txid || '').slice(0, 10) + '...';
    if (result.status === 'failed') return 'Failed: ' + (result.error || 'unknown error');
    return result.status;
  }

  function render() {
    if (!rows || !results) return;
    const pending = results.filter((r) => r.status === 'pending' || r.status === 'failed').length;
    subEl.textContent = rows.length + ' recipient' + (rows.length === 1 ? '' : 's') + ' · ' + money(total()) + ' total';
    if (payAllBtn) payAllBtn.disabled = pending === 0;
    if (exportLink) {
      if (isPrivate) {
        exportLink.href = exportCsv();
        exportLink.download = 'pagor-payroll-' + runId + '.csv';
      } else {
        exportLink.href = API() + '/api/payroll/' + encodeURIComponent(runId) + '/export';
      }
    }
    rowsEl.textContent = '';
    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'No recipients in this run';
      rowsEl.appendChild(empty);
      return;
    }
    rows.forEach((row, index) => {
      const result = results[index];
      const rowEl = document.createElement('div');
      rowEl.className = 'chain-row';
      const main = document.createElement('div');
      main.className = 'chain-main';
      const name = document.createElement('b');
      name.textContent = row.name || row.address;
      const meta = document.createElement('span');
      meta.className = 'chain-meta';
      meta.textContent = row.address + ' · ' + money(row.amount);
      main.append(name, meta);
      const actions = document.createElement('div');
      actions.className = 'chain-actions';
      const status = document.createElement('span');
      status.className = 'chain-status';
      status.textContent = renderStatus(result);
      actions.appendChild(status);
      if (result.status === 'pending' || result.status === 'failed') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-line btn-sm';
        btn.textContent = result.status === 'failed' ? 'Retry' : 'Pay';
        btn.addEventListener('click', () => payOne(index));
        actions.appendChild(btn);
      }
      rowEl.append(main, actions);
      rowsEl.appendChild(rowEl);
    });
  }

  async function reportResult(index, status, txid, error) {
    results[index] = { index, status, txid: txid || '', error: error || '' };
    if (isPrivate) {
      saveLocalResults();
      return;
    }
    try {
      const res = await fetch(API() + '/api/payroll/' + encodeURIComponent(runId) + '/result', {
        method: 'POST',
        headers: { ...H, 'Content-Type': 'application/json' },
        body: JSON.stringify({ index, status, txid, error })
      });
      const data = await res.json();
      if (res.ok && data.result) {
        results[index] = { index, status: data.result.status, txid: data.result.txid || '', error: data.result.error || '' };
      }
    } catch (error) {
      // The payout already happened on-chain if we got this far; a failed
      // report just means a reload is needed to see the recorded status.
    }
  }

  async function payOne(index) {
    const result = results[index];
    const row = rows[index];
    if (!result || !row || (result.status !== 'pending' && result.status !== 'failed')) return;
    if (!window.PagorSigner) {
      statusEl.textContent = 'Signer is not loaded. Reload the page.';
      return;
    }
    if (!window.PagorUnlock) {
      statusEl.textContent = 'Unlock your Pagor wallet to pay.';
      return;
    }
    const unlocked = await window.PagorUnlock.request('Enter your passphrase to sign and send payroll payouts.');
    if (!unlocked) return;
    statusEl.textContent = 'Paying ' + (row.name || row.address) + '...';
    try {
      const review = await window.PagorSigner.review({ to: row.address, amountSats: row.amount });
      const built = await window.PagorSigner.build(review);
      const signed = await window.PagorSigner.sign(review, built);
      const txid = await window.PagorSigner.broadcast(signed);
      await reportResult(index, 'broadcast', txid, '');
      statusEl.textContent = 'Paid ' + (row.name || row.address) + '. Transaction id: ' + txid;
    } catch (error) {
      await reportResult(index, 'failed', '', error?.message || 'Payment failed');
      statusEl.textContent = 'Could not pay ' + (row.name || row.address) + ': ' + (error?.message || 'unknown error');
    }
    render();
  }

  function renderUnlockForm(blob) {
    rowsEl.textContent = '';
    const form = document.createElement('form');
    form.style.display = 'grid';
    form.style.gap = '10px';
    form.style.maxWidth = '420px';
    const label = document.createElement('label');
    label.className = 'field';
    const span = document.createElement('span');
    span.textContent = 'Payroll encryption passphrase';
    const input = document.createElement('input');
    input.type = 'password';
    input.required = true;
    input.placeholder = 'The passphrase you used to upload this payroll';
    label.append(span, input);
    const btn = document.createElement('button');
    btn.className = 'btn btn-black';
    btn.type = 'submit';
    btn.textContent = 'Decrypt and review';
    form.append(label, btn);
    rowsEl.appendChild(form);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        rows = await decryptRows(blob, input.value);
        results = loadLocalResults();
        subEl.textContent = '';
        render();
      } catch (error) {
        statusEl.textContent = 'Wrong passphrase, or this payroll could not be decrypted on this device.';
      }
    });
  }

  async function loadPrivate() {
    try {
      const res = await fetch(API() + '/api/private-payroll/' + encodeURIComponent(runId), { headers: H });
      if (!res.ok) {
        subEl.textContent = 'This payroll run was not found.';
        return;
      }
      const blob = await res.json();
      subEl.textContent = 'This payroll is encrypted on your device. Enter the passphrase to review and pay it.';
      renderUnlockForm(blob);
    } catch (error) {
      subEl.textContent = 'Could not load this payroll run.';
    }
  }

  async function loadPlain() {
    try {
      const res = await fetch(API() + '/api/payroll/' + encodeURIComponent(runId), { headers: H });
      if (!res.ok) {
        subEl.textContent = 'This payroll run was not found.';
        return;
      }
      const run = await res.json();
      rows = (run.results || []).map((r) => ({ name: r.name, address: r.address, amount: r.amount }));
      results = (run.results || []).map((r) => ({ index: r.index, status: r.status, txid: r.txid || '', error: r.error || '' }));
      render();
    } catch (error) {
      subEl.textContent = 'Could not load this payroll run.';
    }
  }

  if (payAllBtn) {
    payAllBtn.addEventListener('click', async () => {
      if (!results) return;
      payAllBtn.disabled = true;
      const pendingIndexes = results
        .filter((r) => r.status === 'pending' || r.status === 'failed')
        .map((r) => r.index);
      for (const index of pendingIndexes) {
        await payOne(index);
      }
    });
  }

  if (isPrivate) loadPrivate();
  else loadPlain();
}
