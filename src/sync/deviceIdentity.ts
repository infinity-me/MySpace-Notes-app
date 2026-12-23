import { gcm } from '@noble/ciphers/aes.js';
import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

export interface DeviceIdentitySecrets {
  deviceId: string;
  deviceName: string;
  platform: 'android' | 'ios' | 'windows' | 'macos' | 'linux';
  ed25519PublicB64: string;
  ed25519SecretB64: string;
  x25519PublicB64: string;
  x25519SecretB64: string;
  createdAt: number;
}

export interface DevicePublicCard {
  deviceId: string;
  deviceName: string;
  platform: string;
  ed25519PublicB64: string;
  x25519PublicB64: string;
}

export interface PairingQrPayload {
  v: 2;
  deviceId: string;
  deviceName: string;
  platform: string;
  edPub: string;
  xPub: string;
  challenge: string;
  host: string;
  hosts?: string[];
  port: number;
  expiresAt: number;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToB64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += B64[(triple >> 18) & 63];
    out += B64[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(triple >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64[triple & 63] : '=';
  }
  return out;
}

export function b64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const len = (clean.length * 3) / 4 - pad;
  const out = new Uint8Array(Math.max(0, len));
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c1 = B64.indexOf(clean[i]);
    const c2 = B64.indexOf(clean[i + 1]);
    const c3 = clean[i + 2] === '=' ? 0 : B64.indexOf(clean[i + 2]);
    const c4 = clean[i + 3] === '=' ? 0 : B64.indexOf(clean[i + 3]);
    const triple = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
    if (p < len) out[p++] = (triple >> 16) & 0xff;
    if (p < len) out[p++] = (triple >> 8) & 0xff;
    if (p < len) out[p++] = triple & 0xff;
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function randomBytesPortable(length: number): Uint8Array {
  const out = new Uint8Array(length);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(out);
    return out;
  }
  throw new Error('Secure random generator unavailable on this platform');
}

export function sha256HexBytes(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes));
}

export function sha256HexText(text: string): string {
  return bytesToHex(sha256(new TextEncoder().encode(text)));
}

export function createDeviceIdentitySecrets(
  deviceName: string,
  platform: DeviceIdentitySecrets['platform'],
): DeviceIdentitySecrets {
  const edKeys = ed25519.keygen(randomBytesPortable(32));
  const xKeys = x25519.keygen(randomBytesPortable(32));
  const suffix = bytesToHex(randomBytesPortable(6));
  return {
    deviceId: `dev_${platform}_${suffix}`,
    deviceName: deviceName.trim() || `MySpace (${platform})`,
    platform,
    ed25519PublicB64: bytesToB64(edKeys.publicKey),
    ed25519SecretB64: bytesToB64(edKeys.secretKey),
    x25519PublicB64: bytesToB64(xKeys.publicKey),
    x25519SecretB64: bytesToB64(xKeys.secretKey),
    createdAt: Date.now(),
  };
}

export function extractPublicCard(sec: DeviceIdentitySecrets): DevicePublicCard {
  return {
    deviceId: sec.deviceId,
    deviceName: sec.deviceName,
    platform: sec.platform,
    ed25519PublicB64: sec.ed25519PublicB64,
    x25519PublicB64: sec.x25519PublicB64,
  };
}

export function createPairingQrSession(
  identity: DeviceIdentitySecrets,
  host: string,
  port: number,
  ttlMs: number = 5 * 60_000,
  hosts?: string[],
): PairingQrPayload {
  const uniqueHosts = Array.from(
    new Set([host, ...(hosts ?? [])].map((h) => h.trim()).filter(Boolean)),
  );
  return {
    v: 2,
    deviceId: identity.deviceId,
    deviceName: identity.deviceName,
    platform: identity.platform,
    edPub: identity.ed25519PublicB64,
    xPub: identity.x25519PublicB64,
    challenge: bytesToHex(randomBytesPortable(24)),
    host: uniqueHosts[0] || host,
    hosts: uniqueHosts,
    port,
    expiresAt: Date.now() + ttlMs,
  };
}

