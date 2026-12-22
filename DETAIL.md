# FairPlay 同步安装 Panel Plugin

A DeepSeek Harness sidebar panel plugin for syncing FairPlay credentials via 3uTools AirFair service and installing re-personalized IPAs on iOS devices.

## Overview

This plugin provides a UI panel in the right sidebar of DeepSeek Harness that allows you to:
- List connected iOS devices via USB
- Select IPA files from the `apps/` directory
- Execute the FairPlay sync workflow to re-personalize and install IPAs
- View real-time output logs

Based on: https://github.com/khanhduytran0/3uFPSync

## Installation

1. Copy the `dsh-3ufpsync-panel` folder to your DeepSeek Harness plugins directory:
   ```
   ~/.dsh/plugins/dsh-3ufpsync-panel/
   ```

2. Restart DeepSeek Harness or reload the plugin via the plugin manager.

3. The "FairPlay 同步安装" tab will appear in the right sidebar.

## Usage

### Prerequisites
- Python 3.10+ installed and in PATH
- `pymobiledevice3==11.77.0` and `requests==2.34.2` installed
- iOS device connected via USB with USB debugging/trust enabled
- IPA files placed in the `apps/` subdirectory of the plugin

### Steps
1. **Connect your iOS device** via USB and trust the computer
2. **Open the 3uFPSync tab** in the right sidebar
3. **Select your device** from the device list
4. **Choose an IPA file** from the available IPAs
5. **Click "Start Sync & Install"** to begin the process
6. **Monitor the logs** for progress and results

### The Sync Process
The plugin executes the following steps (from the original 3uFPSync script):
1. **Step 2 - Initial Request**: Sends device info to 3uTools server to get FairPlay credential challenge
2. **AFC Read**: Reads `afsync.rq` and `afsync.rq.sig` from device via AFC (Apple File Conduit)
3. **Step 3 - Credential Exchange**: Sends FairPlay certificate and challenge response to 3uTools server
4. **AFC Write**: Writes `afsync.rs` and `afsync.rs.sig` back to device
4. **Verification**: Waits for `FinishedSyncingMetadata` notification
5. **IPA Installation**: Installs the selected re-personalized IPA on the device

## Configuration

### IPA Files
Place your `.ipa` files in the `apps/` directory:
```
dsh-3ufpsync-panel/
├── apps/
│   ├── LocalDevVPN_1.3.0.c1f2.ipa
│   └── YourApp.ipa
├── index.js
├── client.js
├── package.json
├── cordis.patch.yml
├── locales/
│   ├── zh-CN.json
│   └── en-US.json
├── icon.svg
└── DETAIL.md
```

### Python Environment
The plugin uses the system Python by default. Ensure these packages are installed:
```bash
pip install pymobiledevice3==11.77.0 requests==2.34.2
```

## API Reference

### Host Service Methods (via `window.__DSH_REMOTE__['fairplay-sync']`)

| Method | Parameters | Returns |
|--------|------------|---------|
| `listDevices()` | none | `{success, devices: [{udid, name, productType, iosVersion, ...}]}` |
| `getDeviceInfo(udid)` | `udid: string` | `{success, info: object}` |
| `listAvailableIpas()` | none | `{success, ipas: [{path, name, size}]}` |
| `checkAppInstalled(udid, bundleId)` | `udid: string, bundleId: string` | `{success, installed: boolean}` |
| `runSyncAndInstall(udid, ipaPath)` | `udid: string, ipaPath: string` | `{success, output, error}` |

## Troubleshooting

### No devices found
- Ensure device is connected via USB
- Trust the computer on the iOS device
- Check that `pymobiledevice3` is properly installed
- Try clicking "Refresh" button

### Sync fails
- Check the logs for specific error messages
- Ensure the IPA is compatible with your iOS version
- Verify the device is in normal mode (not recovery/DFU)
- Check that 3uTools server is accessible (network required)

### Python not found
- Ensure Python 3.10+ is in your PATH
- On macOS: `brew install python@3.11`
- On Windows: Download from python.org

## License

MIT - Based on 3uFPSync by khanhduytran0