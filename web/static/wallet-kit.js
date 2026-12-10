// Pagor wallet kit. A non-custodial BCH wallet created on this device. The
// private key is generated in the browser, encrypted with the user's
// passphrase, and stored only as ciphertext. Pagor never receives the key or
// the passphrase. The public address is linked to the account.

import { randomBytes, encryptRecord, decryptRecord } from './crypto-kit.js';

const STORE_KEY = 'pagor_wallet_v1';

async function module() {
  return import('/static/vendor/bch.js');
}

export function stored() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.v !== 1 || !parsed.address || !parsed.data) return null;
    return parsed;
  } catch (error) {
    return null;
  }
}

export function hasWallet() {
  return Boolean(stored());
}

export function storedAddress() {
  return stored()?.address || null;
}

export function isUnlocked() {
  return Boolean(typeof window !== 'undefined' && window.PagorKeyWallet && window.PagorKeyWallet.connected);
}

async function storeWif(wif, passphrase, info) {
  const record = await encryptRecord(wif, passphrase, { address: info.address, network: info.network });
  localStorage.setItem(STORE_KEY, JSON.stringify(record));

  const { importWif } = await import('./key-import.js');
  await importWif(wif);
}

export async function create(passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < 10) {
    throw new Error('Use at least 10 characters for the passphrase.');
  }
  const mod = await module();
  let privateKey;
  do {
    privateKey = randomBytes(32);
  } while (!mod.secp256k1.validatePrivateKey(privateKey));

  const wif = mod.encodePrivateKeyWif(privateKey, 'mainnet', mod.sha256);
  const info = mod.addressFromWif(wif);
  await storeWif(wif, passphrase, info);
  return { address: info.address, wif };
}

// importAndStore brings an existing WIF (exported from Selene, Paytaca,
// Electron Cash, etc.) into the same encrypted-at-rest format create() uses,
// so it unlocks the same way on every later visit to this device. Unlike the
// plain in-memory import, this one persists (as ciphertext only) so onboarding
// can offer "create" and "import" as two branches of the same flow.
export async function importAndStore(wif, passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < 10) {
    throw new Error('Use at least 10 characters for the passphrase.');
  }
  const mod = await module();
  const trimmed = String(wif || '').trim();
  const info = mod.addressFromWif(trimmed);
  await storeWif(trimmed, passphrase, info);
  return { address: info.address };
}

export async function unlock(passphrase) {
  const record = stored();
  if (!record) throw new Error('No Pagor wallet on this device.');
  const wif = await decryptRecord(record, passphrase);
  const { importWif } = await import('./key-import.js');
  await importWif(wif);
  return record.address;
}

export async function backup(passphrase) {
  const record = stored();
  if (!record) throw new Error('No Pagor wallet on this device.');
  return decryptRecord(record, passphrase);
}

// Re-encrypts the same key under a new passphrase. Requires the current
// passphrase (there is no recovery path without it -- the key only ever
// exists on this device). The key itself never changes, only what protects it.
export async function changePassphrase(oldPassphrase, newPassphrase) {
  const record = stored();
  if (!record) throw new Error('No Pagor wallet on this device.');
  if (typeof newPassphrase !== 'string' || newPassphrase.length < 10) {
    throw new Error('Use at least 10 characters for the new passphrase.');
  }
  const wif = await decryptRecord(record, oldPassphrase);
  const next = await encryptRecord(wif, newPassphrase, { address: record.address, network: record.network });
  localStorage.setItem(STORE_KEY, JSON.stringify(next));
}

export function lock() {
  if (typeof window !== 'undefined' && window.PagorKeyWallet) {
    window.PagorKeyWallet.forget();
  }
}

export function remove() {
  lock();
  localStorage.removeItem(STORE_KEY);
}

if (typeof window !== 'undefined') {
  window.PagorWalletKit = { hasWallet, storedAddress, isUnlocked, create, importAndStore, unlock, backup, changePassphrase, lock, remove };
}
