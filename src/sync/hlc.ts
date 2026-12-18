/**
 * Hybrid Logical Clock (HLC) for offline-first causal event ordering.
 * Tolerates wall-clock skew between mobile & desktop devices while guaranteeing
 * monotonic, globally comparable timestamps (`<13-digit physicalMs>-<4-char base36 counter>-<deviceId>`).
 */

export interface ParsedHlc {
  physicalMs: number;
  counter: number;
  deviceId: string;
}

const MAX_DRIFT_MS = 60_000 * 60 * 24; // Clamp extreme future clock drift safely

export function parseHlc(hlc: string | null | undefined): ParsedHlc | null {
  if (!hlc || typeof hlc !== 'string') return null;
  const firstDash = hlc.indexOf('-');
  if (firstDash < 0) return null;
  const secondDash = hlc.indexOf('-', firstDash + 1);
  if (secondDash < 0) return null;
  const physicalMs = Number(hlc.slice(0, firstDash));
  const counter = parseInt(hlc.slice(firstDash + 1, secondDash), 36);
  const deviceId = hlc.slice(secondDash + 1);
  if (!Number.isFinite(physicalMs) || !Number.isFinite(counter) || !deviceId) {
    return null;
  }
  return { physicalMs, counter, deviceId };
}

export function formatHlc(physicalMs: number, counter: number, deviceId: string): string {
  const safeMs = Math.max(0, Math.floor(physicalMs)).toString().padStart(13, '0');
  const safeCtr = Math.max(0, Math.floor(counter)).toString(36).padStart(4, '0');
  const safeDev = (deviceId || 'dev').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${safeMs}-${safeCtr}-${safeDev}`;
}

export function compareHlc(a: string | null | undefined, b: string | null | undefined): number {
  const pa = parseHlc(a);
  const pb = parseHlc(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  if (pa.physicalMs !== pb.physicalMs) return pa.physicalMs < pb.physicalMs ? -1 : 1;
  if (pa.counter !== pb.counter) return pa.counter < pb.counter ? -1 : 1;
  if (pa.deviceId === pb.deviceId) return 0;
  return pa.deviceId < pb.deviceId ? -1 : 1;
}

export function tickHlc(
  lastLocalHlc: string | null | undefined,
  deviceId: string,
  nowMs: number = Date.now(),
): string {
  const prev = parseHlc(lastLocalHlc);
  if (!prev) {
    return formatHlc(nowMs, 0, deviceId);
  }
  if (nowMs > prev.physicalMs) {
    return formatHlc(nowMs, 0, deviceId);
  }
  return formatHlc(prev.physicalMs, prev.counter + 1, deviceId);
}

export function receiveHlc(
  lastLocalHlc: string | null | undefined,
  remoteHlc: string,
  deviceId: string,
  nowMs: number = Date.now(),
): string {
  const local = parseHlc(lastLocalHlc);
  const remote = parseHlc(remoteHlc);
  if (!remote) return tickHlc(lastLocalHlc, deviceId, nowMs);

  const clampedRemoteMs = Math.min(remote.physicalMs, nowMs + MAX_DRIFT_MS);
  const localMs = local?.physicalMs ?? 0;
  const maxMs = Math.max(nowMs, localMs, clampedRemoteMs);

  let nextCounter = 0;
  if (maxMs === localMs && maxMs === clampedRemoteMs) {
    nextCounter = Math.max(local?.counter ?? 0, remote.counter) + 1;
  } else if (maxMs === localMs) {
    nextCounter = (local?.counter ?? 0) + 1;
  } else if (maxMs === clampedRemoteMs) {
    nextCounter = remote.counter + 1;
  }

  return formatHlc(maxMs, nextCounter, deviceId);
}
