// Local dev talks to the Go server directly. Every deployed host (pages.dev or
// a custom domain) talks to the Railway API.
window.EDJ_API_BASE = (location.hostname === 'localhost' || location.hostname === '127.0.0.1')
  ? ''
  : 'https://api.usepagor.xyz';

// Default fee rate in satoshis per virtual byte. The server's /api/config
// value takes precedence when it is available.
window.EDJ_FEE_RATE = 1;

// Legacy release flag. The current signing path is local: the device wallet
// or an imported key signs in the browser after review. This flag is not read
// by that path. Keep it false until a browser-wallet signing path returns and
// passes a chipnet test.
window.PAGOR_SIGNER_ENABLED = false;

// Optional cloud iOS simulator embed URL. When set, the landing page shows the
// live simulator inside an iPhone frame. Leave empty to show the fallback card.
window.PAGOR_IOS_EMBED_URL = 'https://app.revyl.ai/embed/8cf7a404-7fe2-4076-9670-ae4382a17523?theme=light&accentColor=%232A5CE6&buttonLabel=Start%20the%20demo&posterTitle=Pagor%20on%20iPhone&posterSubtitle=The%20real%20dashboard%2C%20no%20install&transparent=1';

// Public Appetize app page. Works on the free tier and opens in a new tab.
// In-page embedding needs an Appetize plan with embeds enabled.
window.PAGOR_IOS_APP_URL = 'https://appetize.io/app/b_q7v34hjhnop6qn6fgiy3bgc3dq?device=iphone16pro&autoplay=true&scale=auto';

// Start the Revyl session when the simulator scrolls into view.
window.PAGOR_IOS_AUTOSTART = true;
