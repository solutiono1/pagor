// EVM wallet adapter for injected wallets (MetaMask, Rabby, Coinbase Wallet,
// and any other EIP-1193 provider). Pagor never holds keys or funds. The
// wallet prompts for every signature and every transaction.

const ADDRESS_KEY = 'pagor_evm_address';
const CHAIN_KEY = 'pagor_evm_chain';

export const EVM_CHAINS = Object.freeze({
  arc: {
    id: 'arc',
    name: 'Arc',
    chainId: 5042,
    hexChainId: '0x13b2',
    rpcUrl: 'https://rpc.mainnet.arc.io',
    explorer: 'https://explorer.arc.io',
    nativeCurrency: { name: 'USDC', symbol: 'USDC', decimals: 18 },
    stable: { symbol: 'USDC', decimals: 18, native: true }
  },
  base: {
    id: 'base',
    name: 'Base',
    chainId: 8453,
    hexChainId: '0x2105',
    rpcUrl: 'https://mainnet.base.org',
    explorer: 'https://basescan.org',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    stable: {
      symbol: 'USDC',
      decimals: 6,
      address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
    }
  }
});

export function getInjectedProvider() {
  if (typeof window === 'undefined') return null;
  return window.ethereum || null;
}

export function formatUnits(value, decimals) {
  const raw = BigInt(value);
  const base = 10n ** BigInt(decimals);
  const whole = raw / base;
  const fraction = (raw % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return fraction ? whole.toString() + '.' + fraction : whole.toString();
}

function hexToBigInt(hex) {
  return BigInt(hex);
}

function balanceOfData(address) {
  const clean = address.toLowerCase().replace(/^0x/, '');
  return '0x70a08231' + clean.padStart(64, '0');
}

// Inverse of formatUnits: turns a human-entered decimal string ("12.5") into
// the integer minor-unit amount a transaction actually carries.
export function parseUnits(amountStr, decimals) {
  const trimmed = String(amountStr).trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) throw new Error('Enter a valid amount.');
  const [whole, fraction = ''] = trimmed.split('.');
  if (fraction.length > decimals) throw new Error('Too many decimal places for this asset.');
  const paddedFraction = fraction.padEnd(decimals, '0');
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(paddedFraction || '0');
}

// Call data for an ERC-20 transfer(address,uint256) -- used to send a token
// like Base's USDC, where the asset lives in a contract rather than as the
// chain's native currency.
export function erc20TransferData(to, amountMinor) {
  const clean = String(to).toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{40}$/.test(clean)) throw new Error('Invalid recipient address.');
  return '0xa9059cbb' + clean.padStart(64, '0') + BigInt(amountMinor).toString(16).padStart(64, '0');
}

function utf8Hex(text) {
  return '0x' + Array.from(new TextEncoder().encode(text))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

// Direct JSON-RPC against the chain's own public endpoint. Used by the
// Pagor-held key path, which has no injected provider to go through: a
// balance or a signed transaction only ever needs the chain's RPC, never a
// browser wallet extension.
export async function rpcRequest(rpcUrl, method, params) {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params || [] })
  });
  const body = await res.json();
  if (body.error) throw new Error(body.error.message || 'RPC error');
  return body.result;
}

export async function getBalanceViaRpc(config, address) {
  const nativeHex = await rpcRequest(config.rpcUrl, 'eth_getBalance', [address, 'latest']);
  const nativeValue = hexToBigInt(nativeHex);
  const native = {
    symbol: config.nativeCurrency.symbol,
    decimals: config.nativeCurrency.decimals,
    value: nativeValue,
    display: formatUnits(nativeValue, config.nativeCurrency.decimals)
  };

  let stable = null;
  if (config.stable.native) {
    stable = { symbol: config.stable.symbol, decimals: config.stable.decimals, value: nativeValue, display: native.display };
  } else if (config.stable.address) {
    try {
      const result = await rpcRequest(config.rpcUrl, 'eth_call', [{ to: config.stable.address, data: balanceOfData(address) }, 'latest']);
      const value = hexToBigInt(result);
      stable = { symbol: config.stable.symbol, decimals: config.stable.decimals, value, display: formatUnits(value, config.stable.decimals) };
    } catch (error) {
      stable = null;
    }
  }
  return { chain: config.id, address, native, stable };
}

