// Wallet page: import a BCH WIF key, preview its address, and forget it.
// The key is held in memory by key-import.js and never persisted.

import { previewWif, importWif, forget, isConnected, currentAddress } from './key-import.js';

const form = document.getElementById('key-form');
if (form) {
  const wif = document.getElementById('key-wif');
  const preview = document.getElementById('key-preview');
  const importBtn = document.getElementById('key-import');
  const forgetBtn = document.getElementById('key-forget');
  const result = document.getElementById('key-result');

  const setResult = (text) => {
    result.textContent = text;
  };

  const renderState = () => {
    const connected = isConnected();
    forgetBtn.hidden = !connected;
    importBtn.textContent = connected ? 'Replace key' : 'Use this key';
    if (connected) {
      setResult('Imported key active: ' + currentAddress() + '. It stays in this tab only.');
    }
  };

  preview.addEventListener('click', async () => {
    setResult('Checking...');
    try {
      const info = await previewWif(wif.value);
      setResult('Address: ' + info.address + ' (' + info.network + (info.compressed ? ', compressed' : ', uncompressed') + '). Nothing was imported yet.');
    } catch (error) {
      setResult(error?.message || 'Could not read that key.');
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setResult('Importing...');
    try {
      const info = await importWif(wif.value);
      wif.value = '';
      setResult('Imported. Address: ' + info.address + '. The key is in this tab memory only.');
      renderState();
      window.dispatchEvent(new CustomEvent('pagor-wallet-ready', {
        detail: { name: 'imported key', address: info.address }
      }));
    } catch (error) {
      setResult(error?.message || 'Could not import that key.');
    }
  });

  forgetBtn.addEventListener('click', () => {
    forget();
    wif.value = '';
    setResult('Key forgotten. The key is no longer in memory.');
    renderState();
    window.dispatchEvent(new CustomEvent('pagor-wallet-disconnect'));
  });

  window.addEventListener('pagor-key-ready', renderState);
  window.addEventListener('pagor-key-forget', renderState);
  renderState();
}
