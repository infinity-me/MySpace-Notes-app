import { getDatabase } from './database';
import { VaultCategory, VaultEntry, VaultEntryPayload } from '../types/models';
import { createId } from '../utils/id';
import { decryptStringAESGCM, encryptStringAESGCM } from '../security/crypto';
import { enqueueLocalSyncOp } from '../sync/mobileSyncStore';

interface VaultRow {
  id: string;
  title: string;
  category: string;
  encrypted_payload: string;
  icon_name: string;
  color_hex: string;
  is_favourite: number;
  created_at: number;
  updated_at: number;
}

export async function listVaultEntries(
  masterKey: Uint8Array,
): Promise<VaultEntry[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<VaultRow>(
    'SELECT * FROM vault_entries ORDER BY is_favourite DESC, updated_at DESC',
  );
  const out: VaultEntry[] = [];
  for (const r of rows) {
    try {
      const jsonStr = decryptStringAESGCM(
        r.encrypted_payload,
        masterKey,
        `vellum:vault:${r.id}`,
      );
      const payload = JSON.parse(jsonStr) as VaultEntryPayload;
      out.push({
        id: r.id,
        title: r.title,
        category: (r.category as VaultCategory) || 'websites',
        iconName: r.icon_name || 'key-round',
        colorHex: r.color_hex || '#6D68B5',
        isFavourite: Boolean(r.is_favourite),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        username: payload.username ?? '',
        password: payload.password ?? '',
        url: payload.url ?? '',
        appPackage: payload.appPackage ?? '',
        appName: payload.appName ?? '',
        pinCode: payload.pinCode ?? '',
        recoveryInfo: payload.recoveryInfo ?? '',
        notes: payload.notes ?? '',
        customFields: payload.customFields ?? [],
      });
    } catch {
      // Skip corrupted or mismatched entry cleanly rather than crashing
    }
  }
  return out;
}

export async function saveVaultEntry(
  input: Omit<VaultEntry, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  masterKey: Uint8Array,
): Promise<VaultEntry> {
  const db = await getDatabase();
  const now = Date.now();
  const id = input.id ?? createId('vlt');
  const existing = await db.getFirstAsync<{ created_at: number }>(
    'SELECT created_at FROM vault_entries WHERE id = ?',
    id,
  );

  const payload: VaultEntryPayload = {
    username: input.username,
    password: input.password,
    url: input.url,
    appPackage: input.appPackage ?? '',
    appName: input.appName ?? '',
    pinCode: input.pinCode,
    recoveryInfo: input.recoveryInfo,
    notes: input.notes,
    customFields: input.customFields,
  };

  const encryptedPayload = encryptStringAESGCM(
    JSON.stringify(payload),
    masterKey,
    `vellum:vault:${id}`,
  );

  const entry: VaultEntry = {
    ...input,
    id,
    createdAt: existing?.created_at ?? now,
    updatedAt: now,
  };

  await db.runAsync(
    `INSERT OR REPLACE INTO vault_entries (
      id, title, category, encrypted_payload, icon_name, color_hex, is_favourite, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    entry.id,
    entry.title.trim(),
    entry.category,
    encryptedPayload,
    entry.iconName,
    entry.colorHex,
    entry.isFavourite ? 1 : 0,
    entry.createdAt,
    entry.updatedAt,
  );
  // Plaintext secrets are NEVER placed into sync_ops on SQLite; only encryptedPayload reference
  enqueueLocalSyncOp('vault_entry', entry.id, 'upsert', {
    id: entry.id,
    title: entry.title.trim(),
    category: entry.category,
    iconName: entry.iconName,
    colorHex: entry.colorHex,
    isFavourite: Boolean(entry.isFavourite),
    encryptedPayload,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  });
  return entry;
}

export async function deleteVaultEntry(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM vault_entries WHERE id = ?', id);
  enqueueLocalSyncOp('vault_entry', id, 'delete', { id });
}

export async function countVaultEntries(): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM vault_entries',
  );
  return row?.cnt ?? 0;
}
