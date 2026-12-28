// Private payroll on Bitcoin Cash.
//
// Every output on the chain is public, so privacy here comes from making the
// outputs impossible to attribute:
//
//   1. A recipient shares a pay code (their public key R), not an address.
//   2. The payer makes a random key e for the run and publishes E = e*G in an
//      OP_RETURN. Payer and recipient both reach the same secret: e*R = r*E.
//   3. Each piece i goes to a one-time address for R + H(secret, i)*G. Only
//      the recipient can recognise it, and only r + H(secret, i) spends it.
//   4. Pay is cut into standard sizes (1, 2 or 5 times a power of ten). The
//      biggest piece is one the lowest-paid person could also receive, unless
//      that needs too many pieces, so a piece's size does not name a person.
//
// What stays public: the payer's address, the run total, and the pieces. If a
// recipient later merges their pieces, that merged sum is public too.

import {
  binToHex,
  decodeTransaction,
  encodeTransaction,
  flattenBinArray,
  hash256,
  hexToBin,
  secp256k1,
  sha256
} from '@bitauth/libauth';
import { p2pkhBytecode, signP2pkhInputs, signP2pkhTransaction } from './p2pkh.js';

const text = (value) => new TextEncoder().encode(value);
const CODE_PREFIX = 'pagor1';
const TAG = text('PGR1');
const DOMAIN = text('pagor/private-pay/v1');
const DUST = 546n;

export const PIECE_UNIT = 10000n; // sats. Smaller pieces cost too much to collect.
export const MAX_PIECES = 400;    // Keeps the transaction well under the 100 kB relay limit.

function must(value) {
  if (typeof value === 'string') throw new Error(value);
  return value;
}

function uint32(value) {
  return Uint8Array.of(value & 255, (value >>> 8) & 255, (value >>> 16) & 255, value >>> 24);
}

const checksum = (publicKey) => binToHex(hash256(flattenBinArray([DOMAIN, publicKey]))).slice(0, 8);

// Pay codes -----------------------------------------------------------------

export function payCodeFromPrivateKey(privateKey) {
  const publicKey = must(secp256k1.derivePublicKeyCompressed(privateKey));
  return CODE_PREFIX + binToHex(publicKey) + checksum(publicKey);
}

export function isPayCode(value) {
  return String(value || '').trim().toLowerCase().startsWith(CODE_PREFIX);
}

export function decodePayCode(value) {
  const code = String(value || '').trim().toLowerCase();
  if (!/^pagor1[0-9a-f]{74}$/.test(code)) throw new Error('That is not a complete Pagor pay code.');
  const publicKey = hexToBin(code.slice(6, 72));
  if (checksum(publicKey) !== code.slice(72) || !secp256k1.validatePublicKey(publicKey)) {
    throw new Error('That pay code has a typo in it.');
  }
  return publicKey;
}

// Splitting pay into standard pieces ----------------------------------------

function sizesUpTo(max) {
  const sizes = [];
  for (let base = PIECE_UNIT; base <= max; base *= 10n) {
    for (const step of [1n, 2n, 5n]) if (base * step <= max) sizes.push(base * step);
  }
  return sizes.reverse();
}

// Returns the pieces for each amount. Amounts round up to PIECE_UNIT, so
// nobody is ever paid less than what was asked for.
export function planPayroll(amounts, maxPieces = MAX_PIECES) {
  if (!Array.isArray(amounts) || amounts.length === 0) throw new Error('No one to pay.');
  const rounded = amounts.map((value) => {
    const amount = BigInt(value);
    if (amount <= 0n) throw new Error('Every amount must be greater than zero.');
    return ((amount + PIECE_UNIT - 1n) / PIECE_UNIT) * PIECE_UNIT;
  });
  const smallest = rounded.reduce((a, b) => (a < b ? a : b));
  const largest = rounded.reduce((a, b) => (a > b ? a : b));
  const sizes = sizesUpTo(largest);
  const count = (cap) => rounded.reduce((sum, amount) => {
    let left = amount;
    for (const size of sizes) if (size <= cap) { sum += left / size; left %= size; }
    return sum;
  }, 0n);
  // Start from the biggest piece the lowest-paid person could also receive.
  const caps = sizes.filter((size) => size > smallest).reverse();
  let cap = sizesUpTo(smallest)[0];
  while (count(cap) > BigInt(maxPieces)) {
    if (caps.length === 0) throw new Error('Too many people for one run. Split it into smaller runs.');
    cap = caps.shift();
  }
  const pieces = rounded.map((amount) => {
    const out = [];
    let left = amount;
    for (const size of sizes) {
      if (size > cap) continue;
      while (left >= size) { out.push(size); left -= size; }
    }
    return out;
  });
  return { pieces, rounded, total: rounded.reduce((a, b) => a + b, 0n), sharedSizes: cap <= smallest };
}

