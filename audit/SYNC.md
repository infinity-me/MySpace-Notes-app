# MySpace — Sync & Pairing Deep-Dive Diagnostic Report

## 1. Architecture Summary
MySpace uses an offline-first SQLite operation log (`sync_ops` + `sync_tombstones` + `sync_cursors` + `paired_devices`) with Hybrid Logical Clocks (`hlc.ts`) and field-level/block-level CRDT/3-way merge (`conflictResolver.ts`). Transport supports 4 modes: `disabled` (Off), `wifi` (Direct Encrypted LAN P2P via Ed25519 + X25519 + AES-GCM), `drive` (Google Drive `appDataFolder` delta batches), and `hybrid` (Wi-Fi LAN first, Drive fallback).

## 2. Baseline Live Reproduction Trace (`audit/repro_sync_log.txt`)
Running the actual `desktop/electron/syncServer.cjs` + simulated `main.cjs` startup state + real `@noble/curves` / `@noble/ciphers` client BEFORE any source fixes reproduced the exact reported failures:

```text
ALL_NON_INTERNAL_IPV4: [{"name":"Wi-Fi","address":"192.168.29.23","netmask":"255.255.255.0"}]
REPRO_1_BEACON_READY_AT_BOOT: lastDeviceInfo="" serverPort=50679 advertisedHost=192.168.29.23
REPRO_2_PAIR_CONFIRM_BEFORE_EDIT: status=200 body={"ok":true,"desktopCard":{"deviceId":"","ed25519PublicB64":"","x25519PublicB64":""}}
REPRO_3_EXCHANGE_BEFORE_EDIT: status=403 body={"ok":false,"error":"Decryption failed (\"scalar\" expected Uint8Array of length 32, got length=0)"}
```

## 3. Root Causes Established (MS-001 .. MS-007, MS-013, MS-017)

1. **Android Release APK HTTP Block (`MS-001`)**: `android/app/src/debug/AndroidManifest.xml:6` enables `usesCleartextTraffic="true"` only for Debug builds. Release builds on API 28–36 drop `http://<lan-ip>:<port>` requests in `wifiSync.ts` unless permitted by a scoped `network_security_config.xml` (while keeping external internet requests HTTPS-strict).
2. **Desktop Bridge Never Warmed Up on Launch (`MS-002`)**: `desktopDb.ts:registerSyncResponseOps` only ran on `recordDesktopMutation()`. On fresh launch or restart (before editing a note), `main.cjs` had blank `deviceId`, `edPub`, `xSec`, and `opsJson: '[]'`. UDP beacons never started, `onPairComplete` sent empty keys, and `getOutgoingEncryptedBatch` / `onReceiveEncryptedBatch` crashed with `length=0` X25519 key!
3. **`LIMIT 200` Oldest-Op Cap & HTTP-Before-Commit Race (`MS-002`)**: `listOpsSince(adapter, null, 200)` always cached only the oldest 200 operations and ignored `sinceHlc`. Incoming batches were dispatched via fire-and-forget `webContents.send('syncServer:incomingOps')` AFTER already returning `{ ok: true }`.
4. **Missing Desktop Sync-Initiation IPCs (`MS-003`)**: `preload.cjs` exposed `syncServer:pairPeer` and `syncServer:exchangeOps` with zero `ipcMain.handle` implementations in `main.cjs`, and `SyncPairingPanel.tsx` had no Sync Now action or Drive sync integration.
5. **NIC Ordering, Random Restart Port & Beacon Scope (`MS-004`)**: `syncServer.cjs:getLocalIpv4()` picked the first non-internal interface (vulnerable to WSL/Hyper-V/VirtualBox/VPN adapters) and bound port `0`, invalidating `paired_devices.port` across restarts. Android `MySpaceWifiSyncModule` also lacked virtual/cellular filtering (`tun`/`rmnet`).
6. **Split Revocation Store & Key Bundle Divergence (`MS-005`)**: Desktop `revokeDevice()` only edited SQLite while `main.cjs` checked `trusted_peers.json`. Mobile encoded `{ ed, x }` JSON in `paired_devices.public_key_b64` whereas Desktop stored raw `ed25519PublicB64`.
7. **Dropped Cold-Start Pair Deep Links & Raw URI UX (`MS-006`)**: `AppNavigator.tsx:480` called `Linking.getInitialURL().then(routePairLink)` before `navigationRef.isReady()`; `SyncCentreScreen.tsx` lacked camera QR scanning and displayed an unusable `This Device Card (0.0.0.0)` on Android.
8. **Shared Wi-Fi Out/In Cursor, Unhooked Mutations & Confusing Status (`MS-007`)**: Using one `wifi_peer_<id>` cursor for both outgoing `listOpsSince` and remote `sinceHlc` skips ops when device HLCs differ; `countPendingSyncOps` ignores Wi-Fi peer cursors; `SyncCoordinator` swallowed Wi-Fi errors and fell back to unconfigured Drive OAuth (`googleAndroidClientId: ""`) producing `"Sync Needs Attention"` with `"0 queued"` and stale `"Last synced"`; `bulkUpdateNotes`, checklist item edits/toggles, folder edits, and vault mutations omitted `enqueueLocalSyncOp`.
9. **Concurrency Race & Vault Sync Opt-In (`MS-013`, `MS-017`)**: Fire-and-forget `enqueueLocalSyncOp` lacked queue serialization; `vault_entry` replication was omitted despite UI opt-in.

