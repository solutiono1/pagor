# Pagor iOS wrapper

This folder is an optional native shell. The landing page does **not** embed a
simulator. It uses real device screenshots instead. Keep this only if you want
a native iOS wrapper later.

The wrapper loads the live Pagor dashboard in a WebView. It adds no custody and
no hidden keys. The page inside is the same `https://usepagor.xyz` a browser
loads.

## Install

```bash
cd ios
npm install
npx expo install --fix
```

## Build a simulator binary

Cloud simulators need an iOS Simulator build, not an App Store `.ipa`.

### EAS Build

```bash
npm install -g eas-cli
eas login
eas build -p ios --profile simulator
```

### Revyl or Run Cloud

Connect their MCP server or CLI and build the Expo project in the cloud.

### Appetize

Appetize needs an already-built simulator `.app` zipped.

```bash
npx @appetize/cli build upload pagor-simulator.zip --wait --json
```

This is not used by the landing page.
