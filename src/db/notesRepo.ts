import { getDatabase } from './database';
import {
  AttachmentItem,
  JournalPeriod,
  LinkPreviewItem,
  MoodType,
  NoteAppearance,
  NoteKind,
  NoteListItem,
  NoteRecord,
  NotesQueryOptions,
  PreviewMode,
  LayoutMode,
  RichDocument,
  Tag,
} from '../types/models';
import { createId } from '../utils/id';
import {
  computeChecklistSummary,
  computeExcerpt,
  computeWordCount,
  createEmptyDocument,
  documentToPlainText,
} from '../utils/richText';
import { decryptStringAESGCM, encryptStringAESGCM } from '../security/crypto';
import { syncGratitudeForNote } from './gratitudeRepo';
import { toDateISO } from '../utils/date';
import { enqueueLocalSyncOp } from '../sync/mobileSyncStore';

const DEFAULT_APPEARANCE: NoteAppearance = {
  backgroundType: 'default',
};

interface NoteProjectionRow {
  id: string;
  title: string;
  excerpt: string;
  kind: string;
  folder_id: string | null;
  category_id: string | null;
  color_hex: string | null;
  is_pinned: number;
  is_favourite: number;
  is_archived: number;
  is_locked: number;
  is_hidden: number;
  is_deleted: number;
  deleted_at: number | null;
  preview_override: string | null;
  layout_override: string | null;
  appearance_json: string;
  mood: string | null;
  event_date: string | null;
  location_name: string | null;
  memory_type: string | null;
  journal_period: string | null;
  checklist_done: number;
  checklist_total: number;
  attachment_count: number;
  cover_thumbnail_uri: string | null;
  has_audio: number;
  has_pdf: number;
  has_links: number;
  is_shared: number;
  word_count: number;
  is_sample: number;
  sort_order: number;
  priority?: string;
  last_accessed_at?: number;
  revision?: number;
  reminder_at: number | null;
  notification_id: string | null;
  created_at: number;
  updated_at: number;
}

const PROJECTION_COLUMNS = `
  n.id, n.title, n.excerpt, n.kind, n.folder_id, n.category_id, n.color_hex,
  n.is_pinned, n.is_favourite, n.is_archived, n.is_locked, n.is_hidden, n.is_deleted,
  n.deleted_at, n.preview_override, n.layout_override, n.appearance_json, n.mood,
  n.event_date, n.location_name, n.memory_type, n.journal_period, n.checklist_done,
  n.checklist_total, n.attachment_count, n.cover_thumbnail_uri, n.has_audio, n.has_pdf,
  n.has_links, n.is_shared, n.word_count, n.is_sample, n.sort_order,
  n.priority, n.last_accessed_at, n.revision,
  n.reminder_at, n.notification_id, n.created_at, n.updated_at
`;

async function loadTagsByNoteIds(noteIds: string[]): Promise<Map<string, Tag[]>> {
  const map = new Map<string, Tag[]>();
  if (noteIds.length === 0) return map;
  const db = await getDatabase();
  const placeholders = noteIds.map(() => '?').join(',');
  const rows = await db.getAllAsync<{
    note_id: string;
    id: string;
    name: string;
    color_hex: string;
  }>(
    `SELECT nt.note_id, t.id, t.name, t.color_hex
     FROM note_tags nt
     JOIN tags t ON t.id = nt.tag_id
     WHERE nt.note_id IN (${placeholders})
     ORDER BY t.name ASC`,
    ...noteIds,
  );
  for (const r of rows) {
    const arr = map.get(r.note_id) ?? [];
    arr.push({ id: r.id, name: r.name, colorHex: r.color_hex });
    map.set(r.note_id, arr);
  }
  return map;
}

