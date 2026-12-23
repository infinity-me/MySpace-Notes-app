import { NativeModules, Platform } from 'react-native';
import {
  computeSasVerifyCode,
  decodePairingQrUri,
  decryptSyncPayload,
  deriveTransportAesKey,
  encryptSyncPayload,
  PairingQrPayload,
  randomBytesPortable,
  bytesToHex,
  signDeviceMessage,
} from './deviceIdentity';
import {
  applyIncomingSyncBatch,
  ApplySyncOptions,
  getPeerCursor,
  listOpsSincePaged,
  setPeerCursor,
  SyncOperation,
} from './opLog';
import {
  getMobileSqlAdapter,
  getOrCreateMobileDeviceIdentity,
  getWifiInCursorKey,
  getWifiOutCursorKey,
} from './mobileSyncStore';
import {
  buildMobileVaultApplyOptions,
  prepareOutgoingOpsForTransport,
} from './vaultSyncBridge';

export interface DiscoveredLanPeer {
  deviceId: string;
  deviceName: string;
  platform: string;
  host: string;
  hosts?: string[];
  port: number;
}

export interface PairedDeviceRecord {
  deviceId: string;
  name: string;
  platform: string;
  publicKeyB64: string;
  x25519PubB64: string;
  verifyCode: string;
  host: string;
  port: number;
  lastSyncAt: number | null;
  trusted: boolean;
  revokedAt: number | null;
  createdAt: number;
}

const MySpaceWifiSync = NativeModules.MySpaceWifiSync as
  | {
      discoverLanPeers: (timeoutMs: number) => Promise<string>;
      getLocalIpv4Address: () => Promise<string>;
      lanPostJson?: (
        host: string,
        port: number,
        path: string,
        jsonBody: string,
        timeoutMs: number,
      ) => Promise<{ status: number; ok: boolean; body: string }>;
    }
  | undefined;

export async function lanHttpPostJson(
  host: string,
  port: number,
  path: string,
  bodyObj: Record<string, unknown>,
  timeoutMs = 7000,
): Promise<{ ok: boolean; status: number; json: Record<string, unknown> }> {
  const jsonBody = JSON.stringify(bodyObj);
  if (Platform.OS === 'android' && MySpaceWifiSync?.lanPostJson) {
    const rawResp = await MySpaceWifiSync.lanPostJson(host, port, path, jsonBody, timeoutMs);
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawResp.body || '{}') as Record<string, unknown>;
    } catch {
      parsed = {};
    }
    return {
      ok: Boolean(rawResp.ok),
      status: Number(rawResp.status || 0),
      json: parsed,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${host}:${port}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: jsonBody,
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, json };
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverLocalWifiPeers(timeoutMs = 2200): Promise<DiscoveredLanPeer[]> {
  if (Platform.OS !== 'android' || !MySpaceWifiSync?.discoverLanPeers) {
    return [];
  }
  try {
    const raw = await MySpaceWifiSync.discoverLanPeers(timeoutMs);
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DiscoveredLanPeer[]) : [];
  } catch {
    return [];
  }
}

export async function listPairedDevices(): Promise<PairedDeviceRecord[]> {
  const db = await getMobileSqlAdapter();
  const rows = await db.getAllAsync<{
    device_id: string;
    name: string;
    platform: string;
    public_key_b64: string;
    verify_code: string;
    host: string;
    port: number;
    last_sync_at: number | null;
    trusted: number;
    revoked_at: number | null;
    created_at: number;
  }>('SELECT * FROM paired_devices ORDER BY created_at DESC');

  return rows.map((r) => {
    let edPub = r.public_key_b64;
    let xPub = '';
    try {
      const parsed = JSON.parse(r.public_key_b64) as { ed?: string; x?: string };
      if (parsed.ed) {
        edPub = parsed.ed;
        xPub = parsed.x ?? '';
      }
    } catch {}
    return {
      deviceId: r.device_id,
      name: r.name,
      platform: r.platform,
      publicKeyB64: edPub,
      x25519PubB64: xPub,
      verifyCode: r.verify_code,
      host: r.host,
      port: r.port,
      lastSyncAt: r.last_sync_at,
      trusted: Boolean(r.trusted),
      revokedAt: r.revoked_at,
      createdAt: r.created_at,
    };
  });
}

export async function renamePairedDevice(deviceId: string, newName: string): Promise<void> {
  const db = await getMobileSqlAdapter();
  await db.runAsync(
    'UPDATE paired_devices SET name = ? WHERE device_id = ?',
    newName.trim() || 'Paired Device',
    deviceId,
  );
}

export async function revokePairedDevice(deviceId: string): Promise<void> {
  const db = await getMobileSqlAdapter();
  await db.runAsync(
    'UPDATE paired_devices SET trusted = 0, revoked_at = ? WHERE device_id = ?',
    Date.now(),
    deviceId,
  );
}

