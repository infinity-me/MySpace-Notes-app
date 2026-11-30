jest.mock('expo-crypto', () => {
  const nodeCrypto = require('crypto');
  return {
    getRandomBytes: (len: number) => new Uint8Array(nodeCrypto.randomBytes(len)),
  };
});

import {
  base64ToBytes,
  bytesToBase64,
  decryptStringAESGCM,
  derivePinVerifier,
  encryptStringAESGCM,
  generateSecurePassword,
  randomBytes,
  verifyPinDigest,
} from '../security/crypto';

describe('Vellum Cryptographic Security', () => {
  test('Base64 round-trip preserves arbitrary byte arrays', () => {
    const raw = randomBytes(37);
    const encoded = bytesToBase64(raw);
    const decoded = base64ToBytes(encoded);
    expect(Array.from(decoded)).toEqual(Array.from(raw));
  });

  test('AES-256-GCM encrypts & decrypts with matching AAD and rejects tampering', () => {
    const key = randomBytes(32);
    const secret = JSON.stringify({ username: 'maury', password: 'correct-horse-battery-staple' });

    const envelope = encryptStringAESGCM(secret, key, 'vellum:vault:v1');
    expect(envelope.startsWith('v1.')).toBe(true);
    expect(envelope).not.toContain('correct-horse');

    const decrypted = decryptStringAESGCM(envelope, key, 'vellum:vault:v1');
    expect(decrypted).toBe(secret);

    // Wrong AAD (entry-swap attack) must throw
    expect(() => decryptStringAESGCM(envelope, key, 'vellum:vault:v2')).toThrow();

    // Wrong key must throw
    const otherKey = randomBytes(32);
    expect(() => decryptStringAESGCM(envelope, otherKey, 'vellum:vault:v1')).toThrow();
  });

  test('PBKDF2 PIN hashing verifies correct PIN and rejects wrong PIN', async () => {
    const record = await derivePinVerifier('2580', undefined, 5000);
    expect(await verifyPinDigest('2580', record)).toBe(true);
    expect(await verifyPinDigest('2581', record)).toBe(false);
  });

  test('CSPRNG password generator satisfies character classes and length', () => {
    const res = generateSecurePassword({
      length: 20,
      uppercase: true,
      lowercase: true,
      digits: true,
      symbols: true,
      excludeAmbiguous: true,
    });
    expect(res.password.length).toBe(20);
    expect(res.entropyBits).toBeGreaterThan(100);
    expect(/[A-Z]/.test(res.password)).toBe(true);
    expect(/[a-z]/.test(res.password)).toBe(true);
    expect(/[0-9]/.test(res.password)).toBe(true);
    expect(/[0O1lI]/.test(res.password)).toBe(false);
  });
});
