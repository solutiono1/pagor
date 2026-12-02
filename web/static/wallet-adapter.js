// Pagor wallet adapter. One interface for every chain. BCH is the only live
// implementation; other chains fail loudly instead of pretending to work.
// Pagor never holds keys or funds. Importing an existing key is a future,
// explicit user choice and is not part of this adapter.

import { chainById, isLive } from './chains.js';
import { EvmWallet, EVM_CHAINS, getBalanceViaRpc, prepareTransaction, broadcastViaRpc } from './evm-wallet.js';
import { storedAddress as storedWalletAddress, hasWallet as hasStoredWallet } from './wallet-kit.js';
import {
  hasWallet as hasPagorEvmWallet,
  isUnlocked as isEvmUnlocked,
  currentAddress as currentEvmAddress,
  signTransaction as signEvmTransaction,
  signPersonalMessage as signEvmPersonalMessage
} from './evm-kit.js';

const API = () => (typeof window !== 'undefined' && window.PAGOR_API_BASE) || '';

export class PagorWalletAdapter {
  constructor(chainId) {
    const chain = chainById(chainId);
    if (!chain) throw new Error('Unknown chain: ' + chainId);
    this.chainId = chainId;
    this.chain = chain;
  }

  get supported() {
    return isLive(this.chainId) && this.chainId === 'bch';
  }

  async connect() {
    throw new Error('Wallet adapter for ' + this.chain.name + ' is not available yet');
  }

  async disconnect() {
    throw new Error('Wallet adapter for ' + this.chain.name + ' is not available yet');
  }

  get address() {
    return null;
  }

  get connected() {
    return false;
  }

  async getUtxos() {
    throw new Error('UTXO reads are not available on ' + this.chain.name);
  }

  async signTransaction() {
    throw new Error('Signing is not available on ' + this.chain.name);
  }

  async broadcast() {
    throw new Error('Broadcast is not available on ' + this.chain.name);
  }
}

export class BchAdapter extends PagorWalletAdapter {
  constructor() {
    super('bch');
  }

  get supported() {
    return true;
  }

  // "imported": the private key is decrypted and ready to sign right now.
  get imported() {
    return Boolean(typeof window !== 'undefined' && window.PagorKeyWallet && window.PagorKeyWallet.connected);
  }

  get pagorKeyStored() {
    return hasStoredWallet();
  }

  // Signing requires the decrypted key; viewing the address and balance does
  // not, since the address is stored unencrypted on this device the moment a
  // Pagor wallet is created or imported. A user who is signed into their
  // account should be able to see their balance without re-entering a
  // passphrase every time -- the passphrase only gates spending.
  get unlocked() {
    return this.imported;
  }

  async connect() {
    if (this.imported) {
      return { address: window.PagorKeyWallet.address, imported: true };
    }
    throw new Error('Unlock your Pagor wallet or import a key on the Wallet page.');
  }

  async restore() {
    return this.connected;
  }

  async disconnect() {
    if (this.imported) window.PagorKeyWallet.forget();
  }

  get address() {
    if (this.imported) return window.PagorKeyWallet.address;
    return storedWalletAddress();
  }

  get connected() {
    return this.imported || hasStoredWallet();
  }

  async getUtxos() {
    if (!this.address) throw new Error('Set up a wallet first');
    const res = await fetch(API() + '/api/wallet/utxos?address=' + encodeURIComponent(this.address));
    if (!res.ok) throw new Error('Could not load wallet UTXOs');
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error('Unexpected UTXO response');
    return data;
  }

  async signTransaction(review, built) {
    if (!this.unlocked) throw new Error('Unlock your Pagor wallet first');
    if (!window.PagorSigner) throw new Error('Signer module is not loaded');
    return window.PagorSigner.sign(review, built);
  }

  async broadcast(rawTx) {
    if (!window.PagorSigner) throw new Error('Signer module is not loaded');
    return window.PagorSigner.broadcast(rawTx);
  }
}

export class EvmAdapter extends PagorWalletAdapter {
  constructor(chainId) {
    super(chainId);
    this.evm = new EvmWallet(chainId);
  }

  get supported() {
    return Boolean(EVM_CHAINS[this.chainId]);
  }

  get config() {
    return EVM_CHAINS[this.chainId];
  }

  // True once a Pagor-held EVM key exists on this device (locked or not).
  // One key, generated or imported once at onboarding, covers every EVM
  // chain pagor supports -- unlike an injected wallet, it has no notion of
  // "currently selected network".
  get pagorKeyStored() {
    return hasPagorEvmWallet();
  }

  // Signing requires the decrypted key; viewing the address and balance
  // does not -- same principle as the BCH adapter.
  get unlocked() {
    return this.pagorKeyStored ? isEvmUnlocked() : this.evm.connected;
  }

  async connect() {
    if (this.pagorKeyStored) return { address: currentEvmAddress(), pagorKey: true };
    return this.evm.connect();
  }

  async restore() {
    if (this.pagorKeyStored) return true;
    return this.evm.restore();
  }

  async disconnect() {
    // Forgetting the Pagor-held key from this device is a deliberate action
    // that belongs with the wallet kit's own UI, not a casual disconnect
    // here -- same as the BCH adapter.
    if (this.pagorKeyStored) return;
    return this.evm.disconnect();
  }

  get address() {
    if (this.pagorKeyStored) return currentEvmAddress();
    return this.evm.address;
  }

  get connected() {
    return this.pagorKeyStored || this.evm.connected;
  }

  get currentChainId() {
    return this.pagorKeyStored ? this.config.chainId : this.evm.currentChainId;
  }

  get onChain() {
    if (this.pagorKeyStored) return true;
    return this.evm.onChain;
  }

  async getBalance() {
    if (!this.address) throw new Error('Set up a wallet first');
    if (this.pagorKeyStored) return getBalanceViaRpc(this.config, this.address);
    return this.evm.getBalance();
  }

  async signMessage(message) {
    if (this.pagorKeyStored) {
      if (!isEvmUnlocked()) throw new Error('Unlock your Pagor wallet first');
      return signEvmPersonalMessage(message);
    }
    return this.evm.signMessage(message);
  }

  // With a Pagor-held key, this fetches live nonce/fee/gas data from the
  // chain, signs locally, and returns {rawTx, hash} -- nothing is
  // broadcast yet; call broadcast() with the result's rawTx. With an
  // injected wallet, eth_sendTransaction signs and submits in one step (the
  // extension's own behavior) and returns a transaction hash directly.
  async signTransaction(partialTx) {
    if (this.pagorKeyStored) {
      if (!isEvmUnlocked()) throw new Error('Unlock your Pagor wallet first');
      const prepared = await prepareTransaction(this.config, { from: this.address, ...partialTx });
      return signEvmTransaction(prepared);
    }
    return this.evm.sendTransaction(partialTx);
  }

  async broadcast(rawTx) {
    if (this.pagorKeyStored) return broadcastViaRpc(this.config, rawTx);
    throw new Error('EVM wallets broadcast when they sign. Call signTransaction with explicit user approval.');
  }
}

const AVAILABLE = Object.freeze({ bch: BchAdapter, arc: EvmAdapter, base: EvmAdapter });

export function adapterFor(chainId) {
  const Adapter = AVAILABLE[chainId];
  return Adapter ? new Adapter(chainId) : new PagorWalletAdapter(chainId);
}

export function supportedChains() {
  return Object.keys(AVAILABLE);
}
