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
  getPeerCursor,
  listOpsSince,
  setPeerCursor,
  SyncOperation,
} from './opLog';
import { getMobileSqlAdapter, getOrCreateMobileDeviceIdentity } from './mobileSyncStore';

export interface DiscoveredLanPeer {
  deviceId: string;
  deviceName: string;
  platform: string;
  host: string;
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
    }
  | undefined;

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

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(`http://${p.host}:${p.port}/myspace/pair/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: identity.deviceId,
        deviceName: identity.deviceName,
        platform: identity.platform,
        edPub: identity.ed25519PublicB64,
        xPub: identity.x25519PublicB64,
        challenge: p.challenge,
        verifyCode,
        signatureB64,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      return {
        ok: false,
        error: String((errJson as { error?: string }).error || 'The other device rejected this pairing session.'),
      };
    }

    const now = Date.now();
    const keyBundle = JSON.stringify({ ed: p.edPub, x: p.xPub });
    await db.runAsync(
      `INSERT OR REPLACE INTO paired_devices
        (device_id, name, platform, public_key_b64, verify_code, host, port, last_sync_at, trusted, revoked_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 1, NULL, ?)`,
      p.deviceId,
      p.deviceName,
      p.platform,
      keyBundle,
      verifyCode,
      p.host,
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
        publicKeyB64: p.edPub,
        x25519PubB64: p.xPub,
        verifyCode,
        host: p.host,
        port: p.port,
        lastSyncAt: null,
        trusted: true,
        revokedAt: null,
        createdAt: now,
      },
    };
  } catch {
    return {
      ok: false,
      error: `Could not reach ${p.deviceName} at ${p.host}:${p.port}. Make sure both devices share the same Wi-Fi network.`,
    };
  }
}

export async function syncWithPairedWifiPeer(
  peer: PairedDeviceRecord,
): Promise<{
  ok: boolean;
  pushedOps: number;
  pulledOps: number;
  skippedDuplicates: number;
  conflictCount: number;
}> {
  if (!peer.trusted || peer.revokedAt) {
    return { ok: false, pushedOps: 0, pulledOps: 0, skippedDuplicates: 0, conflictCount: 0 };
  }
  if (!peer.x25519PubB64 || !peer.host || !peer.port) {
    return { ok: false, pushedOps: 0, pulledOps: 0, skippedDuplicates: 0, conflictCount: 0 };
  }

  const [db, identity] = await Promise.all([
    getMobileSqlAdapter(),
    getOrCreateMobileDeviceIdentity(),
  ]);

  const cursorKey = `wifi_peer_${peer.deviceId}`;
  const sinceHlc = await getPeerCursor(db, cursorKey);
  const outgoingOps = await listOpsSince(db, sinceHlc, 400);

  const nonce = bytesToHex(randomBytesPortable(12));
  const aesKey = deriveTransportAesKey(identity.x25519SecretB64, peer.x25519PubB64, nonce);
  const envelope = encryptSyncPayload(JSON.stringify({ ops: outgoingOps }), aesKey);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const res = await fetch(`http://${peer.host}:${peer.port}/myspace/sync/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      deviceId: identity.deviceId,
      nonce,
      sinceHlc: sinceHlc ?? '',
      envelope,
    }),
    signal: controller.signal,
  });
  clearTimeout(timer);

  if (!res.ok) {
    return { ok: false, pushedOps: 0, pulledOps: 0, skippedDuplicates: 0, conflictCount: 0 };
  }

  const respJson = (await res.json()) as {
    ok: boolean;
    outgoing?: { nonce: string; envelope: string } | null;
  };

  let pulledOps = 0;
  let skippedDuplicates = 0;
  let conflictCount = 0;

  if (respJson.outgoing?.envelope && respJson.outgoing?.nonce) {
    const respKey = deriveTransportAesKey(
      identity.x25519SecretB64,
      peer.x25519PubB64,
      respJson.outgoing.nonce,
    );
    const decoded = JSON.parse(
      decryptSyncPayload(respJson.outgoing.envelope, respKey),
    ) as { ops?: SyncOperation[] };

    const applyRes = await applyIncomingSyncBatch(db, decoded.ops ?? [], identity.deviceId);
    pulledOps = applyRes.appliedCount;
    skippedDuplicates = applyRes.skippedDuplicates;
    conflictCount = applyRes.conflictCount;

    if (applyRes.highestHlc) {
      await setPeerCursor(db, cursorKey, applyRes.highestHlc);
    }
  } else if (outgoingOps.length > 0) {
    await setPeerCursor(db, cursorKey, outgoingOps[outgoingOps.length - 1].hlc);
  }

  await db.runAsync(
    'UPDATE paired_devices SET last_sync_at = ? WHERE device_id = ?',
    Date.now(),
    peer.deviceId,
  );

  return {
    ok: true,
    pushedOps: outgoingOps.length,
    pulledOps,
    skippedDuplicates,
    conflictCount,
  };
}
