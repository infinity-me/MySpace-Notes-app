import {
  b64ToBytes,
  bytesToB64,
  computeSasVerifyCode,
  createPairingQrSession,
  decryptSyncPayload,
  DeviceIdentitySecrets,
  encodePairingQrUri,
  encryptSyncPayload,
  generateAccountSyncKey,
  unwrapAccountSyncKeyWithPassphrase,
  wrapAccountSyncKeyWithPassphrase,
} from '@shared/sync/deviceIdentity';
import {
  applyIncomingSyncBatch,
  countPendingOpsForMode,
  getPeerCursor,
  listOpsSincePaged,
  markOpsSyncedToDrive,
  setPeerCursor,
  SyncOperation,
} from '@shared/sync/opLog';
import {
  buildDesktopVaultApplyOptions,
  getDesktopSqlAdapter,
  getOrCreateDesktopIdentity,
  persistDesktopDb,
  prepareDesktopOutgoingOps,
  pushDesktopBridgeMetadata,
} from './desktopDb';

export type DesktopSyncMode = 'hybrid' | 'wifi' | 'drive' | 'disabled';

export interface DesktopPairedDevice {
  device_id: string;
  name: string;
  platform: string;
  public_key_b64: string;
  x25519_pub_b64?: string;
  verify_code: string;
  host: string;
  port: number;
  last_sync_at: number | null;
  trusted: number;
  revoked_at: number | null;
}

export interface DesktopDriveSession {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  email: string;
}

const DRIVE_DELTA_PREFIX = 'myspace_delta_v2_';
const DESKTOP_SYNC_KEY_STORE = 'desktop_account_sync_key_v2';

export async function getOrCreateDesktopAccountSyncKey(): Promise<Uint8Array> {
  const existing = await window.myspaceDesktop?.secureGet(DESKTOP_SYNC_KEY_STORE);
  if (existing) {
    try {
      return b64ToBytes(existing);
    } catch {}
  }
  const fresh = generateAccountSyncKey();
  await window.myspaceDesktop?.secureSet(DESKTOP_SYNC_KEY_STORE, bytesToB64(fresh));
  return fresh;
}

export async function setImportedDesktopAccountSyncKey(key32: Uint8Array): Promise<void> {
  await window.myspaceDesktop?.secureSet(DESKTOP_SYNC_KEY_STORE, bytesToB64(key32));
}

export async function exportDesktopRecoveryKey(passphrase: string): Promise<string> {
  const key = await getOrCreateDesktopAccountSyncKey();
  return wrapAccountSyncKeyWithPassphrase(key, passphrase);
}

export async function importDesktopRecoveryKey(wrappedJson: string, passphrase: string): Promise<void> {
  const unwrapped = await unwrapAccountSyncKeyWithPassphrase(wrappedJson, passphrase);
  await setImportedDesktopAccountSyncKey(unwrapped);
}

export async function listDesktopPairedDevices(): Promise<DesktopPairedDevice[]> {
  const adapter = await getDesktopSqlAdapter();
  const rows = await adapter.getAllAsync<DesktopPairedDevice>(
    'SELECT * FROM paired_devices ORDER BY created_at DESC',
  );
  const info = await window.myspaceDesktop?.getLanSyncInfo().catch(() => null);
  const trustedMap = new Map<string, any>(
    ((info?.trustedPeers as any[]) ?? []).map((p) => [String(p.deviceId), p]),
  );

  return rows.map((r) => {
    let edPub = r.public_key_b64;
    let xPub = '';
    try {
      const parsed = JSON.parse(r.public_key_b64) as { ed?: string; x?: string };
      if (parsed.ed) {
        edPub = parsed.ed;
        xPub = parsed.x || '';
      }
    } catch {}
    if (!xPub) {
      xPub = trustedMap.get(r.device_id)?.x25519PublicB64 || '';
    }
    return { ...r, public_key_b64: edPub, x25519_pub_b64: xPub };
  });
}

