import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  Folder,
  FolderOpen,
  Heart,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ScanFace,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  X,
} from 'lucide-react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeContext';
import { useSecurity } from '../security/SecurityContext';
import { VaultCategory, VaultCustomField, VaultEntry } from '../types/models';
import { deleteVaultEntry, listVaultEntries, saveVaultEntry } from '../db/vaultRepo';
import { generateSecurePassword } from '../security/crypto';
import {
  authenticateWithBiometricsDetailed,
  copySensitiveToClipboard,
  setMasterPin,
} from '../security/keyManager';
import {
  consumePendingAutofillSaves,
  isAutofillServiceEnabled,
  isAutofillSupported,
  openSystemAutofillSettings,
  syncUnlockedVaultToAutofill,
} from '../services/autofillBridge';
import { triggerHapticError, triggerHapticSuccess } from '../utils/haptics';
import {
  deriveAutoCredentialTitle,
  getVaultEntrySubtitle,
  groupVaultEntries,
  validateCredentialInput,
} from '../utils/vaultHelpers';
import { mapAppError } from '../utils/errors';
import { createId } from '../utils/id';
import { MorphSurface } from '../components/common/MorphSurface';
import { MorphButton } from '../components/common/MorphButton';
import { EmptyState } from '../components/common/EmptyState';

const VAULT_CATEGORIES: Array<{ key: VaultCategory; label: string; color: string }> = [
  { key: 'websites', label: 'Websites', color: '#6D68B5' },
  { key: 'apps', label: 'Apps', color: '#4F5D95' },
  { key: 'email', label: 'Email', color: '#3E8473' },
  { key: 'wifi', label: 'Wi-Fi', color: '#4A7B9D' },
  { key: 'pins', label: 'PINs', color: '#B68536' },
  { key: 'ids', label: 'Personal IDs', color: '#A85C6F' },
  { key: 'memberships', label: 'Memberships', color: '#5A7D5B' },
  { key: 'recovery', label: 'Recovery', color: '#C25464' },
  { key: 'secure_notes', label: 'Secure Notes', color: '#8C6D9B' },
  { key: 'custom', label: 'Custom', color: '#6E7781' },
];

