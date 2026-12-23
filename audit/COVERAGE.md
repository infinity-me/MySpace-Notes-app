# MySpace — Post-Fix Coverage & Platform Parity Matrix

## 1. Module Parity Matrix (`v2.2.0`)

| Module / Capability | Mobile (Android/RN) | Desktop (Electron/Win) | Sync Replication (`opLog`) | Verification Summary |
| --- | --- | --- | --- | --- |
| **Notes CRUD, Rich Text (`h1`/`h2`/lists/marks) & Read/Edit Toggle** | Complete | **Complete** (`App.tsx`) | **Fixed** (`bulkUpdateNotes`, priority, sort order all enqueue) | TypeScript + Jest + Electron verified |
| **Folders & Context Actions** | Complete | **Complete** (inline Create, collapse, right-click rename/color/delete) | **Fixed** (`updateFolder`, `reorderFolders` enqueue) | Sync + Desktop verified |
| **Trash & Recycle Bin** | Complete | **Complete** (1-click Restore + Empty Trash confirm modal) | **Fixed** (explicit `'restore'` supersedes tombstones) | Tested in `syncIntegration.test.ts` |
| **Checklists** | **Complete** (+ Expandable selection bar) | **Complete** (master-detail split, search, filter, sort, progress, priority, due date) | **Fixed** (item toggle/update/delete/clear/reorder enqueue) | Benchmark + UI + TS verified |
| **Saved Links & Previews** | **Complete** (+ multi-hop SSRF redirect guard) | **Complete** (`LinksAudioWorkspaces.tsx`) | `saved_link` upsert/delete | Redirect check tested |
| **Audio Notes & Recorder** | Complete | **Complete** (search, speed `0.75x–2x`, offline `MediaRecorder`, rename, transcript) | `audio_note` metadata synced | Build + Jest verified |
| **Calendar (Compact/Expanded, Views, Events)** | Complete | **Complete** (`CalendarWorkspaces.tsx`: Month/Week/Day/Agenda + Date Inspector) | `calendar_event` synced | Captured in `desktop_calendar_1366.png` |
| **Birthdays & Anniversaries** | Complete | **Complete** (annual calendar recurrence + countdowns + reminders + search) | `birthday` synced | Calendar + Birthdays TS/UI verified |
| **Sticky Board** | Complete | **Complete** (`StickiesWorkspace`: create/edit/pin/colors/delete) | `sticky` synced | Desktop build verified |
| **Journal, Memories, Stories, Gratitude** | Complete | Complete (kind filtering + rich note editor) | Synced via `note` / `gratitude` ops | Schema parity aligned (`ensureSchemaColumn`) |
| **Credentials Vault & Autofill** | Complete (`MySpaceCrypto` + `MySpaceAutofillService`) | **Complete** (`VaultPanel`: Windows Hello, search, copy 30s clear, edit, confirm delete) | **Added** (`vault_entry` E2E synced strictly when `syncVaultOptIn` ON) | Zero-plaintext-on-disk bridge implemented |
| **Personalisation Studio & Settings** | Complete | **Complete** (`StudioSettingsWorkspace`: 6 presets, accents, radius, font scale, ZIP export/restore, shortcuts) | Preferences persisted locally | Live theme CSS vars verified |
| **Device Pairing & Hybrid Sync (`Off`/`Wi-Fi`/`Drive`/`Hybrid`)** | **Fixed** (`MySpaceWifiSyncModule.lanPostJson`, queued `myspace://pair`, split cursors, honest errors) | **Fixed** (boot identity, RPC commit-before-200, >200-op paging, NIC filter, port `48930`, unified revocation, Sync Now) | **Complete** (HLC serialized queue + Drive delta sync) | Passed 12/12 Jest suites + live Electron QR capture |
