// Wallet page: unlock or lock whichever Pagor-held keys exist on this
// device (BCH, EVM, or both) with one passphrase. The passphrase decrypts
// the key(s) in this tab only. It is never stored or sent.

import * as bchKit from './wallet-kit.js';
import * as evmKit from './evm-kit.js';

const form = document.getElementById('kit-unlock-form');
if (form) {
  const addressesEl = document.getElementById('kit-addresses');
  const pass = document.getElementById('kit-pass');
  const setupLink = document.getElementById('kit-setup');
  const lockBtn = document.getElementById('kit-lock');
  const backupBtn = document.getElementById('kit-backup');
  const result = document.getElementById('kit-result');

  const KEYS = [
    { label: 'BCH', kit: bchKit },
    { label: 'EVM (Arc, Base)', kit: evmKit }
  ];

  const render = () => {
    const present = KEYS.filter((k) => k.kit.hasWallet());
    if (present.length === 0) {
      addressesEl.textContent = 'No Pagor wallet on this device yet.';
      form.hidden = true;
      if (setupLink) setupLink.hidden = false;
      return;
    }
    form.hidden = false;
    if (setupLink) setupLink.hidden = true;
    addressesEl.textContent = '';
    let anyUnlocked = false;
    for (const { label, kit } of present) {
      const unlocked = kit.isUnlocked();
      if (unlocked) anyUnlocked = true;
      const line = document.createElement('div');
      line.textContent = label + ': ' + kit.storedAddress() + (unlocked ? ' (unlocked)' : ' (locked)');
      addressesEl.appendChild(line);
    }
    lockBtn.hidden = !anyUnlocked;
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    result.textContent = 'Unlocking...';
    const passphrase = pass.value;
    pass.value = '';
    const outcomes = [];
    for (const { label, kit } of KEYS) {
      if (!kit.hasWallet()) continue;
      try {
        const address = await kit.unlock(passphrase);
        outcomes.push(label + ' unlocked (' + address + ')');
        window.dispatchEvent(new CustomEvent('pagor-wallet-ready', { detail: { name: label, address } }));
      } catch (error) {
        outcomes.push(label + ': ' + (error?.message || 'could not unlock'));
      }
    }
    result.textContent = outcomes.join(' · ') || 'No Pagor wallet on this device yet.';
    render();
  });

  lockBtn.addEventListener('click', () => {
    for (const { kit } of KEYS) {
      if (kit.hasWallet()) kit.lock();
    }
    result.textContent = 'Locked. No key is in memory.';
    render();
    window.dispatchEvent(new CustomEvent('pagor-wallet-disconnect'));
  });

  backupBtn.addEventListener('click', async () => {
    result.textContent = 'Checking passphrase...';
    const passphrase = pass.value;
    const lines = [];
    for (const { label, kit } of KEYS) {
      if (!kit.hasWallet()) continue;
      try {
        const secret = await kit.backup(passphrase);
        lines.push(label + ' (store offline, anyone with it controls the funds): ' + secret);
      } catch (error) {
        lines.push(label + ': ' + (error?.message || 'could not read the backup'));
      }
    }
    result.textContent = lines.join(' · ') || 'No Pagor wallet on this device yet.';
  });

  window.addEventListener('pagor-key-ready', render);
  window.addEventListener('pagor-key-forget', render);
  window.addEventListener('pagor-evm-key-ready', render);
  window.addEventListener('pagor-evm-key-forget', render);
  render();
}
