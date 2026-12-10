// Wallet page: offers to set up whichever Pagor-held key is still missing
// on this device (an account made before a chain existed, or one that
// only set up one chain at onboarding). It never shows a standing unlock
// form -- that only ever appears contextually, via unlock-modal.js, right
// when an action actually needs the decrypted key.

import * as bchKit from './wallet-kit.js';
import * as evmKit from './evm-kit.js';

const card = document.getElementById('kit-card');
if (card) {
  const addressesEl = document.getElementById('kit-addresses');
  const setupLink = document.getElementById('kit-setup');
  const missingEl = document.getElementById('kit-missing');

  const KEYS = [
    { id: 'bch', label: 'BCH', kit: bchKit, keyLabel: 'WIF private key', keyPlaceholder: 'K... or L... or c...' },
    { id: 'evm', label: 'EVM (Arc, Base)', kit: evmKit, keyLabel: 'EVM private key', keyPlaceholder: '0x...' }
  ];

  const renderMissing = () => {
    missingEl.textContent = '';
    const missing = KEYS.filter((k) => !k.kit.hasWallet());

    for (const entry of missing) {
      const box = document.createElement('div');
      box.className = 'card';
      box.style.cssText = 'padding:14px;border-style:dashed';

      const title = document.createElement('p');
      title.innerHTML = '<b>' + entry.label + '</b> is not set up on this device yet.';
      box.appendChild(title);

      const choiceRow = document.createElement('div');
      choiceRow.style.cssText = 'display:flex;gap:8px;margin-top:8px';
      const createBtn = document.createElement('button');
      createBtn.type = 'button'; createBtn.className = 'btn btn-line btn-sm'; createBtn.textContent = 'Create';
      const importBtn = document.createElement('button');
      importBtn.type = 'button'; importBtn.className = 'btn btn-line btn-sm'; importBtn.textContent = 'Import';
      choiceRow.append(createBtn, importBtn);
      box.appendChild(choiceRow);

      const addForm = document.createElement('div');
      addForm.hidden = true;
      addForm.style.cssText = 'display:grid;gap:10px;margin-top:10px;max-width:420px';

      const keyField = document.createElement('label');
      keyField.className = 'field'; keyField.hidden = true;
      keyField.innerHTML = '<span>' + entry.keyLabel + '</span>';
      const keyInput = document.createElement('input');
      keyInput.type = 'password'; keyInput.autocomplete = 'off'; keyInput.spellcheck = false;
      keyInput.placeholder = entry.keyPlaceholder;
      keyField.appendChild(keyInput);

      const passField = document.createElement('label');
      passField.className = 'field';
      passField.innerHTML = '<span>Wallet passphrase</span>';
      const passInput = document.createElement('input');
      passInput.type = 'password'; passInput.minLength = 10;
      passInput.placeholder = KEYS.some((k) => k.kit.hasWallet()) ? 'Use the same passphrase as your existing wallet' : 'At least 10 characters';
      passField.appendChild(passInput);

      const submitBtn = document.createElement('button');
      submitBtn.type = 'button'; submitBtn.className = 'btn btn-blue btn-sm'; submitBtn.textContent = 'Add ' + entry.label;

      const addResult = document.createElement('p');
      addResult.className = 'record-note'; addResult.setAttribute('role', 'status');

      addForm.append(keyField, passField, submitBtn, addResult);
      box.appendChild(addForm);
      missingEl.appendChild(box);

      let mode = null;
      const openForm = (chosen) => {
        mode = chosen;
        addForm.hidden = false;
        keyField.hidden = chosen !== 'import';
      };
      createBtn.onclick = () => openForm('create');
      importBtn.onclick = () => openForm('import');

      submitBtn.onclick = async () => {
        const passphrase = passInput.value;
        if (passphrase.length < 10) {
          addResult.textContent = 'Use at least 10 characters for the passphrase.';
          return;
        }
        if (mode === 'import' && !keyInput.value.trim()) {
          addResult.textContent = 'Enter your ' + entry.keyLabel + '.';
          return;
        }
        // One passphrase is supposed to unlock every key on this device. If
        // another key already exists, verify this passphrase actually opens
        // it before using it to encrypt the new one -- otherwise a typo here
        // silently creates a second key under a different passphrase, and
        // the "one passphrase" promise becomes false without anyone noticing.
        const existing = KEYS.find((k) => k.id !== entry.id && k.kit.hasWallet());
        if (existing) {
          try {
            await existing.kit.unlock(passphrase);
          } catch (error) {
            addResult.textContent = 'Wrong passphrase. Enter the one that unlocks your existing ' + existing.label + ' wallet -- every key on this device must share it.';
            return;
          }
        }
        submitBtn.disabled = true;
        addResult.textContent = 'Setting up...';
        try {
          if (mode === 'create') {
            await entry.kit.create(passphrase);
          } else {
            await entry.kit.importAndStore(keyInput.value.trim(), passphrase);
          }
          keyInput.value = '';
          passInput.value = '';
          addResult.textContent = entry.label + ' is set up.';
          window.dispatchEvent(new CustomEvent('pagor-wallet-ready', { detail: { name: entry.label } }));
          render();
        } catch (error) {
          addResult.textContent = error?.message || 'Could not set this up.';
        } finally {
          submitBtn.disabled = false;
        }
      };
    }
  };

  const render = () => {
    const present = KEYS.filter((k) => k.kit.hasWallet());
    const missing = KEYS.filter((k) => !k.kit.hasWallet());

    if (present.length === 0) {
      card.hidden = false;
      addressesEl.hidden = true;
      setupLink.hidden = false;
      missingEl.textContent = '';
      return;
    }
    addressesEl.hidden = true;
    setupLink.hidden = true;
    renderMissing();
    card.hidden = missing.length === 0;
  };

  window.addEventListener('pagor-key-ready', render);
  window.addEventListener('pagor-key-forget', render);
  window.addEventListener('pagor-evm-key-ready', render);
  window.addEventListener('pagor-evm-key-forget', render);
  render();
}