function mapProjectionRow(r: NoteProjectionRow, tags: Tag[]): NoteListItem {
  let appearance: NoteAppearance = DEFAULT_APPEARANCE;
  try {
    appearance = { ...DEFAULT_APPEARANCE, ...JSON.parse(r.appearance_json || '{}') };
  } catch {
    appearance = DEFAULT_APPEARANCE;
  }
  const locked = Boolean(r.is_locked);
  return {
    id: r.id,
    title: r.title,
    excerpt: locked ? '' : r.excerpt,
    kind: r.kind as NoteKind,
    folderId: r.folder_id,
    categoryId: r.category_id,
    colorHex: r.color_hex,
    isPinned: Boolean(r.is_pinned),
    isFavourite: Boolean(r.is_favourite),
    isArchived: Boolean(r.is_archived),
    isLocked: locked,
    isHidden: Boolean(r.is_hidden),
    isDeleted: Boolean(r.is_deleted),
    deletedAt: r.deleted_at,
    previewOverride: (r.preview_override as PreviewMode | null) ?? null,
    layoutOverride: (r.layout_override as LayoutMode | null) ?? null,
    appearance,
    mood: (r.mood as MoodType | null) ?? null,
    eventDate: r.event_date,
    locationName: r.location_name,
    memoryType: r.memory_type,
    journalPeriod: (r.journal_period as JournalPeriod | null) ?? null,
    checklistDone: r.checklist_done,
    checklistTotal: r.checklist_total,
    attachmentCount: r.attachment_count,
    coverThumbnailUri: locked ? null : r.cover_thumbnail_uri,
    hasAudio: Boolean(r.has_audio),
    hasPdf: Boolean(r.has_pdf),
    hasLinks: Boolean(r.has_links),
    isShared: Boolean(r.is_shared),
    wordCount: r.word_count,
    isSample: Boolean(r.is_sample),
    sortOrder: r.sort_order,
    priority: (r.priority as 'low' | 'medium' | 'high' | 'urgent' | undefined) ?? 'medium',
    lastAccessedAt: r.last_accessed_at ?? r.updated_at,
    revision: r.revision ?? 1,
    reminderAt: r.reminder_at ?? null,
    notificationId: r.notification_id ?? null,
    tags,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function buildFtsQuery(raw: string): string {
  const tokens = raw
    .trim()
    .replace(/['"*()^:]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `${t}*`).join(' ');
}

export async function refreshNoteFtsIndex(noteId: string): Promise<void> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{
    id: string;
    title: string;
    plain_text: string;
    is_locked: number;
    is_hidden: number;
    is_deleted: number;
  }>(
    'SELECT id, title, plain_text, is_locked, is_hidden, is_deleted FROM notes WHERE id = ?',
    noteId,
  );
  await db.runAsync('DELETE FROM notes_fts WHERE note_id = ?', noteId);
  if (!row || row.is_deleted || row.is_locked) {
    // Locked or deleted notes never store searchable plaintext in FTS
    return;
  }
  const tagRows = await db.getAllAsync<{ name: string }>(
    'SELECT t.name FROM note_tags nt JOIN tags t ON t.id = nt.tag_id WHERE nt.note_id = ?',
    noteId,
  );
  const attRows = await db.getAllAsync<{ name: string; transcript: string; caption: string }>(
    'SELECT name, transcript, caption FROM attachments WHERE note_id = ?',
    noteId,
  );
  const linkRows = await db.getAllAsync<{ title: string; url: string }>(
    'SELECT title, url FROM note_links WHERE note_id = ?',
    noteId,
  );
  const tagsText = tagRows.map((t) => t.name).join(' ');
  const attsText = attRows
    .map((a) => `${a.name} ${a.caption} ${a.transcript}`)
    .join(' ');
  const linksText = linkRows.map((l) => `${l.title} ${l.url}`).join(' ');
  await db.runAsync(
    'INSERT INTO notes_fts (note_id, title, plain_text, tags_text, attachments_text, links_text) VALUES (?, ?, ?, ?, ?, ?)',
    noteId,
    row.title,
    row.plain_text,
    tagsText,
    attsText,
    linksText,
  );
}

export async function queryNoteListItems(
  options: NotesQueryOptions = {},
): Promise<NoteListItem[]> {
  const db = await getDatabase();
  const where: string[] = [];
  const params: (string | number)[] = [];
  let joinClause = '';

  const smartView = options.smartView ?? 'all';

  if (smartView === 'trash') {
    where.push('n.is_deleted = 1');
  } else {
    where.push('n.is_deleted = 0');
  }

  if (smartView === 'archived') {
    where.push('n.is_archived = 1');
  } else if (smartView !== 'trash') {
    where.push('n.is_archived = 0');
  }

  if (smartView === 'hidden') {
    where.push('n.is_hidden = 1');
  } else if (!options.includeHidden && smartView !== 'trash') {
    where.push('n.is_hidden = 0');
  }

  // Exclude private folder contents unless viewing a specific folder
  if (!options.folderId && !options.includeHidden) {
    where.push(
      '(n.folder_id IS NULL OR NOT EXISTS (SELECT 1 FROM folders f WHERE f.id = n.folder_id AND f.is_private = 1))',
    );
  }

  switch (smartView) {
    case 'pinned':
      where.push('n.is_pinned = 1');
      break;
    case 'favourites':
      where.push('n.is_favourite = 1');
      break;
    case 'locked':
      where.push('n.is_locked = 1');
      break;
    case 'attachments':
      where.push('n.attachment_count > 0');
      break;
    case 'audio':
      where.push('n.has_audio = 1');
      break;
    case 'pdf':
      where.push('n.has_pdf = 1');
      break;
    case 'shared':
      where.push('n.is_shared = 1');
      break;
    case 'no_folder':
      where.push('n.folder_id IS NULL');
      break;
    case 'memories':
      where.push("n.kind = 'memory'");
      break;
    case 'stories':
      where.push("n.kind = 'story'");
      break;
    case 'journal':
      where.push("n.kind = 'journal'");
      break;
  }

  if (options.folderId) {
    where.push('n.folder_id = ?');
    params.push(options.folderId);
  } else if (
    options.rootOnly &&
    smartView !== 'trash' &&
    smartView !== 'archived'
  ) {
    where.push('n.folder_id IS NULL');
  }
  if (options.categoryId) {
    where.push('n.category_id = ?');
    params.push(options.categoryId);
  }
  if (options.colorHex) {
    where.push('n.color_hex = ?');
    params.push(options.colorHex);
  }
  if (options.eventDate) {
    where.push('n.event_date = ?');
    params.push(options.eventDate);
  }
  if (options.kind) {
    where.push('n.kind = ?');
    params.push(options.kind);
  }
  if (options.tagId) {
    joinClause += ' JOIN note_tags nt_filter ON nt_filter.note_id = n.id';
    where.push('nt_filter.tag_id = ?');
    params.push(options.tagId);
  }
  if (options.collectionId) {
    joinClause += ' JOIN collection_notes cn_filter ON cn_filter.note_id = n.id';
    where.push('cn_filter.collection_id = ?');
    params.push(options.collectionId);
  }
  if (options.smartFilter) {
    const sf = options.smartFilter;
    if (sf.kinds && sf.kinds.length > 0) {
      where.push(`n.kind IN (${sf.kinds.map(() => '?').join(',')})`);
      params.push(...sf.kinds);
    }
    if (sf.categoryIds && sf.categoryIds.length > 0) {
      where.push(`n.category_id IN (${sf.categoryIds.map(() => '?').join(',')})`);
      params.push(...sf.categoryIds);
    }
    if (sf.favouriteOnly) where.push('n.is_favourite = 1');
    if (sf.pinnedOnly) where.push('n.is_pinned = 1');
    if (sf.hasAttachments) where.push('n.attachment_count > 0');
    if (sf.hasAudio) where.push('n.has_audio = 1');
    if (sf.hasPdf) where.push('n.has_pdf = 1');
    if (sf.dateDaysBack && sf.dateDaysBack > 0) {
      where.push('n.updated_at >= ?');
      params.push(Date.now() - sf.dateDaysBack * 86_400_000);
    }
  }

  const ftsQuery = options.search ? buildFtsQuery(options.search) : '';
  if (ftsQuery) {
    joinClause += ' JOIN notes_fts fts ON fts.note_id = n.id';
    where.push('notes_fts MATCH ?');
    params.push(ftsQuery);
  }

  let orderBy = 'n.is_pinned DESC, n.updated_at DESC';
  const sort = smartView === 'recent_created' ? 'created_desc' : options.sortBy ?? 'pinned_first';
  const pinPrefix =
    options.pinnedFirst === true && sort !== 'pinned_first' ? 'n.is_pinned DESC, ' : '';
  switch (sort) {
    case 'updated_desc':
      orderBy = `${pinPrefix}n.updated_at DESC`;
      break;
    case 'updated_asc':
      orderBy = `${pinPrefix}n.updated_at ASC`;
      break;
    case 'created_desc':
      orderBy = `${pinPrefix}n.created_at DESC`;
      break;
    case 'created_asc':
      orderBy = `${pinPrefix}n.created_at ASC`;
      break;
    case 'alpha_asc':
      orderBy = `${pinPrefix}LOWER(n.title) ASC, n.updated_at DESC`;
      break;
    case 'alpha_desc':
      orderBy = `${pinPrefix}LOWER(n.title) DESC, n.updated_at DESC`;
      break;
    case 'custom_order':
      orderBy = `${pinPrefix}n.sort_order ASC, n.updated_at DESC`;
      break;
    case 'color':
      orderBy = `${pinPrefix}COALESCE(n.color_hex, "zzzz") ASC, n.updated_at DESC`;
      break;
    case 'category':
      orderBy = `${pinPrefix}COALESCE(n.category_id, "zzzz") ASC, n.updated_at DESC`;
      break;
    case 'priority':
      orderBy = `${pinPrefix}CASE COALESCE(n.priority, 'medium') WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END ASC, n.updated_at DESC`;
      break;
    case 'kind':
      orderBy = `${pinPrefix}n.kind ASC, n.updated_at DESC`;
      break;
    case 'recent_accessed':
      orderBy = `${pinPrefix}COALESCE(NULLIF(n.last_accessed_at, 0), n.updated_at) DESC`;
      break;
    case 'pinned_first':
    default:
      orderBy = 'n.is_pinned DESC, n.updated_at DESC';
  }

  const limit = options.limit ?? 300;
  const offset = options.offset ?? 0;
  params.push(limit, offset);

  const sql = `
    SELECT DISTINCT ${PROJECTION_COLUMNS}
    FROM notes n
    ${joinClause}
    WHERE ${where.join(' AND ')}
    ORDER BY ${orderBy}
    LIMIT ? OFFSET ?
  `;
  const rows = await db.getAllAsync<NoteProjectionRow>(sql, ...params);
  const tagsMap = await loadTagsByNoteIds(rows.map((r) => r.id));
  return rows.map((r) => mapProjectionRow(r, tagsMap.get(r.id) ?? []));
}

export async function getNoteById(
  id: string,
  masterKey?: Uint8Array | null,
): Promise<NoteRecord | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<
    NoteProjectionRow & {
      document_json: string;
      encrypted_payload: string | null;
      gratitude_json: string;
      goal_text: string;
      habit_notes: string;
      prompt_used: string;
    }
  >('SELECT * FROM notes WHERE id = ?', id);
  if (!row) return null;

  const tagsMap = await loadTagsByNoteIds([id]);
  const base = mapProjectionRow(row, tagsMap.get(id) ?? []);

  let doc: RichDocument = createEmptyDocument();
  let title = row.title;
  let excerpt = row.excerpt;
  let gratitudeItems: string[] = [];
  let goalText = row.goal_text || '';
  let habitNotes = row.habit_notes || '';

  if (row.is_locked && row.encrypted_payload && masterKey) {
    try {
      const jsonStr = decryptStringAESGCM(
        row.encrypted_payload,
        masterKey,
        `vellum:note:${id}`,
      );
      const dec = JSON.parse(jsonStr) as {
        title: string;
        document: RichDocument;
        gratitudeItems?: string[];
        goalText?: string;
        habitNotes?: string;
      };
      title = dec.title;
      doc = dec.document;
      excerpt = computeExcerpt(doc);
      gratitudeItems = dec.gratitudeItems ?? [];
      goalText = dec.goalText ?? '';
      habitNotes = dec.habitNotes ?? '';
    } catch {
      doc = createEmptyDocument();
    }
  } else if (!row.is_locked) {
    try {
      doc = JSON.parse(row.document_json || '{}') as RichDocument;
      if (!doc || !Array.isArray(doc.blocks)) doc = createEmptyDocument();
    } catch {
      doc = createEmptyDocument();
    }
    try {
      gratitudeItems = JSON.parse(row.gratitude_json || '[]') as string[];
    } catch {
      gratitudeItems = [];
    }
  }

  const attRows = await db.getAllAsync<{
    id: string;
    note_id: string;
    type: string;
    uri: string;
    thumbnail_uri: string | null;
    name: string;
    mime_type: string;
    size_bytes: number;
    caption: string;
    duration_ms: number;
    waveform_json: string;
    transcript: string;
    sort_order: number;
    created_at: number;
  }>('SELECT * FROM attachments WHERE note_id = ? ORDER BY sort_order ASC, created_at ASC', id);

  const attachments: AttachmentItem[] = attRows.map((a) => ({
    id: a.id,
    noteId: a.note_id,
    type: a.type as AttachmentItem['type'],
    uri: a.uri,
    thumbnailUri: a.thumbnail_uri,
    name: a.name,
    mimeType: a.mime_type,
    sizeBytes: a.size_bytes,
    caption: a.caption,
    durationMs: a.duration_ms,
    waveform: JSON.parse(a.waveform_json || '[]') as number[],
    transcript: a.transcript,
    sortOrder: a.sort_order,
    createdAt: a.created_at,
  }));

  const linkRows = await db.getAllAsync<{
    id: string;
    note_id: string;
    url: string;
    title: string;
    description: string;
    image_url: string | null;
    domain: string;
    created_at: number;
  }>('SELECT * FROM note_links WHERE note_id = ? ORDER BY created_at DESC', id);

  const links: LinkPreviewItem[] = linkRows.map((l) => ({
    id: l.id,
    noteId: l.note_id,
    url: l.url,
    title: l.title,
    description: l.description,
    imageUrl: l.image_url ?? undefined,
    domain: l.domain,
    createdAt: l.created_at,
  }));

  return {
    ...base,
    title,
    excerpt,
    document: doc,
    encryptedPayload: row.encrypted_payload,
    attachments,
    links,
    gratitudeItems,
    goalText,
    habitNotes,
    promptUsed: row.prompt_used || '',
  };
}

export interface SaveNoteInput {
  id?: string;
  title: string;
  document: RichDocument;
  kind?: NoteKind;
  folderId?: string | null;
  categoryId?: string | null;
  colorHex?: string | null;
  isPinned?: boolean;
  isFavourite?: boolean;
  isLocked?: boolean;
  isHidden?: boolean;
  previewOverride?: PreviewMode | null;
  layoutOverride?: LayoutMode | null;
  appearance?: NoteAppearance;
  mood?: MoodType | null;
  eventDate?: string | null;
  locationName?: string | null;
  memoryType?: string | null;
  journalPeriod?: JournalPeriod | null;
  gratitudeItems?: string[];
  goalText?: string;
  habitNotes?: string;
  promptUsed?: string;
  tagIds?: string[];
  reminderAt?: number | null;
  notificationId?: string | null;
  isSample?: boolean;
  masterKey?: Uint8Array | null;
}

export async function saveNote(input: SaveNoteInput): Promise<string> {
  const db = await getDatabase();
  const id = input.id ?? createId('note');
  const now = Date.now();
  const existing = await db.getFirstAsync<{
    id: string;
    created_at: number;
    is_locked: number;
    sort_order: number;
  }>('SELECT id, created_at, is_locked, sort_order FROM notes WHERE id = ?', id);

  const isLocked = input.isLocked ?? Boolean(existing?.is_locked);
  const plainText = documentToPlainText(input.document);
  const excerpt = computeExcerpt(input.document);
  const wordCount = computeWordCount(input.document);
  const checklistSummary = computeChecklistSummary(input.document);

  let storedTitle = input.title;
  let storedExcerpt = excerpt;
  let storedPlain = plainText;
  let storedDocJson = JSON.stringify(input.document);
  let encryptedPayload: string | null = null;
  let storedGratitude = JSON.stringify(input.gratitudeItems ?? []);
  let storedGoal = input.goalText ?? '';
  let storedHabit = input.habitNotes ?? '';

  if (isLocked && input.masterKey) {
    const secretBundle = JSON.stringify({
      title: input.title,
      document: input.document,
      gratitudeItems: input.gratitudeItems ?? [],
      goalText: input.goalText ?? '',
      habitNotes: input.habitNotes ?? '',
    });
    encryptedPayload = encryptStringAESGCM(
      secretBundle,
      input.masterKey,
      `vellum:note:${id}`,
    );
    // Keep title label generic in SQLite so locked titles don't leak either unless unlocked
    storedTitle = input.title.trim() ? 'Locked Note' : 'Locked Note';
    storedExcerpt = '';
    storedPlain = '';
    storedDocJson = '{}';
    storedGratitude = '[]';
    storedGoal = '';
    storedHabit = '';
  }

  await db.withTransactionAsync(async () => {
    if (existing) {
      await db.runAsync(
        `UPDATE notes SET
          title = ?, excerpt = ?, plain_text = ?, document_json = ?, encrypted_payload = COALESCE(?, encrypted_payload),
          kind = COALESCE(?, kind), folder_id = ?, category_id = ?, color_hex = ?,
          is_pinned = COALESCE(?, is_pinned), is_favourite = COALESCE(?, is_favourite),
          is_locked = ?, is_hidden = COALESCE(?, is_hidden),
          preview_override = ?, layout_override = ?, appearance_json = ?,
          mood = ?, event_date = ?, location_name = ?, memory_type = ?, journal_period = ?,
          gratitude_json = ?, goal_text = ?, habit_notes = ?, prompt_used = COALESCE(?, prompt_used),
          checklist_done = ?, checklist_total = ?, word_count = ?, updated_at = ?
        WHERE id = ?`,
        storedTitle,
        storedExcerpt,
        storedPlain,
        storedDocJson,
        encryptedPayload,
        input.kind ?? null,
        input.folderId ?? null,
        input.categoryId ?? null,
        input.colorHex ?? null,
        input.isPinned !== undefined ? (input.isPinned ? 1 : 0) : null,
        input.isFavourite !== undefined ? (input.isFavourite ? 1 : 0) : null,
        isLocked ? 1 : 0,
        input.isHidden !== undefined ? (input.isHidden ? 1 : 0) : null,
        input.previewOverride ?? null,
        input.layoutOverride ?? null,
        JSON.stringify(input.appearance ?? DEFAULT_APPEARANCE),
        input.mood ?? null,
        input.eventDate ?? null,
        input.locationName ?? null,
        input.memoryType ?? null,
        input.journalPeriod ?? null,
        storedGratitude,
        storedGoal,
        storedHabit,
        input.promptUsed ?? null,
        checklistSummary.done,
        checklistSummary.total,
        wordCount,
        now,
        id,
      );
    } else {
      await db.runAsync(
        `INSERT INTO notes (
          id, title, excerpt, plain_text, document_json, encrypted_payload,
          kind, folder_id, category_id, color_hex,
          is_pinned, is_favourite, is_archived, is_locked, is_hidden, is_deleted,
          preview_override, layout_override, appearance_json,
          mood, event_date, location_name, memory_type, journal_period,
          gratitude_json, goal_text, habit_notes, prompt_used,
          checklist_done, checklist_total, word_count, is_sample, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        storedTitle,
        storedExcerpt,
        storedPlain,
        storedDocJson,
        encryptedPayload,
        input.kind ?? 'note',
        input.folderId ?? null,
        input.categoryId ?? null,
        input.colorHex ?? null,
        input.isPinned ? 1 : 0,
        input.isFavourite ? 1 : 0,
        isLocked ? 1 : 0,
        input.isHidden ? 1 : 0,
        input.previewOverride ?? null,
        input.layoutOverride ?? null,
        JSON.stringify(input.appearance ?? DEFAULT_APPEARANCE),
        input.mood ?? null,
        input.eventDate ?? null,
        input.locationName ?? null,
        input.memoryType ?? null,
        input.journalPeriod ?? null,
        storedGratitude,
        storedGoal,
        storedHabit,
        input.promptUsed ?? '',
        checklistSummary.done,
        checklistSummary.total,
        wordCount,
        input.isSample ? 1 : 0,
        0,
        now,
        now,
      );
    }

    if (input.tagIds) {
      await db.runAsync('DELETE FROM note_tags WHERE note_id = ?', id);
      for (const tid of input.tagIds) {
        await db.runAsync(
          'INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?, ?)',
          id,
          tid,
        );
      }
    }
  });

  await refreshNoteFtsIndex(id);
  if (!isLocked && input.gratitudeItems !== undefined) {
    await syncGratitudeForNote(
      id,
      input.gratitudeItems,
      input.eventDate ?? toDateISO(new Date()),
      input.mood,
    );
  }
  enqueueLocalSyncOp('note', id, 'upsert', {
    kind: input.kind ?? 'note',
    title: isLocked ? 'Locked Note' : input.title ?? '',
    excerpt: isLocked ? '' : computeExcerpt(input.document),
    documentJson: isLocked ? '' : JSON.stringify(input.document),
    plainText: isLocked ? '' : documentToPlainText(input.document),
    wordCount: isLocked ? 0 : computeWordCount(input.document),
    folderId: input.folderId ?? null,
    categoryId: input.categoryId ?? null,
    isPinned: Boolean(input.isPinned),
    isFavourite: Boolean(input.isFavourite),
    isLocked,
    isHidden: Boolean(input.isHidden),
    appearanceJson: JSON.stringify(input.appearance ?? DEFAULT_APPEARANCE),
    mood: input.mood ?? null,
    eventDate: input.eventDate ?? null,
    updatedAt: Date.now(),
  });
  return id;
}

async function updateAttachmentStatsInTx(
  db: Awaited<ReturnType<typeof getDatabase>>,
  noteId: string,
): Promise<void> {
  const atts = await db.getAllAsync<{
    type: string;
    thumbnail_uri: string | null;
    uri: string;
  }>('SELECT type, thumbnail_uri, uri FROM attachments WHERE note_id = ? ORDER BY sort_order ASC', noteId);
  const linkRow = await db.getFirstAsync<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM note_links WHERE note_id = ?',
    noteId,
  );
  const firstImg = atts.find((a) => a.type === 'image');
  const cover = firstImg ? firstImg.thumbnail_uri || firstImg.uri : null;
  const hasAudio = atts.some((a) => a.type === 'audio') ? 1 : 0;
  const hasPdf = atts.some((a) => a.type === 'pdf') ? 1 : 0;
  const hasLinks = (linkRow?.cnt ?? 0) > 0 ? 1 : 0;

  await db.runAsync(
    `UPDATE notes SET
      attachment_count = ?, cover_thumbnail_uri = ?, has_audio = ?, has_pdf = ?, has_links = ?, updated_at = ?
     WHERE id = ?`,
    atts.length,
    cover,
    hasAudio,
    hasPdf,
    hasLinks,
    Date.now(),
    noteId,
  );
}

/**
 * Guarantees a parent note row exists in the `notes` table before inserting child rows
 * (attachments, links) so PRAGMA foreign_keys = ON is always satisfied cleanly.
 */
async function ensureNoteRowInTx(
  db: Awaited<ReturnType<typeof getDatabase>>,
  noteId: string,
  parentContext?: Partial<SaveNoteInput>,
): Promise<void> {
  const existing = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM notes WHERE id = ?',
    noteId,
  );
  if (existing) return;

  const now = Date.now();
  const doc = parentContext?.document ?? createEmptyDocument();
  const appearance = parentContext?.appearance ?? DEFAULT_APPEARANCE;
  await db.runAsync(
    `INSERT INTO notes (
      id, title, excerpt, plain_text, document_json, encrypted_payload,
      kind, folder_id, category_id, color_hex,
      is_pinned, is_favourite, is_archived, is_locked, is_hidden, is_deleted,
      preview_override, layout_override, appearance_json,
      mood, event_date, location_name, memory_type, journal_period,
      gratitude_json, goal_text, habit_notes, prompt_used,
      checklist_done, checklist_total, word_count, is_sample, sort_order,
      reminder_at, notification_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, NULL, NULL, ?, ?, ?, NULL, NULL, NULL, '[]', '', '', '', 0, 0, 0, 0, 0, NULL, NULL, ?, ?)`,
    noteId,
    parentContext?.title ?? '',
    computeExcerpt(doc),
    documentToPlainText(doc),
    JSON.stringify(doc),
    parentContext?.kind ?? 'note',
    parentContext?.folderId ?? null,
    parentContext?.categoryId ?? null,
    parentContext?.colorHex ?? null,
    JSON.stringify(appearance),
    parentContext?.mood ?? null,
    parentContext?.eventDate ?? null,
    now,
    now,
  );
}

export async function syncNoteAttachmentStats(noteId: string): Promise<void> {
  const db = await getDatabase();
  await updateAttachmentStatsInTx(db, noteId);
  await refreshNoteFtsIndex(noteId);
}

export async function addAttachmentRecord(
  att: Omit<AttachmentItem, 'id' | 'createdAt'>,
  parentContext?: Partial<SaveNoteInput>,
): Promise<AttachmentItem> {
  if (!att.noteId?.trim()) {
    throw new Error('Cannot attach file without a valid note ID');
  }
  const db = await getDatabase();
  const item: AttachmentItem = {
    ...att,
    id: createId('att'),
    createdAt: Date.now(),
  };
  await db.withTransactionAsync(async () => {
    await ensureNoteRowInTx(db, item.noteId, parentContext);
    await db.runAsync(
      `INSERT INTO attachments (
        id, note_id, type, uri, thumbnail_uri, name, mime_type, size_bytes,
        caption, duration_ms, waveform_json, transcript, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      item.id,
      item.noteId,
      item.type,
      item.uri,
      item.thumbnailUri ?? null,
      item.name,
      item.mimeType,
      item.sizeBytes,
      item.caption ?? '',
      item.durationMs ?? 0,
      JSON.stringify(item.waveform ?? []),
      item.transcript ?? '',
      item.sortOrder,
      item.createdAt,
    );
    await updateAttachmentStatsInTx(db, item.noteId);
  });
  await refreshNoteFtsIndex(item.noteId);
  return item;
}

export async function updateAttachmentMeta(
  id: string,
  noteId: string,
  patch: Partial<Pick<AttachmentItem, 'caption' | 'name' | 'transcript' | 'sortOrder'>>,
): Promise<void> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{
    caption: string;
    name: string;
    transcript: string;
    sort_order: number;
  }>('SELECT caption, name, transcript, sort_order FROM attachments WHERE id = ?', id);
  if (!row) return;
  await db.runAsync(
    'UPDATE attachments SET caption = ?, name = ?, transcript = ?, sort_order = ? WHERE id = ?',
    patch.caption ?? row.caption,
    patch.name ?? row.name,
    patch.transcript ?? row.transcript,
    patch.sortOrder ?? row.sort_order,
    id,
  );
  await syncNoteAttachmentStats(noteId);
}

export async function reorderAttachments(
  noteId: string,
  orderedIds: string[],
): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < orderedIds.length; i++) {
      await db.runAsync(
        'UPDATE attachments SET sort_order = ? WHERE id = ? AND note_id = ?',
        i,
        orderedIds[i],
        noteId,
      );
    }
  });
  await syncNoteAttachmentStats(noteId);
}

