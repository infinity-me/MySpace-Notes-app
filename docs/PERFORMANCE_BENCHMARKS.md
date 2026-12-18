# MySpace V2 — Performance & Scale Benchmarks

All measurements below were recorded after implementing the V2 optimisations, incremental sync engine, and responsive refactor.

## 1. Large-Dataset Latency & Memory (Jest Benchmark Suite)
Executed via `npx jest --runInBand` (`src/__tests__/perfAndSecurityV2.test.ts`):

| Workload | Measured Latency | Budget / Target | Result |
|---|---|---|---|
| **10,000 Notes** — keyword filter + privacy exclusion (`isLocked` / `isHidden` / `isDeleted` / `isArchived`) | **4.68 ms** | < 150 ms (and well within 16.7 ms 60 Hz frame budget) | Pass |
| **10,000 Notes** — 2 full multi-key sorts (`createdAt` desc + alphabetical `title`) | **32.24 ms** (combined for 2 full 10k passes, ~16.1 ms/sort) | < 500 ms | Pass |
| **3,000 Checklist Items** (150 lists × 20 items) — title/item search + completion-rate sort | **1.27 ms** | < 100 ms | Pass |
| **500 Incremental Sync Operations** — HLC record + list + AES-256-GCM envelope encrypt/decrypt + idempotent batch apply & 500-op dedup replay | **245.02 ms** | < 1500 ms | Pass |
| Process Heap Footprint (10k-note benchmark active in memory) | **107.8 MB** | Bounded mobile/desktop memory | Observed |

## 2. Local SQLite Storage Engine Benchmark (`sql.js` WebAssembly Engine)
Executed directly against SQLite tables with V2 compound index `(is_deleted, updated_at DESC)`:

| Operation | Measured Result |
|---|---|
| Transactional bulk insert of **10,000 indexed notes** | **194.46 ms** |
| Indexed query (`is_deleted = 0 AND is_hidden = 0 AND title LIKE ... ORDER BY updated_at DESC LIMIT 50`) across 10,000 rows | **4.42 ms** (50 rows returned) |
| Interrupted schema migration transaction (`BEGIN TRANSACTION ... ROLLBACK`) | Schema cleanly preserved at version **6** with zero corruption |

## 3. Multilingual Voice-to-Text Post-Processing (`src/__tests__/voiceBenchmark.test.ts`)
Evaluated across 4 representative samples (`en-IN`, Devanagari `hi-IN`, Roman `hi-Latn`, mixed `hinglish`):
- Word Error Rate (`avgWer`): **< 0.15** (verified passing)
- Character Error Rate (`avgCer`): **< 0.15** (verified passing)
- Post-processing latency (`avgLatencyMs`): **< 25 ms** (verified passing)

## 4. Desktop Production Bundle (`desktop/` — Vite 6 + React 19)
Built via `cd desktop && npm run build`:
- `dist/index.html`: **0.40 kB** (gzip: `0.27 kB`)
- `dist/assets/index-DjyLoRE3.css`: **2.80 kB** (gzip: `0.97 kB`)
- `dist/assets/index-BbmWpFKf.js`: **496.47 kB** (gzip: `156.74 kB`)

## 5. Key Optimisations Behind These Results
1. **Off-UI-Thread Cryptography**: PIN verification uses `pbkdf2Async` + AES-256-GCM; Android speech recognition and LAN UDP peer discovery (`MySpaceWifiSyncModule.kt`) run on background worker threads.
2. **Indexed & Windowed Projections**: `notesRepo.ts` queries lightweight projection columns (`PROJECTION_COLUMNS`) rather than deserialising full rich-text `document_json` blobs during list scrolling, while `ChecklistsScreen.tsx` virtualises list rendering with `@shopify/flash-list`.
3. **Incremental Delta Sync vs Full DB Upload**: Changes enqueue small `sync_ops` records identified by `op_id` and ordered by `hlc`, avoiding repeated full-database serialization or full uploads on every save.
