// A single, reusable "unlock your Pagor wallet" prompt. It only ever
// appears when something actually needs the decrypted key -- sending a
// payment, or (once built) paying a payroll. It is never a standing part
// of the page: the passphrase was asked once at onboarding, and from then
// on it only comes back at the moment it's actually needed.

import * as bchKit from './wallet-kit.js';
import * as evmKit from './evm-kit.js';

const KEYS = [
  { label: 'BCH', kit: bchKit },
  { label: 'EVM (Arc, Base)', kit: evmKit }
];

const backdrop = document.getElementById('unlock-modal');
if (backdrop) {
  const form = document.getElementById('unlock-modal-form');
  const pass = document.getElementById('unlock-modal-pass');
  const note = document.getElementById('unlock-modal-note');
  const result = document.getElementById('unlock-modal-result');
  const cancelBtn = document.getElementById('unlock-modal-cancel');
  let resolveRequest = null;

  const close = (outcome) => {
    backdrop.hidden = true;
    pass.value = '';
    result.textContent = '';
    delete result.dataset.tone;
    if (resolveRequest) {
      const resolve = resolveRequest;
      resolveRequest = null;
      resolve(outcome);
    }
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const passphrase = pass.value;
    delete result.dataset.tone;
    result.textContent = 'Unlocking...';
    let anyUnlocked = false;
    let anyPresent = false;
    for (const { kit } of KEYS) {
      if (!kit.hasWallet()) continue;
      anyPresent = true;
      try {
        await kit.unlock(passphrase);
        anyUnlocked = true;
      } catch (error) {}
    }
    if (!anyPresent) {
      result.dataset.tone = 'error';
      result.textContent = 'No Pagor wallet on this device yet.';
      return;
    }
    if (!anyUnlocked) {
      result.dataset.tone = 'error';
      result.textContent = 'Wrong passphrase.';
      return;
    }
    window.dispatchEvent(new CustomEvent('pagor-wallet-ready', {}));
    close(true);
  });

  cancelBtn.addEventListener('click', () => close(false));
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close(false);
  });

  window.PagorUnlock = {
    // Shows the modal and resolves true once at least one Pagor key is
    // unlocked, or false if the user cancels. If a key is already
    // unlocked, resolves true immediately without showing anything.
    request(message) {
      const alreadyUnlocked = KEYS.some(({ kit }) => kit.hasWallet() && kit.isUnlocked());
      if (alreadyUnlocked) return Promise.resolve(true);
      note.textContent = message || 'One passphrase unlocks every key you set up at onboarding.';
      backdrop.hidden = false;
      pass.value = '';
      result.textContent = '';
      delete result.dataset.tone;
      pass.focus();
      return new Promise((resolve) => {
        resolveRequest = resolve;
      });
    }
  };
}
