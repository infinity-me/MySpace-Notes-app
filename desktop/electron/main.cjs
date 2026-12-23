const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  globalShortcut,
  ipcMain,
  Notification,
  safeStorage,
  screen,
  shell,
  dialog,
  nativeImage,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const { pathToFileURL } = require('node:url');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { createLanSyncServer } = require('./syncServer.cjs');

let mainWindow = null;
let quickWindow = null;
let tray = null;
let isQuitting = false;
let lanServer = null;
let syncCryptoMod = null;

function userDir(sub = '') {
  const base = app.getPath('userData');
  const full = sub ? path.join(base, sub) : base;
  fs.mkdirSync(full, { recursive: true });
  return full;
}

const DB_PATH = () => path.join(userDir(), 'myspace_v2.sqlite');
const SECURE_STORE_PATH = () => path.join(userDir(), 'secure_keys.json');
const TRUSTED_PEERS_PATH = () => path.join(userDir(), 'trusted_peers.json');
const WINDOW_STATE_PATH = () => path.join(userDir(), 'window_state.json');
const PENDING_INCOMING_PATH = () => path.join(userDir(), 'pending_incoming_ops.json');

function loadJsonFile(p, fallback) {
  try {
    if (!fs.existsSync(p)) return fallback;
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return fallback;
  }
}

function saveJsonAtomic(p, obj) {
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, p);
}

function readSecureItem(key) {
  const map = loadJsonFile(SECURE_STORE_PATH(), {});
  const entry = map[key];
  if (!entry) return null;
  try {
    if (safeStorage.isEncryptionAvailable() && entry.enc) {
      return safeStorage.decryptString(Buffer.from(entry.enc, 'base64'));
    }
    return entry.plain || null;
  } catch {
    return null;
  }
}

function writeSecureItem(key, value) {
  const map = loadJsonFile(SECURE_STORE_PATH(), {});
  if (value === null || value === undefined) {
    delete map[key];
  } else if (safeStorage.isEncryptionAvailable()) {
    const encBuf = safeStorage.encryptString(String(value));
    map[key] = { enc: encBuf.toString('base64') };
  } else {
    map[key] = { plain: String(value) };
  }
  saveJsonAtomic(SECURE_STORE_PATH(), map);
}

let cachedSyncBridgeData = {
  deviceId: '',
  deviceName: `MySpace (${os.hostname()})`,
  edPub: '',
  edSec: '',
  xPub: '',
  xSec: '',
  opsJson: '[]',
};

async function loadSyncCryptoLibs() {
  if (syncCryptoMod) return syncCryptoMod;
  const { ed25519, x25519 } = await import('@noble/curves/ed25519.js');
  const { gcm } = await import('@noble/ciphers/aes.js');
  const { sha256 } = await import('@noble/hashes/sha2.js');
  syncCryptoMod = { ed25519, x25519, gcm, sha256 };
  return syncCryptoMod;
}

async function ensureDesktopIdentityInMain() {
  if (cachedSyncBridgeData.deviceId && cachedSyncBridgeData.xSec) {
    return JSON.parse(readSecureItem('desktop_identity_v2') || '{}');
  }
  const storedRaw = readSecureItem('desktop_identity_v2');
  if (storedRaw) {
    try {
      const parsed = JSON.parse(storedRaw);
      if (parsed?.deviceId && parsed?.x25519SecretB64 && parsed?.ed25519SecretB64) {
        cachedSyncBridgeData = {
          ...cachedSyncBridgeData,
          deviceId: parsed.deviceId,
          deviceName: parsed.deviceName || cachedSyncBridgeData.deviceName,
          edPub: parsed.ed25519PublicB64,
          edSec: parsed.ed25519SecretB64,
          xPub: parsed.x25519PublicB64,
          xSec: parsed.x25519SecretB64,
        };
        return parsed;
      }
    } catch {}
  }

  const { ed25519, x25519 } = await loadSyncCryptoLibs();
  const edSec = crypto.randomBytes(32);
  const edPub = ed25519.getPublicKey(edSec);
  const xSec = crypto.randomBytes(32);
  const xPub = x25519.getPublicKey(xSec);
  const identity = {
    deviceId: `dev_win_${crypto.randomBytes(6).toString('hex')}`,
    deviceName: `MySpace Desktop (${os.hostname()})`,
    platform: process.platform,
    ed25519PublicB64: Buffer.from(edPub).toString('base64'),
    ed25519SecretB64: Buffer.from(edSec).toString('base64'),
    x25519PublicB64: Buffer.from(xPub).toString('base64'),
    x25519SecretB64: Buffer.from(xSec).toString('base64'),
    createdAt: Date.now(),
  };
  writeSecureItem('desktop_identity_v2', JSON.stringify(identity));
  cachedSyncBridgeData = {
    ...cachedSyncBridgeData,
    deviceId: identity.deviceId,
    deviceName: identity.deviceName,
    edPub: identity.ed25519PublicB64,
    edSec: identity.ed25519SecretB64,
    xPub: identity.x25519PublicB64,
    xSec: identity.x25519SecretB64,
  };
  return identity;
}