export async function persistDesktopPairedPeer(peer: any): Promise<{ verifyCode: string }> {
  const [adapter, identity] = await Promise.all([
    getDesktopSqlAdapter(),
    getOrCreateDesktopIdentity(),
  ]);
  const code =
    peer.verifyCode ||
    computeSasVerifyCode(identity.ed25519PublicB64, peer.ed25519PublicB64 || '', 'paired');
  const keyBundle = JSON.stringify({
    ed: peer.ed25519PublicB64 || '',
    x: peer.x25519PublicB64 || '',
  });
  await adapter.runAsync(
    `INSERT OR REPLACE INTO paired_devices
      (device_id, name, platform, public_key_b64, verify_code, host, port, last_sync_at, trusted, revoked_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)`,
    peer.deviceId,
    peer.deviceName || 'Mobile Device',
    peer.platform || 'android',
    keyBundle,
    code,
    peer.host || '',
    Number(peer.port || 0),
    Date.now(),
    Date.now(),
  );
  await window.myspaceDesktop?.setPeerTrust?.({
    deviceId: peer.deviceId,
    trusted: true,
    revokedAt: null,
    peerCard: peer,
  });
  await persistDesktopDb();
  return { verifyCode: code };
}

export async function revokeDesktopPairedDevice(deviceId: string): Promise<void> {
  const adapter = await getDesktopSqlAdapter();
  const now = Date.now();
  await adapter.runAsync(
    'UPDATE paired_devices SET trusted = 0, revoked_at = ? WHERE device_id = ?',
    now,
    deviceId,
  );
  await window.myspaceDesktop?.setPeerTrust?.({
    deviceId,
    trusted: false,
    revokedAt: now,
  });
  await persistDesktopDb();
}

export async function getDesktopPendingSyncCount(
  mode: DesktopSyncMode,
  includeVault = false,
): Promise<number> {
  const [adapter, identity, peers] = await Promise.all([
    getDesktopSqlAdapter(),
    getOrCreateDesktopIdentity(),
    listDesktopPairedDevices(),
  ]);
  const trustedIds = peers.filter((p) => p.trusted && !p.revoked_at).map((p) => p.device_id);
  return countPendingOpsForMode(adapter, mode, trustedIds, includeVault, identity.deviceId);
}

export async function generateDesktopQrSession(): Promise<{
  uri: string;
  host: string;
  hosts: string[];
  port: number;
  identity: DeviceIdentitySecrets;
}> {
  const identity = await getOrCreateDesktopIdentity();
  await pushDesktopBridgeMetadata();
  const lan = await window.myspaceDesktop?.getLanSyncInfo();
  const host = lan?.host || '127.0.0.1';
  const hosts = lan?.hosts?.length ? lan.hosts : [host];
  const port = lan?.port || 48930;
  const session = createPairingQrSession(identity, host, port, 5 * 60_000, hosts);
  await window.myspaceDesktop?.startPairingSession(session);
  return {
    uri: encodePairingQrUri(session),
    host,
    hosts,
    port,
    identity,
  };
}

