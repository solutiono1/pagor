// Wallet page: total balance, per-asset balances, live chain connections and
// account activity. Balances are read in the browser and never sent to the
// Pagor API. Only chains with a working adapter are shown.

import { CHAINS } from './chains.js';
import { adapterFor, supportedChains } from './wallet-adapter.js';
import { aggregateBalance } from './balance.js';

const list = document.getElementById('chain-list');
if (list) {
  const supported = new Set(supportedChains());
  const liveChains = CHAINS.filter((chain) => supported.has(chain.id));
  const adapters = new Map();
  const rows = new Map();
  const totalEl = document.getElementById('wallet-total');
  const totalNote = document.getElementById('wallet-total-note');
  const assetsEl = document.getElementById('wallet-assets');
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
      const address = document.createElement('div');
      address.className = 'chain-address';
      const balance = document.createElement('div');
      balance.className = 'chain-balance';
      main.append(name, meta, address, balance);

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
      rows.set(chain.id, { row, status, address, balance, button });
    }
  };

  const setButton = (refs, label, handler, disabled = false) => {
    refs.button.textContent = label;
    refs.button.disabled = disabled;
    refs.button.onclick = handler;
  };

  const renderAssets = (assets) => {
    assetsEl.textContent = '';
    if (assets.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'record-note';
      empty.textContent = 'Connect or import a wallet to see balances.';
      assetsEl.appendChild(empty);
      return;
    }
    for (const asset of assets) {
      const row = document.createElement('div');
      row.className = 'asset-row';
      const symbol = document.createElement('span');
      symbol.className = 'asset-symbol';
      symbol.textContent = asset.symbol;
      const copy = document.createElement('div');
      copy.className = 'asset-copy';
      const amount = document.createElement('b');
      amount.textContent = asset.display + ' ' + asset.symbol;
      const chain = document.createElement('small');
      chain.textContent = asset.chain;
      copy.append(amount, chain);
      const usd = document.createElement('span');
      usd.className = 'asset-usd';
      usd.textContent = money(asset.usd);
      row.append(symbol, copy, usd);
      assetsEl.appendChild(row);
    }
  };

  const refresh = async () => {
    const id = ++renderId;
    const assets = [];
    const pricePromise = prices();

    for (const chain of liveChains) {
      const refs = rows.get(chain.id);
      const adapter = adapters.get(chain.id);
      refs.address.textContent = '';
      refs.balance.textContent = '';
      refs.status.textContent = '';
      refs.row.dataset.supported = 'true';

      if (!adapter.connected) {
        refs.status.textContent = 'Not connected';
        if (chain.id === 'bch') {
          setButton(refs, 'Unlock or import', () => {
            const hasStored = typeof window !== 'undefined' && window.PagorWalletKit && window.PagorWalletKit.hasWallet();
            const el = hasStored ? document.getElementById('kit-pass') : document.getElementById('key-wif');
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              el.focus();
            }
          });
        } else {
          setButton(refs, 'Connect', async () => {
            refs.status.textContent = 'Opening wallet...';
            try {
              await adapter.connect();
              refresh();
            } catch (error) {
              refs.status.textContent = error?.message || 'Could not connect.';
            }
          });
        }
        continue;
      }

      refs.address.textContent = adapter.address || '';
      const onChain = chain.kind === 'evm' ? adapter.onChain : true;
      if (!onChain) {
        refs.status.textContent = 'Wallet is on another network';
        setButton(refs, 'Switch to ' + chain.name, async () => {
          refs.status.textContent = 'Switching...';
          try {
            await adapter.connect();
            refresh();
          } catch (error) {
            refs.status.textContent = error?.message || 'Could not switch.';
          }
        });
        continue;
      }

      refs.status.textContent = 'Connected';
      setButton(refs, 'Disconnect', async () => {
        try {
          await adapter.disconnect();
          refresh();
        } catch (error) {
          refs.status.textContent = error?.message || 'Could not disconnect.';
        }
      });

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
      }
    }

    const updateTotals = () => {
      const total = assets.reduce((sum, asset) => sum + (asset.usd || 0), 0);
      totalEl.textContent = money(total);
      const connected = liveChains.filter((chain) => adapters.get(chain.id).connected).length;
      totalNote.textContent = connected === 0
        ? 'Connect or import a wallet to see your balance.'
        : 'Estimated across ' + connected + ' connected chain' + (connected === 1 ? '' : 's') + '.';
      renderAssets(assets);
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

  const renderHistory = async () => {
    if (!historyEl) return;
    const token = localStorage.getItem('pagor_session');
    if (!token) return;
    try {
      const res = await fetch((window.PAGOR_API_BASE || '') + '/api/portfolio', {
        headers: { Authorization: 'Bearer ' + token }
      });
      const data = await res.json();
      const recent = Array.isArray(data.recent) ? data.recent : [];
      historyEl.textContent = '';
      if (recent.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty';
        empty.textContent = 'No transactions yet';
        historyEl.appendChild(empty);
        return;
      }
      for (const item of recent) {
        const row = document.createElement('div');
        row.className = 'activity-row';
        const badge = document.createElement('span');
        badge.className = 'activity-badge ' + (item.type || '');
        badge.textContent = item.type === 'link' ? 'link' : item.type === 'payroll' ? 'payroll' : 'proof';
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
    } catch (error) {
      historyEl.textContent = 'Could not load transaction history.';
    }
  };

  const sendBtn = document.getElementById('wallet-send');
  const receiveBtn = document.getElementById('wallet-receive');
  if (receiveBtn) {
    receiveBtn.addEventListener('click', () => {
      const connected = liveChains.filter((chain) => adapters.get(chain.id).connected);
      if (connected.length === 0) {
        actionResult.textContent = 'Connect or import a wallet first.';
        return;
      }
      const first = adapters.get(connected[0].id);
      actionResult.textContent = connected[0].name + ' address: ' + first.address;
    });
  }
  const sendPanel = document.getElementById('wallet-send-panel');
  const sendTo = document.getElementById('send-to');
  const sendAmount = document.getElementById('send-amount');
  const sendSummary = document.getElementById('send-summary');
  const sendSign = document.getElementById('send-sign');
  const sendBroadcast = document.getElementById('send-broadcast');
  const sendReviewBtn = document.getElementById('send-review');
  const sendClose = document.getElementById('send-close');
  let review = null;
  let built = null;
  let signed = null;

  const resetSend = () => {
    review = null;
    built = null;
    signed = null;
    if (sendSummary) sendSummary.textContent = '';
    if (sendSign) sendSign.hidden = true;
    if (sendBroadcast) sendBroadcast.hidden = true;
  };

  if (sendBtn) {
    sendBtn.addEventListener('click', () => {
      const bch = adapters.get('bch');
      if (!bch || !bch.connected) {
        actionResult.textContent = 'Unlock or import a BCH wallet to send.';
        return;
      }
      actionResult.textContent = '';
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
  if (sendReviewBtn) {
    sendReviewBtn.addEventListener('click', async () => {
      const to = sendTo?.value.trim();
      const amount = Number(sendAmount?.value);
      if (!to || !amount || amount <= 0) {
        sendSummary.textContent = 'Enter a destination and an amount.';
        return;
      }
      if (!window.PagorSigner) {
        sendSummary.textContent = 'Signer is not loaded. Reload the page.';
        return;
      }
      sendSummary.textContent = 'Reviewing...';
      try {
        review = await window.PagorSigner.review({ to, amountSats: Math.round(amount * 100000000) });
        sendSummary.textContent = review.summary;
        sendSign.hidden = false;
        sendBroadcast.hidden = true;
      } catch (error) {
        sendSummary.textContent = error?.message || 'Could not review the payment.';
      }
    });
  }
  if (sendSign) {
    sendSign.addEventListener('click', async () => {
      if (!review) return;
      sendSummary.textContent = 'Signing locally...';
      try {
        built = await window.PagorSigner.build(review);
        signed = await window.PagorSigner.sign(review, built);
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
      if (!signed) return;
      sendSummary.textContent = 'Broadcasting...';
      try {
        const txid = await window.PagorSigner.broadcast(signed);
        sendSummary.textContent = 'Broadcast: ' + txid;
        sendBroadcast.hidden = true;
        signed = null;
      } catch (error) {
        sendSummary.textContent = error?.message || 'Broadcast failed.';
      }
    });
  }

  build();
  for (const chain of liveChains) {
    const adapter = adapters.get(chain.id);
    if (adapter.restore) adapter.restore().catch(() => {});
  }
  window.addEventListener('pagor-wallet-ready', refresh);
  window.addEventListener('pagor-wallet-disconnect', refresh);
  window.addEventListener('pagor-evm-ready', refresh);
  window.addEventListener('pagor-evm-disconnect', refresh);
  refresh();
  renderHistory();
}
