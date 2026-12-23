import { getDatabase } from './database';
import { ChecklistItem, ChecklistList, PriorityLevel } from '../types/models';
import { createId } from '../utils/id';
import { enqueueLocalSyncOp } from '../sync/mobileSyncStore';

export async function listChecklists(): Promise<ChecklistList[]> {
  const db = await getDatabase();
  const listRows = await db.getAllAsync<{
    id: string;
    title: string;
    description?: string;
    category_id: string | null;
    tags_json?: string;
    due_date?: string | null;
    color_hex: string;
    sort_mode: string;
    is_pinned: number;
    is_favourite?: number;
    is_archived?: number;
    linked_note_id: string | null;
    is_sample: number;
    created_at: number;
    updated_at: number;
  }>('SELECT * FROM checklist_lists ORDER BY is_pinned DESC, updated_at DESC');

  const itemRows = await db.getAllAsync<{
    id: string;
    list_id: string;
    section: string;
    text: string;
    description: string;
    completed: number;
    priority: string;
    color_hex: string | null;
    due_date: string | null;
    reminder_at: number | null;
    sort_order: number;
    created_at: number;
  }>('SELECT * FROM checklist_items ORDER BY sort_order ASC, created_at ASC');

  const itemsByList = new Map<string, ChecklistItem[]>();
  for (const r of itemRows) {
    const arr = itemsByList.get(r.list_id) ?? [];
    arr.push({
      id: r.id,
      listId: r.list_id,
      section: r.section || 'General',
      text: r.text,
      description: r.description || '',
      completed: Boolean(r.completed),
      priority: (r.priority as PriorityLevel) || 'medium',
      colorHex: r.color_hex,
      dueDate: r.due_date,
      reminderAt: r.reminder_at,
      sortOrder: r.sort_order,
      createdAt: r.created_at,
    });
    itemsByList.set(r.list_id, arr);
  }

  return listRows.map((l) => {
    let tags: string[] = [];
    try {
      const parsed = JSON.parse(l.tags_json || '[]');
      if (Array.isArray(parsed)) tags = parsed;
    } catch {
      tags = [];
    }
    return {
      id: l.id,
      title: l.title,
      description: l.description ?? '',
      categoryId: l.category_id,
      tags,
      dueDate: l.due_date ?? null,
      colorHex: l.color_hex,
      sortMode: (l.sort_mode as ChecklistList['sortMode']) || 'manual',
      isPinned: Boolean(l.is_pinned),
      isFavourite: Boolean(l.is_favourite),
      isArchived: Boolean(l.is_archived),
      linkedNoteId: l.linked_note_id,
      isSample: Boolean(l.is_sample),
      items: itemsByList.get(l.id) ?? [],
      createdAt: l.created_at,
      updatedAt: l.updated_at,
    };
  });
}

export async function getChecklistById(id: string): Promise<ChecklistList | null> {
  const db = await getDatabase();
  const l = await db.getFirstAsync<{
    id: string;
    title: string;
    description?: string;
    category_id: string | null;
    tags_json?: string;
    due_date?: string | null;
    color_hex: string;
    sort_mode: string;
    is_pinned: number;
    is_favourite?: number;
    is_archived?: number;
    linked_note_id: string | null;
    is_sample: number;
    created_at: number;
    updated_at: number;
  }>('SELECT * FROM checklist_lists WHERE id = ?', id);
  if (!l) return null;
  const itemRows = await db.getAllAsync<{
    id: string;
    list_id: string;
    section: string;
    text: string;
    description: string;
    completed: number;
    priority: string;
    color_hex: string | null;
    due_date: string | null;
    reminder_at: number | null;
    sort_order: number;
    created_at: number;
  }>('SELECT * FROM checklist_items WHERE list_id = ? ORDER BY sort_order ASC, created_at ASC', id);
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(l.tags_json || '[]');
    if (Array.isArray(parsed)) tags = parsed;
  } catch {
    tags = [];
  }
  return {
    id: l.id,
    title: l.title,
    description: l.description ?? '',
    categoryId: l.category_id,
    tags,
    dueDate: l.due_date ?? null,
    colorHex: l.color_hex,
    sortMode: (l.sort_mode as ChecklistList['sortMode']) || 'manual',
    isPinned: Boolean(l.is_pinned),
    isFavourite: Boolean(l.is_favourite),
    isArchived: Boolean(l.is_archived),
    linkedNoteId: l.linked_note_id,
    isSample: Boolean(l.is_sample),
    items: itemRows.map((r) => ({
      id: r.id,
      listId: r.list_id,
      section: r.section || 'General',
      text: r.text,
      description: r.description || '',
      completed: Boolean(r.completed),
      priority: (r.priority as PriorityLevel) || 'medium',
      colorHex: r.color_hex,
      dueDate: r.due_date,
      reminderAt: r.reminder_at,
      sortOrder: r.sort_order,
      createdAt: r.created_at,
    })),
    createdAt: l.created_at,
    updatedAt: l.updated_at,
  };
}

