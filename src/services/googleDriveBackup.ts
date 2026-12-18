import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import {
  buildBackupZipBytes,
  ConflictStrategy,
  restoreBackupFromBytes,
} from './backupSync';
import { AppUserError, logSafeDevError } from '../utils/errors';
import { clearNativeDriveCreds, syncDriveCredsToNative } from './syncManager';

WebBrowser.maybeCompleteAuthSession();

const TOKEN_STORE_KEY = 'myspace_gdrive_tokens_v1';
const CLIENT_ID_OVERRIDE_KEY = 'myspace_gdrive_client_id_v1';

const GOOGLE_DISCOVERY: AuthSession.DiscoveryDocument = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
  revocationEndpoint: 'https://oauth2.googleapis.com/revoke',
};

const SCOPES = [
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
];

export interface GoogleDriveSession {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  email: string;
}

export interface DriveBackupFileItem {
  id: string;
  name: string;
  sizeBytes: number;
  modifiedTime: string;
}

export async function getConfiguredGoogleClientId(): Promise<string> {
  const saved = await SecureStore.getItemAsync(CLIENT_ID_OVERRIDE_KEY).catch(() => null);
  if (saved && saved.trim()) return saved.trim();
  const extra = Constants.expoConfig?.extra as
    | { googleAndroidClientId?: string; googleWebClientId?: string }
    | undefined;
  return (extra?.googleAndroidClientId || extra?.googleWebClientId || '').trim();
}

export async function saveGoogleClientIdOverride(clientId: string): Promise<void> {
  const clean = clientId.trim();
  if (!clean) {
    await SecureStore.deleteItemAsync(CLIENT_ID_OVERRIDE_KEY);
    return;
  }
  await SecureStore.setItemAsync(CLIENT_ID_OVERRIDE_KEY, clean, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function getStoredGoogleSession(): Promise<GoogleDriveSession | null> {
  const raw = await SecureStore.getItemAsync(TOKEN_STORE_KEY).catch(() => null);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as GoogleDriveSession;
  } catch {
    return null;
  }
}

async function saveGoogleSession(session: GoogleDriveSession): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_STORE_KEY, JSON.stringify(session), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  const clientId = await getConfiguredGoogleClientId();
  await syncDriveCredsToNative({
    clientId,
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    expiresAt: session.expiresAt,
  });
}

export async function disconnectGoogleDrive(): Promise<void> {
  const existing = await getStoredGoogleSession();
  if (existing?.accessToken) {
    fetch(
      `${GOOGLE_DISCOVERY.revocationEndpoint}?token=${encodeURIComponent(existing.accessToken)}`,
      { method: 'POST' },
    ).catch(() => {});
  }
  await SecureStore.deleteItemAsync(TOKEN_STORE_KEY);
  await clearNativeDriveCreds();
}

export async function getValidAccessToken(): Promise<GoogleDriveSession> {
  const session = await getStoredGoogleSession();
  if (!session) {
    throw new AppUserError('Connect your Google account before backing up to Drive.', {
      title: 'Google Drive Not Connected',
      category: 'network',
    });
  }
  if (Date.now() < session.expiresAt - 60_000) {
    return session;
  }
  const clientId = await getConfiguredGoogleClientId();
  if (!session.refreshToken || !clientId) {
    throw new AppUserError('Your Google Drive session expired. Please sign in again.', {
      title: 'Session Expired',
      category: 'network',
    });
  }
  const refreshed = await AuthSession.refreshAsync(
    {
      clientId,
      refreshToken: session.refreshToken,
    },
    GOOGLE_DISCOVERY,
  );
  const next: GoogleDriveSession = {
    accessToken: refreshed.accessToken,
    refreshToken: refreshed.refreshToken ?? session.refreshToken,
    expiresAt: Date.now() + (refreshed.expiresIn ?? 3600) * 1000,
    email: session.email,
  };
  await saveGoogleSession(next);
  return next;
}

export function buildGoogleRedirectUri(clientId: string): string {
  const clean = clientId.trim();
  const suffix = '.apps.googleusercontent.com';
  if (clean.endsWith(suffix)) {
    const prefix = clean.slice(0, -suffix.length);
    return `com.googleusercontent.apps.${prefix}:/oauth2redirect`;
  }
  return AuthSession.makeRedirectUri({
    scheme: 'myspace',
    path: 'oauth2redirect',
  });
}

