// Wallet page: total balance, per-asset balances, live chain connections and
// account activity. Balances are read in the browser and never sent to the
// Pagor API. Only chains with a working adapter are shown.

import { CHAINS, chainById } from './chains.js';
import { adapterFor, supportedChains } from './wallet-adapter.js';
import { aggregateBalance } from './balance.js';
import { EVM_CHAINS, parseUnits, erc20TransferData } from './evm-wallet.js';

const list = document.getElementById('chain-list');
if (list) {
  const supported = new Set(supportedChains());
  const liveChains = CHAINS.filter((chain) => supported.has(chain.id));
  const adapters = new Map();
  const rows = new Map();
  const totalEl = document.getElementById('wallet-total');
  const totalNote = document.getElementById('wallet-total-note');
  const historyEl = document.getElementById('wallet-history');
  const actionResult = document.getElementById('wallet-action-result');
  let renderId = 0;

  for (const chain of liveChains) adapters.set(chain.id, adapterFor(chain.id));

  async function prices() {
    const cached = sessionStorage.getItem('pagor_prices');
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Date.now() - parsed.at < 5 * 60 * 1000) return parsed.data;
      } catch (error) {}
    }
    try {
      const res = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin-cash,ethereum&vs_currencies=usd', { cache: 'no-store' });
      const data = await res.json();
      const out = { bch: data['bitcoin-cash']?.usd || null, eth: data.ethereum?.usd || null };
      try { sessionStorage.setItem('pagor_prices', JSON.stringify({ at: Date.now(), data: out })); } catch (error) {}
      return out;
    } catch (error) {
      return { bch: null, eth: null };
    }
  }

  const money = (value) => {
    if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
    return '$' + Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  const build = () => {
    list.textContent = '';
    for (const chain of liveChains) {
      const row = document.createElement('div');
      row.className = 'chain-row';
      row.dataset.chain = chain.id;

      const main = document.createElement('div');
      main.className = 'chain-main';
      const name = document.createElement('b');
      name.textContent = chain.name;
      const meta = document.createElement('span');
      meta.className = 'chain-meta';
      meta.textContent = chain.stables.join(', ') + ' · ' + chain.kind.toUpperCase();
      const balance = document.createElement('div');
      balance.className = 'chain-balance';
      main.append(name, meta, balance);

      const actions = document.createElement('div');
      actions.className = 'chain-actions';
      const status = document.createElement('span');
      status.className = 'chain-status';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-line btn-sm';
      actions.append(status, button);

      row.append(main, actions);
      list.appendChild(row);
      rows.set(chain.id, { row, status, balance, button, actions });
    }
  };

  const setButton = (refs, label, handler, disabled = false) => {
    refs.button.textContent = label;
    refs.button.disabled = disabled;
    refs.button.onclick = handler;
  };

  const refresh = async () => {
    const id = ++renderId;
    const assets = [];
    const pricePromise = prices();

    for (const chain of liveChains) {
      const refs = rows.get(chain.id);
      const adapter = adapters.get(chain.id);
      refs.balance.textContent = '';
      refs.status.textContent = '';
      refs.actions.style.display = 'none';
      refs.row.dataset.supported = 'true';

      // One Pagor wallet, every chain it supports. A chain row is never
      // something to individually "connect" or "unlock" -- it just shows
      // the address and balance this device's Pagor wallet already has on
      // that chain. The one passphrase prompt lives at Send time, not here.
      if (!adapter.pagorKeyStored) {
        refs.status.textContent = 'Not set up yet';
        refs.actions.style.display = '';
        setButton(refs, 'Add', () => {
          const el = document.getElementById('kit-missing');
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        continue;
      }

      try {
        if (chain.id === 'bch') {
          const utxos = await adapter.getUtxos();
          const balance = aggregateBalance(utxos);
          if (id !== renderId) return;
          const bch = Number(balance.sats) / 100000000;
          refs.balance.textContent = balance.display + ' BCH · ' + balance.utxoCount + ' UTXOs';
          assets.push({
            chain: 'Bitcoin Cash', symbol: 'BCH', display: balance.display,
            usd: null, price: 'bch', amount: bch
          });
        } else {
          const total = await adapter.getBalance();
          if (id !== renderId) return;
          const parts = [];
          if (total.stable) {
            parts.push(total.stable.display + ' ' + total.stable.symbol);
            assets.push({
              chain: chain.name, symbol: total.stable.symbol, display: total.stable.display,
              usd: Number(total.stable.display) || 0
            });
          }
          if (total.native.symbol !== (total.stable && total.stable.symbol)) {
            parts.push(total.native.display + ' ' + total.native.symbol);
            assets.push({
              chain: chain.name, symbol: total.native.symbol, display: total.native.display,
              usd: null,
              price: total.native.symbol === 'ETH' ? 'eth' : null,
              amount: Number(total.native.display)
            });
          }
          refs.balance.textContent = parts.join(' · ');
        }
      } catch (error) {
        if (id !== renderId) return;
        refs.balance.textContent = error?.message || 'Could not read balance.';
        // Still connected, just couldn't read a balance right now (e.g. the
        // Electrum endpoint is slow or down). Record it as a degraded asset
        // row instead of leaving `assets` empty: otherwise the Balances
        // card falls back to "Connect or import a wallet", which is wrong
        // and misleading once a wallet actually is connected.
        assets.push({
          chain: chain.name, symbol: chain.id === 'bch' ? 'BCH' : chain.id.toUpperCase(),
          display: '—', usd: null
        });
      }
    }

    const updateTotals = () => {
      const total = assets.reduce((sum, asset) => sum + (asset.usd || 0), 0);
      totalEl.textContent = money(total);
      const connected = liveChains.filter((chain) => adapters.get(chain.id).connected).length;
      totalNote.textContent = connected === 0
        ? 'Connect or import a wallet to see your balance.'
        : 'Estimated across ' + connected + ' connected chain' + (connected === 1 ? '' : 's') + '.';
    };
    if (id !== renderId) return;
    updateTotals();
    const priceList = await pricePromise;
    if (id !== renderId) return;
    for (const asset of assets) {
      if (asset.price === 'bch' && priceList.bch) asset.usd = asset.amount * priceList.bch;
      if (asset.price === 'eth' && priceList.eth) asset.usd = asset.amount * priceList.eth;
    }
    updateTotals();
  };

  const SENT_LOG_KEY = 'pagor_sent_log';

  // Pagor never holds funds or sees wallet activity server-side, so a sent
  // payment can only be recorded on the device that broadcast it. This is a
  // local-only log of this browser's own successful broadcasts, merged with
  // the server-known link/payroll/proof history below.
  function recordSentTx(txid, to, chainId, symbol, amountDisplay) {
    try {
      const raw = localStorage.getItem(SENT_LOG_KEY);
      const log = raw ? JSON.parse(raw) : [];
      log.unshift({ type: 'sent', txid, to, chainId, symbol, amountDisplay, createdAt: new Date().toISOString() });
      localStorage.setItem(SENT_LOG_KEY, JSON.stringify(log.slice(0, 50)));
    } catch (error) {}
  }

  function sentTxLog() {
    try {
      const raw = localStorage.getItem(SENT_LOG_KEY);
      const log = raw ? JSON.parse(raw) : [];
      return Array.isArray(log) ? log : [];
    } catch (error) {
      return [];
    }
  }

  const activityBadge = (type) => {
    if (type === 'link') return 'link';
    if (type === 'payroll') return 'payroll';
    if (type === 'sent') return 'sent';
    return 'proof';
  };

  const renderHistory = async () => {
    if (!historyEl) return;
    const token = localStorage.getItem('pagor_session');
    if (!token) return;
    let recent = [];
    try {
      const res = await fetch((window.PAGOR_API_BASE || '') + '/api/portfolio', {
        headers: { Authorization: 'Bearer ' + token }
      });
      const data = await res.json();
      recent = Array.isArray(data.recent) ? data.recent : [];
    } catch (error) {
      historyEl.textContent = 'Could not load transaction history.';
      return;
    }
    const sent = sentTxLog().map((item) => ({
      type: 'sent',
      title: 'Sent ' + (item.amountDisplay || (Number(item.amountSats) / 100000000).toFixed(8)) + ' ' + (item.symbol || 'BCH'),
      detail: 'To ' + item.to,
      createdAt: item.createdAt
    }));
    const combined = [...sent, ...recent].sort((a, b) => {
      return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    });
    historyEl.textContent = '';
    if (combined.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'No transactions yet';
      historyEl.appendChild(empty);
      return;
    }
    for (const item of combined) {
      const row = document.createElement('div');
      row.className = 'activity-row';
      const badge = document.createElement('span');
      badge.className = 'activity-badge ' + (item.type || '');
      badge.textContent = activityBadge(item.type);
      const copy = document.createElement('div');
      copy.className = 'activity-copy';
      const title = document.createElement('b');
      title.textContent = item.title || item.type;
      const detail = document.createElement('small');
      detail.textContent = item.detail || '';
      copy.append(title, detail);
      const date = document.createElement('time');
      date.textContent = item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '';
      row.append(badge, copy, date);
      historyEl.appendChild(row);
    }
  };

  const sendBtn = document.getElementById('wallet-send');
  const sendPanel = document.getElementById('send-modal');
  const sendChain = document.getElementById('send-chain');
  const sendAmountLabel = document.getElementById('send-amount-label');
  const sendTo = document.getElementById('send-to');
  const sendAmount = document.getElementById('send-amount');
  const sendSummary = document.getElementById('send-summary');
  const sendSign = document.getElementById('send-sign');
  const sendBroadcast = document.getElementById('send-broadcast');
  const sendReviewBtn = document.getElementById('send-review');
  const sendClose = document.getElementById('send-close');
  let pendingSend = null; // { chainId, review?, partialTx?, symbol, amountDisplay }
  let signed = null;

  const resetSend = () => {
    pendingSend = null;
    signed = null;
    if (sendSummary) sendSummary.textContent = '';
    if (sendSign) sendSign.hidden = true;
    if (sendBroadcast) sendBroadcast.hidden = true;
  };

  const syncSendChainOptions = () => {
    if (!sendChain) return;
    const connected = liveChains.filter((chain) => adapters.get(chain.id)?.connected);
    sendChain.textContent = '';
    for (const chain of connected) {
      const option = document.createElement('option');
      option.value = chain.id;
      option.textContent = chain.name;
      sendChain.appendChild(option);
    }
    syncAmountLabel();
  };

  const syncAmountLabel = () => {
    if (!sendAmountLabel || !sendChain) return;
    const chain = chainById(sendChain.value);
    const isBch = !chain || chain.id === 'bch';
    sendAmountLabel.textContent = isBch ? 'Amount (BCH)' : 'Amount (' + chain.stables[0] + ')';
    if (sendTo) sendTo.placeholder = isBch ? 'bitcoincash:...' : '0x...';
  };

  if (sendChain) sendChain.addEventListener('change', syncAmountLabel);

  if (sendBtn) {
    sendBtn.addEventListener('click', async () => {
      const anyConnected = liveChains.some((chain) => adapters.get(chain.id)?.connected);
      if (!anyConnected) {
        actionResult.textContent = 'Set up a wallet first.';
        return;
      }
      if (!window.PagorUnlock) {
        actionResult.textContent = 'Unlock your Pagor wallet to send.';
        return;
      }
      const unlocked = await window.PagorUnlock.request('Enter your passphrase to sign and send.');
      if (!unlocked) return;
      actionResult.textContent = '';
      resetSend();
      if (sendTo) sendTo.value = '';
      if (sendAmount) sendAmount.value = '';
      syncSendChainOptions();
      if (sendPanel) {
        sendPanel.hidden = false;
        sendTo?.focus();
      }
    });
  }
  if (sendClose) {
    sendClose.addEventListener('click', () => {
      resetSend();
      if (sendPanel) sendPanel.hidden = true;
    });
  }
  if (sendPanel) {
    sendPanel.addEventListener('click', (event) => {
      if (event.target === sendPanel) {
        resetSend();
        sendPanel.hidden = true;
      }
    });
  }
  if (sendReviewBtn) {
    sendReviewBtn.addEventListener('click', async () => {
      const chainId = sendChain?.value;
      const adapter = adapters.get(chainId);
      const to = sendTo?.value.trim();
      const amountStr = sendAmount?.value.trim();
      if (!adapter || !adapter.connected) {
        sendSummary.textContent = 'Set up that chain first.';
        return;
      }
      if (!to || !amountStr) {
        sendSummary.textContent = 'Enter a destination and an amount.';
        return;
      }
      sendSummary.textContent = 'Reviewing...';
      try {
        if (chainId === 'bch') {
          if (!window.PagorSigner) throw new Error('Signer is not loaded. Reload the page.');
          const amountSats = Math.round(Number(amountStr) * 100000000);
          if (!amountSats || amountSats <= 0) throw new Error('Enter an amount greater than zero.');
          const review = await window.PagorSigner.review({ to, amountSats });
          pendingSend = { chainId, review, symbol: 'BCH', amountDisplay: amountStr };
          sendSummary.textContent = review.summary;
        } else {
          const config = EVM_CHAINS[chainId];
          const decimals = config.stable.decimals;
          const amountMinor = parseUnits(amountStr, decimals);
          if (amountMinor <= 0n) throw new Error('Enter an amount greater than zero.');
          const partialTx = config.stable.native
            ? { to, value: amountMinor }
            : { to: config.stable.address, value: 0n, data: erc20TransferData(to, amountMinor) };
          pendingSend = { chainId, partialTx, symbol: config.stable.symbol, amountDisplay: amountStr };
          sendSummary.textContent = 'Send ' + amountStr + ' ' + config.stable.symbol + ' to ' + to + ' on ' + chainById(chainId).name + '. Nothing is signed yet.';
        }
        sendSign.hidden = false;
        sendBroadcast.hidden = true;
      } catch (error) {
        sendSummary.textContent = error?.message || 'Could not review the payment.';
      }
    });
  }
  if (sendSign) {
    sendSign.addEventListener('click', async () => {
      if (!pendingSend) return;
      const adapter = adapters.get(pendingSend.chainId);
      sendSummary.textContent = 'Signing locally...';
      try {
        if (pendingSend.chainId === 'bch') {
          const built = await window.PagorSigner.build(pendingSend.review);
          signed = await adapter.signTransaction(pendingSend.review, built);
        } else {
          const result = await adapter.signTransaction(pendingSend.partialTx);
          signed = result.rawTx;
        }
        sendSummary.textContent = 'Signed. Nothing has been broadcast. Review and broadcast when ready.';
        sendSign.hidden = true;
        sendBroadcast.hidden = false;
      } catch (error) {
        sendSummary.textContent = error?.message || 'Could not sign the payment.';
      }
    });
  }
  if (sendBroadcast) {
    sendBroadcast.addEventListener('click', async () => {
      if (!signed || !pendingSend) return;
      const adapter = adapters.get(pendingSend.chainId);
      sendSummary.textContent = 'Broadcasting...';
      try {
        const txid = await adapter.broadcast(signed);
        sendSummary.textContent = 'Broadcast: ' + txid;
        sendBroadcast.hidden = true;
        recordSentTx(txid, sendTo?.value.trim(), pendingSend.chainId, pendingSend.symbol, pendingSend.amountDisplay);
        renderHistory();
        signed = null;
        pendingSend = null;
      } catch (error) {
        sendSummary.textContent = error?.message || 'Broadcast failed.';
      }
    });
  }

  build();
  const restored = Promise.allSettled(liveChains.map((chain) => adapters.get(chain.id).restore?.()));

  // The Send shortcut on Home links to /wallet#send. Open the form once the
  // saved wallets are back and the unlock prompt has loaded.
  if (sendBtn && location.hash === '#send') {
    history.replaceState(null, '', location.pathname);
    const pageLoaded = document.readyState === 'complete'
      ? Promise.resolve()
      : new Promise((resolve) => window.addEventListener('load', resolve, { once: true }));
    Promise.all([restored, pageLoaded]).then(() => sendBtn.click());
  }
  window.addEventListener('pagor-wallet-ready', refresh);
  window.addEventListener('pagor-wallet-disconnect', refresh);
  window.addEventListener('pagor-evm-ready', refresh);
  window.addEventListener('pagor-evm-disconnect', refresh);
  refresh();
  renderHistory();
}
