import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Delete, Fingerprint, Lock, ScanFace, ShieldCheck, X } from 'lucide-react-native';
import { useSecurity } from '../../security/SecurityContext';
import { useTheme } from '../../theme/ThemeContext';
import { triggerHapticError } from '../../utils/haptics';
import { MorphSurface } from './MorphSurface';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bio', '0', 'del'];

export function AuthGateModal() {
  const { tokens, settings } = useTheme();
  const {
    authPrompt,
    biometricCap,
    submitPin,
    triggerBiometricUnlock,
    cancelAuthPrompt,
  } = useSecurity();

  const [pin, setPin] = useState('');
  const [confirmFirstPin, setConfirmFirstPin] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setPin('');
    setConfirmFirstPin(null);
    setError(authPrompt?.initialNotice ?? '');
    setBusy(false);
  }, [authPrompt]);

  if (!authPrompt) return null;

  const isSetup = authPrompt.mode === 'setup_pin';
  const canUseBio =
    !isSetup && settings.biometricEnabled && biometricCap.available && biometricCap.enrolled;
  const targetLen = 4;

  const handleDigit = async (digit: string) => {
    if (busy) return;
    setError('');
    const next = pin + digit;
    setPin(next);

    if (next.length >= targetLen) {
      if (isSetup) {
        if (!confirmFirstPin) {
          setConfirmFirstPin(next);
          setPin('');
          return;
        }
        if (next !== confirmFirstPin) {
          triggerHapticError(settings.hapticsEnabled);
          setError('PINs did not match. Please try again.');
          setConfirmFirstPin(null);
          setPin('');
          return;
        }
      }
      setBusy(true);
      try {
        const ok = await submitPin(next);
        if (!ok) {
          triggerHapticError(settings.hapticsEnabled);
          setError('Incorrect PIN. Please try again.');
          setPin('');
        }
      } catch {
        setError('Could not verify PIN right now. Please try again.');
        setPin('');
      } finally {
        setBusy(false);
      }
    }
  };

  const handleBioPress = async () => {
    if (busy || !canUseBio) return;
    setError('');
    const res = await triggerBiometricUnlock();
    if (!res.ok && res.error) {
      setError(res.error);
    }
  };

  const handleKeyPress = async (k: string) => {
    if (busy) return;
    if (k === 'del') {
      setPin((p) => p.slice(0, -1));
      setError('');
      return;
    }
    if (k === 'bio') {
      await handleBioPress();
      return;
    }
    await handleDigit(k);
  };

  const titleText = isSetup
    ? confirmFirstPin
      ? 'Confirm Security PIN'
      : 'Create 4-Digit PIN'
    : 'Security Verification';

  return (
    <Modal visible transparent animationType="fade" onRequestClose={cancelAuthPrompt}>
      <View style={styles.backdrop}>
        <MorphSurface variant="elevated" style={styles.card}>
          <View style={styles.topRow}>
            <View style={[styles.iconBadge, { backgroundColor: tokens.accentSoft }]}>
              <Lock size={18} color={tokens.accent} />
            </View>
            <Pressable onPress={cancelAuthPrompt} hitSlop={12}>
              <X size={20} color={tokens.textMuted} />
            </Pressable>
          </View>

          <Text style={[styles.title, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
            {titleText}
          </Text>
          <Text style={[styles.reason, { color: tokens.textSecondary, fontFamily: tokens.fontFamily }]}>
            {authPrompt.reason}
          </Text>

          {busy ? (
            <View style={styles.busyWrap}>
              <ActivityIndicator color={tokens.accent} size="small" />
              <Text style={{ color: tokens.textSecondary, fontSize: 12.5, fontWeight: '600' }}>
                {isSetup ? 'Securing Vault PIN…' : 'Verifying PIN…'}
              </Text>
            </View>
          ) : (
            <View style={styles.dotsRow}>
              {[0, 1, 2, 3].map((idx) => {
                const filled = idx < pin.length;
                return (
                  <View
                    key={idx}
                    style={[
                      styles.dot,
                      {
                        backgroundColor: filled ? tokens.accent : 'transparent',
                        borderColor: filled ? tokens.accent : tokens.border,
                      },
                    ]}
                  />
                );
              })}
            </View>
          )}

          {!!error && (
            <Text style={[styles.errorText, { color: tokens.danger }]}>{error}</Text>
          )}

          {canUseBio && !busy && (
            <Pressable
              onPress={handleBioPress}
              style={[styles.bioBannerBtn, { backgroundColor: tokens.accentSoft }]}
            >
              {biometricCap.method === 'face' ? (
                <ScanFace size={17} color={tokens.accent} />
              ) : biometricCap.method === 'biometric' ? (
                <ShieldCheck size={17} color={tokens.accent} />
              ) : (
                <Fingerprint size={17} color={tokens.accent} />
              )}
              <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 12.5 }}>
                {biometricCap.label}
              </Text>
            </Pressable>
          )}

          <View style={styles.keypad}>
            {KEYS.map((k) => {
              const showBio = k === 'bio' && canUseBio;
              if (k === 'bio' && !showBio) {
                return <View key={k} style={styles.keyCell} />;
              }
              return (
                <Pressable
                  key={k}
                  disabled={busy}
                  onPress={() => handleKeyPress(k)}
                  style={({ pressed }) => [
                    styles.keyCell,
                    {
                      backgroundColor: pressed
                        ? tokens.accentSoft
                        : tokens.surfaceInset,
                      borderRadius: tokens.radius,
                      opacity: busy ? 0.55 : 1,
                    },
                  ]}
                >
                  {k === 'del' ? (
                    <Delete size={20} color={tokens.textSecondary} />
                  ) : k === 'bio' ? (
                    biometricCap.method === 'face' ? (
                      <ScanFace size={24} color={tokens.accent} />
                    ) : biometricCap.method === 'biometric' ? (
                      <ShieldCheck size={24} color={tokens.accent} />
                    ) : (
                      <Fingerprint size={24} color={tokens.accent} />
                    )
                  ) : (
                    <Text
                      style={[
                        styles.keyText,
                        { color: tokens.text, fontFamily: tokens.fontFamily },
                      ]}
                    >
                      {k}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>
        </MorphSurface>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,20,0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 360,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 4,
  },
  reason: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 16,
  },
  busyWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 14,
    height: 22,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
    marginBottom: 14,
  },
  dot: {
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 1.5,
  },
  errorText: {
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 10,
  },
  bioBannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 9,
    borderRadius: 11,
    marginBottom: 8,
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
    marginTop: 4,
  },
  keyCell: {
    width: '31%',
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: {
    fontSize: 21,
    fontWeight: '600',
  },
});