async function enqueueChecklistSnapshot(id: string): Promise<void> {
  const full = await getChecklistById(id);
  if (full) {
    enqueueLocalSyncOp('checklist', id, 'upsert', full as unknown as Record<string, unknown>);
  }
}

export async function createChecklistList(input: {
  title: string;
  description?: string;
  categoryId?: string | null;
  tags?: string[];
  dueDate?: string | null;
  colorHex?: string;
  isPinned?: boolean;
  isFavourite?: boolean;
  isSample?: boolean;
}): Promise<ChecklistList> {
  const db = await getDatabase();
  const now = Date.now();
  const list: ChecklistList = {
    id: createId('chklist'),
    title: input.title.trim() || 'Untitled List',
    description: input.description ?? '',
    categoryId: input.categoryId ?? null,
    tags: input.tags ?? [],
    dueDate: input.dueDate ?? null,
    colorHex: input.colorHex ?? '#3E8473',
    sortMode: 'manual',
    isPinned: Boolean(input.isPinned),
    isFavourite: Boolean(input.isFavourite),
    isArchived: false,
    linkedNoteId: null,
    isSample: Boolean(input.isSample),
    items: [],
    createdAt: now,
    updatedAt: now,
  };
  await db.runAsync(
    `INSERT INTO checklist_lists (
      id, title, description, category_id, tags_json, due_date, color_hex, sort_mode,
      is_pinned, is_favourite, is_archived, linked_note_id, is_sample, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?)`,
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
    list.isSample ? 1 : 0,
    now,
    now,
  );
  enqueueLocalSyncOp('checklist', list.id, 'upsert', list as unknown as Record<string, unknown>);
  return list;
}

export async function updateChecklistList(
  id: string,
  patch: Partial<
    Pick<
      ChecklistList,
      | 'title'
      | 'description'
      | 'colorHex'
      | 'sortMode'
      | 'isPinned'
      | 'isFavourite'
      | 'isArchived'
      | 'categoryId'
      | 'tags'
      | 'dueDate'
    >
  >,
): Promise<void> {
  const db = await getDatabase();
  const sets: string[] = ['updated_at = ?'];
  const vals: (string | number | null)[] = [Date.now()];
  if (patch.title !== undefined) {
    sets.push('title = ?');
    vals.push(patch.title);
  }
  if (patch.description !== undefined) {
    sets.push('description = ?');
    vals.push(patch.description);
  }
  if (patch.colorHex !== undefined) {
    sets.push('color_hex = ?');
    vals.push(patch.colorHex);
  }
  if (patch.sortMode !== undefined) {
    sets.push('sort_mode = ?');
    vals.push(patch.sortMode);
  }
  if (patch.isPinned !== undefined) {
    sets.push('is_pinned = ?');
    vals.push(patch.isPinned ? 1 : 0);
  }
  if (patch.isFavourite !== undefined) {
    sets.push('is_favourite = ?');
    vals.push(patch.isFavourite ? 1 : 0);
  }
  if (patch.isArchived !== undefined) {
    sets.push('is_archived = ?');
    vals.push(patch.isArchived ? 1 : 0);
  }
  if (patch.categoryId !== undefined) {
    sets.push('category_id = ?');
    vals.push(patch.categoryId);
  }
  if (patch.tags !== undefined) {
    sets.push('tags_json = ?');
    vals.push(JSON.stringify(patch.tags));
  }
  if (patch.dueDate !== undefined) {
    sets.push('due_date = ?');
    vals.push(patch.dueDate);
  }
  vals.push(id);
  await db.runAsync(`UPDATE checklist_lists SET ${sets.join(', ')} WHERE id = ?`, ...vals);
  await enqueueChecklistSnapshot(id);
}

export async function deleteChecklistList(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM checklist_lists WHERE id = ?', id);
  enqueueLocalSyncOp('checklist', id, 'delete', { id });
}

