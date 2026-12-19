const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  globalShortcut,
  ipcMain,
  Notification,
  safeStorage,
  shell,
  dialog,
  nativeImage,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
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

function userDir(sub = '') {
  const base = app.getPath('userData');
  const full = sub ? path.join(base, sub) : base;
  fs.mkdirSync(full, { recursive: true });
  return full;
}

const DB_PATH = () => path.join(userDir(), 'myspace_v2.sqlite');
const SECURE_STORE_PATH = () => path.join(userDir(), 'secure_keys.json');
const TRUSTED_PEERS_PATH = () => path.join(userDir(), 'trusted_peers.json');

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

// Keep latest outgoing ops snapshot & paired device keys accessible inside Main process
let cachedSyncBridgeData = {
  deviceId: '',
  deviceName: 'MySpace Desktop',
  edPub: '',
  edSec: '',
  xPub: '',
  xSec: '',
  opsJson: '[]',
};

function resolveAppIconPath() {
  for (const rel of ['../assets/icon.png', '../../assets/icon.png']) {
    const p = path.join(__dirname, rel);
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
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

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('close', (e) => {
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
    width: 460,
    height: 330,
    resizable: false,
    alwaysOnTop: true,
    title: 'MySpace · Quick Capture',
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
  const { ed25519, x25519 } = await import('@noble/curves/ed25519.js');
  const { gcm } = await import('@noble/ciphers/aes.js');
  const { sha256 } = await import('@noble/hashes/sha2.js');

  function deriveAesKey(myXSecB64, peerXPubB64, contextStr) {
    const sec = Buffer.from(myXSecB64, 'base64');
    const pub = Buffer.from(peerXPubB64, 'base64');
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
        const peers = loadJsonFile(TRUSTED_PEERS_PATH(), {});
        const peer = peers[peerDeviceId];
        if (!peer || !peer.trusted || peer.revokedAt) return { ok: false, error: 'Unauthorized' };
        const aesKey = deriveAesKey(cachedSyncBridgeData.xSec, peer.x25519PublicB64, String(body.nonce || 'sync'));
        const decoded = decryptEnvelope(body.envelope, aesKey);
        mainWindow?.webContents.send('syncServer:incomingOps', { peerDeviceId, ops: decoded.ops || [] });
        return { ok: true, applied: (decoded.ops || []).length };
      } catch {
        return { ok: false, error: 'Decryption failed' };
      }
    },
    getOutgoingEncryptedBatch: async (peerDeviceId) => {
      const peers = loadJsonFile(TRUSTED_PEERS_PATH(), {});
      const peer = peers[peerDeviceId];
      if (!peer) return null;
      const nonce = crypto.randomBytes(12).toString('hex');
      const aesKey = deriveAesKey(cachedSyncBridgeData.xSec, peer.x25519PublicB64, nonce);
      const ops = JSON.parse(cachedSyncBridgeData.opsJson || '[]');
      return {
        deviceId: cachedSyncBridgeData.deviceId,
        nonce,
        envelope: encryptEnvelope({ ops }, aesKey),
      };
    },
  });

  await lanServer.start();
}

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
    ...(lanServer?.getInfo() ?? { host: '127.0.0.1', port: 0 }),
    trustedPeers: Object.values(loadJsonFile(TRUSTED_PEERS_PATH(), {})),
  }));

  ipcMain.handle('syncServer:setPairing', (_e, session) => {
    lanServer?.setPairingSession(session);
    return true;
  });

  ipcMain.handle('syncServer:discoverPeers', () => lanServer?.getDiscoveredPeers() ?? []);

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
    createMainWindow();
    createAppTray();
    try {
      await setupLanServer();
    } catch (err) {
      console.error('[MySpace] LAN sync init warning:', err && err.message ? err.message : err);
    }
    try {
      globalShortcut.register('CommandOrControl+Alt+N', () => openQuickCaptureWindow());
    } catch {}
  });

  app.on('before-quit', () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
    lanServer?.stop();
  });
}