async function syncDesktopViaGoogleDrive(includeVault: boolean): Promise<{
  pushedOps: number;
  pulledOps: number;
  skippedDuplicates: number;
  conflictCount: number;
  unreadableFiles: number;
}> {
  const rawSess = await window.myspaceDesktop?.secureGet('desktop_gdrive_session');
  if (!rawSess) {
    throw new Error('Connect Google Drive in Sync Settings first.');
  }
  const sess = JSON.parse(rawSess) as DesktopDriveSession;
  if (!sess.accessToken) {
    throw new Error('Google Drive session expired. Please reconnect.');
  }

  const [adapter, identity, accountKey] = await Promise.all([
    getDesktopSqlAdapter(),
    getOrCreateDesktopIdentity(),
    getOrCreateDesktopAccountSyncKey(),
  ]);
  const applyOpts = buildDesktopVaultApplyOptions(includeVault);

  const listUrl =
    "https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=name%20contains%20'myspace_delta_v2_'&orderBy=createdTime%20asc&fields=files(id,name,createdTime)&pageSize=100";
  const listRes = await fetch(listUrl, {
    headers: { Authorization: `Bearer ${sess.accessToken}` },
  });
  if (!listRes.ok) {
    throw new Error('Could not reach Google Drive app folder. Check internet connection or reconnect account.');
  }
  const listJson = (await listRes.json()) as {
    files?: Array<{ id: string; name: string; createdTime: string }>;
  };

  const cursorKey = 'drive_seen_files_cursor';
  const lastProcessed = (await getPeerCursor(adapter, cursorKey)) ?? '';
  let pulledOps = 0;
  let skippedDuplicates = 0;
  let conflictCount = 0;
  let unreadableFiles = 0;
  let newestProcessed = lastProcessed;

  for (const file of listJson.files ?? []) {
    if (file.name <= lastProcessed) continue;
    try {
      const dlRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`,
        { headers: { Authorization: `Bearer ${sess.accessToken}` } },
      );
      if (!dlRes.ok) continue;
      const plainJson = decryptSyncPayload(await dlRes.text(), accountKey);
      const parsed = JSON.parse(plainJson) as { sourceDeviceId: string; ops: SyncOperation[] };
      if (parsed.sourceDeviceId === identity.deviceId) {
        if (file.name > newestProcessed) newestProcessed = file.name;
        continue;
      }
      const res = await applyIncomingSyncBatch(adapter, parsed.ops ?? [], identity.deviceId, applyOpts);
      pulledOps += res.appliedCount;
      skippedDuplicates += res.skippedDuplicates;
      conflictCount += res.conflictCount;
      if (file.name > newestProcessed) newestProcessed = file.name;
    } catch {
      unreadableFiles += 1;
    }
  }
  if (newestProcessed && newestProcessed !== lastProcessed) {
    await setPeerCursor(adapter, cursorKey, newestProcessed);
  }

  let pushedOps = 0;
  while (true) {
    const pendingRows = await adapter.getAllAsync<{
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
    const ops = await prepareDesktopOutgoingOps(rawOps, includeVault);
    if (ops.length > 0) {
      const cipherEnvelope = encryptSyncPayload(
        JSON.stringify({ v: 2, sourceDeviceId: identity.deviceId, ops, createdAt: Date.now() }),
        accountKey,
      );
      const fileName = `${DRIVE_DELTA_PREFIX}${Date.now()}_${identity.deviceId.slice(-6)}.ms2`;
      const boundary = `ms_win_delta_${Date.now()}`;
      const metaJson = JSON.stringify({
        name: fileName,
        parents: ['appDataFolder'],
        mimeType: 'application/octet-stream',
      });
      const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaJson}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n${cipherEnvelope}\r\n--${boundary}--`;
      const upRes = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sess.accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      });
      if (!upRes.ok) throw new Error('Could not upload desktop changes to Google Drive.');
      pushedOps += ops.length;
    }
    await markOpsSyncedToDrive(adapter, rawOps.map((o) => o.opId));
    if (rawOps.length < 400) break;
  }

  await persistDesktopDb();
  return { pushedOps, pulledOps, skippedDuplicates, conflictCount, unreadableFiles };
}

