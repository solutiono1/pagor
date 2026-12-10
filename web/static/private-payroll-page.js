// Private payroll page flow: CSV is parsed and encrypted on this device. The
// server receives only the ciphertext blob, never names, addresses or amounts.

import { encryptRows, decryptRows, parsePayrollCsv } from './private-payroll.js';

const form = document.getElementById('pay-form');
if (form) {
  const API = window.PAGOR_API_BASE || '';
  const token = localStorage.getItem('pagor_session');
  const result = document.getElementById('pay-result');
  const summary = document.getElementById('pay-summary');
  const payLink = document.getElementById('pay-link');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = form.elements.namedItem('csv')?.files?.[0];
    const passphrase = document.getElementById('pay-passphrase')?.value || '';
    if (!file) return;
    try {
      delete summary.dataset.tone;
      const rows = parsePayrollCsv(await file.text());
      const payload = await encryptRows(rows, passphrase);
      const res = await fetch(API + '/api/private-payroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || 'Upload failed');

      // Decrypt locally to show the user what they stored. The server cannot.
      const saved = await fetch(API + '/api/private-payroll/' + data.id, {
        headers: { Authorization: 'Bearer ' + token }
      });
      const blob = await saved.json();
      const plain = await decryptRows(blob, passphrase);
      const total = plain.reduce((sum, row) => sum + row.amount, 0);
      result.hidden = false;
      summary.textContent = plain.length + ' recipients · total ' + total + ' sats · encrypted id ' + data.id;
      if (payLink) {
        payLink.href = '/payroll/' + data.id;
        payLink.hidden = false;
      }
    } catch (error) {
      if (payLink) payLink.hidden = true;
      summary.dataset.tone = 'error';
      summary.textContent = error?.message || 'Could not prepare the payroll.';
      result.hidden = false;
    }
  });
}
