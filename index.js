/**
 * 3uFPSync Panel - Host half
 *
 * Provides an HTTP route (`POST /api/3ufpsync`) the browser sidebar panel
 * calls to communicate with iOS devices (via pymobiledevice3) and to install
 * IPAs through the bundled run_sync.py script.
 *
 * This follows the same Host/plugin contract as dsh-voxcpm-panel:
 *   - `index.js` exports `apply(ctx)` (plus optional `inject`).
 *   - The route is registered through `ctx.inject(['connection'], ...)` with
 *     `scoped.connection.fetch.register(...)`.
 */

import { promises as fs, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { spawn } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROUTE = '/api/3ufpsync';

// Simple progress state for the long-running sync/install flow.
let syncState = { running: false, output: '', error: '', done: false };

function jsonResult(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/** Read a bounded JSON body from a buffered Web Request. */
async function readJsonBody(request) {
  const reader = request && request.body && request.body.getReader ? request.body.getReader() : undefined;
  if (!reader) return {};
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      // Allow large base64-encoded IPA uploads (route bridge buffers up to ~300 MiB).
      if (size > 256 * 1024 * 1024) { await reader.cancel(); return {}; }
      chunks.push(value);
    }
  } catch {
    return {};
  }
  const bytes = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) { bytes.set(c, off); off += c.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return {}; }
}

// Detect platform and find Python executable.
function getPythonCommand() {
  const platform = os.platform();
  const venvPath = path.join(__dirname, 'venv');
  let venvPython;
  if (platform === 'win32') {
    venvPython = path.join(venvPath, 'Scripts', 'python.exe');
  } else {
    venvPython = path.join(venvPath, 'bin', 'python');
  }
  if (existsSync(venvPython)) return venvPython;
  if (platform === 'win32') return 'py';
  return 'python3';
}

let PYTHON_CMD = getPythonCommand();

// Refresh the Python executable when setup creates/updates the venv after startup.
function refreshPythonCommand() {
  PYTHON_CMD = getPythonCommand();
  return PYTHON_CMD;
}

// ------------------------------ actions ------------------------------

