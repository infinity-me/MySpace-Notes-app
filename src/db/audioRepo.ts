import { File } from 'expo-file-system';
import { getDatabase } from './database';
import { AudioNoteRecord } from '../types/models';
import { createId } from '../utils/id';
import { createBlock } from '../utils/richText';
import { copyUriToPrivateAttachments } from '../services/attachments';
import { enqueueLocalSyncOp } from '../sync/mobileSyncStore';
import { saveNote } from './notesRepo';

let audioTableEnsured = false;

async function ensureAudioNotesTable(): Promise<void> {
  if (audioTableEnsured) return;
  const db = await getDatabase();
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS audio_notes (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL DEFAULT 'Voice Recording',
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
    CREATE INDEX IF NOT EXISTS idx_audio_notes_updated ON audio_notes(is_deleted, is_archived, updated_at DESC);
  `);
  audioTableEnsured = true;
}

export type AudioNoteFilter =
  | 'all'
  | 'pinned'
  | 'favourite'
  | 'archived'
  | 'hidden'
  | 'locked'
  | 'trash';

export type AudioNoteSort = 'updated_desc' | 'created_desc' | 'alpha' | 'duration_desc';

export interface InterruptedAudioDraft {
  uri: string;
  durationMs: number;
  waveform: number[];
  recordedAt: number;
}

interface AudioRow {
  id: string;
  title: string;
  audio_uri: string;
  duration_ms: number;
  size_bytes: number;
  waveform_json: string;
  transcript: string;
  linked_note_id: string | null;
  folder_id: string | null;
  category_id: string | null;
  tags_json: string;
  is_pinned: number;
  is_favourite: number;
  is_archived: number;
  is_hidden: number;
  is_locked: number;
  is_deleted: number;
  created_at: number;
  updated_at: number;
}

const DRAFT_KEY = 'audio_interrupted_draft_v2';

function parseNumArray(json: string): number[] {
  try {
    const arr = JSON.parse(json);
    return Array.isArray(arr) ? arr.map(Number).filter((n) => Number.isFinite(n)) : [];
  } catch {
    return [];
  }
}

function parseStrArray(json: string): string[] {
  try {
    const arr = JSON.parse(json);
    return Array.isArray(arr) ? arr.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function mapRow(r: AudioRow): AudioNoteRecord {
  return {
    id: r.id,
    title: r.title || 'Voice Recording',
    audioUri: r.audio_uri,
    durationMs: r.duration_ms ?? 0,
    sizeBytes: r.size_bytes ?? 0,
    waveform: parseNumArray(r.waveform_json),
    transcript: r.transcript ?? '',
    linkedNoteId: r.linked_note_id ?? null,
    folderId: r.folder_id ?? null,
    categoryId: r.category_id ?? null,
    tags: parseStrArray(r.tags_json),
    isPinned: Boolean(r.is_pinned),
    isFavourite: Boolean(r.is_favourite),
    isArchived: Boolean(r.is_archived),
    isHidden: Boolean(r.is_hidden),
    isLocked: Boolean(r.is_locked),
    isDeleted: Boolean(r.is_deleted),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listAudioNotes(opts?: {
  query?: string;
  filter?: AudioNoteFilter;
  folderId?: string | null;
  categoryId?: string | null;
  sort?: AudioNoteSort;
}): Promise<AudioNoteRecord[]> {
  await ensureAudioNotesTable();
  const db = await getDatabase();
  const filter = opts?.filter ?? 'all';
  const sort = opts?.sort ?? 'updated_desc';

  const where: string[] = [];
  const params: Array<string | number> = [];

  switch (filter) {
    case 'trash':
      where.push('is_deleted = 1');
      break;
    case 'archived':
      where.push('is_deleted = 0 AND is_archived = 1');
      break;
    case 'hidden':
      where.push('is_deleted = 0 AND is_hidden = 1');
      break;
    case 'locked':
      where.push('is_deleted = 0 AND is_locked = 1');
      break;
    case 'pinned':
      where.push('is_deleted = 0 AND is_archived = 0 AND is_hidden = 0 AND is_pinned = 1');
      break;
    case 'favourite':
      where.push('is_deleted = 0 AND is_archived = 0 AND is_hidden = 0 AND is_favourite = 1');
      break;
    default:
      where.push('is_deleted = 0 AND is_archived = 0 AND is_hidden = 0');
      break;
  }

  if (opts?.folderId) {
    where.push('folder_id = ?');
    params.push(opts.folderId);
  }
  if (opts?.categoryId) {
    where.push('category_id = ?');
    params.push(opts.categoryId);
  }
  if (opts?.query && opts.query.trim()) {
    const q = `%${opts.query.trim()}%`;
    where.push('(title LIKE ? OR transcript LIKE ? OR tags_json LIKE ?)');
    params.push(q, q, q);
  }

  const orderBy =
    sort === 'alpha'
      ? 'is_pinned DESC, LOWER(title) ASC'
      : sort === 'created_desc'
      ? 'is_pinned DESC, created_at DESC'
      : sort === 'duration_desc'
      ? 'is_pinned DESC, duration_ms DESC'
      : 'is_pinned DESC, updated_at DESC';

  const rows = await db.getAllAsync<AudioRow>(
    `SELECT * FROM audio_notes WHERE ${where.join(' AND ')} ORDER BY ${orderBy}`,
    ...params,
  );
  return rows.map(mapRow);
}

export async function getAudioNoteById(id: string): Promise<AudioNoteRecord | null> {
  await ensureAudioNotesTable();
  const db = await getDatabase();
  const row = await db.getFirstAsync<AudioRow>('SELECT * FROM audio_notes WHERE id = ?', id);
  return row ? mapRow(row) : null;
}

export async function createAudioNote(input: {
  id?: string;
  title?: string;
  tempUri: string;
  alreadyCopied?: boolean;
  durationMs: number;
  sizeBytes?: number;
  waveform: number[];
  transcript?: string;
  folderId?: string | null;
  categoryId?: string | null;
  tags?: string[];
}): Promise<AudioNoteRecord> {
  await ensureAudioNotesTable();
  const db = await getDatabase();
  const now = Date.now();
  const id = input.id ?? createId('aud');
  const title =
    input.title?.trim() ||
    `Voice Note ${new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

  let audioUri = input.tempUri.trim().startsWith('/')
    ? `file://${input.tempUri.trim()}`
    : input.tempUri.trim();
  let sizeBytes = input.sizeBytes ?? 0;
  if (!input.alreadyCopied) {
    const safeName = `${title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32)}_${id.slice(-4)}.m4a`;
    const copied = await copyUriToPrivateAttachments(audioUri, safeName);
    audioUri = copied.uri;
    sizeBytes = copied.sizeBytes;
  }

  const record: AudioNoteRecord = {
    id,
    title,
    audioUri,
    durationMs: Math.max(0, input.durationMs),
    sizeBytes,
    waveform:
      input.waveform.length > 0 ? input.waveform : [0.25, 0.5, 0.72, 0.4, 0.62, 0.35],
    transcript: input.transcript ?? '',
    linkedNoteId: null,
    folderId: input.folderId ?? null,
    categoryId: input.categoryId ?? null,
    tags: input.tags ?? [],
    isPinned: false,
    isFavourite: false,
    isArchived: false,
    isHidden: false,
    isLocked: false,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
  };

  await db.runAsync(
    `INSERT OR REPLACE INTO audio_notes (
      id, title, audio_uri, duration_ms, size_bytes, waveform_json, transcript,
      linked_note_id, folder_id, category_id, tags_json,
      is_pinned, is_favourite, is_archived, is_hidden, is_locked, is_deleted,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    record.id,
    record.title,
    record.audioUri,
    record.durationMs,
    record.sizeBytes,
    JSON.stringify(record.waveform),
    record.transcript,
    record.linkedNoteId,
    record.folderId,
    record.categoryId,
    JSON.stringify(record.tags),
    0,
    0,
    0,
    0,
    0,
    0,
    record.createdAt,
    record.updatedAt,
  );
  // Queue background sync non-blockingly; never abort or roll back local audio persistence.
  try {
    enqueueLocalSyncOp('audio_note', record.id, 'upsert', record as unknown as Record<string, unknown>);
  } catch {
    // Non-fatal
  }
  return record;
}

export async function updateAudioNoteMeta(
  id: string,
  patch: Partial<{
    title: string;
    transcript: string;
    folderId: string | null;
    categoryId: string | null;
    tags: string[];
    linkedNoteId: string | null;
  }>,
): Promise<void> {
  const existing = await getAudioNoteById(id);
  if (!existing) return;
  const db = await getDatabase();
  const next: AudioNoteRecord = {
    ...existing,
    ...patch,
    title: patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
    updatedAt: Date.now(),
  };
  await db.runAsync(
    `UPDATE audio_notes
       SET title = ?, transcript = ?, folder_id = ?, category_id = ?, tags_json = ?,
           linked_note_id = ?, updated_at = ?
     WHERE id = ?`,
    next.title,
    next.transcript,
    next.folderId,
    next.categoryId,
    JSON.stringify(next.tags),
    next.linkedNoteId,
    next.updatedAt,
    id,
  );
  try {
    enqueueLocalSyncOp('audio_note', id, 'upsert', next as unknown as Record<string, unknown>);
  } catch {
    // Non-fatal
  }
}

export async function toggleAudioNoteFlag(
  id: string,
  flag: 'is_pinned' | 'is_favourite' | 'is_archived' | 'is_hidden' | 'is_locked' | 'is_deleted',
  value: boolean,
): Promise<void> {
  await ensureAudioNotesTable();
  const db = await getDatabase();
  await db.runAsync(
    `UPDATE audio_notes SET ${flag} = ?, updated_at = ? WHERE id = ?`,
    value ? 1 : 0,
    Date.now(),
    id,
  );
  try {
    const updated = await getAudioNoteById(id);
    if (updated) {
      enqueueLocalSyncOp('audio_note', id, 'upsert', updated as unknown as Record<string, unknown>);
    }
  } catch {
    // Non-fatal
  }
}

export async function duplicateAudioNote(id: string): Promise<AudioNoteRecord | null> {
  const src = await getAudioNoteById(id);
  if (!src) return null;
  try {
    return await createAudioNote({
      title: `${src.title} (Copy)`,
      tempUri: src.audioUri,
      durationMs: src.durationMs,
      sizeBytes: src.sizeBytes,
      waveform: src.waveform,
      transcript: src.transcript,
      folderId: src.folderId,
      categoryId: src.categoryId,
      tags: src.tags,
    });
  } catch {
    return createAudioNote({
      title: `${src.title} (Copy)`,
      tempUri: src.audioUri,
      alreadyCopied: true,
      durationMs: src.durationMs,
      sizeBytes: src.sizeBytes,
      waveform: src.waveform,
      transcript: src.transcript,
      folderId: src.folderId,
      categoryId: src.categoryId,
      tags: src.tags,
    });
  }
}

export async function deleteAudioNoteForever(id: string): Promise<void> {
  const existing = await getAudioNoteById(id);
  const db = await getDatabase();
  await db.runAsync('DELETE FROM audio_notes WHERE id = ?', id);
  try {
    enqueueLocalSyncOp('audio_note', id, 'delete', { id });
  } catch {
    // Non-fatal
  }
  if (existing?.audioUri) {
    try {
      const f = new File(existing.audioUri);
      if (f.exists) f.delete();
    } catch {
      // Ignore cleanup issues
    }
  }
}

export async function transcribeAudioNoteToNewNote(
  audioId: string,
  transcriptText: string,
): Promise<string | null> {
  const src = await getAudioNoteById(audioId);
  if (!src) return null;
  const cleanText = transcriptText.trim() || src.transcript.trim();
  const noteTitle = `${src.title} — Transcript`;
  const savedId = await saveNote({
    title: noteTitle,
    kind: 'note',
    folderId: src.folderId,
    categoryId: src.categoryId,
    document: {
      version: 1,
      blocks: [createBlock('paragraph', cleanText || '(Empty transcript)')],
    },
  });
  await updateAudioNoteMeta(audioId, {
    transcript: cleanText,
    linkedNoteId: savedId,
  });
  return savedId;
}

export async function saveInterruptedAudioDraft(
  draft: InterruptedAudioDraft | null,
): Promise<void> {
  const db = await getDatabase();
  if (!draft) {
    await db.runAsync('DELETE FROM app_settings WHERE key = ?', DRAFT_KEY);
    return;
  }
  await db.runAsync(
    'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
    DRAFT_KEY,
    JSON.stringify(draft),
  );
}

export async function loadInterruptedAudioDraft(): Promise<InterruptedAudioDraft | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    DRAFT_KEY,
  );
  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value) as InterruptedAudioDraft;
    if (!parsed?.uri) return null;
    try {
      const f = new File(parsed.uri);
      if (!f.exists) {
        await saveInterruptedAudioDraft(null);
        return null;
      }
    } catch {
      // Keep draft URI if existence check throws on content:// URI
    }
    return parsed;
  } catch {
    return null;
  }
}
