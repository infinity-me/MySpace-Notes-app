# MySpace V2 — Security & Privacy Architecture

## 1. Offline-First Vault & Encryption Cryptography
- **Mobile Crypto (`src/security/crypto.ts`)**: Uses `expo-crypto` + `@noble/ciphers` (`gcm`) + `@noble/hashes` (`sha256`, `pbkdf2Async`) with AES-256-GCM authenticated encryption (`v1.<nonce>.<sealed>`) and off-UI-thread PBKDF2 derivation (`pbkdf2Async`).
- **Desktop Crypto (`desktop/src/desktopCrypto.ts`)**: Shares the wire format (`v1.<nonce>.<sealed>`) using PBKDF2 + AES-256-GCM over `@noble/hashes` and `@noble/ciphers` while protecting the device vault master secret via OS credential protection (`electron.safeStorage` / OS keychain inside `desktop/electron/main.cjs`).
- **No Cloud Dependency for Unlocking**: Vault PIN verification, biometric unlock, and Windows Hello unlock execute strictly offline using local secure storage and hashed verification secrets.

## 2. Hybrid Sync Key Management & Device Trust (`src/sync/deviceIdentity.ts`)
- **Device Identity**: Each mobile and desktop installation generates an **Ed25519** signing keypair and an **X25519** key-exchange keypair (using `@noble/curves/ed25519.js`), stored in platform secure storage (`expo-secure-store` on Android/iOS via `src/sync/mobileSyncStore.ts`, `safeStorage` on Desktop via `desktop/electron/preload.cjs` / `main.cjs`).
- **Short-Lived Single-Use QR Pairing**:
  - `createPairingQrSession` generates a 5-minute TTL pairing session containing a 24-byte random single-use challenge, public Ed25519/X25519 keys, and LAN endpoint (`myspace://pair?v=2&...`).
  - No plaintext vault passwords, private keys, or reusable long-term secrets are ever encoded inside QR codes.
  - Both devices derive an identical 6-digit Short Authentication String (`computeSasVerifyCode`) to detect man-in-the-middle attacks.
  - Expired challenges or invalid Ed25519 signatures are rejected (`HTTP 403` on desktop `syncServer.cjs`, `ok: false` on `decodePairingQrUri`).
- **Encrypted P2P & Cloud Envelopes**:
  - Local Wi-Fi sync derives a per-exchange 256-bit AES key via `X25519` shared secret + context salt (`deriveTransportAesKey`) and wraps payloads in `ms2.<nonce>.<sealed>` AES-GCM envelopes.
  - Google Drive `appDataFolder` sync encrypts change batches using the shared account sync key before uploading; Google Drive visibility restrictions are never relied on as encryption.
  - Recovery keys are protected client-side using 100,000-iteration PBKDF2-SHA256 + AES-256-GCM (`wrapAccountSyncKeyWithPassphrase` / `unwrapAccountSyncKeyWithPassphrase`).
- **Revocation**: Disconnecting a peer sets `trusted = 0` and records `revoked_at`, causing `verifyPeerAllowed` and `syncWithPairedWifiPeer` to reject future exchanges.

## 3. Content Redaction & Privacy Guards
- **Home Screen Widgets (`src/services/widgets.ts`)**: `buildSanitizedWidgetSnapshot()` redacts locked and hidden pinned notes (`title: "Protected Note"`, `excerpt: "Unlock inside MySpace to view content."`, `isProtected: true`) and excludes locked/hidden items from `recentNotes` and `savedLinks`.
- **Voice Typing & Vault Separation**: Voice dictation (`VoiceTypingModal`) is excluded from `VaultScreen` so credentials are never routed to speech recognisers.
- **Consumer-Safe Error Mapping (`src/utils/errors.ts`)**: `mapAppError()` translates low-level database, filesystem, network, and parsing exceptions into plain consumer messages without exposing stack traces or database/SQL internals.

## 4. Verification Coverage
Verified in `src/__tests__/crypto.test.ts`, `src/__tests__/privacyWidgets.test.ts`, `src/__tests__/syncEngine.test.ts`, `src/__tests__/perfAndSecurityV2.test.ts`, and live `desktop/electron/syncServer.cjs` smoke tests:
- Expired pairing QR rejection
- Unpaired peer HTTP `403` rejection
- Forged Ed25519 signature rejection
- Revoked device rejection without network transfer
- Zero plaintext leakage in `ms2.*` encrypted envelopes & wrong-key/wrong-passphrase decryption failure
- Widget redaction and non-technical error output
