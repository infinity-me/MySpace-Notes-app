import { ChecklistItem, RichDocument } from '../types/models';
import { compareHlc, receiveHlc, tickHlc } from './hlc';
import {
  doesDeleteWinConflict,
  mergeChecklistItems,
  mergeFieldMaps,
  mergeRichDocuments,
} from './conflictResolver';
import { sha256HexBytes } from './deviceIdentity';

export type SyncEntityType =
  | 'note'
  | 'folder'
  | 'checklist'
  | 'calendar_event'
  | 'birthday'
  | 'sticky'
  | 'gratitude'
  | 'saved_link'
  | 'audio_note'
  | 'tag'
  | 'category'
  | 'collection'
  | 'studio_profile'
  | 'vault_entry'
  | 'settings';

export type SyncOpType = 'upsert' | 'delete' | 'restore';

export interface SyncOperation {
  opId: string;
  entityType: SyncEntityType;
  entityId: string;
  opType: SyncOpType;
  deviceId: string;
  hlc: string;
  revision: number;
  payload: Record<string, unknown>;
  schemaVersion: number;
  createdAt: number;
}

export interface SqlDbAdapter {
  getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]>;
  runAsync(sql: string, ...params: unknown[]): Promise<unknown>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

const LAST_HLC_CURSOR_KEY = 'local_hlc_head';

function createOpId(deviceId: string, hlc: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `op_${deviceId}_${hlc}_${rand}`;
}

export async function getLastHlcHead(db: SqlDbAdapter): Promise<string | null> {
  const row = await db.getFirstAsync<{ last_hlc: string }>(
    'SELECT last_hlc FROM sync_cursors WHERE cursor_key = ?',
    LAST_HLC_CURSOR_KEY,
  );
  return row?.last_hlc || null;
}

async function setLastHlcHead(db: SqlDbAdapter, hlc: string): Promise<void> {
  await db.runAsync(
    'INSERT OR REPLACE INTO sync_cursors (cursor_key, last_hlc, last_seq, updated_at) VALUES (?, ?, ?, ?)',
    LAST_HLC_CURSOR_KEY,
    hlc,
    0,
    Date.now(),
  );
}

/**
 * Records a local database mutation transactionally in `sync_ops` + `sync_tombstones`.
 * Called non-blockingly so normal offline saves remain instantaneous.
 */
export async function recordSyncOperation(
  db: SqlDbAdapter,
  input: {
    entityType: SyncEntityType;
    entityId: string;
    opType: SyncOpType;
    deviceId: string;
    payload: Record<string, unknown>;
    revision?: number;
  },
): Promise<SyncOperation> {
  const now = Date.now();
  const prevHlc = await getLastHlcHead(db);
  const nextHlc = tickHlc(prevHlc, input.deviceId, now);
  const op: SyncOperation = {
    opId: createOpId(input.deviceId, nextHlc),
    entityType: input.entityType,
    entityId: input.entityId,
    opType: input.opType,
    deviceId: input.deviceId,
    hlc: nextHlc,
    revision: input.revision ?? 1,
    payload: input.payload,
    schemaVersion: 2,
    createdAt: now,
  };

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT OR IGNORE INTO sync_ops (
        op_id, entity_type, entity_id, op_type, device_id, hlc, revision,
        payload_json, schema_version, created_at, synced_drive
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      op.opId,
      op.entityType,
      op.entityId,
      op.opType,
      op.deviceId,
      op.hlc,
      op.revision,
      JSON.stringify(op.payload),
      op.schemaVersion,
      op.createdAt,
    );

    const entKey = `${op.entityType}:${op.entityId}`;
    if (op.opType === 'delete') {
      await db.runAsync(
        `INSERT OR REPLACE INTO sync_tombstones (
          entity_key, entity_type, entity_id, deleted_at, hlc, device_id
        ) VALUES (?, ?, ?, ?, ?, ?)`,
        entKey,
        op.entityType,
        op.entityId,
        now,
        op.hlc,
        op.deviceId,
      );
    } else if (op.opType === 'restore') {
      await db.runAsync('DELETE FROM sync_tombstones WHERE entity_key = ?', entKey);
    }

    await setLastHlcHead(db, nextHlc);
  });

  return op;
}

