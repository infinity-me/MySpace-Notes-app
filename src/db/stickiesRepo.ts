import { getDatabase } from './database';
import { StickyChecklistRow, StickyNote, StickySize } from '../types/models';
import { createId } from '../utils/id';
import { enqueueLocalSyncOp } from '../sync/mobileSyncStore';

export async function listStickyNotes(): Promise<StickyNote[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    title: string;
    content: string;
    color_hex: string;
    bg_style: string;
    size: string;
    is_pinned: number;
    is_checklist: number;
    checklist_json: string;
    is_collapsed: number;
    pos_x: number;
    pos_y: number;
    z_index: number;
    is_sample: number;
    created_at: number;
    updated_at: number;
  }>('SELECT * FROM sticky_notes ORDER BY is_pinned DESC, z_index DESC, updated_at DESC');

  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    content: r.content,
    colorHex: r.color_hex,
    bgStyle: (r.bg_style as StickyNote['bgStyle']) || 'matte',
    size: (r.size as StickySize) || 'medium',
    isPinned: Boolean(r.is_pinned),
    isChecklist: Boolean(r.is_checklist),
    checklistRows: JSON.parse(r.checklist_json || '[]') as StickyChecklistRow[],
    isCollapsed: Boolean(r.is_collapsed),
    posX: r.pos_x,
    posY: r.pos_y,
    zIndex: r.z_index,
    isSample: Boolean(r.is_sample),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function upsertStickyNote(
  input: Partial<StickyNote> & { id?: string },
): Promise<StickyNote> {
  const db = await getDatabase();
  const now = Date.now();
  const id = input.id ?? createId('stk');
  const existing = await db.getFirstAsync<{
    id: string;
    title: string;
    content: string;
    color_hex: string;
    bg_style: string;
    size: string;
    is_pinned: number;
    is_checklist: number;
    checklist_json: string;
    is_collapsed: number;
    pos_x: number;
    pos_y: number;
    z_index: number;
    is_sample: number;
    created_at: number;
  }>('SELECT * FROM sticky_notes WHERE id = ?', id);

  const merged: StickyNote = {
    id,
    title: input.title ?? existing?.title ?? '',
    content: input.content ?? existing?.content ?? '',
    colorHex: input.colorHex ?? existing?.color_hex ?? '#FFF3B0',
    bgStyle: input.bgStyle ?? ((existing?.bg_style as StickyNote['bgStyle']) || 'matte'),
    size: input.size ?? ((existing?.size as StickySize) || 'medium'),
    isPinned: input.isPinned ?? Boolean(existing?.is_pinned),
    isChecklist: input.isChecklist ?? Boolean(existing?.is_checklist),
    checklistRows:
      input.checklistRows ??
      (existing ? (JSON.parse(existing.checklist_json || '[]') as StickyChecklistRow[]) : []),
    isCollapsed: input.isCollapsed ?? Boolean(existing?.is_collapsed),
    posX: input.posX ?? existing?.pos_x ?? 0,
    posY: input.posY ?? existing?.pos_y ?? 0,
    zIndex: input.zIndex ?? existing?.z_index ?? 1,
    isSample: input.isSample ?? Boolean(existing?.is_sample),
    createdAt: existing?.created_at ?? now,
    updatedAt: now,
  };

  await db.runAsync(
    `INSERT OR REPLACE INTO sticky_notes (
      id, title, content, color_hex, bg_style, size, is_pinned, is_checklist,
      checklist_json, is_collapsed, pos_x, pos_y, z_index, is_sample, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    merged.id,
    merged.title,
    merged.content,
    merged.colorHex,
    merged.bgStyle,
    merged.size,
    merged.isPinned ? 1 : 0,
    merged.isChecklist ? 1 : 0,
    JSON.stringify(merged.checklistRows),
    merged.isCollapsed ? 1 : 0,
    merged.posX,
    merged.posY,
    merged.zIndex,
    merged.isSample ? 1 : 0,
    merged.createdAt,
    merged.updatedAt,
  );
  enqueueLocalSyncOp('sticky', merged.id, 'upsert', merged as unknown as Record<string, unknown>);
  return merged;
}

export async function deleteStickyNote(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM sticky_notes WHERE id = ?', id);
  enqueueLocalSyncOp('sticky', id, 'delete', { id });
}
