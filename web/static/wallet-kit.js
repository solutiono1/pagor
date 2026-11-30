// Pagor wallet kit. A non-custodial BCH wallet created on this device. The
// private key is generated in the browser, encrypted with the user's
// passphrase, and stored only as ciphertext. Pagor never receives the key or
// the passphrase. The public address is linked to the account.

const STORE_KEY = 'pagor_wallet_v1';
const ITERATIONS = 210000;

function bytesToB64(bytes) {
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return btoa(out);
}

function b64ToBytes(text) {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function randomBytes(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}

async function deriveKey(passphrase, salt) {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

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

async function storeWif(wif, passphrase, info) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveKey(passphrase, salt);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(wif)
  );
  const record = {
    v: 1,
    address: info.address,
    network: info.network,
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    data: bytesToB64(new Uint8Array(ciphertext)),
    createdAt: new Date().toISOString()
  };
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
  const salt = b64ToBytes(record.salt);
  const iv = b64ToBytes(record.iv);
  const key = await deriveKey(passphrase, salt);
  let plaintext;
  try {
    plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      b64ToBytes(record.data)
    );
  } catch (error) {
    throw new Error('Wrong passphrase.');
  }
  const wif = new TextDecoder().decode(plaintext);
  const { importWif } = await import('./key-import.js');
  await importWif(wif);
  return record.address;
}

export async function backup(passphrase) {
  const record = stored();
  if (!record) throw new Error('No Pagor wallet on this device.');
  const salt = b64ToBytes(record.salt);
  const iv = b64ToBytes(record.iv);
  const key = await deriveKey(passphrase, salt);
  try {
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, b64ToBytes(record.data));
    return new TextDecoder().decode(plaintext);
  } catch (error) {
    throw new Error('Wrong passphrase.');
  }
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
  window.PagorWalletKit = { hasWallet, storedAddress, create, importAndStore, unlock, backup, lock, remove };
}
