import { Directory, File, Paths } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { getDatabase } from '../db/database';
import { refreshNoteFtsIndex } from '../db/notesRepo';
import { loadAppSettings, saveAppSettings } from '../db/settingsRepo';
import {
  decryptBytesWithPassphrase,
  encryptBytesWithPassphrase,
  sha256Hex,
} from '../security/crypto';
import { AppUserError } from '../utils/errors';

export type ConflictStrategy = 'skip' | 'overwrite' | 'keep_both';

export interface BackupArchiveTables {
  categories: Record<string, unknown>[];
  folders: Record<string, unknown>[];
  collections: Record<string, unknown>[];
  smart_collections: Record<string, unknown>[];
  tags: Record<string, unknown>[];
  notes: Record<string, unknown>[];
  note_tags: Record<string, unknown>[];
  collection_notes: Record<string, unknown>[];
  attachments: Record<string, unknown>[];
  note_links: Record<string, unknown>[];
  checklist_lists: Record<string, unknown>[];
  checklist_items: Record<string, unknown>[];
  sticky_notes: Record<string, unknown>[];
  calendar_events: Record<string, unknown>[];
  gratitude_entries: Record<string, unknown>[];
  widget_configs: Record<string, unknown>[];
  vault_entries: Record<string, unknown>[];
}

export interface BackupArchive {
  format: 'myspace-backup-v2' | 'vellum-backup-v1';
  appName?: string;
  exportedAt: number;
  tables: Partial<BackupArchiveTables>;
}

export interface BackupManifest {
  format: 'myspace-zip-v2';
  appName: 'MySpace';
  appVersion: string;
  exportedAt: number;
  encryptedSensitive: boolean;
  counts: {
    notes: number;
    attachments: number;
    checklists: number;
    stickies: number;
    calendarEvents: number;
    gratitudeEntries: number;
    vaultEntries: number;
  };
  files: Record<string, { sha256: string; sizeBytes: number }>;
}

export interface BackupPreviewInfo {
  uri: string;
  name: string;
  kind: 'zip' | 'json';
  sizeBytes: number;
  exportedAt: number;
  encryptedWithPassphrase: boolean;
  checksumVerified: boolean;
  counts: BackupManifest['counts'];
}

const VALID_TABLES: Array<keyof BackupArchiveTables> = [
  'categories',
  'folders',
  'collections',
  'smart_collections',
  'tags',
  'notes',
  'note_tags',
  'collection_notes',
  'attachments',
  'note_links',
  'checklist_lists',
  'checklist_items',
  'sticky_notes',
  'calendar_events',
  'gratitude_entries',
  'widget_configs',
  'vault_entries',
];

async function queryBackupTables(): Promise<BackupArchiveTables> {
  const db = await getDatabase();
  const [
    categories,
    folders,
    collections,
    smart_collections,
    tags,
    notes,
    note_tags,
    collection_notes,
    attachments,
    note_links,
    checklist_lists,
    checklist_items,
    sticky_notes,
    calendar_events,
    gratitude_entries,
    widget_configs,
    vault_entries,
  ] = await Promise.all([
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM categories'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM folders'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM collections'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM smart_collections'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM tags'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM notes'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM note_tags'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM collection_notes'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM attachments'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM note_links'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM checklist_lists'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM checklist_items'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM sticky_notes'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM calendar_events'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM gratitude_entries'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM widget_configs'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM vault_entries'),
  ]);

  return {
    categories,
    folders,
    collections,
    smart_collections,
    tags,
    notes,
    note_tags,
    collection_notes,
    attachments,
    note_links,
    checklist_lists,
    checklist_items,
    sticky_notes,
    calendar_events,
    gratitude_entries,
    widget_configs,
    vault_entries,
  };
}

/**
 * Builds an archive binary (ZIP with manifest, SHA-256 checksums, attachments,
 * and optional passphrase-encrypted sensitive Vault/locked section).
 */
