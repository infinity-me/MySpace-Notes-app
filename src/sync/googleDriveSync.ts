import { getValidAccessToken } from '../services/googleDriveBackup';
import { decryptSyncPayload, encryptSyncPayload } from './deviceIdentity';
import {
  applyIncomingSyncBatch,
  ApplySyncOptions,
  getPeerCursor,
  markOpsSyncedToDrive,
  setPeerCursor,
  SyncOperation,
} from './opLog';
import {
  getMobileSqlAdapter,
  getOrCreateAccountSyncKey,
  getOrCreateMobileDeviceIdentity,
} from './mobileSyncStore';
import {
  buildMobileVaultApplyOptions,
  prepareOutgoingOpsForTransport,
} from './vaultSyncBridge';

const DRIVE_DELTA_PREFIX = 'myspace_delta_v2_';

export async function syncIncrementalWithGoogleDrive(options?: {
  includeVault?: boolean;
  applyOptions?: ApplySyncOptions;
}): Promise<{
  pushedOps: number;
  pulledOps: number;
  skippedDuplicates: number;
  conflictCount: number;
  unreadableFilesCount: number;
}> {
  const session = await getValidAccessToken();
  const [db, identity, accountKey] = await Promise.all([
    getMobileSqlAdapter(),
    getOrCreateMobileDeviceIdentity(),
    getOrCreateAccountSyncKey(),
  ]);

  const includeVault = Boolean(options?.includeVault);
  const applyOpts = options?.applyOptions ?? buildMobileVaultApplyOptions(includeVault);

  // 1. Pull encrypted remote delta batches from Drive appDataFolder (with pagination)
  const allFiles: Array<{ id: string; name: string; createdTime: string }> = [];
  let pageToken = '';
  for (let page = 0; page < 10; page++) {
    const tokenQ = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const listUrl = `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=name%20contains%20'myspace_delta_v2_'&orderBy=createdTime%20asc&fields=nextPageToken,files(id,name,createdTime)&pageSize=100${tokenQ}`;
    const listRes = await fetch(listUrl, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    });
    if (!listRes.ok) {
      throw new Error('Could not reach Google Drive app folder');
    }
    const listJson = (await listRes.json()) as {
      nextPageToken?: string;
      files?: Array<{ id: string; name: string; createdTime: string }>;
    };
    if (listJson.files?.length) {
      allFiles.push(...listJson.files);
    }
    if (!listJson.nextPageToken) break;
    pageToken = listJson.nextPageToken;
  }

  const processedCursorKey = 'drive_seen_files_cursor';
  const lastProcessedName = (await getPeerCursor(db, processedCursorKey)) ?? '';

  let pulledOps = 0;
  let skippedDuplicates = 0;
  let conflictCount = 0;
  let unreadableFilesCount = 0;
  let newestProcessed = lastProcessedName;

  for (const file of allFiles) {
    if (file.name <= lastProcessedName) continue;
    try {
      const dlRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`,
        { headers: { Authorization: `Bearer ${session.accessToken}` } },
      );
      if (!dlRes.ok) continue;
      const cipherText = await dlRes.text();
      const plainJson = decryptSyncPayload(cipherText, accountKey);
      const parsed = JSON.parse(plainJson) as {
        sourceDeviceId: string;
        ops: SyncOperation[];
      };
      if (parsed.sourceDeviceId === identity.deviceId) {
        if (file.name > newestProcessed) newestProcessed = file.name;
        continue;
      }
      const res = await applyIncomingSyncBatch(db, parsed.ops ?? [], identity.deviceId, applyOpts);
      pulledOps += res.appliedCount;
      skippedDuplicates += res.skippedDuplicates;
      conflictCount += res.conflictCount;
      if (file.name > newestProcessed) newestProcessed = file.name;
    } catch {
      unreadableFilesCount += 1;
    }
  }

  if (newestProcessed && newestProcessed !== lastProcessedName) {
    await setPeerCursor(db, processedCursorKey, newestProcessed);
  }

  // 2. Push unsynced local operations (never uploads plaintext notes or credentials)
  let pushedOps = 0;
  while (true) {
    const pendingRows = await db.getAllAsync<{
      op_id: string;
      entity_type: SyncOperation['entityType'];
      entity_id: string;
      op_type: SyncOperation['opType'];
      device_id: string;
      hlc: string;
      revision: number;
      payload_json: string;
      schema_version: number;
      created_at: number;
    }>(
      `SELECT * FROM sync_ops WHERE synced_drive = 0 AND (? = 1 OR entity_type != 'vault_entry') ORDER BY hlc ASC LIMIT 400`,
      includeVault ? 1 : 0,
    );
    if (pendingRows.length === 0) break;

    const rawOps: SyncOperation[] = pendingRows.map((r) => ({
      opId: r.op_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      opType: r.op_type,
      deviceId: r.device_id,
      hlc: r.hlc,
      revision: r.revision,
      payload: JSON.parse(r.payload_json || '{}'),
      schemaVersion: r.schema_version,
      createdAt: r.created_at,
    }));

    const ops = await prepareOutgoingOpsForTransport(rawOps, includeVault);
    if (ops.length > 0) {
      const cipherEnvelope = encryptSyncPayload(
        JSON.stringify({
          v: 2,
          sourceDeviceId: identity.deviceId,
          ops,
          createdAt: Date.now(),
        }),
        accountKey,
      );

      const fileName = `${DRIVE_DELTA_PREFIX}${Date.now()}_${identity.deviceId.slice(-6)}.ms2`;
      const boundary = `ms_delta_${Date.now()}`;
      const metaJson = JSON.stringify({
        name: fileName,
        parents: ['appDataFolder'],
        mimeType: 'application/octet-stream',
      });
      const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaJson}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n${cipherEnvelope}\r\n--${boundary}--`;

      const upRes = await fetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${session.accessToken}`,
            'Content-Type': `multipart/related; boundary=${boundary}`,
          },
          body,
        },
      );
      if (!upRes.ok) {
        throw new Error('Could not upload incremental delta to Google Drive');
      }
      pushedOps += ops.length;
    }

    await markOpsSyncedToDrive(
      db,
      rawOps.map((o) => o.opId),
    );
    if (rawOps.length < 400) break;
  }

  return { pushedOps, pulledOps, skippedDuplicates, conflictCount, unreadableFilesCount };
}
