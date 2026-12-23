import { Platform } from 'react-native';
import { getDatabase } from '../db/database';
import {
  b64ToBytes,
  bytesToB64,
  createDeviceIdentitySecrets,
  DeviceIdentitySecrets,
  generateAccountSyncKey,
} from './deviceIdentity';
import { recordSyncOperation, SqlDbAdapter, SyncEntityType, SyncOpType } from './opLog';

const DEVICE_IDENTITY_KEY = 'myspace_device_identity_v2';
const ACCOUNT_SYNC_KEY = 'myspace_account_sync_key_v2';

let cachedIdentity: DeviceIdentitySecrets | null = null;
const memoryFallback = new Map<string, string>();

async function secureGet(key: string): Promise<string | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ss = require('expo-secure-store') as typeof import('expo-secure-store');
    if (typeof ss.getItemAsync === 'function') {
      return await ss.getItemAsync(key);
    }
  } catch {
    // Fallback for Jest / Node test environments
  }
  return memoryFallback.get(key) ?? null;
}

async function secureSet(key: string, val: string): Promise<void> {
  memoryFallback.set(key, val);
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ss = require('expo-secure-store') as typeof import('expo-secure-store');
    if (typeof ss.setItemAsync === 'function') {
      await ss.setItemAsync(key, val, {
        keychainAccessible: ss.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    }
  } catch {
    // Ignore in test environments
  }
}

export async function getMobileSqlAdapter(): Promise<SqlDbAdapter> {
  const db = await getDatabase();
  return {
    getFirstAsync: <T>(sql: string, ...params: unknown[]) =>
      db.getFirstAsync<T>(sql, ...(params as [])),
    getAllAsync: <T>(sql: string, ...params: unknown[]) =>
      db.getAllAsync<T>(sql, ...(params as [])),
    runAsync: (sql: string, ...params: unknown[]) => db.runAsync(sql, ...(params as [])),
    withTransactionAsync: (task: () => Promise<void>) => db.withTransactionAsync(task),
  };
}

export async function getOrCreateMobileDeviceIdentity(): Promise<DeviceIdentitySecrets> {
  if (cachedIdentity) return cachedIdentity;
  const raw = await secureGet(DEVICE_IDENTITY_KEY);
  if (raw) {
    try {
      cachedIdentity = JSON.parse(raw) as DeviceIdentitySecrets;
      return cachedIdentity;
    } catch {
      // Regenerate cleanly if corrupted
    }
  }
  const plat = Platform.OS === 'ios' ? 'ios' : 'android';
  const fresh = createDeviceIdentitySecrets(`MySpace ${plat.toUpperCase()}`, plat);
  await secureSet(DEVICE_IDENTITY_KEY, JSON.stringify(fresh));
  cachedIdentity = fresh;
  return fresh;
}

export async function getOrCreateAccountSyncKey(): Promise<Uint8Array> {
  const b64 = await secureGet(ACCOUNT_SYNC_KEY);
  if (b64) return b64ToBytes(b64);
  const fresh = generateAccountSyncKey();
  await secureSet(ACCOUNT_SYNC_KEY, bytesToB64(fresh));
  return fresh;
}

export async function setImportedAccountSyncKey(key32: Uint8Array): Promise<void> {
  await secureSet(ACCOUNT_SYNC_KEY, bytesToB64(key32));
}

export function getWifiInCursorKey(peerDeviceId: string): string {
  return `wifi_in_${peerDeviceId}`;
}

export function getWifiOutCursorKey(peerDeviceId: string): string {
  return `wifi_out_${peerDeviceId}`;
}

let syncEnqueueTail: Promise<void> = Promise.resolve();

export function enqueueLocalSyncOp(
  entityType: SyncEntityType,
  entityId: string,
  opType: SyncOpType,
  payload: Record<string, unknown>,
  revision = 1,
): void {
  syncEnqueueTail = syncEnqueueTail
    .then(async () => {
      const [db, identity] = await Promise.all([
        getMobileSqlAdapter(),
        getOrCreateMobileDeviceIdentity(),
      ]);
      await recordSyncOperation(db, {
        entityType,
        entityId,
        opType,
        deviceId: identity.deviceId,
        payload,
        revision,
      });
    })
    .catch(() => {
      // Non-fatal so ordinary local offline saves never wait or fail on op-log errors
    });
}

export async function flushPendingSyncQueue(): Promise<void> {
  await syncEnqueueTail;
}
