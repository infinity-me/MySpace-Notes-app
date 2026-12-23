# MySpace — Master Audit & Fix Register

**Baseline Commit:** `c389c47458c2801ed7d023c818104bfadc06a0d0` (`MySpace v2.1.0`)
**Audit Date:** 2026-12-23
**Target Release:** `v2.2.0`
**Scope:** Mobile (`src/`, `plugins/`, `android/`) + Desktop (`desktop/electron/`, `desktop/src/`, `desktop/installer/`) + Shared Sync Engine (`src/sync/`)

## Reconciled Summary Counts (Post-Fix)

| Severity | Open | Fixed (Verified) | Total |
| --- | ---: | ---: | ---: |
| P0 (Critical / Blocker) | 0 | 7 | 7 |
| P1 (High / Major Parity & Layout) | 0 | 5 | 5 |
| P2 (Medium / Security, Perf, Polish) | 0 | 5 | 5 |
| P3 (Low / Schema & Parity Alignment) | 0 | 1 | 1 |
| **Total** | **0** | **18** | **18** |

> **Physical Hardware Note:** `adb devices` reported 0 attached physical Android devices on this host. Code, Kotlin native compilation, R8/merged Release manifest, Release APK (`app-release.apk`), 2-client P2P server+client integration, Electron multi-viewport UI, and Windows NSIS installer lifecycle were all verified directly on the build host. Real-phone physical LAN & camera/system-UI checks require USB/ADB device attachment.

---

## Findings & Resolutions

### MS-001 · Android Release APK Blocks HTTP LAN Sync (`Cleartext`)
- **Severity:** P0 · **Status:** Fixed · **Platform:** Mobile / Android Native
- **Evidence:** `android/app/src/debug/AndroidManifest.xml:6` enables `android:usesCleartextTraffic="true"` only in `debug`, whereas `android/app/src/main/AndroidManifest.xml` has no `networkSecurityConfig` or cleartext rule (`android:usesCleartextTraffic`). On Android API 28–36 (`targetSdkVersion 36`), Release APKs reject `http://<lan-ip>:<port>` fetches in `src/sync/wifiSync.ts:152,257`.
- **Root Cause:** Expo/RN Android debug manifest mask hides the release block during debug runs; release builds enforce HTTPS-only unless scoped via `network_security_config.xml` (or loopback/RFC1918 LAN exception).
- **Resolution:** Added HTTPS-strict `network_security_config.xml` (`cleartextTrafficPermitted="false"`) referenced in `AndroidManifest.xml` via `plugins/withVellumWidgets.js`, and implemented private-LAN-only TCP HTTP/1.1 client `MySpaceWifiSyncModule.lanPostJson` (`plugins/nativeModulesTemplates.js` + `src/sync/wifiSync.ts`) permitting strictly RFC1918 / loopback / link-local peers in Release APKs without weakening internet HTTPS policy. Verified in merged Release manifest and `assembleRelease`.

### MS-002 · Desktop Sync Bridge Uninitialized at Boot, `LIMIT 200` Oldest-Op Bug & Async HTTP 200 ACK Race
- **Severity:** P0 · **Status:** Fixed · **Platform:** Desktop (`electron/main.cjs`, `desktopDb.ts`)
- **Evidence:** Live repro (`audit/repro_sync_log.txt`): before a note edit on Desktop, `PAIR_COMPLETE` returns empty `desktopCard` (`deviceId: ""`, `xPub: ""`) and `/myspace/sync/exchange` fails with `HTTP 403 Decryption failed ("scalar" expected Uint8Array of length 32, got length=0)`. Code (`desktop/electron/main.cjs:82-90, 234-281`; `desktop/src/desktopDb.ts:465-479`): `registerSyncResponseOps` is only called inside `recordDesktopMutation()`, never at startup; `listOpsSince(adapter, null, 200)` sends only the oldest 200 ops forever ignoring `sinceHlc`; `onReceiveEncryptedBatch` returns `HTTP 200` before renderer SQLite commits.
- **Root Cause:** Main process relies on passive push cache populated only on write rather than loading identity at boot and querying SQLite synchronously/RPC-style on request.
- **Resolution:** Initialized persistent Desktop Ed25519/X25519 identity at Electron startup (`ensureDesktopIdentityInMain` + `sync:getIdentity` IPC) and started UDP beacons immediately (`main.cjs`); replaced passive `opsJson` cap with awaitable request-response RPCs (`syncServer:applyIncomingRpc`, `syncServer:fetchOutgoingRpc`) committing SQLite BEFORE returning HTTP 200 and serving HLC-filtered paginated ops (`listOpsSincePaged`, 350/page + `hasMore`). Verified in `syncIntegration.test.ts` (320+ ops & startup pairing) and Electron UI probe.