// Fetches a reasonable fee suggestion and the current nonce, then returns a
// transaction ready to sign. gasLimit is estimated unless the caller
// supplies one (useful for a simple native-asset send where 21000 is known
// to be enough).
export async function prepareTransaction(config, { from, to, value, data, gasLimit }) {
  const [nonceHex, block, priorityHex] = await Promise.all([
    rpcRequest(config.rpcUrl, 'eth_getTransactionCount', [from, 'pending']),
    rpcRequest(config.rpcUrl, 'eth_getBlockByNumber', ['latest', false]),
    rpcRequest(config.rpcUrl, 'eth_maxPriorityFeePerGas', []).catch(() => '0x3b9aca00') // 1 gwei fallback
  ]);
  const baseFee = hexToBigInt(block.baseFeePerGas || '0x0');
  const priority = hexToBigInt(priorityHex);
  const maxPriorityFeePerGas = priority;
  const maxFeePerGas = baseFee * 2n + priority;

  const txForEstimate = { from, to, value: value ? '0x' + BigInt(value).toString(16) : '0x0', data: data || '0x' };
  const estimatedGas = gasLimit
    ? BigInt(gasLimit)
    : hexToBigInt(await rpcRequest(config.rpcUrl, 'eth_estimateGas', [txForEstimate]));

  return {
    chainId: config.chainId,
    nonce: hexToBigInt(nonceHex),
    maxPriorityFeePerGas,
    maxFeePerGas,
    gasLimit: estimatedGas,
    to,
    value: value ? BigInt(value) : 0n,
    data: data || '0x'
  };
}

export async function broadcastViaRpc(config, rawTx) {
  return rpcRequest(config.rpcUrl, 'eth_sendRawTransaction', [rawTx]);
}

function remember(address, chain) {
  try {
    localStorage.setItem(ADDRESS_KEY, address);
    localStorage.setItem(CHAIN_KEY, chain);
  } catch (error) {
    // Private mode can block storage. The in-memory session still works.
  }
}

function forget() {
  try {
    localStorage.removeItem(ADDRESS_KEY);
    localStorage.removeItem(CHAIN_KEY);
  } catch (error) {}
}

export class EvmWallet {
  constructor(chainId) {
    const config = EVM_CHAINS[chainId];
    if (!config) throw new Error('Unknown EVM chain: ' + chainId);
    this.config = config;
    this.address = null;
    this.connected = false;
    this.currentChainId = null;
    this.provider = null;
    this.bound = false;
  }

  get available() {
    return Boolean(getInjectedProvider());
  }

  get onChain() {
    return this.connected && this.currentChainId === this.config.chainId;
  }

  _provider() {
    const provider = this.provider || getInjectedProvider();
    if (!provider) {
      throw new Error('No EVM wallet found. Install MetaMask, Rabby, or another browser wallet.');
    }
    this.provider = provider;
    return provider;
  }

  async _request(method, params) {
    return this._provider().request({ method, params });
  }

  _bind() {
    const provider = this.provider;
    if (this.bound || !provider || typeof provider.on !== 'function') return;
    this.bound = true;
    provider.on('accountsChanged', (accounts) => {
      if (!Array.isArray(accounts) || accounts.length === 0) {
        this.address = null;
        this.connected = false;
        forget();
        this._emit('pagor-evm-disconnect');
        return;
      }
      this.address = accounts[0];
      this.connected = true;
      remember(this.address, this.config.id);
      this._emit('pagor-evm-ready');
    });
    provider.on('chainChanged', (hex) => {
      this.currentChainId = Number.parseInt(hex, 16);
      this._emit('pagor-evm-ready');
    });
  }

