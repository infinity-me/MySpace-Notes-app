import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, AppStateStatus } from 'react-native';
import {
  applyScreenPrivacyProtection,
  authenticateWithBiometricsDetailed,
  BiometricCapability,
  clearCachedMasterKey,
  getBiometricCapability,
  getOrCreateMasterKey,
  hasPinConfigured,
  setMasterPin,
  verifyMasterPin,
} from './keyManager';
import { useTheme } from '../theme/ThemeContext';

type AuthResolver = (unlocked: boolean) => void;

export interface AuthPromptRequest {
  reason: string;
  mode: 'unlock' | 'setup_pin';
  initialNotice?: string;
}

interface SecurityContextValue {
  isPrivateUnlocked: boolean;
  hasPin: boolean;
  biometricCap: BiometricCapability;
  masterKey: Uint8Array | null;
  authPrompt: AuthPromptRequest | null;
  requestAuthentication: (reason: string) => Promise<boolean>;
  requestFreshAuthentication: (reason: string) => Promise<boolean>;
  openPinSetup: (requireAuthFirst?: boolean) => Promise<boolean>;
  submitPin: (pin: string) => Promise<boolean>;
  triggerBiometricUnlock: () => Promise<{ ok: boolean; error?: string }>;
  unlockWithExistingPinVerified: () => Promise<void>;
  cancelAuthPrompt: () => void;
  lockPrivateSpace: () => void;
  touchActivity: () => void;
  refreshSecurityState: () => Promise<void>;
}

const SecurityContext = createContext<SecurityContextValue | null>(null);

