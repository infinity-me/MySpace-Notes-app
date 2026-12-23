import { getDatabase } from './database';
import {
  Category,
  Collection,
  Folder,
  SmartCollection,
  SmartCollectionFilter,
  Tag,
} from '../types/models';
import { createId } from '../utils/id';
import { enqueueLocalSyncOp } from '../sync/mobileSyncStore';

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'cat_personal', name: 'Personal', icon: 'user', colorHex: '#6D68B5', isDefault: true, sortOrder: 1 },
  { id: 'cat_work', name: 'Work', icon: 'briefcase', colorHex: '#4F5D95', isDefault: true, sortOrder: 2 },
  { id: 'cat_study', name: 'Study', icon: 'graduation-cap', colorHex: '#3E8473', isDefault: true, sortOrder: 3 },
  { id: 'cat_ideas', name: 'Ideas', icon: 'lightbulb', colorHex: '#B68536', isDefault: true, sortOrder: 4 },
  { id: 'cat_memories', name: 'Memories', icon: 'sparkles', colorHex: '#A85C6F', isDefault: true, sortOrder: 5 },
  { id: 'cat_stories', name: 'Stories', icon: 'book-open', colorHex: '#8C6D9B', isDefault: true, sortOrder: 6 },
  { id: 'cat_journal', name: 'Journal', icon: 'feather', colorHex: '#5A7D5B', isDefault: true, sortOrder: 7 },
  { id: 'cat_travel', name: 'Travel', icon: 'compass', colorHex: '#4A7B9D', isDefault: true, sortOrder: 8 },
  { id: 'cat_important', name: 'Important', icon: 'flag', colorHex: '#C25464', isDefault: true, sortOrder: 9 },
  { id: 'cat_shopping', name: 'Shopping', icon: 'shopping-bag', colorHex: '#6C8A6D', isDefault: true, sortOrder: 10 },
  { id: 'cat_movies', name: 'Movies', icon: 'film', colorHex: '#7A6B9B', isDefault: true, sortOrder: 11 },
  { id: 'cat_music', name: 'Music', icon: 'music', colorHex: '#A05C88', isDefault: true, sortOrder: 12 },
  { id: 'cat_books', name: 'Books', icon: 'library', colorHex: '#8C6849', isDefault: true, sortOrder: 13 },
  { id: 'cat_recipes', name: 'Recipes', icon: 'utensils', colorHex: '#B5704A', isDefault: true, sortOrder: 14 },
  { id: 'cat_finance', name: 'Finance', icon: 'wallet', colorHex: '#467E6E', isDefault: true, sortOrder: 15 },
];

export async function ensureDefaultCategories(): Promise<void> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM categories',
  );
  if ((row?.cnt ?? 0) === 0) {
    await db.withTransactionAsync(async () => {
      for (const c of DEFAULT_CATEGORIES) {
        await db.runAsync(
          'INSERT OR IGNORE INTO categories (id, name, icon, color_hex, is_default, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
          c.id,
          c.name,
          c.icon,
          c.colorHex,
          c.isDefault ? 1 : 0,
          c.sortOrder,
        );
      }
    });
  }
}

export async function listCategories(): Promise<Category[]> {
  await ensureDefaultCategories();
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    icon: string;
    color_hex: string;
    is_default: number;
    sort_order: number;
  }>('SELECT * FROM categories ORDER BY sort_order ASC, name ASC');
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    icon: r.icon,
    colorHex: r.color_hex,
    isDefault: Boolean(r.is_default),
    sortOrder: r.sort_order,
  }));
}

export async function upsertCategory(cat: Omit<Category, 'id'> & { id?: string }): Promise<Category> {
  const db = await getDatabase();
  const id = cat.id ?? createId('cat');
  await db.runAsync(
    'INSERT OR REPLACE INTO categories (id, name, icon, color_hex, is_default, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
    id,
    cat.name.trim(),
    cat.icon,
    cat.colorHex,
    cat.isDefault ? 1 : 0,
    cat.sortOrder,
  );
  return { ...cat, id };
}

