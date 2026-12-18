# MySpace V2 — Offline-First Hybrid Synchronisation Protocol

## 1. Design Principles
- **Local SQLite Primary**: Every read and write commits first to the local SQLite database (`expo-sqlite` on mobile, `sql.js` WebAssembly persisted atomically to app userData on desktop). Ordinary saves never block on Wi-Fi or Google Drive.
- **Unified Operation Log (`src/sync/opLog.ts`)**: Shared TypeScript sync engine runs identically on mobile (`src/sync/mobileSyncStore.ts`) and desktop (`desktop/src/desktopDb.ts`). Both platforms share `hlc.ts`, `conflictResolver.ts`, `deviceIdentity.ts`, and `opLog.ts`.

## 2. Logical Clocks & Incremental Ops
- **Hybrid Logical Clock (`src/sync/hlc.ts`)**: Total causal ordering (`<13-digit-ms>-<4-digit-counter>-<deviceId>`) avoids relying on raw unsynchronised wall clocks across phones and desktops.
- **Entities & Tables (`src/db/database.ts` v6 schema & `desktop/src/desktopDb.ts`)**:
  - `sync_ops`: `op_id`, `entity_type`, `entity_id`, `op_type` (`upsert` / `delete` / `restore`), `device_id`, `hlc`, `revision`, `payload_json`, `schema_version`, `created_at`, `synced_drive`.
  - `sync_tombstones`: Records deletion HLC per `entity_key` so older offline edits from reconnecting devices do not resurrect deleted records.
  - `sync_cursors`: Per-peer / Drive cursor tracking `last_hlc` for incremental deltas rather than re-uploading full database files.
  - `paired_devices`: Stores trusted peer Ed25519 + X25519 public keys, verification code, host/port, `last_sync_at`, and `revoked_at`.
  - `note_revisions`: Preserves recoverable revision snapshots on conflicting concurrent edits.

## 3. Conflict Resolution (`src/sync/conflictResolver.ts`)
- **Field-Level Merge (`mergeFieldMaps`)**: Independent attribute changes (title vs folder vs pin state) merge causally per field clock without overwriting sibling changes.
- **Checklist CRDT-Like Union (`mergeChecklistItems`)**: Merges items by stable `item.id`, preserving concurrent item additions and latest completion states.
- **3-Way Rich Text Merge (`mergeRichDocuments`)**: Combines non-overlapping blocks automatically across devices. When both offline devices edit the exact same `block.id` with divergent text, the newer HLC revision wins inline while `preservedAlternateDoc` saves a recoverable conflict revision snapshot so no text is silently lost.
- **Delete vs Edit/Restore (`doesDeleteWinConflict`)**: Tombstones block stale offline edits chronologically preceding the delete while allowing newer explicit restores (`restore`) to supersede older tombstones.

## 4. Hybrid Transport Coordination (`src/sync/syncCoordinator.ts`)
Supports 4 user-selectable modes:
1. `hybrid` — **Local Wi-Fi + Google Drive**: Discovers trusted paired LAN peers via UDP beacons on port `48929` (`MySpaceWifiSyncModule.kt` on Android, `desktop/electron/syncServer.cjs` on Desktop) and exchanges encrypted deltas over LAN HTTP (`POST /myspace/sync/exchange`). Falls back to encrypted delta batches in Google Drive `appDataFolder` (`src/sync/googleDriveSync.ts`) when LAN peers are unreachable.
2. `wifi` — **Local Wi-Fi Only**: Exchanges deltas strictly over direct encrypted LAN P2P.
3. `drive` — **Google Drive Only**: Synchronises encrypted deltas exclusively via Drive `appDataFolder`.
4. `disabled` — **Multi-Device Sync Disabled**: Keeps all data strictly on the single device.

Because both transports share `op_id` deduplication inside `applyIncomingSyncBatch()`, an operation received via local Wi-Fi is skipped cleanly (`skippedDuplicates`) if later seen through Google Drive.

## 5. Android Scheduled Background Drive Sync
Implemented in `plugins/nativeModulesTemplates.js` (`MySpaceSyncModule.kt` & `MySpaceSyncWorker.kt`):
- Uses Android `WorkManager` with `ExistingPeriodicWorkPolicy.UPDATE`, network/charging constraints (`WIFI_ONLY`, `CHARGING_ONLY`), and `BackoffPolicy.EXPONENTIAL`.
- Refreshes expired Google OAuth access tokens via `https://oauth2.googleapis.com/token` before uploading encrypted snapshots to `appDataFolder`, clearly distinguishing OS-scheduled background windows from manual "Sync Now".