export async function deleteAttachmentRecord(
  id: string,
  noteId: string,
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM attachments WHERE id = ?', id);
  await syncNoteAttachmentStats(noteId);
}

export async function addLinkPreviewRecord(
  link: Omit<LinkPreviewItem, 'id' | 'createdAt'>,
  parentContext?: Partial<SaveNoteInput>,
): Promise<LinkPreviewItem> {
  if (!link.noteId?.trim()) {
    throw new Error('Cannot attach link without a valid note ID');
  }
  const db = await getDatabase();
  const item: LinkPreviewItem = {
    ...link,
    id: createId('lnk'),
    createdAt: Date.now(),
  };
  await db.withTransactionAsync(async () => {
    await ensureNoteRowInTx(db, item.noteId, parentContext);
    await db.runAsync(
      'INSERT INTO note_links (id, note_id, url, title, description, image_url, domain, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      item.id,
      item.noteId,
      item.url,
      item.title,
      item.description ?? '',
      item.imageUrl ?? null,
      item.domain,
      item.createdAt,
    );
    await updateAttachmentStatsInTx(db, item.noteId);
  });
  await refreshNoteFtsIndex(item.noteId);
  return item;
}

export async function updateNoteReminder(
  noteId: string,
  reminderAt: number | null,
  notificationId: string | null,
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'UPDATE notes SET reminder_at = ?, notification_id = ?, updated_at = ? WHERE id = ?',
    reminderAt,
    notificationId,
    Date.now(),
    noteId,
  );
}