export async function runDesktopSyncCycle(
  mode: DesktopSyncMode,
  includeVault = false,
): Promise<{
  ok: boolean;
  transportUsed: 'wifi' | 'drive' | 'none';
  pushedOps: number;
  pulledOps: number;
  message: string;
}> {
  if (mode === 'disabled') {
    return { ok: true, transportUsed: 'none', pushedOps: 0, pulledOps: 0, message: 'Sync disabled (Local Only).' };
  }
  const [adapter, identity, peers, discovered] = await Promise.all([
    getDesktopSqlAdapter(),
    getOrCreateDesktopIdentity(),
    listDesktopPairedDevices(),
    window.myspaceDesktop?.discoverLanPeers().catch(() => []) ?? [],
  ]);

  let wifiPushed = 0;
  let wifiPulled = 0;
  let wifiOk = false;
  let wifiNote = '';

  if (mode === 'hybrid' || mode === 'wifi') {
    const trusted = peers.filter((p) => p.trusted && !p.revoked_at);
    const discMap = new Map((discovered || []).map((d) => [d.deviceId, d]));

    for (const p of trusted) {
      const fresh = discMap.get(p.device_id);
      const port = fresh?.port || p.port;
      const hosts = Array.from(new Set([fresh?.host || '', ...(fresh?.hosts ?? []), p.host].filter(Boolean)));
      if (!port || hosts.length === 0 || !p.x25519_pub_b64 || !window.myspaceDesktop?.exchangeSyncWithPeer) {
        continue;
      }

      let outSince = await getPeerCursor(adapter, `wifi_out_${p.device_id}`);
      let inSince = await getPeerCursor(adapter, `wifi_in_${p.device_id}`);
      const applyOpts = buildDesktopVaultApplyOptions(includeVault);

      for (let page = 0; page < 25; page++) {
        const { ops: rawBatch, hasMore: localHasMore } = await listOpsSincePaged(adapter, outSince, 350);
        const prepared = await prepareDesktopOutgoingOps(rawBatch, includeVault);
        const resp = await window.myspaceDesktop.exchangeSyncWithPeer({
          host: hosts[0],
          hosts,
          port,
          sinceHlc: inSince || '',
          ops: prepared,
          peerX25519PubB64: p.x25519_pub_b64,
        });
        if (!resp?.ok) {
          wifiNote = resp?.error || `${p.name} is offline or listening as client — tap Sync Now on your phone to push/pull via Desktop server.`;
          break;
        }
        wifiOk = true;
        if (rawBatch.length > 0) {
          outSince = rawBatch[rawBatch.length - 1].hlc;
          await setPeerCursor(adapter, `wifi_out_${p.device_id}`, outSince);
          wifiPushed += prepared.length;
        }
        const incoming = resp.ops ?? [];
        if (incoming.length > 0) {
          const applyRes = await applyIncomingSyncBatch(adapter, incoming, identity.deviceId, applyOpts);
          wifiPulled += applyRes.appliedCount;
          inSince = incoming[incoming.length - 1].hlc;
          await setPeerCursor(adapter, `wifi_in_${p.device_id}`, inSince);
        }
        if (!localHasMore && !resp.hasMore) break;
      }
      if (wifiOk) {
        await adapter.runAsync('UPDATE paired_devices SET last_sync_at = ? WHERE device_id = ?', Date.now(), p.device_id);
      }
    }

    if (wifiOk) {
      await persistDesktopDb();
      return {
        ok: true,
        transportUsed: 'wifi',
        pushedOps: wifiPushed,
        pulledOps: wifiPulled,
        message: `Synced over local Wi-Fi (${wifiPushed} sent, ${wifiPulled} received).`,
      };
    }

    if (mode === 'wifi') {
      return {
        ok: false,
        transportUsed: 'none',
        pushedOps: 0,
        pulledOps: 0,
        message: wifiNote || 'Desktop server is ready & broadcasting beacons. Tap Sync Now on your paired phone to exchange over Wi-Fi.',
      };
    }
  }

  if (mode === 'hybrid' || mode === 'drive') {
    try {
      const dRes = await syncDesktopViaGoogleDrive(includeVault);
      const warn = dRes.unreadableFiles > 0 ? ` (${dRes.unreadableFiles} batch needs matching recovery key.)` : '';
      return {
        ok: true,
        transportUsed: 'drive',
        pushedOps: dRes.pushedOps,
        pulledOps: dRes.pulledOps,
        message: `Synced securely via Google Drive (${dRes.pushedOps} sent, ${dRes.pulledOps} received).${warn}`,
      };
    } catch (err) {
      return {
        ok: false,
        transportUsed: 'none',
        pushedOps: 0,
        pulledOps: 0,
        message: err instanceof Error ? err.message : 'Google Drive sync could not finish right now.',
      };
    }
  }

  return { ok: true, transportUsed: 'none', pushedOps: 0, pulledOps: 0, message: 'Local workspace ready.' };
}