// One-time addresses --------------------------------------------------------

function tweak(secret, index) {
  return sha256.hash(flattenBinArray([DOMAIN, secret, uint32(index)]));
}

const oneTimePublicKey = (publicKey, secret, index) =>
  must(secp256k1.addTweakPublicKeyCompressed(publicKey, tweak(secret, index)));

function randomKey() {
  let key;
  do key = globalThis.crypto.getRandomValues(new Uint8Array(32)); while (!secp256k1.validatePrivateKey(key));
  return key;
}

export function transactionId(transactionHex) {
  return binToHex(hash256(hexToBin(transactionHex)).reverse());
}

const inputOf = (utxo) => ({
  outpointIndex: utxo.tx_pos,
  outpointTransactionHash: hexToBin(utxo.tx_hash).reverse(),
  sequenceNumber: 0xfffffffe,
  unlockingBytecode: new Uint8Array()
});

// Builds and signs one transaction that pays everyone. Nothing is broadcast.
// `mustSpend` is a coin from an earlier attempt: spending it again guarantees
// the network can accept only one of the two attempts.
export function buildPayroll({ rows, utxos, privateKey, publicKey, feeRate = 1, mustSpend = null }) {
  const plan = planPayroll(rows.map((row) => row.amount));
  const runKey = randomKey();
  const runPublicKey = must(secp256k1.derivePublicKeyCompressed(runKey));
  const nextIndex = new Map();
  const outputs = [];
  rows.forEach((row, person) => {
    const recipient = decodePayCode(row.payCode);
    const id = binToHex(recipient);
    const secret = must(secp256k1.mulTweakPublicKeyCompressed(recipient, runKey));
    for (const valueSatoshis of plan.pieces[person]) {
      const index = nextIndex.get(id) || 0;
      nextIndex.set(id, index + 1);
      outputs.push({ lockingBytecode: p2pkhBytecode(oneTimePublicKey(recipient, secret, index)), valueSatoshis });
    }
  });
  runKey.fill(0);
  // Sorting by size and then by script removes any trace of the CSV order.
  outputs.sort((a, b) => (a.valueSatoshis === b.valueSatoshis
    ? (binToHex(a.lockingBytecode) < binToHex(b.lockingBytecode) ? -1 : 1)
    : a.valueSatoshis < b.valueSatoshis ? 1 : -1));
  outputs.push({
    lockingBytecode: flattenBinArray([Uint8Array.of(0x6a, TAG.length), TAG, Uint8Array.of(33), runPublicKey]),
    valueSatoshis: 0n
  });

  const own = p2pkhBytecode(publicKey);
  const same = (a, b) => a.tx_hash === b.tx_hash && a.tx_pos === b.tx_pos;
  const coins = [...utxos].sort((a, b) => Number(BigInt(b.value) - BigInt(a.value)));
  if (mustSpend) {
    const at = coins.findIndex((coin) => same(coin, mustSpend));
    if (at < 0) throw new Error('The coin from the earlier attempt is not available.');
    coins.unshift(coins.splice(at, 1)[0]);
  }
  const rate = BigInt(feeRate);
  const inputs = [];
  let sum = 0n;
  let fee = 0n;
  let change = -1n;
  for (const coin of coins) {
    inputs.push(coin);
    sum += BigInt(coin.value);
    fee = BigInt(24 + inputs.length * 149 + (outputs.length + 1) * 34 + 14) * rate;
    change = sum - plan.total - fee;
    if (change >= 0n) break;
  }
  if (change < 0n) throw new Error('Not enough BCH in this wallet for the total and the network fee.');
  if (change >= DUST) outputs.push({ lockingBytecode: own, valueSatoshis: change });
  else { fee += change; change = 0n; }

  const sourceOutputs = inputs.map((coin) => ({ lockingBytecode: own, valueSatoshis: BigInt(coin.value) }));
  const unsigned = binToHex(encodeTransaction({ version: 2, inputs: inputs.map(inputOf), outputs, locktime: 0 }));
  const rawTx = signP2pkhTransaction(unsigned, sourceOutputs, privateKey, publicKey);
  return {
    rawTx,
    txid: transactionId(rawTx),
    spent: { tx_hash: inputs[0].tx_hash, tx_pos: inputs[0].tx_pos },
    sourceOutputs,
    total: plan.total,
    paid: plan.rounded,
    pieces: plan.pieces.reduce((n, list) => n + list.length, 0),
    sharedSizes: plan.sharedSizes,
    fee,
    change
  };
}

