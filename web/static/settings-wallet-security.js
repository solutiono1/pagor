// Settings: back up whichever Pagor-held key(s) exist, or lock them now
// (useful before handing a device to someone else, or stepping away). This
// is the one place the passphrase/backup UI lives outside of the one-time
// onboarding and the contextual send-unlock -- a deliberate, occasional
// action, not something that sits on the main Wallet page.

import * as bchKit from './wallet-kit.js';
import * as evmKit from './evm-kit.js';

const card = document.getElementById('wallet-security-card');
if (card) {
  const KEYS = [
    { label: 'BCH', kit: bchKit },
    { label: 'EVM (Arc, Base)', kit: evmKit }
  ];
  const present = KEYS.filter((k) => k.kit.hasWallet());
  card.hidden = present.length === 0;

  const pass = document.getElementById('settings-backup-pass');
  const showBtn = document.getElementById('settings-backup-show');
  const lockBtn = document.getElementById('settings-lock-now');
  const resultEl = document.getElementById('settings-backup-result');

  showBtn.addEventListener('click', async () => {
    resultEl.textContent = '';
    resultEl.style.color = '';
    const passphrase = pass.value;
    if (passphrase.length < 10) {
      resultEl.style.color = '#B23A3A';
      resultEl.textContent = 'Enter your wallet passphrase.';
      return;
    }
    for (const { label, kit } of present) {
      try {
        const secret = await kit.backup(passphrase);
        const box = document.createElement('div');
        const note = document.createElement('p');
        note.className = 'record-note';
        note.textContent = label + ' (store offline, anyone with it controls the funds):';
        const ta = document.createElement('textarea');
        ta.readOnly = true;
        ta.value = secret;
        ta.style.cssText = "width:100%;height:60px;font:12px 'JetBrains Mono',monospace;padding:10px;border:1px solid var(--hair);border-radius:10px;background:var(--surface);margin-top:4px";
        box.append(note, ta);
        resultEl.appendChild(box);
      } catch (error) {
        const line = document.createElement('p');
        line.className = 'record-note';
        line.dataset.tone = 'error';
        line.textContent = label + ': ' + (error?.message || 'could not read the backup');
        resultEl.appendChild(line);
      }
    }
    pass.value = '';
  });

  lockBtn.addEventListener('click', () => {
    for (const { kit } of present) kit.lock();
    resultEl.textContent = '';
    const line = document.createElement('p');
    line.className = 'record-note';
    line.textContent = 'Locked. No key is in memory on this device.';
    resultEl.appendChild(line);
    window.dispatchEvent(new CustomEvent('pagor-wallet-disconnect'));
  });

  // Change passphrase: re-encrypts each stored key under a new passphrase.
  // Requires the current passphrase -- there is no reset without it, by
  // design, since the key only ever exists on this device.
  const changeCard = document.getElementById('wallet-passphrase-card');
  if (changeCard) {
    changeCard.hidden = present.length === 0;
    const oldPass = document.getElementById('change-pass-old');
    const newPass = document.getElementById('change-pass-new');
    const confirmPass = document.getElementById('change-pass-confirm');
    const changeBtn = document.getElementById('change-pass-btn');
    const changeResult = document.getElementById('change-pass-result');

    changeBtn.addEventListener('click', async () => {
      changeResult.textContent = '';
      delete changeResult.dataset.tone;
      if (newPass.value.length < 10) {
        changeResult.dataset.tone = 'error';
        changeResult.textContent = 'Use at least 10 characters for the new passphrase.';
        return;
      }
      if (newPass.value !== confirmPass.value) {
        changeResult.dataset.tone = 'error';
        changeResult.textContent = 'New passphrase and confirmation do not match.';
        return;
      }
      changeResult.textContent = 'Changing...';
      let anyChanged = false;
      let anyWrong = false;
      for (const { kit } of present) {
        try {
          await kit.changePassphrase(oldPass.value, newPass.value);
          anyChanged = true;
        } catch (error) {
          anyWrong = true;
        }
      }
      oldPass.value = '';
      newPass.value = '';
      confirmPass.value = '';
      if (!anyChanged) {
        changeResult.dataset.tone = 'error';
        changeResult.textContent = anyWrong ? 'Wrong current passphrase.' : 'Could not change the passphrase.';
        return;
      }
      changeResult.dataset.tone = 'ok';
      changeResult.textContent = anyWrong
        ? 'Changed for the key(s) that matched. One key had a different passphrase and was left as-is.'
        : 'Passphrase changed for all key(s) on this device.';
    });
  }
}