export async function deleteLinkPreviewRecord(
  id: string,
  noteId: string,
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM note_links WHERE id = ?', id);
  await syncNoteAttachmentStats(noteId);
}

export async function lockOrUnlockNote(
  noteId: string,
  lock: boolean,
  masterKey: Uint8Array,
): Promise<void> {
  const note = await getNoteById(noteId, masterKey);
  if (!note) return;
  await saveNote({
    id: note.id,
    title: note.title,
    document: note.document,
    kind: note.kind,
    folderId: note.folderId,
    categoryId: note.categoryId,
    colorHex: note.colorHex,
    isPinned: note.isPinned,
    isFavourite: note.isFavourite,
    isLocked: lock,
    isHidden: note.isHidden,
    previewOverride: note.previewOverride,
    layoutOverride: note.layoutOverride,
    appearance: note.appearance,
    mood: note.mood,
    eventDate: note.eventDate,
    locationName: note.locationName,
    memoryType: note.memoryType,
    journalPeriod: note.journalPeriod,
    gratitudeItems: note.gratitudeItems,
    goalText: note.goalText,
    habitNotes: note.habitNotes,
    promptUsed: note.promptUsed,
    tagIds: note.tags.map((t) => t.id),
    masterKey,
  });
}

export async function bulkUpdateNotes(
  noteIds: string[],
  patch: {
    isPinned?: boolean;
    isFavourite?: boolean;
    isArchived?: boolean;
    isHidden?: boolean;
    isDeleted?: boolean;
    folderId?: string | null;
    categoryId?: string | null;
    colorHex?: string | null;
    isShared?: boolean;
  },
): Promise<void> {
  if (noteIds.length === 0) return;
  const db = await getDatabase();
  const sets: string[] = ['updated_at = ?'];
  const params: (string | number | null)[] = [Date.now()];

  if (patch.isPinned !== undefined) {
    sets.push('is_pinned = ?');
    params.push(patch.isPinned ? 1 : 0);
  }
  if (patch.isFavourite !== undefined) {
    sets.push('is_favourite = ?');
    params.push(patch.isFavourite ? 1 : 0);
  }
  if (patch.isArchived !== undefined) {
    sets.push('is_archived = ?');
    params.push(patch.isArchived ? 1 : 0);
  }
  if (patch.isHidden !== undefined) {
    sets.push('is_hidden = ?');
    params.push(patch.isHidden ? 1 : 0);
  }
  if (patch.isDeleted !== undefined) {
    sets.push('is_deleted = ?', 'deleted_at = ?');
    params.push(patch.isDeleted ? 1 : 0, patch.isDeleted ? Date.now() : null);
  }
  if (patch.folderId !== undefined) {
    sets.push('folder_id = ?');
    params.push(patch.folderId);
  }
  if (patch.categoryId !== undefined) {
    sets.push('category_id = ?');
    params.push(patch.categoryId);
  }
  if (patch.colorHex !== undefined) {
    sets.push('color_hex = ?');
    params.push(patch.colorHex);
  }
  if (patch.isShared !== undefined) {
    sets.push('is_shared = ?');
    params.push(patch.isShared ? 1 : 0);
  }

  const placeholders = noteIds.map(() => '?').join(',');
  await db.runAsync(
    `UPDATE notes SET ${sets.join(', ')} WHERE id IN (${placeholders})`,
    ...params,
    ...noteIds,
  );
  const updatedRows = await db.getAllAsync<{
    id: string;
    kind: string;
    title: string;
    excerpt: string;
    document_json: string;
    plain_text: string;
    word_count: number;
    folder_id: string | null;
    category_id: string | null;
    color_hex: string | null;
    is_pinned: number;
    is_favourite: number;
    is_archived: number;
    is_hidden: number;
    is_locked: number;
    is_deleted: number;
    priority: string | null;
    sort_order: number | null;
    appearance_json: string;
    updated_at: number;
  }>(`SELECT id, kind, title, excerpt, document_json, plain_text, word_count, folder_id, category_id, color_hex, is_pinned, is_favourite, is_archived, is_hidden, is_locked, is_deleted, priority, sort_order, appearance_json, updated_at FROM notes WHERE id IN (${placeholders})`, ...noteIds);

  const opType = patch.isDeleted === false ? 'restore' : 'upsert';
  for (const row of updatedRows) {
    const locked = Boolean(row.is_locked);
    enqueueLocalSyncOp('note', row.id, opType, {
      kind: row.kind,
      title: locked ? 'Locked Note' : row.title,
      excerpt: locked ? '' : row.excerpt,
      documentJson: locked ? '' : row.document_json,
      plainText: locked ? '' : row.plain_text,
      wordCount: locked ? 0 : row.word_count,
      folderId: row.folder_id,
      categoryId: row.category_id,
      colorHex: row.color_hex,
      isPinned: Boolean(row.is_pinned),
      isFavourite: Boolean(row.is_favourite),
      isArchived: Boolean(row.is_archived),
      isHidden: Boolean(row.is_hidden),
      isLocked: locked,
      isDeleted: Boolean(row.is_deleted),
      priority: row.priority ?? 'medium',
      sortOrder: row.sort_order ?? 0,
      appearanceJson: row.appearance_json,
      updatedAt: row.updated_at,
    });
  }
  for (const id of noteIds) {
    await refreshNoteFtsIndex(id);
  }
}