export function SecurityProvider({ children }: { children: React.ReactNode }) {
  const { settings } = useTheme();
  const [isPrivateUnlocked, setIsPrivateUnlocked] = useState(false);
  const [hasPin, setHasPin] = useState(false);
  const [biometricCap, setBiometricCap] = useState<BiometricCapability>({
    available: false,
    enrolled: false,
    method: 'none',
    types: [],
    label: 'Biometrics',
  });
  const [masterKey, setMasterKey] = useState<Uint8Array | null>(null);
  const [authPrompt, setAuthPrompt] = useState<AuthPromptRequest | null>(null);

  const resolverRef = useRef<AuthResolver | null>(null);
  const autoLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backgroundAtRef = useRef<number | null>(null);

  const refreshSecurityState = useCallback(async () => {
    const [pinOk, bio] = await Promise.all([
      hasPinConfigured(),
      getBiometricCapability(),
    ]);
    setHasPin(pinOk);
    setBiometricCap(bio);
  }, []);

  useEffect(() => {
    refreshSecurityState();
  }, [refreshSecurityState]);

  const lockPrivateSpace = useCallback(() => {
    setIsPrivateUnlocked(false);
    setMasterKey(null);
    clearCachedMasterKey();
    if (autoLockTimerRef.current) {
      clearTimeout(autoLockTimerRef.current);
      autoLockTimerRef.current = null;
    }
  }, []);

  const scheduleAutoLock = useCallback(() => {
    if (autoLockTimerRef.current) {
      clearTimeout(autoLockTimerRef.current);
      autoLockTimerRef.current = null;
    }
    if (!isPrivateUnlocked || settings.autoLockTimeoutSec <= 0) return;
    autoLockTimerRef.current = setTimeout(() => {
      lockPrivateSpace();
    }, settings.autoLockTimeoutSec * 1000);
  }, [isPrivateUnlocked, settings.autoLockTimeoutSec, lockPrivateSpace]);

  const touchActivity = useCallback(() => {
    if (isPrivateUnlocked) {
      scheduleAutoLock();
    }
  }, [isPrivateUnlocked, scheduleAutoLock]);

  useEffect(() => {
    scheduleAutoLock();
  }, [scheduleAutoLock]);

  // Apply Android FLAG_SECURE / iOS App Switcher Blur when Privacy Mode or Private Space is active
  useEffect(() => {
    const shouldProtect = settings.privacyModeHideSwitcher || isPrivateUnlocked;
    applyScreenPrivacyProtection(shouldProtect);
  }, [settings.privacyModeHideSwitcher, isPrivateUnlocked]);

  // Re-lock when entering background
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'background' || nextState === 'inactive') {
        backgroundAtRef.current = Date.now();
        if (settings.relockOnBackground) {
          lockPrivateSpace();
        }
      } else if (nextState === 'active') {
        if (
          backgroundAtRef.current &&
          settings.autoLockTimeoutSec > 0 &&
          Date.now() - backgroundAtRef.current > settings.autoLockTimeoutSec * 1000
        ) {
          lockPrivateSpace();
        }
        backgroundAtRef.current = null;
        refreshSecurityState();
      }
    });
    return () => sub.remove();
  }, [settings.relockOnBackground, settings.autoLockTimeoutSec, lockPrivateSpace, refreshSecurityState]);

  const completeUnlock = useCallback(async () => {
    const key = await getOrCreateMasterKey();
    setMasterKey(key);
    setIsPrivateUnlocked(true);
    setAuthPrompt(null);
    const res = resolverRef.current;
    resolverRef.current = null;
    res?.(true);
  }, []);

  const promptGate = useCallback(
    async (reason: string, forceChallenge: boolean): Promise<boolean> => {
      if (!forceChallenge && isPrivateUnlocked && masterKey) {
        touchActivity();
        return true;
      }

      const [pinConfigured, bio] = await Promise.all([
        hasPinConfigured(),
        getBiometricCapability(),
      ]);
      setHasPin(pinConfigured);
      setBiometricCap(bio);

      let initialNotice: string | undefined;
      if (pinConfigured && settings.biometricEnabled && bio.available && bio.enrolled) {
        const bioRes = await authenticateWithBiometricsDetailed(reason);
        if (bioRes.success) {
          await completeUnlock();
          return true;
        }
        initialNotice = bioRes.errorMessage;
      }

      return new Promise<boolean>((resolve) => {
        if (resolverRef.current) {
          resolverRef.current(false);
        }
        resolverRef.current = resolve;
        setAuthPrompt({
          reason,
          mode: pinConfigured ? 'unlock' : 'setup_pin',
          initialNotice,
        });
      });
    },
    [
      isPrivateUnlocked,
      masterKey,
      touchActivity,
      settings.biometricEnabled,
      completeUnlock,
    ],
  );

  const requestAuthentication = useCallback(
    async (reason: string): Promise<boolean> => promptGate(reason, false),
    [promptGate],
  );

  const requestFreshAuthentication = useCallback(
    async (reason: string): Promise<boolean> => promptGate(reason, true),
    [promptGate],
  );

  const openPinSetup = useCallback(
    async (requireAuthFirst = true): Promise<boolean> => {
      const pinExists = await hasPinConfigured();
      if (pinExists && requireAuthFirst) {
        const verified = await requestFreshAuthentication(
          'Verify current PIN or fingerprint before changing Security PIN',
        );
        if (!verified) return false;
      }
      return new Promise<boolean>((resolve) => {
        if (resolverRef.current) {
          resolverRef.current(false);
        }
        resolverRef.current = resolve;
        setAuthPrompt({
          reason: pinExists
            ? 'Enter a new 4-digit MySpace Security PIN'
            : 'Create a 4-digit Security PIN for your Vault & Private Spaces',
          mode: 'setup_pin',
        });
      });
    },
    [requestFreshAuthentication],
  );

  const submitPin = useCallback(
    async (pin: string): Promise<boolean> => {
      if (!authPrompt) return false;
      if (authPrompt.mode === 'setup_pin') {
        await setMasterPin(pin);
        setHasPin(true);
        await completeUnlock();
        return true;
      }
      const valid = await verifyMasterPin(pin);
      if (valid) {
        await completeUnlock();
        return true;
      }
      return false;
    },
    [authPrompt, completeUnlock],
  );

  const triggerBiometricUnlock = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    const reason = authPrompt?.reason ?? 'Authenticate in MySpace';
    const res = await authenticateWithBiometricsDetailed(reason);
    if (res.success) {
      await completeUnlock();
      return { ok: true };
    }
    return { ok: false, error: res.errorMessage };
  }, [authPrompt, completeUnlock]);

  const unlockWithExistingPinVerified = useCallback(async () => {
    await refreshSecurityState();
    await completeUnlock();
  }, [refreshSecurityState, completeUnlock]);

  const cancelAuthPrompt = useCallback(() => {
    setAuthPrompt(null);
    const res = resolverRef.current;
    resolverRef.current = null;
    res?.(false);
  }, []);

  const value = useMemo(
    () => ({
      isPrivateUnlocked,
      hasPin,
      biometricCap,
      masterKey,
      authPrompt,
      requestAuthentication,
      requestFreshAuthentication,
      openPinSetup,
      submitPin,
      triggerBiometricUnlock,
      unlockWithExistingPinVerified,
      cancelAuthPrompt,
      lockPrivateSpace,
      touchActivity,
      refreshSecurityState,
    }),
    [
      isPrivateUnlocked,
      hasPin,
      biometricCap,
      masterKey,
      authPrompt,
      requestAuthentication,
      requestFreshAuthentication,
      openPinSetup,
      submitPin,
      triggerBiometricUnlock,
      unlockWithExistingPinVerified,
      cancelAuthPrompt,
      lockPrivateSpace,
      touchActivity,
      refreshSecurityState,
    ],
  );

  return (
    <SecurityContext.Provider value={value}>{children}</SecurityContext.Provider>
  );
}

export function useSecurity(): SecurityContextValue {
  const ctx = useContext(SecurityContext);
  if (!ctx) throw new Error('useSecurity must be used within SecurityProvider');
  return ctx;
}