export async function deleteCategory(id: string): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE notes SET category_id = NULL WHERE category_id = ?', id);
    await db.runAsync('DELETE FROM categories WHERE id = ?', id);
  });
}

export async function listFolders(options?: {
  includeArchived?: boolean;
  includeHidden?: boolean;
}): Promise<Folder[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    parent_id: string | null;
    color_hex: string;
    icon: string;
    is_private: number;
    is_archived?: number;
    is_hidden?: number;
    is_favourite?: number;
    sort_order: number;
    created_at: number;
    updated_at: number;
  }>('SELECT * FROM folders ORDER BY sort_order ASC, is_favourite DESC, name ASC');
  const mapped = rows.map((r) => ({
    id: r.id,
    name: r.name,
    parentId: r.parent_id,
    colorHex: r.color_hex,
    icon: r.icon,
    isPrivate: Boolean(r.is_private),
    isArchived: Boolean(r.is_archived ?? 0),
    isHidden: Boolean(r.is_hidden ?? 0),
    isFavourite: Boolean(r.is_favourite ?? 0),
    sortOrder: r.sort_order,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
  const includeArchived = options?.includeArchived ?? true;
  const includeHidden = options?.includeHidden ?? true;
  return mapped.filter(
    (f) => (includeArchived || !f.isArchived) && (includeHidden || !f.isHidden),
  );
}

export async function createFolder(input: {
  name: string;
  parentId?: string | null;
  colorHex?: string;
  icon?: string;
  isPrivate?: boolean;
  isFavourite?: boolean;
}): Promise<Folder> {
  const db = await getDatabase();
  const now = Date.now();
  const maxRow = await db.getFirstAsync<{ max_order: number | null }>(
    'SELECT MAX(sort_order) as max_order FROM folders',
  );
  const nextOrder = (maxRow?.max_order ?? -1) + 1;
  const folder: Folder = {
    id: createId('fld'),
    name: input.name.trim(),
    parentId: input.parentId ?? null,
    colorHex: input.colorHex ?? '#6D68B5',
    icon: input.icon ?? 'folder',
    isPrivate: Boolean(input.isPrivate),
    isArchived: false,
    isHidden: false,
    isFavourite: Boolean(input.isFavourite),
    sortOrder: nextOrder,
    createdAt: now,
    updatedAt: now,
  };
  await db.runAsync(
    'INSERT INTO folders (id, name, parent_id, color_hex, icon, is_private, is_archived, is_hidden, is_favourite, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    folder.id,
    folder.name,
    folder.parentId,
    folder.colorHex,
    folder.icon,
    folder.isPrivate ? 1 : 0,
    0,
    0,
    folder.isFavourite ? 1 : 0,
    folder.sortOrder,
    folder.createdAt,
    folder.updatedAt,
  );
  enqueueLocalSyncOp('folder', folder.id, 'upsert', folder as unknown as Record<string, unknown>);
  return folder;
}

export async function updateFolder(
  id: string,
  patch: Partial<
    Pick<
      Folder,
      'name' | 'parentId' | 'colorHex' | 'icon' | 'isPrivate' | 'isArchived' | 'isHidden' | 'isFavourite' | 'sortOrder'
    >
  >,
): Promise<void> {
  const db = await getDatabase();
  const sets: string[] = ['updated_at = ?'];
  const vals: (string | number | null)[] = [Date.now()];
  if (patch.name !== undefined) {
    sets.push('name = ?');
    vals.push(patch.name.trim());
  }
  if (patch.parentId !== undefined) {
    sets.push('parent_id = ?');
    vals.push(patch.parentId === id ? null : patch.parentId);
  }
  if (patch.colorHex !== undefined) {
    sets.push('color_hex = ?');
    vals.push(patch.colorHex);
  }
  if (patch.icon !== undefined) {
    sets.push('icon = ?');
    vals.push(patch.icon);
  }
  if (patch.isPrivate !== undefined) {
    sets.push('is_private = ?');
    vals.push(patch.isPrivate ? 1 : 0);
  }
  if (patch.isArchived !== undefined) {
    sets.push('is_archived = ?');
    vals.push(patch.isArchived ? 1 : 0);
  }
  if (patch.isHidden !== undefined) {
    sets.push('is_hidden = ?');
    vals.push(patch.isHidden ? 1 : 0);
  }
  if (patch.isFavourite !== undefined) {
    sets.push('is_favourite = ?');
    vals.push(patch.isFavourite ? 1 : 0);
  }
  if (patch.sortOrder !== undefined) {
    sets.push('sort_order = ?');
    vals.push(patch.sortOrder);
  }
  vals.push(id);
  await db.runAsync(`UPDATE folders SET ${sets.join(', ')} WHERE id = ?`, ...vals);
  const updated = await db.getFirstAsync<{
    id: string;
    name: string;
    parent_id: string | null;
    color_hex: string;
    icon: string;
    is_private: number;
    is_archived: number;
    is_hidden: number;
    is_favourite: number;
    sort_order: number;
    created_at: number;
    updated_at: number;
  }>('SELECT * FROM folders WHERE id = ?', id);
  if (updated) {
    enqueueLocalSyncOp('folder', id, 'upsert', {
      id: updated.id,
      name: updated.name,
      parentId: updated.parent_id,
      colorHex: updated.color_hex,
      icon: updated.icon,
      isPrivate: Boolean(updated.is_private),
      isArchived: Boolean(updated.is_archived),
      isHidden: Boolean(updated.is_hidden),
      isFavourite: Boolean(updated.is_favourite),
      sortOrder: updated.sort_order,
      createdAt: updated.created_at,
      updatedAt: updated.updated_at,
    });
  }
}

export async function reorderFolders(orderedIds: string[]): Promise<void> {
  const db = await getDatabase();
  const now = Date.now();
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < orderedIds.length; i++) {
      await db.runAsync(
        'UPDATE folders SET sort_order = ?, updated_at = ? WHERE id = ?',
        i,
        now,
        orderedIds[i],
      );
    }
  });
  for (let i = 0; i < orderedIds.length; i++) {
    const f = await db.getFirstAsync<{
      id: string;
      name: string;
      parent_id: string | null;
      color_hex: string;
      icon: string;
      is_private: number;
      is_archived: number;
      is_hidden: number;
      is_favourite: number;
      sort_order: number;
      created_at: number;
      updated_at: number;
    }>('SELECT * FROM folders WHERE id = ?', orderedIds[i]);
    if (f) {
      enqueueLocalSyncOp('folder', f.id, 'upsert', {
        id: f.id,
        name: f.name,
        parentId: f.parent_id,
        colorHex: f.color_hex,
        icon: f.icon,
        isPrivate: Boolean(f.is_private),
        isArchived: Boolean(f.is_archived),
        isHidden: Boolean(f.is_hidden),
        isFavourite: Boolean(f.is_favourite),
        sortOrder: f.sort_order,
        createdAt: f.created_at,
        updatedAt: f.updated_at,
      });
    }
  }
}