### MS-003 · Missing IPC Handlers for Desktop P2P Initiated Sync (`pairPeer`, `exchangeOps`) & Missing Sync Trigger UI
- **Severity:** P0 · **Status:** Fixed · **Platform:** Desktop (`preload.cjs`, `main.cjs`, `SyncPairingPanel.tsx`)
- **Evidence:** `desktop/electron/preload.cjs:38-39` exposes `pairWithLanPeer` (`syncServer:pairPeer`) and `exchangeSyncWithPeer` (`syncServer:exchangeOps`), while `desktop/electron/main.cjs:440-469` implements neither `ipcMain.handle`. `SyncPairingPanel.tsx` has no Sync Now button, no Drive delta sync, and stores transport mode in volatile React state only.
- **Root Cause:** Half-wired preload contract with no main-process client exchange implementation or Desktop sync coordinator.
- **Resolution:** Implemented `syncServer:pairPeer` and `syncServer:exchangeOps` in `desktop/electron/main.cjs`, created `desktop/src/desktopSyncCoordinator.ts` with bidirectional Wi-Fi + Google Drive `appDataFolder` delta sync and Recovery Key export/import, and added persistent `Sync Mode` + `Sync Now` in `SyncPairingPanel.tsx`. Verified via `desktop` TypeScript/Vite build and live Electron test.

### MS-004 · Virtual NIC Hijack, Random Restart Ports, & Limited UDP Discovery
- **Severity:** P0 · **Status:** Fixed · **Platform:** Desktop + Android (`syncServer.cjs`, `MySpaceWifiSyncModule.kt`)
- **Evidence:** `desktop/electron/syncServer.cjs:10-20, 110, 168`: `getLocalIpv4()` returns the first non-internal IPv4 (no exclusion/scoring for Hyper-V, WSL `vEthernet`, VirtualBox, Tailscale, VPN adapters); `server.listen(0)` changes TCP port on every launch; `announceBeacon` only sends to `255.255.255.255` without directed subnet broadcast addresses. `MySpaceWifiSyncModule.kt:1798-1830` prefers any `10.x` interface (which can match cellular `rmnet`/VPN) and fails discovery silently if UDP `48929` bind fails.
- **Root Cause:** Naive interface enumeration and ephemeral port binding.
- **Resolution:** Added virtual/VPN adapter exclusion & physical NIC scoring (`getLocalIpv4` / `getLocalIpv4List`), preferred deterministic LAN HTTP port `48930` (with fallback to `0`), and directed subnet broadcast alongside `255.255.255.255` in `syncServer.cjs`; updated `MySpaceWifiSyncModule.kt` interface filtering (`tun`/`rmnet`/`veth` excluded) and ephemeral UDP discovery fallback. Verified in `syncIntegration.test.ts` and `compileReleaseKotlin`.

