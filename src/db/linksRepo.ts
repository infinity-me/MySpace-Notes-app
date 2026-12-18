import { getDatabase } from './database';
import { LinkPreviewItem, SavedLinkRecord } from '../types/models';
import { createId } from '../utils/id';
import { extractDomainFromUrl, fetchRichLinkPreview } from '../services/linkPreviews';
import { enqueueLocalSyncOp } from '../sync/mobileSyncStore';

interface SavedLinkRow {
  id: string;
  url: string;
  domain: string;
  title: string;
  description: string;
  personal_note: string;
  image_url: string | null;
  cached_thumb_uri: string | null;
  favicon_url: string | null;
  category_id: string | null;
  collection_id: string | null;
  tags_json: string;
  is_pinned: number;
  is_favourite: number;
  is_archived: number;
  is_hidden: number;
  is_locked: number;
  is_deleted: number;
  fetched_at: number | null;
  created_at: number;
  updated_at: number;
}

function mapSavedLinkRow(r: SavedLinkRow): SavedLinkRecord {
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(r.tags_json || '[]');
    if (Array.isArray(parsed)) tags = parsed;
  } catch {
    tags = [];
  }
  const locked = Boolean(r.is_locked);
  return {
    id: r.id,
    url: r.url,
    domain: r.domain,
    title: locked ? 'Protected Link' : r.title,
    description: locked ? '' : r.description,
    personalNote: locked ? '' : r.personal_note,
    imageUrl: locked ? null : r.image_url,
    cachedThumbUri: locked ? null : r.cached_thumb_uri,
    faviconUrl: locked ? null : r.favicon_url,
    categoryId: r.category_id,
    collectionId: r.collection_id,
    tags,
    isPinned: Boolean(r.is_pinned),
    isFavourite: Boolean(r.is_favourite),
    isArchived: Boolean(r.is_archived),
    isHidden: Boolean(r.is_hidden),
    isLocked: locked,
    isDeleted: Boolean(r.is_deleted),
    fetchedAt: r.fetched_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listSavedLinks(options?: {
  filter?: 'all' | 'pinned' | 'favourite' | 'archived' | 'hidden' | 'trash';
  collectionId?: string | null;
  categoryId?: string | null;
  search?: string;
  sortBy?: 'updated_desc' | 'created_desc' | 'alpha_asc' | 'domain';
}): Promise<SavedLinkRecord[]> {
  const db = await getDatabase();
  const where: string[] = [];
  const params: (string | number)[] = [];
  const filter = options?.filter ?? 'all';

  if (filter === 'trash') {
    where.push('is_deleted = 1');
  } else {
    where.push('is_deleted = 0');
  }
  if (filter === 'archived') {
    where.push('is_archived = 1');
  } else if (filter !== 'trash') {
    where.push('is_archived = 0');
  }
  if (filter === 'hidden') {
    where.push('is_hidden = 1');
  } else if (filter !== 'trash') {
    where.push('is_hidden = 0');
  }
  if (filter === 'pinned') where.push('is_pinned = 1');
  if (filter === 'favourite') where.push('is_favourite = 1');

  if (options?.collectionId) {
    where.push('collection_id = ?');
    params.push(options.collectionId);
  }
  if (options?.categoryId) {
    where.push('category_id = ?');
    params.push(options.categoryId);
  }

  const orderBy =
    options?.sortBy === 'created_desc'
      ? 'is_pinned DESC, created_at DESC'
      : options?.sortBy === 'alpha_asc'
      ? 'is_pinned DESC, LOWER(title) ASC'
      : options?.sortBy === 'domain'
      ? 'is_pinned DESC, LOWER(domain) ASC, updated_at DESC'
      : 'is_pinned DESC, updated_at DESC';

  const rows = await db.getAllAsync<SavedLinkRow>(
    `SELECT * FROM saved_links WHERE ${where.join(' AND ')} ORDER BY ${orderBy}`,
    ...params,
  );
  const mapped = rows.map(mapSavedLinkRow);
  const q = (options?.search ?? '').trim().toLowerCase();
  if (!q) return mapped;
  return mapped.filter(
    (l) =>
      l.title.toLowerCase().includes(q) ||
      l.domain.toLowerCase().includes(q) ||
      l.url.toLowerCase().includes(q) ||
      l.description.toLowerCase().includes(q) ||
      l.personalNote.toLowerCase().includes(q) ||
      l.tags.some((t) => t.toLowerCase().includes(q)),
  );
}

export async function saveLinkRecord(
  input: Partial<SavedLinkRecord> & { url: string },
): Promise<SavedLinkRecord> {
  const db = await getDatabase();
  const now = Date.now();
  const id = input.id ?? createId('lnk');
  const existing = await db.getFirstAsync<SavedLinkRow>(
    'SELECT * FROM saved_links WHERE id = ?',
    id,
  );
  const domain = input.domain || extractDomainFromUrl(input.url);
  const rec: SavedLinkRecord = {
    id,
    url: input.url.trim(),
    domain,
    title: (input.title ?? existing?.title ?? domain).trim() || domain,
    description: input.description ?? existing?.description ?? '',
    personalNote: input.personalNote ?? existing?.personal_note ?? '',
    imageUrl: input.imageUrl !== undefined ? input.imageUrl : existing?.image_url ?? null,
    cachedThumbUri:
      input.cachedThumbUri !== undefined ? input.cachedThumbUri : existing?.cached_thumb_uri ?? null,
    faviconUrl: input.faviconUrl !== undefined ? input.faviconUrl : existing?.favicon_url ?? null,
    categoryId: input.categoryId !== undefined ? input.categoryId : existing?.category_id ?? null,
    collectionId:
      input.collectionId !== undefined ? input.collectionId : existing?.collection_id ?? null,
    tags: input.tags ?? [],
    isPinned: input.isPinned ?? Boolean(existing?.is_pinned),
    isFavourite: input.isFavourite ?? Boolean(existing?.is_favourite),
    isArchived: input.isArchived ?? Boolean(existing?.is_archived),
    isHidden: input.isHidden ?? Boolean(existing?.is_hidden),
    isLocked: input.isLocked ?? Boolean(existing?.is_locked),
    isDeleted: input.isDeleted ?? Boolean(existing?.is_deleted),
    fetchedAt: input.fetchedAt !== undefined ? input.fetchedAt : existing?.fetched_at ?? null,
    createdAt: existing?.created_at ?? now,
    updatedAt: now,
  };

  await db.runAsync(
    `INSERT OR REPLACE INTO saved_links (
      id, url, domain, title, description, personal_note, image_url, cached_thumb_uri, favicon_url,
      category_id, collection_id, tags_json, is_pinned, is_favourite, is_archived, is_hidden,
      is_locked, is_deleted, fetched_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    rec.id,
    rec.url,
    rec.domain,
    rec.title,
    rec.description,
    rec.personalNote,
    rec.imageUrl,
    rec.cachedThumbUri,
    rec.faviconUrl,
    rec.categoryId,
    rec.collectionId,
    JSON.stringify(rec.tags),
    rec.isPinned ? 1 : 0,
    rec.isFavourite ? 1 : 0,
    rec.isArchived ? 1 : 0,
    rec.isHidden ? 1 : 0,
    rec.isLocked ? 1 : 0,
    rec.isDeleted ? 1 : 0,
    rec.fetchedAt,
    rec.createdAt,
    rec.updatedAt,
  );
  enqueueLocalSyncOp('saved_link', rec.id, 'upsert', rec as unknown as Record<string, unknown>);
  return rec;
}

export async function refreshSavedLinkMetadata(
  id: string,
  allowNetwork = true,
): Promise<SavedLinkRecord | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<SavedLinkRow>(
    'SELECT * FROM saved_links WHERE id = ?',
    id,
  );
  if (!row) return null;
  const meta = await fetchRichLinkPreview(row.url, { allowNetwork });
  return saveLinkRecord({
    id: row.id,
    url: meta.url,
    domain: meta.domain,
    title: row.title === row.domain || !row.title ? meta.title : row.title,
    description: meta.description || row.description,
    imageUrl: meta.imageUrl ?? row.image_url,
    cachedThumbUri: meta.cachedThumbUri ?? row.cached_thumb_uri,
    faviconUrl: meta.faviconUrl ?? row.favicon_url,
    fetchedAt: meta.fetchedAt ?? Date.now(),
  });
}

export async function deleteSavedLinkPermanent(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM saved_links WHERE id = ?', id);
  enqueueLocalSyncOp('saved_link', id, 'delete', { id });
}

export async function upsertNoteLinkPreview(
  noteId: string,
  item: Omit<LinkPreviewItem, 'id' | 'noteId' | 'createdAt'> & { id?: string },
): Promise<LinkPreviewItem> {
  const db = await getDatabase();
  const existing = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM note_links WHERE note_id = ? AND url = ?',
    noteId,
    item.url,
  );
  const id = item.id ?? existing?.id ?? createId('nlnk');
  const now = Date.now();
  await db.runAsync(
    `INSERT OR REPLACE INTO note_links (
      id, note_id, url, title, description, image_url, favicon_url, cached_thumb_uri, domain, fetched_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    noteId,
    item.url,
    item.title,
    item.description ?? '',
    item.imageUrl ?? null,
    item.faviconUrl ?? null,
    item.cachedThumbUri ?? null,
    item.domain,
    item.fetchedAt ?? null,
    now,
  );
  await db.runAsync('UPDATE notes SET has_links = 1 WHERE id = ?', noteId);
  return {
    id,
    noteId,
    url: item.url,
    title: item.title,
    description: item.description,
    imageUrl: item.imageUrl,
    faviconUrl: item.faviconUrl,
    cachedThumbUri: item.cachedThumbUri,
    domain: item.domain,
    fetchedAt: item.fetchedAt,
    createdAt: now,
  };
}

export async function removeNoteLinkPreview(noteId: string, linkId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM note_links WHERE id = ? AND note_id = ?', linkId, noteId);
  const rem = await db.getFirstAsync<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM note_links WHERE note_id = ?',
    noteId,
  );
  if ((rem?.cnt ?? 0) === 0) {
    await db.runAsync('UPDATE notes SET has_links = 0 WHERE id = ?', noteId);
  }
}
