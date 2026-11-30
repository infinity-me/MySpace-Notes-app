import { gcm } from '@noble/ciphers/aes.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import * as ExpoCrypto from 'expo-crypto';
import { NativeModules, Platform } from 'react-native';

interface MySpaceCryptoNative {
  pbkdf2Sha256?: (pin: string, saltB64: string, iterations: number) => Promise<string>;
}

function getNativeCryptoModule(): MySpaceCryptoNative | null {
  if (Platform?.OS !== 'android') return null;
  const mod = (NativeModules as { MySpaceCrypto?: MySpaceCryptoNative } | undefined)?.MySpaceCrypto;
  return mod && typeof mod.pbkdf2Sha256 === 'function' ? mod : null;
}

const B64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += B64_CHARS[(triple >> 18) & 63];
    out += B64_CHARS[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? B64_CHARS[(triple >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64_CHARS[triple & 63] : '=';
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const len = (clean.length * 3) / 4 - pad;
  const out = new Uint8Array(len);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c1 = B64_CHARS.indexOf(clean[i]);
    const c2 = B64_CHARS.indexOf(clean[i + 1]);
    const c3 = clean[i + 2] === '=' ? 0 : B64_CHARS.indexOf(clean[i + 2]);
    const c4 = clean[i + 3] === '=' ? 0 : B64_CHARS.indexOf(clean[i + 3]);
    const triple = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
    if (p < len) out[p++] = (triple >> 16) & 255;
    if (p < len) out[p++] = (triple >> 8) & 255;
    if (p < len) out[p++] = triple & 255;
  }
  return out;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function randomBytes(length: number): Uint8Array {
  return ExpoCrypto.getRandomBytes(length);
}

export function generateMasterKeyBase64(): string {
  return bytesToBase64(randomBytes(32));
}

export function encryptStringAESGCM(
  plaintext: string,
  keyBytes: Uint8Array,
  aadContext = 'vellum:v1',
): string {
  const nonce = randomBytes(12);
  const aad = textEncoder.encode(aadContext);
  const cipher = gcm(keyBytes, nonce, aad);
  const sealed = cipher.encrypt(textEncoder.encode(plaintext));
  return `v1.${bytesToBase64(nonce)}.${bytesToBase64(sealed)}`;
}

export function decryptStringAESGCM(
  envelope: string,
  keyBytes: Uint8Array,
  aadContext = 'vellum:v1',
): string {
  const parts = envelope.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted payload format');
  }
  const nonce = base64ToBytes(parts[1]);
  const sealed = base64ToBytes(parts[2]);
  const aad = textEncoder.encode(aadContext);
  const cipher = gcm(keyBytes, nonce, aad);
  const plain = cipher.decrypt(sealed);
  return textDecoder.decode(plain);
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export interface PinDigestRecord {
  saltB64: string;
  hashB64: string;
  iterations: number;
}

const DEFAULT_PBKDF2_ITERATIONS = 100_000;
const JS_FALLBACK_ITERATIONS = 25_000;

async function derivePbkdf2Sha256Bytes(
  secret: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const nativeMod = getNativeCryptoModule();
  if (nativeMod?.pbkdf2Sha256) {
    try {
      const derivedB64 = await nativeMod.pbkdf2Sha256(secret, bytesToBase64(salt), iterations);
      return base64ToBytes(derivedB64);
    } catch {
      // Fall back to portable implementation if native call rejects unexpectedly
    }
  }
  return pbkdf2Async(sha256, secret, salt, {
    c: iterations,
    dkLen: 32,
    asyncTick: 16,
  });
}

export async function derivePinVerifier(
  pin: string,
  salt?: Uint8Array,
  iterations?: number,
): Promise<PinDigestRecord> {
  const effectiveIterations =
    iterations ?? (getNativeCryptoModule() ? DEFAULT_PBKDF2_ITERATIONS : JS_FALLBACK_ITERATIONS);
  const s = salt ?? randomBytes(16);
  const derived = await derivePbkdf2Sha256Bytes(pin, s, effectiveIterations);
  return {
    saltB64: bytesToBase64(s),
    hashB64: bytesToBase64(derived),
    iterations: effectiveIterations,
  };
}

export async function verifyPinDigest(
  pin: string,
  record: PinDigestRecord,
): Promise<boolean> {
  const salt = base64ToBytes(record.saltB64);
  const expected = base64ToBytes(record.hashB64);
  const candidate = await derivePbkdf2Sha256Bytes(pin, salt, record.iterations);
  return constantTimeEqual(candidate, expected);
}

export function sha256Hex(bytes: Uint8Array): string {
  const digest = sha256(bytes);
  let out = '';
  for (let i = 0; i < digest.length; i++) {
    out += digest[i].toString(16).padStart(2, '0');
  }
  return out;
}

const BACKUP_MAGIC = new Uint8Array([0x4d, 0x59, 0x53, 0x45, 0x4e, 0x43, 0x31, 0x00]); // MYSENC1\0

export async function encryptBytesWithPassphrase(
  plainBytes: Uint8Array,
  passphrase: string,
): Promise<Uint8Array> {
  const clean = passphrase.trim();
  if (!clean) throw new Error('Passphrase is required');
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const key = await derivePbkdf2Sha256Bytes(clean, salt, 25_000);
  const cipher = gcm(key, nonce, BACKUP_MAGIC);
  const sealed = cipher.encrypt(plainBytes);
  const out = new Uint8Array(BACKUP_MAGIC.length + salt.length + nonce.length + sealed.length);
  out.set(BACKUP_MAGIC, 0);
  out.set(salt, BACKUP_MAGIC.length);
  out.set(nonce, BACKUP_MAGIC.length + salt.length);
  out.set(sealed, BACKUP_MAGIC.length + salt.length + nonce.length);
  return out;
}

export async function decryptBytesWithPassphrase(
  payload: Uint8Array,
  passphrase: string,
): Promise<Uint8Array> {
  const minLen = BACKUP_MAGIC.length + 16 + 12 + 16;
  if (payload.length < minLen) {
    throw new Error('Encrypted payload is truncated');
  }
  for (let i = 0; i < BACKUP_MAGIC.length; i++) {
    if (payload[i] !== BACKUP_MAGIC[i]) {
      throw new Error('Invalid encrypted backup header');
    }
  }
  const offsetSalt = BACKUP_MAGIC.length;
  const offsetNonce = offsetSalt + 16;
  const offsetCipher = offsetNonce + 12;
  const salt = payload.subarray(offsetSalt, offsetNonce);
  const nonce = payload.subarray(offsetNonce, offsetCipher);
  const sealed = payload.subarray(offsetCipher);
  const key = await derivePbkdf2Sha256Bytes(passphrase.trim(), salt, 25_000);
  const cipher = gcm(key, nonce, BACKUP_MAGIC);
  return cipher.decrypt(sealed);
}

export interface PasswordGeneratorOptions {
  length: number;
  uppercase: boolean;
  lowercase: boolean;
  digits: boolean;
  symbols: boolean;
  excludeAmbiguous: boolean;
}

export function generateSecurePassword(opts: PasswordGeneratorOptions): {
  password: string;
  entropyBits: number;
} {
  let upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let lower = 'abcdefghijklmnopqrstuvwxyz';
  let nums = '0123456789';
  const syms = '!@#$%^&*()-_=+[]{};:,.?/';

  if (opts.excludeAmbiguous) {
    upper = upper.replace(/[IO]/g, '');
    lower = lower.replace(/[lo]/g, '');
    nums = nums.replace(/[01]/g, '');
  }

  const pools: string[] = [];
  if (opts.uppercase) pools.push(upper);
  if (opts.lowercase) pools.push(lower);
  if (opts.digits) pools.push(nums);
  if (opts.symbols) pools.push(syms);
  if (pools.length === 0) pools.push(lower);

  const combined = pools.join('');
  const targetLen = Math.max(4, Math.min(128, opts.length));

  const randomIndex = (max: number): number => {
    const limit = Math.floor(256 / max) * max;
    while (true) {
      const byte = randomBytes(1)[0];
      if (byte < limit) return byte % max;
    }
  };

  const chars: string[] = [];
  // Ensure at least one character from each selected pool when length permits
  for (const pool of pools) {
    if (chars.length < targetLen) {
      chars.push(pool[randomIndex(pool.length)]);
    }
  }
  while (chars.length < targetLen) {
    chars.push(combined[randomIndex(combined.length)]);
  }
  // Fisher-Yates shuffle with CSPRNG
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  const entropyBits = Math.round(targetLen * Math.log2(combined.length));
  return { password: chars.join(''), entropyBits };
}
