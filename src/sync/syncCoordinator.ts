import { SyncTransportMode } from '../types/models';
import { syncIncrementalWithGoogleDrive } from './googleDriveSync';
import { countPendingSyncOps } from './opLog';
import { getMobileSqlAdapter } from './mobileSyncStore';
import {
  discoverLocalWifiPeers,
  listPairedDevices,
  syncWithPairedWifiPeer,
} from './wifiSync';

export interface HybridSyncSummary {
  transportUsed: 'wifi' | 'drive' | 'none';
  pushedOps: number;
  pulledOps: number;
  skippedDuplicates: number;
  conflictCount: number;
  message: string;
}

let activeSyncPromise: Promise<HybridSyncSummary> | null = null;

/**
 * Coordinates Offline-First Hybrid Multi-Device Synchronisation:
 * 1. If transportMode === 'hybrid' or 'wifi': tries trusted paired LAN peers first (direct P2P).
 * 2. If LAN peers are unreachable AND mode is 'hybrid' (or 'drive'): syncs encrypted deltas via Google Drive appDataFolder.
 * 3. Deduplicates operations across Wi-Fi & Drive automatically via op_id & HLC cursors.
 */
export async function runHybridSyncCycle(
  transportMode: SyncTransportMode,
): Promise<HybridSyncSummary> {
  if (transportMode === 'disabled') {
    return {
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
      let pushed = 0;
      let pulled = 0;
      let skipped = 0;
      let conflicts = 0;
      let syncedViaWifi = false;

      if (transportMode === 'hybrid' || transportMode === 'wifi') {
        const [peers, discovered] = await Promise.all([
          listPairedDevices(),
          discoverLocalWifiPeers(1600),
        ]);
        const discoveredMap = new Map(discovered.map((d) => [d.deviceId, d]));

        for (const p of peers) {
          if (!p.trusted || p.revokedAt) continue;
          const freshLan = discoveredMap.get(p.deviceId);
          const candidate = freshLan
            ? { ...p, host: freshLan.host, port: freshLan.port }
            : p;
          const res = await syncWithPairedWifiPeer(candidate).catch(() => null);
          if (res?.ok) {
            syncedViaWifi = true;
            pushed += res.pushedOps;
            pulled += res.pulledOps;
            skipped += res.skippedDuplicates;
            conflicts += res.conflictCount;
          }
        }

        if (syncedViaWifi) {
          return {
            transportUsed: 'wifi' as const,
            pushedOps: pushed,
            pulledOps: pulled,
            skippedDuplicates: skipped,
            conflictCount: conflicts,
            message: `Synced via local Wi-Fi (${pushed} sent, ${pulled} received).`,
          };
        }

        if (transportMode === 'wifi') {
          return {
            transportUsed: 'none' as const,
            pushedOps: 0,
            pulledOps: 0,
            skippedDuplicates: 0,
            conflictCount: 0,
            message: 'No paired desktop or phone reachable on this Wi-Fi network right now.',
          };
        }
      }

      if (transportMode === 'hybrid' || transportMode === 'drive') {
        const driveRes = await syncIncrementalWithGoogleDrive();
        return {
          transportUsed: 'drive' as const,
          pushedOps: driveRes.pushedOps,
          pulledOps: driveRes.pulledOps,
          skippedDuplicates: driveRes.skippedDuplicates,
          conflictCount: driveRes.conflictCount,
          message: `Synced securely via Google Drive (${driveRes.pushedOps} sent, ${driveRes.pulledOps} received).`,
        };
      }

      return {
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

export async function getMobilePendingSyncCount(): Promise<number> {
  const db = await getMobileSqlAdapter();
  return countPendingSyncOps(db);
}
