import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Clipboard from 'expo-clipboard';
import * as ScreenCapture from 'expo-screen-capture';
import { NativeModules, Platform } from 'react-native';
import {
  base64ToBytes,
  derivePinVerifier,
  generateMasterKeyBase64,
  PinDigestRecord,
  verifyPinDigest,
} from './crypto';

const MASTER_KEY_STORE = 'vellum_master_dek_v1';
const PIN_RECORD_STORE = 'vellum_pin_verifier_v1';

let cachedMasterKey: Uint8Array | null = null;
let cachedPinRecordJson: string | null = null;
let clipboardTimer: ReturnType<typeof setTimeout> | null = null;

export async function getOrCreateMasterKey(): Promise<Uint8Array> {
  if (cachedMasterKey) return cachedMasterKey;
  let b64 = await SecureStore.getItemAsync(MASTER_KEY_STORE, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  if (!b64) {
    b64 = generateMasterKeyBase64();
    await SecureStore.setItemAsync(MASTER_KEY_STORE, b64, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  }
  cachedMasterKey = base64ToBytes(b64);
  return cachedMasterKey;
}

export function clearCachedMasterKey(): void {
  if (cachedMasterKey) {
    cachedMasterKey.fill(0);
    cachedMasterKey = null;
  }
}

export async function hasPinConfigured(): Promise<boolean> {
  if (cachedPinRecordJson) return true;
  const raw = await SecureStore.getItemAsync(PIN_RECORD_STORE);
  cachedPinRecordJson = raw ?? null;
  return Boolean(raw);
}

export async function setMasterPin(pin: string): Promise<void> {
  if (pin.length < 4) {
    throw new Error('PIN must be at least 4 digits');
  }
  const record = await derivePinVerifier(pin);
  const serialized = JSON.stringify(record);
  await SecureStore.setItemAsync(PIN_RECORD_STORE, serialized, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  cachedPinRecordJson = serialized;
}

export async function verifyMasterPin(pin: string): Promise<boolean> {
  const raw = cachedPinRecordJson ?? (await SecureStore.getItemAsync(PIN_RECORD_STORE));
  if (!raw) return false;
  cachedPinRecordJson = raw;
  try {
    const record = JSON.parse(raw) as PinDigestRecord;
    return await verifyPinDigest(pin, record);
  } catch {
    return false;
  }
}

export async function removeMasterPin(): Promise<void> {
  cachedPinRecordJson = null;
  await SecureStore.deleteItemAsync(PIN_RECORD_STORE);
}

export type BiometricMethod = 'fingerprint' | 'face' | 'biometric' | 'none';

export interface BiometricCapability {
  available: boolean;
  enrolled: boolean;
  method: BiometricMethod;
  types: LocalAuthentication.AuthenticationType[];
  label: string;
}

export interface NativeBiometricSnapshot {
  available: boolean;
  enrolled: boolean;
  hasFingerprintHardware?: boolean;
  fingerprintEnrolled?: boolean;
  hasFaceHardware?: boolean;
  hasIrisHardware?: boolean;
  strongEnrolled?: boolean;
  weakEnrolled?: boolean;
  method?: BiometricMethod;
  label?: string;
}

export function resolveBiometricCapabilityFromTypes(params: {
  available: boolean;
  enrolled: boolean;
  types: LocalAuthentication.AuthenticationType[];
  platformOs?: string;
}): BiometricCapability {
  const { available, enrolled, types, platformOs = Platform?.OS ?? 'android' } = params;
  if (!available || !enrolled) {
    return { available, enrolled, method: 'none', types, label: 'Biometrics' };
  }
  const hasFace = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
  const hasFp = types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT);
  const hasIris = types.includes(LocalAuthentication.AuthenticationType.IRIS);

  if (platformOs === 'ios') {
    if (hasFace && !hasFp) {
      return { available, enrolled, method: 'face', types, label: 'Face Unlock' };
    }
    if (hasFp && !hasFace) {
      return { available, enrolled, method: 'fingerprint', types, label: 'Fingerprint Unlock' };
    }
  }

  if (hasFp && (hasFace || hasIris)) {
    return { available, enrolled, method: 'biometric', types, label: 'Biometric Unlock' };
  }
  if (hasFp) {
    return { available, enrolled, method: 'fingerprint', types, label: 'Fingerprint Unlock' };
  }
  if (hasFace) {
    return { available, enrolled, method: 'face', types, label: 'Face Unlock' };
  }
  return { available, enrolled, method: 'biometric', types, label: 'Biometric Unlock' };
}

interface MySpaceBiometricDeviceNative {
  detectBiometrics?: () => Promise<NativeBiometricSnapshot>;
}

export async function getBiometricCapability(): Promise<BiometricCapability> {
  try {
    if (Platform?.OS === 'android') {
      const nativeBio = (
        NativeModules as { MySpaceBiometricDevice?: MySpaceBiometricDeviceNative } | undefined
      )?.MySpaceBiometricDevice;
      if (nativeBio?.detectBiometrics) {
        const snap = await nativeBio.detectBiometrics();
        const method: BiometricMethod = snap.method ?? 'none';
        const types: LocalAuthentication.AuthenticationType[] = [];
        if (snap.fingerprintEnrolled || snap.hasFingerprintHardware) {
          types.push(LocalAuthentication.AuthenticationType.FINGERPRINT);
        }
        if (method === 'face' || method === 'biometric') {
          types.push(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
        }
        if (snap.hasIrisHardware) {
          types.push(LocalAuthentication.AuthenticationType.IRIS);
        }
        const label =
          snap.label ||
          (method === 'fingerprint'
            ? 'Fingerprint Unlock'
            : method === 'face'
              ? 'Face Unlock'
              : method === 'biometric'
                ? 'Biometric Unlock'
                : 'Biometrics');
        return {
          available: Boolean(snap.available),
          enrolled: Boolean(snap.enrolled),
          method,
          types,
          label,
        };
      }
    }

    const [hasHardware, isEnrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    return resolveBiometricCapabilityFromTypes({
      available: hasHardware,
      enrolled: isEnrolled,
      types,
    });
  } catch {
    return { available: false, enrolled: false, method: 'none', types: [], label: 'Biometrics' };
  }
}

export interface BiometricAuthResult {
  success: boolean;
  cancelled?: boolean;
  errorMessage?: string;
}

export async function authenticateWithBiometricsDetailed(
  promptMessage = 'Verify your identity in MySpace',
): Promise<BiometricAuthResult> {
  try {
    const cap = await getBiometricCapability();
    if (!cap.available) {
      return {
        success: false,
        errorMessage: 'Biometric hardware is unavailable on this device. Enter your PIN instead.',
      };
    }
    if (!cap.enrolled) {
      return {
        success: false,
        errorMessage: 'No fingerprint or face unlock is enrolled in Android Settings. Use your PIN.',
      };
    }
    const res = await LocalAuthentication.authenticateAsync({
      promptMessage,
      fallbackLabel: 'Use PIN',
      cancelLabel: 'Use App PIN',
      disableDeviceFallback: true,
      biometricsSecurityLevel: cap.method === 'fingerprint' ? 'strong' : 'weak',
    });
    if (res.success) {
      return { success: true };
    }
    const errCode = (res as { error?: string }).error ?? '';
    if (errCode === 'user_cancel' || errCode === 'app_cancel' || errCode === 'system_cancel') {
      return {
        success: false,
        cancelled: true,
        errorMessage: `${cap.label} cancelled. Enter your MySpace PIN to continue.`,
      };
    }
    if (errCode === 'lockout' || errCode === 'lockout_permanent') {
      return {
        success: false,
        errorMessage: 'Too many biometric attempts. Unlock using your PIN instead.',
      };
    }
    return {
      success: false,
      errorMessage: 'Biometric verification did not match. Try again or enter your PIN.',
    };
  } catch {
    return {
      success: false,
      errorMessage: 'Biometrics unavailable right now. Use your PIN instead.',
    };
  }
}

export async function authenticateWithBiometrics(
  promptMessage = 'Verify your identity in MySpace',
): Promise<boolean> {
  const res = await authenticateWithBiometricsDetailed(promptMessage);
  return res.success;
}

export async function copySensitiveToClipboard(
  secret: string,
  clearAfterSeconds = 30,
): Promise<void> {
  await Clipboard.setStringAsync(secret);
  if (clipboardTimer) {
    clearTimeout(clipboardTimer);
    clipboardTimer = null;
  }
  if (clearAfterSeconds > 0) {
    clipboardTimer = setTimeout(async () => {
      try {
        const current = await Clipboard.getStringAsync();
        if (current === secret) {
          await Clipboard.setStringAsync('');
        }
      } catch {
        // Ignore background clipboard restriction errors
      }
      clipboardTimer = null;
    }, clearAfterSeconds * 1000);
  }
}

export async function applyScreenPrivacyProtection(enabled: boolean): Promise<void> {
  try {
    if (enabled) {
      await ScreenCapture.preventScreenCaptureAsync('vellum-privacy');
      await ScreenCapture.enableAppSwitcherProtectionAsync?.(0.95);
    } else {
      await ScreenCapture.allowScreenCaptureAsync('vellum-privacy');
      await ScreenCapture.disableAppSwitcherProtectionAsync?.();
    }
  } catch {
    // Gracefully ignore on unsupported environments
  }
}