export async function addChecklistItem(input: {
  listId: string;
  text: string;
  section?: string;
  description?: string;
  priority?: PriorityLevel;
  colorHex?: string | null;
  dueDate?: string | null;
  reminderAt?: number | null;
  sortOrder?: number;
}): Promise<ChecklistItem> {
  const db = await getDatabase();
  const now = Date.now();
  const item: ChecklistItem = {
    id: createId('chki'),
    listId: input.listId,
    section: input.section?.trim() || 'General',
    text: input.text.trim(),
    description: input.description ?? '',
    completed: false,
    priority: input.priority ?? 'medium',
    colorHex: input.colorHex ?? null,
    dueDate: input.dueDate ?? null,
    reminderAt: input.reminderAt ?? null,
    sortOrder: input.sortOrder ?? now,
    createdAt: now,
  };
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO checklist_items (id, list_id, section, text, description, completed, priority, color_hex, due_date, reminder_at, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
      item.id,
      item.listId,
      item.section,
      item.text,
      item.description,
      item.priority,
      item.colorHex,
      item.dueDate,
      item.reminderAt,
      item.sortOrder,
      item.createdAt,
    );
    await db.runAsync('UPDATE checklist_lists SET updated_at = ? WHERE id = ?', now, item.listId);
  });
  await enqueueChecklistSnapshot(item.listId);
  return item;
}

export async function toggleChecklistItem(itemId: string, listId: string, completed: boolean): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'UPDATE checklist_items SET completed = ? WHERE id = ?',
      completed ? 1 : 0,
      itemId,
    );
    await db.runAsync('UPDATE checklist_lists SET updated_at = ? WHERE id = ?', Date.now(), listId);
  });
  await enqueueChecklistSnapshot(listId);
}

export async function updateChecklistItem(
  itemId: string,
  listId: string,
  patch: Partial<
    Pick<
      ChecklistItem,
      'text' | 'description' | 'section' | 'priority' | 'colorHex' | 'dueDate' | 'reminderAt' | 'sortOrder'
    >
  >,
): Promise<void> {
  const db = await getDatabase();
  const sets: string[] = [];
  const vals: (string | number | null)[] = [];
  if (patch.text !== undefined) {
    sets.push('text = ?');
    vals.push(patch.text);
  }
  if (patch.description !== undefined) {
    sets.push('description = ?');
    vals.push(patch.description);
  }
  if (patch.section !== undefined) {
    sets.push('section = ?');
    vals.push(patch.section);
  }
  if (patch.priority !== undefined) {
    sets.push('priority = ?');
    vals.push(patch.priority);
  }
  if (patch.colorHex !== undefined) {
    sets.push('color_hex = ?');
    vals.push(patch.colorHex);
  }
  if (patch.dueDate !== undefined) {
    sets.push('due_date = ?');
    vals.push(patch.dueDate);
  }
  if (patch.reminderAt !== undefined) {
    sets.push('reminder_at = ?');
    vals.push(patch.reminderAt);
  }
  if (patch.sortOrder !== undefined) {
    sets.push('sort_order = ?');
    vals.push(patch.sortOrder);
  }
  if (sets.length === 0) return;
  vals.push(itemId);
  await db.withTransactionAsync(async () => {
    await db.runAsync(`UPDATE checklist_items SET ${sets.join(', ')} WHERE id = ?`, ...vals);
    await db.runAsync('UPDATE checklist_lists SET updated_at = ? WHERE id = ?', Date.now(), listId);
  });
  await enqueueChecklistSnapshot(listId);
}

export async function deleteChecklistItem(itemId: string, listId: string): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM checklist_items WHERE id = ?', itemId);
    await db.runAsync('UPDATE checklist_lists SET updated_at = ? WHERE id = ?', Date.now(), listId);
  });
  await enqueueChecklistSnapshot(listId);
}

export async function clearCompletedChecklistItems(listId: string): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM checklist_items WHERE list_id = ? AND completed = 1', listId);
    await db.runAsync('UPDATE checklist_lists SET updated_at = ? WHERE id = ?', Date.now(), listId);
  });
  await enqueueChecklistSnapshot(listId);
}

export async function reorderChecklistItems(listId: string, orderedIds: string[]): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < orderedIds.length; i++) {
      await db.runAsync(
        'UPDATE checklist_items SET sort_order = ? WHERE id = ? AND list_id = ?',
        i,
        orderedIds[i],
        listId,
      );
    }
    await db.runAsync('UPDATE checklist_lists SET updated_at = ? WHERE id = ?', Date.now(), listId);
  });
  await enqueueChecklistSnapshot(listId);
}

export type ChecklistFilterMode =
  | 'all'
  | 'active'
  | 'completed'
  | 'pinned'
  | 'favourite'
  | 'archived'
  | 'due';

export type ChecklistListSortMode =
  | 'updated_desc'
  | 'created_desc'
  | 'alpha_asc'
  | 'completion_desc'
  | 'due_asc'
  | 'priority_desc';

