// Opens a payslip. The link holds only the id of a public transaction, and the
// same link goes to everyone. This device's key picks out its own pieces, so
// nobody can use the link to see another person's pay, and neither can Pagor.

import { fetchTransaction, loadConfig, unlockBch } from './private-pay-client.js';

const $ = (id) => document.getElementById(id);
const API = window.PAGOR_API_BASE || '';
const txid = location.hash.slice(1).toLowerCase();
const DONE_KEY = 'pagor_payslip_' + txid;
const bch = (sats) => (Number(sats) / 1e8).toFixed(8) + ' BCH';
const say = (text) => { $('slip-status').textContent = text; };
let rawTx = null;
let pending = null;

function busy(button, work) {
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { await work(); } catch (error) { say(error?.message || 'Something went wrong. Try again.'); }
    button.disabled = false;
  });
}

function showMoved(id) {
  $('slip-move').hidden = true;
  say('You moved this pay already. Transaction: ' + id);
}

window.addEventListener('hashchange', () => location.reload());

if (!/^[0-9a-f]{64}$/.test(txid)) {
  $('slip-open').hidden = true;
  say('This payslip link is incomplete. Ask for it again.');
} else {
  window.addEventListener('load', () => {
    if (window.PagorWalletKit?.hasWallet()) return;
    $('slip-open').hidden = true;
    $('slip-setup').hidden = false;
    say('Open this link on the device that has your Pagor wallet, or import that wallet here.');
  });
}

busy($('slip-open'), async () => {
  say('Opening...');
  await loadConfig();
  await unlockBch('Enter your passphrase to open your payslip.');
  rawTx = await fetchTransaction(txid);
  if (!rawTx) throw new Error('This payment is not on the network yet. Try again in a minute.');
  const { pieces, total } = await window.PagorKeyWallet.payslipTotal(rawTx, txid);
  if (pieces === 0) throw new Error('There is no pay for this wallet in this run. Check that you gave the right pay code.');
  $('slip-amount').textContent = bch(total);
  $('slip-open').hidden = true;
  $('slip-to').value = window.PagorKeyWallet.address;
  $('slip-move').hidden = false;
  say('Only this wallet can see this amount.');
  const done = localStorage.getItem(DONE_KEY);
  if (done) showMoved(done);
});

$('slip-to').addEventListener('input', () => {
  pending = null;
  $('slip-collect').textContent = 'Review move';
});

busy($('slip-collect'), async () => {
  if (!pending) {
    const { feeRate } = await loadConfig();
    pending = await window.PagorKeyWallet.collectPayslip({ rawTx, txid, to: $('slip-to').value.trim(), feeRate });
    $('slip-collect').textContent = 'Move now';
    say('You will receive ' + bch(pending.received) + ' after a network fee of ' + bch(pending.fee) + '. Nothing has moved yet.');
    return;
  }
  say('Moving...');
  try {
    await window.PagorSigner.broadcast(pending.rawTx);
  } catch (error) {
    if (!(await fetchTransaction(pending.txid).catch(() => null))) {
      throw new Error(/missing|spent|conflict/i.test(error?.message || '')
        ? 'This pay has already been moved.'
        : 'Could not confirm the move. Press "Move now" to try again.');
    }
  }
  try { localStorage.setItem(DONE_KEY, pending.txid); } catch (error) {}
  showMoved(pending.txid);
  say('Done. ' + bch(pending.received) + ' is on its way to your wallet.');
});
