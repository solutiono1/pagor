// Pagor EVM wallet kit. A non-custodial secp256k1 key generated or imported
// on this device, shared by every EVM chain pagor supports (Arc, Base) --
// one key, one address, same as how a real EVM wallet works. The private
// key is encrypted with the user's passphrase and stored only as
// ciphertext. pagor never receives the key or the passphrase.

import { encryptRecord, decryptRecord } from './crypto-kit.js';

const STORE_KEY = 'pagor_evm_wallet_v1';

// Decrypted key material lives only in this module's memory, cleared on
// reload, tab close, lock(), or explicit forget -- never written back to
// storage in plaintext.
const memory = { privateKeyHex: null, address: null };

async function module() {
  return import('/static/vendor/evm.js');
}

function emit(name, detail) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(name, { detail }));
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
  return Boolean(memory.privateKeyHex);
}

export function currentAddress() {
  return memory.address || storedAddress();
}

function activate(privateKeyHex, address) {
  memory.privateKeyHex = privateKeyHex;
  memory.address = address;
  emit('pagor-evm-key-ready', { address });
}

async function storeKey(privateKeyHex, passphrase, address) {
  const record = await encryptRecord(privateKeyHex, passphrase, { address });
  localStorage.setItem(STORE_KEY, JSON.stringify(record));
  activate(privateKeyHex, address);
}

export async function create(passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < 10) {
    throw new Error('Use at least 10 characters for the passphrase.');
  }
  const mod = await module();
  const priv = mod.generatePrivateKey();
  const privateKeyHex = mod.bytesToHex(priv);
  const address = mod.addressFromPrivateKey(priv);
  await storeKey(privateKeyHex, passphrase, address);
  return { address, privateKeyHex };
}

// importAndStore brings an existing EVM private key (exported from
// MetaMask, Rabby, Coinbase Wallet, etc -- a 0x-prefixed 64-hex-char
// string, never a seed phrase) into the same encrypted-at-rest format
// create() uses.
export async function importAndStore(privateKeyHex, passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < 10) {
    throw new Error('Use at least 10 characters for the passphrase.');
  }
  const mod = await module();
  const { address } = mod.importPrivateKey(privateKeyHex);
  await storeKey(String(privateKeyHex).trim(), passphrase, address);
  return { address };
}

export async function unlock(passphrase) {
  const record = stored();
  if (!record) throw new Error('No Pagor EVM wallet on this device.');
  const privateKeyHex = await decryptRecord(record, passphrase);
  activate(privateKeyHex, record.address);
  return record.address;
}

export async function backup(passphrase) {
  const record = stored();
  if (!record) throw new Error('No Pagor EVM wallet on this device.');
  return decryptRecord(record, passphrase);
}

// Re-encrypts the same key under a new passphrase. Requires the current
// passphrase (there is no recovery path without it -- the key only ever
// exists on this device). The key itself never changes, only what protects it.
export async function changePassphrase(oldPassphrase, newPassphrase) {
  const record = stored();
  if (!record) throw new Error('No Pagor EVM wallet on this device.');
  if (typeof newPassphrase !== 'string' || newPassphrase.length < 10) {
    throw new Error('Use at least 10 characters for the new passphrase.');
  }
  const privateKeyHex = await decryptRecord(record, oldPassphrase);
  const next = await encryptRecord(privateKeyHex, newPassphrase, { address: record.address });
  localStorage.setItem(STORE_KEY, JSON.stringify(next));
}

export function lock() {
  memory.privateKeyHex = null;
  memory.address = null;
  emit('pagor-evm-key-forget');
}

export function remove() {
  lock();
  localStorage.removeItem(STORE_KEY);
}

// Signs an EIP-1559 transaction locally. The caller supplies chainId,
// nonce, fees and gas limit (read from the target chain's own RPC) -- this
// module only ever touches the key.
export async function signTransaction(tx) {
  if (!memory.privateKeyHex) throw new Error('Unlock your Pagor EVM wallet first');
  const mod = await module();
  return mod.signEip1559Transaction(mod.hexToBytes(memory.privateKeyHex), tx);
}

export async function signPersonalMessage(message) {
  if (!memory.privateKeyHex) throw new Error('Unlock your Pagor EVM wallet first');
  const mod = await module();
  return mod.personalSign(mod.hexToBytes(memory.privateKeyHex), message);
}

if (typeof window !== 'undefined') {
  window.PagorEvmKit = {
    hasWallet, storedAddress, isUnlocked, currentAddress,
    create, importAndStore, unlock, backup, changePassphrase, lock, remove,
    signTransaction, signPersonalMessage
  };
}
