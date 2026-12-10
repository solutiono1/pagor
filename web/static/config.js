// Local dev talks to the Go server directly. Every deployed host (pages.dev or
// a custom domain) talks to the Railway API.
window.PAGOR_API_BASE = (location.hostname === 'localhost' || location.hostname === '127.0.0.1')
  ? ''
  : 'https://api.usepagor.xyz';

// Default fee rate in satoshis per virtual byte. The server's /api/config
// value takes precedence when it is available.
window.PAGOR_FEE_RATE = 1;
