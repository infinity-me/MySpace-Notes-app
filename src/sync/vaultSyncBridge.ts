import { getDatabase } from '../db/database';
import {
  decryptStringAESGCM,
  encryptStringAESGCM,
} from '../security/crypto';
import { getOrCreateMasterKey } from '../security/keyManager';
import { VaultCategory, VaultEntryPayload } from '../types/models';
import { ApplySyncOptions, SyncOperation } from './opLog';

export interface PortableVaultPayload {
  title: string;
  category: VaultCategory;
  folderName: string;
  iconName: string;
  colorHex: string;
  isFavourite: boolean;
  createdAt: number;
  updatedAt: number;
  fields: VaultEntryPayload;
}

/**
 * Strips `vault_entry` operations unless `includeVault` is explicitly opted in,
 * and unwraps only at the moment of sealing into an E2E-encrypted transport envelope
 * so plaintext credentials are never persisted in `sync_ops` on disk.
 */
export async function prepareOutgoingOpsForTransport(
  ops: SyncOperation[],
  includeVault: boolean,
): Promise<SyncOperation[]> {
  if (!includeVault) {
    return ops.filter((o) => o.entityType !== 'vault_entry');
  }

  let masterKey: Uint8Array | null = null;
  try {
    masterKey = await getOrCreateMasterKey();
  } catch {
    masterKey = null;
  }

  const prepared: SyncOperation[] = [];
  for (const op of ops) {
    if (op.entityType !== 'vault_entry') {
      prepared.push(op);
      continue;
    }
    if (op.opType === 'delete') {
      prepared.push(op);
      continue;
    }
    const existingPortable = op.payload.portableVault as PortableVaultPayload | undefined;
    if (existingPortable?.fields) {
      prepared.push(op);
      continue;
    }
    if (!masterKey) continue;
    const enc = typeof op.payload.encryptedPayload === 'string' ? op.payload.encryptedPayload : '';
    if (!enc) continue;
    try {
      const jsonStr = decryptStringAESGCM(enc, masterKey, `vellum:vault:${op.entityId}`);
      const fields = JSON.parse(jsonStr) as VaultEntryPayload;
      prepared.push({
        ...op,
        payload: {
          ...op.payload,
          encryptedPayload: undefined,
          portableVault: {
            title: String(op.payload.title ?? 'Credential'),
            category: (op.payload.category as VaultCategory) || 'websites',
            folderName: String(op.payload.folderName ?? 'General'),
            iconName: String(op.payload.iconName ?? 'key-round'),
            colorHex: String(op.payload.colorHex ?? '#6D68B5'),
            isFavourite: Boolean(op.payload.isFavourite),
            createdAt: Number(op.payload.createdAt ?? op.createdAt),
            updatedAt: Number(op.payload.updatedAt ?? op.createdAt),
            fields,
          } satisfies PortableVaultPayload,
        },
      });
    } catch {
      // Skip item if key mismatch rather than failing entire batch
    }
  }
  return prepared;
}

export function buildMobileVaultApplyOptions(includeVault: boolean): ApplySyncOptions {
  if (!includeVault) {
    return { allowVaultSync: false };
  }
  return {
    allowVaultSync: true,
    onVaultEntryOp: async (op) => {
      const db = await getDatabase();
      if (op.opType === 'delete') {
        await db.runAsync('DELETE FROM vault_entries WHERE id = ?', op.entityId);
        return;
      }
      const pv = op.payload.portableVault as PortableVaultPayload | undefined;
      if (!pv?.fields) return;
      const masterKey = await getOrCreateMasterKey();
      const encryptedPayload = encryptStringAESGCM(
        JSON.stringify(pv.fields),
        masterKey,
        `vellum:vault:${op.entityId}`,
      );
      await db.runAsync(
        `INSERT OR REPLACE INTO vault_entries (
          id, title, category, encrypted_payload, icon_name, color_hex, is_favourite, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        op.entityId,
        pv.title || 'Credential',
        pv.category || 'websites',
        encryptedPayload,
        pv.iconName || 'key-round',
        pv.colorHex || '#6D68B5',
        pv.isFavourite ? 1 : 0,
        pv.createdAt || op.createdAt,
        pv.updatedAt || op.createdAt,
      );
    },
  };
}