## 4. Implemented Fixes & Post-Fix Protocol (`v2.2.0`)
- **Scoped Android Release LAN Transport (`MS-001`)**: `network_security_config.xml` sets `<base-config cleartextTrafficPermitted="false" />` globally on Release APKs; `MySpaceWifiSyncModule.kt` provides `lanPostJson` using `java.net.Socket` restricted strictly to RFC1918 (`10/8`, `172.16/12`, `192.168/16`), CGNAT, loopback, or link-local addresses while encrypting all payloads inside `ms2.` AES-256-GCM envelopes.
- **Boot-Time Desktop Bridge & Request/Response RPC (`MS-002`, `MS-003`, `MS-005`)**: `desktop/electron/main.cjs` initializes persistent Ed25519/X25519 identity right in `app.whenReady()`, registers `syncServer:pairPeer`, `syncServer:exchangeOps`, and `syncServer:setPeerTrust`, and awaits renderer SQLite commit/query via `syncServer:applyIncomingRpc` & `syncServer:fetchOutgoingRpc` (`listOpsSincePaged` 350/page + `hasMore`).
- **NIC Scoring, Deterministic Port `48930`, Split Cursors & Vault Opt-In (`MS-004`, `MS-007`, `MS-013`, `MS-017`)**: Virtual/VPN adapters filtered (`VIRTUAL_NIC_RE`); directed subnet broadcast added; `wifi_out_<peer>` and `wifi_in_<peer>` split cleanly; `countPendingOpsForMode` excludes incoming remote ops in Wi-Fi mode; `enqueueLocalSyncOp` serialized via promise mutex; all missing note/folder/checklist/vault mutation hooks instrumented; `vault_entry` E2E transfer implemented via `vaultSyncBridge.ts` strictly gated behind `syncVaultOptIn === true`.

## 5. Verification Results (`syncIntegration.test.ts` + Live Electron)
- `npx jest --silent`: **12/12 suites, 56/56 tests PASS** (18.51s), proving boot-before-edit pairing, 320+ op pagination, split cursors (`0` pending after Wi-Fi push), Hybrid dedup (`20` skipped duplicates), delete-wins vs restore convergence, and immediate `HTTP 403` rejection on revoked devices.
- Live Electron (`audit/after/desktop_sync_1366.png`): `Pair New Device` renders non-empty QR immediately after startup on `192.168.29.23:48930` with `0` console errors.