export async function bulkAddTagToNotes(noteIds: string[], tagId: string): Promise<void> {
  if (noteIds.length === 0) return;
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    for (const nid of noteIds) {
      await db.runAsync(
        'INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?, ?)',
        nid,
        tagId,
      );
    }
  });
  for (const nid of noteIds) {
    await refreshNoteFtsIndex(nid);
  }
}

export async function duplicateNote(
  id: string,
  masterKey?: Uint8Array | null,
): Promise<string | null> {
  const source = await getNoteById(id, masterKey);
  if (!source) return null;
  return saveNote({
    title: `${source.title || 'Untitled'} (Copy)`,
    document: source.document,
    kind: source.kind,
    folderId: source.folderId,
    categoryId: source.categoryId,
    colorHex: source.colorHex,
    isPinned: false,
    isFavourite: source.isFavourite,
    isLocked: source.isLocked,
    isHidden: source.isHidden,
    previewOverride: source.previewOverride,
    layoutOverride: source.layoutOverride,
    appearance: source.appearance,
    mood: source.mood,
    eventDate: source.eventDate,
    locationName: source.locationName,
    memoryType: source.memoryType,
    journalPeriod: source.journalPeriod,
    gratitudeItems: source.gratitudeItems,
    goalText: source.goalText,
    habitNotes: source.habitNotes,
    promptUsed: source.promptUsed,
    tagIds: source.tags.map((t) => t.id),
    masterKey,
  });
}