export async function connectGoogleDriveAccount(): Promise<GoogleDriveSession> {
  const clientId = await getConfiguredGoogleClientId();
  if (!clientId) {
    throw new AppUserError(
      'Google Account App Folder sign-in needs an Android Google sign-in key. You can save and restore backups directly to your Google Drive right now using Save to Google Drive.',
      { title: 'Use Direct Google Drive Save', category: 'network' },
    );
  }

  const redirectUri = buildGoogleRedirectUri(clientId);

  const request = new AuthSession.AuthRequest({
    clientId,
    scopes: SCOPES,
    redirectUri,
    usePKCE: true,
    responseType: AuthSession.ResponseType.Code,
  });

  const authResult = await request.promptAsync(GOOGLE_DISCOVERY);
  if (authResult.type !== 'success' || !authResult.params?.code) {
    if (authResult.type === 'cancel' || authResult.type === 'dismiss') {
      throw new AppUserError('Google sign-in was cancelled.', {
        title: 'Sign-In Cancelled',
        category: 'network',
      });
    }
    throw new AppUserError('Could not complete Google sign-in. Please try again.', {
      title: 'Sign-In Failed',
      category: 'network',
      retryable: true,
    });
  }

  const tokenResp = await AuthSession.exchangeCodeAsync(
    {
      clientId,
      code: authResult.params.code,
      redirectUri,
      extraParams: request.codeVerifier ? { code_verifier: request.codeVerifier } : undefined,
    },
    GOOGLE_DISCOVERY,
  );

  let email = 'Connected Google Account';
  try {
    const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenResp.accessToken}` },
    });
    if (profileRes.ok) {
      const profile = (await profileRes.json()) as { email?: string };
      if (profile.email) email = profile.email;
    }
  } catch {
    // Email lookup optional
  }

  const session: GoogleDriveSession = {
    accessToken: tokenResp.accessToken,
    refreshToken: tokenResp.refreshToken,
    expiresAt: Date.now() + (tokenResp.expiresIn ?? 3600) * 1000,
    email,
  };
  await saveGoogleSession(session);
  return session;
}

export async function uploadBackupToGoogleDrive(options?: {
  passphrase?: string;
  onProgress?: (pct: number, label: string) => void;
}): Promise<{ fileId: string; name: string; sizeBytes: number }> {
  const session = await getValidAccessToken();
  const { bytes, manifest } = await buildBackupZipBytes(options);
  options?.onProgress?.(0.9, 'Uploading encrypted ZIP to Google Drive…');

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fileName = `myspace_backup_${stamp}.zip`;
  const boundary = `myspace_boundary_${Date.now()}`;
  const metadataJson = JSON.stringify({
    name: fileName,
    parents: ['appDataFolder'],
    mimeType: 'application/zip',
    description: `MySpace backup (${manifest.counts.notes} notes, ${manifest.counts.vaultEntries} vault)`,
  });

  const head = new TextEncoder().encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataJson}\r\n--${boundary}\r\nContent-Type: application/zip\r\n\r\n`,
  );
  const tail = new TextEncoder().encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: body as unknown as BodyInit,
    },
  );

  if (!res.ok) {
    logSafeDevError('gdriveUpload', await res.text().catch(() => res.status));
    throw new AppUserError('Could not upload backup to Google Drive. Please check your connection or reconnect.', {
      title: 'Google Drive Upload Failed',
      category: 'network',
      retryable: true,
    });
  }

  const json = (await res.json()) as { id: string; name?: string };
  options?.onProgress?.(1, 'Uploaded to Google Drive');
  return {
    fileId: json.id,
    name: json.name ?? fileName,
    sizeBytes: bytes.byteLength,
  };
}

export async function listGoogleDriveBackups(): Promise<DriveBackupFileItem[]> {
  const session = await getValidAccessToken();
  const url =
    'https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&orderBy=modifiedTime%20desc&fields=files(id,name,size,modifiedTime)&pageSize=20';
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${session.accessToken}` },
  });
  if (!res.ok) {
    throw new AppUserError('Unable to list Google Drive backups right now.', {
      title: 'Google Drive Error',
      category: 'network',
      retryable: true,
    });
  }
  const data = (await res.json()) as {
    files?: Array<{ id: string; name: string; size?: string; modifiedTime: string }>;
  };
  return (data.files ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    sizeBytes: Number(f.size ?? 0),
    modifiedTime: f.modifiedTime,
  }));
}

export async function restoreBackupFromGoogleDrive(params: {
  fileId: string;
  strategy?: ConflictStrategy;
  passphrase?: string;
}): Promise<{ importedNotes: number; importedTotal: number }> {
  const session = await getValidAccessToken();
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(params.fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    },
  );
  if (!res.ok) {
    throw new AppUserError('Could not download backup from Google Drive.', {
      title: 'Download Failed',
      category: 'network',
      retryable: true,
    });
  }
  const buf = await res.arrayBuffer();
  return restoreBackupFromBytes({
    bytes: new Uint8Array(buf),
    strategy: params.strategy ?? 'skip',
    passphrase: params.passphrase,
  });
}