export async function deleteFolder(id: string, targetFolderId: string | null = null): Promise<void> {
  const db = await getDatabase();
  const safeTarget = targetFolderId && targetFolderId !== id ? targetFolderId : null;
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE folders SET parent_id = NULL WHERE parent_id = ?', id);
    await db.runAsync('UPDATE notes SET folder_id = ? WHERE folder_id = ?', safeTarget, id);
    await db.runAsync('DELETE FROM folders WHERE id = ?', id);
  });
  enqueueLocalSyncOp('folder', id, 'delete', { id });
}

export async function listTags(): Promise<Tag[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    color_hex: string;
  }>('SELECT * FROM tags ORDER BY name ASC');
  return rows.map((r) => ({ id: r.id, name: r.name, colorHex: r.color_hex }));
}

export async function upsertTag(name: string, colorHex = '#6D68B5'): Promise<Tag> {
  const db = await getDatabase();
  const clean = name.trim().replace(/^#/, '');
  const existing = await db.getFirstAsync<{
    id: string;
    name: string;
    color_hex: string;
  }>('SELECT * FROM tags WHERE LOWER(name) = LOWER(?)', clean);
  if (existing) {
    if (colorHex && existing.color_hex !== colorHex) {
      await db.runAsync('UPDATE tags SET color_hex = ? WHERE id = ?', colorHex, existing.id);
    }
    return { id: existing.id, name: existing.name, colorHex: colorHex || existing.color_hex };
  }
  const tag: Tag = { id: createId('tag'), name: clean, colorHex };
  await db.runAsync(
    'INSERT INTO tags (id, name, color_hex) VALUES (?, ?, ?)',
    tag.id,
    tag.name,
    tag.colorHex,
  );
  return tag;
}

export async function listCollections(): Promise<Collection[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    description: string;
    color_hex: string;
    icon: string;
    created_at: number;
  }>('SELECT * FROM collections ORDER BY created_at DESC');
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    colorHex: r.color_hex,
    icon: r.icon,
    createdAt: r.created_at,
  }));
}