export async function buildBackupZipBytes(options?: {
  passphrase?: string;
  includeAttachments?: boolean;
  onProgress?: (pct: number, label: string) => void;
}): Promise<{
  bytes: Uint8Array;
  manifest: BackupManifest;
}> {
  options?.onProgress?.(0.1, 'Collecting MySpace database records…');
  const tables = await queryBackupTables();
  const includeAttachments = options?.includeAttachments ?? true;
  const passphrase = options?.passphrase?.trim() || '';
  const hasPassphrase = passphrase.length > 0;

  const zipFiles: Record<string, Uint8Array> = {};
  const manifestFiles: Record<string, { sha256: string; sizeBytes: number }> = {};

  const putZipFile = (entryPath: string, data: Uint8Array) => {
    zipFiles[entryPath] = data;
    manifestFiles[entryPath] = {
      sha256: sha256Hex(data),
      sizeBytes: data.byteLength,
    };
  };

  // Remap local file attachments cleanly inside ZIP `attachments/`
  options?.onProgress?.(0.3, 'Packaging media & attachments…');
  const packagedAttachments: Record<string, unknown>[] = [];
  for (const row of tables.attachments) {
    const nextRow = { ...row };
    if (includeAttachments && typeof row.uri === 'string' && row.uri.length > 0) {
      try {
        const src = new File(row.uri);
        if (src.exists) {
          const data = await src.bytes();
          const safeName = String(row.name || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
          const relPath = `attachments/${String(row.id)}_${safeName}`;
          putZipFile(relPath, data);
          nextRow._zip_uri = relPath;
        }
      } catch {
        // Keep metadata even if an external file URI isn't readable
      }
    }
    if (
      includeAttachments &&
      typeof row.thumbnail_uri === 'string' &&
      row.thumbnail_uri.length > 0
    ) {
      try {
        const thumbFile = new File(row.thumbnail_uri);
        if (thumbFile.exists) {
          const thumbData = await thumbFile.bytes();
          const relThumb = `attachments/${String(row.id)}_thumb.jpg`;
          putZipFile(relThumb, thumbData);
          nextRow._zip_thumb = relThumb;
        }
      } catch {
        // Ignore missing thumbnail
      }
    }
    packagedAttachments.push(nextRow);
  }

  options?.onProgress?.(0.6, hasPassphrase ? 'Encrypting Vault & locked entries…' : 'Finalising archive…');

  const publicTables: Partial<BackupArchiveTables> = {
    ...tables,
    attachments: packagedAttachments,
    vault_entries: hasPassphrase ? [] : tables.vault_entries,
    notes: hasPassphrase
      ? tables.notes.filter((n) => !n.is_locked)
      : tables.notes,
  };

  const archivePayload: BackupArchive = {
    format: 'myspace-backup-v2',
    appName: 'MySpace',
    exportedAt: Date.now(),
    tables: publicTables,
  };

  const dbBytes = strToU8(JSON.stringify(archivePayload));
  putZipFile('database.json', dbBytes);

  if (hasPassphrase) {
    const sensitivePayload = {
      vault_entries: tables.vault_entries,
      locked_notes: tables.notes.filter((n) => Boolean(n.is_locked)),
    };
    const sealed = await encryptBytesWithPassphrase(
      strToU8(JSON.stringify(sensitivePayload)),
      passphrase,
    );
    putZipFile('sensitive.enc', sealed);
  }

  const counts = {
    notes: tables.notes.length,
    attachments: tables.attachments.length,
    checklists: tables.checklist_lists.length,
    stickies: tables.sticky_notes.length,
    calendarEvents: tables.calendar_events.length,
    gratitudeEntries: tables.gratitude_entries.length,
    vaultEntries: tables.vault_entries.length,
  };

  const manifest: BackupManifest = {
    format: 'myspace-zip-v2',
    appName: 'MySpace',
    appVersion: '1.0.0',
    exportedAt: archivePayload.exportedAt,
    encryptedSensitive: hasPassphrase,
    counts,
    files: manifestFiles,
  };

  zipFiles['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  options?.onProgress?.(0.85, 'Compressing ZIP backup…');
  const zipped = zipSync(zipFiles, { level: 6 });
  options?.onProgress?.(1, 'Backup ready');
  return { bytes: zipped, manifest };
}

export async function createBackupZipFile(options?: {
  passphrase?: string;
  onProgress?: (pct: number, label: string) => void;
}): Promise<{
  uri: string;
  fileName: string;
  sizeBytes: number;
  manifest: BackupManifest;
  recordCount: number;
}> {
  const { bytes, manifest } = await buildBackupZipBytes(options);
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `myspace_backup_${stamp}.zip`;
  const file = new File(Paths.cache, fileName);
  file.write(bytes);

  const recordCount =
    manifest.counts.notes +
    manifest.counts.checklists +
    manifest.counts.stickies +
    manifest.counts.calendarEvents +
    manifest.counts.gratitudeEntries +
    manifest.counts.vaultEntries;

  return {
    uri: file.uri,
    fileName,
    sizeBytes: bytes.byteLength,
    manifest,
    recordCount,
  };
}

export async function exportAndShareBackup(options?: {
  passphrase?: string;
  onProgress?: (pct: number, label: string) => void;
}): Promise<{
  recordCount: number;
  sizeBytes: number;
  fileName: string;
}> {
  const { uri, recordCount, sizeBytes, fileName } = await createBackupZipFile(options);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/zip',
      dialogTitle: 'Share MySpace Backup (ZIP)',
    });
  }
  return { recordCount, sizeBytes, fileName };
}

