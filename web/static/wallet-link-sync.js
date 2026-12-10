// Keeps the account's registered receiving address in sync with whichever
// Pagor-held key is active on this device. A Link always pays into the
// creating user's own address -- never an operator-wide one -- so the server
// needs to know it. Only a public address is sent; the key and passphrase
// never leave the browser.

const API = (typeof window !== 'undefined' && window.PAGOR_API_BASE) || '';

function sessionToken() {
  try {
    return localStorage.getItem('pagor_session') || '';
  } catch (error) {
    return '';
  }
}

async function registerAddress(chainID, address) {
  const token = sessionToken();
  if (!token || !address) return;
  try {
    await fetch(API + '/api/wallet/link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ chain: chainID, address })
    });
  } catch (error) {
    // Best-effort: Links will simply refuse to create for this chain until
    // the next unlock retries this, which is visible and recoverable.
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagor-key-ready', (event) => {
    registerAddress('bch', event.detail?.address);
  });
  // One EVM key, one address, usable on any EVM chain -- the account only
  // has to register it once; the server stores it under a single EvmAddress
  // field shared by every EVM chain (arc, base, ...).
  window.addEventListener('pagor-evm-key-ready', (event) => {
    registerAddress('base', event.detail?.address);
  });
}
