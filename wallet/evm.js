// Pagor EVM wallet primitives. A non-custodial EVM key generated or imported
// on this device: one secp256k1 key, one address, shared by every EVM chain
// Pagor supports (Arc, Base). pagor never receives the key or the passphrase
// used to encrypt it.
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';

function hexToBytes(hex) {
  hex = String(hex).trim().replace(/^0x/i, '');
  if (hex.length % 2) hex = '0' + hex;
  if (!/^[0-9a-fA-F]*$/.test(hex)) throw new Error('Invalid hex string');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

function bytesToHex(bytes) {
  return '0x' + Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function concatBytes(...arrs) {
  const total = arrs.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrs) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function trimLeadingZeros(bytes) {
  let i = 0;
  while (i < bytes.length - 1 && bytes[i] === 0) i++;
  return bytes.slice(i);
}

function bigIntToBytes(value) {
  const n = BigInt(value);
  if (n === 0n) return new Uint8Array(0);
  if (n < 0n) throw new Error('RLP cannot encode a negative integer');
  let hex = n.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  return hexToBytes(hex);
}

// Minimal RLP encoder (Ethereum's Recursive Length Prefix), verified against
// the canonical test vectors (empty string, "dog", ["cat","dog"], ints 0/15/
// 1024, empty list) and against ethers.js's own EIP-1559 serialization.
function rlpEncodeLength(len, offset) {
  if (len < 56) return new Uint8Array([len + offset]);
  const lenBytes = bigIntToBytes(len);
  return concatBytes(new Uint8Array([lenBytes.length + offset + 55]), lenBytes);
}

export function rlpEncode(input) {
  if (Array.isArray(input)) {
    const payload = concatBytes(...input.map(rlpEncode));
    return concatBytes(rlpEncodeLength(payload.length, 0xc0), payload);
  }
  let bytes;
  if (typeof input === 'bigint' || typeof input === 'number') bytes = bigIntToBytes(input);
  else if (input instanceof Uint8Array) bytes = input;
  else if (input === null || input === undefined) bytes = new Uint8Array(0);
  else throw new Error('rlpEncode: unsupported input type');
  if (bytes.length === 1 && bytes[0] < 0x80) return bytes;
  return concatBytes(rlpEncodeLength(bytes.length, 0x80), bytes);
}

export function isValidPrivateKey(bytes) {
  try {
    return bytes instanceof Uint8Array && bytes.length === 32 && secp256k1.utils.isValidSecretKey(bytes);
  } catch (error) {
    return false;
  }
}

export function generatePrivateKey() {
  return secp256k1.utils.randomSecretKey();
}

export function checksumAddress(hexAddress) {
  const clean = String(hexAddress).trim().replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{40}$/.test(clean)) throw new Error('Invalid address');
  const lower = clean.toLowerCase();
  const hashHex = bytesToHex(keccak_256(new TextEncoder().encode(lower))).slice(2);
  let out = '';
  for (let i = 0; i < lower.length; i++) {
    const c = lower[i];
    out += /[0-9]/.test(c) ? c : (parseInt(hashHex[i], 16) >= 8 ? c.toUpperCase() : c);
  }
  return '0x' + out;
}

export function addressFromPrivateKey(privateKeyBytes) {
  const pub = secp256k1.getPublicKey(privateKeyBytes, false); // uncompressed, 0x04 || x || y
  const hash = keccak_256(pub.slice(1));
  return checksumAddress(bytesToHex(hash.slice(-20)).slice(2));
}

// Parses a raw private key exported from MetaMask/Rabby/etc (0x-prefixed,
// 64 hex chars) and returns {privateKey, address}, or throws.
export function importPrivateKey(hex) {
  const bytes = hexToBytes(hex);
  if (!isValidPrivateKey(bytes)) throw new Error('That is not a valid EVM private key.');
  return { privateKey: bytes, address: addressFromPrivateKey(bytes) };
}

// Builds and signs an EIP-1559 (type 2) transaction locally. Verified
// byte-for-byte against ethers.js Wallet.signTransaction for the same key
// and transaction fields.
export function signEip1559Transaction(privateKeyBytes, tx) {
  const fields = [
    BigInt(tx.chainId),
    BigInt(tx.nonce),
    BigInt(tx.maxPriorityFeePerGas),
    BigInt(tx.maxFeePerGas),
    BigInt(tx.gasLimit),
    tx.to ? hexToBytes(tx.to) : new Uint8Array(0),
    BigInt(tx.value || 0),
    tx.data && tx.data !== '0x' ? hexToBytes(tx.data) : new Uint8Array(0),
    []
  ];
  const unsignedRlp = rlpEncode(fields);
  const payload = concatBytes(new Uint8Array([0x02]), unsignedRlp);
  const digest = keccak_256(payload);

  const sig = secp256k1.sign(digest, privateKeyBytes, { format: 'recovered', prehash: false });
  const yParity = sig[0];
  const r = trimLeadingZeros(sig.slice(1, 33));
  const s = trimLeadingZeros(sig.slice(33, 65));

  const signedRlp = rlpEncode([...fields, BigInt(yParity), r, s]);
  const rawTx = concatBytes(new Uint8Array([0x02]), signedRlp);
  return { rawTx: bytesToHex(rawTx), hash: bytesToHex(keccak_256(rawTx)) };
}

// EIP-191 personal_sign: keccak256("\x19Ethereum Signed Message:\n" + len + message).
export function personalSign(privateKeyBytes, message) {
  const msgBytes = typeof message === 'string' ? new TextEncoder().encode(message) : message;
  const prefix = new TextEncoder().encode('\x19Ethereum Signed Message:\n' + msgBytes.length);
  const digest = keccak_256(concatBytes(prefix, msgBytes));
  const sig = secp256k1.sign(digest, privateKeyBytes, { format: 'recovered', prehash: false });
  const yParity = sig[0];
  const r = sig.slice(1, 33);
  const s = sig.slice(33, 65);
  return bytesToHex(concatBytes(r, s, new Uint8Array([yParity + 27])));
}

export { hexToBytes, bytesToHex };
