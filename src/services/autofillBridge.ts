import { NativeModules, Platform } from 'react-native';
import { VaultEntry } from '../types/models';
import { saveVaultEntry } from '../db/vaultRepo';

export interface PendingAutofillCapture {
  id: string;
  title: string;
  url: string;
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
        packageName: '',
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

    let savedCount = 0;
    for (const item of parsed) {
      if (!item.username && !item.password) continue;
      await saveVaultEntry(
        {
          title: item.title || 'New Credential',
          category: 'websites',
          username: item.username || '',
          password: item.password || '',
          url: item.url || '',
          pinCode: '',
          recoveryInfo: '',
          notes: 'Saved from Android Autofill',
          customFields: [],
          iconName: 'key-round',
          colorHex: '#6D68B5',
          isFavourite: false,
        },
        masterKey,
      );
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
