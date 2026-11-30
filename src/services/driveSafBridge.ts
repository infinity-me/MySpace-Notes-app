import { NativeModules, Platform } from 'react-native';
import { createBackupZipFile } from './backupSync';
import { AppUserError } from '../utils/errors';

export interface DriveSafSaveResult {
  canceled: boolean;
  uri?: string;
  displayName?: string;
  sizeBytes?: number;
  recordCount?: number;
}

interface MySpaceDriveSafNative {
  createBackupDocument?: (
    sourceFileUriOrPath: string,
    suggestedName: string,
  ) => Promise<{ canceled?: boolean; uri?: string; displayName?: string }>;
  writeBackupToUri?: (
    contentUriString: string,
    sourceFileUriOrPath: string,
  ) => Promise<{ ok?: boolean; uri?: string; displayName?: string }>;
}

function getNativeDriveSaf(): MySpaceDriveSafNative | null {
  if (Platform?.OS !== 'android') return null;
  return (NativeModules as { MySpaceDriveSaf?: MySpaceDriveSafNative } | undefined)?.MySpaceDriveSaf ?? null;
}

export function isNativeDrivePickerAvailable(): boolean {
  return Boolean(getNativeDriveSaf()?.createBackupDocument);
}

export async function saveBackupViaGoogleDrivePicker(options?: {
  passphrase?: string;
  existingUri?: string | null;
  forceChooseLocation?: boolean;
  onProgress?: (pct: number, label: string) => void;
}): Promise<DriveSafSaveResult> {
  const mod = getNativeDriveSaf();
  if (!mod?.createBackupDocument) {
    throw new AppUserError('Direct Drive save picker is available on Android devices.', {
      title: 'Backup Unavailable',
      category: 'backup',
    });
  }

  const { uri: tempFileUri, fileName, sizeBytes, recordCount } = await createBackupZipFile({
    passphrase: options?.passphrase,
    onProgress: options?.onProgress,
  });

  if (options?.existingUri && !options?.forceChooseLocation && mod.writeBackupToUri) {
    try {
      options?.onProgress?.(0.92, 'Updating Google Drive backup…');
      const updated = await mod.writeBackupToUri(options.existingUri, tempFileUri);
      if (updated?.ok) {
        options?.onProgress?.(1, 'Backup saved to Google Drive');
        return {
          canceled: false,
          uri: updated.uri ?? options.existingUri,
          displayName: updated.displayName ?? fileName,
          sizeBytes,
          recordCount,
        };
      }
    } catch {
      // Stored URI permission expired; fall back cleanly to picker dialog below
    }
  }

  options?.onProgress?.(0.92, 'Choose folder in Google Drive…');
  const res = await mod.createBackupDocument(tempFileUri, fileName);
  if (res?.canceled || !res?.uri) {
    return { canceled: true };
  }
  options?.onProgress?.(1, 'Saved to Google Drive');
  return {
    canceled: false,
    uri: res.uri,
    displayName: res.displayName ?? fileName,
    sizeBytes,
    recordCount,
  };
}
