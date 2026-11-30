// Review-first BCH payment path. The device wallet or an imported key signs
// locally after review. Broadcasting is always a separate, explicit call.
// Nothing is broadcast automatically.

import { planPayment, paymentUri } from './payment-math.js';

const API = () => window.PAGOR_API_BASE || '';
let cachedConfig = null;

async function config() {
  if (!cachedConfig) {
    const res = await fetch(API() + '/api/config', { cache: 'no-store' });
    if (!res.ok) throw new Error('Could not load payment configuration');
    cachedConfig = await res.json();
  }
  return cachedConfig;
}

function reverseHex32(hexString) {
  const bytes = String(hexString).replace(/^0x/, '');
  let out = '';
  for (let i = bytes.length - 2; i >= 0; i -= 2) out += bytes.slice(i, i + 2);
  return out;
}

// The active signer is the device wallet or an imported in-memory key.
async function walletContext() {
  if (typeof window !== 'undefined' && window.PagorKeyWallet && window.PagorKeyWallet.connected) {
    const mod = await import('/static/vendor/bch.js');
    return { address: window.PagorKeyWallet.address, mod, imported: true };
  }
  throw new Error('Unlock your Pagor wallet or import a key first');
}

async function fetchUtxos(address) {
  const res = await fetch(API() + '/api/wallet/utxos?address=' + encodeURIComponent(address));
  if (!res.ok) throw new Error('Could not load wallet UTXOs');
  const utxos = await res.json();
  if (!Array.isArray(utxos)) throw new Error('Unexpected UTXO response');
  return utxos;
}

function findInputPaths(mod, mgr, address) {
  const paths = {};
  for (let chain = 0; chain <= 1; chain++) {
    for (let index = 0; index < 100; index++) {
      try {
        const pubkey = mgr.getPubkey(chain, BigInt(index));
        if (!pubkey) continue;
        const derived = mod.pubkeyToCashAddress(pubkey);
        if (derived === address) paths[address] = [chain, index];
      } catch (error) {
        // Wallets may not expose every derived key. Skip it.
      }
    }
  }
  return paths;
}

function makeSourceOutputs(mod, plan, address) {
  const lockingBytecode = mod.cashAddressToLockingBytecode(address).bytecode;
  return plan.inputs.map((utxo) => {
    const outpointTransactionHash = mod.hexToBin(reverseHex32(utxo.tx_hash));
    return {
      outpointIndex: utxo.tx_pos,
      outpointTransactionHash,
      sequenceNumber: 0xfffffffe,
      unlockingBytecode: new Uint8Array(),
      valueSatoshis: BigInt(utxo.value),
      lockingBytecode
    };
  });
}

window.PagorSigner = {
  async review({ to, amountSats }) {
    const context = await walletContext();
    if (!to) throw new Error('Missing destination address');
    const [settings, utxos] = await Promise.all([
      config(),
      fetchUtxos(context.address)
    ]);
    const feeRate = settings.feeRate || window.PAGOR_FEE_RATE || 1;
    const plan = planPayment(utxos, amountSats, feeRate);
    const bch = (Number(plan.amount) / 100000000).toFixed(8);
    return {
      to,
      address: context.address,
      feeRate,
      imported: context.imported,
      ...plan,
      summary: `Pay ${bch} BCH to ${to}. Network fee ${plan.fee.toString()} sats. Change ${plan.change.toString()} sats.`
    };
  },

  async build(review) {
    const context = await walletContext();
    const { mod } = context;
    const toLock = mod.cashAddressToLockingBytecode(review.to).bytecode;
    const changeLock = mod.cashAddressToLockingBytecode(review.address).bytecode;
    const sourceOutputs = makeSourceOutputs(mod, review, review.address);
    const inputs = sourceOutputs.map((source) => ({
      outpointIndex: source.outpointIndex,
      outpointTransactionHash: source.outpointTransactionHash,
      sequenceNumber: 0xfffffffe,
      unlockingBytecode: new Uint8Array()
    }));
    let inputPaths = [];
    if (!context.imported && context.mgr) {
      const paths = findInputPaths(mod, context.mgr, review.address);
      const path = paths[review.address];
      inputPaths = inputs.map((_, i) => [
        i,
        path ? (path[0] === 0 ? 'receive' : 'change') : 'receive',
        path ? path[1] : 0
      ]);
    }
    const outputs = [{ lockingBytecode: toLock, valueSatoshis: review.amount }];
    if (review.change > 0n) outputs.push({ lockingBytecode: changeLock, valueSatoshis: review.change });
    const transactionHex = mod.binToHex(mod.encodeTransaction({
      version: 2, inputs, outputs, locktime: 0
    }));
    return { transactionHex, sourceOutputs, inputPaths };
  },

  async sign(review, built) {
    const context = await walletContext();
    if (!context.imported) {
      throw new Error('Unlock your Pagor wallet or import a key first');
    }
    const result = await window.PagorKeyWallet.sign(review, built);
    return result.signedTransaction;
  },

  // Convenience path for callers that want review, build and sign together.
  // It still stops before broadcast.
  async pay({ to, amountSats }) {
    const review = await this.review({ to, amountSats });
    const built = await this.build(review);
    const signedTransaction = await this.sign(review, built);
    return { review, built, signedTransaction };
  },

  async broadcast(rawTx) {
    if (!rawTx) throw new Error('No signed transaction to broadcast');
    const res = await fetch(API() + '/api/wallet/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawTx })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Broadcast failed');
    return data.txid;
  },

  uri(review) {
    return paymentUri(review.to, review.amount);
  }
};
