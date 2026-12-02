// Shared client-side encryption helpers for Pagor's local wallets (BCH key
// in wallet-kit.js, EVM key in evm-kit.js). PBKDF2 + AES-GCM, passphrase
// never leaves the device, pagor never receives the key or the passphrase.

export const ITERATIONS = 210000;

export function bytesToB64(bytes) {
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return btoa(out);
}

export function b64ToBytes(text) {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function randomBytes(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}

export async function deriveKey(passphrase, salt) {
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

// Encrypts `plaintext` (a string) under `passphrase`, returning a record
// with fresh salt/iv plus the given extra fields, ready to JSON.stringify
// into localStorage.
export async function encryptRecord(plaintext, passphrase, extra) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveKey(passphrase, salt);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plaintext)
  );
  return {
    v: 1,
    ...extra,
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    data: bytesToB64(new Uint8Array(ciphertext)),
    createdAt: new Date().toISOString()
  };
}

// Decrypts a record produced by encryptRecord. Throws "Wrong passphrase." on
// any failure (wrong passphrase, tampered ciphertext -- AES-GCM's tag check
// makes those indistinguishable, which is the point).
export async function decryptRecord(record, passphrase) {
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
