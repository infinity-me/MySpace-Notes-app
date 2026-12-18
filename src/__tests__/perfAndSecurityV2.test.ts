import { performance } from 'perf_hooks';
import { compareHlc } from '../sync/hlc';
import {
  createDeviceIdentitySecrets,
  createPairingQrSession,
  decodePairingQrUri,
  decryptSyncPayload,
  encodePairingQrUri,
  encryptSyncPayload,
  generateAccountSyncKey,
  signDeviceMessage,
  unwrapAccountSyncKeyWithPassphrase,
  verifyDeviceMessage,
  wrapAccountSyncKeyWithPassphrase,
} from '../sync/deviceIdentity';
import { doesDeleteWinConflict, mergeRichDocuments } from '../sync/conflictResolver';
import {
  applyIncomingSyncBatch,
  listOpsSince,
  recordSyncOperation,
  SqlDbAdapter,
  SyncOperation,
} from '../sync/opLog';
import { syncWithPairedWifiPeer } from '../sync/wifiSync';
import { buildSanitizedWidgetSnapshot } from '../services/widgets';
import { mapAppError } from '../utils/errors';
import { createBlock, createEmptyDocument, documentToPlainText } from '../utils/richText';
import { NoteListItem, PriorityLevel } from '../types/models';

jest.mock('../db/notesRepo', () => ({
  queryNoteListItems: jest.fn(),
}));
jest.mock('../db/checklistsRepo', () => ({
  listChecklists: jest.fn(async () => []),
  toggleChecklistItem: jest.fn(async () => {}),
}));
jest.mock('../db/stickiesRepo', () => ({
  listStickyNotes: jest.fn(async () => []),
}));
jest.mock('../db/calendarRepo', () => ({
  getUpcomingEvents: jest.fn(async () => []),
}));
jest.mock('../db/linksRepo', () => ({
  listSavedLinks: jest.fn(async () => []),
}));
jest.mock('../db/settingsRepo', () => ({
  loadWidgetConfigs: jest.fn(async () => [
    { kind: 'pinned_note', showPreview: true },
  ]),
}));

const { queryNoteListItems } = require('../db/notesRepo') as {
  queryNoteListItems: jest.Mock;
};
const { listSavedLinks } = require('../db/linksRepo') as {
  listSavedLinks: jest.Mock;
};

