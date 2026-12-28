// "Your pay code" on the Wallet page. The code is a public key: safe to share
// with an employer, useless for spending.

import { unlockBch } from './private-pay-client.js';

const card = document.getElementById('paycode-card');
if (card) {
  const button = document.getElementById('paycode-show');
  const output = document.getElementById('paycode-value');
  const status = document.getElementById('paycode-status');
  const refresh = () => { card.hidden = !window.PagorWalletKit?.hasWallet(); };
  window.addEventListener('load', refresh);
  window.addEventListener('pagor-key-ready', refresh);
  refresh();

  button.addEventListener('click', async () => {
    if (!output.hidden) {
      await navigator.clipboard.writeText(output.textContent);
      button.textContent = 'Copied';
      setTimeout(() => { button.textContent = 'Copy pay code'; }, 1500);
      return;
    }
    try {
      await unlockBch('Enter your passphrase to see your pay code.');
      output.textContent = await window.PagorKeyWallet.payCode();
      output.hidden = false;
      button.textContent = 'Copy pay code';
      status.textContent = '';
    } catch (error) {
      status.textContent = error.message;
    }
  });
}
