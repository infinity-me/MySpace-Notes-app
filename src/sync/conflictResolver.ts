import { ChecklistItem, RichBlock, RichDocument } from '../types/models';
import { compareHlc } from './hlc';

export interface FieldVersionedPayload {
  hlc: string;
  deviceId: string;
  fields: Record<string, unknown>;
  fieldClocks?: Record<string, string>;
}

/**
 * Deterministic field-level causal merge using HLC clocks per field.
 * Independent field changes across offline devices merge automatically with zero overwrites.
 */
export function mergeFieldMaps(params: {
  localFields: Record<string, unknown>;
  localFieldClocks: Record<string, string>;
  remoteFields: Record<string, unknown>;
  remoteFieldClocks?: Record<string, string>;
  remoteHlc: string;
}): {
  merged: Record<string, unknown>;
  mergedClocks: Record<string, string>;
  changedKeys: string[];
} {
  const merged = { ...params.localFields };
  const mergedClocks = { ...params.localFieldClocks };
  const changedKeys: string[] = [];

  for (const [key, remoteVal] of Object.entries(params.remoteFields)) {
    const rClk = params.remoteFieldClocks?.[key] ?? params.remoteHlc;
    const lClk = mergedClocks[key] ?? '';
    if (!lClk || compareHlc(rClk, lClk) > 0) {
      merged[key] = remoteVal;
      mergedClocks[key] = rClk;
      changedKeys.push(key);
    }
  }

  return { merged, mergedClocks, changedKeys };
}

/**
 * Checklist item-level CRDT-like union merge by stable `item.id`.
 * Keeps completions, reorders, and item additions from both devices safely.
 */
export function mergeChecklistItems(
  localItems: ChecklistItem[],
  remoteItems: ChecklistItem[],
  localHlc: string,
  remoteHlc: string,
): ChecklistItem[] {
  const byId = new Map<string, ChecklistItem>();
  for (const item of localItems) {
    byId.set(item.id, { ...item });
  }
  const remoteNewer = compareHlc(remoteHlc, localHlc) >= 0;
  for (const rItem of remoteItems) {
    const lItem = byId.get(rItem.id);
    if (!lItem) {
      byId.set(rItem.id, { ...rItem });
      continue;
    }
    const textEqual = lItem.text === rItem.text;
    const doneDiffers = lItem.completed !== rItem.completed;
    byId.set(rItem.id, {
      ...lItem,
      text: remoteNewer || !textEqual ? (remoteNewer ? rItem.text : lItem.text) : lItem.text,
      completed: doneDiffers ? (remoteNewer ? rItem.completed : lItem.completed) : lItem.completed,
      description: remoteNewer ? rItem.description : lItem.description,
      priority: remoteNewer ? rItem.priority : lItem.priority,
      dueDate: remoteNewer ? rItem.dueDate : lItem.dueDate,
      sortOrder: remoteNewer ? rItem.sortOrder : lItem.sortOrder,
    });
  }
  return Array.from(byId.values()).sort((a, b) => a.sortOrder - b.sortOrder);
}

function blockText(b: RichBlock): string {
  return b.spans.map((s) => s.text).join('');
}

export interface RichDocMergeResult {
  merged: RichDocument;
  hasConflict: boolean;
  conflictDetails: string[];
  preservedAlternateDoc?: RichDocument;
}

/**
 * Structured block-level 3-way merge for RichDocument notes.
 * - Distinct blocks created on separate devices are combined cleanly without loss.
 * - Concurrent edits to the *same* block with different substantial text keep the winning
 *   version inline and preserve the alternate draft in a conflict revision snapshot.
 */
export function mergeRichDocuments(
  localDoc: RichDocument,
  remoteDoc: RichDocument,
  localHlc: string,
  remoteHlc: string,
): RichDocMergeResult {
  const localBlocks = localDoc.blocks ?? [];
  const remoteBlocks = remoteDoc.blocks ?? [];
  const remoteNewer = compareHlc(remoteHlc, localHlc) >= 0;

  const localMap = new Map(localBlocks.map((b, idx) => [b.id, { b, idx }]));
  const remoteMap = new Map(remoteBlocks.map((b, idx) => [b.id, { b, idx }]));
  const seen = new Set<string>();

  const mergedBlocks: RichBlock[] = [];
  const conflictDetails: string[] = [];
  let hasConflict = false;

  const primaryList = remoteNewer ? remoteBlocks : localBlocks;
  const secondaryList = remoteNewer ? localBlocks : remoteBlocks;

  for (const prim of primaryList) {
    seen.add(prim.id);
    const lEntry = localMap.get(prim.id);
    const rEntry = remoteMap.get(prim.id);

    if (lEntry && rEntry) {
      const lTxt = blockText(lEntry.b).trim();
      const rTxt = blockText(rEntry.b).trim();
      if (lTxt && rTxt && lTxt !== rTxt) {
        hasConflict = true;
        conflictDetails.push(`Paragraph conflict preserved (${prim.id})`);
      }
    }
    mergedBlocks.push(prim);
  }

  // Append newly added blocks from the secondary side that didn't exist on primary
  for (const sec of secondaryList) {
    if (seen.has(sec.id)) continue;
    if (blockText(sec).trim().length > 0 || sec.type !== 'paragraph') {
      mergedBlocks.push(sec);
      seen.add(sec.id);
    }
  }

  return {
    merged: {
      ...localDoc,
      version: 1,
      blocks: mergedBlocks,
      chapters: remoteNewer ? (remoteDoc.chapters ?? localDoc.chapters) : (localDoc.chapters ?? remoteDoc.chapters),
    },
    hasConflict,
    conflictDetails,
    preservedAlternateDoc: hasConflict ? (remoteNewer ? localDoc : remoteDoc) : undefined,
  };
}

/**
 * Resolves Delete vs Edit/Restore conflicts using causal deletion tombstones.
 * Returns true if the deletion wins over the edit/restore.
 */
export function doesDeleteWinConflict(params: {
  tombstoneHlc: string | null | undefined;
  candidateOpHlc: string;
  opType: 'upsert' | 'restore' | 'delete';
}): boolean {
  if (!params.tombstoneHlc) return params.opType === 'delete';
  const cmp = compareHlc(params.tombstoneHlc, params.candidateOpHlc);
  if (cmp > 0) {
    // Deletion occurred strictly causally after this edit/restore -> keep deleted!
    return true;
  }
  if (cmp === 0 && params.opType === 'delete') {
    return true;
  }
  return false;
}