export async function listOpsSince(
  db: SqlDbAdapter,
  sinceHlc: string | null,
  limit: number = 500,
): Promise<SyncOperation[]> {
  const { ops } = await listOpsSincePaged(db, sinceHlc, limit);
  return ops;
}

export async function listOpsSincePaged(
  db: SqlDbAdapter,
  sinceHlc: string | null,
  limit: number = 400,
): Promise<{ ops: SyncOperation[]; hasMore: boolean }> {
  const fetchLimit = Math.max(1, limit) + 1;
  const rows = sinceHlc
    ? await db.getAllAsync<{
        op_id: string;
        entity_type: SyncEntityType;
        entity_id: string;
        op_type: SyncOpType;
        device_id: string;
        hlc: string;
        revision: number;
        payload_json: string;
        schema_version: number;
        created_at: number;
      }>(
        'SELECT * FROM sync_ops WHERE hlc > ? ORDER BY hlc ASC LIMIT ?',
        sinceHlc,
        fetchLimit,
      )
    : await db.getAllAsync<{
        op_id: string;
        entity_type: SyncEntityType;
        entity_id: string;
        op_type: SyncOpType;
        device_id: string;
        hlc: string;
        revision: number;
        payload_json: string;
        schema_version: number;
        created_at: number;
      }>('SELECT * FROM sync_ops ORDER BY hlc ASC LIMIT ?', fetchLimit);

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  const ops = slice.map((r) => {
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(r.payload_json || '{}');
    } catch {
      payload = {};
    }
    return {
      opId: r.op_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      opType: r.op_type,
      deviceId: r.device_id,
      hlc: r.hlc,
      revision: r.revision,
      payload,
      schemaVersion: r.schema_version,
      createdAt: r.created_at,
    };
  });
  return { ops, hasMore };
}

export async function getPeerCursor(db: SqlDbAdapter, peerKey: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ last_hlc: string }>(
    'SELECT last_hlc FROM sync_cursors WHERE cursor_key = ?',
    peerKey,
  );
  return row?.last_hlc || null;
}

export async function setPeerCursor(
  db: SqlDbAdapter,
  peerKey: string,
  lastHlc: string,
): Promise<void> {
  await db.runAsync(
    'INSERT OR REPLACE INTO sync_cursors (cursor_key, last_hlc, last_seq, updated_at) VALUES (?, ?, ?, ?)',
    peerKey,
    lastHlc,
    0,
    Date.now(),
  );
}

export async function countPendingSyncOps(db: SqlDbAdapter): Promise<number> {
  const row = await db.getFirstAsync<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM sync_ops WHERE synced_drive = 0',
  );
  return row?.cnt ?? 0;
}

