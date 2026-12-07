// Wallet page: unlock or lock whichever Pagor-held keys exist on this
// device (BCH, EVM, or both) with one passphrase, and offer to set up
// whichever key is still missing (an account made before a chain existed,
// or one that only set up one chain at onboarding).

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
  const missingEl = document.getElementById('kit-missing');

  const KEYS = [
    { id: 'bch', label: 'BCH', kit: bchKit, keyLabel: 'WIF private key', keyPlaceholder: 'K... or L... or c...' },
    { id: 'evm', label: 'EVM (Arc, Base)', kit: evmKit, keyLabel: 'EVM private key', keyPlaceholder: '0x...' }
  ];

  const renderMissing = () => {
    missingEl.textContent = '';
    const present = KEYS.filter((k) => k.kit.hasWallet());
    const missing = KEYS.filter((k) => !k.kit.hasWallet());
    if (missing.length === 0 || present.length === 0) return; // nothing to add, or nothing exists yet (use "Set up a wallet" instead)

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
      passInput.placeholder = 'Use the same passphrase as your existing wallet';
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
    if (present.length === 0) {
      addressesEl.textContent = 'No Pagor wallet on this device yet.';
      form.hidden = true;
      if (setupLink) setupLink.hidden = false;
      missingEl.textContent = '';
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
    renderMissing();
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