export async function createCollection(input: {
  name: string;
  description?: string;
  colorHex?: string;
  icon?: string;
}): Promise<Collection> {
  const db = await getDatabase();
  const col: Collection = {
    id: createId('col'),
    name: input.name.trim(),
    description: input.description ?? '',
    colorHex: input.colorHex ?? '#6D68B5',
    icon: input.icon ?? 'layers',
    createdAt: Date.now(),
  };
  await db.runAsync(
    'INSERT INTO collections (id, name, description, color_hex, icon, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    col.id,
    col.name,
    col.description,
    col.colorHex,
    col.icon,
    col.createdAt,
  );
  return col;
}

export async function addNoteToCollection(collectionId: string, noteId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'INSERT OR IGNORE INTO collection_notes (collection_id, note_id) VALUES (?, ?)',
    collectionId,
    noteId,
  );
}

export async function removeNoteFromCollection(collectionId: string, noteId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'DELETE FROM collection_notes WHERE collection_id = ? AND note_id = ?',
    collectionId,
    noteId,
  );
}

export async function deleteCollection(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM collections WHERE id = ?', id);
}

export async function deleteSmartCollection(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM smart_collections WHERE id = ?', id);
}

export async function deleteTag(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM tags WHERE id = ?', id);
}

export async function listSmartCollections(): Promise<SmartCollection[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    icon: string;
    color_hex: string;
    filter_json: string;
    created_at: number;
  }>('SELECT * FROM smart_collections ORDER BY created_at DESC');
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    icon: r.icon,
    colorHex: r.color_hex,
    filter: JSON.parse(r.filter_json) as SmartCollectionFilter,
    createdAt: r.created_at,
  }));
}

export async function createSmartCollection(input: {
  name: string;
  icon?: string;
  colorHex?: string;
  filter: SmartCollectionFilter;
}): Promise<SmartCollection> {
  const db = await getDatabase();
  const sc: SmartCollection = {
    id: createId('sc'),
    name: input.name.trim(),
    icon: input.icon ?? 'sparkles',
    colorHex: input.colorHex ?? '#6D68B5',
    filter: input.filter,
    createdAt: Date.now(),
  };
  await db.runAsync(
    'INSERT INTO smart_collections (id, name, icon, color_hex, filter_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    sc.id,
    sc.name,
    sc.icon,
    sc.colorHex,
    JSON.stringify(sc.filter),
    sc.createdAt,
  );
  return sc;
}
