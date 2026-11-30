// Wallet page: unlock or lock the device-local Pagor wallet. The passphrase
// decrypts the key in this tab only. It is never stored or sent.

import { hasWallet, storedAddress, unlock, lock, backup } from './wallet-kit.js';

const form = document.getElementById('kit-unlock-form');
if (form) {
  const addressEl = document.getElementById('kit-address');
  const pass = document.getElementById('kit-pass');
  const setupLink = document.getElementById('kit-setup');
  const lockBtn = document.getElementById('kit-lock');
  const backupBtn = document.getElementById('kit-backup');
  const result = document.getElementById('kit-result');

  const render = () => {
    const address = storedAddress();
    if (!address) {
      addressEl.textContent = 'No Pagor wallet on this device yet.';
      form.hidden = true;
      if (setupLink) setupLink.hidden = false;
      return;
    }
    form.hidden = false;
    if (setupLink) setupLink.hidden = true;
    const unlocked = Boolean(window.PagorKeyWallet && window.PagorKeyWallet.connected);
    addressEl.textContent = 'Address: ' + address + (unlocked ? ' (unlocked)' : ' (locked)');
    lockBtn.hidden = !unlocked;
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    result.textContent = 'Unlocking...';
    try {
      const address = await unlock(pass.value);
      pass.value = '';
      result.textContent = 'Unlocked. Address: ' + address + '.';
      render();
      window.dispatchEvent(new CustomEvent('pagor-wallet-ready', {
        detail: { name: 'Pagor wallet', address }
      }));
    } catch (error) {
      result.textContent = error?.message || 'Could not unlock.';
    }
  });

  lockBtn.addEventListener('click', () => {
    lock();
    result.textContent = 'Locked. The key is no longer in memory.';
    render();
    window.dispatchEvent(new CustomEvent('pagor-wallet-disconnect'));
  });

  backupBtn.addEventListener('click', async () => {
    result.textContent = 'Checking passphrase...';
    try {
      const wif = await backup(pass.value);
      result.textContent = 'Backup (store offline, anyone with it controls the funds): ' + wif;
    } catch (error) {
      result.textContent = error?.message || 'Could not read the backup.';
    }
  });

  window.addEventListener('pagor-key-ready', render);
  window.addEventListener('pagor-key-forget', render);
  render();
}
