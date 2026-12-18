import { NativeModules, Platform } from 'react-native';

export type CloudSyncMode =
  | 'off'
  | 'manual'
  | 'launch'
  | 'resume'
  | 'on_change'
  | '15m'
  | '1h'
  | '6h'
  | '12h'
  | 'daily'
  | 'weekly';

export interface SyncStatusReport {
  status: 'idle' | 'syncing' | 'succeeded' | 'failed';
  lastSuccessAt: number | null;
  lastAttemptAt: number | null;
  failedItems: string[];
  errorMessage: string | null;
}

interface MySpaceSyncNative {
  configureSchedule?: (
    mode: string,
    wifiOnly: boolean,
    chargingOnly: boolean,
    endpointUrl: string,
  ) => Promise<boolean>;
  setDriveCredentials?: (
    clientId: string,
    accessToken: string,
    refreshToken: string,
    expiresAtMs: number,
  ) => Promise<boolean>;
  clearDriveCredentials?: () => Promise<boolean>;
  triggerOneTimeSync?: () => Promise<boolean>;
  recordSyncOutcome?: (
    status: string,
    lastSuccessAt: number,
    failedItemsJson: string,
    errorMessage: string,
    snapshotPath: string,
  ) => Promise<boolean>;
  getSyncStatus?: () => Promise<{
    status?: string;
    lastSuccessAt?: number;
    lastAttemptAt?: number;
    failedItemsJson?: string;
    errorMessage?: string;
  }>;
}

function getNativeSync(): MySpaceSyncNative | null {
  if (Platform?.OS !== 'android') return null;
  return (NativeModules as { MySpaceSync?: MySpaceSyncNative } | undefined)?.MySpaceSync ?? null;
}

export async function syncDriveCredsToNative(params: {
  clientId: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
}): Promise<void> {
  const mod = getNativeSync();
  if (!mod?.setDriveCredentials) return;
  await mod
    .setDriveCredentials(
      params.clientId,
      params.accessToken,
      params.refreshToken ?? '',
      params.expiresAt,
    )
    .catch(() => {});
}

export async function clearNativeDriveCreds(): Promise<void> {
  const mod = getNativeSync();
  await mod?.clearDriveCredentials?.().catch(() => {});
}

export async function triggerNativeOneTimeSync(): Promise<boolean> {
  const mod = getNativeSync();
  if (!mod?.triggerOneTimeSync) return false;
  try {
    return await mod.triggerOneTimeSync();
  } catch {
    return false;
  }
}

export async function updateCloudSyncSchedule(opts: {
  mode: CloudSyncMode;
  wifiOnly: boolean;
  chargingOnly: boolean;
  endpointUrl?: string;
}): Promise<boolean> {
  const mod = getNativeSync();
  if (!mod?.configureSchedule) return false;
  try {
    return await mod.configureSchedule(
      opts.mode,
      opts.wifiOnly,
      opts.chargingOnly,
      opts.endpointUrl ?? '',
    );
  } catch {
    return false;
  }
}

export async function recordCloudSyncState(opts: {
  status: 'idle' | 'syncing' | 'succeeded' | 'failed';
  lastSuccessAt?: number | null;
  failedItems?: string[];
  errorMessage?: string | null;
  snapshotPath?: string;
}): Promise<void> {
  const mod = getNativeSync();
  if (!mod?.recordSyncOutcome) return;
  try {
    await mod.recordSyncOutcome(
      opts.status,
      opts.lastSuccessAt ?? 0,
      JSON.stringify(opts.failedItems ?? []),
      opts.errorMessage ?? '',
      opts.snapshotPath ?? '',
    );
  } catch {
    // Non-fatal
  }
}

export async function fetchNativeSyncStatus(): Promise<SyncStatusReport> {
  const mod = getNativeSync();
  if (!mod?.getSyncStatus) {
    return {
      status: 'idle',
      lastSuccessAt: null,
      lastAttemptAt: null,
      failedItems: [],
      errorMessage: null,
    };
  }
  try {
    const raw = await mod.getSyncStatus();
    let failedItems: string[] = [];
    if (raw.failedItemsJson) {
      try {
        const parsed = JSON.parse(raw.failedItemsJson);
        if (Array.isArray(parsed)) {
          failedItems = parsed.filter((x) => typeof x === 'string');
        }
      } catch {
        failedItems = [];
      }
    }
    const status =
      raw.status === 'syncing' || raw.status === 'succeeded' || raw.status === 'failed'
        ? raw.status
        : 'idle';
    return {
      status,
      lastSuccessAt: raw.lastSuccessAt && raw.lastSuccessAt > 0 ? raw.lastSuccessAt : null,
      lastAttemptAt: raw.lastAttemptAt && raw.lastAttemptAt > 0 ? raw.lastAttemptAt : null,
      failedItems,
      errorMessage: raw.errorMessage ? raw.errorMessage : null,
    };
  } catch {
    return {
      status: 'idle',
      lastSuccessAt: null,
      lastAttemptAt: null,
      failedItems: [],
      errorMessage: null,
    };
  }
}
