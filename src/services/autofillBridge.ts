import { NativeModules, Platform } from 'react-native';
import { VaultCategory, VaultEntry } from '../types/models';
import { listVaultEntries, saveVaultEntry } from '../db/vaultRepo';
import {
  deriveAutoCredentialTitle,
  extractCleanHostname,
  fallbackPackageDisplayName,
} from '../utils/vaultHelpers';

export interface PendingAutofillCapture {
  id: string;
  title: string;
  url: string;
  appPackage?: string;
  appName?: string;
  category?: VaultCategory;
  username: string;
  password: string;
  updatedAt: number;
}

interface MySpaceAutofillNative {
  isSupported?: () => Promise<boolean>;
  isEnabled?: () => Promise<boolean>;
  openAutofillSettings?: () => Promise<boolean>;
  syncVaultEntries?: (entriesJson: string) => Promise<boolean>;
  consumePendingSaves?: () => Promise<string>;
  clearStore?: () => Promise<boolean>;
}

function getNativeAutofill(): MySpaceAutofillNative | null {
  if (Platform?.OS !== 'android') return null;
  return (NativeModules as { MySpaceAutofill?: MySpaceAutofillNative } | undefined)?.MySpaceAutofill ?? null;
}

export async function isAutofillSupported(): Promise<boolean> {
  const mod = getNativeAutofill();
  if (!mod?.isSupported) return false;
  try {
    return await mod.isSupported();
  } catch {
    return false;
  }
}

export async function isAutofillServiceEnabled(): Promise<boolean> {
  const mod = getNativeAutofill();
  if (!mod?.isEnabled) return false;
  try {
    return await mod.isEnabled();
  } catch {
    return false;
  }
}

export async function openSystemAutofillSettings(): Promise<boolean> {
  const mod = getNativeAutofill();
  if (!mod?.openAutofillSettings) return false;
  try {
    return await mod.openAutofillSettings();
  } catch {
    return false;
  }
}

export async function syncUnlockedVaultToAutofill(entries: VaultEntry[]): Promise<boolean> {
  const mod = getNativeAutofill();
  if (!mod?.syncVaultEntries) return false;
  try {
    const payload = entries
      .filter((e) => Boolean(e.username?.trim() || e.password?.trim()))
      .map((e) => ({
        id: e.id,
        title: e.title,
        url: e.url || '',
        packageName: e.appPackage || '',
        appName: e.appName || '',
        username: e.username || '',
        password: e.password || '',
        updatedAt: e.updatedAt,
      }));
    return await mod.syncVaultEntries(JSON.stringify(payload));
  } catch {
    return false;
  }
}

export async function consumePendingAutofillSaves(masterKey: Uint8Array): Promise<number> {
  const mod = getNativeAutofill();
  if (!mod?.consumePendingSaves) return 0;
  try {
    const raw = await mod.consumePendingSaves();
    const parsed = JSON.parse(raw) as PendingAutofillCapture[];
    if (!Array.isArray(parsed) || parsed.length === 0) return 0;

    const existing = await listVaultEntries(masterKey);
    let savedCount = 0;
    for (const item of parsed) {
      if (!item.username && !item.password) continue;

      const cleanPkg = item.appPackage?.trim() ?? '';
      const cleanApp =
        item.appName?.trim() || (cleanPkg ? fallbackPackageDisplayName(cleanPkg) : '');
      const host = extractCleanHostname(item.url);
      const isAppOnly = Boolean(cleanPkg && !host);
      const category: VaultCategory =
        item.category === 'apps' || isAppOnly ? 'apps' : 'websites';

      const derivedTitle =
        item.title?.trim() ||
        host ||
        cleanApp ||
        deriveAutoCredentialTitle({
          url: item.url,
          appName: cleanApp,
          appPackage: cleanPkg,
          username: item.username,
          category,
        });

      const match = existing.find((e) => {
        const sameUser =
          e.username.trim().toLowerCase() === (item.username || '').trim().toLowerCase();
        if (!sameUser) return false;
        if (cleanPkg && e.appPackage?.trim().toLowerCase() === cleanPkg.toLowerCase()) {
          return true;
        }
        const existingHost = extractCleanHostname(e.url);
        return Boolean(host && existingHost && existingHost === host);
      });

      const saved = await saveVaultEntry(
        {
          id: match?.id,
          title: derivedTitle,
          category: match?.category ?? category,
          username: item.username || '',
          password: item.password || '',
          url: item.url || match?.url || '',
          appPackage: cleanPkg || match?.appPackage || '',
          appName: cleanApp || match?.appName || '',
          pinCode: match?.pinCode ?? '',
          recoveryInfo: match?.recoveryInfo ?? '',
          notes: match?.notes ?? 'Saved from Android Autofill',
          customFields: match?.customFields ?? [],
          iconName: match?.iconName ?? 'key-round',
          colorHex: match?.colorHex ?? (category === 'apps' ? '#4F5D95' : '#6D68B5'),
          isFavourite: match?.isFavourite ?? false,
        },
        masterKey,
      );
      if (!match) {
        existing.push(saved);
      }
      savedCount++;
    }
    return savedCount;
  } catch {
    return 0;
  }
}

export async function clearAutofillCredentialCache(): Promise<void> {
  const mod = getNativeAutofill();
  if (!mod?.clearStore) return;
  try {
    await mod.clearStore();
  } catch {
    // Non-fatal
  }
}
