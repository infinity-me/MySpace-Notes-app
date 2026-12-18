import { compareHlc, receiveHlc, tickHlc } from '../sync/hlc';
import {
  computeSasVerifyCode,
  createDeviceIdentitySecrets,
  createPairingQrSession,
  decodePairingQrUri,
  decryptSyncPayload,
  deriveTransportAesKey,
  encodePairingQrUri,
  encryptSyncPayload,
  signDeviceMessage,
  unwrapAccountSyncKeyWithPassphrase,
  verifyDeviceMessage,
  wrapAccountSyncKeyWithPassphrase,
} from '../sync/deviceIdentity';
import {
  doesDeleteWinConflict,
  mergeChecklistItems,
  mergeFieldMaps,
  mergeRichDocuments,
} from '../sync/conflictResolver';
import {
  applyIncomingSyncBatch,
  listOpsSince,
  recordSyncOperation,
  SqlDbAdapter,
} from '../sync/opLog';
import { createBlock, createEmptyDocument } from '../utils/richText';

function createInMemorySyncAdapter(): {
  db: SqlDbAdapter;
  notes: Map<string, Record<string, unknown>>;
  revisions: Array<Record<string, unknown>>;
  ops: Map<string, Record<string, unknown>>;
  tombstones: Map<string, Record<string, unknown>>;
  cursors: Map<string, string>;
} {
  const notes = new Map<string, Record<string, unknown>>();
  const revisions: Array<Record<string, unknown>> = [];
  const ops = new Map<string, Record<string, unknown>>();
  const tombstones = new Map<string, Record<string, unknown>>();
  const cursors = new Map<string, string>();

  const db: SqlDbAdapter = {
    async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
      const s = sql.trim();
      if (s.startsWith('SELECT last_hlc FROM sync_cursors')) {
        const key = String(params[0]);
        const val = cursors.get(key);
        return val ? ({ last_hlc: val } as T) : null;
      }
      if (s.startsWith('SELECT op_id FROM sync_ops WHERE op_id =')) {
        const id = String(params[0]);
        return ops.has(id) ? ({ op_id: id } as T) : null;
      }
      if (s.startsWith('SELECT hlc FROM sync_tombstones WHERE entity_key =')) {
        const key = String(params[0]);
        const row = tombstones.get(key);
        return row ? ({ hlc: row.hlc } as T) : null;
      }
      if (s.startsWith('SELECT * FROM notes WHERE id =')) {
        const id = String(params[0]);
        const row = notes.get(id);
        return (row as T) ?? null;
      }
      if (s.startsWith('SELECT COUNT(*) as cnt FROM sync_ops')) {
        return { cnt: Array.from(ops.values()).filter((o) => o.synced_drive === 0).length } as T;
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
            synced_drive: sql.includes(', 1)') ? 1 : 0,
          });
        }
      } else if (sql.includes('INSERT OR REPLACE INTO sync_tombstones')) {
        tombstones.set(String(params[0]), {
          entity_key: params[0],
          entity_type: params[1],
          entity_id: params[2],
          deleted_at: params[3],
          hlc: params[4],
          device_id: params[5],
        });
      } else if (sql.includes('DELETE FROM sync_tombstones')) {
        tombstones.delete(String(params[0]));
      } else if (sql.includes('INSERT OR REPLACE INTO notes')) {
        notes.set(String(params[0]), {
          id: params[0],
          kind: params[1],
          title: params[2],
          excerpt: params[3],
          document_json: params[4],
          plain_text: params[5],
          word_count: params[6],
          folder_id: params[7],
          category_id: params[8],
          is_pinned: params[9],
          is_favourite: params[10],
          is_archived: params[11],
          is_hidden: params[12],
          is_locked: params[13],
          is_deleted: params[14],
          priority: params[29],
          sort_order: params[30],
          updated_at: params[34],
        });
      } else if (sql.startsWith('UPDATE notes SET is_deleted = 1')) {
        const id = String(params[2]);
        const n = notes.get(id);
        if (n) {
          n.is_deleted = 1;
          n.deleted_at = params[0];
        }
      } else if (sql.startsWith('UPDATE notes SET')) {
        const id = String(params[13]);
        const n = notes.get(id);
        if (n) {
          n.title = params[0];
          n.document_json = params[1];
          n.folder_id = params[2];
          n.is_pinned = params[4];
          n.updated_at = params[12];
        }
      } else if (sql.includes('INSERT INTO note_revisions')) {
        revisions.push({
          id: params[0],
          note_id: params[1],
          title: params[2],
          document_json: params[3],
        });
      }
      return {};
    },
    async withTransactionAsync(task: () => Promise<void>): Promise<void> {
      await task();
    },
  };

  return { db, notes, revisions, ops, tombstones, cursors };
}

