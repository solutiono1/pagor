// Browser crypto bundle for BCH key import, wallet creation, and local
// signing. No wallet transport is included.

export {
  secp256k1,
  sha256,
  hash160,
  hash256,
  binToHex,
  hexToBin,
  encodePrivateKeyWif,
  decodePrivateKeyWif,
  encodeCashAddress,
  cashAddressToLockingBytecode,
  encodeTransaction,
  decodeTransaction,
  encodeDataPush,
  encodeSigningSerializationBch,
  SigningSerializationType,
  valueSatoshisToBin,
  encodeTransactionOutput,
  encodeTransactionOutpoints,
  encodeTransactionInputSequenceNumbersForSigning,
  encodeTransactionOutputsForSigning,
  flattenBinArray
} from '@bitauth/libauth';

export { decodeWif, addressFromPublicKey, addressFromWif, signP2pkhTransaction } from './p2pkh.js';
export {
  payCodeFromPrivateKey,
  decodePayCode,
  isPayCode,
  planPayroll,
  buildPayroll,
  findPieces,
  collectPieces,
  transactionId,
  signTextMessage
} from './private-pay.js';
