// Small shared helpers for private payroll, payslips and balance proofs.

const API = () => window.PAGOR_API_BASE || '';

export function isPayCode(value) {
  return String(value || '').trim().toLowerCase().startsWith('pagor1');
}

// The website and the API are deployed separately. Refuse to move money or
// make proofs against an API that is too old to finish the job.
export async function loadConfig() {
  const res = await fetch(API() + '/api/config', { cache: 'no-store' });
  if (!res.ok) throw new Error('Could not reach Pagor. Try again.');
  const config = await res.json();
  if (!config.privatePay) throw new Error('Pagor is being updated. Please try again a little later.');
  return { feeRate: config.feeRate || 1 };
}

// Returns the raw transaction, or null when the network does not know it. Any
// other problem throws, so "unknown" is never confused with "unreachable".
export async function fetchTransaction(txid) {
  const res = await fetch(API() + '/api/wallet/tx/' + encodeURIComponent(txid), { cache: 'no-store' });
  if (res.status === 404) {
    const body = await res.json().catch(() => null);
    if (body?.error?.message === 'transaction not found') return null;
  }
  if (!res.ok) throw new Error('Could not reach the Bitcoin Cash network. Try again.');
  return (await res.json()).rawTx;
}

export async function unlockBch(message) {
  if (!window.PagorKeyWallet?.connected) {
    if (!window.PagorWalletKit?.hasWallet()) throw new Error('Set up a Bitcoin Cash wallet on this device first.');
    window.PagorEvmKit?.lock?.();
    if (!(await window.PagorUnlock.request(message))) throw new Error('Cancelled.');
  }
  if (!window.PagorKeyWallet?.connected) throw new Error('That passphrase did not unlock your Bitcoin Cash wallet.');
  if (!window.PagorKeyWallet.payCode) throw new Error('Pagor was just updated. Close this tab, open it again and retry.');
}
