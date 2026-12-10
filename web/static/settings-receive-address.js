// Settings: shows and lets the user set the address a Link (and payroll, for
// EVM) pays into, per chain family. This is the one place a user with no
// Pagor-held key can register an external address (Paytaca, OKX, MetaMask,
// etc.) so Links work for them too, non-custodially.

const API = window.PAGOR_API_BASE || '';

const card = document.getElementById('receive-address-card');
if (card) {
  const bchInput = document.getElementById('receive-addr-bch');
  const evmInput = document.getElementById('receive-addr-evm');
  const bchBtn = document.getElementById('receive-addr-bch-save');
  const evmBtn = document.getElementById('receive-addr-evm-save');
  const resultEl = document.getElementById('receive-addr-result');

  const token = () => {
    try {
      return localStorage.getItem('pagor_session') || '';
    } catch (error) {
      return '';
    }
  };

  const setResult = (text, tone) => {
    resultEl.textContent = text;
    if (tone) resultEl.dataset.tone = tone;
    else delete resultEl.dataset.tone;
  };

  fetch(API + '/api/me', { headers: { Authorization: 'Bearer ' + token() } })
    .then((r) => r.json())
    .then((me) => {
      if (me.walletAddress) bchInput.value = me.walletAddress;
      if (me.evmAddress) evmInput.value = me.evmAddress;
    })
    .catch(() => {});

  async function save(chainID, address, label) {
    if (!address) {
      setResult('Enter an address first.', 'error');
      return;
    }
    try {
      const res = await fetch(API + '/api/wallet/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
        body: JSON.stringify({ chain: chainID, address })
      });
      const data = await res.json();
      if (!res.ok) {
        setResult(data?.error?.message || ('Could not save the ' + label + ' address.'), 'error');
        return;
      }
      setResult(label + ' address saved. Links for ' + label + ' will now pay into it.', 'ok');
    } catch (error) {
      setResult('Could not reach the server. Check your connection and try again.', 'error');
    }
  }

  bchBtn.addEventListener('click', () => save('bch', bchInput.value.trim(), 'BCH'));
  evmBtn.addEventListener('click', () => save('base', evmInput.value.trim(), 'EVM'));
}