function createLocalSyncAdapter(): {
  db: SqlDbAdapter;
  notes: Map<string, Record<string, unknown>>;
  ops: Map<string, Record<string, unknown>>;
  tombstones: Map<string, Record<string, unknown>>;
  cursors: Map<string, string>;
} {
  const notes = new Map<string, Record<string, unknown>>();
  const ops = new Map<string, Record<string, unknown>>();
  const tombstones = new Map<string, Record<string, unknown>>();
  const cursors = new Map<string, string>();

  const db: SqlDbAdapter = {
    async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
      const s = sql.trim();
      if (s.startsWith('SELECT last_hlc FROM sync_cursors')) {
        const val = cursors.get(String(params[0]));
        return val ? ({ last_hlc: val } as T) : null;
      }
      if (s.startsWith('SELECT op_id FROM sync_ops WHERE op_id =')) {
        const id = String(params[0]);
        return ops.has(id) ? ({ op_id: id } as T) : null;
      }
      if (s.startsWith('SELECT hlc FROM sync_tombstones WHERE entity_key =')) {
        const row = tombstones.get(String(params[0]));
        return row ? ({ hlc: row.hlc } as T) : null;
      }
      if (s.startsWith('SELECT * FROM notes WHERE id =')) {
        const row = notes.get(String(params[0]));
        return (row as T) ?? null;
      }
      return null;
    },
    async getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]> {
      if (sql.includes('FROM sync_ops')) {
        const since = sql.includes('hlc > ?') ? String(params[0]) : '';
        return Array.from(ops.values())
          .filter((o) => !since || String(o.hlc) > since)
          .sort((a, b) => compareHlc(String(a.hlc), String(b.hlc))) as T[];
      }
      return [];
    },
    async runAsync(sql: string, ...params: unknown[]): Promise<unknown> {
      if (sql.includes('INSERT OR REPLACE INTO sync_cursors')) {
        cursors.set(String(params[0]), String(params[1]));
      } else if (sql.includes('INSERT OR IGNORE INTO sync_ops')) {
        const opId = String(params[0]);
        if (!ops.has(opId)) {
          ops.set(opId, {
            op_id: opId,
            entity_type: params[1],
            entity_id: params[2],
            op_type: params[3],
            device_id: params[4],
            hlc: params[5],
            revision: params[6],
            payload_json: params[7],
            schema_version: params[8],
            created_at: params[9],
            synced_drive: params[10] ?? 0,
          });
        }
      } else if (sql.includes('INSERT OR REPLACE INTO notes')) {
        notes.set(String(params[0]), {
          id: params[0],
          title: params[1],
          excerpt: params[2],
          plain_text: params[3],
          document_json: params[4],
          kind: params[5],
          folder_id: params[6],
          category_id: params[7],
          color_hex: params[8],
          is_pinned: params[9],
          is_favourite: params[10],
          is_archived: params[11],
          is_locked: params[12],
          is_hidden: params[13],
          is_deleted: params[14],
          deleted_at: params[15],
          priority: params[16],
          sort_order: params[17],
          revision: params[18],
          created_at: params[19],
          updated_at: params[20],
        });
      } else if (sql.includes('INSERT OR REPLACE INTO sync_tombstones')) {
        tombstones.set(String(params[0]), {
          entity_key: params[0],
          hlc: params[3],
        });
      }
      return {};
    },
    async withTransactionAsync(task: () => Promise<void>): Promise<void> {
      await task();
    },
  };

  return { db, notes, ops, tombstones, cursors };
}

