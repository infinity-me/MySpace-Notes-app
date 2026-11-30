import { getDatabase } from './database';
import { ChecklistItem, ChecklistList, PriorityLevel } from '../types/models';
import { createId } from '../utils/id';

export async function listChecklists(): Promise<ChecklistList[]> {
  const db = await getDatabase();
  const listRows = await db.getAllAsync<{
    id: string;
    title: string;
    category_id: string | null;
    color_hex: string;
    sort_mode: string;
    is_pinned: number;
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

  return listRows.map((l) => ({
    id: l.id,
    title: l.title,
    categoryId: l.category_id,
    colorHex: l.color_hex,
    sortMode: (l.sort_mode as ChecklistList['sortMode']) || 'manual',
    isPinned: Boolean(l.is_pinned),
    linkedNoteId: l.linked_note_id,
    isSample: Boolean(l.is_sample),
    items: itemsByList.get(l.id) ?? [],
    createdAt: l.created_at,
    updatedAt: l.updated_at,
  }));
}

export async function createChecklistList(input: {
  title: string;
  categoryId?: string | null;
  colorHex?: string;
  isPinned?: boolean;
  isSample?: boolean;
}): Promise<ChecklistList> {
  const db = await getDatabase();
  const now = Date.now();
  const list: ChecklistList = {
    id: createId('chklist'),
    title: input.title.trim() || 'Untitled List',
    categoryId: input.categoryId ?? null,
    colorHex: input.colorHex ?? '#3E8473',
    sortMode: 'manual',
    isPinned: Boolean(input.isPinned),
    linkedNoteId: null,
    isSample: Boolean(input.isSample),
    items: [],
    createdAt: now,
    updatedAt: now,
  };
  await db.runAsync(
    `INSERT INTO checklist_lists (id, title, category_id, color_hex, sort_mode, is_pinned, linked_note_id, is_sample, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
    list.id,
    list.title,
    list.categoryId,
    list.colorHex,
    list.sortMode,
    list.isPinned ? 1 : 0,
    list.isSample ? 1 : 0,
    now,
    now,
  );
  return list;
}

export async function updateChecklistList(
  id: string,
  patch: Partial<Pick<ChecklistList, 'title' | 'colorHex' | 'sortMode' | 'isPinned' | 'categoryId'>>,
): Promise<void> {
  const db = await getDatabase();
  const sets: string[] = ['updated_at = ?'];
  const vals: (string | number | null)[] = [Date.now()];
  if (patch.title !== undefined) {
    sets.push('title = ?');
    vals.push(patch.title);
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
  if (patch.categoryId !== undefined) {
    sets.push('category_id = ?');
    vals.push(patch.categoryId);
  }
  vals.push(id);
  await db.runAsync(`UPDATE checklist_lists SET ${sets.join(', ')} WHERE id = ?`, ...vals);
}

export async function deleteChecklistList(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM checklist_lists WHERE id = ?', id);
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
}

export async function deleteChecklistItem(itemId: string, listId: string): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM checklist_items WHERE id = ?', itemId);
    await db.runAsync('UPDATE checklist_lists SET updated_at = ? WHERE id = ?', Date.now(), listId);
  });
}

export async function clearCompletedChecklistItems(listId: string): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM checklist_items WHERE list_id = ? AND completed = 1', listId);
    await db.runAsync('UPDATE checklist_lists SET updated_at = ? WHERE id = ?', Date.now(), listId);
  });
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
}

export async function searchChecklists(query: string): Promise<ChecklistList[]> {
  const all = await listChecklists();
  const q = query.trim().toLowerCase();
  if (!q) return all;
  return all.filter(
    (l) =>
      l.title.toLowerCase().includes(q) ||
      l.items.some(
        (it) =>
          it.text.toLowerCase().includes(q) ||
          it.description.toLowerCase().includes(q),
      ),
  );
}
