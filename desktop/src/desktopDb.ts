import initSqlJs, { Database } from 'sql.js';
import {
  applyIncomingSyncBatch,
  ApplySyncOptions,
  listOpsSince,
  listOpsSincePaged,
  recordSyncOperation,
  SqlDbAdapter,
  SyncEntityType,
  SyncOperation,
  SyncOpType,
} from '@shared/sync/opLog';
import {
  createDeviceIdentitySecrets,
  DeviceIdentitySecrets,
} from '@shared/sync/deviceIdentity';
import {
  decryptVaultJson,
  encryptVaultJson,
  getOrCreateDesktopMasterKey,
} from './desktopCrypto';
import type { PortableVaultPayload } from '@shared/sync/vaultSyncBridge';

declare global {
  interface Window {
    myspaceDesktop?: {
      platform: string;
      readSqliteBytes: () => Promise<number[] | null>;
      writeSqliteBytes: (bytes: number[]) => Promise<boolean>;
      saveAttachmentFile: (fileName: string, bytes: number[]) => Promise<string>;
      saveAudioFile: (fileName: string, bytes: number[]) => Promise<string>;
      secureGet: (key: string) => Promise<string | null>;
      secureSet: (key: string, val: string | null) => Promise<boolean>;
      getSyncIdentity?: () => Promise<DeviceIdentitySecrets>;
      verifyWindowsHello: (prompt: string) => Promise<string>;
      listenVoiceOnce?: (locale?: string) => Promise<{ ok: boolean; text?: string; error?: string; culture?: string }>;
      notify: (title: string, body: string) => Promise<boolean>;
      toggleFullscreen: () => Promise<boolean>;
      openQuickCapture: () => Promise<boolean>;
      submitQuickCapture: (payload: { kind: string; title: string; body: string }) => Promise<boolean>;
      onQuickCaptureNote: (cb: (data: { kind: string; title: string; body: string }) => void) => () => void;
      googleOAuthStart: (clientId: string) => Promise<{
        accessToken: string;
        refreshToken: string;
        expiresAt: number;
        email: string;
      }>;
      getLanSyncInfo: () => Promise<{ host: string; hosts?: string[]; port: number; trustedPeers: unknown[] }>;
      startPairingSession: (session: unknown) => Promise<boolean>;
      setPeerTrust?: (payload: {
        deviceId: string;
        trusted: boolean;
        revokedAt?: number | null;
        peerCard?: Record<string, unknown>;
      }) => Promise<boolean>;
      onIncomingSyncOps: (cb: (data: { peerDeviceId: string; ops: SyncOperation[] }) => void) => () => void;
      onApplyIncomingRpc?: (cb: (data: { reqId: string; peerDeviceId: string; ops: SyncOperation[] }) => void) => () => void;
      onFetchOutgoingRpc?: (cb: (data: { reqId: string; peerDeviceId: string; sinceHlc: string; limit?: number }) => void) => () => void;
      replySyncRpc?: (payload: { reqId: string; ok: boolean; data?: unknown; error?: string }) => void;
      onPrepareQuitFlush?: (cb: () => void) => () => void;
      ackQuitFlush?: () => void;
      onPairingCompleted: (cb: (peerCard: unknown) => void) => () => void;
      registerSyncResponseOps: (data: Record<string, unknown>) => void;
      discoverLanPeers: () => Promise<Array<{ deviceId: string; deviceName: string; platform: string; host: string; hosts?: string[]; port: number }>>;
      pairWithLanPeer?: (params: { uriOrHost: string; port?: number }) => Promise<{ ok: boolean; desktopCard?: unknown; error?: string }>;
      exchangeSyncWithPeer?: (params: {
        host: string;
        hosts?: string[];
        port: number;
        sinceHlc: string;
        ops: SyncOperation[];
        peerX25519PubB64: string;
      }) => Promise<{ ok: boolean; ops?: SyncOperation[]; hasMore?: boolean; error?: string; host?: string }>;
      exportFileDialog: (defaultName: string, bytes: number[]) => Promise<string | null>;
      openExternalUrl: (url: string) => Promise<void>;
    };
  }
}