describe('MySpace V2 Phase 7 — Scale Performance & Security Audit', () => {
  test('benchmarks 10,000-note filtering & multi-mode sorting within tight latency budget', () => {
    const priorities: PriorityLevel[] = ['urgent', 'high', 'medium', 'low'];
    const notes: NoteListItem[] = new Array(10_000);
    const baseTime = 1_760_000_000_000;

    for (let i = 0; i < 10_000; i++) {
      notes[i] = {
        id: `n_${i}`,
        title: i % 25 === 0 ? `Travel Plan Project #${i}` : `Daily Entry ${i}`,
        excerpt: `Reflective note summary item ${i} offline-first indexing test`,
        kind: i % 7 === 0 ? 'journal' : 'note',
        folderId: `fld_${i % 12}`,
        categoryId: null,
        colorHex: null,
        isPinned: i % 40 === 0,
        isFavourite: i % 15 === 0,
        isArchived: i % 50 === 0,
        isLocked: i % 100 === 0,
        isHidden: i % 99 === 0,
        isDeleted: false,
        deletedAt: null,
        previewOverride: null,
        layoutOverride: null,
        appearance: { backgroundType: 'default' },
        mood: null,
        eventDate: null,
        locationName: null,
        memoryType: null,
        journalPeriod: null,
        checklistDone: 0,
        checklistTotal: 0,
        attachmentCount: i % 8 === 0 ? 1 : 0,
        coverThumbnailUri: null,
        hasAudio: false,
        hasPdf: false,
        hasLinks: i % 6 === 0,
        isShared: false,
        wordCount: 42 + (i % 120),
        isSample: false,
        sortOrder: i,
        priority: priorities[i % 4],
        lastAccessedAt: baseTime + i * 1000,
        revision: 1,
        reminderAt: null,
        notificationId: null,
        tags: [],
        createdAt: baseTime + i * 100,
        updatedAt: baseTime + (10_000 - i) * 100,
      };
    }

    const t0 = performance.now();
    const visibleMatches = notes.filter(
      (n) =>
        !n.isDeleted &&
        !n.isArchived &&
        !n.isHidden &&
        !n.isLocked &&
        n.title.toLowerCase().includes('travel plan'),
    );
    const tFilter = performance.now() - t0;

    const tSortStart = performance.now();
    const byCreated = [...notes].sort((a, b) => b.createdAt - a.createdAt);
    const byTitle = [...notes].sort((a, b) => a.title.localeCompare(b.title));
    const tSort = performance.now() - tSortStart;

    const heapMb = Math.round((process.memoryUsage().heapUsed / (1024 * 1024)) * 10) / 10;
    // eslint-disable-next-line no-console
    console.log(
      `[PerfBenchmark] 10k_notes filter=${tFilter.toFixed(2)}ms sort_2x=${tSort.toFixed(2)}ms heap=${heapMb}MB`,
    );

    expect(visibleMatches.length).toBe(198);
    expect(visibleMatches.some((n) => n.isHidden || n.isLocked)).toBe(false);
    expect(byCreated[0].createdAt).toBeGreaterThanOrEqual(byCreated[9999].createdAt);
    expect(byTitle[0].title.localeCompare(byTitle[9999].title)).toBeLessThanOrEqual(0);
    expect(tFilter).toBeLessThan(150);
    expect(tSort).toBeLessThan(500);
  });

  test('benchmarks 3,000 checklist items search & completion sorting', () => {
    const lists = Array.from({ length: 150 }, (_, lIdx) => ({
      id: `cl_${lIdx}`,
      title: `Checklist ${lIdx}`,
      items: Array.from({ length: 20 }, (__, itIdx) => ({
        id: `it_${lIdx}_${itIdx}`,
        text: itIdx === 5 && lIdx % 10 === 0 ? 'Passport Renewal' : `Task ${lIdx}-${itIdx}`,
        completed: itIdx % 3 === 0,
      })),
    }));

    const t0 = performance.now();
    const matched = lists.filter(
      (l) =>
        l.title.toLowerCase().includes('passport') ||
        l.items.some((i) => i.text.toLowerCase().includes('passport')),
    );
    const sorted = [...lists].sort((a, b) => {
      const pctA = a.items.filter((i) => i.completed).length / a.items.length;
      const pctB = b.items.filter((i) => i.completed).length / b.items.length;
      return pctB - pctA;
    });
    const elapsed = performance.now() - t0;

    // eslint-disable-next-line no-console
    console.log(`[PerfBenchmark] 3k_checklist_items filter+sort=${elapsed.toFixed(2)}ms`);

    expect(matched.length).toBe(15);
    expect(sorted.length).toBe(150);
    expect(elapsed).toBeLessThan(100);
  });

  test('benchmarks 500 incremental encrypted sync ops and enforces hybrid deduplication', async () => {
    const source = createLocalSyncAdapter();
    const replica = createLocalSyncAdapter();
    const key = generateAccountSyncKey();

    const tStart = performance.now();
    for (let i = 0; i < 500; i++) {
      await recordSyncOperation(source.db, {
        deviceId: 'dev_mobile',
        entityType: 'note',
        entityId: `sync_note_${i}`,
        opType: 'upsert',
        revision: 1,
        payload: {
          title: `Confidential Note #${i}`,
          plainText: `Private thoughts entry ${i}`,
          documentJson: JSON.stringify(createEmptyDocument()),
          createdAt: 1_760_000_000_000 + i,
          updatedAt: 1_760_000_000_000 + i,
        },
      });
    }

    const outgoing = await listOpsSince(source.db, null, 600);
    const envelope = encryptSyncPayload(JSON.stringify({ ops: outgoing }), key);

    // Zero plaintext leakage in encrypted envelope
    expect(envelope.startsWith('ms2.')).toBe(true);
    expect(envelope).not.toContain('Confidential Note');
    expect(envelope).not.toContain('Private thoughts');

    const decoded = JSON.parse(decryptSyncPayload(envelope, key)) as { ops: SyncOperation[] };
    const firstPass = await applyIncomingSyncBatch(replica.db, decoded.ops, 'dev_desktop');
    // Hybrid replay protection: second pass arriving via Drive must apply 0 duplicates
    const secondPass = await applyIncomingSyncBatch(replica.db, decoded.ops, 'dev_desktop');
    const totalMs = performance.now() - tStart;

    // eslint-disable-next-line no-console
    console.log(`[PerfBenchmark] 500_ops_encrypted_roundtrip=${totalMs.toFixed(2)}ms`);

    expect(firstPass.appliedCount).toBe(500);
    expect(firstPass.skippedDuplicates).toBe(0);
    expect(secondPass.appliedCount).toBe(0);
    expect(secondPass.skippedDuplicates).toBe(500);
    expect(replica.notes.size).toBe(500);
  });

  test('enforces cryptographic pairing expiry, revoked peer rejection & recovery passphrase security', async () => {
    const desktopId = createDeviceIdentitySecrets('Desktop Main', 'windows');
    const mobileId = createDeviceIdentitySecrets('Android Phone', 'android');

    // Expired pairing URI rejected
    const expiredSession = createPairingQrSession(desktopId, '192.168.1.50', 48929, -5_000);
    const expiredUri = encodePairingQrUri(expiredSession);
    const decoded = decodePairingQrUri(expiredUri);
    expect(decoded.ok).toBe(false);

    // Forged Ed25519 signature rejected
    const validSig = signDeviceMessage('pair-challenge-1', mobileId.ed25519SecretB64);
    expect(verifyDeviceMessage('pair-challenge-1', validSig, mobileId.ed25519PublicB64)).toBe(true);
    expect(verifyDeviceMessage('tampered-challenge', validSig, mobileId.ed25519PublicB64)).toBe(false);

    // Revoked device rejected without any network call
    const revokedRes = await syncWithPairedWifiPeer({
      deviceId: desktopId.deviceId,
      name: desktopId.deviceName,
      platform: 'windows',
      publicKeyB64: desktopId.ed25519PublicB64,
      x25519PubB64: desktopId.x25519PublicB64,
      verifyCode: '123 456',
      host: '192.168.1.50',
      port: 48929,
      lastSyncAt: null,
      trusted: false,
      revokedAt: Date.now(),
      createdAt: Date.now() - 10_000,
    });
    expect(revokedRes.ok).toBe(false);
    expect(revokedRes.pushedOps).toBe(0);

    // Wrong key & wrong recovery passphrase cannot unwrap sync key
    const syncKey = generateAccountSyncKey();
    const wrongKey = generateAccountSyncKey();
    const cipher = encryptSyncPayload('{"secret":"note"}', syncKey);
    expect(() => decryptSyncPayload(cipher, wrongKey)).toThrow();

    const wrapped = await wrapAccountSyncKeyWithPassphrase(syncKey, 'correct-horse-battery');
    await expect(
      unwrapAccountSyncKeyWithPassphrase(wrapped, 'wrong-passphrase'),
    ).rejects.toThrow();
    const unwrapped = await unwrapAccountSyncKeyWithPassphrase(wrapped, 'correct-horse-battery');
    expect(Buffer.from(unwrapped)).toEqual(Buffer.from(syncKey));
  });

  test('redacts locked & hidden content from widgets and removes technical jargon from errors', async () => {
    queryNoteListItems.mockResolvedValue([
      {
        id: 'secret_pinned',
        title: 'Bank PIN Details',
        excerpt: 'Do not leak this to launcher widget',
        isLocked: true,
        isHidden: true,
        isArchived: false,
        isDeleted: false,
        colorHex: '#B57424',
        updatedAt: Date.now(),
      },
      {
        id: 'public_note',
        title: 'Grocery List',
        excerpt: 'Milk and Tea',
        isLocked: false,
        isHidden: false,
        isArchived: false,
        isDeleted: false,
        colorHex: null,
        updatedAt: Date.now(),
      },
    ]);
    listSavedLinks.mockResolvedValue([
      {
        id: 'lnk_hidden',
        title: 'Private Portal',
        domain: 'internal.local',
        url: 'https://internal.local',
        isLocked: false,
        isHidden: true,
        isArchived: false,
        isDeleted: false,
      },
    ]);

    const snap = await buildSanitizedWidgetSnapshot();
    expect(snap.pinnedNote?.isProtected).toBe(true);
    expect(snap.pinnedNote?.title).toBe('Protected Note');
    expect(snap.pinnedNote?.excerpt).not.toContain('Do not leak');
    expect(snap.recentNotes.map((n) => n.id)).toEqual(['public_note']);
    expect(snap.savedLinks).toHaveLength(0);

    // Non-technical UI error guarantees
    const rawErrors = [
      'SQLITE_CONSTRAINT: FOREIGN KEY constraint failed (code 787)',
      'Unexpected token < in JSON at position 0',
      'Invalid database schema migration v6 at Database.tsx:412',
      'TypeError: Cannot read properties of null reference',
    ];
    for (const raw of rawErrors) {
      const friendly = mapAppError(new Error(raw));
      const combined = `${friendly.title} ${friendly.message}`.toLowerCase();
      expect(combined).not.toMatch(/\b(sqlite|sql|foreign key|schema|migration|json|stack)\b/);
    }
  });

  test('preserves both conflicting offline edits without silent data loss & honors tombstones', () => {
    const sharedBlock = createBlock('paragraph', 'Shared opening paragraph');
    const localDoc = {
      id: 'doc_1',
      version: 1 as const,
      blocks: [sharedBlock, createBlock('paragraph', 'Mobile offline edit paragraph')],
      createdAt: 1000,
      updatedAt: 2000,
    };
    const remoteDoc = {
      id: 'doc_1',
      version: 1 as const,
      blocks: [
        { ...sharedBlock },
        createBlock('paragraph', 'Desktop concurrent edit paragraph'),
      ],
      createdAt: 1000,
      updatedAt: 2005,
    };

    const merged = mergeRichDocuments(
      localDoc,
      remoteDoc,
      '0000000002000-0001-mob',
      '0000000002005-0001-desk',
    );
    const mergedText = documentToPlainText(merged.merged);
    expect(mergedText).toContain('Mobile offline edit');
    expect(mergedText).toContain('Desktop concurrent edit');

    // Same-block conflict preserves alternate draft instead of discarding it silently
    const sameBlockLocal = {
      ...localDoc,
      blocks: [{ ...sharedBlock, spans: [{ text: 'Edited paragraph A' }] }],
    };
    const sameBlockRemote = {
      ...remoteDoc,
      blocks: [{ ...sharedBlock, spans: [{ text: 'Edited paragraph B' }] }],
    };
    const conflictRes = mergeRichDocuments(
      sameBlockLocal,
      sameBlockRemote,
      '0000000002000-0001-mob',
      '0000000002005-0001-desk',
    );
    expect(conflictRes.hasConflict).toBe(true);
    expect(documentToPlainText(conflictRes.preservedAlternateDoc!)).toContain('Edited paragraph A');

    // Older upsert after delete tombstone is blocked cleanly
    expect(
      doesDeleteWinConflict({
        tombstoneHlc: '0000000003000-0000-a',
        candidateOpHlc: '0000000002000-0000-b',
        opType: 'upsert',
      }),
    ).toBe(true);
    // Newer restore after older delete tombstone wins cleanly
    expect(
      doesDeleteWinConflict({
        tombstoneHlc: '0000000002000-0000-b',
        candidateOpHlc: '0000000003000-0000-a',
        opType: 'restore',
      }),
    ).toBe(false);
  });
});
