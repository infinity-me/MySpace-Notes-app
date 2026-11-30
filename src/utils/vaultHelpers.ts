import { VaultCategory, VaultEntry } from '../types/models';

const TWO_PART_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'co.in',
  'net.in',
  'org.in',
  'gen.in',
  'com.au',
  'net.au',
  'org.au',
  'com.br',
  'co.jp',
  'co.za',
  'com.sg',
  'com.my',
  'com.mx',
  'co.nz',
]);

const GENERIC_PACKAGE_SEGMENTS = new Set([
  'com',
  'org',
  'net',
  'io',
  'in',
  'co',
  'uk',
  'de',
  'app',
  'android',
  'mobile',
  'client',
  'release',
  'debug',
  'lite',
  'pro',
  'free',
  'ui',
]);

export function extractCleanHostname(rawUrl?: string): string {
  const trimmed = (rawUrl ?? '').trim().toLowerCase();
  if (!trimmed || trimmed.includes(' ') || trimmed.startsWith('android-app://')) return '';
  const noScheme = trimmed.replace(/^https?:\/\//, '');
  const hostPort = noScheme.split('/')[0].split('?')[0].split('#')[0];
  const afterAt = hostPort.includes('@') ? hostPort.split('@').pop() ?? '' : hostPort;
  const host = afterAt.replace(/^www\./, '').split(':')[0].trim();
  if (!host || !host.includes('.')) return '';
  return host;
}

export function extractRegistrableDomain(rawUrlOrHost?: string): string {
  const host = extractCleanHostname(rawUrlOrHost);
  if (!host) return '';
  const parts = host.split('.').filter(Boolean);
  if (parts.length <= 2) return host;
  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  if (TWO_PART_SUFFIXES.has(lastTwo) && parts.length >= 3) {
    return `${parts[parts.length - 3]}.${lastTwo}`;
  }
  return lastTwo;
}

export function fallbackPackageDisplayName(packageName?: string): string {
  const parts = (packageName ?? '').trim().split('.').filter(Boolean);
  if (parts.length === 0) return '';
  const meaningful =
    parts.find((p) => !GENERIC_PACKAGE_SEGMENTS.has(p.toLowerCase())) ??
    parts.slice().reverse().find((p) => p.toLowerCase() !== 'android') ??
    parts[parts.length - 1];
  return meaningful.charAt(0).toUpperCase() + meaningful.slice(1);
}

export function deriveAutoCredentialTitle(input: {
  title?: string;
  url?: string;
  appName?: string;
  appPackage?: string;
  username?: string;
  category?: VaultCategory;
}): string {
  const manual = input.title?.trim();
  if (manual) return manual;

  const cleanHost = extractCleanHostname(input.url);
  if (cleanHost) {
    const base = cleanHost.split('.')[0];
    if (base && base.length > 1) {
      return base.charAt(0).toUpperCase() + base.slice(1);
    }
    return cleanHost;
  }

  const appNm = input.appName?.trim();
  if (appNm) return appNm;

  const pkg = input.appPackage?.trim();
  if (pkg) {
    const pkgTitle = fallbackPackageDisplayName(pkg);
    if (pkgTitle) return pkgTitle;
  }

  const user = input.username?.trim();
  if (user) return user;

  return 'New Credential';
}

export function getVaultEntrySubtitle(entry: Pick<VaultEntry, 'username' | 'url' | 'appName' | 'appPackage' | 'category' | 'title'>): string {
  const host = extractCleanHostname(entry.url);
  const serviceDetail = host || entry.appName?.trim() || (entry.appPackage?.trim() ? entry.appPackage.trim() : '');
  const user = entry.username?.trim() ?? '';
  if (user && serviceDetail && !serviceDetail.toLowerCase().includes(entry.title.trim().toLowerCase())) {
    return `${user} · ${serviceDetail}`;
  }
  if (user && host && host.toLowerCase() !== entry.title.trim().toLowerCase()) {
    return `${user} · ${host}`;
  }
  if (user && entry.appPackage?.trim()) {
    return `${user} · ${entry.appName?.trim() || entry.appPackage.trim()}`;
  }
  return user || serviceDetail || entry.category;
}

export type VaultDisplayItem =
  | { kind: 'single'; key: string; entry: VaultEntry }
  | {
      kind: 'folder';
      key: string;
      label: string;
      subtitle: string;
      colorHex: string;
      entries: VaultEntry[];
    };

export function getVaultGroupMeta(entry: VaultEntry): {
  groupKey: string;
  label: string;
  subtitle: string;
} | null {
  const pkg = entry.appPackage?.trim() ?? '';
  if (pkg) {
    const label = entry.appName?.trim() || fallbackPackageDisplayName(pkg) || entry.title.trim() || pkg;
    return {
      groupKey: `app:${pkg.toLowerCase()}`,
      label,
      subtitle: entry.appName?.trim() ? pkg : 'App Folder',
    };
  }

  const regDomain = extractRegistrableDomain(entry.url) || extractRegistrableDomain(entry.title);
  if (regDomain) {
    return {
      groupKey: `web:${regDomain}`,
      label: regDomain,
      subtitle: 'Website Folder',
    };
  }

  if (entry.category === 'websites' || entry.category === 'apps' || entry.category === 'email') {
    const normalizedTitle = entry.title.trim().toLowerCase();
    if (normalizedTitle && normalizedTitle !== 'new credential' && normalizedTitle !== 'saved login') {
      return {
        groupKey: `name:${normalizedTitle}`,
        label: entry.title.trim(),
        subtitle: entry.category === 'apps' ? 'App Folder' : 'Credential Folder',
      };
    }
  }

  return null;
}

export function groupVaultEntries(entries: VaultEntry[]): VaultDisplayItem[] {
  const groupBuckets = new Map<
    string,
    { label: string; subtitle: string; colorHex: string; entries: VaultEntry[] }
  >();
  const itemMeta = new Map<string, ReturnType<typeof getVaultGroupMeta>>();

  for (const e of entries) {
    const meta = getVaultGroupMeta(e);
    itemMeta.set(e.id, meta);
    if (!meta) continue;
    const existing = groupBuckets.get(meta.groupKey);
    if (existing) {
      existing.entries.push(e);
    } else {
      groupBuckets.set(meta.groupKey, {
        label: meta.label,
        subtitle: meta.subtitle,
        colorHex: e.colorHex,
        entries: [e],
      });
    }
  }

  const emittedFolders = new Set<string>();
  const out: VaultDisplayItem[] = [];

  for (const e of entries) {
    const meta = itemMeta.get(e.id) ?? null;
    const bucket = meta ? groupBuckets.get(meta.groupKey) : undefined;
    if (meta && bucket && bucket.entries.length >= 2) {
      if (emittedFolders.has(meta.groupKey)) continue;
      emittedFolders.add(meta.groupKey);
      out.push({
        kind: 'folder',
        key: meta.groupKey,
        label: bucket.label,
        subtitle: bucket.subtitle,
        colorHex: bucket.colorHex,
        entries: bucket.entries,
      });
    } else {
      out.push({
        kind: 'single',
        key: e.id,
        entry: e,
      });
    }
  }

  return out;
}

export function validateCredentialInput(input: {
  username?: string;
  password?: string;
}): { valid: boolean; error?: string } {
  const user = input.username?.trim() ?? '';
  const pass = input.password?.trim() ?? '';
  if (!user) {
    return { valid: false, error: 'Please enter a username or email.' };
  }
  if (!pass) {
    return { valid: false, error: 'Please enter a password.' };
  }
  return { valid: true };
}