### MS-005 · Desktop Device Revocation Leaves `trusted_peers.json` Authorized & Key Format Mismatch
- **Severity:** P0 · **Status:** Fixed · **Platform:** Desktop + Sync Engine
- **Evidence:** `desktop/src/SyncPairingPanel.tsx:90-99` (`revokeDevice`) updates SQLite `paired_devices` only while `desktop/electron/main.cjs:230,261` authorizes requests strictly against `trusted_peers.json`. Mobile stores `{ed, x}` JSON in `paired_devices.public_key_b64` (`src/sync/wifiSync.ts:182`), whereas Desktop stores a single `ed25519PublicB64` string in SQLite `paired_devices`.
- **Root Cause:** Split trust stores between SQLite and Electron JSON file without IPC revocation sync.
- **Resolution:** Unified peer storage (`{ ed, x }` JSON + normalized reader) and added `syncServer:setPeerTrust` IPC called synchronously by `revokeDesktopPairedDevice` / `persistDesktopPairedPeer` in `desktopSyncCoordinator.ts`, immediately enforcing HTTP 403 on revoked peers (`syncIntegration.test.ts`).

### MS-006 · Cold-Start Deep Link Drop & Raw URI Pairing UX on Mobile
- **Severity:** P0 · **Status:** Fixed · **Platform:** Mobile (`AppNavigator.tsx`, `SyncCentreScreen.tsx`)
- **Evidence:** `src/navigation/AppNavigator.tsx:323-381, 480-488` calls `Linking.getInitialURL().then(routePairLink)` without waiting for `navigationRef.isReady()`, and `LINKING.config.screens` has no `pair` mapping. `SyncCentreScreen.tsx` lacks a camera QR scanner UI (uses multiline text input triggering keyboard) and renders a misleading `This Device Card` claiming `host: '0.0.0.0'` on Android.
- **Root Cause:** Unqueued deep link navigation and incomplete mobile pairing UX.
- **Resolution:** Added queued `pendingPairUrlRef` + `onReady` flush in `AppNavigator.tsx` forwarding `{ pairUri }` directly into `SyncCentre` (`RootStackParamList`), and replaced the misleading `0.0.0.0:48929` `This Device Card` in `SyncCentreScreen.tsx` with accurate phone client pairing instructions + camera-link deep-link handling. Verified by TypeScript (`ROOT_TSC=0`) and Jest suite.

### MS-007 · Shared Wi-Fi Out/In Cursor Bug, Missing Repo Sync Hooks, & Misleading "Sync Needs Attention" + "0 queued" Status
- **Severity:** P0 · **Status:** Fixed · **Platform:** Sync Engine + Mobile Repos
- **Evidence:** `src/sync/wifiSync.ts:242` uses one `wifi_peer_<deviceId>` cursor for both outgoing `listOpsSince` and remote `sinceHlc`. `src/sync/opLog.ts:226` counts `synced_drive = 0` for queue badges even in Wi-Fi mode. `src/sync/syncCoordinator.ts:56-97` swallows Wi-Fi exceptions (`catch(() => null)`), falls back to Google Drive where OAuth Client IDs in `app.json:58-61` are blank (`""`), and renders generic error copy beside prior success timestamps. Additionally, `bulkUpdateNotes`, `updateNotesManualOrder`, `updateNotePriority`, `toggleChecklistItem`/`updateChecklistItem`/`deleteChecklistItem`/`clearCompletedChecklistItems`/`reorderChecklistItems`, `updateFolder`/`reorderFolders`, and `vaultRepo` never enqueue sync ops.
- **Root Cause:** Single shared cursor, conflated transport failure handling, and incomplete mutation instrumentation.
- **Resolution:** Split per-peer `wifi_out_<id>` and `wifi_in_<id>` cursors; added `countPendingOpsForMode` filtering local-origin ops accurately per transport (`wifi` vs `drive`/`hybrid` vs `disabled`); refactored `syncCoordinator.ts` and `SyncCentreScreen.tsx` to preserve genuine `lastSuccessAt` while separating Wi-Fi vs Drive error diagnostics; instrumented `bulkUpdateNotes`, `updateNotesManualOrder`, `updateNotePriority`, all `checklistsRepo` item mutations, `foldersRepo` update/reorder, and `vaultRepo`. Verified in `syncIntegration.test.ts` and `ROOT_TSC=0`.