const pendingRpcCalls = new Map();
function callRendererSyncRpc(channel, payload, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      reject(new Error('Renderer unavailable'));
      return;
    }
    const reqId = `rpc_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const timer = setTimeout(() => {
      pendingRpcCalls.delete(reqId);
      reject(new Error('Renderer sync RPC timeout'));
    }, timeoutMs);
    pendingRpcCalls.set(reqId, { resolve, reject, timer });
    mainWindow.webContents.send(channel, { ...payload, reqId });
  });
}

function resolveAppIconPath() {
  for (const rel of ['../assets/icon.png', '../../assets/icon.png']) {
    const p = path.join(__dirname, rel);
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

function resolveSafeWindowBounds() {
  const saved = loadJsonFile(WINDOW_STATE_PATH(), null);
  const primaryArea = screen.getPrimaryDisplay().workArea;
  const defW = Math.min(1320, Math.max(960, primaryArea.width - 80));
  const defH = Math.min(840, Math.max(620, primaryArea.height - 60));
  if (!saved || typeof saved.width !== 'number' || typeof saved.height !== 'number') {
    return { width: defW, height: defH, isMaximized: false };
  }
  const w = Math.max(780, Math.min(saved.width, 3840));
  const h = Math.max(560, Math.min(saved.height, 2160));
  let x = typeof saved.x === 'number' ? saved.x : undefined;
  let y = typeof saved.y === 'number' ? saved.y : undefined;
  if (typeof x === 'number' && typeof y === 'number') {
    const visible = screen.getAllDisplays().some((d) => {
      const wa = d.workArea;
      return x + 120 > wa.x && x < wa.x + wa.width - 40 && y + 80 > wa.y && y < wa.y + wa.height - 40;
    });
    if (!visible) {
      x = undefined;
      y = undefined;
    }
  }
  return { x, y, width: w, height: h, isMaximized: Boolean(saved.isMaximized) };
}

function saveCurrentWindowBounds() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const isMaximized = mainWindow.isMaximized();
  const bounds = isMaximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
  saveJsonAtomic(WINDOW_STATE_PATH(), { ...bounds, isMaximized });
}

function createMainWindow() {
  const b = resolveSafeWindowBounds();
  mainWindow = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    minWidth: 780,
    minHeight: 560,
    title: 'MySpace',
    icon: resolveAppIconPath(),
    backgroundColor: '#FAF6EE',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (b.isMaximized) {
    mainWindow.maximize();
  }

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('resized', saveCurrentWindowBounds);
  mainWindow.on('moved', saveCurrentWindowBounds);
  mainWindow.on('maximize', saveCurrentWindowBounds);
  mainWindow.on('unmaximize', saveCurrentWindowBounds);

  mainWindow.on('close', (e) => {
    saveCurrentWindowBounds();
    if (!isQuitting && tray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function openQuickCaptureWindow() {
  if (quickWindow && !quickWindow.isDestroyed()) {
    quickWindow.show();
    quickWindow.focus();
    return;
  }
  quickWindow = new BrowserWindow({
    width: 480,
    height: 360,
    resizable: true,
    minWidth: 380,
    minHeight: 280,
    alwaysOnTop: true,
    title: 'MySpace · Quick Capture',
    icon: resolveAppIconPath(),
    backgroundColor: '#FAF6EE',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    quickWindow.loadURL(`${devUrl}?quick=1`);
  } else {
    quickWindow.loadFile(path.join(__dirname, '../dist/index.html'), { query: { quick: '1' } });
  }
  quickWindow.on('closed', () => {
    quickWindow = null;
  });
}

function createAppTray() {
  try {
    const iconCandidate = resolveAppIconPath();
    const img = iconCandidate
      ? nativeImage.createFromPath(iconCandidate).resize({ width: 20, height: 20 })
      : nativeImage.createEmpty();
    tray = new Tray(img);
    tray.setToolTip('MySpace · Offline Notes & Vault');
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: 'Open MySpace',
          click: () => {
            mainWindow?.show();
            mainWindow?.focus();
          },
        },
        {
          label: 'Quick Capture (Ctrl+Alt+N)',
          click: () => openQuickCaptureWindow(),
        },
        { type: 'separator' },
        {
          label: 'Quit MySpace',
          click: () => {
            isQuitting = true;
            lanServer?.stop();
            app.quit();
          },
        },
      ]),
    );
    tray.on('click', () => {
      if (mainWindow?.isVisible()) mainWindow.focus();
      else mainWindow?.show();
    });
  } catch {
    // Tray optional if icon unavailable
  }
}

async function setupLanServer() {
  const { ed25519, x25519, gcm, sha256 } = await loadSyncCryptoLibs();
  await ensureDesktopIdentityInMain();

  function deriveAesKey(myXSecB64, peerXPubB64, contextStr) {
    const sec = Buffer.from(myXSecB64, 'base64');
    const pub = Buffer.from(peerXPubB64, 'base64');
    if (sec.length !== 32 || pub.length !== 32) {
      throw new Error('Missing peer or local X25519 key');
    }
    const shared = x25519.getSharedSecret(sec, pub);
    const ctx = Buffer.from(`myspace-p2p-v2|${contextStr}`, 'utf8');
    return sha256(Buffer.concat([Buffer.from(shared), ctx]));
  }

  function decryptEnvelope(cipherStr, key32) {
    const parts = String(cipherStr).split('.');
    if (parts.length !== 3 || parts[0] !== 'ms2') throw new Error('Invalid cipher');
    const plain = gcm(key32, Buffer.from(parts[1], 'base64')).decrypt(Buffer.from(parts[2], 'base64'));
    return JSON.parse(Buffer.from(plain).toString('utf8'));
  }

  function encryptEnvelope(obj, key32) {
    const nonce = crypto.randomBytes(12);
    const sealed = gcm(key32, nonce).encrypt(Buffer.from(JSON.stringify(obj), 'utf8'));
    return `ms2.${nonce.toString('base64')}.${Buffer.from(sealed).toString('base64')}`;
  }

  lanServer = createLanSyncServer({
    verifyPeerAllowed: async (peerDeviceId) => {
      const peers = loadJsonFile(TRUSTED_PEERS_PATH(), {});
      const p = peers[peerDeviceId];
      return Boolean(p && p.trusted && !p.revokedAt);
    },
    onPairComplete: async (peerCard, session) => {
      try {
        await ensureDesktopIdentityInMain();
        const sigOk = ed25519.verify(
          Buffer.from(peerCard.signatureB64, 'base64'),
          Buffer.from(session.challenge, 'utf8'),
          Buffer.from(peerCard.ed25519PublicB64, 'base64'),
        );
        if (!sigOk) return { ok: false, error: 'Signature verification failed' };
        const peers = loadJsonFile(TRUSTED_PEERS_PATH(), {});
        peers[peerCard.deviceId] = { ...peerCard, trusted: true, revokedAt: null, pairedAt: Date.now() };
        saveJsonAtomic(TRUSTED_PEERS_PATH(), peers);
        mainWindow?.webContents.send('syncServer:paired', peerCard);
        return {
          ok: true,
          desktopCard: {
            deviceId: cachedSyncBridgeData.deviceId,
            deviceName: cachedSyncBridgeData.deviceName,
            platform: process.platform,
            ed25519PublicB64: cachedSyncBridgeData.edPub,
            x25519PublicB64: cachedSyncBridgeData.xPub,
          },
        };
      } catch {
        return { ok: false, error: 'Pairing handshake failed' };
      }
    },
    onReceiveEncryptedBatch: async (peerDeviceId, body) => {
      try {
        await ensureDesktopIdentityInMain();
        const peers = loadJsonFile(TRUSTED_PEERS_PATH(), {});
        const peer = peers[peerDeviceId];
        if (!peer || !peer.trusted || peer.revokedAt) return { ok: false, error: 'Unauthorized' };
        const aesKey = deriveAesKey(cachedSyncBridgeData.xSec, peer.x25519PublicB64, String(body.nonce || 'sync'));
        const decoded = decryptEnvelope(body.envelope, aesKey);
        const ops = Array.isArray(decoded.ops) ? decoded.ops : [];

        // Commit via awaitable RPC to renderer SQLite BEFORE replying HTTP 200
        try {
          const rpcRes = await callRendererSyncRpc('syncServer:applyIncomingRpc', { peerDeviceId, ops }, 8000);
          return { ok: true, applied: Number(rpcRes?.applied ?? ops.length) };
        } catch {
          // If renderer window is unmounted/busy, persist atomically to durable queue and drain cleanly when loaded
          if (ops.length > 0) {
            const queue = loadJsonFile(PENDING_INCOMING_PATH(), []);
            queue.push({ peerDeviceId, ops, receivedAt: Date.now() });
            saveJsonAtomic(PENDING_INCOMING_PATH(), queue);
          }
          return { ok: true, applied: ops.length, queued: true };
        }
      } catch {
        return { ok: false, error: 'Decryption failed' };
      }
    },
    getOutgoingEncryptedBatch: async (peerDeviceId, sinceHlc) => {
      await ensureDesktopIdentityInMain();
      const peers = loadJsonFile(TRUSTED_PEERS_PATH(), {});
      const peer = peers[peerDeviceId];
      if (!peer || !peer.trusted || peer.revokedAt) return null;

      let ops = [];
      let hasMore = false;
      try {
        const rpcRes = await callRendererSyncRpc('syncServer:fetchOutgoingRpc', {
          peerDeviceId,
          sinceHlc: String(sinceHlc || ''),
          limit: 350,
        }, 5000);
        ops = Array.isArray(rpcRes?.ops) ? rpcRes.ops : [];
        hasMore = Boolean(rpcRes?.hasMore);
      } catch {
        const cached = JSON.parse(cachedSyncBridgeData.opsJson || '[]');
        ops = sinceHlc ? cached.filter((o) => String(o.hlc) > String(sinceHlc)) : cached;
      }

      const nonce = crypto.randomBytes(12).toString('hex');
      const aesKey = deriveAesKey(cachedSyncBridgeData.xSec, peer.x25519PublicB64, nonce);
      return {
        deviceId: cachedSyncBridgeData.deviceId,
        nonce,
        hasMore,
        envelope: encryptEnvelope({ ops, hasMore }, aesKey),
      };
    },
  });

  await lanServer.start();
  lanServer.startBeacons(cachedSyncBridgeData);
}

let quitFlushResolve = null;

function registerIpcHandlers() {
  ipcMain.handle('db:read', async () => {
    const p = DB_PATH();
    if (!fs.existsSync(p)) return null;
    return Array.from(fs.readFileSync(p));
  });

  ipcMain.handle('db:write', async (_e, byteArr) => {
    const p = DB_PATH();
    const tmp = `${p}.tmp`;
    fs.writeFileSync(tmp, Buffer.from(byteArr));
    fs.renameSync(tmp, p);
    return true;
  });

  ipcMain.handle('attachments:save', async (_e, fileName, byteArr) => {
    const clean = `${Date.now()}_${String(fileName).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const full = path.join(userDir('attachments'), clean);
    fs.writeFileSync(full, Buffer.from(byteArr));
    return pathToFileURL(full).href;
  });

  ipcMain.handle('audio:save', async (_e, fileName, byteArr) => {
    const clean = `${Date.now()}_${String(fileName).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const full = path.join(userDir('audio'), clean);
    fs.writeFileSync(full, Buffer.from(byteArr));
    return pathToFileURL(full).href;
  });

  ipcMain.handle('secure:get', (_e, key) => readSecureItem(key));
  ipcMain.handle('secure:set', (_e, key, val) => {
    writeSecureItem(key, val);
    return true;
  });

  ipcMain.handle('sync:getIdentity', async () => {
    const identity = await ensureDesktopIdentityInMain();
    // Drain any incoming ops captured while renderer was unavailable
    const queued = loadJsonFile(PENDING_INCOMING_PATH(), []);
    if (Array.isArray(queued) && queued.length > 0) {
      saveJsonAtomic(PENDING_INCOMING_PATH(), []);
      setTimeout(() => {
        for (const batch of queued) {
          mainWindow?.webContents.send('syncServer:incomingOps', batch);
        }
      }, 600);
    }
    return identity;
  });

  ipcMain.handle('auth:windowsHello', (_e, promptText) => {
    if (process.platform !== 'win32') return 'DeviceNotPresent';
    return new Promise((resolve) => {
      const msg = String(promptText || 'Verify your identity to unlock MySpace Vault').replace(/'/g, '');
      const ps = `
        try {
          [Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime] | Out-Null
          $avail = [Windows.Security.Credentials.UI.UserConsentVerifier]::CheckAvailabilityAsync().GetAwaiter().GetResult()
          if ($avail -ne 'Available') { Write-Output $avail; exit 0 }
          $res = [Windows.Security.Credentials.UI.UserConsentVerifier]::RequestVerificationAsync('${msg}').GetAwaiter().GetResult()
          Write-Output $res
        } catch {
          Write-Output 'Fallback'
        }
      `;
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 30000 }, (err, stdout) => {
        if (err) {
          resolve('Fallback');
          return;
        }
        resolve((stdout || 'Fallback').trim());
      });
    });
  });

  ipcMain.handle('desktop:notify', (_e, title, body) => {
    if (Notification.isSupported()) {
      new Notification({ title: String(title || 'MySpace'), body: String(body || '') }).show();
    }
    return true;
  });

  ipcMain.handle('speech:listenOnce', (_e, locale) => {
    if (process.platform !== 'win32') {
      return Promise.resolve({ ok: false, error: 'Offline Windows voice recognition is only available on Windows.' });
    }
    const targetLocale = String(locale || 'en-IN').replace(/'/g, '');
    return new Promise((resolve) => {
      const ps = `
        try {
          Add-Type -AssemblyName System.Speech
          [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
          $recognizers = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
          if ($recognizers.Count -eq 0) {
            Write-Output '{"ok":false,"error":"No Windows Speech recognizer installed in Windows Settings."}'
            exit 0
          }
          $match = $recognizers | Where-Object { $_.Culture.Name -eq '${targetLocale}' } | Select-Object -First 1
          if (-not $match) {
            $langPrefix = ('${targetLocale}' -split '-')[0]
            $match = $recognizers | Where-Object { $_.Culture.TwoLetterISOLanguageName -eq $langPrefix } | Select-Object -First 1
          }
          if (-not $match) { $match = $recognizers | Select-Object -First 1 }
          $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($match.Culture)
          $engine.SetInputToDefaultAudioDevice()
          $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
          $res = $engine.Recognize([TimeSpan]::FromSeconds(8))
          $engine.Dispose()
          if ($res -and $res.Text) {
            $payload = @{ ok = $true; text = $res.Text; culture = $match.Culture.Name } | ConvertTo-Json -Compress
            Write-Output $payload
          } else {
            Write-Output '{"ok":false,"error":"No speech detected. Speak clearly near your microphone and try again."}'
          }
        } catch {
          Write-Output '{"ok":false,"error":"Voice recognition unavailable right now. Check Windows Speech settings."}'
        }
      `;
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 14000 }, (err, stdout) => {
        if (err || !stdout) {
          resolve({ ok: false, error: 'Voice recognition timed out or no microphone input was detected.' });
          return;
        }
        try {
          const line = stdout.trim().split(/\r?\n/).pop();
          resolve(JSON.parse(line));
        } catch {
          resolve({ ok: false, error: 'Could not read spoken text.' });
        }
      });
    });
  });

  ipcMain.handle('window:toggleFullscreen', () => {
    if (mainWindow) {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
    return mainWindow?.isFullScreen() ?? false;
  });

  ipcMain.handle('window:quickCapture', () => {
    openQuickCaptureWindow();
    return true;
  });

  ipcMain.handle('quickCapture:submit', (_e, payload) => {
    mainWindow?.webContents.send('quickCapture:created', payload);
    quickWindow?.close();
    return true;
  });

  ipcMain.handle('file:exportSave', async (_e, defaultName, byteArr) => {
    const res = await dialog.showSaveDialog(mainWindow, {
      defaultPath: defaultName,
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, Buffer.from(byteArr));
    return res.filePath;
  });

  ipcMain.handle('shell:openExternal', async (_e, rawUrl) => {
    if (/^https?:\/\//i.test(String(rawUrl || ''))) {
      await shell.openExternal(String(rawUrl));
    }
  });

  ipcMain.handle('syncServer:info', () => ({
    ...(lanServer?.getInfo() ?? { host: '127.0.0.1', hosts: ['127.0.0.1'], port: 0 }),
    trustedPeers: Object.values(loadJsonFile(TRUSTED_PEERS_PATH(), {})),
  }));

  ipcMain.handle('syncServer:setPairing', (_e, session) => {
    lanServer?.setPairingSession(session);
    return true;
  });

  ipcMain.handle('syncServer:setPeerTrust', (_e, { deviceId, trusted, revokedAt, peerCard }) => {
    const peers = loadJsonFile(TRUSTED_PEERS_PATH(), {});
    const existing = peers[deviceId] || peerCard || { deviceId };
    peers[deviceId] = {
      ...existing,
      trusted: Boolean(trusted),
      revokedAt: trusted ? null : (revokedAt ?? Date.now()),
    };
    saveJsonAtomic(TRUSTED_PEERS_PATH(), peers);
    return true;
  });

  ipcMain.handle('syncServer:discoverPeers', () => lanServer?.getDiscoveredPeers() ?? []);

  ipcMain.handle('syncServer:exchangeOps', async (_e, params) => {
    try {
      const { x25519, gcm, sha256 } = await loadSyncCryptoLibs();
      await ensureDesktopIdentityInMain();
      const { host, hosts, port, sinceHlc, ops, peerX25519PubB64 } = params || {};
      const candidates = Array.from(new Set([host, ...(Array.isArray(hosts) ? hosts : [])].filter(Boolean)));
      if (!port || !peerX25519PubB64 || candidates.length === 0) {
        return { ok: false, error: 'Missing peer host, port, or encryption key.' };
      }

      const nonce = crypto.randomBytes(12).toString('hex');
      const shared = x25519.getSharedSecret(
        Buffer.from(cachedSyncBridgeData.xSec, 'base64'),
        Buffer.from(peerX25519PubB64, 'base64'),
      );
      const aesKey = sha256(Buffer.concat([Buffer.from(shared), Buffer.from(`myspace-p2p-v2|${nonce}`, 'utf8')]));
      const iv = crypto.randomBytes(12);
      const sealed = gcm(aesKey, iv).encrypt(Buffer.from(JSON.stringify({ ops: ops || [] }), 'utf8'));
      const envelope = `ms2.${iv.toString('base64')}.${Buffer.from(sealed).toString('base64')}`;

      for (const h of candidates) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 7000);
          const res = await fetch(`http://${h}:${port}/myspace/sync/exchange`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              deviceId: cachedSyncBridgeData.deviceId,
              nonce,
              sinceHlc: sinceHlc || '',
              envelope,
            }),
            signal: controller.signal,
          });
          clearTimeout(timer);
          if (!res.ok) continue;
          const body = await res.json();
          let pulled = [];
          let hasMore = false;
          if (body.outgoing?.envelope && body.outgoing?.nonce) {
            const respShared = x25519.getSharedSecret(
              Buffer.from(cachedSyncBridgeData.xSec, 'base64'),
              Buffer.from(peerX25519PubB64, 'base64'),
            );
            const respKey = sha256(Buffer.concat([Buffer.from(respShared), Buffer.from(`myspace-p2p-v2|${body.outgoing.nonce}`, 'utf8')]));
            const parts = String(body.outgoing.envelope).split('.');
            const plain = gcm(respKey, Buffer.from(parts[1], 'base64')).decrypt(Buffer.from(parts[2], 'base64'));
            const decoded = JSON.parse(Buffer.from(plain).toString('utf8'));
            pulled = Array.isArray(decoded.ops) ? decoded.ops : [];
            hasMore = Boolean(decoded.hasMore || body.outgoing.hasMore);
          }
          return { ok: true, ops: pulled, hasMore, host: h };
        } catch {}
      }
      return { ok: false, error: 'Peer not reachable on local Wi-Fi right now.' };
    } catch (err) {
      return { ok: false, error: err?.message || 'Exchange failed' };
    }
  });

  ipcMain.handle('syncServer:pairPeer', async (_e, params) => {
    try {
      const { ed25519 } = await loadSyncCryptoLibs();
      await ensureDesktopIdentityInMain();
      const rawUri = String(params?.uriOrHost || '').trim();
      if (!rawUri.startsWith('myspace://pair')) {
        return { ok: false, error: 'Scan or paste a valid myspace://pair QR link.' };
      }
      const qIdx = rawUri.indexOf('?');
      const sp = new URLSearchParams(qIdx >= 0 ? rawUri.slice(qIdx + 1) : '');
      const host = sp.get('host') || '';
      const port = Number(sp.get('port') || '0');
      const challenge = sp.get('challenge') || '';
      const edPub = sp.get('edPub') || '';
      const xPub = sp.get('xPub') || '';
      const deviceId = sp.get('deviceId') || '';
      const deviceName = sp.get('deviceName') || 'Mobile Device';
      if (!host || !port || !challenge || !edPub || !xPub || !deviceId) {
        return { ok: false, error: 'Pairing code details are incomplete.' };
      }
      const sigB64 = Buffer.from(
        ed25519.sign(Buffer.from(challenge, 'utf8'), Buffer.from(cachedSyncBridgeData.edSec, 'base64')),
      ).toString('base64');
      const res = await fetch(`http://${host}:${port}/myspace/pair/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId: cachedSyncBridgeData.deviceId,
          deviceName: cachedSyncBridgeData.deviceName,
          platform: process.platform,
          edPub: cachedSyncBridgeData.edPub,
          xPub: cachedSyncBridgeData.xPub,
          challenge,
          signatureB64: sigB64,
        }),
      });
      if (!res.ok) return { ok: false, error: 'Peer rejected pairing.' };
      const peers = loadJsonFile(TRUSTED_PEERS_PATH(), {});
      peers[deviceId] = {
        deviceId,
        deviceName,
        platform: sp.get('platform') || 'mobile',
        ed25519PublicB64: edPub,
        x25519PublicB64: xPub,
        host,
        port,
        trusted: true,
        revokedAt: null,
        pairedAt: Date.now(),
      };
      saveJsonAtomic(TRUSTED_PEERS_PATH(), peers);
      return { ok: true, desktopCard: peers[deviceId] };
    } catch (err) {
      return { ok: false, error: err?.message || 'Pairing request failed.' };
    }
  });

  ipcMain.on('syncServer:rpcReply', (_e, { reqId, ok, data, error }) => {
    const entry = pendingRpcCalls.get(reqId);
    if (!entry) return;
    pendingRpcCalls.delete(reqId);
    clearTimeout(entry.timer);
    if (ok) entry.resolve(data);
    else entry.reject(new Error(error || 'Sync RPC error'));
  });

  ipcMain.on('app:quitFlushAck', () => {
    if (quitFlushResolve) {
      quitFlushResolve();
      quitFlushResolve = null;
    }
  });

  ipcMain.on('syncServer:cacheOps', (_e, data) => {
    cachedSyncBridgeData = { ...cachedSyncBridgeData, ...data };
    if (cachedSyncBridgeData.deviceId) {
      lanServer?.startBeacons(cachedSyncBridgeData);
    }
  });

  ipcMain.handle('oauth:googleStart', async (_e, clientId) => {
    const cid = String(clientId || '').trim();
    if (!cid) throw new Error('Enter your Google Desktop OAuth Client ID first.');

    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

    return new Promise((resolve, reject) => {
      const server = http.createServer(async (req, res) => {
        try {
          const reqUrl = new URL(req.url, 'http://127.0.0.1');
          const code = reqUrl.searchParams.get('code');
          if (!code) {
            res.end('<html><body><h2>Sign-in cancelled.</h2><p>You can close this tab.</p></body></html>');
            server.close();
            reject(new Error('Sign-in cancelled'));
            return;
          }
          res.end('<html><body style="font-family:sans-serif;padding:40px"><h2>MySpace Connected</h2><p>Google Drive authorisation succeeded. You can return to MySpace Desktop.</p></body></html>');
          const port = server.address().port;
          server.close();

          const body = new URLSearchParams({
            client_id: cid,
            code,
            code_verifier: verifier,
            grant_type: 'authorization_code',
            redirect_uri: `http://127.0.0.1:${port}/oauth2redirect`,
          });
          const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
          });
          const tokenJson = await tokenResp.json();
          if (!tokenResp.ok || !tokenJson.access_token) {
            reject(new Error('Token exchange failed'));
            return;
          }
          let email = 'Connected Google Account';
          try {
            const prof = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
              headers: { Authorization: `Bearer ${tokenJson.access_token}` },
            });
            if (prof.ok) {
              const p = await prof.json();
              if (p.email) email = p.email;
            }
          } catch {}
          resolve({
            accessToken: tokenJson.access_token,
            refreshToken: tokenJson.refresh_token || '',
            expiresAt: Date.now() + (tokenJson.expires_in || 3600) * 1000,
            email,
          });
        } catch (err) {
          server.close();
          reject(err);
        }
      });

      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', cid);
        authUrl.searchParams.set('redirect_uri', `http://127.0.0.1:${port}/oauth2redirect`);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', 'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/userinfo.email');
        authUrl.searchParams.set('code_challenge', challenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('access_type', 'offline');
        shell.openExternal(authUrl.toString());
      });
    });
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });

  app.whenReady().then(async () => {
    registerIpcHandlers();
    try {
      await ensureDesktopIdentityInMain();
      await setupLanServer();
    } catch (err) {
      console.error('[MySpace] LAN sync init warning:', err && err.message ? err.message : err);
    }
    createMainWindow();
    createAppTray();
    try {
      globalShortcut.register('CommandOrControl+Alt+N', () => openQuickCaptureWindow());
    } catch {}
  });

  app.on('before-quit', (e) => {
    isQuitting = true;
    saveCurrentWindowBounds();
    globalShortcut.unregisterAll();
    if (mainWindow && !mainWindow.isDestroyed() && !quitFlushResolve) {
      e.preventDefault();
      Promise.race([
        new Promise((resolve) => {
          quitFlushResolve = resolve;
          mainWindow.webContents.send('app:beforeQuitFlush');
        }),
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]).finally(() => {
        quitFlushResolve = null;
        lanServer?.stop();
        app.exit(0);
      });
      return;
    }
    lanServer?.stop();
  });
}