export function encodePairingQrUri(payload: PairingQrPayload): string {
  const params = new URLSearchParams({
    v: String(payload.v),
    deviceId: payload.deviceId,
    deviceName: payload.deviceName,
    platform: payload.platform,
    edPub: payload.edPub,
    xPub: payload.xPub,
    challenge: payload.challenge,
    host: payload.host,
    port: String(payload.port),
    expiresAt: String(payload.expiresAt),
  });
  if (payload.hosts && payload.hosts.length > 1) {
    params.set('hosts', payload.hosts.join(','));
  }
  return `myspace://pair?${params.toString()}`;
}

export function decodePairingQrUri(
  raw: string,
  nowMs: number = Date.now(),
): { ok: true; payload: PairingQrPayload } | { ok: false; error: string } {
  try {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('myspace://pair')) {
      return { ok: false, error: 'This QR code is not a valid MySpace device pairing code.' };
    }
    const qIdx = trimmed.indexOf('?');
    if (qIdx < 0) return { ok: false, error: 'Incomplete pairing QR code.' };
    const params = new URLSearchParams(trimmed.slice(qIdx + 1));
    const v = Number(params.get('v'));
    const deviceId = params.get('deviceId') ?? '';
    const deviceName = params.get('deviceName') ?? 'Paired Device';
    const platform = params.get('platform') ?? 'unknown';
    const edPub = params.get('edPub') ?? '';
    const xPub = params.get('xPub') ?? '';
    const challenge = params.get('challenge') ?? '';
    const host = params.get('host') ?? '';
    const hostsRaw = params.get('hosts') ?? '';
    const hosts = Array.from(
      new Set([host, ...hostsRaw.split(',')].map((h) => h.trim()).filter(Boolean)),
    );
    const port = Number(params.get('port') ?? '0');
    const expiresAt = Number(params.get('expiresAt') ?? '0');

    if (v !== 2 || !deviceId || !edPub || !xPub || challenge.length < 16 || !host || port <= 0) {
      return { ok: false, error: 'Pairing code details are missing or invalid.' };
    }
    if (expiresAt <= nowMs) {
      return { ok: false, error: 'This pairing QR code has expired. Generate a fresh code on your other device.' };
    }
    return {
      ok: true,
      payload: { v: 2, deviceId, deviceName, platform, edPub, xPub, challenge, host, hosts, port, expiresAt },
    };
  } catch {
    return { ok: false, error: 'Unable to read pairing code.' };
  }
}

/**
 * Generates an identical 6-digit Short Authentication String (SAS) on both devices
 * so the user can verify there is no MiTM during pairing.
 */