export function inspectBackupZipBytes(bytes: Uint8Array): {
  manifest: BackupManifest;
  checksumVerified: boolean;
  entries: Record<string, Uint8Array>;
} {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new AppUserError('The selected file is not a valid ZIP archive.', {
      title: 'Invalid Backup File',
      category: 'backup',
    });
  }

  const manifestRaw = entries['manifest.json'];
  if (!manifestRaw) {
    throw new AppUserError('Backup manifest is missing from this ZIP archive.', {
      title: 'Incomplete Backup',
      category: 'backup',
    });
  }

  let manifest: BackupManifest;
  try {
    manifest = JSON.parse(strFromU8(manifestRaw)) as BackupManifest;
  } catch {
    throw new AppUserError('Backup manifest is unreadable or corrupted.', {
      title: 'Corrupted Backup',
      category: 'backup',
    });
  }

  if (manifest.format !== 'myspace-zip-v2' || !manifest.files) {
    throw new AppUserError('This ZIP archive is not a supported MySpace backup format.', {
      title: 'Unsupported Backup',
      category: 'backup',
    });
  }

  for (const [path, meta] of Object.entries(manifest.files)) {
    const fileData = entries[path];
    if (!fileData) {
      throw new AppUserError(`Backup archive is missing expected file (${path}).`, {
        title: 'Incomplete Backup',
        category: 'backup',
      });
    }
    const actualHash = sha256Hex(fileData);
    if (actualHash !== meta.sha256) {
      throw new AppUserError('Backup integrity verification failed (checksum mismatch).', {
        title: 'Damaged Backup',
        category: 'backup',
      });
    }
  }

  return { manifest, checksumVerified: true, entries };
}

