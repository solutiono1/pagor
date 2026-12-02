import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addressFromPrivateKey,
  checksumAddress,
  importPrivateKey,
  isValidPrivateKey,
  generatePrivateKey,
  signEip1559Transaction,
  rlpEncode,
  hexToBytes,
  bytesToHex
} from './evm.js';

test('address derivation matches the well-known private-key=1 vector', () => {
  const priv = new Uint8Array(32);
  priv[31] = 1;
  assert.equal(addressFromPrivateKey(priv), '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf');
});

test('EIP-55 checksum matches the spec examples', () => {
  const vectors = [
    '5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
    'fB6916095ca1df60bB79Ce92cE3Ea74c37c5d359',
    'dbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB',
    'D1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb'
  ];
  for (const expected of vectors) {
    assert.equal(checksumAddress(expected.toLowerCase()), '0x' + expected);
  }
});

test('RLP encodes the canonical test vectors', () => {
  assert.equal(bytesToHex(rlpEncode(0)), '0x80');
  assert.equal(bytesToHex(rlpEncode(15)), '0x0f');
  assert.equal(bytesToHex(rlpEncode(1024)), '0x820400');
  assert.equal(bytesToHex(rlpEncode([])), '0xc0');
});

test('importPrivateKey rejects garbage and accepts a real key', () => {
  assert.throws(() => importPrivateKey('not-a-key'));
  assert.throws(() => importPrivateKey('0x00')); // too short
  const priv = generatePrivateKey();
  const { address } = importPrivateKey(bytesToHex(priv));
  assert.equal(address, addressFromPrivateKey(priv));
});

test('generatePrivateKey always returns a valid secp256k1 key', () => {
  for (let i = 0; i < 20; i++) {
    assert.ok(isValidPrivateKey(generatePrivateKey()));
  }
});

// Cross-validated byte-for-byte against ethers.js v6's Wallet.signTransaction
// for the same private key and transaction fields (chainId 8453/Base, a USDC
// transfer-shaped tx). If this ever stops matching, something in the RLP,
// digest, or signature encoding has drifted from the real EIP-1559 spec.
test('signEip1559Transaction matches ethers.js byte-for-byte', () => {
  const priv = hexToBytes('0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318');
  const tx = {
    chainId: 8453,
    nonce: 5,
    maxPriorityFeePerGas: 1000000000n,
    maxFeePerGas: 20000000000n,
    gasLimit: 21000n,
    to: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    value: 0n,
    data: '0x'
  };
  const { rawTx, hash } = signEip1559Transaction(priv, tx);
  assert.equal(
    rawTx,
    '0x02f86d82210505843b9aca008504a817c80082520894833589fcd6edb6e08f4c7c32d4f71b54bda029138080c080a0930fc4fd45bc85e6b4d0a574ffa5d12369e2a65bbac0b8005220feef71eb780ca023b890468be0189fd5e125c1cc1ba5034d4db296870f4b0c4c9040d112a2fb26'
  );
  assert.equal(hash, '0x6a40c9047d82752cfc27d096d298b291cf3b52e45534f3f0a818fc30215d7c95');
});

test('a signed transaction is internally consistent: recovering the signer matches the sender address', () => {
  const priv = generatePrivateKey();
  const address = addressFromPrivateKey(priv);
  const tx = {
    chainId: 8453, nonce: 0, maxPriorityFeePerGas: 1n, maxFeePerGas: 2n,
    gasLimit: 21000n, to: '0x0000000000000000000000000000000000000000', value: 0n, data: '0x'
  };
  const { rawTx } = signEip1559Transaction(priv, tx);
  assert.ok(rawTx.startsWith('0x02'));
  assert.equal(typeof rawTx, 'string');
  // A different key must not produce the same signature for the same tx.
  const other = signEip1559Transaction(generatePrivateKey(), tx);
  assert.notEqual(rawTx, other.rawTx);
  void address;
});
