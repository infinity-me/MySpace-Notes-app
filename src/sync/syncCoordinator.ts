import { SyncTransportMode } from '../types/models';
import { loadAppSettings } from '../db/settingsRepo';
import { syncIncrementalWithGoogleDrive } from './googleDriveSync';
import { countPendingOpsForMode } from './opLog';
import { flushPendingSyncQueue, getMobileSqlAdapter, getOrCreateMobileDeviceIdentity } from './mobileSyncStore';
import {
  discoverLocalWifiPeers,
  listPairedDevices,
  PairedDeviceRecord,
  syncWithPairedWifiPeer,
} from './wifiSync';

export interface HybridSyncSummary {
  ok: boolean;
  transportUsed: 'wifi' | 'drive' | 'none';
  pushedOps: number;
  pulledOps: number;
  skippedDuplicates: number;
  conflictCount: number;
  wifiError?: string;
  driveError?: string;
  message: string;
}

let activeSyncPromise: Promise<HybridSyncSummary> | null = null;

/**
 * Coordinates Offline-First Hybrid Multi-Device Synchronisation:
 * 1. Flushes any pending local write operations in the serialized queue.
 * 2. In 'hybrid' or 'wifi' mode: tries trusted paired LAN peers via P2P Wi-Fi.
 * 3. In 'hybrid' (when LAN unreachable) or 'drive' mode: syncs encrypted deltas via Google Drive.
 * 4. Separates transport failures cleanly so the UI never displays confusing generic errors.
 */
export async function runHybridSyncCycle(
  transportMode: SyncTransportMode,
  options?: { includeVault?: boolean },
): Promise<HybridSyncSummary> {
  if (transportMode === 'disabled') {
    return {
      ok: true,
      transportUsed: 'none',
      pushedOps: 0,
      pulledOps: 0,
      skippedDuplicates: 0,
      conflictCount: 0,
      message: 'Multi-device sync is turned off. All notes stay strictly on this device.',
    };
  }

  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    try {
      await flushPendingSyncQueue();
      const settings = await loadAppSettings().catch(() => null);
      const includeVault = options?.includeVault ?? Boolean(settings?.syncVaultOptIn);

      let pushed = 0;
      let pulled = 0;
      let skipped = 0;
      let conflicts = 0;
      let syncedViaWifi = false;
      let lastWifiError: string | undefined;

      if (transportMode === 'hybrid' || transportMode === 'wifi') {
        const [peers, discovered] = await Promise.all([
          listPairedDevices(),
          discoverLocalWifiPeers(1800),
        ]);
        const trustedPeers = peers.filter((p) => p.trusted && !p.revokedAt);
        const discoveredMap = new Map(discovered.map((d) => [d.deviceId, d]));

        if (trustedPeers.length === 0) {
          lastWifiError = 'No paired desktop or phone found yet. Pair once using the Desktop QR code or Nearby Discovery.';
        }

        for (const p of trustedPeers) {
          const freshLan = discoveredMap.get(p.deviceId);
          const candidate = freshLan
            ? { ...p, host: freshLan.host, port: freshLan.port }
            : p;
          const res = await syncWithPairedWifiPeer(candidate, {
            includeVault,
            discoveredHosts: freshLan?.hosts,
          });
          if (res.ok) {
            syncedViaWifi = true;
            pushed += res.pushedOps;
            pulled += res.pulledOps;
            skipped += res.skippedDuplicates;
            conflicts += res.conflictCount;
          } else if (res.error) {
            lastWifiError = res.error;
          }
        }

        if (syncedViaWifi) {
          return {
            ok: true,
            transportUsed: 'wifi' as const,
            pushedOps: pushed,
            pulledOps: pulled,
            skippedDuplicates: skipped,
            conflictCount: conflicts,
            message: `Synced over local Wi-Fi (${pushed} sent, ${pulled} received).`,
          };
        }

        if (transportMode === 'wifi') {
          return {
            ok: false,
            transportUsed: 'none' as const,
            pushedOps: 0,
            pulledOps: 0,
            skippedDuplicates: 0,
            conflictCount: 0,
            wifiError: lastWifiError,
            message: lastWifiError || 'No paired desktop reachable on this Wi-Fi network right now.',
          };
        }
      }

      if (transportMode === 'hybrid' || transportMode === 'drive') {
        try {
          const driveRes = await syncIncrementalWithGoogleDrive({ includeVault });
          const warnUnreadable =
            driveRes.unreadableFilesCount > 0
              ? ` (${driveRes.unreadableFilesCount} backup batch needs your matching recovery key.)`
              : '';
          return {
            ok: true,
            transportUsed: 'drive' as const,
            pushedOps: driveRes.pushedOps,
            pulledOps: driveRes.pulledOps,
            skippedDuplicates: driveRes.skippedDuplicates,
            conflictCount: driveRes.conflictCount,
            wifiError: lastWifiError,
            message: `Synced securely via Google Drive (${driveRes.pushedOps} sent, ${driveRes.pulledOps} received).${warnUnreadable}`,
          };
        } catch (err) {
          const driveErr = err instanceof Error ? err.message : 'Google Drive sync could not complete.';
          const isUnconfigured = /connect your google|client id|sign in/i.test(driveErr);
          const combined =
            transportMode === 'hybrid' && lastWifiError
              ? isUnconfigured
                ? `${lastWifiError} Google Drive is not connected yet.`
                : `${lastWifiError} Google Drive fallback: ${driveErr}`
              : driveErr;
          return {
            ok: false,
            transportUsed: 'none' as const,
            pushedOps: 0,
            pulledOps: 0,
            skippedDuplicates: 0,
            conflictCount: 0,
            wifiError: lastWifiError,
            driveError: driveErr,
            message: combined,
          };
        }
      }

      return {
        ok: true,
        transportUsed: 'none' as const,
        pushedOps: 0,
        pulledOps: 0,
        skippedDuplicates: 0,
        conflictCount: 0,
        message: 'Local storage up to date.',
      };
    } finally {
      activeSyncPromise = null;
    }
  })();

  return activeSyncPromise;
}

export async function getMobilePendingSyncCount(
  mode?: SyncTransportMode,
  includeVault?: boolean,
): Promise<number> {
  await flushPendingSyncQueue();
  const [db, identity, settings, peers] = await Promise.all([
    getMobileSqlAdapter(),
    getOrCreateMobileDeviceIdentity().catch(() => null),
    loadAppSettings().catch(() => null),
    listPairedDevices().catch(() => []),
  ]);
  const effectiveMode = mode ?? settings?.syncTransportMode ?? 'disabled';
  const vaultOptIn = includeVault ?? Boolean(settings?.syncVaultOptIn);
  const peerIds = peers.filter((p: PairedDeviceRecord) => p.trusted && !p.revokedAt).map((p: PairedDeviceRecord) => p.deviceId);
  return countPendingOpsForMode(db, effectiveMode, peerIds, vaultOptIn, identity?.deviceId);
}