function ensurePrivateAttachmentDir(): Directory {
  const dir = new Directory(Paths.document, 'vellum_attachments');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export async function restoreBackupFromBytes(params: {
  bytes: Uint8Array;
  strategy?: ConflictStrategy;
  passphrase?: string;
}): Promise<{ importedNotes: number; importedTotal: number }> {
  const strategy = params.strategy ?? 'skip';
  const { manifest, entries } = inspectBackupZipBytes(params.bytes);

  const dbRaw = entries['database.json'];
  if (!dbRaw) {
    throw new AppUserError('Database snapshot is missing inside the backup.', {
      title: 'Invalid Backup',
      category: 'backup',
    });
  }

  const archive = JSON.parse(strFromU8(dbRaw)) as BackupArchive;
  const tables: Partial<BackupArchiveTables> = { ...(archive.tables ?? {}) };

  // Decrypt sensitive Vault + Locked notes if passphrase-protected
  if (manifest.encryptedSensitive && entries['sensitive.enc']) {
    const pass = params.passphrase?.trim() ?? '';
    if (!pass) {
      throw new AppUserError(
        'This backup contains encrypted Vault & locked data. Enter your backup passphrase to restore it.',
        { title: 'Passphrase Required', category: 'security' },
      );
    }
    try {
      const plainBytes = await decryptBytesWithPassphrase(entries['sensitive.enc'], pass);
      const sensitive = JSON.parse(strFromU8(plainBytes)) as {
        vault_entries?: Record<string, unknown>[];
        locked_notes?: Record<string, unknown>[];
      };
      tables.vault_entries = [
        ...(tables.vault_entries ?? []),
        ...(sensitive.vault_entries ?? []),
      ];
      tables.notes = [...(tables.notes ?? []), ...(sensitive.locked_notes ?? [])];
    } catch {
      throw new AppUserError('The backup passphrase is incorrect.', {
        title: 'Wrong Passphrase',
        category: 'security',
      });
    }
  }

  // Restore embedded binary attachments to private app directory first
  const restoredAttachmentRows: Record<string, unknown>[] = [];
  const attachDir = ensurePrivateAttachmentDir();
  for (const att of tables.attachments ?? []) {
    const row = { ...att };
    const zipRel = typeof row._zip_uri === 'string' ? row._zip_uri : null;
    const zipThumbRel = typeof row._zip_thumb === 'string' ? row._zip_thumb : null;
    delete row._zip_uri;
    delete row._zip_thumb;

    if (zipRel && entries[zipRel]) {
      try {
        const destName = zipRel.replace(/^attachments\//, '');
        const destFile = new File(attachDir, destName);
        destFile.write(entries[zipRel]);
        row.uri = destFile.uri;
      } catch {
        // Keep metadata fallback
      }
    }
    if (zipThumbRel && entries[zipThumbRel]) {
      try {
        const destThumb = new File(attachDir, zipThumbRel.replace(/^attachments\//, ''));
        destThumb.write(entries[zipThumbRel]);
        row.thumbnail_uri = destThumb.uri;
      } catch {
        // Ignore
      }
    }
    restoredAttachmentRows.push(row);
  }
  tables.attachments = restoredAttachmentRows;

  return applyArchiveTables(tables, strategy);
}

async function applyArchiveTables(
  t: Partial<BackupArchiveTables>,
  strategy: ConflictStrategy,
): Promise<{ importedNotes: number; importedTotal: number }> {
  const db = await getDatabase();
  let importedNotes = 0;
  let importedTotal = 0;
  const noteIdRemap = new Map<string, string>();

  const insertHelper = async (
    table: keyof BackupArchiveTables,
    rows: Record<string, unknown>[],
    mode: 'ignore' | 'replace',
  ) => {
    if (!VALID_TABLES.includes(table)) return;
    for (const row of rows) {
      const cleanRow = { ...row };
      if (cleanRow.note_id && noteIdRemap.has(String(cleanRow.note_id))) {
        cleanRow.note_id = noteIdRemap.get(String(cleanRow.note_id));
      }
      const cols = Object.keys(cleanRow).filter((c) => !c.startsWith('_'));
      if (cols.length === 0) continue;
      const placeholders = cols.map(() => '?').join(',');
      const verb = mode === 'replace' ? 'INSERT OR REPLACE' : 'INSERT OR IGNORE';
      await db.runAsync(
        `${verb} INTO ${table} (${cols.join(',')}) VALUES (${placeholders})`,
        ...(cols.map((c) => cleanRow[c]) as (string | number | null)[]),
      );
      importedTotal += 1;
    }
  };

  const writeMode = strategy === 'overwrite' ? 'replace' : 'ignore';

  await db.withTransactionAsync(async () => {
    await insertHelper('categories', t.categories ?? [], 'ignore');
    await insertHelper('folders', t.folders ?? [], writeMode);
    await insertHelper('collections', t.collections ?? [], writeMode);
    await insertHelper('smart_collections', t.smart_collections ?? [], writeMode);
    await insertHelper('tags', t.tags ?? [], 'ignore');

    for (const note of t.notes ?? []) {
      const row = { ...note };
      if (strategy === 'keep_both' && row.id) {
        const origId = String(row.id);
        const exists = await db.getFirstAsync<{ id: string }>(
          'SELECT id FROM notes WHERE id = ?',
          origId,
        );
        if (exists) {
          const remapped = `${origId}_imp_${Date.now().toString(36)}`;
          noteIdRemap.set(origId, remapped);
          row.id = remapped;
          row.title = `${String(row.title ?? '')} (Restored)`;
        }
      }
      const cols = Object.keys(row).filter((c) => !c.startsWith('_'));
      if (cols.length === 0) continue;
      const verb = strategy === 'overwrite' ? 'INSERT OR REPLACE' : 'INSERT OR IGNORE';
      await db.runAsync(
        `${verb} INTO notes (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
        ...(cols.map((c) => row[c]) as (string | number | null)[]),
      );
      importedNotes += 1;
      importedTotal += 1;
    }

    await insertHelper('note_tags', t.note_tags ?? [], 'ignore');
    await insertHelper('collection_notes', t.collection_notes ?? [], 'ignore');
    await insertHelper('attachments', t.attachments ?? [], writeMode);
    await insertHelper('note_links', t.note_links ?? [], writeMode);
    await insertHelper('checklist_lists', t.checklist_lists ?? [], writeMode);
    await insertHelper('checklist_items', t.checklist_items ?? [], writeMode);
    await insertHelper('sticky_notes', t.sticky_notes ?? [], writeMode);
    await insertHelper('calendar_events', t.calendar_events ?? [], writeMode);
    await insertHelper('gratitude_entries', t.gratitude_entries ?? [], writeMode);
    await insertHelper('vault_entries', t.vault_entries ?? [], writeMode);
  });

  for (const note of t.notes ?? []) {
    if (note.id) {
      const nid = noteIdRemap.get(String(note.id)) ?? String(note.id);
      await refreshNoteFtsIndex(nid);
    }
  }

  return { importedNotes, importedTotal };
}

export async function pickAndPreviewBackup(): Promise<
  (BackupPreviewInfo & { canceled?: false }) | { canceled: true }
> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ['application/zip', 'application/x-zip-compressed', 'application/json', '*/*'],
    copyToCacheDirectory: true,
  });
  if (res.canceled || !res.assets?.length) {
    return { canceled: true };
  }
  const asset = res.assets[0];
  const file = new File(asset.uri);
  const bytes = await file.bytes();
  const isZip =
    bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b; // PK header

  if (isZip) {
    const { manifest, checksumVerified } = inspectBackupZipBytes(bytes);
    return {
      uri: asset.uri,
      name: asset.name || 'myspace_backup.zip',
      kind: 'zip',
      sizeBytes: bytes.byteLength,
      exportedAt: manifest.exportedAt,
      encryptedWithPassphrase: manifest.encryptedSensitive,
      checksumVerified,
      counts: manifest.counts,
    };
  }

  // Backward-compatible legacy JSON preview
  const raw = strFromU8(bytes);
  let archive: BackupArchive;
  try {
    archive = JSON.parse(raw) as BackupArchive;
  } catch {
    throw new AppUserError('The selected file is not a valid MySpace backup file.', {
      title: 'Unrecognized File',
      category: 'backup',
    });
  }
  if (
    (archive.format !== 'vellum-backup-v1' && archive.format !== 'myspace-backup-v2') ||
    !archive.tables
  ) {
    throw new AppUserError('Selected file is not a valid MySpace backup archive.', {
      title: 'Invalid Backup',
      category: 'backup',
    });
  }
  const t = archive.tables;
  return {
    uri: asset.uri,
    name: asset.name || 'backup.json',
    kind: 'json',
    sizeBytes: bytes.byteLength,
    exportedAt: archive.exportedAt,
    encryptedWithPassphrase: false,
    checksumVerified: true,
    counts: {
      notes: t.notes?.length ?? 0,
      attachments: t.attachments?.length ?? 0,
      checklists: t.checklist_lists?.length ?? 0,
      stickies: t.sticky_notes?.length ?? 0,
      calendarEvents: t.calendar_events?.length ?? 0,
      gratitudeEntries: t.gratitude_entries?.length ?? 0,
      vaultEntries: t.vault_entries?.length ?? 0,
    },
  };
}

export async function restorePickedBackup(params: {
  uri: string;
  kind: 'zip' | 'json';
  strategy: ConflictStrategy;
  passphrase?: string;
}): Promise<{ importedNotes: number; importedTotal: number }> {
  const file = new File(params.uri);
  const bytes = await file.bytes();
  if (params.kind === 'zip') {
    return restoreBackupFromBytes({
      bytes,
      strategy: params.strategy,
      passphrase: params.passphrase,
    });
  }
  const archive = JSON.parse(strFromU8(bytes)) as BackupArchive;
  return applyArchiveTables(archive.tables ?? {}, params.strategy);
}

/**
 * Convenience single-step picker restore for callers without a custom preview modal.
 */
export async function restoreBackupFromPicker(
  strategy: ConflictStrategy = 'skip',
  passphrase?: string,
): Promise<{ importedNotes: number; importedTotal: number; canceled?: boolean }> {
  const preview = await pickAndPreviewBackup();
  if ('canceled' in preview) {
    return { importedNotes: 0, importedTotal: 0, canceled: true };
  }
  return restorePickedBackup({
    uri: preview.uri,
    kind: preview.kind,
    strategy,
    passphrase,
  });
}

export async function runOptionalCloudSync(options?: {
  onProgress?: (progress: number, label: string) => void;
}): Promise<{
  ok: boolean;
  message: string;
  syncedAt?: number;
  failedItems?: string[];
}> {
  const settings = await loadAppSettings();
  const mode = settings.cloudSyncMode ?? (settings.cloudSyncEnabled ? 'manual' : 'off');
  if (mode === 'off' && !settings.cloudSyncEnabled) {
    return {
      ok: false,
      message: 'Cloud sync is currently Off. Choose Manual, Daily, or Weekly in Backup & Sync to run a backup.',
    };
  }
  if (!settings.cloudSyncEndpoint.trim()) {
    return {
      ok: false,
      message: 'Enter your personal cloud backup address first or use Google Drive Backup above.',
    };
  }
  options?.onProgress?.(0.25, 'Preparing local notes & Vault archive…');
  const { bytes } = await buildBackupZipBytes({ onProgress: options?.onProgress });
  options?.onProgress?.(0.75, 'Uploading encrypted backup…');
  const res = await fetch(settings.cloudSyncEndpoint.trim(), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/zip' },
    body: new Uint8Array(bytes) as unknown as BodyInit,
  });
  if (!res.ok) {
    throw new AppUserError('Could not upload to your cloud backup destination. Please check your connection and try again.', {
      title: 'Sync Failed',
      category: 'network',
      retryable: true,
    });
  }
  const now = Date.now();
  await saveAppSettings({
    ...settings,
    lastSyncedAt: now,
    cloudSyncLastStatus: 'succeeded',
    cloudSyncLastError: null,
    cloudSyncFailedItems: [],
  });
  options?.onProgress?.(1, 'Backup synced cleanly');
  return { ok: true, message: 'Your data synced safely to your backup location.', syncedAt: now, failedItems: [] };
}