const PRIORITY_RANK: Record<PriorityLevel, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export function getChecklistCompletionPct(list: ChecklistList): number {
  if (list.items.length === 0) return 0;
  const done = list.items.filter((i) => i.completed).length;
  return Math.round((done / list.items.length) * 100);
}

export function filterAndSortChecklistLists(
  all: ChecklistList[],
  opts: {
    query?: string;
    filter?: ChecklistFilterMode;
    categoryId?: string | null;
    categoryNamesMap?: Record<string, string>;
    sortBy?: ChecklistListSortMode;
  } = {},
): ChecklistList[] {
  const q = (opts.query ?? '').trim().toLowerCase();
  const filter = opts.filter ?? 'all';
  const catNames = opts.categoryNamesMap ?? {};

  const filtered = all.filter((l) => {
    const isArchived = Boolean(l.isArchived);
    if (filter === 'archived') {
      if (!isArchived) return false;
    } else if (isArchived) {
      return false;
    }

    const total = l.items.length;
    const done = l.items.filter((i) => i.completed).length;
    const isCompleted = total > 0 && done === total;

    if (filter === 'active' && isCompleted) return false;
    if (filter === 'completed' && !isCompleted) return false;
    if (filter === 'pinned' && !l.isPinned) return false;
    if (filter === 'favourite' && !l.isFavourite) return false;
    if (filter === 'due' && !l.dueDate && !l.items.some((i) => Boolean(i.dueDate))) return false;
    if (opts.categoryId && l.categoryId !== opts.categoryId) return false;

    if (!q) return true;
    const catName = l.categoryId ? (catNames[l.categoryId] ?? '').toLowerCase() : '';
    const tagsStr = (l.tags ?? []).join(' ').toLowerCase();
    return (
      l.title.toLowerCase().includes(q) ||
      (l.description ?? '').toLowerCase().includes(q) ||
      catName.includes(q) ||
      tagsStr.includes(q) ||
      l.items.some(
        (it) =>
          it.text.toLowerCase().includes(q) ||
          it.description.toLowerCase().includes(q) ||
          it.section.toLowerCase().includes(q),
      )
    );
  });

  const sortBy = opts.sortBy ?? 'updated_desc';
  return [...filtered].sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    switch (sortBy) {
      case 'created_desc':
        return b.createdAt - a.createdAt;
      case 'alpha_asc':
        return a.title.localeCompare(b.title);
      case 'completion_desc':
        return getChecklistCompletionPct(b) - getChecklistCompletionPct(a);
      case 'due_asc': {
        const da = a.dueDate ?? '9999-99-99';
        const dbDate = b.dueDate ?? '9999-99-99';
        return da.localeCompare(dbDate);
      }
      case 'priority_desc': {
        const pa = a.items.reduce((m, it) => Math.min(m, PRIORITY_RANK[it.priority]), 3);
        const pb = b.items.reduce((m, it) => Math.min(m, PRIORITY_RANK[it.priority]), 3);
        return pa - pb || b.updatedAt - a.updatedAt;
      }
      case 'updated_desc':
      default:
        return b.updatedAt - a.updatedAt;
    }
  });
}

export function sortChecklistItems(
  items: ChecklistItem[],
  sortMode: ChecklistList['sortMode'],
  inListQuery = '',
): ChecklistItem[] {
  const q = inListQuery.trim().toLowerCase();
  const filtered = q
    ? items.filter(
        (it) =>
          it.text.toLowerCase().includes(q) ||
          it.description.toLowerCase().includes(q) ||
          it.section.toLowerCase().includes(q),
      )
    : [...items];

  switch (sortMode) {
    case 'alpha':
      return filtered.sort((a, b) => a.text.localeCompare(b.text));
    case 'completion':
      return filtered.sort((a, b) => Number(a.completed) - Number(b.completed) || a.sortOrder - b.sortOrder);
    case 'completed_first':
      return filtered.sort((a, b) => Number(b.completed) - Number(a.completed) || a.sortOrder - b.sortOrder);
    case 'priority':
      return filtered.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.sortOrder - b.sortOrder);
    case 'due_date':
      return filtered.sort((a, b) => (a.dueDate ?? '9999-99-99').localeCompare(b.dueDate ?? '9999-99-99'));
    case 'created_desc':
    case 'updated_desc':
      return filtered.sort((a, b) => b.createdAt - a.createdAt);
    case 'manual':
    default:
      return filtered.sort((a, b) => a.sortOrder - b.sortOrder);
  }
}

export async function searchChecklists(query: string): Promise<ChecklistList[]> {
  const all = await listChecklists();
  return filterAndSortChecklistLists(all, { query, filter: 'all' });
}