// The recipient's side ------------------------------------------------------

function runPublicKeyOf(outputs) {
  for (const { lockingBytecode: code } of outputs) {
    if (code.length === 40 && code[0] === 0x6a && code[1] === 4 && TAG.every((byte, i) => code[2 + i] === byte) && code[6] === 33) {
      const key = code.slice(7);
      if (secp256k1.validatePublicKey(key)) return key;
    }
  }
  throw new Error('This is not a Pagor private payroll.');
}

// Finds only the pieces that belong to this key. Everyone else's pieces look
// like ordinary payments to unknown addresses.
export function findPieces(rawTx, privateKey) {
  const transaction = must(decodeTransaction(hexToBin(rawTx)));
  const secret = must(secp256k1.mulTweakPublicKeyCompressed(runPublicKeyOf(transaction.outputs), privateKey));
  const publicKey = must(secp256k1.derivePublicKeyCompressed(privateKey));
  const byScript = new Map(transaction.outputs.map((output, vout) => [binToHex(output.lockingBytecode), { vout, value: output.valueSatoshis }]));
  const pieces = [];
  for (let index = 0; ; index += 1) {
    const oneTime = oneTimePublicKey(publicKey, secret, index);
    const hit = byScript.get(binToHex(p2pkhBytecode(oneTime)));
    if (!hit) break;
    pieces.push({ ...hit, publicKey: oneTime, privateKey: must(secp256k1.addTweakPrivateKey(privateKey, tweak(secret, index))) });
  }
  return { pieces, total: pieces.reduce((sum, piece) => sum + piece.value, 0n) };
}

// Moves the pieces to one address. Signed locally, not broadcast.
export function collectPieces({ rawTx, privateKey, lockingBytecode, feeRate = 1 }) {
  const { pieces, total } = findPieces(rawTx, privateKey);
  if (pieces.length === 0) throw new Error('Nothing in this payroll belongs to this wallet.');
  const fee = BigInt(12 + pieces.length * 149 + 44) * BigInt(feeRate);
  if (total - fee < DUST) throw new Error('The network fee is larger than this payment.');
  const txid = transactionId(rawTx);
  const unsigned = binToHex(encodeTransaction({
    version: 2,
    inputs: pieces.map((piece) => inputOf({ tx_hash: txid, tx_pos: piece.vout })),
    outputs: [{ lockingBytecode, valueSatoshis: total - fee }],
    locktime: 0
  }));
  const sourceOutputs = pieces.map((piece) => ({ lockingBytecode: p2pkhBytecode(piece.publicKey), valueSatoshis: piece.value }));
  const signed = signP2pkhInputs(unsigned, sourceOutputs, pieces);
  return { rawTx: signed, txid: transactionId(signed), sourceOutputs, received: total - fee, fee };
}

// Wallet signature over readable text ---------------------------------------

// The standard Bitcoin signed-message format. The prefix means a signature
// made here can never be replayed as a transaction signature.
export function signTextMessage(message, privateKey) {
  const body = text(message);
  if (body.length > 65535) throw new Error('Message too long.');
  const size = body.length < 253 ? Uint8Array.of(body.length) : Uint8Array.of(253, body.length & 255, body.length >> 8);
  const digest = hash256(flattenBinArray([text('\u0018Bitcoin Signed Message:\n'), size, body]));
  const { recoveryId, signature } = must(secp256k1.signMessageHashRecoverableCompact(privateKey, digest));
  return btoa(String.fromCharCode(31 + recoveryId, ...signature));
}