/**
 * Initiates authenticated pairing with a Desktop peer using its temporary QR URI.
 * Verifies expiry, single-use challenge, Ed25519 signature, and stores peer X25519 key.
 */
export async function pairWithQrPayload(
  rawQrOrUri: string,
): Promise<{
  ok: boolean;
  device?: PairedDeviceRecord;
  verifyCode?: string;
  error?: string;
}> {
  const decoded = decodePairingQrUri(rawQrOrUri);
  if (!decoded.ok) {
    return { ok: false, error: decoded.error };
  }
  const p: PairingQrPayload = decoded.payload;
  const [db, identity] = await Promise.all([
    getMobileSqlAdapter(),
    getOrCreateMobileDeviceIdentity(),
  ]);

  const verifyCode = computeSasVerifyCode(identity.ed25519PublicB64, p.edPub, p.challenge);
  const signatureB64 = signDeviceMessage(p.challenge, identity.ed25519SecretB64);

  const candidateHosts = Array.from(
    new Set([p.host, ...(p.hosts ?? [])].map((h) => h.trim()).filter(Boolean)),
  );
  let lastError = `Could not reach ${p.deviceName} at ${p.host}:${p.port}. Make sure both devices share the same Wi-Fi network.`;

  for (const host of candidateHosts) {
    try {
      const res = await lanHttpPostJson(
        host,
        p.port,
        '/myspace/pair/confirm',
        {
          deviceId: identity.deviceId,
          deviceName: identity.deviceName,
          platform: identity.platform,
          edPub: identity.ed25519PublicB64,
          xPub: identity.x25519PublicB64,
          challenge: p.challenge,
          verifyCode,
          signatureB64,
        },
        7000,
      );

      if (!res.ok) {
        lastError = String(res.json.error || 'The other device rejected this pairing session.');
        if (res.status === 403 || res.status === 400) {
          return { ok: false, error: lastError };
        }
        continue;
      }

      const dCard = (res.json.desktopCard ?? {}) as {
        ed25519PublicB64?: string;
        x25519PublicB64?: string;
      };
      const resolvedEd = dCard.ed25519PublicB64 || p.edPub;
      const resolvedX = dCard.x25519PublicB64 || p.xPub;
      if (!resolvedEd || !resolvedX) {
        return {
          ok: false,
          error: 'Desktop pairing card was incomplete. Please refresh the QR code on desktop and try again.',
        };
      }

      const now = Date.now();
      const keyBundle = JSON.stringify({ ed: resolvedEd, x: resolvedX });
      await db.runAsync(
        `INSERT OR REPLACE INTO paired_devices
          (device_id, name, platform, public_key_b64, verify_code, host, port, last_sync_at, trusted, revoked_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 1, NULL, ?)`,
        p.deviceId,
        p.deviceName,
        p.platform,
        keyBundle,
        verifyCode,
        host,
        p.port,
        now,
      );

      return {
        ok: true,
        verifyCode,
        device: {
          deviceId: p.deviceId,
          name: p.deviceName,
          platform: p.platform,
          publicKeyB64: resolvedEd,
          x25519PubB64: resolvedX,
          verifyCode,
          host,
          port: p.port,
          lastSyncAt: null,
          trusted: true,
          revokedAt: null,
          createdAt: now,
        },
      };
    } catch {
      lastError = `Could not reach ${p.deviceName} at ${host}:${p.port}. Ensure both devices are on the same Wi-Fi and port ${p.port} is open.`;
    }
  }

  return { ok: false, error: lastError };
}