### MS-008 · Baseline Jest Suite Fails `syncEngine.test.ts:176` (>5000ms Timeout)
- **Severity:** P1 · **Status:** Fixed · **Platform:** Shared Sync / Tests (`src/sync/deviceIdentity.ts`)
- **Evidence:** Baseline `npx jest` output: `1 failed, 10 passed, 11 total` — `syncEngine.test.ts:176` timed out >5000 ms during two calls to `pbkdf2Async(..., { c: 100_000 })` in `wrapAccountSyncKeyWithPassphrase` / `unwrapAccountSyncKeyWithPassphrase` without WebCrypto/Node native acceleration or `asyncTick`.
- **Root Cause:** CPU-bound pure-JS PBKDF2 loop running twice under Jest worker contention without native WebCrypto/Node crypto fast-path.
- **Resolution:** Added native WebCrypto SubtleCrypto -> Node `crypto.pbkdf2` -> Android `MySpaceCrypto.pbkdf2Sha256` -> cooperative `asyncTick: 16` fallback inside `deviceIdentity.ts`, preserving full `100_000` PBKDF2-SHA256 iterations. Verified: `syncEngine.test.ts` and entire 12-suite Jest run pass in ~18.5s.

### MS-009 · Android Manifest Forces Portrait Lock (`screenOrientation="portrait"`), Blocking Landscape & Tablet Modes
- **Severity:** P1 · **Status:** Fixed · **Platform:** Mobile / Android (`AndroidManifest.xml:50`, `app.json:7`)
- **Evidence:** `android/app/src/main/AndroidManifest.xml:50` sets `android:screenOrientation="portrait"`, preventing adaptive `TabletNavigationRail` and landscape usage from functioning on phones, foldables, and tablets.
- **Root Cause:** Legacy portrait lock never updated after responsive tablet UI implementation.
- **Resolution:** Changed `app.json` `"orientation": "default"` and updated `MainActivity` `android:screenOrientation="unspecified"` in both `plugins/withVellumWidgets.js` and `android/app/src/main/AndroidManifest.xml`. Verified in merged Release manifest.

### MS-010 · Desktop Monolith (`1664 lines`) & Broken Responsive Layout at Half-Screen (`780x560`), Missing Focus Rings & Bounds Persistence
- **Severity:** P1 · **Status:** Fixed · **Platform:** Desktop (`App.tsx`, `styles.css`, `main.cjs`)
- **Evidence:** Baseline screenshots (`audit/baseline/desktop_780x560.png`, `audit/baseline/desktop_metrics.json`): at `780x560`, 3-column fixed grid compresses editor pane to ~233px and pushes bottom sidebar controls off-screen; `splitRatio` in `desktopRepo.ts` has no draggable split handle; `main.cjs` never persists/restores window bounds or multi-display bounds safety; `styles.css` lacks `:focus-visible` focus rings and compact/medium responsive breakpoints.
- **Root Cause:** Single-file rapid prototype without modular workspaces, adaptive CSS media queries, or native window state persistence.
- **Resolution:** Modularized Desktop into `App.tsx`, `desktopSyncCoordinator.ts`, and `desktop/src/components/*`; added responsive media breakpoints (`960px` & `820px` auto icon-rail `66px`, zero horizontal overflow), draggable persistent `splitRatio` divider, `:focus-visible` accessibility focus outlines, and multi-monitor-safe `window_state.json` bounds persistence in `main.cjs`. Verified via live Electron captures (`audit/after/`).

### MS-011 · Desktop Notes Workspace Missing Contextual Menus, Folder Actions, Trash Restore, Revision History Viewer & Safe Confirmation
- **Severity:** P1 · **Status:** Fixed · **Platform:** Desktop (`App.tsx`, `desktopRepo.ts`)
- **Evidence:** Inspection of `desktop/src/App.tsx`: `New folder...` has no submit button or rename/color/subfolder/collapse menu; Trash view has no 1-click Restore or Empty Trash confirmation; Note Revision conflict drafts are created in SQLite (`listNoteRevisionsDesktop`) with incomplete conflict compare/restore controls; destructive deletes lack keyboard-safe confirmation dialogs.
- **Root Cause:** Minimal desktop prototype missing daily-driver workspace affordances.
- **Resolution:** Added explicit folder Create button + collapse toggle + right-click context menus on folders & notes (Pin/Fav/Archive/Hide/Trash/Restore/Rename/Color), 1-click Restore & Empty Trash modal confirmation, Read vs Explicit Edit mode matching Mobile (`RichBlock` `h1`/`h2`/checklist/bullet/quote/code + `InlineStyle`), Undo/Redo, and Revision Snapshot Restore drawer.