describe('Phase 4 Sync Engine — HLC, Crypto Pairing, Conflicts & Deduplication', () => {
  it('advances Hybrid Logical Clock monotonically even when remote clock is ahead', () => {
    const h1 = tickHlc(null, 'mobile_1', 1000);
    const futureRemote = tickHlc(null, 'desktop_1', 9000);
    const h2 = receiveHlc(h1, futureRemote, 'mobile_1', 1100);
    expect(compareHlc(h1, h2)).toBeLessThan(0);
    expect(compareHlc(futureRemote, h2)).toBeLessThan(0);
  });

  it('establishes mutual Ed25519 + X25519 encrypted channel & rejects expired QR pairing', async () => {
    const desktop = createDeviceIdentitySecrets('Desktop PC', 'windows');
    const mobile = createDeviceIdentitySecrets('Phone', 'android');

    const session = createPairingQrSession(desktop, '192.168.1.40', 48921, 60_000);
    const uri = encodePairingQrUri(session);
    const decoded = decodePairingQrUri(uri);
    expect(decoded.ok).toBe(true);

    // Reject expired QR session
    const expired = decodePairingQrUri(uri, Date.now() + 120_000);
    expect(expired.ok).toBe(false);

    // Identical SAS verification code on both peers
    const codeOnDesktop = computeSasVerifyCode(
      desktop.ed25519PublicB64,
      mobile.ed25519PublicB64,
      session.challenge,
    );
    const codeOnMobile = computeSasVerifyCode(
      mobile.ed25519PublicB64,
      desktop.ed25519PublicB64,
      session.challenge,
    );
    expect(codeOnDesktop).toBe(codeOnMobile);

    // Ed25519 signature verification
    const sig = signDeviceMessage(session.challenge, mobile.ed25519SecretB64);
    expect(verifyDeviceMessage(session.challenge, sig, mobile.ed25519PublicB64)).toBe(true);
    expect(verifyDeviceMessage(session.challenge, sig, desktop.ed25519PublicB64)).toBe(false);

    // Symmetric ECDH AES-GCM encrypted payload
    const kDesktop = deriveTransportAesKey(
      desktop.x25519SecretB64,
      mobile.x25519PublicB64,
      session.challenge,
    );
    const kMobile = deriveTransportAesKey(
      mobile.x25519SecretB64,
      desktop.x25519PublicB64,
      session.challenge,
    );
    const sealed = encryptSyncPayload('{"note":"Secret"}', kDesktop);
    expect(sealed).not.toContain('Secret');
    expect(decryptSyncPayload(sealed, kMobile)).toBe('{"note":"Secret"}');

    // Passphrase key wrapping for Google Drive recovery
    const keyWrapped = await wrapAccountSyncKeyWithPassphrase(kDesktop, 'StrongRecovery#99');
    const unwrapped = await unwrapAccountSyncKeyWithPassphrase(keyWrapped, 'StrongRecovery#99');
    expect(Array.from(unwrapped)).toEqual(Array.from(kDesktop));
  });

  it('merges non-conflicting fields and blocks, and preserves alternate draft on same-block conflicts', () => {
    const mergedFields = mergeFieldMaps({
      localFields: { title: 'Draft Title', isPinned: true },
      localFieldClocks: { title: '0000000002000-0000-mob', isPinned: '0000000005000-0000-mob' },
      remoteFields: { title: 'Renamed On PC', isPinned: false },
      remoteFieldClocks: { title: '0000000006000-0000-pc', isPinned: '0000000001000-0000-pc' },
      remoteHlc: '0000000006000-0000-pc',
    });
    expect(mergedFields.merged.title).toBe('Renamed On PC');
    expect(mergedFields.merged.isPinned).toBe(true);

    const b1 = createBlock('paragraph', 'Mobile edited paragraph');
    const b1Remote = { ...b1, spans: [{ text: 'Desktop edited paragraph' }] };
    const b2Remote = createBlock('paragraph', 'New desktop footer block');
    const docLocal = { ...createEmptyDocument(), blocks: [b1] };
    const docRemote = { ...createEmptyDocument(), blocks: [b1Remote, b2Remote] };

    const docMerge = mergeRichDocuments(
      docLocal,
      docRemote,
      '0000000002000-0000-mob',
      '0000000006000-0000-pc',
    );
    expect(docMerge.hasConflict).toBe(true);
    expect(docMerge.preservedAlternateDoc).toBeDefined();
    expect(docMerge.merged.blocks.length).toBe(2);
  });

  it('merges checklist items by stable ID and resolves delete-vs-edit tombstones safely', () => {
    const items = mergeChecklistItems(
      [
        {
          id: 'i1',
          listId: 'l1',
          section: 'General',
          text: 'Milk',
          description: '',
          completed: true,
          priority: 'medium',
          colorHex: null,
          dueDate: null,
          reminderAt: null,
          sortOrder: 0,
          createdAt: 100,
        },
      ],
      [
        {
          id: 'i1',
          listId: 'l1',
          section: 'General',
          text: 'Milk',
          description: '',
          completed: true,
          priority: 'medium',
          colorHex: null,
          dueDate: null,
          reminderAt: null,
          sortOrder: 0,
          createdAt: 100,
        },
        {
          id: 'i2',
          listId: 'l1',
          section: 'General',
          text: 'Bread',
          description: '',
          completed: false,
          priority: 'high',
          colorHex: null,
          dueDate: null,
          reminderAt: null,
          sortOrder: 1,
          createdAt: 200,
        },
      ],
      '0000000002000-0000-mob',
      '0000000003000-0000-pc',
    );
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.id === 'i1')?.completed).toBe(true);

    expect(
      doesDeleteWinConflict({
        tombstoneHlc: '0000000005000-0000-pc',
        candidateOpHlc: '0000000002000-0000-mob',
        opType: 'upsert',
      }),
    ).toBe(true);
  });

  it('deduplicates operations received over Wi-Fi and later re-received from Google Drive', async () => {
    const peerA = createInMemorySyncAdapter();
    const peerB = createInMemorySyncAdapter();

    const op = await recordSyncOperation(peerA.db, {
      entityType: 'note',
      entityId: 'note_sync_1',
      opType: 'upsert',
      deviceId: 'dev_mobile',
      payload: {
        kind: 'note',
        title: 'Offline Note From Phone',
        documentJson: JSON.stringify({
          version: 1,
          blocks: [createBlock('paragraph', 'Hello desktop!')],
        }),
        updatedAt: Date.now(),
      },
    });

    const outgoing = await listOpsSince(peerA.db, null);
    expect(outgoing).toHaveLength(1);

    // 1st arrival over LAN Wi-Fi
    const resWifi = await applyIncomingSyncBatch(peerB.db, [op], 'dev_desktop');
    expect(resWifi.appliedCount).toBe(1);
    expect(resWifi.skippedDuplicates).toBe(0);
    expect(peerB.notes.get('note_sync_1')?.title).toBe('Offline Note From Phone');

    // 2nd arrival later over Google Drive (must be cleanly deduplicated)
    const resDrive = await applyIncomingSyncBatch(peerB.db, [op], 'dev_desktop');
    expect(resDrive.appliedCount).toBe(0);
    expect(resDrive.skippedDuplicates).toBe(1);
  });
});