export function computeSasVerifyCode(
  edPubA: string,
  edPubB: string,
  challenge: string,
): string {
  const ordered = [edPubA, edPubB].sort();
  const hash = sha256(
    new TextEncoder().encode(`myspace-sas-v2|${ordered[0]}|${ordered[1]}|${challenge}`),
  );
  const num = ((hash[0] << 24) | (hash[1] << 16) | (hash[2] << 8) | hash[3]) >>> 0;
  const code = String(num % 1_000_000).padStart(6, '0');
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

export function signDeviceMessage(messageText: string, edSecretB64: string): string {
  const sig = ed25519.sign(
    new TextEncoder().encode(messageText),
    b64ToBytes(edSecretB64),
  );
  return bytesToB64(sig);
}

export function verifyDeviceMessage(
  messageText: string,
  sigB64: string,
  edPublicB64: string,
): boolean {
  try {
    return ed25519.verify(
      b64ToBytes(sigB64),
      new TextEncoder().encode(messageText),
      b64ToBytes(edPublicB64),
    );
  } catch {
    return false;
  }
}

export function deriveTransportAesKey(
  myX25519SecretB64: string,
  peerX25519PublicB64: string,
  contextSalt: string,
): Uint8Array {
  const shared = x25519.getSharedSecret(
    b64ToBytes(myX25519SecretB64),
    b64ToBytes(peerX25519PublicB64),
  );
  const ctx = new TextEncoder().encode(`myspace-p2p-v2|${contextSalt}`);
  const combined = new Uint8Array(shared.length + ctx.length);
  combined.set(shared, 0);
  combined.set(ctx, shared.length);
  return sha256(combined); // 32-byte AES-256 key
}

export function encryptSyncPayload(plaintextJson: string, key32: Uint8Array): string {
  const nonce = randomBytesPortable(12);
  const sealed = gcm(key32, nonce).encrypt(new TextEncoder().encode(plaintextJson));
  return `ms2.${bytesToB64(nonce)}.${bytesToB64(sealed)}`;
}

export function decryptSyncPayload(cipherText: string, key32: Uint8Array): string {
  const parts = cipherText.split('.');
  if (parts.length !== 3 || parts[0] !== 'ms2') {
    throw new Error('Encrypted payload could not be opened');
  }
  const nonce = b64ToBytes(parts[1]);
  const sealed = b64ToBytes(parts[2]);
  const plain = gcm(key32, nonce).decrypt(sealed);
  return new TextDecoder().decode(plain);
}

export function generateAccountSyncKey(): Uint8Array {
  return randomBytesPortable(32);
}

async function derivePbkdf2Sha256Fast(
  passphrase: string,
  salt: Uint8Array,
  iterations = 100_000,
): Promise<Uint8Array> {
  // 1. WebCrypto subtle (Electron renderer, Chrome, modern runtimes)
  const subtle = (globalThis as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle;
  if (subtle?.importKey && subtle?.deriveBits) {
    try {
      const baseKey = await subtle.importKey(
        'raw',
        new TextEncoder().encode(passphrase),
        'PBKDF2',
        false,
        ['deriveBits'],
      );
      const saltCopy = new Uint8Array(salt);
      const bits = await subtle.deriveBits(
        { name: 'PBKDF2', salt: saltCopy.buffer, iterations, hash: 'SHA-256' },
        baseKey,
        256,
      );
      return new Uint8Array(bits);
    } catch {
      // Fall through cleanly
    }
  }

  // 2. Native Node crypto in Electron main / Jest test runner
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const nodeCrypto = require('node:crypto') as typeof import('node:crypto');
    if (typeof nodeCrypto.pbkdf2 === 'function') {
      return await new Promise<Uint8Array>((resolve, reject) => {
        nodeCrypto.pbkdf2(passphrase, Buffer.from(salt), iterations, 32, 'sha256', (err, dk) => {
          if (err) reject(err);
          else resolve(new Uint8Array(dk));
        });
      });
    }
  } catch {
    // Not in Node runtime
  }

  // 3. Android native MySpaceCrypto off-UI-thread PBKDF2
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rn = require('react-native') as { NativeModules?: { MySpaceCrypto?: { pbkdf2Sha256?: (p: string, s: string, c: number) => Promise<string> } }; Platform?: { OS?: string } };
    if (rn?.Platform?.OS === 'android' && rn?.NativeModules?.MySpaceCrypto?.pbkdf2Sha256) {
      const b64 = await rn.NativeModules.MySpaceCrypto.pbkdf2Sha256(
        passphrase,
        bytesToB64(salt),
        iterations,
      );
      return b64ToBytes(b64);
    }
  } catch {
    // Ignore when RN not loaded
  }

  // 4. Cooperative non-blocking pure-JS fallback preserving 100k iterations
  return pbkdf2Async(sha256, passphrase, salt, {
    c: iterations,
    dkLen: 32,
    asyncTick: 16,
  });
}

export async function wrapAccountSyncKeyWithPassphrase(
  syncKey32: Uint8Array,
  passphrase: string,
): Promise<string> {
  const salt = randomBytesPortable(16);
  const wrappingKey = await derivePbkdf2Sha256Fast(passphrase, salt, 100_000);
  const nonce = randomBytesPortable(12);
  const sealed = gcm(wrappingKey, nonce).encrypt(syncKey32);
  return JSON.stringify({
    v: 2,
    salt: bytesToB64(salt),
    nonce: bytesToB64(nonce),
    sealed: bytesToB64(sealed),
  });
}

export async function unwrapAccountSyncKeyWithPassphrase(
  wrappedJson: string,
  passphrase: string,
): Promise<Uint8Array> {
  const parsed = JSON.parse(wrappedJson) as {
    salt: string;
    nonce: string;
    sealed: string;
  };
  const wrappingKey = await derivePbkdf2Sha256Fast(passphrase, b64ToBytes(parsed.salt), 100_000);
  return gcm(wrappingKey, b64ToBytes(parsed.nonce)).decrypt(b64ToBytes(parsed.sealed));
}
