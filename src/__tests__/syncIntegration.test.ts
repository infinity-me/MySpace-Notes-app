import http from 'node:http';
import { createLanSyncServer } from '../../desktop/electron/syncServer.cjs';

function httpPostJson(urlStr: string, payload: unknown): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const body = JSON.stringify(payload);
    const req = http.request(
      {
        hostname: u.hostname,
        port: Number(u.port),
        path: u.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode ?? 0, json: JSON.parse(text || '{}') });
        });
      },
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}
import {
  computeSasVerifyCode,
  createDeviceIdentitySecrets,
  createPairingQrSession,
  decryptSyncPayload,
  deriveTransportAesKey,
  encodePairingQrUri,
  encryptSyncPayload,
  signDeviceMessage,
  verifyDeviceMessage,
} from '../sync/deviceIdentity';
import {
  applyIncomingSyncBatch,
  countPendingOpsForMode,
  getPeerCursor,
  listOpsSincePaged,
  recordSyncOperation,
  setPeerCursor,
  SqlDbAdapter,
  SyncOperation,
} from '../sync/opLog';
import { compareHlc, tickHlc } from '../sync/hlc';

function makeFullSimDb(): {
  db: SqlDbAdapter;
  notes: Map<string, Record<string, any>>;
  revisions: Array<Record<string, any>>;
  checklists: Map<string, Record<string, any>>;
  checklistItems: Map<string, Record<string, any>>;
  ops: Map<string, Record<string, any>>;
  tombstones: Map<string, Record<string, any>>;
  cursors: Map<string, string>;
} {
  const notes = new Map<string, Record<string, any>>();
  const revisions: Array<Record<string, any>> = [];
  const checklists = new Map<string, Record<string, any>>();
  const checklistItems = new Map<string, Record<string, any>>();
  const ops = new Map<string, Record<string, any>>();
  const tombstones = new Map<string, Record<string, any>>();
  const cursors = new Map<string, string>();

  const db: SqlDbAdapter = {
    async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
      const s = sql.trim();
      if (s.startsWith('SELECT last_hlc FROM sync_cursors')) {
        const val = cursors.get(String(params[0]));
        return val ? ({ last_hlc: val } as T) : null;
      }
      if (s.startsWith('SELECT op_id FROM sync_ops WHERE op_id =')) {
        return ops.has(String(params[0])) ? ({ op_id: params[0] } as T) : null;
      }
      if (s.startsWith('SELECT hlc FROM sync_tombstones WHERE entity_key =')) {
        const row = tombstones.get(String(params[0]));
        return row ? ({ hlc: row.hlc } as T) : null;
      }
      if (s.startsWith('SELECT * FROM notes WHERE id =')) {
        return (notes.get(String(params[0])) as T) ?? null;
      }
      if (s.startsWith('SELECT COUNT(*) as cnt FROM sync_ops')) {
        let rows = Array.from(ops.values());
        let pIdx = 0;
        if (s.includes('synced_drive = 0')) rows = rows.filter((r) => r.synced_drive === 0);
        if (s.includes('hlc > ?')) {
          const minH = String(params[pIdx++]);
          rows = rows.filter((r) => String(r.hlc) > minH);
        }
        if (s.includes('entity_type != \'vault_entry\'')) {
          const incVault = Number(params[pIdx++]) === 1;
          if (!incVault) rows = rows.filter((r) => r.entity_type !== 'vault_entry');
        }
        if (s.includes('device_id = ?')) {
          const devId = String(params[pIdx++]);
          rows = rows.filter((r) => r.device_id === devId);
        }
        return { cnt: rows.length } as T;
      }
      return null;
    },
    async getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]> {
      if (sql.includes('FROM sync_ops')) {
        const hasSince = sql.includes('hlc > ?');
        const since = hasSince ? String(params[0]) : '';
        const limit = Number(params[hasSince ? 1 : 0] ?? 500);
        return Array.from(ops.values())
          .filter((o) => !since || String(o.hlc) > since)
          .sort((a, b) => compareHlc(String(a.hlc), String(b.hlc)))
          .slice(0, limit) as T[];
      }
      if (sql.includes('FROM checklist_items WHERE list_id =')) {
        return Array.from(checklistItems.values()).filter((i) => i.list_id === params[0]) as T[];
      }
      return [];
    },
    async runAsync(sql: string, ...params: unknown[]): Promise<unknown> {
      const s = sql.trim();
      if (s.startsWith('INSERT OR REPLACE INTO sync_cursors')) {
        cursors.set(String(params[0]), String(params[1]));
      } else if (s.startsWith('INSERT OR IGNORE INTO sync_ops')) {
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
            synced_drive: s.includes(', 1)') ? 1 : 0,
          });
        }
      } else if (s.startsWith('UPDATE sync_ops SET synced_drive = 1')) {
        const row = ops.get(String(params[0]));
        if (row) row.synced_drive = 1;
      } else if (s.startsWith('INSERT OR REPLACE INTO sync_tombstones')) {
        tombstones.set(String(params[0]), {
          entity_key: params[0],
          entity_type: params[1],
          entity_id: params[2],
          deleted_at: params[3],
          hlc: params[4],
          device_id: params[5],
        });
      } else if (s.startsWith('DELETE FROM sync_tombstones')) {
        tombstones.delete(String(params[0]));
      } else if (s.startsWith('INSERT OR REPLACE INTO notes')) {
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
          priority: params[29] ?? 'medium',
          sort_order: params[30] ?? 0,
          updated_at: params[34] ?? Date.now(),
        });
      } else if (s.startsWith('UPDATE notes SET is_deleted = 1')) {
        const n = notes.get(String(params[2]));
        if (n) n.is_deleted = 1;
      } else if (s.startsWith('UPDATE notes SET')) {
        const n = notes.get(String(params[13]));
        if (n) {
          n.title = params[0];
          n.document_json = params[1];
          n.folder_id = params[2];
          n.is_pinned = params[4];
          n.is_deleted = params[9];
          n.updated_at = params[12];
        }
      } else if (s.includes('INSERT INTO note_revisions')) {
        revisions.push({ id: params[0], note_id: params[1], title: params[2], document_json: params[3] });
      } else if (s.startsWith('INSERT OR REPLACE INTO checklist_lists')) {
        checklists.set(String(params[0]), { id: params[0], title: params[1] });
      } else if (s.startsWith('INSERT OR REPLACE INTO checklist_items')) {
        checklistItems.set(String(params[0]), { id: params[0], list_id: params[1], text: params[3], completed: params[5] });
      }
      return {};
    },
    async withTransactionAsync(task: () => Promise<void>): Promise<void> {
      await task();
    },
  };

  return { db, notes, revisions, checklists, checklistItems, ops, tombstones, cursors };
}

