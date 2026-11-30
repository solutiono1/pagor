// BCH primitives used by the browser and by tests. WizardConnect is not part
// of the Pagor wallet path. Pagor creates or imports a key on the device.

import {
  hash160,
  encodeCashAddress,
  cashAddressToLockingBytecode,
  lockingBytecodeToCashAddress,
  encodeTransaction,
  decodeTransaction,
  binToHex,
  hexToBin,
  sha256,
  hash256,
  secp256k1,
  decodePrivateKeyWif,
  encodePrivateKeyWif,
  encodeDataPush,
  encodeSigningSerializationBch,
  SigningSerializationType,
  numberToBinUint32LE,
  valueSatoshisToBin,
  encodeTransactionOutput,
  encodeTransactionOutpoints,
  encodeTransactionInputSequenceNumbersForSigning,
  encodeTransactionOutputsForSigning,
  flattenBinArray
} from '@bitauth/libauth';
import { decodeWif, addressFromPublicKey, addressFromWif, signP2pkhTransaction } from './p2pkh.js';

function pubkeyToCashAddress(pubkey, prefix = 'bitcoincash') {
  return encodeCashAddress({ prefix, type: 'p2pkh', payload: hash160(pubkey) }).address;
}

export {
  pubkeyToCashAddress,
  cashAddressToLockingBytecode,
  lockingBytecodeToCashAddress,
  encodeTransaction,
  decodeTransaction,
  binToHex,
  hexToBin,
  sha256,
  hash160,
  hash256,
  secp256k1,
  decodePrivateKeyWif,
  encodePrivateKeyWif,
  encodeDataPush,
  encodeSigningSerializationBch,
  SigningSerializationType,
  numberToBinUint32LE,
  valueSatoshisToBin,
  encodeTransactionOutput,
  encodeTransactionOutpoints,
  encodeTransactionInputSequenceNumbersForSigning,
  encodeTransactionOutputsForSigning,
  flattenBinArray,
  decodeWif,
  addressFromPublicKey,
  addressFromWif,
  signP2pkhTransaction
};