async function listDevices() {
  try {
    return await new Promise((resolve) => {
      const proc = spawn(PYTHON_CMD, ['-m', 'pymobiledevice3', 'usbmux', 'list']);
      let stdout = '';
      let stderr = '';
      proc.stdout.on('data', (data) => stdout += data.toString());
      proc.stderr.on('data', (data) => stderr += data.toString());
      proc.on('error', (err) => resolve({ success: false, error: String(err.message || err) }));
      proc.on('close', (code) => {
        if (code === 0) {
          const devices = [];
          const seen = new Set();
          const add = (udid, productType, iosVersion) => {
            if (!udid || seen.has(udid)) return;
            seen.add(udid);
            devices.push({ udid, productType, iosVersion });
          };
          // Modern pymobiledevice3 emits JSON: [{ UniqueDeviceID, ProductType, ProductVersion, ConnectionType, ... }]
          let parsed = null;
          try { parsed = JSON.parse(stdout.trim()); } catch {}
          if (Array.isArray(parsed)) {
            for (const d of parsed) {
              add(
                d.UniqueDeviceID || d.udid || d.Identifier,
                d.ProductType || d.productType || d.DeviceClass || '',
                d.ProductVersion || d.iosVersion || d.BuildVersion || '',
              );
            }
          } else {
            // Fallback: legacy text output ("UDID <udid> <type> <version>").
            for (const line of stdout.trim().split('\n')) {
              const match = line.match(/UDID\s+(\S+)\s+(\S+)\s+(.+)/);
              if (match) {
                add(match[1], match[2], match[3]);
              } else {
                const alt = line.match(/(\S+)\s+(\S+)\s+(.+)/);
                if (alt && (alt[1].length === 40 || /^[0-9A-Fa-f-]{20,}$/.test(alt[1]))) {
                  add(alt[1], alt[2], alt[3]);
                }
              }
            }
          }
          resolve({ success: true, devices });
        } else {
          resolve({ success: false, error: stderr || 'Failed to list devices', code });
        }
      });
    });
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function getDeviceInfo(udid) {
  try {
    return await new Promise((resolve) => {
      const proc = spawn(PYTHON_CMD, ['-m', 'pymobiledevice3', 'lockdown', 'get-value', '--udid', udid]);
      let stdout = '';
      let stderr = '';
      proc.stdout.on('data', (data) => stdout += data.toString());
      proc.stderr.on('data', (data) => stderr += data.toString());
      proc.on('error', (err) => resolve({ success: false, error: String(err.message || err) }));
      proc.on('close', (code) => {
        if (code === 0) {
          try { resolve({ success: true, info: JSON.parse(stdout) }); }
          catch { resolve({ success: true, info: stdout }); }
        } else {
          resolve({ success: false, error: stderr || 'Failed to get device info' });
        }
      });
    });
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function selectIpa(ipaPath) {
  try {
    await fs.access(ipaPath);
    const stats = await fs.stat(ipaPath);
    return { success: true, path: ipaPath, size: stats.size };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function listAvailableIpas() {
  try {
    const appsDir = path.join(__dirname, 'apps');
    const files = await fs.readdir(appsDir);
    const ipas = files.filter(f => f.endsWith('.ipa')).map(f => ({
      name: f,
      path: path.join(appsDir, f),
    }));
    return { success: true, ipas };
  } catch (error) {
    return { success: false, error: error.message, ipas: [] };
  }
}

async function uploadIpa(name, data) {
  try {
    const safeName = typeof name === 'string' ? path.basename(name) : '';
    if (!safeName || !/\.ipa$/i.test(safeName)) {
      return { success: false, error: '请选择 .ipa 文件' };
    }
    if (typeof data !== 'string' || !data.length) {
      return { success: false, error: '文件内容为空' };
    }
    const appsDir = path.join(__dirname, 'apps');
    await fs.mkdir(appsDir, { recursive: true });
    const dest = path.join(appsDir, safeName);
    const bytes = Buffer.from(data, 'base64');
    if (!bytes.length) return { success: false, error: '解码后的文件内容为空' };
    await fs.writeFile(dest, bytes);
    return { success: true, name: safeName, path: dest, size: bytes.length };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function checkAppInstalled(udid, bundleId) {
  try {
    return await new Promise((resolve) => {
      const proc = spawn(PYTHON_CMD, ['-m', 'pymobiledevice3', 'apps', 'list', '--udid', udid, '--bundle-id', bundleId]);
      let stdout = '';
      let stderr = '';
      proc.stdout.on('data', (data) => stdout += data.toString());
      proc.stderr.on('data', (data) => stderr += data.toString());
      proc.on('error', (err) => resolve({ success: false, error: String(err.message || err) }));
      proc.on('close', () => {
        resolve({ success: true, installed: stdout.includes(bundleId), output: stdout });
      });
    });
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function getSetupStatus() {
  try {
    const run = (args) => new Promise((resolve) => {
      const proc = spawn(PYTHON_CMD, args);
      let stdout = '', stderr = '';
      proc.stdout.on('data', d => stdout += d.toString());
      proc.stderr.on('data', d => stderr += d.toString());
      proc.on('error', (err) => resolve({ code: -1, stdout: '', stderr: String(err.message || err) }));
      proc.on('close', code => resolve({ code, stdout, stderr }));
    });

    const pythonCheck = await run(['--version']);
    const pymobileCheck = await run(['-c', 'from importlib.metadata import version; print(version("pymobiledevice3"))']);
    const requestsCheck = await run(['-c', 'import requests; print(requests.__version__)']);

    let usbmuxdFound = false;
    const platform = os.platform();
    if (platform === 'darwin') {
      // macOS ships usbmuxd inside MobileDevice.framework and exposes /var/run/usbmuxd
      const candidates = [
        '/usr/local/bin/usbmuxd',
        '/opt/homebrew/bin/usbmuxd',
        '/System/Library/PrivateFrameworks/MobileDevice.framework/Versions/A/Resources/usbmuxd',
        '/var/run/usbmuxd',
      ];
      for (const p of candidates) {
        if (existsSync(p)) { usbmuxdFound = true; break; }
      }
    } else if (platform === 'win32') {
      const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
      const paths = [
        path.join(pf, 'Common Files', 'Apple', 'Mobile Device Support', 'usbmuxd.exe'),
        path.join(pf + ' (x86)', 'Common Files', 'Apple', 'Mobile Device Support', 'usbmuxd.exe'),
      ];
      for (const p of paths) { if (existsSync(p)) { usbmuxdFound = true; break; } }
    } else {
      if (existsSync('/usr/bin/usbmuxd')) usbmuxdFound = true;
    }

    const runSyncExists = existsSync(path.join(__dirname, 'run_sync.py'));
    let ipaCount = 0;
    try {
      const files = await fs.readdir(path.join(__dirname, 'apps'));
      ipaCount = files.filter(f => f.endsWith('.ipa')).length;
    } catch {}

    return {
      success: true,
      python: { available: pythonCheck.code === 0, version: pythonCheck.stdout.trim(), command: PYTHON_CMD },
      pymobiledevice3: { available: pymobileCheck.code === 0, version: pymobileCheck.stdout.trim() },
      requests: { available: requestsCheck.code === 0, version: requestsCheck.stdout.trim() },
      usbmuxd: { available: usbmuxdFound },
      runSync: { available: runSyncExists },
      ipas: { count: ipaCount },
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function runSetup() {
  const setupScript = path.join(__dirname, 'setup.py');
  if (!existsSync(setupScript)) return { success: false, error: 'setup.py not found' };
  const result = await new Promise((resolve) => {
    const proc = spawn(PYTHON_CMD, [setupScript], {
      cwd: __dirname,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    proc.stdout.on('data', d => stdout += d.toString());
    proc.stderr.on('data', d => stderr += d.toString());
    proc.on('error', (err) => resolve({ success: false, error: String(err.message || err) }));
    proc.on('close', code => resolve({ success: code === 0, output: stdout, error: stderr, code }));
  });
  refreshPythonCommand();
  return result;
}

async function runSyncAndInstall(udid, ipaPath) {
  const scriptPath = path.join(__dirname, 'run_sync.py');
  if (!existsSync(scriptPath)) return { success: false, error: 'run_sync.py not found. Run setup first.' };
  syncState = { running: true, output: '', error: '', done: false };
  return await new Promise((resolve) => {
    const proc = spawn(PYTHON_CMD, [scriptPath, udid, ipaPath], {
      cwd: __dirname,
      env: { ...process.env, PYTHONPATH: __dirname },
    });
    let stdout = '', stderr = '';
    proc.stdout.on('data', (data) => {
      const out = data.toString();
      stdout += out;
      syncState.output += out;
    });
    proc.stderr.on('data', (data) => {
      const err = data.toString();
      stderr += err;
      syncState.error += err;
    });
    proc.on('error', (err) => {
      syncState.running = false;
      syncState.done = true;
      resolve({ success: false, error: String(err.message || err) });
    });
    proc.on('close', (code) => {
      syncState.running = false;
      syncState.done = true;
      if (code === 0) resolve({ success: true, output: stdout });
      else resolve({ success: false, error: stderr || stdout, code });
    });
  });
}

// ------------------------------ route ------------------------------

function createRoute() {
  return {
    path: ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await readJsonBody(request);
        const action = body.action || 'status';
        let result;
        switch (action) {
          case 'listDevices': result = await listDevices(); break;
          case 'getDeviceInfo': result = await getDeviceInfo(body.udid); break;
          case 'selectIpa': result = await selectIpa(body.ipaPath); break;
          case 'listAvailableIpas': result = await listAvailableIpas(); break;
          case 'uploadIpa': result = await uploadIpa(body.name, body.data); break;
          case 'checkAppInstalled': result = await checkAppInstalled(body.udid, body.bundleId); break;
          case 'getSetupStatus': result = await getSetupStatus(); break;
          case 'runSetup': result = await runSetup(); break;
          case 'runSyncAndInstall': result = await runSyncAndInstall(body.udid, body.ipaPath); break;
          case 'syncProgress': result = { success: true, ...syncState }; break;
          case 'status':
          default: result = { success: true, service: '3ufpsync', python: PYTHON_CMD }; break;
        }
        return jsonResult(result);
      } catch (err) {
        return jsonResult({ error: String((err && err.message) || err) }, 500);
      }
    },
  };
}

export function apply(ctx) {
  ctx.inject(['connection'], (scoped) => {
    const unregister = scoped.connection.fetch.register(
      createRoute(),
      '3ufpsync: /api/3ufpsync route',
    );
    scoped.effect(() => unregister, '3ufpsync: /api route unregister');
  });
}