let sqlDb: Database | null = null;
let initPromise: Promise<Database> | null = null;
let cachedIdentity: DeviceIdentitySecrets | null = null;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  plain_text TEXT NOT NULL DEFAULT '',
  document_json TEXT NOT NULL DEFAULT '{}',
  encrypted_payload TEXT,
  kind TEXT NOT NULL DEFAULT 'note',
  folder_id TEXT,
  category_id TEXT,
  color_hex TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_favourite INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  is_locked INTEGER NOT NULL DEFAULT 0,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER,
  preview_override TEXT,
  layout_override TEXT,
  appearance_json TEXT NOT NULL DEFAULT '{}',
  mood TEXT,
  event_date TEXT,
  location_name TEXT,
  memory_type TEXT,
  journal_period TEXT,
  gratitude_json TEXT NOT NULL DEFAULT '[]',
  goal_text TEXT NOT NULL DEFAULT '',
  habit_notes TEXT NOT NULL DEFAULT '',
  prompt_used TEXT NOT NULL DEFAULT '',
  attachment_count INTEGER NOT NULL DEFAULT 0,
  cover_thumbnail_uri TEXT,
  has_audio INTEGER NOT NULL DEFAULT 0,
  has_pdf INTEGER NOT NULL DEFAULT 0,
  has_links INTEGER NOT NULL DEFAULT 0,
  checklist_done INTEGER NOT NULL DEFAULT 0,
  checklist_total INTEGER NOT NULL DEFAULT 0,
  word_count INTEGER NOT NULL DEFAULT 0,
  priority TEXT NOT NULL DEFAULT 'medium',
  last_accessed_at INTEGER,
  is_sample INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  reminder_at INTEGER,
  notification_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  parent_id TEXT,
  color_hex TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'folder',
  is_private INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  is_favourite INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS checklist_lists (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category_id TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  due_date TEXT,
  color_hex TEXT NOT NULL DEFAULT '#B57424',
  sort_mode TEXT NOT NULL DEFAULT 'manual',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_favourite INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  linked_note_id TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS checklist_items (
  id TEXT PRIMARY KEY NOT NULL,
  list_id TEXT NOT NULL,
  section TEXT NOT NULL DEFAULT 'General',
  text TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  completed INTEGER NOT NULL DEFAULT 0,
  priority TEXT NOT NULL DEFAULT 'medium',
  color_hex TEXT,
  due_date TEXT,
  reminder_at INTEGER,
  notification_id TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sticky_notes (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  color_hex TEXT NOT NULL DEFAULT '#FFF3B0',
  bg_style TEXT NOT NULL DEFAULT 'matte',
  size TEXT NOT NULL DEFAULT 'medium',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_checklist INTEGER NOT NULL DEFAULT 0,
  checklist_json TEXT NOT NULL DEFAULT '[]',
  is_collapsed INTEGER NOT NULL DEFAULT 0,
  pos_x REAL NOT NULL DEFAULT 16,
  pos_y REAL NOT NULL DEFAULT 16,
  z_index INTEGER NOT NULL DEFAULT 1,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS calendar_events (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  date_iso TEXT NOT NULL,
  time_start TEXT,
  time_end TEXT,
  event_type TEXT NOT NULL DEFAULT 'general',
  is_all_day INTEGER NOT NULL DEFAULT 0,
  location TEXT NOT NULL DEFAULT '',
  custom_icon TEXT,
  priority TEXT NOT NULL DEFAULT 'medium',
  color_hex TEXT NOT NULL DEFAULT '#B57424',
  category_id TEXT,
  recurrence TEXT NOT NULL DEFAULT 'none',
  recurrence_interval INTEGER NOT NULL DEFAULT 1,
  recurrence_weekdays_json TEXT NOT NULL DEFAULT '[]',
  recurrence_end_iso TEXT,
  reminder_minutes INTEGER,
  notification_id TEXT,
  reminder_offsets_json TEXT NOT NULL DEFAULT '[]',
  notification_ids_json TEXT NOT NULL DEFAULT '[]',
  linked_note_id TEXT,
  attachment_uri TEXT,
  completed_at INTEGER,
  snoozed_until INTEGER,
  is_important INTEGER NOT NULL DEFAULT 0,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS birthdays (
  id TEXT PRIMARY KEY NOT NULL,
  person_name TEXT NOT NULL,
  birth_date_iso TEXT NOT NULL,
  relationship TEXT NOT NULL DEFAULT '',
  photo_uri TEXT,
  note TEXT NOT NULL DEFAULT '',
  reminder_offsets_json TEXT NOT NULL DEFAULT '[0]',
  notification_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS gratitude_entries (
  id TEXT PRIMARY KEY NOT NULL,
  content TEXT NOT NULL,
  date_iso TEXT NOT NULL,
  mood TEXT,
  category TEXT NOT NULL DEFAULT 'Daily',
  note_id TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_links (
  id TEXT PRIMARY KEY NOT NULL,
  url TEXT NOT NULL,
  domain TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  personal_note TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  cached_thumb_uri TEXT,
  favicon_url TEXT,
  category_id TEXT,
  collection_id TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_favourite INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  is_locked INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  fetched_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audio_notes (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  audio_uri TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  waveform_json TEXT NOT NULL DEFAULT '[]',
  transcript TEXT NOT NULL DEFAULT '',
  linked_note_id TEXT,
  folder_id TEXT,
  category_id TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_favourite INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  is_locked INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS vault_items (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  encrypted_payload TEXT NOT NULL,
  folder_name TEXT NOT NULL DEFAULT 'General',
  is_favourite INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS note_revisions (
  id TEXT PRIMARY KEY NOT NULL,
  note_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  document_json TEXT NOT NULL DEFAULT '{}',
  revision INTEGER NOT NULL DEFAULT 1,
  reason TEXT NOT NULL DEFAULT 'autosave',
  device_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_ops (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  op_id TEXT NOT NULL UNIQUE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op_type TEXT NOT NULL,
  device_id TEXT NOT NULL,
  hlc TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  payload_json TEXT NOT NULL DEFAULT '{}',
  schema_version INTEGER NOT NULL DEFAULT 2,
  created_at INTEGER NOT NULL,
  synced_drive INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sync_tombstones (
  entity_key TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  deleted_at INTEGER NOT NULL,
  hlc TEXT NOT NULL,
  device_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_cursors (
  cursor_key TEXT PRIMARY KEY NOT NULL,
  last_hlc TEXT NOT NULL DEFAULT '',
  last_seq INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS paired_devices (
  device_id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  platform TEXT NOT NULL,
  public_key_b64 TEXT NOT NULL,
  verify_code TEXT NOT NULL DEFAULT '',
  host TEXT NOT NULL DEFAULT '',
  port INTEGER NOT NULL DEFAULT 0,
  last_sync_at INTEGER,
  trusted INTEGER NOT NULL DEFAULT 1,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS attachment_blobs (
  hash_sha256 TEXT PRIMARY KEY NOT NULL,
  local_uri TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  downloaded INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS studio_profiles (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  preset_id TEXT NOT NULL DEFAULT 'classic',
  config_json TEXT NOT NULL DEFAULT '{}',
  is_active INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value_json TEXT NOT NULL
);
`;

function ensureSchemaColumn(db: Database, table: string, column: string, definition: string): void {
  try {
    const info = db.exec(`PRAGMA table_info(${table})`);
    const cols = (info[0]?.values ?? []).map((row) => String(row[1]));
    if (!cols.includes(column)) {
      db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  } catch {
    // Ignore non-fatal schema check error
  }
}

export async function getDesktopDatabase(): Promise<Database> {
  if (sqlDb) return sqlDb;
  if (!initPromise) {
    initPromise = (async () => {
      const SQL = await initSqlJs({
        locateFile: () => './sql-wasm.wasm',
      });
      const existingBytes = await window.myspaceDesktop?.readSqliteBytes().catch(() => null);
      const db = existingBytes && existingBytes.length > 0
        ? new SQL.Database(new Uint8Array(existingBytes))
        : new SQL.Database();
      db.run(SCHEMA_SQL);
      ensureSchemaColumn(db, 'notes', 'gratitude_json', "TEXT NOT NULL DEFAULT '[]'");
      ensureSchemaColumn(db, 'notes', 'goal_text', "TEXT NOT NULL DEFAULT ''");
      ensureSchemaColumn(db, 'notes', 'habit_notes', "TEXT NOT NULL DEFAULT ''");
      ensureSchemaColumn(db, 'notes', 'prompt_used', "TEXT NOT NULL DEFAULT ''");
      ensureSchemaColumn(db, 'notes', 'checklist_done', 'INTEGER NOT NULL DEFAULT 0');
      ensureSchemaColumn(db, 'notes', 'checklist_total', 'INTEGER NOT NULL DEFAULT 0');
      ensureSchemaColumn(db, 'notes', 'revision', 'INTEGER NOT NULL DEFAULT 1');
      ensureSchemaColumn(db, 'notes', 'last_accessed_at', 'INTEGER NOT NULL DEFAULT 0');
      ensureSchemaColumn(db, 'saved_links', 'cached_thumb_uri', 'TEXT');
      sqlDb = db;
      await persistDesktopDb();
      return db;
    })();
  }
  return initPromise;
}

export async function persistDesktopDb(): Promise<void> {
  if (!sqlDb) return;
  const bytes = Array.from(sqlDb.export());
  await window.myspaceDesktop?.writeSqliteBytes(bytes);
}

export async function getDesktopSqlAdapter(): Promise<SqlDbAdapter> {
  const db = await getDesktopDatabase();
  return {
    async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
      const stmt = db.prepare(sql);
      stmt.bind(params as (string | number | null | Uint8Array)[]);
      const hasRow = stmt.step();
      const row = hasRow ? (stmt.getAsObject() as T) : null;
      stmt.free();
      return row;
    },
    async getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]> {
      const stmt = db.prepare(sql);
      stmt.bind(params as (string | number | null | Uint8Array)[]);
      const rows: T[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      stmt.free();
      return rows;
    },
    async runAsync(sql: string, ...params: unknown[]): Promise<unknown> {
      db.run(sql, params as (string | number | null | Uint8Array)[]);
      return {};
    },
    async withTransactionAsync(task: () => Promise<void>): Promise<void> {
      db.run('BEGIN TRANSACTION');
      try {
        await task();
        db.run('COMMIT');
      } catch (e) {
        try {
          db.run('ROLLBACK');
        } catch {}
        throw e;
      }
    },
  };
}

export async function getOrCreateDesktopIdentity(): Promise<DeviceIdentitySecrets> {
  if (cachedIdentity) return cachedIdentity;
  if (window.myspaceDesktop?.getSyncIdentity) {
    try {
      const mainId = await window.myspaceDesktop.getSyncIdentity();
      if (mainId?.deviceId && mainId?.x25519SecretB64) {
        cachedIdentity = mainId;
        return mainId;
      }
    } catch {}
  }
  const stored = await window.myspaceDesktop?.secureGet('desktop_identity_v2');
  if (stored) {
    try {
      cachedIdentity = JSON.parse(stored) as DeviceIdentitySecrets;
      return cachedIdentity;
    } catch {}
  }
  const fresh = createDeviceIdentitySecrets('MySpace Desktop (Windows)', 'windows');
  await window.myspaceDesktop?.secureSet('desktop_identity_v2', JSON.stringify(fresh));
  cachedIdentity = fresh;
  return fresh;
}

export async function prepareDesktopOutgoingOps(
  ops: SyncOperation[],
  includeVault: boolean,
): Promise<SyncOperation[]> {
  if (!includeVault) {
    return ops.filter((o) => o.entityType !== 'vault_entry');
  }
  let masterKey: Uint8Array | null = null;
  try {
    masterKey = await getOrCreateDesktopMasterKey();
  } catch {
    masterKey = null;
  }
  const out: SyncOperation[] = [];
  for (const op of ops) {
    if (op.entityType !== 'vault_entry' || op.opType === 'delete' || op.payload.portableVault) {
      out.push(op);
      continue;
    }
    const enc = typeof op.payload.encryptedPayload === 'string' ? op.payload.encryptedPayload : '';
    if (!enc || !masterKey) continue;
    try {
      const fields = JSON.parse(decryptVaultJson(enc, masterKey));
      out.push({
        ...op,
        payload: {
          ...op.payload,
          encryptedPayload: undefined,
          portableVault: {
            title: String(op.payload.title ?? 'Credential'),
            category: (op.payload.category as PortableVaultPayload['category']) || 'websites',
            folderName: String(op.payload.folderName ?? 'General'),
            iconName: 'key-round',
            colorHex: '#6D68B5',
            isFavourite: Boolean(op.payload.isFavourite),
            createdAt: Number(op.payload.createdAt ?? op.createdAt),
            updatedAt: Number(op.payload.updatedAt ?? op.createdAt),
            fields,
          } satisfies PortableVaultPayload,
        },
      });
    } catch {}
  }
  return out;
}

export function buildDesktopVaultApplyOptions(includeVault: boolean): ApplySyncOptions {
  if (!includeVault) return { allowVaultSync: false };
  return {
    allowVaultSync: true,
    onVaultEntryOp: async (op) => {
      const db = await getDesktopDatabase();
      if (op.opType === 'delete') {
        db.run('DELETE FROM vault_items WHERE id = ?', [op.entityId]);
        return;
      }
      const pv = op.payload.portableVault as PortableVaultPayload | undefined;
      if (!pv?.fields) return;
      const masterKey = await getOrCreateDesktopMasterKey();
      const enc = encryptVaultJson(JSON.stringify(pv.fields), masterKey);
      const folderName =
        pv.folderName?.trim() ||
        pv.fields.appName?.trim() ||
        pv.fields.url?.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] ||
        'General';
      db.run(
        `INSERT OR REPLACE INTO vault_items (
          id, title, category, encrypted_payload, folder_name, is_favourite, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          op.entityId,
          pv.title || 'Credential',
          pv.category || 'websites',
          enc,
          folderName,
          pv.isFavourite ? 1 : 0,
          pv.createdAt || op.createdAt,
          pv.updatedAt || op.createdAt,
        ],
      );
    },
  };
}

let desktopSyncTail: Promise<void> = Promise.resolve();

export async function recordDesktopMutation(
  entityType: SyncEntityType,
  entityId: string,
  opType: SyncOpType,
  payload: Record<string, unknown>,
): Promise<void> {
  desktopSyncTail = desktopSyncTail.then(async () => {
    const [adapter, identity] = await Promise.all([
      getDesktopSqlAdapter(),
      getOrCreateDesktopIdentity(),
    ]);
    await recordSyncOperation(adapter, {
      entityType,
      entityId,
      opType,
      deviceId: identity.deviceId,
      payload,
    });
    await persistDesktopDb();
    await pushDesktopBridgeMetadata();
  });
  await desktopSyncTail;
}

export async function pushDesktopBridgeMetadata(): Promise<void> {
  const [adapter, identity] = await Promise.all([
    getDesktopSqlAdapter(),
    getOrCreateDesktopIdentity(),
  ]);
  const ops = await listOpsSince(adapter, null, 200);
  window.myspaceDesktop?.registerSyncResponseOps({
    deviceId: identity.deviceId,
    deviceName: identity.deviceName,
    edPub: identity.ed25519PublicB64,
    edSec: identity.ed25519SecretB64,
    xPub: identity.x25519PublicB64,
    xSec: identity.x25519SecretB64,
    opsJson: JSON.stringify(ops),
  });
}

export async function queryDesktopOutgoingSince(
  sinceHlc: string | null,
  limit = 350,
  includeVault = false,
): Promise<{ ops: SyncOperation[]; hasMore: boolean }> {
  const adapter = await getDesktopSqlAdapter();
  const { ops, hasMore } = await listOpsSincePaged(adapter, sinceHlc || null, limit);
  const prepared = await prepareDesktopOutgoingOps(ops, includeVault);
  return { ops: prepared, hasMore };
}

export async function mergeIncomingDesktopSyncOps(
  ops: SyncOperation[],
  includeVault = false,
): Promise<number> {
  const [adapter, identity] = await Promise.all([
    getDesktopSqlAdapter(),
    getOrCreateDesktopIdentity(),
  ]);
  const res = await applyIncomingSyncBatch(
    adapter,
    ops,
    identity.deviceId,
    buildDesktopVaultApplyOptions(includeVault),
  );
  await persistDesktopDb();
  return res.appliedCount;
}