export function VaultScreen() {
  const { tokens, settings, updateSettings } = useTheme();
  const {
    isPrivateUnlocked,
    hasPin,
    biometricCap,
    masterKey,
    requestAuthentication,
    unlockWithExistingPinVerified,
    lockPrivateSpace,
    touchActivity,
  } = useSecurity();

  const [setupStep, setSetupStep] = useState<'intro' | 'create_pin' | 'confirm_pin' | 'bio_opt' | 'success'>('intro');
  const [setupPin, setSetupPin] = useState('');
  const [setupConfirmPin, setSetupConfirmPin] = useState('');
  const [setupError, setSetupError] = useState('');
  const [setupBusy, setSetupBusy] = useState(false);

  const [entries, setEntries] = useState<VaultEntry[]>([]);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<VaultCategory | 'all' | 'fav'>('all');
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [clipboardBanner, setClipboardBanner] = useState('');
  const [editing, setEditing] = useState<
    (Omit<VaultEntry, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) | null
  >(null);
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [formError, setFormError] = useState('');
  const [showFormPassword, setShowFormPassword] = useState(true);
  const [autofillSupported, setAutofillSupported] = useState(false);
  const [autofillEnabled, setAutofillEnabled] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [genOpen, setGenOpen] = useState(false);
  const [genLen, setGenLen] = useState(18);
  const [genOpts, setGenOpts] = useState({
    uppercase: true,
    lowercase: true,
    digits: true,
    symbols: true,
    excludeAmbiguous: false,
  });

  const refreshAutofillStatus = useCallback(async () => {
    const [sup, en] = await Promise.all([isAutofillSupported(), isAutofillServiceEnabled()]);
    setAutofillSupported(sup);
    setAutofillEnabled(en);
  }, []);

  const loadVault = useCallback(async () => {
    await refreshAutofillStatus();
    if (!isPrivateUnlocked || !masterKey) {
      setEntries([]);
      return;
    }
    const importedCount = await consumePendingAutofillSaves(masterKey);
    const loaded = await listVaultEntries(masterKey);
    setEntries(loaded);
    syncUnlockedVaultToAutofill(loaded).catch(() => {});
    if (importedCount > 0) {
      setClipboardBanner(`Added ${importedCount} saved login${importedCount > 1 ? 's' : ''} from Android Autofill`);
      setTimeout(() => setClipboardBanner(''), 4000);
    }
  }, [isPrivateUnlocked, masterKey, refreshAutofillStatus]);

  useEffect(() => {
    loadVault();
  }, [loadVault]);

  useFocusEffect(
    useCallback(() => {
      loadVault();
    }, [loadVault]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && isPrivateUnlocked && masterKey) {
        loadVault();
      }
    });
    return () => sub.remove();
  }, [isPrivateUnlocked, masterKey, loadVault]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (catFilter === 'fav' && !e.isFavourite) return false;
      if (catFilter !== 'all' && catFilter !== 'fav' && e.category !== catFilter) return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.username.toLowerCase().includes(q) ||
        e.url.toLowerCase().includes(q) ||
        (e.appName ?? '').toLowerCase().includes(q) ||
        (e.appPackage ?? '').toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q)
      );
    });
  }, [entries, search, catFilter]);

  const displayItems = useMemo(() => groupVaultEntries(filtered), [filtered]);

  const toggleFolderExpanded = (key: string) => {
    touchActivity();
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleCopy = async (secret: string, label: string) => {
    touchActivity();
    await copySensitiveToClipboard(secret, 30);
    triggerHapticSuccess(settings.hapticsEnabled);
    setClipboardBanner(`${label} copied — clipboard auto-clears in 30s`);
    setTimeout(() => setClipboardBanner(''), 3500);
  };

  const openNewEntry = (defaultCategory: VaultCategory = 'websites') => {
    touchActivity();
    const catMeta = VAULT_CATEGORIES.find((c) => c.key === defaultCategory) ?? VAULT_CATEGORIES[0];
    setShowMoreDetails(false);
    setFormError('');
    setGenOpen(false);
    setShowFormPassword(true);
    setEditing({
      title: '',
      category: defaultCategory,
      username: '',
      password: '',
      url: '',
      pinCode: '',
      recoveryInfo: '',
      notes: '',
      customFields: [],
      iconName: 'key-round',
      colorHex: catMeta.color,
      isFavourite: false,
    });
  };

  const openExistingEntry = (entry: VaultEntry) => {
    touchActivity();
    setShowMoreDetails(false);
    setFormError('');
    setGenOpen(false);
    setShowFormPassword(false);
    setEditing(entry);
  };

  const trackRecentVaultId = (id: string) => {
    const prev = settings.recentVaultIds ?? [];
    const next = [id, ...prev.filter((x) => x !== id)].slice(0, 6);
    updateSettings({ recentVaultIds: next }).catch(() => {});
  };

  const handleSaveEntry = async () => {
    if (!editing || !masterKey) return;
    const isNonPasswordCategory =
      editing.category === 'pins' ||
      editing.category === 'recovery' ||
      editing.category === 'secure_notes';
    if (!isNonPasswordCategory) {
      const check = validateCredentialInput(editing);
      if (!check.valid) {
        triggerHapticError(settings.hapticsEnabled);
        setFormError(check.error ?? 'Please complete required fields.');
        return;
      }
    } else if (!editing.username.trim() && !editing.password.trim() && !editing.pinCode.trim() && !editing.recoveryInfo.trim() && !editing.notes.trim()) {
      setFormError('Enter your credential details before saving.');
      return;
    }

    const finalTitle = deriveAutoCredentialTitle({
      title: editing.title,
      url: editing.url,
      appName: editing.appName,
      appPackage: editing.appPackage,
      username: editing.username,
      category: editing.category,
    });
    const saved = await saveVaultEntry({ ...editing, title: finalTitle }, masterKey);
    trackRecentVaultId(saved.id);
    setEditing(null);
    setFormError('');
    touchActivity();
    await loadVault();
  };

  // Multi-step Vault Onboarding when no Security PIN has been configured yet
  if (!hasPin) {
    const finishOnboarding = async () => {
      await unlockWithExistingPinVerified();
      setSetupStep('intro');
      setSetupPin('');
      setSetupConfirmPin('');
      setSetupError('');
    };

    const handleConfirmCreatePin = async () => {
      if (setupConfirmPin !== setupPin) {
        setSetupError('PINs do not match. Enter the exact same PIN.');
        setSetupConfirmPin('');
        return;
      }
      setSetupBusy(true);
      setSetupError('');
      try {
        await setMasterPin(setupPin);
        if (biometricCap.available && biometricCap.enrolled) {
          setSetupStep('bio_opt');
        } else {
          setSetupStep('success');
        }
      } catch (err) {
        setSetupError(mapAppError(err, 'security').message);
      } finally {
        setSetupBusy(false);
      }
    };

    return (
      <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
        <SafeAreaView style={styles.lockedContainer} edges={['top', 'bottom']}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={{ width: '100%', alignItems: 'center' }}
          >
            <MorphSurface variant="elevated" style={styles.lockCard}>
              {setupStep === 'intro' && (
                <>
                  <View style={[styles.shieldCircle, { backgroundColor: tokens.accentSoft }]}>
                    <ShieldCheck size={34} color={tokens.accent} />
                  </View>
                  <Text style={[styles.lockTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
                    MySpace Password Vault
                  </Text>
                  <Text style={[styles.lockSub, { color: tokens.textSecondary }]}>
                    Keep passwords, PINs, Wi-Fi keys, IDs and recovery codes encrypted privately on this device. Set up your Vault PIN once to get started.
                  </Text>
                  <MorphButton
                    label="Set Up Vault PIN"
                    variant="primary"
                    icon={<KeyRound size={16} color={tokens.accentOnAccent} />}
                    onPress={() => {
                      setSetupPin('');
                      setSetupConfirmPin('');
                      setSetupError('');
                      setSetupStep('create_pin');
                    }}
                    style={{ marginTop: 18, width: '100%' }}
                  />
                </>
              )}

              {setupStep === 'create_pin' && (
                <>
                  <View style={[styles.shieldCircle, { backgroundColor: tokens.accentSoft }]}>
                    <KeyRound size={30} color={tokens.accent} />
                  </View>
                  <Text style={[styles.lockTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
                    Step 1 · Create Vault PIN
                  </Text>
                  <Text style={[styles.lockSub, { color: tokens.textSecondary }]}>
                    Choose a 4 to 8 digit PIN you will remember easily.
                  </Text>
                  <TextInput
                    key="setup-create-pin"
                    value={setupPin}
                    onChangeText={(v) => {
                      setSetupError('');
                      setSetupPin(v.replace(/[^0-9]/g, '').slice(0, 8));
                    }}
                    keyboardType="number-pad"
                    secureTextEntry
                    autoFocus={false}
                    placeholder="Enter 4–8 digit PIN"
                    placeholderTextColor={tokens.textMuted}
                    style={[
                      styles.field,
                      {
                        width: '100%',
                        marginTop: 16,
                        textAlign: 'center',
                        letterSpacing: 6,
                        fontSize: 18,
                        backgroundColor: tokens.surfaceInset,
                        color: tokens.text,
                      },
                    ]}
                  />
                  {!!setupError && (
                    <Text style={{ color: tokens.danger, fontSize: 12, marginTop: 4 }}>{setupError}</Text>
                  )}
                  <MorphButton
                    label="Continue"
                    variant="primary"
                    onPress={() => {
                      if (setupPin.length < 4) {
                        setSetupError('Please enter at least 4 digits.');
                        return;
                      }
                      setSetupStep('confirm_pin');
                    }}
                    style={{ marginTop: 12, width: '100%' }}
                  />
                  <Pressable onPress={() => setSetupStep('intro')} style={{ marginTop: 10 }}>
                    <Text style={{ color: tokens.textSecondary, fontSize: 13 }}>Back</Text>
                  </Pressable>
                </>
              )}

              {setupStep === 'confirm_pin' && (
                <>
                  <View style={[styles.shieldCircle, { backgroundColor: tokens.accentSoft }]}>
                    <Lock size={30} color={tokens.accent} />
                  </View>
                  <Text style={[styles.lockTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
                    Step 2 · Confirm Vault PIN
                  </Text>
                  <Text style={[styles.lockSub, { color: tokens.textSecondary }]}>
                    Re-enter your PIN to confirm and lock your private Vault.
                  </Text>
                  <TextInput
                    key="setup-confirm-pin"
                    value={setupConfirmPin}
                    onChangeText={(v) => {
                      setSetupError('');
                      setSetupConfirmPin(v.replace(/[^0-9]/g, '').slice(0, 8));
                    }}
                    keyboardType="number-pad"
                    secureTextEntry
                    autoFocus={false}
                    placeholder="Confirm PIN"
                    placeholderTextColor={tokens.textMuted}
                    style={[
                      styles.field,
                      {
                        width: '100%',
                        marginTop: 16,
                        textAlign: 'center',
                        letterSpacing: 6,
                        fontSize: 18,
                        backgroundColor: tokens.surfaceInset,
                        color: tokens.text,
                      },
                    ]}
                  />
                  {setupBusy && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
                      <ActivityIndicator color={tokens.accent} size="small" />
                      <Text style={{ color: tokens.textSecondary, fontSize: 12.5 }}>Creating encrypted Vault…</Text>
                    </View>
                  )}
                  {!!setupError && (
                    <Text style={{ color: tokens.danger, fontSize: 12, marginTop: 6 }}>{setupError}</Text>
                  )}
                  <MorphButton
                    label={setupBusy ? 'Saving…' : 'Create Vault'}
                    variant="primary"
                    onPress={handleConfirmCreatePin}
                    style={{ marginTop: 12, width: '100%' }}
                  />
                  {!setupBusy && (
                    <Pressable onPress={() => setSetupStep('create_pin')} style={{ marginTop: 10 }}>
                      <Text style={{ color: tokens.textSecondary, fontSize: 13 }}>Change PIN</Text>
                    </Pressable>
                  )}
                </>
              )}

              {setupStep === 'bio_opt' && (
                <>
                  <View style={[styles.shieldCircle, { backgroundColor: tokens.accentSoft }]}>
                    {biometricCap.method === 'face' ? (
                      <ScanFace size={34} color={tokens.accent} />
                    ) : biometricCap.method === 'biometric' ? (
                      <ShieldCheck size={34} color={tokens.accent} />
                    ) : (
                      <Fingerprint size={34} color={tokens.accent} />
                    )}
                  </View>
                  <Text style={[styles.lockTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
                    Enable {biometricCap.label}?
                  </Text>
                  <Text style={[styles.lockSub, { color: tokens.textSecondary }]}>
                    Unlock your MySpace Vault, Locked notes, and Hidden folder quickly using {biometricCap.label}.
                  </Text>
                  {!!setupError && (
                    <Text style={{ color: tokens.danger, fontSize: 12, marginTop: 8 }}>{setupError}</Text>
                  )}
                  <MorphButton
                    label={`Enable ${biometricCap.label}`}
                    variant="primary"
                    icon={
                      biometricCap.method === 'face' ? (
                        <ScanFace size={16} color={tokens.accentOnAccent} />
                      ) : biometricCap.method === 'biometric' ? (
                        <ShieldCheck size={16} color={tokens.accentOnAccent} />
                      ) : (
                        <Fingerprint size={16} color={tokens.accentOnAccent} />
                      )
                    }
                    onPress={async () => {
                      const bio = await authenticateWithBiometricsDetailed(
                        `Confirm ${biometricCap.label} for MySpace Vault`,
                      );
                      if (bio.success) {
                        await updateSettings({ biometricEnabled: true, vaultBiometricPrompted: true });
                        setSetupStep('success');
                      } else {
                        setSetupError(bio.errorMessage ?? 'Could not enable biometrics right now.');
                      }
                    }}
                    style={{ marginTop: 16, width: '100%' }}
                  />
                  <Pressable
                    onPress={async () => {
                      await updateSettings({ biometricEnabled: false, vaultBiometricPrompted: true });
                      setSetupStep('success');
                    }}
                    style={{ marginTop: 12, padding: 6 }}
                  >
                    <Text style={{ color: tokens.textSecondary, fontSize: 13.5, fontWeight: '600' }}>
                      Skip for now (PIN only)
                    </Text>
                  </Pressable>
                </>
              )}

              {setupStep === 'success' && (
                <>
                  <View style={[styles.shieldCircle, { backgroundColor: tokens.successSoft }]}>
                    <CheckCircle2 size={36} color={tokens.success} />
                  </View>
                  <Text style={[styles.lockTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
                    Your Vault Is Ready
                  </Text>
                  <Text style={[styles.lockSub, { color: tokens.textSecondary }]}>
                    All credentials you save are locked privately before being saved on this device.
                  </Text>
                  <MorphButton
                    label="Open MySpace Vault"
                    variant="primary"
                    icon={<Unlock size={16} color={tokens.accentOnAccent} />}
                    onPress={finishOnboarding}
                    style={{ marginTop: 18, width: '100%' }}
                  />
                </>
              )}
            </MorphSurface>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </LinearGradient>
    );
  }

  if (!isPrivateUnlocked || !masterKey) {
    return (
      <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
        <SafeAreaView style={styles.lockedContainer} edges={['top']}>
          <MorphSurface variant="elevated" style={styles.lockCard}>
            <View style={[styles.shieldCircle, { backgroundColor: tokens.accentSoft }]}>
              <ShieldCheck size={34} color={tokens.accent} />
            </View>
            <Text style={[styles.lockTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
              Pass & Credentials Vault
            </Text>
            <Text style={[styles.lockSub, { color: tokens.textSecondary }]}>
              Stored privately on this device and protected by{' '}
              {biometricCap.available && biometricCap.enrolled ? `${biometricCap.label} & ` : ''}Security PIN.
            </Text>
            <MorphButton
              label="Unlock Vault"
              variant="primary"
              icon={<Unlock size={16} color={tokens.accentOnAccent} />}
              onPress={() => requestAuthentication('Authenticate to open MySpace Credentials Vault')}
              style={{ marginTop: 18, width: '100%' }}
            />
          </MorphSurface>
        </SafeAreaView>
      </LinearGradient>
    );
  }

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        <View style={styles.header}>
          <View>
            <Text style={[styles.headerTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
              Credentials Vault
            </Text>
            <Text style={{ fontSize: 12, color: tokens.textMuted }}>
              Protected on this device · {entries.length}{' '}
              {entries.length === 1 ? 'credential' : 'credentials'}
            </Text>
          </View>
          <View style={styles.headerBtns}>
            <Pressable
              onPress={() => {
                setRevealedIds(new Set());
                lockPrivateSpace();
              }}
              style={[styles.iconBtn, { backgroundColor: tokens.surface }]}
            >
              <Lock size={18} color={tokens.warning} />
            </Pressable>
            <Pressable
              onPress={() => openNewEntry()}
              style={[styles.iconBtn, { backgroundColor: tokens.accent }]}
            >
              <Plus size={18} color={tokens.accentOnAccent} />
            </Pressable>
          </View>
        </View>

        {!!clipboardBanner && (
          <View style={[styles.clipBanner, { backgroundColor: tokens.successSoft }]}>
            <Text style={{ color: tokens.success, fontSize: 12, fontWeight: '700' }}>
              {clipboardBanner}
            </Text>
          </View>
        )}

        {/* Search */}
        <View style={{ paddingHorizontal: 16, marginBottom: 10 }}>
          <MorphSurface variant="card" noPadding style={styles.searchBar}>
            <Search size={17} color={tokens.textMuted} />
            <TextInput
              value={search}
              onChangeText={(t) => {
                touchActivity();
                setSearch(t);
              }}
              placeholder="Search websites, Wi-Fi, PINs, IDs…"
              placeholderTextColor={tokens.textMuted}
              style={{ flex: 1, color: tokens.text, fontSize: 14 }}
            />
          </MorphSurface>
        </View>

        {/* Categories */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.catRow}
          style={{ maxHeight: 42, marginBottom: 8 }}
        >
          <Pressable
            onPress={() => setCatFilter('all')}
            style={[
              styles.catChip,
              { backgroundColor: catFilter === 'all' ? tokens.accent : tokens.surface },
            ]}
          >
            <Text style={{ color: catFilter === 'all' ? tokens.accentOnAccent : tokens.text, fontWeight: '700', fontSize: 12 }}>
              All
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setCatFilter('fav')}
            style={[
              styles.catChip,
              { backgroundColor: catFilter === 'fav' ? '#C94256' : tokens.surface },
            ]}
          >
            <Text style={{ color: catFilter === 'fav' ? '#FFF' : tokens.text, fontWeight: '700', fontSize: 12 }}>
              Favourites
            </Text>
          </Pressable>
          {VAULT_CATEGORIES.map((c) => {
            const active = catFilter === c.key;
            return (
              <Pressable
                key={c.key}
                onPress={() => setCatFilter(c.key)}
                style={[
                  styles.catChip,
                  { backgroundColor: active ? c.color : tokens.surface },
                ]}
              >
                <Text style={{ color: active ? '#FFF' : tokens.textSecondary, fontWeight: '600', fontSize: 12 }}>
                  {c.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
          {Platform.OS === 'android' && autofillSupported && !autofillEnabled && (
            <MorphSurface variant="card" style={[styles.afBanner, { borderColor: tokens.accent }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 13.5 }}>
                  Use MySpace Autofill across Android
                </Text>
                <Text style={{ color: tokens.textSecondary, fontSize: 12, marginTop: 2 }}>
                  Fill saved usernames and passwords in apps & websites directly from your Vault.
                </Text>
              </View>
              <Pressable
                onPress={openSystemAutofillSettings}
                style={[styles.catChip, { backgroundColor: tokens.accent }]}
              >
                <Text style={{ color: tokens.accentOnAccent, fontWeight: '700', fontSize: 12 }}>
                  Enable
                </Text>
              </Pressable>
            </MorphSurface>
          )}
          {Platform.OS === 'android' && autofillSupported && autofillEnabled && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 }}>
              <ShieldCheck size={14} color={tokens.success} />
              <Text style={{ color: tokens.success, fontSize: 12, fontWeight: '700' }}>
                Android System Autofill active
              </Text>
            </View>
          )}

          {/* Quick Actions Bar */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, marginBottom: 14 }}
          >
            {[
              { label: '+ Password', cat: 'websites' as VaultCategory },
              { label: '+ App Login', cat: 'apps' as VaultCategory },
              { label: '+ Wi-Fi', cat: 'wifi' as VaultCategory },
              { label: '+ Card / PIN', cat: 'pins' as VaultCategory },
              { label: '+ Secure Note', cat: 'secure_notes' as VaultCategory },
            ].map((qa) => (
              <Pressable
                key={qa.cat}
                onPress={() => openNewEntry(qa.cat)}
                style={[styles.catChip, { backgroundColor: tokens.accentSoft }]}
              >
                <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 12 }}>
                  {qa.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<KeyRound size={24} color={tokens.accent} />}
              title={entries.length === 0 ? 'No credentials stored yet.' : 'No matching credentials'}
              subtitle={
                entries.length === 0
                  ? 'Store passwords, Wi-Fi keys, PINs, recovery codes and IDs encrypted locally on your device.'
                  : 'Try clearing your search or switching category filters.'
              }
              actionLabel={entries.length === 0 ? 'Add Credential' : undefined}
              onAction={entries.length === 0 ? () => openNewEntry() : undefined}
            />
          ) : (
            <View style={{ gap: 10 }}>
              {displayItems.map((node) => {
                const renderCard = (item: VaultEntry, insideFolder = false) => {
                  const revealed = revealedIds.has(item.id);
                  const secretValue = item.password || item.pinCode || item.recoveryInfo;
                  const cardContent = (
                    <>
                      <View style={styles.cardTop}>
                        <View style={[styles.badge, { backgroundColor: `${item.colorHex}22` }]}>
                          <KeyRound size={17} color={item.colorHex} />
                        </View>
                        <Pressable onPress={() => openExistingEntry(item)} style={{ flex: 1 }}>
                          <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 15.5 }} numberOfLines={1}>
                            {item.title}
                          </Text>
                          <Text style={{ color: tokens.textSecondary, fontSize: 12.5 }} numberOfLines={1}>
                            {getVaultEntrySubtitle(item)}
                          </Text>
                        </Pressable>
                        {item.isFavourite && <Heart size={15} color="#C94256" fill="#C94256" />}
                      </View>

                      {!!secretValue && (
                        <View style={[styles.secretBox, { backgroundColor: tokens.surfaceInset }]}>
                          <Text
                            style={{
                              color: tokens.text,
                              fontFamily: 'monospace',
                              fontSize: 13.5,
                              flex: 1,
                            }}
                            numberOfLines={1}
                          >
                            {revealed ? secretValue : '••••••••••••'}
                          </Text>
                          <Pressable
                            onPress={() => {
                              touchActivity();
                              setRevealedIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(item.id)) next.delete(item.id);
                                else next.add(item.id);
                                return next;
                              });
                            }}
                            hitSlop={8}
                          >
                            {revealed ? (
                              <EyeOff size={16} color={tokens.textSecondary} />
                            ) : (
                              <Eye size={16} color={tokens.textSecondary} />
                            )}
                          </Pressable>
                        </View>
                      )}

                      <View style={styles.actionsRow}>
                        {!!item.username && (
                          <Pressable
                            onPress={() => handleCopy(item.username, 'Username')}
                            style={[styles.copyChip, { backgroundColor: tokens.surfaceInset }]}
                          >
                            <Copy size={13} color={tokens.textSecondary} />
                            <Text style={{ color: tokens.text, fontSize: 12, fontWeight: '600' }}>
                              Copy User
                            </Text>
                          </Pressable>
                        )}
                        {!!secretValue && (
                          <Pressable
                            onPress={() => handleCopy(secretValue, 'Secret')}
                            style={[styles.copyChip, { backgroundColor: tokens.accentSoft }]}
                          >
                            <Copy size={13} color={tokens.accent} />
                            <Text style={{ color: tokens.accent, fontSize: 12, fontWeight: '700' }}>
                              Copy Secret
                            </Text>
                          </Pressable>
                        )}
                        <View style={{ flex: 1 }} />
                        <Pressable onPress={() => openExistingEntry(item)} hitSlop={8}>
                          <Text style={{ color: tokens.accent, fontSize: 12.5, fontWeight: '700' }}>
                            Edit
                          </Text>
                        </Pressable>
                      </View>
                    </>
                  );

                  if (insideFolder) {
                    return (
                      <View
                        key={item.id}
                        style={[
                          styles.folderChildItem,
                          { borderTopColor: tokens.divider, backgroundColor: tokens.surface },
                        ]}
                      >
                        {cardContent}
                      </View>
                    );
                  }
                  return (
                    <MorphSurface key={item.id} variant="card">
                      {cardContent}
                    </MorphSurface>
                  );
                };

                if (node.kind === 'single') {
                  return renderCard(node.entry, false);
                }

                const isOpen = search.trim().length > 0 || expandedFolders.has(node.key);
                const accountSummary = node.entries
                  .map((e) => e.username || e.title)
                  .filter(Boolean)
                  .slice(0, 3)
                  .join(', ');

                return (
                  <MorphSurface key={node.key} variant="card" style={styles.folderGroupCard}>
                    <Pressable
                      onPress={() => toggleFolderExpanded(node.key)}
                      style={styles.folderGroupHeader}
                    >
                      <View style={[styles.badge, { backgroundColor: `${node.colorHex}24` }]}>
                        {isOpen ? (
                          <FolderOpen size={18} color={node.colorHex} />
                        ) : (
                          <Folder size={18} color={node.colorHex} />
                        )}
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <Text
                            style={{ color: tokens.text, fontWeight: '700', fontSize: 15.5, flexShrink: 1 }}
                            numberOfLines={1}
                          >
                            {node.label}
                          </Text>
                          <View style={[styles.folderCountPill, { backgroundColor: tokens.accentSoft }]}>
                            <Text style={{ color: tokens.accent, fontSize: 11, fontWeight: '700' }}>
                              {node.entries.length} saved
                            </Text>
                          </View>
                        </View>
                        <Text style={{ color: tokens.textSecondary, fontSize: 12 }} numberOfLines={1}>
                          {accountSummary || node.subtitle}
                        </Text>
                      </View>
                      {isOpen ? (
                        <ChevronDown size={18} color={tokens.textSecondary} />
                      ) : (
                        <ChevronRight size={18} color={tokens.textSecondary} />
                      )}
                    </Pressable>

                    {isOpen && (
                      <View style={[styles.folderChildrenWrap, { borderLeftColor: `${node.colorHex}55` }]}>
                        {node.entries.map((child) => renderCard(child, true))}
                      </View>
                    )}
                  </MorphSurface>
                );
              })}
            </View>
          )}
        </ScrollView>

        {/* Create / Edit Credential Modal */}
        <Modal
          visible={Boolean(editing)}
          transparent
          animationType="slide"
          onRequestClose={() => setEditing(null)}
        >
          {editing && (
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
              style={styles.flex}
            >
            <Pressable style={styles.modalBackdrop} onPress={() => setEditing(null)}>
              <Pressable onPress={(e) => e.stopPropagation()} style={{ maxHeight: '88%' }}>
                <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
                  <View style={styles.modalHeader}>
                    <Text
                      style={{ color: tokens.text, fontWeight: '700', fontSize: 17, flex: 1, marginRight: 8 }}
                      numberOfLines={1}
                    >
                      {editing.title.trim() ? editing.title.trim() : editing.id ? 'Edit Credential' : 'New Credential'}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 14 }}>
                      <Pressable
                        onPress={() =>
                          setEditing({ ...editing, isFavourite: !editing.isFavourite })
                        }
                      >
                        <Heart
                          size={19}
                          color={editing.isFavourite ? '#C94256' : tokens.textMuted}
                          fill={editing.isFavourite ? '#C94256' : 'none'}
                        />
                      </Pressable>
                      {editing.id && (
                        <Pressable
                          onPress={() => {
                            Alert.alert('Delete Credential?', 'Remove permanently from Vault?', [
                              { text: 'Cancel', style: 'cancel' },
                              {
                                text: 'Delete',
                                style: 'destructive',
                                onPress: async () => {
                                  await deleteVaultEntry(editing.id!);
                                  setEditing(null);
                                  await loadVault();
                                },
                              },
                            ]);
                          }}
                        >
                          <Trash2 size={19} color={tokens.danger} />
                        </Pressable>
                      )}
                      <Pressable onPress={() => setEditing(null)}>
                        <X size={20} color={tokens.textMuted} />
                      </Pressable>
                    </View>
                  </View>

                  <ScrollView style={{ maxHeight: 500 }} showsVerticalScrollIndicator={false}>
                    <TextInput
                      value={editing.username}
                      onChangeText={(v) => {
                        setFormError('');
                        setEditing({ ...editing, username: v });
                      }}
                      placeholder="Username or email *"
                      placeholderTextColor={tokens.textMuted}
                      autoCapitalize="none"
                      keyboardType="email-address"
                      style={[styles.field, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                    />

                    <View style={styles.passRow}>
                      <TextInput
                        value={editing.password}
                        onChangeText={(v) => {
                          setFormError('');
                          setEditing({ ...editing, password: v });
                        }}
                        placeholder="Password *"
                        placeholderTextColor={tokens.textMuted}
                        autoCapitalize="none"
                        secureTextEntry={!showFormPassword}
                        style={[
                          styles.field,
                          { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text, marginBottom: 0 },
                        ]}
                      />
                      <Pressable
                        onPress={() => setShowFormPassword((s) => !s)}
                        style={[styles.genBtn, { backgroundColor: tokens.surfaceInset }]}
                      >
                        {showFormPassword ? (
                          <EyeOff size={16} color={tokens.textSecondary} />
                        ) : (
                          <Eye size={16} color={tokens.textSecondary} />
                        )}
                      </Pressable>
                      <Pressable
                        onPress={() => setGenOpen((v) => !v)}
                        style={[styles.genBtn, { backgroundColor: tokens.accentSoft }]}
                      >
                        <RefreshCw size={16} color={tokens.accent} />
                      </Pressable>
                    </View>

                    {genOpen && (
                      <MorphSurface variant="pill" style={styles.genBox}>
                        <View style={styles.genHeader}>
                          <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 13 }}>
                            Password Generator ({genLen} chars)
                          </Text>
                          <View style={{ flexDirection: 'row', gap: 6 }}>
                            {[12, 16, 20, 24].map((l) => (
                              <Pressable
                                key={l}
                                onPress={() => setGenLen(l)}
                                style={[
                                  styles.lenChip,
                                  {
                                    backgroundColor:
                                      genLen === l ? tokens.accent : tokens.surface,
                                  },
                                ]}
                              >
                                <Text
                                  style={{
                                    color: genLen === l ? tokens.accentOnAccent : tokens.text,
                                    fontSize: 11,
                                    fontWeight: '700',
                                  }}
                                >
                                  {l}
                                </Text>
                              </Pressable>
                            ))}
                          </View>
                        </View>
                        <View style={styles.genToggles}>
                          {(
                            [
                              ['uppercase', 'A–Z'],
                              ['lowercase', 'a–z'],
                              ['digits', '0–9'],
                              ['symbols', '!@#'],
                            ] as const
                          ).map(([k, lbl]) => (
                            <Pressable
                              key={k}
                              onPress={() =>
                                setGenOpts((prev) => ({ ...prev, [k]: !prev[k] }))
                              }
                              style={[
                                styles.lenChip,
                                {
                                  backgroundColor: genOpts[k]
                                    ? tokens.accentSoft
                                    : tokens.surface,
                                },
                              ]}
                            >
                              <Text style={{ color: tokens.text, fontSize: 12, fontWeight: '600' }}>
                                {lbl}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                        <MorphButton
                          label="Generate Strong Password"
                          variant="primary"
                          compact
                          onPress={() => {
                            const { password } = generateSecurePassword({
                              length: genLen,
                              ...genOpts,
                            });
                            setFormError('');
                            setEditing({ ...editing, password });
                          }}
                        />
                      </MorphSurface>
                    )}

                    <TextInput
                      value={editing.url}
                      onChangeText={(v) => setEditing({ ...editing, url: v })}
                      placeholder="Website or App (optional)"
                      placeholderTextColor={tokens.textMuted}
                      autoCapitalize="none"
                      style={[styles.field, { backgroundColor: tokens.surfaceInset, color: tokens.text, marginTop: 8 }]}
                    />

                    {!!editing.appPackage && (
                      <Text style={{ color: tokens.textSecondary, fontSize: 12, marginBottom: 8 }}>
                        Linked app: {editing.appName ? `${editing.appName} (${editing.appPackage})` : editing.appPackage}
                      </Text>
                    )}

                    <TextInput
                      value={editing.title}
                      onChangeText={(v) => setEditing({ ...editing, title: v })}
                      placeholder="Title (auto-generated if left blank)"
                      placeholderTextColor={tokens.textMuted}
                      style={[styles.field, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                    />

                    <Pressable
                      onPress={() => setShowMoreDetails((v) => !v)}
                      style={[styles.moreToggle, { backgroundColor: tokens.surfaceInset }]}
                    >
                      {showMoreDetails ? (
                        <ChevronDown size={16} color={tokens.textSecondary} />
                      ) : (
                        <ChevronRight size={16} color={tokens.textSecondary} />
                      )}
                      <Text style={{ color: tokens.textSecondary, fontWeight: '700', fontSize: 13 }}>
                        More details
                      </Text>
                      <Text style={{ color: tokens.textMuted, fontSize: 11.5, marginLeft: 'auto' }}>
                        {VAULT_CATEGORIES.find((c) => c.key === editing.category)?.label ?? 'Optional'}
                      </Text>
                    </Pressable>

                    {showMoreDetails && (
                      <View style={{ marginTop: 10 }}>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                          <View style={{ flexDirection: 'row', gap: 6 }}>
                            {VAULT_CATEGORIES.map((c) => (
                              <Pressable
                                key={c.key}
                                onPress={() =>
                                  setEditing({ ...editing, category: c.key, colorHex: c.color })
                                }
                                style={[
                                  styles.catChip,
                                  {
                                    backgroundColor:
                                      editing.category === c.key ? c.color : tokens.surfaceInset,
                                  },
                                ]}
                              >
                                <Text
                                  style={{
                                    color: editing.category === c.key ? '#FFF' : tokens.text,
                                    fontSize: 11.5,
                                    fontWeight: '600',
                                  }}
                                >
                                  {c.label}
                                </Text>
                              </Pressable>
                            ))}
                          </View>
                        </ScrollView>

                        <TextInput
                          value={editing.pinCode}
                          onChangeText={(v) => setEditing({ ...editing, pinCode: v })}
                          placeholder="PIN / Passcode (optional)"
                          placeholderTextColor={tokens.textMuted}
                          style={[styles.field, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                        />
                        <TextInput
                          value={editing.recoveryInfo}
                          onChangeText={(v) => setEditing({ ...editing, recoveryInfo: v })}
                          placeholder="Recovery codes / security hint"
                          placeholderTextColor={tokens.textMuted}
                          multiline
                          style={[styles.field, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                        />
                        <TextInput
                          value={editing.notes}
                          onChangeText={(v) => setEditing({ ...editing, notes: v })}
                          placeholder="Notes (optional)"
                          placeholderTextColor={tokens.textMuted}
                          multiline
                          style={[styles.field, { backgroundColor: tokens.surfaceInset, color: tokens.text, minHeight: 70 }]}
                        />

                        {editing.customFields.map((cf, i) => (
                          <View key={cf.id} style={styles.cfRow}>
                            <TextInput
                              value={cf.label}
                              onChangeText={(lbl) => {
                                const next: VaultCustomField[] = editing.customFields.map((x, idx) =>
                                  idx === i ? { ...x, label: lbl } : x,
                                );
                                setEditing({ ...editing, customFields: next });
                              }}
                              placeholder="Field"
                              placeholderTextColor={tokens.textMuted}
                              style={[styles.field, { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                            />
                            <TextInput
                              value={cf.value}
                              onChangeText={(val) => {
                                const next: VaultCustomField[] = editing.customFields.map((x, idx) =>
                                  idx === i ? { ...x, value: val } : x,
                                );
                                setEditing({ ...editing, customFields: next });
                              }}
                              placeholder="Value"
                              placeholderTextColor={tokens.textMuted}
                              style={[styles.field, { flex: 1.4, backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                            />
                          </View>
                        ))}

                        <Pressable
                          onPress={() =>
                            setEditing({
                              ...editing,
                              customFields: [
                                ...editing.customFields,
                                { id: createId('cf'), label: '', value: '', isSecret: true },
                              ],
                            })
                          }
                          style={{ marginBottom: 14 }}
                        >
                          <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 13 }}>
                            + Add Custom Field
                          </Text>
                        </Pressable>
                      </View>
                    )}

                    {!!formError && (
                      <Text style={{ color: tokens.danger, fontSize: 12.5, fontWeight: '600', marginBottom: 10 }}>
                        {formError}
                      </Text>
                    )}

                    <MorphButton
                      label="Save Credential"
                      variant="primary"
                      onPress={handleSaveEntry}
                      style={{ marginTop: 6 }}
                    />
                  </ScrollView>
                </MorphSurface>
              </Pressable>
            </Pressable>
            </KeyboardAvoidingView>
          )}
        </Modal>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  lockedContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  lockCard: {
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
  },
  shieldCircle: {
    width: 68,
    height: 68,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  lockTitle: {
    fontSize: 21,
    fontWeight: '700',
    marginBottom: 8,
  },
  lockSub: {
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '700',
  },
  headerBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clipBanner: {
    marginHorizontal: 16,
    marginBottom: 8,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: 44,
  },
  catRow: {
    paddingHorizontal: 16,
    gap: 8,
  },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  scrollPad: {
    padding: 16,
    paddingBottom: 110,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  badge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secretBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    marginBottom: 10,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  copyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.5)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  modalSheet: {
    marginBottom: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  field: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    fontSize: 14,
    marginBottom: 8,
  },
  passRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    marginBottom: 8,
  },
  genBtn: {
    width: 42,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  genBox: {
    marginBottom: 8,
    gap: 8,
  },
  genHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  genToggles: {
    flexDirection: 'row',
    gap: 8,
  },
  lenChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
  },
  cfRow: {
    flexDirection: 'row',
    gap: 8,
  },
  afBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
    borderWidth: 1,
  },
  moreToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 10,
    marginBottom: 8,
  },
  folderGroupCard: {
    overflow: 'hidden',
  },
  folderGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  folderCountPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  folderChildrenWrap: {
    marginTop: 10,
    paddingLeft: 10,
    borderLeftWidth: 2,
    gap: 8,
  },
  folderChildItem: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    paddingBottom: 4,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
});
