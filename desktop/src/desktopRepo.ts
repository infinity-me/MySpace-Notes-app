import {
  AudioNoteRecord,
  BirthdayRecord,
  CalendarEvent,
  ChecklistList,
  Folder,
  NoteKind,
  NoteRevisionRecord,
  PriorityLevel,
  RichBlock,
  RichDocument,
  SavedLinkRecord,
  StickyNote,
  StudioLayoutConfig,
  VaultCategory,
  VaultEntryPayload,
} from '@shared/types/models';
import {
  getDesktopDatabase,
  getOrCreateDesktopIdentity,
  persistDesktopDb,
  recordDesktopMutation,
} from './desktopDb';
import { decryptVaultJson, encryptVaultJson } from './desktopCrypto';
import { randomBytesPortable, bytesToHex } from '@shared/sync/deviceIdentity';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';

export function newId(prefix: string): string {
  return `${prefix}_${bytesToHex(randomBytesPortable(6))}`;
}

export function blockPlainText(block: RichBlock): string {
  return block.spans.map((s) => s.text).join('');
}

export function docToPlainText(doc: RichDocument): string {
  return (doc.blocks ?? []).map(blockPlainText).join('\n');
}

export interface DesktopNoteRow {
  id: string;
  kind: NoteKind;
  title: string;
  excerpt: string;
  plainText: string;
  document: RichDocument;
  folderId: string | null;
  categoryId: string | null;
  colorHex: string | null;
  isPinned: boolean;
  isFavourite: boolean;
  isArchived: boolean;
  isLocked: boolean;
  isHidden: boolean;
  isDeleted: boolean;
  priority: PriorityLevel;
  sortOrder: number;
  eventDate: string | null;
  mood: string | null;
  locationName: string | null;
  gratitudeItems: string[];
  createdAt: number;
  updatedAt: number;
}

export interface DesktopVaultMeta {
  id: string;
  title: string;
  category: VaultCategory;
  folderName: string;
  encryptedPayload: string;
  isFavourite: boolean;
  createdAt: number;
  updatedAt: number;
}