export async function permanentlyDeleteNotes(noteIds: string[]): Promise<void> {
  if (noteIds.length === 0) return;
  const db = await getDatabase();
  const placeholders = noteIds.map(() => '?').join(',');
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM notes_fts WHERE note_id IN (${placeholders})`, ...noteIds);
    await db.runAsync(`DELETE FROM notes WHERE id IN (${placeholders})`, ...noteIds);
  });
  for (const nid of noteIds) {
    enqueueLocalSyncOp('note', nid, 'delete', { id: nid });
  }
}

export async function emptyTrash(): Promise<void> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ id: string }>(
    'SELECT id FROM notes WHERE is_deleted = 1',
  );
  await permanentlyDeleteNotes(rows.map((r) => r.id));
}

export async function getNotesCountsSummary(): Promise<{
  total: number;
  root: number;
  pinned: number;
  favourites: number;
  archived: number;
  hidden: number;
  locked: number;
  trash: number;
}> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{
    total: number;
    root: number;
    pinned: number;
    favourites: number;
    archived: number;
    hidden: number;
    locked: number;
    trash: number;
  }>(`
    SELECT
      SUM(CASE WHEN is_deleted = 0 AND is_archived = 0 AND is_hidden = 0 THEN 1 ELSE 0 END) as total,
      SUM(CASE WHEN is_deleted = 0 AND is_archived = 0 AND is_hidden = 0 AND folder_id IS NULL THEN 1 ELSE 0 END) as root,
      SUM(CASE WHEN is_deleted = 0 AND is_archived = 0 AND is_hidden = 0 AND is_pinned = 1 THEN 1 ELSE 0 END) as pinned,
      SUM(CASE WHEN is_deleted = 0 AND is_archived = 0 AND is_hidden = 0 AND is_favourite = 1 THEN 1 ELSE 0 END) as favourites,
      SUM(CASE WHEN is_deleted = 0 AND is_archived = 1 THEN 1 ELSE 0 END) as archived,
      SUM(CASE WHEN is_deleted = 0 AND is_hidden = 1 THEN 1 ELSE 0 END) as hidden,
      SUM(CASE WHEN is_deleted = 0 AND is_locked = 1 THEN 1 ELSE 0 END) as locked,
      SUM(CASE WHEN is_deleted = 1 THEN 1 ELSE 0 END) as trash
    FROM notes
  `);
  return {
    total: row?.total ?? 0,
    root: row?.root ?? 0,
    pinned: row?.pinned ?? 0,
    favourites: row?.favourites ?? 0,
    archived: row?.archived ?? 0,
    hidden: row?.hidden ?? 0,
    locked: row?.locked ?? 0,
    trash: row?.trash ?? 0,
  };
}

export async function getFolderNoteCounts(): Promise<Record<string, number>> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ folder_id: string; cnt: number }>(
    `SELECT folder_id, COUNT(*) as cnt
     FROM notes
     WHERE folder_id IS NOT NULL AND is_deleted = 0 AND is_archived = 0 AND is_hidden = 0
     GROUP BY folder_id`,
  );
  const out: Record<string, number> = {};
  for (const r of rows) {
    out[r.folder_id] = r.cnt;
  }
  return out;
}

export async function recordNoteAccess(noteId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'UPDATE notes SET last_accessed_at = ? WHERE id = ?',
    Date.now(),
    noteId,
  );
}

export async function updateNotesManualOrder(orderedIds: string[]): Promise<void> {
  if (orderedIds.length === 0) return;
  const db = await getDatabase();
  const now = Date.now();
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < orderedIds.length; i++) {
      await db.runAsync(
        'UPDATE notes SET sort_order = ?, updated_at = ? WHERE id = ?',
        i,
        now,
        orderedIds[i],
      );
    }
  });
  for (let i = 0; i < orderedIds.length; i++) {
    enqueueLocalSyncOp('note', orderedIds[i], 'upsert', {
      sortOrder: i,
      updatedAt: now,
    });
  }
}

export async function updateNotePriority(
  noteId: string,
  priority: 'low' | 'medium' | 'high' | 'urgent',
): Promise<void> {
  const db = await getDatabase();
  const now = Date.now();
  await db.runAsync(
    'UPDATE notes SET priority = ?, updated_at = ?, revision = COALESCE(revision, 1) + 1 WHERE id = ?',
    priority,
    now,
    noteId,
  );
  enqueueLocalSyncOp('note', noteId, 'upsert', {
    priority,
    updatedAt: now,
  });
}

export async function saveNoteRevision(params: {
  noteId: string;
  title: string;
  document: RichDocument;
  revision: number;
  reason?: 'manual' | 'autosave' | 'conflict' | 'restore';
  deviceId?: string;
}): Promise<void> {
  const db = await getDatabase();
  const id = createId('rev');
  const now = Date.now();
  await db.runAsync(
    `INSERT INTO note_revisions (id, note_id, title, document_json, revision, reason, device_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    params.noteId,
    params.title,
    JSON.stringify(params.document),
    params.revision,
    params.reason ?? 'autosave',
    params.deviceId ?? 'local',
    now,
  );
  // Keep latest 25 revisions per note to bound storage cleanly
  await db.runAsync(
    `DELETE FROM note_revisions
     WHERE note_id = ? AND id NOT IN (
       SELECT id FROM note_revisions WHERE note_id = ? ORDER BY created_at DESC LIMIT 25
     )`,
    params.noteId,
    params.noteId,
  );
}

export async function listNoteRevisions(noteId: string) {
  const db = await getDatabase();
  return db.getAllAsync<{
    id: string;
    note_id: string;
    title: string;
    document_json: string;
    revision: number;
    reason: 'manual' | 'autosave' | 'conflict' | 'restore';
    device_id: string;
    created_at: number;
  }>(
    'SELECT * FROM note_revisions WHERE note_id = ? ORDER BY created_at DESC LIMIT 25',
    noteId,
  );
}