export async function syncWithPairedWifiPeer(
  peer: PairedDeviceRecord,
  options?: {
    includeVault?: boolean;
    applyOptions?: ApplySyncOptions;
    discoveredHosts?: string[];
  },
): Promise<{
  ok: boolean;
  pushedOps: number;
  pulledOps: number;
  skippedDuplicates: number;
  conflictCount: number;
  error?: string;
}> {
  if (!peer.trusted || peer.revokedAt) {
    return { ok: false, pushedOps: 0, pulledOps: 0, skippedDuplicates: 0, conflictCount: 0, error: 'Device trust is revoked.' };
  }
  if (!peer.x25519PubB64 || !peer.host || !peer.port) {
    return { ok: false, pushedOps: 0, pulledOps: 0, skippedDuplicates: 0, conflictCount: 0, error: 'Missing peer address or encryption key.' };
  }

  const [db, identity] = await Promise.all([
    getMobileSqlAdapter(),
    getOrCreateMobileDeviceIdentity(),
  ]);

  const includeVault = Boolean(options?.includeVault);
  const outCursorKey = getWifiOutCursorKey(peer.deviceId);
  const inCursorKey = getWifiInCursorKey(peer.deviceId);
  // Migrate legacy single cursor cleanly if first run under split cursors
  const legacyCursor = await getPeerCursor(db, `wifi_peer_${peer.deviceId}`);
  let outSince = (await getPeerCursor(db, outCursorKey)) ?? legacyCursor;
  let inSince = (await getPeerCursor(db, inCursorKey)) ?? null;

  const hostsToTry = Array.from(
    new Set([peer.host, ...(options?.discoveredHosts ?? [])].map((h) => h.trim()).filter(Boolean)),
  );
  let activeHost = hostsToTry[0] || peer.host;

  let totalPushed = 0;
  let totalPulled = 0;
  let totalSkipped = 0;
  let totalConflicts = 0;
  let pages = 0;
  const maxPages = 25;
  const applyOpts = options?.applyOptions ?? buildMobileVaultApplyOptions(includeVault);

  try {
    while (pages < maxPages) {
      pages += 1;
      const { ops: rawBatch, hasMore: localHasMore } = await listOpsSincePaged(db, outSince, 350);
      const outgoingOps = await prepareOutgoingOpsForTransport(rawBatch, includeVault);

      const nonce = bytesToHex(randomBytesPortable(12));
      const aesKey = deriveTransportAesKey(identity.x25519SecretB64, peer.x25519PubB64, nonce);
      const envelope = encryptSyncPayload(JSON.stringify({ ops: outgoingOps }), aesKey);

      let exchangeResp: { ok: boolean; status: number; json: Record<string, unknown> } | null = null;
      let reachError = '';
      for (const h of hostsToTry) {
        try {
          const candidateResp = await lanHttpPostJson(
            h,
            peer.port,
            '/myspace/sync/exchange',
            {
              deviceId: identity.deviceId,
              nonce,
              sinceHlc: inSince ?? '',
              envelope,
            },
            9000,
          );
          activeHost = h;
          exchangeResp = candidateResp;
          break;
        } catch (err) {
          reachError = err instanceof Error ? err.message : 'Host unreachable';
        }
      }

      if (!exchangeResp) {
        return {
          ok: false,
          pushedOps: totalPushed,
          pulledOps: totalPulled,
          skippedDuplicates: totalSkipped,
          conflictCount: totalConflicts,
          error: reachError || `Unable to reach ${peer.name} on your local network.`,
        };
      }

      if (!exchangeResp.ok) {
        return {
          ok: false,
          pushedOps: totalPushed,
          pulledOps: totalPulled,
          skippedDuplicates: totalSkipped,
          conflictCount: totalConflicts,
          error: String(exchangeResp.json.error || `Peer rejected sync (${exchangeResp.status}).`),
        };
      }

      // Advance outbound cursor strictly to last sent raw HLC once remote acked HTTP 200
      if (rawBatch.length > 0) {
        outSince = rawBatch[rawBatch.length - 1].hlc;
        await setPeerCursor(db, outCursorKey, outSince);
        totalPushed += outgoingOps.length;
      }

      const respOutgoing = exchangeResp.json.outgoing as
        | { nonce?: string; envelope?: string; hasMore?: boolean }
        | null
        | undefined;
      let remoteHasMore = false;

      if (respOutgoing?.envelope && respOutgoing?.nonce) {
        const respKey = deriveTransportAesKey(
          identity.x25519SecretB64,
          peer.x25519PubB64,
          respOutgoing.nonce,
        );
        const decoded = JSON.parse(
          decryptSyncPayload(respOutgoing.envelope, respKey),
        ) as { ops?: SyncOperation[]; hasMore?: boolean };

        const incomingList = decoded.ops ?? [];
        remoteHasMore = Boolean(decoded.hasMore || respOutgoing.hasMore);

        const applyRes = await applyIncomingSyncBatch(
          db,
          incomingList,
          identity.deviceId,
          applyOpts,
        );
        totalPulled += applyRes.appliedCount;
        totalSkipped += applyRes.skippedDuplicates;
        totalConflicts += applyRes.conflictCount;

        if (incomingList.length > 0) {
          inSince = incomingList[incomingList.length - 1].hlc;
          await setPeerCursor(db, inCursorKey, inSince);
        }
      }

      if (!localHasMore && !remoteHasMore) {
        break;
      }
    }

    await db.runAsync(
      'UPDATE paired_devices SET host = ?, port = ?, last_sync_at = ? WHERE device_id = ?',
      activeHost,
      peer.port,
      Date.now(),
      peer.deviceId,
    );

    return {
      ok: true,
      pushedOps: totalPushed,
      pulledOps: totalPulled,
      skippedDuplicates: totalSkipped,
      conflictCount: totalConflicts,
    };
  } catch (err) {
    return {
      ok: false,
      pushedOps: totalPushed,
      pulledOps: totalPulled,
      skippedDuplicates: totalSkipped,
      conflictCount: totalConflicts,
      error: err instanceof Error ? err.message : 'Unexpected Wi-Fi sync error',
    };
  }
}
