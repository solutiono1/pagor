// Local P2PKH signing for imported BCH keys. The key never leaves the
// browser. This module only builds and signs; broadcasting is a separate,
// explicit step owned by the caller.

import {
  binToHex,
  decodeTransaction,
  decodePrivateKeyWif,
  encodeCashAddress,
  encodeDataPush,
  encodeSigningSerializationBch,
  encodeTransaction,
  encodeTransactionInputSequenceNumbersForSigning,
  encodeTransactionOutput,
  encodeTransactionOutputsForSigning,
  encodeTransactionOutpoints,
  flattenBinArray,
  hash160,
  hash256,
  secp256k1,
  sha256,
  SigningSerializationType,
  valueSatoshisToBin
} from '@bitauth/libauth';

const P2PKH_SIGHASH = SigningSerializationType.allOutputs; // 0x41: ALL | FORKID
const FORK_ID = Uint8Array.of(0, 0, 0);

export function decodeWif(wif) {
  const decoded = decodePrivateKeyWif(String(wif).trim(), sha256);
  if (typeof decoded === 'string') throw new Error(decoded);
  if (!secp256k1.validatePrivateKey(decoded.privateKey)) {
    throw new Error('That private key is not valid.');
  }
  const compressed = decoded.type === 'mainnet' || decoded.type === 'testnet';
  const mainnet = decoded.type === 'mainnet' || decoded.type === 'mainnetUncompressed';
  const publicKey = compressed
    ? secp256k1.derivePublicKeyCompressed(decoded.privateKey)
    : secp256k1.derivePublicKeyUncompressed(decoded.privateKey);
  if (typeof publicKey === 'string') throw new Error(publicKey);
  return {
    privateKey: decoded.privateKey,
    publicKey,
    compressed,
    network: mainnet ? 'mainnet' : 'testnet',
    prefix: mainnet ? 'bitcoincash' : 'bchtest'
  };
}

export function addressFromPublicKey(publicKey, prefix = 'bitcoincash') {
  return encodeCashAddress({ prefix, type: 'p2pkh', payload: hash160(publicKey) }).address;
}

export function addressFromWif(wif) {
  const key = decodeWif(wif);
  return { ...key, address: addressFromPublicKey(key.publicKey, key.prefix) };
}

export function p2pkhBytecode(publicKey) {
  const hash = hash160(publicKey);
  const out = new Uint8Array(25);
  out[0] = 0x76; // OP_DUP
  out[1] = 0xa9; // OP_HASH160
  out[2] = 0x14; // push 20 bytes
  out.set(hash, 3);
  out[23] = 0x88; // OP_EQUALVERIFY
  out[24] = 0xac; // OP_CHECKSIG
  return out;
}

function sameBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// Sign a transaction whose inputs all pay to the same P2PKH key. Throws if a
// source output does not belong to the imported key, so a caller cannot sign
// someone else's coins by mistake.
export function signP2pkhTransaction(transactionHex, sourceOutputs, privateKey, publicKey) {
  return signWithKeys(transactionHex, sourceOutputs, () => ({ privateKey, publicKey }));
}

// Same, but each input may be locked to a different key. `keys[i]` signs
// input i. Used to collect payroll pieces, which sit at one-time addresses.
export function signP2pkhInputs(transactionHex, sourceOutputs, keys) {
  if (!Array.isArray(keys) || keys.length !== sourceOutputs?.length) {
    throw new Error('Each input needs its own key.');
  }
  return signWithKeys(transactionHex, sourceOutputs, (index) => keys[index]);
}

function signWithKeys(transactionHex, sourceOutputs, keyFor) {
  if (!Array.isArray(sourceOutputs) || sourceOutputs.length === 0) {
    throw new Error('Missing source outputs for signing.');
  }
  const decoded = decodeTransaction(hexToBytes(transactionHex));
  if (typeof decoded === 'string') throw new Error(decoded);
  if (decoded.inputs.length !== sourceOutputs.length) {
    throw new Error('Transaction inputs and source outputs do not match.');
  }

  const outpoints = encodeTransactionOutpoints(decoded.inputs);
  const sequences = encodeTransactionInputSequenceNumbersForSigning(decoded.inputs);
  const outputs = encodeTransactionOutputsForSigning(decoded.outputs);
  const sighashType = Uint8Array.of(P2PKH_SIGHASH);

  const inputs = decoded.inputs.map((input, index) => {
    const source = sourceOutputs[index];
    const { privateKey, publicKey } = keyFor(index);
    if (!sameBytes(source.lockingBytecode, p2pkhBytecode(publicKey))) {
      throw new Error('Input ' + index + ' does not belong to this key.');
    }
    const preimage = encodeSigningSerializationBch({
      correspondingOutput: decoded.outputs[index] ? encodeTransactionOutput(decoded.outputs[index]) : undefined,
      coveredBytecode: source.lockingBytecode,
      forkId: FORK_ID,
      locktime: decoded.locktime,
      outpointIndex: input.outpointIndex,
      outpointTransactionHash: input.outpointTransactionHash,
      outputTokenPrefix: new Uint8Array(),
      outputValue: valueSatoshisToBin(BigInt(source.valueSatoshis)),
      sequenceNumber: input.sequenceNumber,
      signingSerializationType: sighashType,
      transactionOutpoints: outpoints,
      transactionOutputs: outputs,
      transactionSequenceNumbers: sequences,
      transactionUtxos: new Uint8Array(),
      version: decoded.version
    });
    const digest = hash256(preimage);
    const der = secp256k1.signMessageHashDER(privateKey, digest);
    if (typeof der === 'string') throw new Error(der);
    const signature = new Uint8Array(der.length + 1);
    signature.set(der);
    signature[der.length] = P2PKH_SIGHASH;
    return {
      ...input,
      unlockingBytecode: flattenBinArray([
        encodeDataPush(signature),
        encodeDataPush(publicKey)
      ])
    };
  });

  return binToHex(encodeTransaction({ ...decoded, inputs }));
}

function hexToBytes(hex) {
  const clean = String(hex).replace(/^0x/, '');
  if (clean.length % 2 !== 0) throw new Error('Invalid transaction hex.');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
