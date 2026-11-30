# Pagor iOS wrapper

This is a thin Expo wrapper that loads the live Pagor dashboard in a WebView.
It adds no custody and no hidden keys. The page inside is the same
`https://usepagor.xyz` a browser loads.

The landing page embeds a cloud iOS simulator only when
`web/static/config.js` sets `window.PAGOR_IOS_EMBED_URL`. Leave it empty to keep
the honest fallback card.

## 1. Install

```bash
cd ios
npm install
npx expo install --fix
```

## 2. Build a simulator binary

Cloud simulators need an iOS Simulator build, not an App Store `.ipa`.

### Option A: EAS Build (Expo)

```bash
npm install -g eas-cli
eas login
eas build -p ios --profile simulator
```

Download the `.app` or `.tar.gz` artifact from the build page.

### Option B: Revyl

Connect the Revyl MCP server or CLI, then build the Expo project in the cloud.
Revyl returns a public embed URL.

```bash
revyl build
```

### Option C: Run Cloud

Connect the Run Cloud MCP server or CLI. It compiles Expo projects in the cloud.

```bash
runcloud build
```

### Option D: Appetize.io

Appetize needs an already-built simulator `.app` zipped.

```bash
# after an EAS simulator build
unzip Pagor.app.zip -d Pagor.app
zip -r pagor-simulator.zip Pagor.app
npx @appetize/cli upload pagor-simulator.zip --platform ios
```

## Current Revyl embed (active)

- App id: `ee3c97d5-cda4-4b2a-9d32-a4894047d5fa`
- Build id: `8348da30-b53a-4a9e-b075-6d636d172606`
- Embed id: `8cf7a404-7fe2-4076-9670-ae4382a17523`
- Embed URL: `https://app.revyl.ai/embed/8cf7a404-7fe2-4076-9670-ae4382a17523`

Revyl's free tier supports iframe embeds. The landing page uses this embed with
`theme=light`, the Pagor blue accent, `transparent=1`, and a 10-minute active
session cap. Visitors click **Start the demo** inside the device frame.

## Appetize build (fallback)

- App id: `xyz.usepagor.app`
- Build id: `b_q7v34hjhnop6qn6fgiy3bgc3dq`
- Public app page: `https://appetize.io/app/b_q7v34hjhnop6qn6fgiy3bgc3dq?device=iphone16pro&autoplay=true&scale=auto`
- EAS build: `84a0f1d5-4a22-48c5-b68d-efe8e53a1956`

The Appetize free tier does **not** allow in-page iframe embeds. It shows
"Embeds are not enabled for this app" inside the frame. The public app page
works and opens the real dashboard in a new tab. The landing page uses that
link until the Appetize plan includes embeds.

## 3. Put the embed URL on the landing page

Edit `web/static/config.js`:

```js
window.PAGOR_IOS_EMBED_URL = 'https://appetize.io/embed/...';
```

or the Revyl or Run Cloud iframe URL. Reload the landing page. The phone frame
swaps to the live simulator and the fallback card hides.

## 4. Security notes

- The simulator runs a real iOS app, not a screenshot.
- It loads the public Pagor dashboard. Do not put a private session in the
  embedded app.
- The iframe uses `referrerpolicy="no-referrer"` and no sandbox that would break
  the simulator runtime.
