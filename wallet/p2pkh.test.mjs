import test from 'node:test';
import assert from 'node:assert/strict';
import { addressFromWif, decodeWif, signP2pkhTransaction } from './index.js';
import {
  binToHex,
  cashAddressToLockingBytecode,
  createVirtualMachineBCH,
  decodeTransaction,
  encodeCashAddress,
  encodePrivateKeyWif,
  encodeTransaction,
  hash160,
  hash256,
  secp256k1,
  sha256
} from '@bitauth/libauth';

const PRIVATE_KEY = Uint8Array.from([
  0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88,
  0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff, 0x00,
  0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88,
  0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff, 0x01
]);

function hexToBinLocal(hex) {
  const clean = String(hex).replace(/^0x/, '');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function lockForAddress(address) {
  return cashAddressToLockingBytecode(address).bytecode;
}

test('WIF decodes to a stable mainnet address', () => {
  const wif = encodePrivateKeyWif(PRIVATE_KEY, 'mainnet', sha256);
  const decoded = addressFromWif(wif);
  const pub = secp256k1.derivePublicKeyCompressed(PRIVATE_KEY);
  const expected = encodeCashAddress({ prefix: 'bitcoincash', type: 'p2pkh', payload: hash160(pub) }).address;
  assert.equal(decoded.address, expected);
  assert.equal(decoded.network, 'mainnet');
  assert.equal(decoded.compressed, true);
  assert.equal(decodeWif(wif).privateKey.length, 32);
});

test('testnet WIF produces a bchtest address', () => {
  const wif = encodePrivateKeyWif(PRIVATE_KEY, 'testnet', sha256);
  const decoded = addressFromWif(wif);
  assert.ok(decoded.address.startsWith('bchtest:'));
  assert.equal(decoded.network, 'testnet');
});

test('invalid WIF is rejected', () => {
  assert.throws(() => decodeWif('not-a-wif'), /./);
  assert.throws(() => decodeWif(''), /./);
});

test('signed P2PKH transaction passes the BCH VM', () => {
  const key = decodeWif(encodePrivateKeyWif(PRIVATE_KEY, 'mainnet', sha256));
  const sourceAddress = encodeCashAddress({ prefix: 'bitcoincash', type: 'p2pkh', payload: hash160(key.publicKey) }).address;
  const destinationPub = secp256k1.derivePublicKeyCompressed(
    Uint8Array.from(PRIVATE_KEY, (b, i) => (i === 31 ? b ^ 0xff : b))
  );
  const destination = encodeCashAddress({ prefix: 'bitcoincash', type: 'p2pkh', payload: hash160(destinationPub) }).address;

  const funding = {
    version: 2,
    inputs: [],
    outputs: [{ lockingBytecode: lockForAddress(sourceAddress), valueSatoshis: 100000n }],
    locktime: 0
  };
  const fundingHex = binToHex(encodeTransaction(funding));
  const fundingHash = hash256(hexToBinLocal(fundingHex));

  const spend = {
    version: 2,
    inputs: [{
      outpointIndex: 0,
      outpointTransactionHash: fundingHash,
      sequenceNumber: 0xfffffffe,
      unlockingBytecode: new Uint8Array()
    }],
    outputs: [
      { lockingBytecode: lockForAddress(destination), valueSatoshis: 60000n },
      { lockingBytecode: lockForAddress(sourceAddress), valueSatoshis: 39000n }
    ],
    locktime: 0
  };
  const unsignedHex = binToHex(encodeTransaction(spend));
  const sourceOutputs = [{ lockingBytecode: lockForAddress(sourceAddress), valueSatoshis: 100000n }];

  const signedHex = signP2pkhTransaction(unsignedHex, sourceOutputs, key.privateKey, key.publicKey);
  const signed = decodeTransaction(hexToBinLocal(signedHex));
  assert.notEqual(signed.inputs[0].unlockingBytecode.length, 0);

  const vm = createVirtualMachineBCH();
  const result = vm.verify({ transaction: signed, sourceOutputs }, {
    evaluate: true,
    success: true,
    initialize: true
  });
  assert.equal(result, true, 'VM rejected the locally signed transaction');

  assert.throws(
    () => signP2pkhTransaction(unsignedHex, [{
      lockingBytecode: lockForAddress(destination),
      valueSatoshis: 100000n
    }], key.privateKey, key.publicKey),
    /does not belong to this key/
  );
});