export async function listDesktopFolders(): Promise<Folder[]> {
  const db = await getDesktopDatabase();
  const res = db.exec('SELECT * FROM folders ORDER BY sort_order ASC, name ASC');
  if (!res[0]) return [];
  const cols = res[0].columns;
  return res[0].values.map((vals) => {
    const r = Object.fromEntries(cols.map((c, i) => [c, vals[i]]));
    return {
      id: String(r.id),
      name: String(r.name),
      parentId: r.parent_id ? String(r.parent_id) : null,
      colorHex: String(r.color_hex || '#B57424'),
      icon: String(r.icon || 'folder'),
      isPrivate: Boolean(r.is_private),
      isArchived: Boolean(r.is_archived),
      isHidden: Boolean(r.is_hidden),
      isFavourite: Boolean(r.is_favourite),
      sortOrder: Number(r.sort_order ?? 0),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  });
}

export async function createDesktopFolder(
  name: string,
  colorHex = '#B57424',
  parentId: string | null = null,
): Promise<Folder> {
  const db = await getDesktopDatabase();
  const now = Date.now();
  const folder: Folder = {
    id: newId('fld'),
    name: name.trim() || 'New Folder',
    parentId,
    colorHex,
    icon: 'folder',
    isPrivate: false,
    isArchived: false,
    isHidden: false,
    isFavourite: false,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  };
  db.run(
    `INSERT INTO folders (id, name, parent_id, color_hex, icon, is_private, is_archived, is_hidden, is_favourite, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'folder', 0, 0, 0, 0, 0, ?, ?)`,
    [folder.id, folder.name, parentId, folder.colorHex, now, now],
  );
  await recordDesktopMutation('folder', folder.id, 'upsert', folder as unknown as Record<string, unknown>);
  return folder;
}

export async function updateDesktopFolder(
  id: string,
  patch: Partial<Pick<Folder, 'name' | 'colorHex' | 'parentId' | 'isArchived' | 'isHidden' | 'isFavourite' | 'sortOrder'>>,
): Promise<void> {
  const db = await getDesktopDatabase();
  const existing = (await listDesktopFolders()).find((f) => f.id === id);
  if (!existing) return;
  const updated: Folder = {
    ...existing,
    ...patch,
    name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
    updatedAt: Date.now(),
  };
  db.run(
    `INSERT OR REPLACE INTO folders (
      id, name, parent_id, color_hex, icon, is_private, is_archived, is_hidden, is_favourite, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      updated.id,
      updated.name,
      updated.parentId,
      updated.colorHex,
      updated.icon,
      updated.isPrivate ? 1 : 0,
      updated.isArchived ? 1 : 0,
      updated.isHidden ? 1 : 0,
      updated.isFavourite ? 1 : 0,
      updated.sortOrder,
      updated.createdAt,
      updated.updatedAt,
    ],
  );
  await recordDesktopMutation('folder', updated.id, 'upsert', updated as unknown as Record<string, unknown>);
}

export async function deleteDesktopFolder(id: string): Promise<void> {
  const db = await getDesktopDatabase();
  db.run('UPDATE folders SET parent_id = NULL WHERE parent_id = ?', [id]);
  db.run('UPDATE notes SET folder_id = NULL WHERE folder_id = ?', [id]);
  db.run('DELETE FROM folders WHERE id = ?', [id]);
  await recordDesktopMutation('folder', id, 'delete', { id });
}

export async function listDesktopNotes(filter: {
  query?: string;
  kind?: NoteKind | 'all';
  smartView?: 'all' | 'pinned' | 'favourites' | 'archived' | 'hidden' | 'locked' | 'trash';
  folderId?: string | null;
  sortBy?: 'pinned_first' | 'updated_desc' | 'updated_asc' | 'created_desc' | 'created_asc' | 'alpha_asc' | 'alpha_desc' | 'priority_desc' | 'recent_accessed';
}): Promise<DesktopNoteRow[]> {
  const db = await getDesktopDatabase();
  const where: string[] = [];
  const params: (string | number)[] = [];

  switch (filter.smartView) {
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
    case 'favourites':
      where.push('is_deleted = 0 AND is_archived = 0 AND is_hidden = 0 AND is_favourite = 1');
      break;
    default:
      where.push('is_deleted = 0 AND is_archived = 0 AND is_hidden = 0');
      break;
  }

  if (filter.kind && filter.kind !== 'all') {
    where.push('kind = ?');
    params.push(filter.kind);
  }
  if (filter.folderId !== undefined) {
    if (filter.folderId === null) {
      where.push('folder_id IS NULL');
    } else {
      where.push('folder_id = ?');
      params.push(filter.folderId);
    }
  }
  if (filter.query && filter.query.trim()) {
    const q = `%${filter.query.trim().toLowerCase()}%`;
    where.push('(LOWER(title) LIKE ? OR LOWER(plain_text) LIKE ?)');
    params.push(q, q);
  }

  const orderSql =
    filter.sortBy === 'alpha_asc'
      ? 'LOWER(title) ASC'
      : filter.sortBy === 'alpha_desc'
      ? 'LOWER(title) DESC'
      : filter.sortBy === 'created_desc'
      ? 'created_at DESC'
      : filter.sortBy === 'created_asc'
      ? 'created_at ASC'
      : filter.sortBy === 'updated_asc'
      ? 'updated_at ASC'
      : filter.sortBy === 'recent_accessed'
      ? 'last_accessed_at DESC, updated_at DESC'
      : filter.sortBy === 'priority_desc'
      ? "CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END ASC, updated_at DESC"
      : 'is_pinned DESC, updated_at DESC';

  const sql = `SELECT * FROM notes WHERE ${where.join(' AND ')} ORDER BY ${orderSql}`;
  const res = db.exec(sql, params);
  if (!res[0]) return [];
  const cols = res[0].columns;
  return res[0].values.map((vals) => {
    const r = Object.fromEntries(cols.map((c, i) => [c, vals[i]]));
    let doc: RichDocument = { version: 1, blocks: [] };
    try {
      doc = JSON.parse(String(r.document_json || '{}'));
      if (!Array.isArray(doc.blocks)) doc.blocks = [];
    } catch {}
    let grat: string[] = [];
    try {
      grat = JSON.parse(String(r.gratitude_json || '[]'));
    } catch {}
    return {
      id: String(r.id),
      kind: (r.kind as NoteKind) || 'note',
      title: String(r.title || ''),
      excerpt: String(r.excerpt || ''),
      plainText: String(r.plain_text || ''),
      document: doc,
      folderId: r.folder_id ? String(r.folder_id) : null,
      categoryId: r.category_id ? String(r.category_id) : null,
      colorHex: r.color_hex ? String(r.color_hex) : null,
      isPinned: Boolean(r.is_pinned),
      isFavourite: Boolean(r.is_favourite),
      isArchived: Boolean(r.is_archived),
      isLocked: Boolean(r.is_locked),
      isHidden: Boolean(r.is_hidden),
      isDeleted: Boolean(r.is_deleted),
      priority: (r.priority as PriorityLevel) || 'medium',
      sortOrder: Number(r.sort_order ?? 0),
      eventDate: r.event_date ? String(r.event_date) : null,
      mood: r.mood ? String(r.mood) : null,
      locationName: r.location_name ? String(r.location_name) : null,
      gratitudeItems: grat,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  });
}

export async function saveDesktopNote(note: Partial<DesktopNoteRow> & { id?: string }): Promise<DesktopNoteRow> {
  const db = await getDesktopDatabase();
  const identity = await getOrCreateDesktopIdentity();
  const now = Date.now();
  const id = note.id ?? newId('note');
  const existing = db.exec('SELECT created_at, is_deleted FROM notes WHERE id = ?', [id]);
  const createdAt = existing[0]?.values?.[0]?.[0] ? Number(existing[0].values[0][0]) : now;
  const wasDeleted = Boolean(existing[0]?.values?.[0]?.[1]);

  const doc: RichDocument = note.document ?? {
    version: 1,
    blocks: [{ id: newId('blk'), type: 'paragraph', spans: [{ text: '' }] }],
  };
  const plainText = docToPlainText(doc);
  const excerpt = plainText.trim().slice(0, 140);
  const wordCount = plainText.trim() ? plainText.trim().split(/\s+/).length : 0;

  const saved: DesktopNoteRow = {
    id,
    kind: note.kind ?? 'note',
    title: note.title ?? '',
    excerpt,
    plainText,
    document: doc,
    folderId: note.folderId ?? null,
    categoryId: note.categoryId ?? null,
    colorHex: note.colorHex ?? null,
    isPinned: Boolean(note.isPinned),
    isFavourite: Boolean(note.isFavourite),
    isArchived: Boolean(note.isArchived),
    isLocked: Boolean(note.isLocked),
    isHidden: Boolean(note.isHidden),
    isDeleted: Boolean(note.isDeleted),
    priority: note.priority ?? 'medium',
    sortOrder: note.sortOrder ?? 0,
    eventDate: note.eventDate ?? null,
    mood: note.mood ?? null,
    locationName: note.locationName ?? null,
    gratitudeItems: note.gratitudeItems ?? [],
    createdAt,
    updatedAt: now,
  };

  db.run(
    `INSERT OR REPLACE INTO notes (
      id, title, excerpt, plain_text, document_json, kind, folder_id, category_id, color_hex,
      is_pinned, is_favourite, is_archived, is_locked, is_hidden, is_deleted,
      event_date, mood, location_name, gratitude_json, word_count, priority, sort_order,
      last_accessed_at, is_sample, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      saved.id,
      saved.title,
      saved.excerpt,
      saved.plainText,
      JSON.stringify(saved.document),
      saved.kind,
      saved.folderId,
      saved.categoryId,
      saved.colorHex,
      saved.isPinned ? 1 : 0,
      saved.isFavourite ? 1 : 0,
      saved.isArchived ? 1 : 0,
      saved.isLocked ? 1 : 0,
      saved.isHidden ? 1 : 0,
      saved.isDeleted ? 1 : 0,
      saved.eventDate,
      saved.mood,
      saved.locationName,
      JSON.stringify(saved.gratitudeItems),
      wordCount,
      saved.priority,
      saved.sortOrder,
      now,
      saved.createdAt,
      saved.updatedAt,
    ],
  );

  // Record revision history snapshot cleanly
  db.run(
    `INSERT INTO note_revisions (id, note_id, title, document_json, revision, reason, device_id, created_at)
     VALUES (?, ?, ?, ?, ?, 'autosave', ?, ?)`,
    [newId('rev'), saved.id, saved.title, JSON.stringify(saved.document), now, identity.deviceId, now],
  );

  const opType = saved.isDeleted ? 'delete' : wasDeleted ? 'restore' : 'upsert';
  await recordDesktopMutation('note', saved.id, opType, {
    kind: saved.kind,
    title: saved.isLocked ? 'Locked Note' : saved.title,
    excerpt: saved.isLocked ? '' : saved.excerpt,
    documentJson: saved.isLocked ? '' : JSON.stringify(saved.document),
    plainText: saved.isLocked ? '' : saved.plainText,
    folderId: saved.folderId,
    colorHex: saved.colorHex,
    isPinned: saved.isPinned,
    isFavourite: saved.isFavourite,
    isArchived: saved.isArchived,
    isHidden: saved.isHidden,
    isLocked: saved.isLocked,
    isDeleted: saved.isDeleted,
    priority: saved.priority,
    createdAt: saved.createdAt,
    updatedAt: saved.updatedAt,
  });

  return saved;
}

export async function deleteDesktopNotePermanent(id: string): Promise<void> {
  const db = await getDesktopDatabase();
  db.run('DELETE FROM note_revisions WHERE note_id = ?', [id]);
  db.run('DELETE FROM notes WHERE id = ?', [id]);
  await recordDesktopMutation('note', id, 'delete', { id });
}

export async function listNoteRevisionsDesktop(noteId: string): Promise<NoteRevisionRecord[]> {
  const db = await getDesktopDatabase();
  const res = db.exec(
    'SELECT * FROM note_revisions WHERE note_id = ? ORDER BY created_at DESC LIMIT 20',
    [noteId],
  );
  if (!res[0]) return [];
  const cols = res[0].columns;
  return res[0].values.map((vals) => {
    const r = Object.fromEntries(cols.map((c, i) => [c, vals[i]]));
    return {
      id: String(r.id),
      noteId: String(r.note_id),
      title: String(r.title || ''),
      documentJson: String(r.document_json || '{}'),
      revision: Number(r.revision ?? 1),
      reason: (r.reason as NoteRevisionRecord['reason']) || 'autosave',
      deviceId: String(r.device_id || ''),
      createdAt: Number(r.created_at),
    };
  });
}

export async function listDesktopChecklists(): Promise<ChecklistList[]> {
  const db = await getDesktopDatabase();
  const res = db.exec('SELECT * FROM checklist_lists ORDER BY is_pinned DESC, updated_at DESC');
  if (!res[0]) return [];
  const cols = res[0].columns;
  const itemsRes = db.exec('SELECT * FROM checklist_items ORDER BY sort_order ASC, created_at ASC');
  const itemCols = itemsRes[0]?.columns ?? [];
  const itemsByList = new Map<string, ChecklistList['items']>();
  for (const vals of itemsRes[0]?.values ?? []) {
    const r = Object.fromEntries(itemCols.map((c, i) => [c, vals[i]]));
    const lid = String(r.list_id);
    const arr = itemsByList.get(lid) ?? [];
    arr.push({
      id: String(r.id),
      listId: lid,
      section: String(r.section || 'General'),
      text: String(r.text),
      description: String(r.description || ''),
      completed: Boolean(r.completed),
      priority: (r.priority as PriorityLevel) || 'medium',
      colorHex: r.color_hex ? String(r.color_hex) : null,
      dueDate: r.due_date ? String(r.due_date) : null,
      reminderAt: r.reminder_at ? Number(r.reminder_at) : null,
      sortOrder: Number(r.sort_order ?? 0),
      createdAt: Number(r.created_at),
    });
    itemsByList.set(lid, arr);
  }
  return res[0].values.map((vals) => {
    const r = Object.fromEntries(cols.map((c, i) => [c, vals[i]]));
    let tags: string[] = [];
    try {
      tags = JSON.parse(String(r.tags_json || '[]'));
    } catch {}
    return {
      id: String(r.id),
      title: String(r.title),
      description: String(r.description || ''),
      categoryId: r.category_id ? String(r.category_id) : null,
      tags,
      dueDate: r.due_date ? String(r.due_date) : null,
      colorHex: String(r.color_hex || '#B57424'),
      sortMode: (r.sort_mode as ChecklistList['sortMode']) || 'manual',
      isPinned: Boolean(r.is_pinned),
      isFavourite: Boolean(r.is_favourite),
      isArchived: Boolean(r.is_archived),
      linkedNoteId: r.linked_note_id ? String(r.linked_note_id) : null,
      isSample: Boolean(r.is_sample),
      items: itemsByList.get(String(r.id)) ?? [],
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  });
}

export async function saveDesktopChecklist(list: ChecklistList): Promise<void> {
  const db = await getDesktopDatabase();
  const now = Date.now();
  db.run(
    `INSERT OR REPLACE INTO checklist_lists (
      id, title, description, category_id, tags_json, due_date, color_hex,
      sort_mode, is_pinned, is_favourite, is_archived, linked_note_id, is_sample, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      list.id,
      list.title,
      list.description ?? '',
      list.categoryId,
      JSON.stringify(list.tags ?? []),
      list.dueDate ?? null,
      list.colorHex,
      list.sortMode,
      list.isPinned ? 1 : 0,
      list.isFavourite ? 1 : 0,
      list.isArchived ? 1 : 0,
      list.linkedNoteId,
      list.createdAt,
      now,
    ],
  );
  db.run('DELETE FROM checklist_items WHERE list_id = ?', [list.id]);
  for (const it of list.items) {
    db.run(
      `INSERT INTO checklist_items (
        id, list_id, section, text, description, completed, priority, color_hex, due_date, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        it.id,
        list.id,
        it.section,
        it.text,
        it.description,
        it.completed ? 1 : 0,
        it.priority,
        it.colorHex,
        it.dueDate,
        it.sortOrder,
        it.createdAt,
      ],
    );
  }
  await recordDesktopMutation('checklist', list.id, 'upsert', { ...list, updatedAt: now });
}

export async function deleteDesktopChecklist(id: string): Promise<void> {
  const db = await getDesktopDatabase();
  db.run('DELETE FROM checklist_items WHERE list_id = ?', [id]);
  db.run('DELETE FROM checklist_lists WHERE id = ?', [id]);
  await recordDesktopMutation('checklist', id, 'delete', { id });
}

export async function listDesktopLinks(): Promise<SavedLinkRecord[]> {
  const db = await getDesktopDatabase();
  const res = db.exec('SELECT * FROM saved_links WHERE is_deleted = 0 ORDER BY is_pinned DESC, updated_at DESC');
  if (!res[0]) return [];
  const cols = res[0].columns;
  return res[0].values.map((vals) => {
    const r = Object.fromEntries(cols.map((c, i) => [c, vals[i]]));
    return {
      id: String(r.id),
      url: String(r.url),
      domain: String(r.domain),
      title: String(r.title || ''),
      description: String(r.description || ''),
      personalNote: String(r.personal_note || ''),
      imageUrl: r.image_url ? String(r.image_url) : null,
      cachedThumbUri: null,
      faviconUrl: r.favicon_url ? String(r.favicon_url) : null,
      categoryId: r.category_id ? String(r.category_id) : null,
      collectionId: r.collection_id ? String(r.collection_id) : null,
      tags: JSON.parse(String(r.tags_json || '[]')),
      isPinned: Boolean(r.is_pinned),
      isFavourite: Boolean(r.is_favourite),
      isArchived: Boolean(r.is_archived),
      isHidden: Boolean(r.is_hidden),
      isLocked: Boolean(r.is_locked),
      isDeleted: Boolean(r.is_deleted),
      fetchedAt: r.fetched_at ? Number(r.fetched_at) : null,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  });
}

export async function saveDesktopLink(link: SavedLinkRecord): Promise<void> {
  const db = await getDesktopDatabase();
  const now = Date.now();
  db.run(
    `INSERT OR REPLACE INTO saved_links (
      id, url, domain, title, description, personal_note, image_url, favicon_url,
      category_id, collection_id, tags_json, is_pinned, is_favourite, is_archived, is_hidden, is_locked, is_deleted,
      fetched_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      link.id,
      link.url,
      link.domain,
      link.title,
      link.description,
      link.personalNote,
      link.imageUrl,
      link.faviconUrl,
      link.categoryId,
      link.collectionId,
      JSON.stringify(link.tags),
      link.isPinned ? 1 : 0,
      link.isFavourite ? 1 : 0,
      link.isArchived ? 1 : 0,
      link.isHidden ? 1 : 0,
      link.isLocked ? 1 : 0,
      link.isDeleted ? 1 : 0,
      link.fetchedAt,
      link.createdAt,
      now,
    ],
  );
  await recordDesktopMutation('saved_link', link.id, 'upsert', { ...link, updatedAt: now });
}

export async function deleteDesktopLink(id: string): Promise<void> {
  const db = await getDesktopDatabase();
  db.run('UPDATE saved_links SET is_deleted = 1, updated_at = ? WHERE id = ?', [Date.now(), id]);
  await recordDesktopMutation('saved_link', id, 'delete', { id });
}

export async function listDesktopEvents(): Promise<CalendarEvent[]> {
  const db = await getDesktopDatabase();
  const res = db.exec('SELECT * FROM calendar_events ORDER BY date_iso ASC, time_start ASC');
  if (!res[0]) return [];
  const cols = res[0].columns;
  return res[0].values.map((vals) => {
    const r = Object.fromEntries(cols.map((c, i) => [c, vals[i]]));
    return {
      id: String(r.id),
      title: String(r.title),
      description: String(r.description || ''),
      dateISO: String(r.date_iso),
      timeStart: r.time_start ? String(r.time_start) : null,
      timeEnd: r.time_end ? String(r.time_end) : null,
      eventType: (r.event_type as CalendarEvent['eventType']) || 'general',
      isAllDay: Boolean(r.is_all_day),
      location: String(r.location || ''),
      colorHex: String(r.color_hex || '#B57424'),
      categoryId: null,
      recurrence: (r.recurrence as CalendarEvent['recurrence']) || 'none',
      reminderMinutesBefore: r.reminder_minutes ? Number(r.reminder_minutes) : null,
      notificationId: null,
      reminderOffsets: JSON.parse(String(r.reminder_offsets_json || '[15]')),
      linkedNoteId: r.linked_note_id ? String(r.linked_note_id) : null,
      attachmentUri: null,
      completedAt: r.completed_at ? Number(r.completed_at) : null,
      isImportant: Boolean(r.is_important),
      isSample: false,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  });
}

export async function saveDesktopEvent(ev: CalendarEvent): Promise<void> {
  const db = await getDesktopDatabase();
  const now = Date.now();
  db.run(
    `INSERT OR REPLACE INTO calendar_events (
      id, title, description, date_iso, time_start, time_end, event_type, is_all_day, location,
      color_hex, recurrence, reminder_offsets_json, completed_at, is_important, is_sample, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      ev.id,
      ev.title,
      ev.description,
      ev.dateISO,
      ev.timeStart,
      ev.timeEnd,
      ev.eventType ?? 'general',
      ev.isAllDay ? 1 : 0,
      ev.location ?? '',
      ev.colorHex,
      ev.recurrence,
      JSON.stringify(ev.reminderOffsets ?? [15]),
      ev.completedAt ?? null,
      ev.isImportant ? 1 : 0,
      ev.createdAt,
      now,
    ],
  );
  await recordDesktopMutation('calendar_event', ev.id, 'upsert', { ...ev, updatedAt: now });
}

export async function listDesktopBirthdays(): Promise<BirthdayRecord[]> {
  const db = await getDesktopDatabase();
  const res = db.exec('SELECT * FROM birthdays ORDER BY birth_date_iso ASC');
  if (!res[0]) return [];
  const cols = res[0].columns;
  return res[0].values.map((vals) => {
    const r = Object.fromEntries(cols.map((c, i) => [c, vals[i]]));
    return {
      id: String(r.id),
      personName: String(r.person_name),
      birthDateISO: String(r.birth_date_iso),
      relationship: String(r.relationship || ''),
      photoUri: null,
      note: String(r.note || ''),
      reminderOffsets: JSON.parse(String(r.reminder_offsets_json || '[0]')),
      notificationIds: [],
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  });
}

export async function saveDesktopBirthday(b: BirthdayRecord): Promise<void> {
  const db = await getDesktopDatabase();
  const now = Date.now();
  db.run(
    `INSERT OR REPLACE INTO birthdays (
      id, person_name, birth_date_iso, relationship, note, reminder_offsets_json, notification_ids_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, '[]', ?, ?)`,
    [b.id, b.personName, b.birthDateISO, b.relationship, b.note, JSON.stringify(b.reminderOffsets), b.createdAt, now],
  );
  await recordDesktopMutation('birthday', b.id, 'upsert', { ...b, updatedAt: now });
}

export async function listDesktopStickies(): Promise<StickyNote[]> {
  const db = await getDesktopDatabase();
  const res = db.exec('SELECT * FROM sticky_notes ORDER BY is_pinned DESC, updated_at DESC');
  if (!res[0]) return [];
  const cols = res[0].columns;
  return res[0].values.map((vals) => {
    const r = Object.fromEntries(cols.map((c, i) => [c, vals[i]]));
    return {
      id: String(r.id),
      title: String(r.title || ''),
      content: String(r.content || ''),
      colorHex: String(r.color_hex || '#FFF3B0'),
      bgStyle: 'matte',
      size: 'medium',
      isPinned: Boolean(r.is_pinned),
      isChecklist: Boolean(r.is_checklist),
      checklistRows: JSON.parse(String(r.checklist_json || '[]')),
      isCollapsed: Boolean(r.is_collapsed),
      posX: Number(r.pos_x ?? 16),
      posY: Number(r.pos_y ?? 16),
      zIndex: Number(r.z_index ?? 1),
      isSample: false,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  });
}

export async function saveDesktopSticky(st: StickyNote): Promise<void> {
  const db = await getDesktopDatabase();
  const now = Date.now();
  db.run(
    `INSERT OR REPLACE INTO sticky_notes (
      id, title, content, color_hex, is_pinned, is_checklist, checklist_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [st.id, st.title, st.content, st.colorHex, st.isPinned ? 1 : 0, st.isChecklist ? 1 : 0, JSON.stringify(st.checklistRows), st.createdAt, now],
  );
  await recordDesktopMutation('sticky', st.id, 'upsert', { ...st, updatedAt: now });
}

export async function listDesktopAudioNotes(): Promise<AudioNoteRecord[]> {
  const db = await getDesktopDatabase();
  const res = db.exec('SELECT * FROM audio_notes WHERE is_deleted = 0 ORDER BY updated_at DESC');
  if (!res[0]) return [];
  const cols = res[0].columns;
  return res[0].values.map((vals) => {
    const r = Object.fromEntries(cols.map((c, i) => [c, vals[i]]));
    return {
      id: String(r.id),
      title: String(r.title),
      audioUri: String(r.audio_uri),
      durationMs: Number(r.duration_ms ?? 0),
      sizeBytes: Number(r.size_bytes ?? 0),
      waveform: JSON.parse(String(r.waveform_json || '[]')),
      transcript: String(r.transcript || ''),
      linkedNoteId: null,
      folderId: null,
      categoryId: null,
      tags: [],
      isPinned: Boolean(r.is_pinned),
      isFavourite: Boolean(r.is_favourite),
      isArchived: Boolean(r.is_archived),
      isHidden: Boolean(r.is_hidden),
      isLocked: Boolean(r.is_locked),
      isDeleted: Boolean(r.is_deleted),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  });
}

export async function saveDesktopAudioNote(rec: AudioNoteRecord): Promise<void> {
  const db = await getDesktopDatabase();
  db.run(
    `INSERT OR REPLACE INTO audio_notes (
      id, title, audio_uri, duration_ms, size_bytes, waveform_json, transcript, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [rec.id, rec.title, rec.audioUri, rec.durationMs, rec.sizeBytes, JSON.stringify(rec.waveform), rec.transcript, rec.createdAt, rec.updatedAt],
  );
  await persistDesktopDb();
  try {
    await recordDesktopMutation('audio_note', rec.id, 'upsert', rec as unknown as Record<string, unknown>);
  } catch {
    // Sync op queueing must never disrupt local audio storage.
  }
}

export async function renameDesktopAudioNote(id: string, title: string): Promise<void> {
  const db = await getDesktopDatabase();
  const clean = title.trim() || 'Voice Note';
  const now = Date.now();
  db.run('UPDATE audio_notes SET title = ?, updated_at = ? WHERE id = ?', [clean, now, id]);
  await persistDesktopDb();
}

export async function deleteDesktopAudioNote(id: string): Promise<void> {
  const db = await getDesktopDatabase();
  db.run('DELETE FROM audio_notes WHERE id = ?', [id]);
  await persistDesktopDb();
  try {
    await recordDesktopMutation('audio_note', id, 'delete', { id });
  } catch {
    // Sync op queueing must never disrupt local deletion.
  }
}

export async function listDesktopVaultEntries(masterKey: Uint8Array): Promise<
  Array<DesktopVaultMeta & { payload: VaultEntryPayload }>
> {
  const db = await getDesktopDatabase();
  const res = db.exec('SELECT * FROM vault_items ORDER BY is_favourite DESC, updated_at DESC');
  if (!res[0]) return [];
  const cols = res[0].columns;
  const out: Array<DesktopVaultMeta & { payload: VaultEntryPayload }> = [];
  for (const vals of res[0].values) {
    const r = Object.fromEntries(cols.map((c, i) => [c, vals[i]]));
    try {
      const payload = JSON.parse(decryptVaultJson(String(r.encrypted_payload), masterKey)) as VaultEntryPayload;
      out.push({
        id: String(r.id),
        title: String(r.title),
        category: (r.category as VaultCategory) || 'websites',
        folderName: String(r.folder_name || 'General'),
        encryptedPayload: String(r.encrypted_payload),
        isFavourite: Boolean(r.is_favourite),
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at),
        payload,
      });
    } catch {
      // Skip entries encrypted under another unimported key
    }
  }
  return out;
}

export async function saveDesktopVaultCredential(params: {
  id?: string;
  title?: string;
  category?: VaultCategory;
  folderName?: string;
  payload: VaultEntryPayload;
  masterKey: Uint8Array;
}): Promise<void> {
  const db = await getDesktopDatabase();
  const now = Date.now();
  const id = params.id ?? newId('vlt');
  const computedTitle =
    params.title?.trim() ||
    params.payload.appName?.trim() ||
    params.payload.url?.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] ||
    params.payload.username?.trim() ||
    'New Credential';
  const folderName =
    params.folderName?.trim() ||
    params.payload.appName?.trim() ||
    params.payload.url?.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] ||
    'General';
  const enc = encryptVaultJson(JSON.stringify(params.payload), params.masterKey);
  db.run(
    `INSERT OR REPLACE INTO vault_items (
      id, title, category, encrypted_payload, folder_name, is_favourite, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
    [id, computedTitle, params.category ?? 'websites', enc, folderName, now, now],
  );
  await recordDesktopMutation('vault_entry', id, 'upsert', {
    id,
    title: computedTitle,
    category: params.category ?? 'websites',
    folderName,
    isFavourite: false,
    encryptedPayload: enc,
    createdAt: now,
    updatedAt: now,
  });
}

export async function deleteDesktopVaultCredential(id: string): Promise<void> {
  const db = await getDesktopDatabase();
  db.run('DELETE FROM vault_items WHERE id = ?', [id]);
  await persistDesktopDb();
  await recordDesktopMutation('vault_entry', id, 'delete', { id });
}

export async function deleteDesktopEvent(id: string): Promise<void> {
  const db = await getDesktopDatabase();
  db.run('DELETE FROM calendar_events WHERE id = ?', [id]);
  await recordDesktopMutation('calendar_event', id, 'delete', { id });
}

export async function deleteDesktopBirthday(id: string): Promise<void> {
  const db = await getDesktopDatabase();
  db.run('DELETE FROM birthdays WHERE id = ?', [id]);
  await recordDesktopMutation('birthday', id, 'delete', { id });
}

export async function deleteDesktopSticky(id: string): Promise<void> {
  const db = await getDesktopDatabase();
  db.run('DELETE FROM sticky_notes WHERE id = ?', [id]);
  await recordDesktopMutation('sticky', id, 'delete', { id });
}

export async function updateDesktopNotePriority(id: string, priority: PriorityLevel): Promise<void> {
  const all = await listDesktopNotes({});
  const target = all.find((n) => n.id === id);
  if (target) {
    await saveDesktopNote({ ...target, priority });
  }
}

export interface DesktopPreferences {
  themeMode: 'light' | 'dark';
  accentId: 'amber' | 'lavender' | 'sage' | 'rose' | 'cobalt';
  sidebarCollapsed: boolean;
  splitRatio: number;
  compactCalendar: boolean;
  calendarDefaultView: 'monthly' | 'weekly' | 'daily' | 'agenda';
  noteOpenMode: 'read' | 'edit' | 'last';
  defaultNoteSort: 'pinned_first' | 'updated_desc' | 'updated_asc' | 'created_desc' | 'created_asc' | 'alpha_asc' | 'alpha_desc' | 'priority_desc' | 'recent_accessed';
  fontScale: number;
  cornerRadius: number;
  density: 'compact' | 'balanced' | 'spacious';
  syncMode: 'hybrid' | 'wifi' | 'drive' | 'disabled';
  syncVaultOptIn: boolean;
  linkPreviewsNetworkEnabled: boolean;
  lastSyncedAt: number | null;
  studioConfig: Partial<StudioLayoutConfig>;
}

export const DEFAULT_DESKTOP_PREFS: DesktopPreferences = {
  themeMode: 'light',
  accentId: 'amber',
  sidebarCollapsed: false,
  splitRatio: 0.31,
  compactCalendar: true,
  calendarDefaultView: 'monthly',
  noteOpenMode: 'read',
  defaultNoteSort: 'pinned_first',
  fontScale: 1,
  cornerRadius: 12,
  density: 'balanced',
  syncMode: 'disabled',
  syncVaultOptIn: false,
  linkPreviewsNetworkEnabled: true,
  lastSyncedAt: null,
  studioConfig: {},
};

export async function loadDesktopSettings(): Promise<DesktopPreferences> {
  const db = await getDesktopDatabase();
  const res = db.exec('SELECT value_json FROM app_settings WHERE key = ?', ['desktop_prefs_v2']);
  if (!res[0]?.values?.[0]?.[0]) {
    return { ...DEFAULT_DESKTOP_PREFS };
  }
  try {
    return { ...DEFAULT_DESKTOP_PREFS, ...JSON.parse(String(res[0].values[0][0])) };
  } catch {
    return { ...DEFAULT_DESKTOP_PREFS };
  }
}

export async function saveDesktopSettings(prefs: Partial<DesktopPreferences>): Promise<DesktopPreferences> {
  const db = await getDesktopDatabase();
  const current = await loadDesktopSettings();
  const merged = { ...current, ...prefs };
  db.run('INSERT OR REPLACE INTO app_settings (key, value_json) VALUES (?, ?)', [
    'desktop_prefs_v2',
    JSON.stringify(merged),
  ]);
  await persistDesktopDb();
  return merged;
}

export async function exportDesktopBackupZip(): Promise<{ bytes: Uint8Array; fileName: string }> {
  const [notes, folders, checklists, events, birthdays, stickies, links, audio] = await Promise.all([
    listDesktopNotes({}),
    listDesktopFolders(),
    listDesktopChecklists(),
    listDesktopEvents(),
    listDesktopBirthdays(),
    listDesktopStickies(),
    listDesktopLinks(),
    listDesktopAudioNotes(),
  ]);
  const payload = {
    version: '2.2.0',
    exportedAt: Date.now(),
    notes,
    folders,
    checklists,
    events,
    birthdays,
    stickies,
    links,
    audio,
  };
  const zipBytes = zipSync(
    {
      'manifest.json': strToU8(
        JSON.stringify(
          {
            format: 'myspace-desktop-zip-v2',
            appName: 'MySpace Desktop',
            appVersion: '2.2.0',
            exportedAt: payload.exportedAt,
            counts: {
              notes: notes.length,
              folders: folders.length,
              checklists: checklists.length,
              events: events.length,
              birthdays: birthdays.length,
              links: links.length,
            },
          },
          null,
          2,
        ),
      ),
      'myspace-data.json': strToU8(JSON.stringify(payload)),
    },
    { level: 6 },
  );
  const fileName = `MySpace-Backup-${new Date().toISOString().slice(0, 10)}.zip`;
  return { bytes: zipBytes, fileName };
}

export async function importDesktopBackupZip(rawBytes: Uint8Array): Promise<{ imported: number }> {
  const entries = unzipSync(rawBytes);
  const dataBuf = entries['myspace-data.json'] || entries['data/notes.json'] || entries['backup.json'];
  if (!dataBuf) {
    throw new Error('This archive does not contain a valid MySpace backup payload.');
  }
  const parsed = JSON.parse(strFromU8(dataBuf)) as Record<string, any>;
  let imported = 0;

  if (Array.isArray(parsed.folders)) {
    for (const f of parsed.folders) {
      if (f?.name) {
        await createDesktopFolder(String(f.name), String(f.colorHex || '#B57424'), f.parentId ?? null);
        imported++;
      }
    }
  }
  if (Array.isArray(parsed.notes)) {
    for (const n of parsed.notes) {
      if (n?.id) {
        await saveDesktopNote(n);
        imported++;
      }
    }
  }
  if (Array.isArray(parsed.checklists)) {
    for (const c of parsed.checklists) {
      if (c?.id) {
        await saveDesktopChecklist(c);
        imported++;
      }
    }
  }
  if (Array.isArray(parsed.events)) {
    for (const e of parsed.events) {
      if (e?.id) {
        await saveDesktopEvent(e);
        imported++;
      }
    }
  }
  if (Array.isArray(parsed.birthdays)) {
    for (const b of parsed.birthdays) {
      if (b?.id) {
        await saveDesktopBirthday(b);
        imported++;
      }
    }
  }
  if (Array.isArray(parsed.links)) {
    for (const l of parsed.links) {
      if (l?.url) {
        await saveDesktopLink(l);
        imported++;
      }
    }
  }
  if (Array.isArray(parsed.stickies)) {
    for (const s of parsed.stickies) {
      if (s?.id) {
        await saveDesktopSticky(s);
        imported++;
      }
    }
  }
  return { imported };
}
