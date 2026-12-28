// Creates a balance proof. The wallet signs the request to show it owns the
// address, and the server reads the chain before it signs the statement.

import { loadConfig, unlockBch } from './private-pay-client.js';
import { readCheckedClaim } from './proof-verify.js';

const form = document.getElementById('proof-form');
if (form) {
  const API = window.PAGOR_API_BASE || '';
  const result = document.getElementById('proof-result');
  const auth = { Authorization: 'Bearer ' + localStorage.getItem('pagor_session') };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('[type=submit]');
    button.disabled = true;
    result.textContent = 'Checking your balance...';
    try {
      const subject = document.getElementById('psubject').value.trim();
      const threshold = Math.round(Number(document.getElementById('pthreshold').value) * 1e8);
      const expiresInDays = Number(document.getElementById('pdays').value);
      if (!Number.isSafeInteger(threshold) || threshold <= 0) throw new Error('Enter an amount greater than zero.');
      await loadConfig();
      await unlockBch('Enter your passphrase to sign this proof. No money moves.');
      const me = await (await fetch(API + '/api/me', { headers: auth })).json();
      const address = window.PagorKeyWallet.address;
      const signedAt = new Date().toISOString().slice(0, 19) + 'Z';
      const signature = await window.PagorKeyWallet.signText(
        'Pagor balance proof\nAccount: ' + me.sub + '\nMade for: ' + subject + '\nAt least: ' + threshold
        + ' sats\nValid for: ' + expiresInDays + ' days\nWallet: ' + address + '\nTime: ' + signedAt
      );
      const res = await fetch(API + '/api/disclose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...auth },
        body: JSON.stringify({ subject, threshold, expiresInDays, address, signedAt, signature })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || 'Could not create the proof.');
      if (!readCheckedClaim(data.claim)) throw new Error('Pagor did not confirm a balance check, so do not share this proof.');
      const url = location.origin + data.verifyUrl;
      const link = document.createElement('a');
      link.href = url;
      link.textContent = url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.style.cssText = 'color:var(--blue);word-break:break-all';
      result.replaceChildren('Balance confirmed. Share this proof: ', link);
    } catch (error) {
      result.textContent = error?.message || 'Could not create the proof.';
    }
    button.disabled = false;
  });
}