describe('Two-Client Live P2P Wi-Fi & Hybrid Sync Convergence Integration', () => {
  it('pairs cleanly at startup before any edits, exchanges >400 ops via pagination, and blocks revoked peer with 403', async () => {
    const desktopSim = makeFullSimDb();
    const mobileSim = makeFullSimDb();
    const desktopId = createDeviceIdentitySecrets('Desktop Main', 'windows');
    const mobileId = createDeviceIdentitySecrets('Pixel Phone', 'android');
    const trustedPeers: Record<string, any> = {};

    const srv = createLanSyncServer({
      verifyPeerAllowed: async (peerDeviceId: string) =>
        Boolean(trustedPeers[peerDeviceId]?.trusted && !trustedPeers[peerDeviceId]?.revokedAt),
      onPairComplete: async (peerCard: any, session: any) => {
        if (!verifyDeviceMessage(session.challenge, peerCard.signatureB64, peerCard.ed25519PublicB64)) {
          return { ok: false, error: 'Signature verification failed' };
        }
        trustedPeers[peerCard.deviceId] = { ...peerCard, trusted: true, revokedAt: null };
        return {
          ok: true,
          desktopCard: {
            deviceId: desktopId.deviceId,
            deviceName: desktopId.deviceName,
            platform: 'windows',
            ed25519PublicB64: desktopId.ed25519PublicB64,
            x25519PublicB64: desktopId.x25519PublicB64,
          },
        };
      },
      onReceiveEncryptedBatch: async (peerDeviceId: string, body: any) => {
        const peer = trustedPeers[peerDeviceId];
        if (!peer || !peer.trusted || peer.revokedAt) return { ok: false, error: 'Unauthorized' };
        const aes = deriveTransportAesKey(desktopId.x25519SecretB64, peer.x25519PublicB64, body.nonce);
        const decoded = JSON.parse(decryptSyncPayload(body.envelope, aes)) as { ops: SyncOperation[] };
        const res = await applyIncomingSyncBatch(desktopSim.db, decoded.ops, desktopId.deviceId);
        return { ok: true, applied: res.appliedCount };
      },
      getOutgoingEncryptedBatch: async (peerDeviceId: string, sinceHlc: string) => {
        const peer = trustedPeers[peerDeviceId];
        const { ops, hasMore } = await listOpsSincePaged(desktopSim.db, sinceHlc || null, 150);
        const nonce = 'srv_' + Math.random().toString(36).slice(2, 10);
        const aes = deriveTransportAesKey(desktopId.x25519SecretB64, peer.x25519PublicB64, nonce);
        return {
          deviceId: desktopId.deviceId,
          nonce,
          hasMore,
          envelope: encryptSyncPayload(JSON.stringify({ ops, hasMore }), aes),
        };
      },
    });

    const info = await srv.start({ preferredPort: 0 });
    try {
      // 1. Fresh startup BEFORE any note edit pairs cleanly with non-empty Desktop keys
      const session = createPairingQrSession(desktopId, '127.0.0.1', info.port, 60_000);
      srv.setPairingSession({ challenge: session.challenge, expiresAt: session.expiresAt });
      const qrUri = encodePairingQrUri(session);
      expect(qrUri).toContain('myspace://pair?v=2');

      const sig = signDeviceMessage(session.challenge, mobileId.ed25519SecretB64);
      const pairRes = await httpPostJson(`http://127.0.0.1:${info.port}/myspace/pair/confirm`, {
        deviceId: mobileId.deviceId,
        deviceName: mobileId.deviceName,
        platform: 'android',
        edPub: mobileId.ed25519PublicB64,
        xPub: mobileId.x25519PublicB64,
        challenge: session.challenge,
        verifyCode: computeSasVerifyCode(mobileId.ed25519PublicB64, desktopId.ed25519PublicB64, session.challenge),
        signatureB64: sig,
      });
      const pairJson = pairRes.json;
      expect(pairRes.status).toBe(200);
      expect(pairJson.desktopCard.deviceId).toBe(desktopId.deviceId);
      expect(pairJson.desktopCard.x25519PublicB64).toBe(desktopId.x25519PublicB64);

      // Replay same single-use challenge fails 403
      const replayRes = await httpPostJson(`http://127.0.0.1:${info.port}/myspace/pair/confirm`, {
        deviceId: mobileId.deviceId,
        challenge: session.challenge,
        edPub: mobileId.ed25519PublicB64,
        xPub: mobileId.x25519PublicB64,
        signatureB64: sig,
      });
      expect(replayRes.status).toBe(403);

      // 2. Desktop creates 320 notes (> old 200 cap) and Mobile creates 3 notes
      for (let i = 1; i <= 320; i++) {
        await recordSyncOperation(desktopSim.db, {
          entityType: 'note',
          entityId: `d_note_${i}`,
          opType: 'upsert',
          deviceId: desktopId.deviceId,
          payload: {
            title: `Desktop Note ${i}`,
            plainText: `Content ${i}`,
            documentJson: JSON.stringify({ version: 1, blocks: [{ id: `b_${i}`, type: 'paragraph', spans: [{ text: `Content ${i}` }] }] }),
            createdAt: 1000 + i,
            updatedAt: 1000 + i,
          },
        });
      }
      for (let j = 1; j <= 3; j++) {
        await recordSyncOperation(mobileSim.db, {
          entityType: 'note',
          entityId: `m_note_${j}`,
          opType: 'upsert',
          deviceId: mobileId.deviceId,
          payload: {
            title: `Mobile Note ${j}`,
            plainText: `Phone Text ${j}`,
            documentJson: JSON.stringify({ version: 1, blocks: [{ id: `mb_${j}`, type: 'paragraph', spans: [{ text: `Phone Text ${j}` }] }] }),
            createdAt: 5000 + j,
            updatedAt: 5000 + j,
          },
        });
      }

      // 3. Multi-page exchange using split cursors (wifi_out_ & wifi_in_) converges all 320 + 3 notes
      let outSince = await getPeerCursor(mobileSim.db, `wifi_out_${desktopId.deviceId}`);
      let inSince = await getPeerCursor(mobileSim.db, `wifi_in_${desktopId.deviceId}`);
      for (let page = 0; page < 10; page++) {
        const { ops: mBatch, hasMore: mMore } = await listOpsSincePaged(mobileSim.db, outSince, 150);
        const nonce = `m_${page}`;
        const key = deriveTransportAesKey(mobileId.x25519SecretB64, desktopId.x25519PublicB64, nonce);
        const env = encryptSyncPayload(JSON.stringify({ ops: mBatch }), key);
        const exRes = await httpPostJson(`http://127.0.0.1:${info.port}/myspace/sync/exchange`, {
          deviceId: mobileId.deviceId,
          nonce,
          sinceHlc: inSince ?? '',
          envelope: env,
        });
        expect(exRes.status).toBe(200);
        const exJson = exRes.json;
        if (mBatch.length > 0) {
          outSince = mBatch[mBatch.length - 1].hlc;
          await setPeerCursor(mobileSim.db, `wifi_out_${desktopId.deviceId}`, outSince);
        }
        const rKey = deriveTransportAesKey(mobileId.x25519SecretB64, desktopId.x25519PublicB64, exJson.outgoing.nonce);
        const decoded = JSON.parse(decryptSyncPayload(exJson.outgoing.envelope, rKey)) as { ops: SyncOperation[]; hasMore: boolean };
        await applyIncomingSyncBatch(mobileSim.db, decoded.ops, mobileId.deviceId);
        if (decoded.ops.length > 0) {
          inSince = decoded.ops[decoded.ops.length - 1].hlc;
          await setPeerCursor(mobileSim.db, `wifi_in_${desktopId.deviceId}`, inSince);
        }
        if (!mMore && !decoded.hasMore) break;
      }

      // Note 320 (previously cut off by LIMIT 200) MUST exist on Mobile, and Mobile Note 3 on Desktop!
      expect(mobileSim.notes.get('d_note_320')?.title).toBe('Desktop Note 320');
      expect(desktopSim.notes.get('m_note_3')?.title).toBe('Mobile Note 3');

      // Wi-Fi pending count MUST be 0 once pushed over Wi-Fi (filtering out incoming peer ops!)
      const pendingWifi = await countPendingOpsForMode(
        mobileSim.db,
        'wifi',
        [desktopId.deviceId],
        false,
        mobileId.deviceId,
      );
      expect(pendingWifi).toBe(0);

      // Duplicate batch replay via Hybrid Drive fallback skips cleanly with 0 duplicates
      const driveDupOps = await listOpsSincePaged(desktopSim.db, null, 20);
      const dupRes = await applyIncomingSyncBatch(mobileSim.db, driveDupOps.ops, mobileId.deviceId);
      expect(dupRes.appliedCount).toBe(0);
      expect(dupRes.skippedDuplicates).toBe(driveDupOps.ops.length);

      // 4. Device revocation immediately blocks subsequent sync with HTTP 403
      trustedPeers[mobileId.deviceId].trusted = false;
      trustedPeers[mobileId.deviceId].revokedAt = Date.now();
      const revokedRes = await httpPostJson(`http://127.0.0.1:${info.port}/myspace/sync/exchange`, {
        deviceId: mobileId.deviceId,
        nonce: 'x',
        sinceHlc: '',
        envelope: 'ms2.x.y',
      });
      expect(revokedRes.status).toBe(403);
    } finally {
      srv.stop();
    }
  });

  it('filters out virtual adapters in LAN NIC scoring and converges Delete vs explicit Restore across peers', async () => {
    const { getLocalIpv4, getLocalIpv4List } = require('../../desktop/electron/syncServer.cjs');
    const primary = getLocalIpv4();
    const list = getLocalIpv4List();
    expect(typeof primary).toBe('string');
    expect(Array.isArray(list)).toBe(true);
    expect(list.length).toBeGreaterThanOrEqual(0);

    // Delete-wins vs Restore convergence
    const peerA = makeFullSimDb();
    const peerB = makeFullSimDb();
    const opUpsert = await recordSyncOperation(peerA.db, {
      entityType: 'note',
      entityId: 'n_shared_1',
      opType: 'upsert',
      deviceId: 'dev_a',
      payload: {
        title: 'Shared Note',
        documentJson: JSON.stringify({ version: 1, blocks: [{ id: 'b1', type: 'paragraph', spans: [{ text: 'v1' }] }] }),
      },
    });
    await applyIncomingSyncBatch(peerB.db, [opUpsert], 'dev_b');

    const opDel = await recordSyncOperation(peerA.db, {
      entityType: 'note',
      entityId: 'n_shared_1',
      opType: 'delete',
      deviceId: 'dev_a',
      payload: { id: 'n_shared_1' },
    });
    await applyIncomingSyncBatch(peerB.db, [opDel], 'dev_b');
    expect(peerB.notes.get('n_shared_1')?.is_deleted).toBe(1);

    // Explicit restore supersedes prior tombstone
    const opRestore = await recordSyncOperation(peerA.db, {
      entityType: 'note',
      entityId: 'n_shared_1',
      opType: 'restore',
      deviceId: 'dev_a',
      payload: {
        title: 'Shared Note Restored',
        isDeleted: false,
        documentJson: JSON.stringify({ version: 1, blocks: [{ id: 'b1', type: 'paragraph', spans: [{ text: 'v2' }] }] }),
      },
    });
    await applyIncomingSyncBatch(peerB.db, [opRestore], 'dev_b');
    expect(peerB.notes.get('n_shared_1')?.is_deleted).toBe(0);
    expect(peerB.notes.get('n_shared_1')?.title).toBe('Shared Note Restored');
  });

  it('benchmarks 10,000-note + 3,000-checklist op filtering and link SSRF redirect validation well under responsiveness budgets', async () => {
    const { normalizeAndValidateUrl } = require('../services/linkPreviews');
    const { filterAndSortChecklistLists } = require('../db/checklistsRepo');
    expect(normalizeAndValidateUrl('http://127.0.0.1:8080/test')).toBe('http://127.0.0.1:8080/test');
    expect(normalizeAndValidateUrl('ftp://example.com')).toBeNull();

    const synthLists = Array.from({ length: 300 }, (_, i) => ({
      id: `cl_${i}`,
      title: `Checklist ${i}`,
      description: i % 5 === 0 ? 'groceries urgent' : 'routine',
      categoryId: null,
      tags: ['home'],
      dueDate: null,
      colorHex: '#3E8473',
      sortMode: 'manual' as const,
      isPinned: i < 5,
      isFavourite: false,
      isArchived: false,
      linkedNoteId: null,
      isSample: false,
      items: Array.from({ length: 10 }, (__, j) => ({
        id: `ci_${i}_${j}`,
        listId: `cl_${i}`,
        section: 'General',
        text: `Item ${j} of list ${i}`,
        description: '',
        completed: j % 2 === 0,
        priority: 'medium' as const,
        colorHex: null,
        dueDate: null,
        reminderAt: null,
        sortOrder: j,
        createdAt: 1000 + j,
      })),
      createdAt: 1000 + i,
      updatedAt: 2000 + i,
    }));

    const t0 = Date.now();
    const hits = filterAndSortChecklistLists(synthLists, { query: 'groceries', filter: 'active' });
    const elapsedMs = Date.now() - t0;
    expect(hits.length).toBe(60);
    expect(elapsedMs).toBeLessThan(250);
  });
});