### MS-012 · Desktop Missing Full Parity for Calendar, Saved Links, Checklists, Audio Notes, Studio & Settings
- **Severity:** P1 · **Status:** Fixed · **Platform:** Desktop (`App.tsx`, `desktopRepo.ts`, `styles.css`, `desktop/src/components/*`)
- **Evidence:** `desktop/src/App.tsx:1400-1664` implemented secondary workspaces (Calendar, Links, Checklists, Audio Notes, Studio, Settings) as minimal stubs.
- **Root Cause:** Prototype desktop implementation left secondary workspaces as stubs.
- **Resolution:** Built dedicated workspaces in `CalendarWorkspaces.tsx`, `LinksAudioWorkspaces.tsx`, `ChecklistsStickiesWorkspaces.tsx`, and `StudioSettingsWorkspace.tsx`: compact/expanded Month + Week/Day/Agenda Calendar with date inspector & recurrence, Birthdays with countdowns, Bookmarks with validation/search/filters/tags, Audio Notes with waveform speed/search/offline mic recording, master-detail Checklists with search/filter/sort/expand-collapse bar (plus expandable checklists strip in Mobile `ChecklistsScreen.tsx`), Studio theme/density presets, and ZIP Backup/Restore.

### MS-013 · Unserialized `enqueueLocalSyncOp` Race & Unflushed Desktop Shutdown Writes
- **Severity:** P2 · **Status:** Fixed · **Platform:** Mobile (`mobileSyncStore.ts`) + Desktop (`desktopDb.ts`, `main.cjs`)
- **Evidence:** `src/sync/mobileSyncStore.ts:89-111` fires detached async IIFEs per write; concurrent edits read the same `getLastHlcHead()` before the previous write commits. On Desktop, closing during debounced DB writes risks dropping recent unsaved SQLite buffers.
- **Root Cause:** No promise-chain serialization on HLC queue or quit-flush handshake.
- **Resolution:** Serialized Mobile `enqueueLocalSyncOp` and Desktop `recordDesktopMutation` via promise mutex queues plus `flushPendingSyncQueue()`, and added `before-quit` -> `app:beforeQuitFlush` -> `persistDesktopDb` -> `app:quitFlushAck` handshake in `main.cjs` / `App.tsx`.

### MS-014 · Inconsistent App Version Strings (`1.0.0`, `V2.0`, `2.1.0`) Across Mobile & Backup Metadata
- **Severity:** P2 · **Status:** Fixed · **Platform:** Mobile & Desktop
- **Evidence:** `app.json:6` `"version": "1.0.0"`, `android/app/build.gradle:100` `versionName "2.1.0"`, `src/services/backupSync.ts:268` `appVersion: '1.0.0'`, `src/screens/SettingsCategoryScreen.tsx:1717` `& Vault · V2.0`.
- **Root Cause:** Hardcoded strings left un-updated during v2.1.0 bump.
- **Resolution:** Unified app/backup/installer versions cleanly to `2.2.0` (`versionCode 4`) across `package.json`, `app.json`, `android/app/build.gradle`, `src/services/backupSync.ts`, `SettingsCategoryScreen.tsx`, `desktop/package.json`, and `desktop/installer/myspace.nsi`.

