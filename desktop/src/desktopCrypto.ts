import { gcm } from '@noble/ciphers/aes.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { b64ToBytes, bytesToB64, randomBytesPortable } from '@shared/sync/deviceIdentity';

const PIN_KEY = 'desktop_pin_verifier_v2';
const MASTER_KEY_STORE = 'desktop_vault_master_v2';

export interface PinRecord {
  saltB64: string;
  hashB64: string;
  iterations: number;
}

function constantTimeEq(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function encryptVaultJson(plainJson: string, key32: Uint8Array): string {
  const nonce = randomBytesPortable(12);
  const sealed = gcm(key32, nonce).encrypt(new TextEncoder().encode(plainJson));
  return `v1.${bytesToB64(nonce)}.${bytesToB64(sealed)}`;
}

export function decryptVaultJson(cipherStr: string, key32: Uint8Array): string {
  const parts = cipherStr.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Could not decrypt stored credential');
  }
  const plain = gcm(key32, b64ToBytes(parts[1])).decrypt(b64ToBytes(parts[2]));
  return new TextDecoder().decode(plain);
}

export async function hasDesktopPin(): Promise<boolean> {
  const raw = await window.myspaceDesktop?.secureGet(PIN_KEY);
  return Boolean(raw);
}

export async function setupDesktopPin(pin: string): Promise<void> {
  const salt = randomBytesPortable(16);
  const iterations = 15_000;
  const hash = await pbkdf2Async(sha256, pin, salt, { c: iterations, dkLen: 32, asyncTick: 16 });
  const rec: PinRecord = {
    saltB64: bytesToB64(salt),
    hashB64: bytesToB64(hash),
    iterations,
  };
  await window.myspaceDesktop?.secureSet(PIN_KEY, JSON.stringify(rec));
  await getOrCreateDesktopMasterKey();
}

export async function verifyDesktopPin(pin: string): Promise<boolean> {
  const raw = await window.myspaceDesktop?.secureGet(PIN_KEY);
  if (!raw) return false;
  try {
    const rec = JSON.parse(raw) as PinRecord;
    const candidate = await pbkdf2Async(sha256, pin, b64ToBytes(rec.saltB64), {
      c: rec.iterations,
      dkLen: 32,
      asyncTick: 16,
    });
    return constantTimeEq(candidate, b64ToBytes(rec.hashB64));
  } catch {
    return false;
  }
}

export async function getOrCreateDesktopMasterKey(): Promise<Uint8Array> {
  const existing = await window.myspaceDesktop?.secureGet(MASTER_KEY_STORE);
  if (existing) return b64ToBytes(existing);
  const fresh = randomBytesPortable(32);
  await window.myspaceDesktop?.secureSet(MASTER_KEY_STORE, bytesToB64(fresh));
  return fresh;
}

export async function authenticateWithWindowsHello(): Promise<{
  ok: boolean;
  status: string;
}> {
  if (!window.myspaceDesktop?.verifyWindowsHello) {
    return { ok: false, status: 'Unavailable' };
  }
  const res = await window.myspaceDesktop.verifyWindowsHello(
    'Verify your identity to unlock MySpace Credentials Vault',
  );
  return { ok: res === 'Verified', status: res };
}