  _emit(name, extra) {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(name, {
      detail: {
        chain: this.config.id,
        address: this.address,
        chainId: this.currentChainId,
        ...extra
      }
    }));
  }

  async _chainId() {
    const hex = await this._request('eth_chainId');
    return Number.parseInt(hex, 16);
  }

  async _ensureChain() {
    const current = await this._chainId();
    if (current === this.config.chainId) return;
    try {
      await this._request('wallet_switchEthereumChain', [{ chainId: this.config.hexChainId }]);
    } catch (error) {
      const code = error && error.code;
      const message = String((error && error.message) || '');
      if (code === 4902 || /unrecognized chain|not added|unknown chain/i.test(message)) {
        await this._request('wallet_addEthereumChain', [{
          chainId: this.config.hexChainId,
          chainName: this.config.name,
          nativeCurrency: this.config.nativeCurrency,
          rpcUrls: [this.config.rpcUrl],
          blockExplorerUrls: [this.config.explorer]
        }]);
        await this._request('wallet_switchEthereumChain', [{ chainId: this.config.hexChainId }]);
      } else {
        throw error;
      }
    }
  }

  async connect() {
    const accounts = await this._request('eth_requestAccounts');
    if (!Array.isArray(accounts) || accounts.length === 0) {
      throw new Error('Your wallet returned no account.');
    }
    await this._ensureChain();
    this.address = accounts[0];
    this.connected = true;
    this.currentChainId = await this._chainId();
    remember(this.address, this.config.id);
    this._bind();
    this._emit('pagor-evm-ready');
    return { address: this.address, chainId: this.currentChainId, chain: this.config };
  }

  async restore() {
    if (typeof window === 'undefined') return false;
    const provider = getInjectedProvider();
    if (!provider) return false;
    this.provider = provider;
    let accounts;
    try {
      accounts = await provider.request({ method: 'eth_accounts' });
    } catch (error) {
      return false;
    }
    if (!Array.isArray(accounts) || accounts.length === 0) return false;

    let storedChain = null;
    let storedAddress = null;
    try {
      storedChain = localStorage.getItem(CHAIN_KEY);
      storedAddress = localStorage.getItem(ADDRESS_KEY);
    } catch (error) {}

    this.currentChainId = await this._chainId();
    const matches = this.currentChainId === this.config.chainId;
    if (storedChain && storedChain !== this.config.id && !matches) return false;
    if (!storedChain && !matches) return false;

    this.address = storedAddress && accounts.includes(storedAddress) ? storedAddress : accounts[0];
    this.connected = true;
    this._bind();
    this._emit('pagor-evm-ready', { restored: true, matches });
    return { address: this.address, chainId: this.currentChainId, matches };
  }

  async disconnect() {
    try {
      await this._request('wallet_revokePermissions', [{ eth_accounts: {} }]);
    } catch (error) {
      // Not every wallet supports revoking permissions. Pagor still forgets
      // the link locally, and the wallet can revoke it from its own settings.
    }
    this.address = null;
    this.connected = false;
    this.currentChainId = null;
    forget();
    this._emit('pagor-evm-disconnect');
  }

  async getBalance() {
    if (!this.connected || !this.address) throw new Error('Connect a wallet first');
    if (!this.onChain) throw new Error('Switch your wallet to ' + this.config.name + ' first');

    const nativeHex = await this._request('eth_getBalance', [this.address, 'latest']);
    const nativeValue = hexToBigInt(nativeHex);
    const native = {
      symbol: this.config.nativeCurrency.symbol,
      decimals: this.config.nativeCurrency.decimals,
      value: nativeValue,
      display: formatUnits(nativeValue, this.config.nativeCurrency.decimals)
    };

    let stable = null;
    if (this.config.stable.native) {
      stable = {
        symbol: this.config.stable.symbol,
        decimals: this.config.stable.decimals,
        value: nativeValue,
        display: native.display
      };
    } else if (this.config.stable.address) {
      try {
        const result = await this._request('eth_call', [{
          to: this.config.stable.address,
          data: balanceOfData(this.address)
        }, 'latest']);
        const value = hexToBigInt(result);
        stable = {
          symbol: this.config.stable.symbol,
          decimals: this.config.stable.decimals,
          value,
          display: formatUnits(value, this.config.stable.decimals)
        };
      } catch (error) {
        stable = null;
      }
    }

    return { chain: this.config.id, address: this.address, native, stable };
  }

  async signMessage(message) {
    if (!this.connected || !this.address) throw new Error('Connect a wallet first');
    return this._request('personal_sign', [utf8Hex(String(message)), this.address]);
  }

  async sendTransaction(tx) {
    if (!this.connected || !this.address) throw new Error('Connect a wallet first');
    await this._ensureChain();
    return this._request('eth_sendTransaction', [{ from: this.address, ...tx }]);
  }
}