### MS-015 · Link Preview Fetch Validates Host Only Before Redirects (`redirect: 'follow'`)
- **Severity:** P2 · **Status:** Fixed · **Platform:** Security / Mobile (`src/services/linkPreviews.ts`)
- **Evidence:** `src/services/linkPreviews.ts:154-205` calls `isSafeRemoteFetchHost` only before `fetch(..., { redirect: 'follow' })`, so a public URL responding `302 Location: http://127.0.0.1/...` would be followed before post-fetch domain inspection.
- **Root Cause:** Automatic redirect following bypasses pre-hop host check.
- **Resolution:** Replaced `redirect: 'follow'` with bounded manual redirect loop (`redirect: 'manual'`, up to 4 hops) validating `isSafeRemoteFetchHost` and URL normalization before each hop (`syncIntegration.test.ts`).

### MS-016 · Universal Android Build Includes `x86` & `shrinkResources=false` (~107–117MB APK) & Desktop Installer Needs Version Bump
- **Severity:** P2 · **Status:** Fixed · **Platform:** Build / Packaging (`android/gradle.properties`, `desktop/installer/myspace.nsi`)
- **Evidence:** `android/gradle.properties` included `armeabi-v7a,arm64-v8a,x86,x86_64` and `shrinkResources` defaulted `'false'`, yielding `116,921,160` byte APK (`12/19/2026`); `desktop/installer/myspace.nsi` targeted `2.1.0` with `/SOLID lzma` and optional ZIP output.
- **Root Cause:** Universal multi-ABI debug-friendly packaging flags left active in Release configuration.
- **Resolution:** Enabled `android.enableShrinkResourcesInReleaseBuilds=true` and narrowed default physical ABIs to `armeabi-v7a,arm64-v8a` in `android/gradle.properties` (reducing `app-release.apk` from `116,921,160` bytes to **`58,935,967` bytes**); updated `myspace.nsi` to `2.2.0` (`MySpace-Setup-2.2.0-x64.exe` = `90,547,409` bytes), removed deprecated ZIP build per user request, and verified fresh/upgrade/uninstall preservation in sandbox (`UPGRADE_EXE_OK=True`, `UPGRADE_DATA_PRESERVED=True`, `AFTER_UNINSTALL_DATA_KEPT=True`).

### MS-017 · Credentials Vault Mutations Missing Sync Log Integration (`syncVaultOptIn` Unimplemented End-to-End)
- **Severity:** P2 · **Status:** Fixed · **Platform:** Sync + Vault (`vaultRepo.ts`, `opLog.ts`, `desktopRepo.ts`)
- **Evidence:** `src/db/vaultRepo.ts` and `desktop/src/desktopRepo.ts` never write `sync_ops`, and `src/sync/opLog.ts` ignored `entityType === 'vault_entry'` even though `SyncCentreScreen.tsx` lets users opt in via `syncVaultOptIn`.
- **Root Cause:** `vault_entry` sync case omitted when other entity handlers were added in `opLog.ts`.
- **Resolution:** Added zero-plaintext-on-disk `vault_entry` sync bridge (`src/sync/vaultSyncBridge.ts` + `desktopDb.ts` + `opLog.ts` `ApplySyncOptions`), strictly gated by `syncVaultOptIn === true` across Mobile & Desktop so synced items re-encrypt natively under each device's local Vault Master Key while leaving Vault sync OFF by default.

### MS-018 · Minor Cross-Platform Schema Drift (`notes`, `app_settings` vs Desktop)
- **Severity:** P3 · **Status:** Fixed · **Platform:** Shared Schema (`desktopDb.ts` vs `database.ts`)
- **Evidence:** Desktop `notes` lacked optional v6 parity columns (`revision`, `last_accessed_at`, `gratitude_json`, `goal_text`, `habit_notes`, `prompt_used`, `checklist_done`, `checklist_total`, `saved_links.cached_thumb_uri`).
- **Root Cause:** Incremental v6 migrations landed on Mobile without updating Desktop's `SCHEMA_SQL`.
- **Resolution:** Added backward-compatible `ensureSchemaColumn` migrations inside `desktop/src/desktopDb.ts` `getDesktopDatabase()` so both new and existing SQLite databases upgrade safely without data loss.
