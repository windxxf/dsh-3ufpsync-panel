# dsh-3ufpsync-panel

[简体中文](README.md) | English

A [DeepSeek Harness](https://github.com/deepseek-ai) sidebar panel plugin for syncing FairPlay credentials via the 3uTools AirFair service and installing re-personalized IPAs on iOS devices.

Ported from [khanhduytran0/3uFPSync](https://github.com/khanhduytran0/3uFPSync).

## Features

- List USB-connected iOS devices (via `pymobiledevice3`)
- Pick an IPA from the plugin's `apps/` directory
- Run the FairPlay sync workflow (ATC + AFC + 3uTools server) and install the re-personalized IPA
- Real-time logs in the sidebar panel

## Install (from npm)

```bash
npm install -g dsh-3ufpsync-panel
```

Then open DeepSeek Harness — the **3uFPSync 安装** tab appears in the right sidebar. Click **完成设置** on first run to create the Python venv and install dependencies.

## Install (manual)

Copy this folder to `~/.dsh/plugins/dsh-3ufpsync-panel/` and restart DeepSeek Harness.

## Prerequisites

- Python 3.10+ in PATH
- `pymobiledevice3==11.77.0` and `requests==2.34.2` (installed by **完成设置**)
- iOS device connected via USB and trusting the computer
- Put your `.ipa` files in the `apps/` directory

## Usage

1. Connect your iOS device via USB and trust the computer.
2. Open the **3uFPSync 安装** tab in the right sidebar.
3. Select your device, then choose an IPA.
4. Click **同步并安装 IPA** and watch the logs.

> Note: the 3uTools authorization server (`a2-s.3u.com`) has been returning HTTP 504 at times. If sync fails with a gateway timeout, wait and retry — see [upstream issue #1](https://github.com/khanhduytran0/3uFPSync/issues/1).

## Automatic npm publishing

This repo publishes to npm automatically when `package.json` changes on `main`/`master` and the version is new:

1. Bump `version` in `package.json` and push.
2. The [Publish to npm](.github/workflows/publish.yml) workflow checks the version against the registry, runs syntax checks, publishes with `npm publish --access public`, and creates a `vX.Y.Z` git tag.

Setup: add a repository secret `NPM_TOKEN` (npm automation token) under **Settings → Secrets and variables → Actions**.

## License

MIT — based on 3uFPSync by khanhduytran0.