export async function countPendingOpsForMode(
  db: SqlDbAdapter,
  mode: 'disabled' | 'wifi' | 'drive' | 'hybrid',
  pairedPeerIds: string[] = [],
  includeVault = false,
  localDeviceId?: string,
): Promise<number> {
  if (mode === 'disabled') return 0;
  if (mode === 'drive' || mode === 'hybrid') {
    const row = await db.getFirstAsync<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM sync_ops WHERE synced_drive = 0 AND (? = 1 OR entity_type != 'vault_entry')`,
      includeVault ? 1 : 0,
    );
    return row?.cnt ?? 0;
  }
  // Wi-Fi only mode: measure unsent locally-generated operations against oldest trusted peer outbound cursor
  if (pairedPeerIds.length === 0) {
    const row = await db.getFirstAsync<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM sync_ops WHERE synced_drive = 0 AND (? = 1 OR entity_type != 'vault_entry')`,
      includeVault ? 1 : 0,
    );
    return row?.cnt ?? 0;
  }
  let earliestCursor: string | null = null;
  let hasUncursedPeer = false;
  for (const id of pairedPeerIds) {
    const cur = await getPeerCursor(db, `wifi_out_${id}`);
    if (!cur) {
      hasUncursedPeer = true;
      break;
    }
    if (earliestCursor === null || cur < earliestCursor) {
      earliestCursor = cur;
    }
  }
  const deviceFilter = localDeviceId ? ' AND device_id = ?' : '';
  if (hasUncursedPeer || !earliestCursor) {
    const params: unknown[] = [includeVault ? 1 : 0];
    if (localDeviceId) params.push(localDeviceId);
    const row = await db.getFirstAsync<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM sync_ops WHERE (? = 1 OR entity_type != 'vault_entry')${deviceFilter}`,
      ...params,
    );
    return row?.cnt ?? 0;
  }
  const params: unknown[] = [earliestCursor, includeVault ? 1 : 0];
  if (localDeviceId) params.push(localDeviceId);
  const row = await db.getFirstAsync<{ cnt: number }>(
    `SELECT COUNT(*) as cnt FROM sync_ops WHERE hlc > ? AND (? = 1 OR entity_type != 'vault_entry')${deviceFilter}`,
    ...params,
  );
  return row?.cnt ?? 0;
}

export async function markOpsSyncedToDrive(db: SqlDbAdapter, opIds: string[]): Promise<void> {
  if (opIds.length === 0) return;
  await db.withTransactionAsync(async () => {
    for (const opId of opIds) {
      await db.runAsync('UPDATE sync_ops SET synced_drive = 1 WHERE op_id = ?', opId);
    }
  });
}

export interface ApplySyncOptions {
  allowVaultSync?: boolean;
  onVaultEntryOp?: (op: SyncOperation) => Promise<void>;
}

async function applySingleOperationToLocalTables(
  db: SqlDbAdapter,
  op: SyncOperation,
  localHlc: string,
  options?: ApplySyncOptions,
): Promise<{ conflictCreated: boolean; deferred?: boolean }> {
  const entKey = `${op.entityType}:${op.entityId}`;
  const tomb = await db.getFirstAsync<{ hlc: string }>(
    'SELECT hlc FROM sync_tombstones WHERE entity_key = ?',
    entKey,
  );

  if (
    doesDeleteWinConflict({
      tombstoneHlc: tomb?.hlc,
      candidateOpHlc: op.hlc,
      opType: op.opType,
    })
  ) {
    if (op.opType === 'delete') {
      await db.runAsync(
        `INSERT OR REPLACE INTO sync_tombstones (
          entity_key, entity_type, entity_id, deleted_at, hlc, device_id
        ) VALUES (?, ?, ?, ?, ?, ?)`,
        entKey,
        op.entityType,
        op.entityId,
        Date.now(),
        op.hlc,
        op.deviceId,
      );
    }
    // Apply deletion softly to target entity table
    if (op.entityType === 'note') {
      await db.runAsync('UPDATE notes SET is_deleted = 1, deleted_at = ?, updated_at = ? WHERE id = ?', Date.now(), Date.now(), op.entityId);
    } else if (op.entityType === 'folder') {
      await db.runAsync('DELETE FROM folders WHERE id = ?', op.entityId);
    } else if (op.entityType === 'calendar_event') {
      await db.runAsync('DELETE FROM calendar_events WHERE id = ?', op.entityId);
    } else if (op.entityType === 'birthday') {
      await db.runAsync('DELETE FROM birthdays WHERE id = ?', op.entityId);
    } else if (op.entityType === 'sticky') {
      await db.runAsync('DELETE FROM sticky_notes WHERE id = ?', op.entityId);
    } else if (op.entityType === 'gratitude') {
      await db.runAsync('DELETE FROM gratitude_entries WHERE id = ?', op.entityId);
    } else if (op.entityType === 'checklist') {
      await db.runAsync('DELETE FROM checklist_lists WHERE id = ?', op.entityId);
    } else if (op.entityType === 'saved_link') {
      await db.runAsync('UPDATE saved_links SET is_deleted = 1, updated_at = ? WHERE id = ?', Date.now(), op.entityId);
    } else if (op.entityType === 'audio_note') {
      await db.runAsync('UPDATE audio_notes SET is_deleted = 1, updated_at = ? WHERE id = ?', Date.now(), op.entityId);
    } else if (op.entityType === 'vault_entry') {
      if (options?.allowVaultSync && options.onVaultEntryOp) {
        await options.onVaultEntryOp(op);
      } else {
        return { conflictCreated: false, deferred: !options?.allowVaultSync };
      }
    }
    return { conflictCreated: false };
  }

  // Upsert or Restore
  if (op.entityType === 'vault_entry') {
    if (!options?.allowVaultSync || !options.onVaultEntryOp) {
      return { conflictCreated: false, deferred: true };
    }
    if (op.opType === 'restore') {
      await db.runAsync('DELETE FROM sync_tombstones WHERE entity_key = ?', entKey);
    }
    await options.onVaultEntryOp(op);
    return { conflictCreated: false };
  }

  if (op.opType === 'restore') {
    await db.runAsync('DELETE FROM sync_tombstones WHERE entity_key = ?', entKey);
  }

  const p = op.payload;

  if (op.entityType === 'note') {
    const existing = await db.getFirstAsync<{
      title: string;
      document_json: string;
      kind: string;
      folder_id: string | null;
      category_id: string | null;
      is_pinned: number;
      is_favourite: number;
      is_archived: number;
      is_hidden: number;
      is_locked: number;
      is_deleted: number;
      priority: string | null;
      sort_order: number | null;
      appearance_json: string;
      created_at: number;
      updated_at: number;
    }>('SELECT * FROM notes WHERE id = ?', op.entityId);

    if (!existing) {
      await db.runAsync(
        `INSERT OR REPLACE INTO notes (
          id, kind, title, excerpt, document_json, plain_text, word_count,
          folder_id, category_id, is_pinned, is_favourite, is_archived,
          is_hidden, is_locked, is_deleted, deleted_at, appearance_json,
          preview_override, color_hex, reminder_at, notification_id,
          mood, event_date, location_name, memory_type, journal_period,
          gratitude_json, goal_text, habit_notes, prompt_used,
          priority, sort_order, last_accessed_at,
          is_sample, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        op.entityId,
        String(p.kind ?? 'note'),
        String(p.title ?? ''),
        String(p.excerpt ?? ''),
        String(p.documentJson ?? '{}'),
        String(p.plainText ?? ''),
        Number(p.wordCount ?? 0),
        (p.folderId as string | null) ?? null,
        (p.categoryId as string | null) ?? null,
        p.isPinned ? 1 : 0,
        p.isFavourite ? 1 : 0,
        p.isArchived ? 1 : 0,
        p.isHidden ? 1 : 0,
        p.isLocked ? 1 : 0,
        p.isDeleted ? 1 : 0,
        (p.deletedAt as number | null) ?? null,
        String(p.appearanceJson ?? '{"backgroundType":"default"}'),
        (p.previewOverride as string | null) ?? null,
        (p.colorHex as string | null) ?? null,
        (p.reminderAt as number | null) ?? null,
        null,
        (p.mood as string | null) ?? null,
        (p.eventDate as string | null) ?? null,
        (p.locationName as string | null) ?? null,
        (p.memoryType as string | null) ?? null,
        (p.journalPeriod as string | null) ?? null,
        String(p.gratitudeJson ?? '[]'),
        String(p.goalText ?? ''),
        String(p.habitNotes ?? ''),
        String(p.promptUsed ?? ''),
        String(p.priority ?? 'medium'),
        Number(p.sortOrder ?? 0),
        Number(p.lastAccessedAt ?? op.createdAt),
        Number(p.createdAt ?? op.createdAt),
        Number(p.updatedAt ?? op.createdAt),
      );
      return { conflictCreated: false };
    }

    // Causal field merge + RichDocument 3-way block merge
    const mergedFields = mergeFieldMaps({
      localFields: {
        title: existing.title,
        folderId: existing.folder_id,
        categoryId: existing.category_id,
        isPinned: Boolean(existing.is_pinned),
        isFavourite: Boolean(existing.is_favourite),
        isArchived: Boolean(existing.is_archived),
        isHidden: Boolean(existing.is_hidden),
        isLocked: Boolean(existing.is_locked),
        isDeleted: Boolean(existing.is_deleted),
        priority: existing.priority ?? 'medium',
        sortOrder: existing.sort_order ?? 0,
      },
      localFieldClocks: {},
      remoteFields: p,
      remoteHlc: op.hlc,
    });

    let conflictCreated = false;
    let nextDocJson = existing.document_json;
    if (typeof p.documentJson === 'string' && p.documentJson !== existing.document_json) {
      try {
        const localDoc = JSON.parse(existing.document_json) as RichDocument;
        const remoteDoc = JSON.parse(p.documentJson) as RichDocument;
        const res = mergeRichDocuments(localDoc, remoteDoc, localHlc, op.hlc);
        nextDocJson = JSON.stringify(res.merged);
        if (res.hasConflict && res.preservedAlternateDoc) {
          conflictCreated = true;
          await db.runAsync(
            `INSERT INTO note_revisions (id, note_id, title, document_json, revision, reason, device_id, created_at)
             VALUES (?, ?, ?, ?, ?, 'conflict', ?, ?)`,
            `rev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            op.entityId,
            `${String(mergedFields.merged.title ?? existing.title)} (Conflict Draft)`,
            JSON.stringify(res.preservedAlternateDoc),
            op.revision,
            op.deviceId,
            Date.now(),
          );
        }
      } catch {
        nextDocJson = p.documentJson;
      }
    }

    const m = mergedFields.merged;
    await db.runAsync(
      `UPDATE notes SET
        title = ?, document_json = ?, folder_id = ?, category_id = ?,
        is_pinned = ?, is_favourite = ?, is_archived = ?, is_hidden = ?,
        is_locked = ?, is_deleted = ?, priority = ?, sort_order = ?, updated_at = ?
       WHERE id = ?`,
      String(m.title ?? existing.title),
      nextDocJson,
      (m.folderId as string | null) ?? null,
      (m.categoryId as string | null) ?? null,
      m.isPinned ? 1 : 0,
      m.isFavourite ? 1 : 0,
      m.isArchived ? 1 : 0,
      m.isHidden ? 1 : 0,
      m.isLocked ? 1 : 0,
      m.isDeleted ? 1 : 0,
      String(m.priority ?? 'medium'),
      Number(m.sortOrder ?? 0),
      Math.max(existing.updated_at, Number(p.updatedAt ?? op.createdAt)),
      op.entityId,
    );
    return { conflictCreated };
  }

  if (op.entityType === 'checklist') {
    const existingRows = await db.getAllAsync<{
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
    }>('SELECT * FROM checklist_items WHERE list_id = ?', op.entityId);

    const localItems: ChecklistItem[] = existingRows.map((r) => ({
      id: r.id,
      listId: r.list_id,
      section: r.section,
      text: r.text,
      description: r.description,
      completed: Boolean(r.completed),
      priority: (r.priority as ChecklistItem['priority']) || 'medium',
      colorHex: r.color_hex,
      dueDate: r.due_date,
      reminderAt: r.reminder_at,
      sortOrder: r.sort_order,
      createdAt: r.created_at,
    }));
    const remoteItems = Array.isArray(p.items) ? (p.items as ChecklistItem[]) : [];
    const mergedItems = mergeChecklistItems(localItems, remoteItems, localHlc, op.hlc);

    await db.runAsync(
      `INSERT OR REPLACE INTO checklist_lists (
        id, title, description, category_id, tags_json, due_date, color_hex,
        sort_mode, is_pinned, is_favourite, is_archived, linked_note_id,
        is_sample, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      op.entityId,
      String(p.title ?? 'Checklist'),
      String(p.description ?? ''),
      (p.categoryId as string | null) ?? null,
      JSON.stringify(p.tags ?? []),
      (p.dueDate as string | null) ?? null,
      String(p.colorHex ?? '#B57424'),
      String(p.sortMode ?? 'manual'),
      p.isPinned ? 1 : 0,
      p.isFavourite ? 1 : 0,
      p.isArchived ? 1 : 0,
      (p.linkedNoteId as string | null) ?? null,
      Number(p.createdAt ?? op.createdAt),
      Number(p.updatedAt ?? op.createdAt),
    );
    for (const it of mergedItems) {
      await db.runAsync(
        `INSERT OR REPLACE INTO checklist_items (
          id, list_id, section, text, description, completed, priority, color_hex,
          due_date, reminder_at, notification_id, sort_order, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        it.id,
        op.entityId,
        it.section || 'General',
        it.text,
        it.description || '',
        it.completed ? 1 : 0,
        it.priority || 'medium',
        it.colorHex ?? null,
        it.dueDate ?? null,
        it.reminderAt ?? null,
        it.sortOrder,
        it.createdAt,
      );
    }
    return { conflictCreated: false };
  }

  if (op.entityType === 'folder') {
    await db.runAsync(
      `INSERT OR REPLACE INTO folders (
        id, name, parent_id, color_hex, icon, is_private, is_archived, is_hidden, is_favourite, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      op.entityId,
      String(p.name ?? 'Folder'),
      (p.parentId as string | null) ?? null,
      String(p.colorHex ?? '#B57424'),
      String(p.icon ?? 'folder'),
      p.isPrivate ? 1 : 0,
      p.isArchived ? 1 : 0,
      p.isHidden ? 1 : 0,
      p.isFavourite ? 1 : 0,
      Number(p.sortOrder ?? 0),
      Number(p.createdAt ?? op.createdAt),
      Number(p.updatedAt ?? op.createdAt),
    );
    return { conflictCreated: false };
  }

  if (op.entityType === 'calendar_event') {
    await db.runAsync(
      `INSERT OR REPLACE INTO calendar_events (
        id, title, description, date_iso, time_start, time_end,
        event_type, is_all_day, location, custom_icon, priority,
        color_hex, category_id, recurrence, recurrence_interval, recurrence_weekdays_json, recurrence_end_iso,
        reminder_minutes, notification_id, reminder_offsets_json, notification_ids_json,
        linked_note_id, attachment_uri, completed_at, snoozed_until, is_important, is_sample, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, '[]', ?, ?, ?, ?, ?, 0, ?, ?)`,
      op.entityId,
      String(p.title ?? 'Event'),
      String(p.description ?? ''),
      String(p.dateISO ?? new Date().toISOString().slice(0, 10)),
      (p.timeStart as string | null) ?? null,
      (p.timeEnd as string | null) ?? null,
      String(p.eventType ?? 'general'),
      p.isAllDay ? 1 : 0,
      String(p.location ?? ''),
      (p.customIcon as string | null) ?? null,
      String(p.priority ?? 'medium'),
      String(p.colorHex ?? '#B57424'),
      (p.categoryId as string | null) ?? null,
      String(p.recurrence ?? 'none'),
      Number(p.recurrenceInterval ?? 1),
      JSON.stringify(p.recurrenceWeekdays ?? []),
      (p.recurrenceEndISO as string | null) ?? null,
      (p.reminderMinutesBefore as number | null) ?? null,
      JSON.stringify(p.reminderOffsets ?? []),
      (p.linkedNoteId as string | null) ?? null,
      (p.attachmentUri as string | null) ?? null,
      (p.completedAt as number | null) ?? null,
      (p.snoozedUntil as number | null) ?? null,
      p.isImportant ? 1 : 0,
      Number(p.createdAt ?? op.createdAt),
      Number(p.updatedAt ?? op.createdAt),
    );
    return { conflictCreated: false };
  }

  if (op.entityType === 'birthday') {
    await db.runAsync(
      `INSERT OR REPLACE INTO birthdays (
        id, person_name, birth_date_iso, relationship, photo_uri, note,
        reminder_offsets_json, notification_ids_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`,
      op.entityId,
      String(p.personName ?? 'Birthday'),
      String(p.birthDateISO ?? '2000-01-01'),
      String(p.relationship ?? ''),
      (p.photoUri as string | null) ?? null,
      String(p.note ?? ''),
      JSON.stringify(p.reminderOffsets ?? [0]),
      Number(p.createdAt ?? op.createdAt),
      Number(p.updatedAt ?? op.createdAt),
    );
    return { conflictCreated: false };
  }

  if (op.entityType === 'saved_link') {
    await db.runAsync(
      `INSERT OR REPLACE INTO saved_links (
        id, url, domain, title, description, personal_note, image_url, cached_thumb_uri, favicon_url,
        category_id, collection_id, tags_json, is_pinned, is_favourite, is_archived, is_hidden, is_locked, is_deleted,
        fetched_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      op.entityId,
      String(p.url ?? ''),
      String(p.domain ?? ''),
      String(p.title ?? ''),
      String(p.description ?? ''),
      String(p.personalNote ?? ''),
      (p.imageUrl as string | null) ?? null,
      (p.cachedThumbUri as string | null) ?? null,
      (p.faviconUrl as string | null) ?? null,
      (p.categoryId as string | null) ?? null,
      (p.collectionId as string | null) ?? null,
      JSON.stringify(p.tags ?? []),
      p.isPinned ? 1 : 0,
      p.isFavourite ? 1 : 0,
      p.isArchived ? 1 : 0,
      p.isHidden ? 1 : 0,
      p.isLocked ? 1 : 0,
      p.isDeleted ? 1 : 0,
      (p.fetchedAt as number | null) ?? null,
      Number(p.createdAt ?? op.createdAt),
      Number(p.updatedAt ?? op.createdAt),
    );
    return { conflictCreated: false };
  }

  if (op.entityType === 'sticky') {
    await db.runAsync(
      `INSERT OR REPLACE INTO sticky_notes (
        id, title, content, color_hex, bg_style, size, is_pinned, is_checklist,
        checklist_rows_json, is_collapsed, pos_x, pos_y, z_index, is_sample, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      op.entityId,
      String(p.title ?? ''),
      String(p.content ?? ''),
      String(p.colorHex ?? '#FFF3B0'),
      String(p.bgStyle ?? 'matte'),
      String(p.size ?? 'medium'),
      p.isPinned ? 1 : 0,
      p.isChecklist ? 1 : 0,
      JSON.stringify(p.checklistRows ?? []),
      p.isCollapsed ? 1 : 0,
      Number(p.posX ?? 16),
      Number(p.posY ?? 16),
      Number(p.zIndex ?? 1),
      Number(p.createdAt ?? op.createdAt),
      Number(p.updatedAt ?? op.createdAt),
    );
    return { conflictCreated: false };
  }

  if (op.entityType === 'gratitude') {
    await db.runAsync(
      `INSERT OR REPLACE INTO gratitude_entries (
        id, content, date_iso, mood, category, is_sample, created_at
      ) VALUES (?, ?, ?, ?, ?, 0, ?)`,
      op.entityId,
      String(p.content ?? ''),
      String(p.dateISO ?? new Date().toISOString().slice(0, 10)),
      (p.mood as string | null) ?? null,
      String(p.category ?? 'Daily'),
      Number(p.createdAt ?? op.createdAt),
    );
    return { conflictCreated: false };
  }

  if (op.entityType === 'audio_note') {
    await db.runAsync(
      `INSERT OR REPLACE INTO audio_notes (
        id, title, audio_uri, duration_ms, size_bytes, waveform_json, transcript,
        linked_note_id, folder_id, category_id, tags_json,
        is_pinned, is_favourite, is_archived, is_hidden, is_locked, is_deleted,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      op.entityId,
      String(p.title ?? 'Voice Recording'),
      String(p.audioUri ?? ''),
      Number(p.durationMs ?? 0),
      Number(p.sizeBytes ?? 0),
      JSON.stringify(p.waveform ?? []),
      String(p.transcript ?? ''),
      (p.linkedNoteId as string | null) ?? null,
      (p.folderId as string | null) ?? null,
      (p.categoryId as string | null) ?? null,
      JSON.stringify(p.tags ?? []),
      p.isPinned ? 1 : 0,
      p.isFavourite ? 1 : 0,
      p.isArchived ? 1 : 0,
      p.isHidden ? 1 : 0,
      p.isLocked ? 1 : 0,
      p.isDeleted ? 1 : 0,
      Number(p.createdAt ?? op.createdAt),
      Number(p.updatedAt ?? op.createdAt),
    );
    return { conflictCreated: false };
  }

  return { conflictCreated: false };
}

/**
 * Applies an incoming batch of operations from Wi-Fi or Google Drive idempotently.
 * Deduplicates by `opId` so receiving the same change over Wi-Fi AND later over Drive
 * never applies twice or duplicates items.
 */
export async function applyIncomingSyncBatch(
  db: SqlDbAdapter,
  ops: SyncOperation[],
  localDeviceId: string,
  options?: ApplySyncOptions,
): Promise<{
  appliedCount: number;
  skippedDuplicates: number;
  conflictCount: number;
  highestHlc: string | null;
}> {
  const sorted = [...ops].sort((a, b) => compareHlc(a.hlc, b.hlc));
  let appliedCount = 0;
  let skippedDuplicates = 0;
  let conflictCount = 0;
  let currentHead = await getLastHlcHead(db);

  await db.withTransactionAsync(async () => {
    for (const op of sorted) {
      const seen = await db.getFirstAsync<{ op_id: string }>(
        'SELECT op_id FROM sync_ops WHERE op_id = ?',
        op.opId,
      );
      if (seen) {
        skippedDuplicates++;
        continue;
      }

      const res = await applySingleOperationToLocalTables(db, op, currentHead ?? '', options);
      if (res.deferred) {
        continue;
      }
      if (res.conflictCreated) conflictCount++;

      await db.runAsync(
        `INSERT OR IGNORE INTO sync_ops (
          op_id, entity_type, entity_id, op_type, device_id, hlc, revision,
          payload_json, schema_version, created_at, synced_drive
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        op.opId,
        op.entityType,
        op.entityId,
        op.opType,
        op.deviceId,
        op.hlc,
        op.revision,
        JSON.stringify(op.payload),
        op.schemaVersion,
        op.createdAt,
      );

      currentHead = receiveHlc(currentHead, op.hlc, localDeviceId);
      appliedCount++;
    }

    if (currentHead) {
      await setLastHlcHead(db, currentHead);
    }
  });

  return {
    appliedCount,
    skippedDuplicates,
    conflictCount,
    highestHlc: currentHead,
  };
}

export async function registerAttachmentBlob(
  db: SqlDbAdapter,
  bytes: Uint8Array,
  localUri: string,
  mimeType: string,
): Promise<{ hashSha256: string; sizeBytes: number }> {
  const hashSha256 = sha256HexBytes(bytes);
  await db.runAsync(
    `INSERT OR IGNORE INTO attachment_blobs (
      hash_sha256, local_uri, mime_type, size_bytes, downloaded, created_at
    ) VALUES (?, ?, ?, ?, 1, ?)`,
    hashSha256,
    localUri,
    mimeType || 'application/octet-stream',
    bytes.byteLength,
    Date.now(),
  );
  return { hashSha256, sizeBytes: bytes.byteLength };
}

export async function compactOldSyncedOps(
  db: SqlDbAdapter,
  retentionMs: number = 30 * 86_400_000,
): Promise<number> {
  const cutoff = Date.now() - retentionMs;
  const countRow = await db.getFirstAsync<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM sync_ops WHERE synced_drive = 1 AND created_at < ?',
    cutoff,
  );
  await db.runAsync(
    'DELETE FROM sync_ops WHERE synced_drive = 1 AND created_at < ?',
    cutoff,
  );
  await db.runAsync('DELETE FROM sync_tombstones WHERE deleted_at < ?', cutoff - 60 * 86_400_000);
  return countRow?.cnt ?? 0;
}
