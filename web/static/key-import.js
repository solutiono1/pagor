// Imported BCH key. The key lives in this tab's memory only. It is never
// written to localStorage, never sent to the Pagor API, and cleared on
// reload, tab close, or explicit forget. Importing a key is less safe than a
// hardware wallet, so the UI warns before it is used.

const state = {
  key: null,
  address: null,
  network: null,
  compressed: true,
  mod: null
};

async function module() {
  if (!state.mod) state.mod = await import('/static/vendor/bch.js');
  return state.mod;
}

function emit(name, detail) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

export async function previewWif(wif) {
  const mod = await module();
  const decoded = mod.addressFromWif(String(wif || '').trim());
  return {
    address: decoded.address,
    network: decoded.network,
    compressed: decoded.compressed
  };
}

export async function importWif(wif) {
  const mod = await module();
  const decoded = mod.addressFromWif(String(wif || '').trim());
  state.key = {
    privateKey: decoded.privateKey,
    publicKey: decoded.publicKey
  };
  state.address = decoded.address;
  state.network = decoded.network;
  state.compressed = decoded.compressed;
  emit('pagor-key-ready', { address: state.address, network: state.network });
  return { address: state.address, network: state.network, compressed: state.compressed };
}

export function forget() {
  if (state.key) {
    state.key.privateKey.fill(0);
    state.key.publicKey.fill(0);
  }
  state.key = null;
  state.address = null;
  state.network = null;
  emit('pagor-key-forget', {});
}

export function isConnected() {
  return Boolean(state.key);
}

export function currentAddress() {
  return state.address;
}

// Sign a reviewed transaction locally. `built` is the object produced by
// PagorSigner.build: { transactionHex, sourceOutputs, inputPaths }.
export async function sign(review, built) {
  if (!state.key) throw new Error('Import a key first');
  if (!built || !built.transactionHex) throw new Error('Nothing to sign');
  if (!Array.isArray(built.sourceOutputs) || built.sourceOutputs.length === 0) {
    throw new Error('Missing source outputs');
  }
  const mod = await module();
  const signedTransaction = mod.signP2pkhTransaction(
    built.transactionHex,
    built.sourceOutputs,
    state.key.privateKey,
    state.key.publicKey
  );
  return { signedTransaction };
}

// Everything below uses the key without ever handing it to the caller.
async function withKey(use) {
  if (!state.key) throw new Error('Unlock your Bitcoin Cash wallet first.');
  return use(await module(), state.key);
}

const payCode = () => withKey((mod, key) => mod.payCodeFromPrivateKey(key.privateKey));
const signText = (message) => withKey((mod, key) => mod.signTextMessage(message, key.privateKey));
const buildPayroll = (options) => withKey((mod, key) => mod.buildPayroll({ ...options, privateKey: key.privateKey, publicKey: key.publicKey }));

// The transaction comes from a server, so check it is the one asked for.
function checkTransaction(mod, rawTx, txid) {
  if (mod.transactionId(rawTx) !== txid) throw new Error('The network returned a different transaction.');
}

const payslipTotal = (rawTx, txid) => withKey((mod, key) => {
  checkTransaction(mod, rawTx, txid);
  const { pieces, total } = mod.findPieces(rawTx, key.privateKey);
  return { pieces: pieces.length, total };
});

const collectPayslip = ({ rawTx, txid, to, feeRate }) => withKey((mod, key) => {
  checkTransaction(mod, rawTx, txid);
  const lock = mod.cashAddressToLockingBytecode(to);
  if (typeof lock === 'string' || !String(to).startsWith('bitcoincash:')) throw new Error('Enter a valid Bitcoin Cash address.');
  return mod.collectPieces({ rawTx, privateKey: key.privateKey, lockingBytecode: lock.bytecode, feeRate });
});

if (typeof window !== 'undefined') {
  window.PagorKeyWallet = {
    get connected() { return isConnected(); },
    get address() { return currentAddress(); },
    preview: previewWif,
    import: importWif,
    forget,
    sign,
    payCode,
    signText,
    buildPayroll,
    payslipTotal,
    collectPayslip
  };
}
