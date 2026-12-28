// Fetches a public proof and verifies its signature in the browser. The
// verifier's trust decision stays with the verifier.

import { verifyProof, anchorSummary, readCheckedClaim } from './proof-verify.js';

const claimEl = document.getElementById('claim');
if (claimEl) {
  const API = window.PAGOR_API_BASE || '';
  const id = decodeURIComponent(location.pathname.split('/').pop() || '');
  const setText = (elementId, text) => {
    const el = document.getElementById(elementId);
    if (el) el.textContent = text;
  };

  fetch(API + '/api/proofs/' + encodeURIComponent(id))
    .then((r) => r.json())
    .then(async (proof) => {
      if (proof.error) {
        claimEl.textContent = 'Statement not found.';
        setText('verify-status', 'No statement to verify.');
        return;
      }
      const checked = readCheckedClaim(proof.claim);
      claimEl.textContent = checked
        ? 'This person\'s wallet held at least ' + checked.sats / 1e8 + ' BCH when Pagor checked it.'
        : proof.claim || 'Signed statement';
      const expires = checked ? checked.expiresAt : new Date(proof.expiresAt || NaN);
      setText('subject', (checked ? checked.subject : proof.subject) || '-');
      setText('threshold', checked ? (checked.sats / 1e8).toFixed(8) + ' BCH' : String(proof.threshold ?? '-') + ' (typed in, not checked)');
      setText('checked', checked ? checked.checkedAt.toLocaleString() : 'Never');
      setText('expires', Number.isNaN(expires.getTime()) ? '-' : expires.toLocaleString());
      setText('signed-text', proof.claim || '-');
      setText('signature', proof.signature || '-');
      setText('publickey', proof.publicKey || '-');
      setText('fingerprint', proof.signerFingerprint || 'not supplied');
      setText('commitment', proof.anchorCommitment || 'none');
      setText('anchor-note', checked ? 'This was true when it was checked. The money may have moved since.' : anchorSummary(proof));

      const valid = await verifyProof(proof);
      const expired = !(expires.getTime() > Date.now());
      const status = document.getElementById('verify-status');
      status.textContent = !valid ? 'SIGNATURE INVALID. Do not rely on this statement.'
        : !checked ? 'BALANCE NOT CHECKED. This older statement repeats a number its maker typed in. Ask for a new proof.'
          : expired ? 'EXPIRED. Ask for a new proof.'
            : 'Signature valid. Pagor checked this balance on the chain.';
      status.dataset.tone = valid && checked && !expired ? 'ok' : 'error';

      const pinBtn = document.getElementById('pin-key');
      if (pinBtn && proof.signerFingerprint) {
        pinBtn.hidden = false;
        const key = 'pagor_pinned_' + proof.signerFingerprint;
        if (localStorage.getItem(key)) {
          pinBtn.textContent = 'Key already pinned on this device';
          pinBtn.disabled = true;
        }
        pinBtn.onclick = () => {
          localStorage.setItem(key, proof.publicKey);
          pinBtn.textContent = 'Key pinned on this device';
          pinBtn.disabled = true;
          setText('trust-note', 'This key is pinned on this device. Future statements with the same fingerprint can be compared to it.');
        };
      }
    })
    .catch(() => {
      claimEl.textContent = 'The statement could not be loaded. Check your connection and reload.';
    });
}
