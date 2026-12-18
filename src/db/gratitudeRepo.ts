import { getDatabase } from './database';
import { GratitudeEntry, MoodType } from '../types/models';
import { createId } from '../utils/id';
import { toDateISO } from '../utils/date';
import { enqueueLocalSyncOp } from '../sync/mobileSyncStore';

interface GratitudeRow {
  id: string;
  content: string;
  date_iso: string;
  mood: string | null;
  category: string;
  note_id: string | null;
  created_at: number;
  updated_at: number;
}

function mapRow(r: GratitudeRow): GratitudeEntry {
  return {
    id: r.id,
    content: r.content,
    dateISO: r.date_iso,
    mood: (r.mood as MoodType) || null,
    category: r.category || 'general',
    noteId: r.note_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function addGratitudeEntry(input: {
  id?: string;
  content: string;
  dateISO?: string;
  mood?: MoodType | null;
  category?: string;
  noteId?: string | null;
}): Promise<GratitudeEntry> {
  const trimmed = input.content.trim();
  if (!trimmed) {
    throw new Error('Gratitude note cannot be empty');
  }
  const db = await getDatabase();
  const now = Date.now();
  const id = input.id ?? createId('grat');
  const dateISO = input.dateISO ?? toDateISO(new Date());
  const category = input.category?.trim() || 'general';

  await db.runAsync(
    `INSERT OR REPLACE INTO gratitude_entries (
      id, content, date_iso, mood, category, note_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    trimmed,
    dateISO,
    input.mood ?? null,
    category,
    input.noteId ?? null,
    now,
    now,
  );

  const createdEntry: GratitudeEntry = {
    id,
    content: trimmed,
    dateISO,
    mood: input.mood ?? null,
    category,
    noteId: input.noteId ?? null,
    createdAt: now,
    updatedAt: now,
  };
  enqueueLocalSyncOp('gratitude', id, 'upsert', createdEntry as unknown as Record<string, unknown>);
  return createdEntry;
}

export async function updateGratitudeEntry(
  id: string,
  updates: {
    content?: string;
    dateISO?: string;
    mood?: MoodType | null;
    category?: string;
  },
): Promise<GratitudeEntry | null> {
  const db = await getDatabase();
  const existing = await db.getFirstAsync<GratitudeRow>(
    'SELECT * FROM gratitude_entries WHERE id = ?',
    id,
  );
  if (!existing) return null;
  const now = Date.now();
  const nextContent = updates.content !== undefined ? updates.content.trim() : existing.content;
  if (!nextContent) return mapRow(existing);
  const nextDate = updates.dateISO ?? existing.date_iso;
  const nextMood = updates.mood !== undefined ? updates.mood : existing.mood;
  const nextCategory = updates.category?.trim() || existing.category;

  await db.runAsync(
    `UPDATE gratitude_entries
     SET content = ?, date_iso = ?, mood = ?, category = ?, updated_at = ?
     WHERE id = ?`,
    nextContent,
    nextDate,
    nextMood,
    nextCategory,
    now,
    id,
  );

  const updatedEntry: GratitudeEntry = {
    ...mapRow(existing),
    content: nextContent,
    dateISO: nextDate,
    mood: (nextMood as MoodType) || null,
    category: nextCategory,
    updatedAt: now,
  };
  enqueueLocalSyncOp('gratitude', id, 'upsert', updatedEntry as unknown as Record<string, unknown>);
  return updatedEntry;
}

export async function listGratitudeEntries(options?: {
  dateISO?: string;
  search?: string;
  limit?: number;
}): Promise<GratitudeEntry[]> {
  const db = await getDatabase();
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (options?.dateISO) {
    conditions.push('date_iso = ?');
    params.push(options.dateISO);
  }
  if (options?.search?.trim()) {
    conditions.push('LOWER(content) LIKE ?');
    params.push(`%${options.search.trim().toLowerCase()}%`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = options?.limit ? `LIMIT ${Math.max(1, Math.min(options.limit, 500))}` : '';
  const rows = await db.getAllAsync<GratitudeRow>(
    `SELECT * FROM gratitude_entries ${where} ORDER BY date_iso DESC, updated_at DESC ${limit}`,
    ...params,
  );
  return rows.map(mapRow);
}

export async function deleteGratitudeEntry(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM gratitude_entries WHERE id = ?', id);
  enqueueLocalSyncOp('gratitude', id, 'delete', { id });
}

/**
 * Keeps gratitude entries tied to a journal note in sync when editing inside NoteEditor.
 * Only replaces entries linked via note_id = noteId so standalone gratitude logs are untouched.
 */
export async function syncGratitudeForNote(
  noteId: string,
  items: string[],
  dateISO: string,
  mood?: MoodType | null,
): Promise<void> {
  const db = await getDatabase();
  const cleaned = items.map((s) => s.trim()).filter(Boolean);
  await db.withTransactionAsync(async () => {
    const parent = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM notes WHERE id = ?',
      noteId,
    );
    if (!parent) return;

    const existing = await db.getAllAsync<GratitudeRow>(
      'SELECT * FROM gratitude_entries WHERE note_id = ?',
      noteId,
    );
    const existingSet = new Set(existing.map((e) => e.content));
    const wantedSet = new Set(cleaned);

    for (const row of existing) {
      if (!wantedSet.has(row.content)) {
        await db.runAsync('DELETE FROM gratitude_entries WHERE id = ?', row.id);
      }
    }

    const now = Date.now();
    for (const text of cleaned) {
      if (!existingSet.has(text)) {
        await db.runAsync(
          `INSERT INTO gratitude_entries (
            id, content, date_iso, mood, category, note_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'journal', ?, ?, ?)`,
          createId('grat'),
          text,
          dateISO,
          mood ?? null,
          noteId,
          now,
          now,
        );
      }
    }
  });
}
