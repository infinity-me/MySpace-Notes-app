import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Directory, Paths } from 'expo-file-system';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bell,
  Check,
  CheckCircle2,
  ChevronRight,
  Cloud,
  Download,
  HardDrive,
  KeyRound,
  LayoutGrid,
  Lock,
  Palette,
  RotateCcw,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';
import { useSecurity } from '../security/SecurityContext';
import {
  FontFamilyKey,
  HomeSectionId,
  MorphismStyle,
  NotificationCategoryPrefs,
  PrimaryTabId,
  SortOrder,
  ThemeMode,
} from '../types/models';
import { RootStackParamList } from '../types/navigation';
import { SettingsCategoryKey } from '../data/settingsCategories';
import { DEFAULT_APP_SETTINGS, DEFAULT_STUDIO_CONFIG } from '../db/settingsRepo';
import {
  ACCENT_PRESETS,
  MORPHISM_METADATA,
  resolveFontFamily,
} from '../theme/tokens';
import { buildThemeTokens } from '../theme/morphisms';
import { formatBytes, pickCustomNoteBackgroundImage } from '../services/attachments';
import {
  BackupPreviewInfo,
  ConflictStrategy,
  exportAndShareBackup,
  pickAndPreviewBackup,
  restorePickedBackup,
} from '../services/backupSync';
import {
  connectGoogleDriveAccount,
  disconnectGoogleDrive,
  DriveBackupFileItem,
  getConfiguredGoogleClientId,
  getStoredGoogleSession,
  listGoogleDriveBackups,
  restoreBackupFromGoogleDrive,
  saveGoogleClientIdOverride,
  uploadBackupToGoogleDrive,
} from '../services/googleDriveBackup';
import {
  isNativeDrivePickerAvailable,
  saveBackupViaGoogleDrivePicker,
} from '../services/driveSafBridge';
import {
  ensureNotificationPermission,
  getNotificationPermissionInfo,
  scheduleJournalDailyReminder,
} from '../services/notifications';
import {
  CloudSyncMode,
  fetchNativeSyncStatus,
  recordCloudSyncState,
  updateCloudSyncSchedule,
} from '../services/syncManager';
import {
  isAutofillServiceEnabled,
  isAutofillSupported,
  openSystemAutofillSettings,
} from '../services/autofillBridge';
import { formatReadableDate } from '../utils/date';
import { mapAppError } from '../utils/errors';
import { MorphSurface } from '../components/common/MorphSurface';
import { MorphButton } from '../components/common/MorphButton';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const MORPHISM_LIST = Object.keys(MORPHISM_METADATA) as MorphismStyle[];
const OPTIONAL_TABS: PrimaryTabId[] = [
  'Home',
  'Notes',
  'Calendar',
  'Vault',
  'Journal',
  'Checklists',
  'Stickies',
  'Settings',
];
const HOME_SECTION_LABELS: Record<HomeSectionId, string> = {
  quick_shortcuts: 'Quick Studio & Categories',
  daily_journal: 'Daily Reflection Card',
  pinned_notes: 'Pinned Notes',
  upcoming_events: 'Upcoming Calendar Events',
  sticky_preview: 'Sticky Notes Preview',
  recent_notes: 'Recently Edited Notes',
  favourites: 'Favourite Notes',
  recent_sections: 'Recently Accessed Sections',
};

export function SettingsCategoryScreen() {
  const {
    settings,
    tokens,
    previewMorphism,
    setPreviewMorphism,
    updateSettings,
  } = useTheme();
  const { bumpAll, showError } = useAppData();
  const {
    hasPin,
    openPinSetup,
    biometricCap,
    requestFreshAuthentication,
    refreshSecurityState,
  } = useSecurity();
  const nav = useNavigation<Nav>();
  const route = useRoute<RouteProp<RootStackParamList, 'SettingsCategory'>>();
  const catKey = (route.params?.categoryKey ?? 'appearance') as SettingsCategoryKey;
  const screenTitle = route.params?.title ?? 'Settings';

  const [nameInput, setNameInput] = useState(settings.userName);
  const [conflictStrategy, setConflictStrategy] = useState<ConflictStrategy>('skip');
  const [busyMsg, setBusyMsg] = useState('');
  const [progressLabel, setProgressLabel] = useState('');
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [homeOrderOpen, setHomeOrderOpen] = useState(false);

  const [passphraseModalMode, setPassphraseModalMode] = useState<
    'zip_share' | 'gdrive_upload' | 'gdrive_saf_new' | 'gdrive_saf_update' | null
  >(null);
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [restorePreview, setRestorePreview] = useState<BackupPreviewInfo | null>(null);
  const [restorePassphrase, setRestorePassphrase] = useState('');

  const [driveEmail, setDriveEmail] = useState<string | null>(settings.googleDriveConnectedEmail ?? null);
  const [driveClientIdInput, setDriveClientIdInput] = useState('');
  const [driveSetupOpen, setDriveSetupOpen] = useState(false);
  const [driveFilesModal, setDriveFilesModal] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveBackupFileItem[]>([]);
  const [driveRestoreItem, setDriveRestoreItem] = useState<DriveBackupFileItem | null>(null);
  const [driveRestorePass, setDriveRestorePass] = useState('');

  const [notifPermGranted, setNotifPermGranted] = useState<boolean>(true);
  const [autofillSupported, setAutofillSupported] = useState<boolean>(false);
  const [autofillEnabled, setAutofillEnabled] = useState<boolean>(false);
  const [syncStatusLabel, setSyncStatusLabel] = useState<'idle' | 'syncing' | 'succeeded' | 'failed'>(
    settings.cloudSyncLastStatus ?? 'idle',
  );
  const [syncErrorText, setSyncErrorText] = useState<string | null>(settings.cloudSyncLastError ?? null);
  const [syncFailedItems, setSyncFailedItems] = useState<string[]>(settings.cloudSyncFailedItems ?? []);

  const notifPrefs: NotificationCategoryPrefs = {
    calendar: true,
    notes: true,
    checklists: true,
    journal: true,
    custom: true,
    birthdays: true,
    ...(settings.notificationPrefs ?? {}),
  };

  useEffect(() => {
    refreshSecurityState().catch(() => {});
    getNotificationPermissionInfo().then((p) => setNotifPermGranted(p.granted)).catch(() => {});
    getStoredGoogleSession()
      .then((s) => setDriveEmail(s?.email ?? null))
      .catch(() => {});
    getConfiguredGoogleClientId()
      .then((cid) => setDriveClientIdInput(cid))
      .catch(() => {});
    isAutofillSupported().then(setAutofillSupported).catch(() => {});
    isAutofillServiceEnabled().then(setAutofillEnabled).catch(() => {});
    fetchNativeSyncStatus()
      .then((st) => {
        if (st.status !== 'idle') setSyncStatusLabel(st.status);
        if (st.failedItems.length > 0) setSyncFailedItems(st.failedItems);
        if (st.errorMessage) setSyncErrorText(st.errorMessage);
      })
      .catch(() => {});
  }, [refreshSecurityState]);

  const activeSyncMode: 'off' | 'manual' | 'daily' | 'weekly' =
    settings.cloudSyncMode ?? (settings.cloudSyncEnabled ? 'manual' : 'off');
  const syncWifiOnly = settings.cloudSyncWifiOnly ?? true;
  const syncChargingOnly = settings.cloudSyncChargingOnly ?? false;

  const applySyncPrefs = async (patch: {
    mode?: 'off' | 'manual' | 'daily' | 'weekly';
    wifiOnly?: boolean;
    chargingOnly?: boolean;
  }) => {
    const nextMode = patch.mode ?? activeSyncMode;
    const nextWifi = patch.wifiOnly ?? syncWifiOnly;
    const nextCharging = patch.chargingOnly ?? syncChargingOnly;
    await updateSettings({
      cloudSyncMode: nextMode,
      cloudSyncEnabled: nextMode !== 'off',
      cloudSyncWifiOnly: nextWifi,
      cloudSyncChargingOnly: nextCharging,
      cloudSyncEndpoint: '',
    });
    await updateCloudSyncSchedule({
      mode: nextMode,
      wifiOnly: nextWifi,
      chargingOnly: nextCharging,
      endpointUrl: '',
    });
  };

  const handleTriggerSyncNow = async () => {
    setSyncStatusLabel('syncing');
    setSyncErrorText(null);
    setProgressLabel('Preparing encrypted local backup…');
    setProgressPct(0.2);
    try {
      await recordCloudSyncState({ status: 'syncing' });
      const progressCb = (pct: number, lbl: string) => {
        setProgressPct(pct);
        setProgressLabel(lbl);
      };
      if (driveEmail) {
        const uploaded = await uploadBackupToGoogleDrive({ onProgress: progressCb });
        const now = Date.now();
        await updateSettings({
          lastSyncedAt: now,
          cloudSyncLastStatus: 'succeeded',
          cloudSyncLastError: null,
          cloudSyncFailedItems: [],
        });
        setSyncStatusLabel('succeeded');
        setSyncFailedItems([]);
        setBusyMsg(`Synced ${uploaded.name} (${formatBytes(uploaded.sizeBytes)}) to Google Drive.`);
        await recordCloudSyncState({ status: 'succeeded', lastSuccessAt: now });
        return;
      }
      if (isNativeDrivePickerAvailable()) {
        const resSaf = await saveBackupViaGoogleDrivePicker({
          existingUri: settings.googleDriveSafUri,
          onProgress: progressCb,
        });
        if (!resSaf.canceled && resSaf.uri) {
          const now = Date.now();
          await updateSettings({
            googleDriveSafUri: resSaf.uri,
            googleDriveSafName: resSaf.displayName ?? 'myspace_backup.zip',
            lastSyncedAt: now,
            cloudSyncLastStatus: 'succeeded',
            cloudSyncLastError: null,
            cloudSyncFailedItems: [],
          });
          setSyncStatusLabel('succeeded');
          setSyncFailedItems([]);
          setBusyMsg(`Saved ${resSaf.displayName ?? 'backup'} to Google Drive.`);
          await recordCloudSyncState({ status: 'succeeded', lastSuccessAt: now });
        } else {
          setSyncStatusLabel('idle');
        }
        return;
      }
      const setupMsg = 'Connect Google Drive below to back up your data.';
      setSyncStatusLabel('failed');
      setSyncErrorText(setupMsg);
      setBusyMsg(setupMsg);
      await recordCloudSyncState({ status: 'failed', errorMessage: setupMsg });
    } catch (e) {
      const mapped = mapAppError(e, 'backup');
      setSyncStatusLabel('failed');
      setSyncErrorText(mapped.message);
      setSyncFailedItems(['Cloud backup archive']);
      await updateSettings({
        cloudSyncLastStatus: 'failed',
        cloudSyncLastError: mapped.message,
        cloudSyncFailedItems: ['Cloud backup archive'],
      });
      await recordCloudSyncState({
        status: 'failed',
        failedItems: ['Cloud backup archive'],
        errorMessage: mapped.message,
      });
    } finally {
      setProgressPct(null);
      setProgressLabel('');
    }
  };

  const runProtectedSecurityChange = async (
    reason: string,
    confirmDisableTitle: string | null,
    onApply: () => Promise<void> | void,
  ) => {
    if (hasPin) {
      const ok = await requestFreshAuthentication(reason);
      if (!ok) return;
    }
    if (confirmDisableTitle) {
      Alert.alert(
        confirmDisableTitle,
        'Are you sure you want to reduce this security protection in MySpace?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Confirm',
            style: 'destructive',
            onPress: async () => {
              await onApply();
            },
          },
        ],
      );
      return;
    }
    await onApply();
  };

  const previewTokens = previewMorphism
    ? buildThemeTokens(settings, tokens.isDark, settings.themeMode, previewMorphism)
    : null;

  const moveHomeSection = (idx: number, delta: -1 | 1) => {
    const arr = [...settings.homeSectionsOrder];
    const target = idx + delta;
    if (target < 0 || target >= arr.length) return;
    const [m] = arr.splice(idx, 1);
    arr.splice(target, 0, m);
    updateSettings({ homeSectionsOrder: arr });
  };

  const togglePrimaryTab = (tab: PrimaryTabId) => {
    if (tab === 'Home' || tab === 'Settings') return;
    const exists = settings.primaryTabs.includes(tab);
    let next: PrimaryTabId[];
    if (exists) {
      if (settings.primaryTabs.length <= 3) return;
      next = settings.primaryTabs.filter((t) => t !== tab);
    } else {
      if (settings.primaryTabs.length >= 6) {
        Alert.alert('Navigation Limit', 'Keep up to 6 primary tabs so navigation stays uncluttered.');
        return;
      }
      const withoutSettings = settings.primaryTabs.filter((t) => t !== 'Settings');
      next = [...withoutSettings, tab, 'Settings'];
    }
    updateSettings({ primaryTabs: next });
  };

  const resetCategoryToDefaults = () => {
    Alert.alert(
      'Reset Category',
      `Restore "${screenTitle}" preferences to their default values?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          onPress: async () => {
            switch (catKey) {
              case 'appearance':
                await updateSettings({
                  themeMode: DEFAULT_APP_SETTINGS.themeMode,
                  morphismStyle: DEFAULT_APP_SETTINGS.morphismStyle,
                  accentId: DEFAULT_APP_SETTINGS.accentId,
                  customAccentHex: null,
                  fontFamily: DEFAULT_APP_SETTINGS.fontFamily,
                });
                break;
              case 'personalise':
                await updateSettings({
                  studioConfig: DEFAULT_STUDIO_CONFIG,
                  homeSectionsOrder: DEFAULT_APP_SETTINGS.homeSectionsOrder,
                  hiddenHomeSections: [],
                  shortcutOrder: DEFAULT_APP_SETTINGS.shortcutOrder,
                });
                break;
              case 'notes_editor':
                await updateSettings({
                  noteOpenMode: 'read',
                  notesSortBy: 'pinned_first',
                  notesPinnedFirst: true,
                  showThumbnails: true,
                  showMetadata: true,
                  linkPreviewsNetworkEnabled: true,
                });
                break;
              case 'organisation':
                await updateSettings({
                  primaryTabs: DEFAULT_APP_SETTINGS.primaryTabs,
                  cornerRadius: DEFAULT_APP_SETTINGS.cornerRadius,
                  cardDensity: DEFAULT_APP_SETTINGS.cardDensity,
                  notesColumns: 2,
                });
                break;
              case 'calendar':
                await updateSettings({
                  calendarDensity: 'compact',
                  calendarWeekStart: 1,
                  calendarDefaultView: 'monthly',
                  calendarCellDesign: 'pills',
                  notificationPrefs: DEFAULT_APP_SETTINGS.notificationPrefs,
                });
                break;
              case 'audio_voice':
                await updateSettings({
                  voiceTypingLanguage: 'auto',
                  voiceHindiScript: 'devanagari',
                  voiceOnlineConsentGranted: false,
                });
                break;
              case 'accessibility':
                await updateSettings({
                  textScale: 1,
                  reducedMotion: false,
                  hapticsEnabled: true,
                });
                break;
              case 'advanced':
                await updateSettings({
                  transparencyLevel: 0.9,
                  shadowIntensity: 1,
                });
                break;
              default:
                break;
            }
            setBusyMsg(`"${screenTitle}" reset to defaults.`);
          },
        },
      ],
    );
  };

  const showResetBtn = ![
    'profile',
    'widgets',
    'security',
    'backup',
    'sync',
    'storage',
    'about',
  ].includes(catKey);

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        <View style={styles.headerRow}>
          <Pressable
            onPress={() => nav.goBack()}
            style={[styles.iconBtn, { backgroundColor: tokens.surface }]}
          >
            <ArrowLeft size={18} color={tokens.text} />
          </Pressable>
          <Text
            style={[styles.title, { color: tokens.text, fontFamily: tokens.fontFamily, flex: 1, marginLeft: 10 }]}
            numberOfLines={1}
          >
            {screenTitle}
          </Text>
          {showResetBtn && (
            <Pressable
              onPress={resetCategoryToDefaults}
              style={[styles.resetPill, { backgroundColor: tokens.surfaceInset }]}
            >
              <RotateCcw size={13} color={tokens.textSecondary} />
              <Text style={{ color: tokens.textSecondary, fontSize: 12, fontWeight: '700' }}>
                Reset
              </Text>
            </Pressable>
          )}
        </View>

        <ScrollView contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
          {!!busyMsg && (
            <MorphSurface variant="elevated" style={{ marginBottom: 12 }}>
              <Text style={{ color: tokens.accent, fontSize: 13, fontWeight: '700' }}>
                {busyMsg}
              </Text>
            </MorphSurface>
          )}

          {/* 1. PROFILE */}
          {catKey === 'profile' && (
            <MorphSurface variant="card">
              <View style={styles.profileRow}>
                <Pressable
                  onPress={async () => {
                    const res = await pickCustomNoteBackgroundImage();
                    if (res.uri) updateSettings({ profileAvatarUri: res.uri });
                  }}
                  style={[styles.avatar, { backgroundColor: tokens.accentSoft }]}
                >
                  {settings.profileAvatarUri ? (
                    <Image
                      source={{ uri: settings.profileAvatarUri }}
                      style={{ width: '100%', height: '100%' }}
                      contentFit="cover"
                    />
                  ) : (
                    <User size={22} color={tokens.accent} />
                  )}
                </Pressable>
                <View style={{ flex: 1 }}>
                  <TextInput
                    value={nameInput}
                    onChangeText={setNameInput}
                    onEndEditing={() => updateSettings({ userName: nameInput.trim() || 'Friend' })}
                    placeholder="Your display name"
                    placeholderTextColor={tokens.textMuted}
                    style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                  />
                  <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                    Tap avatar to choose a profile photo
                  </Text>
                </View>
              </View>
            </MorphSurface>
          )}

          {/* 2. APPEARANCE & THEMES */}
          {catKey === 'appearance' && (
            <>
              {previewMorphism && previewTokens && (
                <MorphSurface
                  variant="elevated"
                  tokensOverride={previewTokens}
                  style={styles.previewBanner}
                >
                  <Text style={{ color: previewTokens.accent, fontSize: 11, fontWeight: '700' }}>
                    LIVE STYLE PREVIEW · {MORPHISM_METADATA[previewMorphism].name.toUpperCase()}
                  </Text>
                  <Text style={{ color: previewTokens.text, fontSize: 16, fontWeight: '700', marginTop: 4 }}>
                    {MORPHISM_METADATA[previewMorphism].tagline}
                  </Text>
                  <Text style={{ color: previewTokens.textSecondary, fontSize: 13, marginTop: 2, marginBottom: 10 }}>
                    {MORPHISM_METADATA[previewMorphism].description}
                  </Text>
                  <View style={styles.previewActions}>
                    <MorphButton label="Cancel" variant="ghost" compact onPress={() => setPreviewMorphism(null)} />
                    <MorphButton
                      label="Apply Globally"
                      variant="primary"
                      compact
                      onPress={() => {
                        updateSettings({ morphismStyle: previewMorphism });
                        setPreviewMorphism(null);
                      }}
                    />
                  </View>
                </MorphSurface>
              )}

              <Text style={[styles.secLabel, { color: tokens.textSecondary }]}>UI MORPHISM STYLES</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.morphRow} style={{ marginBottom: 16 }}>
                {MORPHISM_LIST.map((m) => {
                  const meta = MORPHISM_METADATA[m];
                  const isApplied = settings.morphismStyle === m;
                  const sampleTok = buildThemeTokens(settings, tokens.isDark, settings.themeMode, m);
                  return (
                    <Pressable key={m} onPress={() => setPreviewMorphism(m === settings.morphismStyle ? null : m)}>
                      <MorphSurface
                        variant="card"
                        tokensOverride={sampleTok}
                        style={[styles.morphCard, isApplied ? { borderColor: tokens.accent, borderWidth: 2 } : null]}
                      >
                        <View style={styles.morphHead}>
                          <Palette size={15} color={sampleTok.accent} />
                          {isApplied && (
                            <View style={[styles.activeTag, { backgroundColor: sampleTok.accent }]}>
                              <Check size={10} color={sampleTok.accentOnAccent} />
                            </View>
                          )}
                        </View>
                        <Text style={{ color: sampleTok.text, fontWeight: '700', fontSize: 13.5 }}>{meta.name}</Text>
                        <Text style={{ color: sampleTok.textSecondary, fontSize: 11, marginTop: 2 }} numberOfLines={2}>
                          {meta.tagline}
                        </Text>
                      </MorphSurface>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <MorphSurface variant="card" style={styles.cardGap}>
                <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Colour Mode</Text>
                <View style={styles.chipRow}>
                  {(['light', 'dark', 'system'] as ThemeMode[]).map((tm) => (
                    <Pressable
                      key={tm}
                      onPress={() => updateSettings({ themeMode: tm })}
                      style={[
                        styles.pill,
                        { backgroundColor: settings.themeMode === tm ? tokens.accent : tokens.surfaceInset },
                      ]}
                    >
                      <Text
                        style={{
                          color: settings.themeMode === tm ? tokens.accentOnAccent : tokens.text,
                          fontWeight: '700',
                          fontSize: 12.5,
                        }}
                      >
                        {tm.charAt(0).toUpperCase() + tm.slice(1)}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Accent Palette</Text>
                <View style={styles.chipRow}>
                  {ACCENT_PRESETS.map((ac) => {
                    const active = settings.accentId === ac.id && !settings.customAccentHex;
                    const col = tokens.isDark ? ac.dark : ac.light;
                    return (
                      <Pressable
                        key={ac.id}
                        onPress={() => updateSettings({ accentId: ac.id, customAccentHex: null })}
                        style={[
                          styles.accentDot,
                          {
                            backgroundColor: col,
                            borderColor: active ? tokens.text : 'transparent',
                            borderWidth: active ? 2.5 : 0,
                          },
                        ]}
                      />
                    );
                  })}
                </View>

                <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Font Family</Text>
                <View style={styles.chipRow}>
                  {(['system', 'serif', 'mono', 'rounded'] as FontFamilyKey[]).map((fk) => (
                    <Pressable
                      key={fk}
                      onPress={() => updateSettings({ fontFamily: fk })}
                      style={[
                        styles.pill,
                        { backgroundColor: settings.fontFamily === fk ? tokens.accent : tokens.surfaceInset },
                      ]}
                    >
                      <Text
                        style={{
                          color: settings.fontFamily === fk ? tokens.accentOnAccent : tokens.text,
                          fontFamily: resolveFontFamily(fk),
                          fontSize: 12.5,
                          fontWeight: '600',
                        }}
                      >
                        {fk}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </MorphSurface>
            </>
          )}

          {/* 3. PERSONALISE MYSPACE (STUDIO + HOME SECTIONS) */}
          {catKey === 'personalise' && (
            <>
              <MorphSurface variant="elevated" style={styles.cardGap}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                  <Sparkles size={20} color={tokens.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 16 }}>
                      MySpace Live Personalisation Studio
                    </Text>
                    <Text style={{ color: tokens.textSecondary, fontSize: 12.5 }}>
                      Visual drag/reorder preview, presets, named layout profiles & spacing controls.
                    </Text>
                  </View>
                </View>
                <MorphButton label="Open Studio" variant="primary" onPress={() => nav.navigate('Studio')} />
              </MorphSurface>

              <MorphSurface variant="card">
                <Pressable onPress={() => setHomeOrderOpen(true)} style={styles.settingRow}>
                  <Sliders size={18} color={tokens.accent} />
                  <Text style={{ color: tokens.text, fontWeight: '600', flex: 1 }}>
                    Quick Home Sections Order & Visibility
                  </Text>
                  <ChevronRight size={18} color={tokens.textMuted} />
                </Pressable>
              </MorphSurface>
            </>
          )}

          {/* 4. NOTES & EDITOR */}
          {catKey === 'notes_editor' && (
            <MorphSurface variant="card" style={styles.cardGap}>
              <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Default Opening Mode</Text>
              <View style={styles.chipRow}>
                {(
                  [
                    ['read', 'Always Read Mode'],
                    ['edit', 'Always Edit Mode'],
                    ['remember', 'Remember Last'],
                  ] as const
                ).map(([m, label]) => (
                  <Pressable
                    key={m}
                    onPress={() => updateSettings({ noteOpenMode: m })}
                    style={[
                      styles.pill,
                      { backgroundColor: settings.noteOpenMode === m ? tokens.accent : tokens.surfaceInset },
                    ]}
                  >
                    <Text
                      style={{
                        color: settings.noteOpenMode === m ? tokens.accentOnAccent : tokens.text,
                        fontSize: 12,
                        fontWeight: '600',
                      }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Default Notes Sort</Text>
              <View style={styles.chipRow}>
                {(
                  [
                    ['pinned_first', 'Pinned + Updated'],
                    ['updated_desc', 'Modified (Newest)'],
                    ['created_desc', 'Created (Newest)'],
                    ['alpha_asc', 'Title A–Z'],
                    ['manual', 'Manual Order'],
                  ] as Array<[SortOrder, string]>
                ).map(([k, lbl]) => (
                  <Pressable
                    key={k}
                    onPress={() => updateSettings({ notesSortBy: k })}
                    style={[
                      styles.pill,
                      { backgroundColor: settings.notesSortBy === k ? tokens.accent : tokens.surfaceInset },
                    ]}
                  >
                    <Text
                      style={{
                        color: settings.notesSortBy === k ? tokens.accentOnAccent : tokens.text,
                        fontSize: 12,
                        fontWeight: '600',
                      }}
                    >
                      {lbl}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.text, fontWeight: '600' }}>Keep Pinned Notes on Top</Text>
                </View>
                <Switch
                  value={settings.notesPinnedFirst ?? true}
                  onValueChange={(v) => updateSettings({ notesPinnedFirst: v })}
                  trackColor={{ true: tokens.accent }}
                />
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.text, fontWeight: '600' }}>Show Link Preview Network Cards</Text>
                  <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                    Turn off to keep pasted links completely offline without fetching titles/images
                  </Text>
                </View>
                <Switch
                  value={settings.linkPreviewsNetworkEnabled ?? true}
                  onValueChange={(v) => updateSettings({ linkPreviewsNetworkEnabled: v })}
                  trackColor={{ true: tokens.accent }}
                />
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.text, fontWeight: '600' }}>Show Image Thumbnails</Text>
                </View>
                <Switch
                  value={settings.showThumbnails}
                  onValueChange={(v) => updateSettings({ showThumbnails: v })}
                  trackColor={{ true: tokens.accent }}
                />
              </View>
            </MorphSurface>
          )}

          {/* 5. ORGANISATION & LAYOUT */}
          {catKey === 'organisation' && (
            <MorphSurface variant="card" style={styles.cardGap}>
              <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>
                Primary Navigation Tabs
              </Text>
              <View style={styles.chipRow}>
                {OPTIONAL_TABS.map((tab) => {
                  const active = settings.primaryTabs.includes(tab);
                  return (
                    <Pressable
                      key={tab}
                      onPress={() => togglePrimaryTab(tab)}
                      style={[
                        styles.pill,
                        { backgroundColor: active ? tokens.accent : tokens.surfaceInset },
                      ]}
                    >
                      <Text
                        style={{
                          color: active ? tokens.accentOnAccent : tokens.text,
                          fontSize: 12,
                          fontWeight: '600',
                        }}
                      >
                        {tab}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>
                Corner Radius & Card Density
              </Text>
              <View style={styles.chipRow}>
                {[10, 18, 26].map((r) => (
                  <Pressable
                    key={r}
                    onPress={() => updateSettings({ cornerRadius: r })}
                    style={[
                      styles.pill,
                      { backgroundColor: settings.cornerRadius === r ? tokens.accent : tokens.surfaceInset },
                    ]}
                  >
                    <Text style={{ color: settings.cornerRadius === r ? tokens.accentOnAccent : tokens.text, fontSize: 12 }}>
                      {r}px
                    </Text>
                  </Pressable>
                ))}
                {(['compact', 'balanced', 'airy'] as const).map((den) => (
                  <Pressable
                    key={den}
                    onPress={() => updateSettings({ cardDensity: den })}
                    style={[
                      styles.pill,
                      { backgroundColor: settings.cardDensity === den ? tokens.accent : tokens.surfaceInset },
                    ]}
                  >
                    <Text style={{ color: settings.cardDensity === den ? tokens.accentOnAccent : tokens.text, fontSize: 12 }}>
                      {den}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </MorphSurface>
          )}

          {/* 6. CALENDAR & REMINDERS */}
          {catKey === 'calendar' && (
            <>
              <MorphSurface variant="card" style={styles.cardGap}>
                <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Calendar Default Density</Text>
                <View style={styles.chipRow}>
                  {(['compact', 'comfortable'] as const).map((den) => (
                    <Pressable
                      key={den}
                      onPress={() => updateSettings({ calendarDensity: den })}
                      style={[
                        styles.pill,
                        { backgroundColor: settings.calendarDensity === den ? tokens.accent : tokens.surfaceInset },
                      ]}
                    >
                      <Text style={{ color: settings.calendarDensity === den ? tokens.accentOnAccent : tokens.text, fontSize: 12, fontWeight: '600' }}>
                        {den === 'compact' ? 'Compact (Default)' : 'Expanded'}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Week Starts On</Text>
                <View style={styles.chipRow}>
                  {([[1, 'Monday'], [0, 'Sunday'], [6, 'Saturday']] as const).map(([v, lbl]) => (
                    <Pressable
                      key={v}
                      onPress={() => updateSettings({ calendarWeekStart: v })}
                      style={[
                        styles.pill,
                        { backgroundColor: settings.calendarWeekStart === v ? tokens.accent : tokens.surfaceInset },
                      ]}
                    >
                      <Text style={{ color: settings.calendarWeekStart === v ? tokens.accentOnAccent : tokens.text, fontSize: 12, fontWeight: '600' }}>
                        {lbl}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </MorphSurface>

              <MorphSurface variant="card" style={styles.cardGap}>
                <View style={styles.settingRow}>
                  <Bell size={18} color={notifPermGranted ? tokens.accent : tokens.warning} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: tokens.text, fontWeight: '600' }}>Android Notification Permission</Text>
                    <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                      {notifPermGranted ? 'Active · Reminders ready' : 'Disabled · Enable to receive alerts'}
                    </Text>
                  </View>
                  {!notifPermGranted && (
                    <Pressable
                      onPress={async () => {
                        const granted = await ensureNotificationPermission();
                        setNotifPermGranted(granted);
                        if (!granted) Linking.openSettings().catch(() => {});
                      }}
                      style={[styles.pill, { backgroundColor: tokens.accentSoft }]}
                    >
                      <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 12 }}>Enable</Text>
                    </Pressable>
                  )}
                </View>

                {(
                  [
                    ['calendar', 'Calendar Event Reminders', 'Scheduled and recurring calendar alerts'],
                    ['birthdays', 'Birthday Reminders', 'Timely wishes before & on loved ones’ birthdays'],
                    ['notes', 'Note Reminders', 'Personal reminders pinned to notes'],
                    ['checklists', 'Checklists & Tasks', 'Task due reminders'],
                    ['journal', 'Daily Journal Reflection (8:30 PM)', 'Gentle evening reminder'],
                    ['custom', 'Custom Personal Reminders', 'One-off custom alerts'],
                  ] as const
                ).map(([key, label, sub]) => (
                  <View key={key} style={styles.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 13.5 }}>{label}</Text>
                      <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>{sub}</Text>
                    </View>
                    <Switch
                      value={notifPrefs[key] ?? true}
                      onValueChange={async (v) => {
                        const nextPrefs = { ...notifPrefs, [key]: v };
                        await updateSettings({ notificationPrefs: nextPrefs });
                        if (key === 'journal') {
                          await scheduleJournalDailyReminder({
                            enabled: v,
                            protectedPreview: settings.protectedNotificationPreviews,
                          });
                        }
                      }}
                      trackColor={{ true: tokens.accent }}
                    />
                  </View>
                ))}
              </MorphSurface>
            </>
          )}

          {/* 7. AUDIO & VOICE TYPING */}
          {catKey === 'audio_voice' && (
            <MorphSurface variant="card" style={styles.cardGap}>
              <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Default Voice Language</Text>
              <View style={styles.chipRow}>
                {(
                  [
                    ['auto', 'Auto'],
                    ['en-IN', 'English (IN)'],
                    ['hi-IN', 'Hindi'],
                    ['hinglish', 'Hinglish'],
                    ['en-US', 'English (US)'],
                  ] as const
                ).map(([k, lbl]) => (
                  <Pressable
                    key={k}
                    onPress={() => updateSettings({ voiceTypingLanguage: k })}
                    style={[
                      styles.pill,
                      { backgroundColor: settings.voiceTypingLanguage === k ? tokens.accent : tokens.surfaceInset },
                    ]}
                  >
                    <Text style={{ color: settings.voiceTypingLanguage === k ? tokens.accentOnAccent : tokens.text, fontSize: 12, fontWeight: '600' }}>
                      {lbl}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Hindi Output Script</Text>
              <View style={styles.chipRow}>
                {(
                  [
                    ['devanagari', 'Devanagari (हिन्दी)'],
                    ['roman', 'Roman Hindi'],
                  ] as const
                ).map(([sc, lbl]) => (
                  <Pressable
                    key={sc}
                    onPress={() => updateSettings({ voiceHindiScript: sc })}
                    style={[
                      styles.pill,
                      { backgroundColor: settings.voiceHindiScript === sc ? tokens.accent : tokens.surfaceInset },
                    ]}
                  >
                    <Text style={{ color: settings.voiceHindiScript === sc ? tokens.accentOnAccent : tokens.text, fontSize: 12, fontWeight: '600' }}>
                      {lbl}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.text, fontWeight: '600' }}>
                    Allow Optional Online Speech Enhancement
                  </Text>
                  <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                    Keep disabled to stay strictly offline using device language packs. Never sent from Credentials Vault.
                  </Text>
                </View>
                <Switch
                  value={Boolean(settings.voiceOnlineConsentGranted)}
                  onValueChange={(v) => updateSettings({ voiceOnlineConsentGranted: v })}
                  trackColor={{ true: tokens.accent }}
                />
              </View>
            </MorphSurface>
          )}

          {/* 8. WIDGETS */}
          {catKey === 'widgets' && (
            <MorphSurface variant="card" style={styles.cardGap}>
              <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 15, marginBottom: 4 }}>
                Android & Quick Access Widgets
              </Text>
              <Text style={{ color: tokens.textMuted, fontSize: 12.5, marginBottom: 12 }}>
                Customise Quick Capture shortcuts, Interactive Checklist, Sticky Notes, Calendar, Saved Links and more.
              </Text>
              <MorphButton
                label="Open Home Screen Widgets Studio"
                variant="primary"
                icon={<LayoutGrid size={16} color={tokens.accentOnAccent} />}
                onPress={() => nav.navigate('WidgetStudio')}
              />
            </MorphSurface>
          )}

          {/* 9. PRIVACY & SECURITY */}
          {catKey === 'security' && (
            <MorphSurface variant="card" style={styles.cardGap}>
              <Text style={{ color: tokens.textMuted, fontSize: 11.5, marginBottom: 8 }}>
                {hasPin
                  ? biometricCap.available && biometricCap.enrolled
                    ? `Modifying security settings requires ${biometricCap.label} or PIN verification.`
                    : 'Modifying security settings requires PIN verification.'
                  : 'Set a Master Security PIN to lock Vault credentials and private notes.'}
              </Text>
              <Pressable onPress={() => openPinSetup(true)} style={styles.settingRow}>
                <KeyRound size={18} color={tokens.accent} />
                <Text style={{ color: tokens.text, fontWeight: '600', flex: 1 }}>
                  {hasPin ? 'Change Master Security PIN' : 'Set Master Security PIN'}
                </Text>
                <Text style={{ color: tokens.accent, fontSize: 12.5, fontWeight: '700' }}>
                  {hasPin ? 'Protected' : 'Set PIN'}
                </Text>
              </Pressable>

              <View style={styles.switchRow}>
                <Shield size={18} color={tokens.textSecondary} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.text, fontWeight: '600' }}>
                    {biometricCap.available && biometricCap.enrolled ? biometricCap.label : 'Biometric Unlock'}
                  </Text>
                  <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                    {biometricCap.available && biometricCap.enrolled
                      ? `Use ${biometricCap.label} for Vault & Locked Notes`
                      : biometricCap.available
                      ? 'No biometrics enrolled yet (PIN fallback active)'
                      : 'PIN fallback active'}
                  </Text>
                </View>
                <Switch
                  value={settings.biometricEnabled}
                  onValueChange={(v) =>
                    runProtectedSecurityChange(
                      `Verify identity to ${v ? 'enable' : 'disable'} ${biometricCap.label}`,
                      v ? null : `Disable ${biometricCap.label}?`,
                      () => updateSettings({ biometricEnabled: v }),
                    )
                  }
                  trackColor={{ true: tokens.accent }}
                />
              </View>

              {Platform.OS === 'android' && autofillSupported && (
                <Pressable
                  onPress={async () => {
                    await openSystemAutofillSettings();
                    setTimeout(() => {
                      isAutofillServiceEnabled().then(setAutofillEnabled).catch(() => {});
                    }, 1200);
                  }}
                  style={[styles.navRow, { borderTopColor: tokens.divider, marginTop: 2 }]}
                >
                  <KeyRound size={18} color={autofillEnabled ? tokens.success : tokens.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: tokens.text, fontWeight: '600' }}>Android Password Autofill</Text>
                    <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                      {autofillEnabled
                        ? 'Active · Fill & save Vault logins across apps'
                        : 'Tap to enable MySpace as your Android Autofill service'}
                    </Text>
                  </View>
                  <Text style={{ color: autofillEnabled ? tokens.success : tokens.accent, fontSize: 12, fontWeight: '700' }}>
                    {autofillEnabled ? 'Enabled' : 'Enable'}
                  </Text>
                </Pressable>
              )}

              <View style={styles.switchRow}>
                <Shield size={18} color={tokens.textSecondary} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.text, fontWeight: '600' }}>Re-lock on Background</Text>
                  <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>Clear master key when leaving app</Text>
                </View>
                <Switch
                  value={settings.relockOnBackground}
                  onValueChange={(v) =>
                    runProtectedSecurityChange(
                      'Verify identity to change Background Re-lock',
                      v ? null : 'Disable Background Re-lock?',
                      () => updateSettings({ relockOnBackground: v }),
                    )
                  }
                  trackColor={{ true: tokens.accent }}
                />
              </View>

              <View style={styles.switchRow}>
                <Shield size={18} color={tokens.textSecondary} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.text, fontWeight: '600' }}>Privacy Mode (Hide Switcher)</Text>
                  <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>Prevents screenshots & blurs recents preview</Text>
                </View>
                <Switch
                  value={settings.privacyModeHideSwitcher}
                  onValueChange={(v) =>
                    runProtectedSecurityChange(
                      'Verify identity to change Privacy Mode',
                      v ? null : 'Turn Off Privacy Screen Protection?',
                      () => updateSettings({ privacyModeHideSwitcher: v }),
                    )
                  }
                  trackColor={{ true: tokens.accent }}
                />
              </View>

              <View style={styles.switchRow}>
                <Shield size={18} color={tokens.textSecondary} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.text, fontWeight: '600' }}>Protected Notification Previews</Text>
                  <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>Hide titles on lockscreen</Text>
                </View>
                <Switch
                  value={settings.protectedNotificationPreviews}
                  onValueChange={(v) =>
                    runProtectedSecurityChange(
                      'Verify identity to change Notification Privacy',
                      v ? null : 'Show Private Titles in Notifications?',
                      () => updateSettings({ protectedNotificationPreviews: v }),
                    )
                  }
                  trackColor={{ true: tokens.accent }}
                />
              </View>

              <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Auto-Lock Timeout</Text>
              <View style={styles.chipRow}>
                {[
                  { label: 'Immediate', val: 0 },
                  { label: '1 min', val: 60 },
                  { label: '5 min', val: 300 },
                  { label: '15 min', val: 900 },
                ].map((t) => (
                  <Pressable
                    key={t.label}
                    onPress={() =>
                      runProtectedSecurityChange(
                        'Verify identity to update Auto-Lock Timeout',
                        null,
                        () => updateSettings({ autoLockTimeoutSec: t.val }),
                      )
                    }
                    style={[
                      styles.pill,
                      { backgroundColor: settings.autoLockTimeoutSec === t.val ? tokens.accent : tokens.surfaceInset },
                    ]}
                  >
                    <Text
                      style={{
                        color: settings.autoLockTimeoutSec === t.val ? tokens.accentOnAccent : tokens.text,
                        fontSize: 12,
                        fontWeight: '600',
                      }}
                    >
                      {t.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </MorphSurface>
          )}

          {/* 10. BACKUP & RESTORE */}
          {catKey === 'backup' && (
            <MorphSurface variant="card" style={styles.cardGap}>
              {progressPct !== null && (
                <View style={{ marginBottom: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <ActivityIndicator size="small" color={tokens.accent} />
                    <Text style={{ color: tokens.textSecondary, fontSize: 12, flex: 1 }}>
                      {progressLabel || 'Working…'}
                    </Text>
                    <Text style={{ color: tokens.accent, fontSize: 11.5, fontWeight: '700' }}>
                      {Math.round(progressPct * 100)}%
                    </Text>
                  </View>
                  <View style={{ height: 5, borderRadius: 3, backgroundColor: tokens.surfaceInset, overflow: 'hidden' }}>
                    <View style={{ width: `${Math.round(progressPct * 100)}%`, height: 5, backgroundColor: tokens.accent }} />
                  </View>
                </View>
              )}

              <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>
                Local Encrypted ZIP Archive
              </Text>
              <View style={styles.rowGap}>
                <MorphButton
                  label="Share ZIP"
                  variant="soft"
                  icon={<Upload size={15} color={tokens.accent} />}
                  onPress={() => {
                    setBackupPassphrase('');
                    setPassphraseModalMode('zip_share');
                  }}
                  style={{ flex: 1 }}
                />
                <MorphButton
                  label="Restore ZIP"
                  variant="soft"
                  icon={<Download size={15} color={tokens.accent} />}
                  onPress={async () => {
                    try {
                      const prev = await pickAndPreviewBackup();
                      if (!('canceled' in prev)) {
                        setRestorePassphrase('');
                        setRestorePreview(prev);
                      }
                    } catch (e) {
                      showError(e, 'backup');
                    }
                  }}
                  style={{ flex: 1 }}
                />
              </View>

              <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: tokens.divider, marginTop: 14, paddingTop: 12 }}>
                <View style={styles.settingRow}>
                  <HardDrive size={18} color={tokens.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14 }}>Google Drive Backup</Text>
                    <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                      {driveEmail
                        ? `Google Account connected: ${driveEmail}`
                        : settings.googleDriveSafName
                        ? `Linked Drive file: ${settings.googleDriveSafName}`
                        : 'Save or restore encrypted backups using Google Drive'}
                    </Text>
                  </View>
                  {driveEmail && (
                    <Pressable
                      onPress={async () => {
                        await disconnectGoogleDrive();
                        setDriveEmail(null);
                        await updateSettings({ googleDriveConnectedEmail: null });
                        setBusyMsg('Signed out of Google Drive.');
                      }}
                      style={[styles.pill, { backgroundColor: tokens.dangerSoft }]}
                    >
                      <Text style={{ color: tokens.danger, fontSize: 11.5, fontWeight: '700' }}>Disconnect</Text>
                    </Pressable>
                  )}
                </View>

                <View style={[styles.rowGap, { marginTop: 8 }]}>
                  <MorphButton
                    label={
                      driveEmail
                        ? 'Back Up to Drive'
                        : settings.googleDriveSafUri
                        ? 'Update Drive Backup'
                        : 'Save to Google Drive'
                    }
                    variant="primary"
                    compact
                    icon={<Upload size={14} color={tokens.accentOnAccent} />}
                    onPress={() => {
                      setBackupPassphrase('');
                      if (driveEmail) setPassphraseModalMode('gdrive_upload');
                      else if (settings.googleDriveSafUri) setPassphraseModalMode('gdrive_saf_update');
                      else setPassphraseModalMode('gdrive_saf_new');
                    }}
                    style={{ flex: 1 }}
                  />
                  <MorphButton
                    label="Restore from Drive"
                    variant="soft"
                    compact
                    icon={<Download size={14} color={tokens.accent} />}
                    onPress={async () => {
                      try {
                        if (driveEmail) {
                          setProgressLabel('Listing Google Drive backups…');
                          setProgressPct(0.4);
                          const files = await listGoogleDriveBackups();
                          setDriveFiles(files);
                          setDriveFilesModal(true);
                        } else {
                          const prev = await pickAndPreviewBackup();
                          if (!('canceled' in prev)) {
                            setRestorePassphrase('');
                            setRestorePreview(prev);
                          }
                        }
                      } catch (e) {
                        showError(e, 'backup');
                      } finally {
                        setProgressPct(null);
                        setProgressLabel('');
                      }
                    }}
                    style={{ flex: 1 }}
                  />
                </View>

                <Pressable onPress={() => setDriveSetupOpen((v) => !v)} style={{ marginTop: 8, paddingVertical: 4 }}>
                  <Text style={{ color: tokens.accent, fontSize: 11.5, fontWeight: '600' }}>
                    {driveSetupOpen ? 'Hide Account Options' : 'Connect Google Account'}
                  </Text>
                </Pressable>

                {driveSetupOpen && (
                  <View style={{ gap: 8, marginTop: 6 }}>
                    {!driveEmail && (
                      <MorphButton
                        label="Sign In with Google Account"
                        variant="soft"
                        compact
                        onPress={async () => {
                          try {
                            const sess = await connectGoogleDriveAccount();
                            setDriveEmail(sess.email);
                            await updateSettings({ googleDriveConnectedEmail: sess.email });
                            setBusyMsg(`Connected Google Drive (${sess.email}).`);
                          } catch (e) {
                            const mapped = mapAppError(e, 'backup');
                            Alert.alert(mapped.title, mapped.message);
                          }
                        }}
                      />
                    )}
                    <TextInput
                      value={driveClientIdInput}
                      onChangeText={setDriveClientIdInput}
                      placeholder="Optional Google Cloud Android Key"
                      placeholderTextColor={tokens.textMuted}
                      autoCapitalize="none"
                      style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                    />
                    <MorphButton
                      label="Save Key"
                      variant="soft"
                      compact
                      onPress={async () => {
                        await saveGoogleClientIdOverride(driveClientIdInput);
                        setBusyMsg('Google Drive sign-in setup saved.');
                        setDriveSetupOpen(false);
                      }}
                    />
                  </View>
                )}
              </View>

              <Text style={[styles.subLabel, { color: tokens.textSecondary, marginTop: 12 }]}>
                Restore Conflict Policy
              </Text>
              <View style={styles.chipRow}>
                {(
                  [
                    ['skip', 'Skip Existing'],
                    ['overwrite', 'Overwrite'],
                    ['keep_both', 'Keep Both'],
                  ] as const
                ).map(([k, lbl]) => (
                  <Pressable
                    key={k}
                    onPress={() => setConflictStrategy(k)}
                    style={[
                      styles.pill,
                      { backgroundColor: conflictStrategy === k ? tokens.accent : tokens.surfaceInset },
                    ]}
                  >
                    <Text
                      style={{
                        color: conflictStrategy === k ? tokens.accentOnAccent : tokens.text,
                        fontSize: 12,
                        fontWeight: '600',
                      }}
                    >
                      {lbl}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </MorphSurface>
          )}

          {/* 11. SYNC & CONNECTED DEVICES */}
          {catKey === 'sync' && (
            <>
              <MorphSurface variant="elevated" style={styles.cardGap}>
                <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 15.5, marginBottom: 4 }}>
                  Hybrid Multi-Device Sync Centre
                </Text>
                <Text style={{ color: tokens.textSecondary, fontSize: 12.5, marginBottom: 10 }}>
                  Pair Desktop or Mobile via QR code, manage local Wi-Fi P2P + encrypted Drive sync, and resolve conflicts.
                </Text>
                <MorphButton
                  label="Open Sync & Connected Devices"
                  variant="primary"
                  onPress={() => nav.navigate('SyncCentre')}
                />
              </MorphSurface>

              <MorphSurface variant="card" style={styles.cardGap}>
                <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Background Backup Schedule</Text>
                <View style={styles.chipRow}>
                  {(
                    [
                      ['off', 'Off'],
                      ['manual', 'Manual'],
                      ['daily', 'Daily'],
                      ['weekly', 'Weekly'],
                    ] as const
                  ).map(([m, label]) => (
                    <Pressable
                      key={m}
                      onPress={() => applySyncPrefs({ mode: m })}
                      style={[
                        styles.pill,
                        { backgroundColor: activeSyncMode === m ? tokens.accent : tokens.surfaceInset },
                      ]}
                    >
                      <Text
                        style={{
                          color: activeSyncMode === m ? tokens.accentOnAccent : tokens.text,
                          fontSize: 12,
                          fontWeight: '700',
                        }}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {activeSyncMode !== 'off' && (
                  <View style={{ gap: 10, marginTop: 6 }}>
                    <View style={styles.chipRow}>
                      <Pressable
                        onPress={() => applySyncPrefs({ wifiOnly: true })}
                        style={[styles.pill, { backgroundColor: syncWifiOnly ? tokens.accent : tokens.surfaceInset }]}
                      >
                        <Text style={{ color: syncWifiOnly ? tokens.accentOnAccent : tokens.text, fontSize: 12, fontWeight: '600' }}>
                          Wi-Fi only
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => applySyncPrefs({ wifiOnly: false })}
                        style={[styles.pill, { backgroundColor: !syncWifiOnly ? tokens.accent : tokens.surfaceInset }]}
                      >
                        <Text style={{ color: !syncWifiOnly ? tokens.accentOnAccent : tokens.text, fontSize: 12, fontWeight: '600' }}>
                          Wi-Fi & mobile data
                        </Text>
                      </Pressable>
                    </View>

                    <View style={styles.switchRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 13 }}>
                          Sync only while charging
                        </Text>
                      </View>
                      <Switch
                        value={syncChargingOnly}
                        onValueChange={(v) => applySyncPrefs({ chargingOnly: v })}
                        trackColor={{ true: tokens.accent }}
                      />
                    </View>

                    <View style={{ backgroundColor: tokens.surfaceInset, padding: 10, borderRadius: 10, gap: 4 }}>
                      <Text style={{ color: tokens.text, fontSize: 12, fontWeight: '700' }}>
                        Status:{' '}
                        {syncStatusLabel === 'syncing'
                          ? 'Syncing now…'
                          : syncStatusLabel === 'succeeded'
                          ? 'Up to date'
                          : syncStatusLabel === 'failed'
                          ? 'Needs attention'
                          : 'Ready'}
                      </Text>
                      <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                        Last synced: {settings.lastSyncedAt ? formatReadableDate(settings.lastSyncedAt) : 'Not synced yet'}
                      </Text>
                      {!!syncErrorText && syncStatusLabel === 'failed' && (
                        <Text style={{ color: tokens.danger, fontSize: 11.5 }}>{syncErrorText}</Text>
                      )}
                      {syncFailedItems.length > 0 && syncStatusLabel === 'failed' && (
                        <Text style={{ color: tokens.warning, fontSize: 11.5 }}>
                          Pending: {syncFailedItems.join(', ')}
                        </Text>
                      )}
                    </View>

                    <MorphButton
                      label={syncStatusLabel === 'syncing' ? 'Syncing…' : syncStatusLabel === 'failed' ? 'Retry Sync Now' : 'Sync Now'}
                      variant="primary"
                      compact
                      disabled={syncStatusLabel === 'syncing'}
                      onPress={handleTriggerSyncNow}
                    />
                  </View>
                )}
              </MorphSurface>
            </>
          )}

          {/* 12. STORAGE & DATA */}
          {catKey === 'storage' && (
            <MorphSurface variant="card" style={{ gap: 10 }}>
              <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14.5 }}>
                Local Storage & Caches
              </Text>
              <Text style={{ color: tokens.textMuted, fontSize: 12.5 }}>
                Notes, audio recordings and credentials remain safely on this device. Clearing thumbnail cache only removes temporary website preview images.
              </Text>
              <MorphButton
                label="Clear Link Preview Image Cache"
                variant="soft"
                icon={<Trash2 size={15} color={tokens.accent} />}
                onPress={async () => {
                  try {
                    const dir = new Directory(Paths.document, 'link_cache');
                    if (dir.exists) dir.delete();
                    setBusyMsg('Link preview image cache cleared.');
                  } catch {
                    setBusyMsg('Thumbnail cache is already clean.');
                  }
                }}
              />
            </MorphSurface>
          )}

          {/* 13. ACCESSIBILITY */}
          {catKey === 'accessibility' && (
            <MorphSurface variant="card" style={styles.cardGap}>
              <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Text Scale</Text>
              <View style={styles.chipRow}>
                {[
                  { label: 'Compact', val: 0.9 },
                  { label: 'Default', val: 1.0 },
                  { label: 'Large', val: 1.12 },
                  { label: 'XL', val: 1.24 },
                ].map((s) => (
                  <Pressable
                    key={s.label}
                    onPress={() => updateSettings({ textScale: s.val })}
                    style={[
                      styles.pill,
                      {
                        backgroundColor:
                          Math.abs(settings.textScale - s.val) < 0.02 ? tokens.accent : tokens.surfaceInset,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: Math.abs(settings.textScale - s.val) < 0.02 ? tokens.accentOnAccent : tokens.text,
                        fontSize: 12,
                        fontWeight: '600',
                      }}
                    >
                      {s.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.text, fontWeight: '600' }}>Reduced Motion</Text>
                  <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                    Minimise transitions and blur effects for maximum speed
                  </Text>
                </View>
                <Switch
                  value={Boolean(settings.reducedMotion)}
                  onValueChange={(v) => updateSettings({ reducedMotion: v })}
                  trackColor={{ true: tokens.accent }}
                />
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.text, fontWeight: '600' }}>Touch Haptics</Text>
                  <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                    Subtle feedback on intentional taps and wrong PIN alerts
                  </Text>
                </View>
                <Switch
                  value={settings.hapticsEnabled ?? true}
                  onValueChange={(v) => updateSettings({ hapticsEnabled: v })}
                  trackColor={{ true: tokens.accent }}
                />
              </View>
            </MorphSurface>
          )}

          {/* 14. ADVANCED */}
          {catKey === 'advanced' && (
            <MorphSurface variant="card" style={{ gap: 10 }}>
              <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Surface Shadow Level</Text>
              <View style={styles.chipRow}>
                {[0, 0.5, 1, 1.25].map((sh) => (
                  <Pressable
                    key={sh}
                    onPress={() => updateSettings({ shadowIntensity: sh })}
                    style={[
                      styles.pill,
                      {
                        backgroundColor:
                          Math.abs((settings.shadowIntensity ?? 1) - sh) < 0.1
                            ? tokens.accent
                            : tokens.surfaceInset,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color:
                          Math.abs((settings.shadowIntensity ?? 1) - sh) < 0.1
                            ? tokens.accentOnAccent
                            : tokens.text,
                        fontSize: 12,
                        fontWeight: '600',
                      }}
                    >
                      {sh === 0 ? 'Flat' : sh === 0.5 ? 'Subtle' : sh === 1 ? 'Standard' : 'Rich'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </MorphSurface>
          )}

          {/* 15. ABOUT */}
          {catKey === 'about' && (
            <MorphSurface variant="card">
              <View style={styles.profileRow}>
                <Image source={require('../../assets/icon.png')} style={{ width: 52, height: 52 }} contentFit="contain" />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.text, fontSize: 17, fontWeight: '700', fontFamily: tokens.fontFamily }}>
                    MySpace
                  </Text>
                  <Text style={{ color: tokens.textSecondary, fontSize: 12.5, marginTop: 2 }}>
                    Offline-first Notes, Links, Audio, Calendar, Birthdays & Vault · v2.2.0
                  </Text>
                </View>
              </View>
            </MorphSurface>
          )}
        </ScrollView>

        {/* Home Section Arrangement Modal */}
        <Modal
          visible={homeOrderOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setHomeOrderOpen(false)}
        >
          <Pressable style={styles.modalBackdrop} onPress={() => setHomeOrderOpen(false)}>
            <Pressable onPress={(e) => e.stopPropagation()}>
              <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
                <View style={styles.modalHeader}>
                  <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 17 }}>
                    Home Dashboard Sections
                  </Text>
                  <Pressable onPress={() => setHomeOrderOpen(false)}>
                    <X size={20} color={tokens.textMuted} />
                  </Pressable>
                </View>
                {settings.homeSectionsOrder.map((id, idx) => {
                  const visible = !settings.hiddenHomeSections.includes(id);
                  return (
                    <View key={id} style={styles.orderRow}>
                      <Pressable
                        onPress={() => {
                          const nextHidden = visible
                            ? [...settings.hiddenHomeSections, id]
                            : settings.hiddenHomeSections.filter((x) => x !== id);
                          updateSettings({ hiddenHomeSections: nextHidden });
                        }}
                        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}
                      >
                        <View
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: 5,
                            backgroundColor: visible ? tokens.accent : tokens.surfaceInset,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {visible && <Check size={12} color={tokens.accentOnAccent} />}
                        </View>
                        <Text style={{ color: visible ? tokens.text : tokens.textMuted, fontSize: 13.5, fontWeight: '600' }}>
                          {HOME_SECTION_LABELS[id]}
                        </Text>
                      </Pressable>
                      <Pressable onPress={() => moveHomeSection(idx, -1)} style={{ padding: 6 }}>
                        <ArrowUp size={16} color={tokens.textMuted} />
                      </Pressable>
                      <Pressable onPress={() => moveHomeSection(idx, 1)} style={{ padding: 6 }}>
                        <ArrowDown size={16} color={tokens.textMuted} />
                      </Pressable>
                    </View>
                  );
                })}
              </MorphSurface>
            </Pressable>
          </Pressable>
        </Modal>

        {/* Backup Export Passphrase Modal */}
        <Modal
          visible={Boolean(passphraseModalMode)}
          transparent
          animationType="fade"
          onRequestClose={() => setPassphraseModalMode(null)}
        >
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalBackdrop}>
            <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
              <View style={styles.modalHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Lock size={18} color={tokens.accent} />
                  <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 17 }}>
                    {passphraseModalMode === 'zip_share' ? 'Export Encrypted ZIP' : 'Google Drive Backup'}
                  </Text>
                </View>
                <Pressable onPress={() => setPassphraseModalMode(null)}>
                  <X size={19} color={tokens.textMuted} />
                </Pressable>
              </View>
              <Text style={{ color: tokens.textSecondary, fontSize: 12.5, marginBottom: 10 }}>
                Enter a backup passphrase so your encrypted Credentials Vault can also be restored on another device (leave blank to omit Vault entries).
              </Text>
              <TextInput
                value={backupPassphrase}
                onChangeText={setBackupPassphrase}
                secureTextEntry
                placeholder="Backup passphrase (optional)…"
                placeholderTextColor={tokens.textMuted}
                style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
              />
              <View style={[styles.rowGap, { justifyContent: 'flex-end', marginTop: 12 }]}>
                <MorphButton label="Cancel" variant="ghost" compact onPress={() => setPassphraseModalMode(null)} />
                <MorphButton
                  label={
                    passphraseModalMode === 'zip_share'
                      ? 'Export & Share'
                      : passphraseModalMode === 'gdrive_upload'
                      ? 'Upload ZIP'
                      : 'Save to Google Drive'
                  }
                  variant="primary"
                  compact
                  onPress={async () => {
                    const mode = passphraseModalMode;
                    const pass = backupPassphrase;
                    setPassphraseModalMode(null);
                    try {
                      if (mode === 'gdrive_upload') {
                        const res = await uploadBackupToGoogleDrive({
                          passphrase: pass,
                          onProgress: (pct, lbl) => {
                            setProgressPct(pct);
                            setProgressLabel(lbl);
                          },
                        });
                        setBusyMsg(`Uploaded ${res.name} (${formatBytes(res.sizeBytes)}) to Google Drive.`);
                      } else if (mode === 'gdrive_saf_new' || mode === 'gdrive_saf_update') {
                        const res = await saveBackupViaGoogleDrivePicker({
                          passphrase: pass,
                          existingUri: mode === 'gdrive_saf_update' ? settings.googleDriveSafUri : null,
                          forceChooseLocation: mode === 'gdrive_saf_new',
                          onProgress: (pct, lbl) => {
                            setProgressPct(pct);
                            setProgressLabel(lbl);
                          },
                        });
                        if (!res.canceled && res.uri) {
                          await updateSettings({
                            googleDriveSafUri: res.uri,
                            googleDriveSafName: res.displayName ?? 'myspace_backup.zip',
                            lastSyncedAt: Date.now(),
                          });
                          setBusyMsg(`Saved ${res.displayName ?? 'backup'} to Google Drive.`);
                        }
                      } else {
                        const res = await exportAndShareBackup({
                          passphrase: pass,
                          onProgress: (pct, lbl) => {
                            setProgressPct(pct);
                            setProgressLabel(lbl);
                          },
                        });
                        setBusyMsg(`Exported ${res.fileName} (${res.recordCount} items).`);
                      }
                    } catch (e) {
                      showError(e, 'backup');
                    } finally {
                      setProgressPct(null);
                      setProgressLabel('');
                    }
                  }}
                />
              </View>
            </MorphSurface>
          </KeyboardAvoidingView>
        </Modal>

        {/* Backup Preview & Restore Modal */}
        <Modal
          visible={Boolean(restorePreview)}
          transparent
          animationType="slide"
          onRequestClose={() => setRestorePreview(null)}
        >
          {restorePreview && (
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalBackdrop}>
              <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
                <View style={styles.modalHeader}>
                  <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 17 }} numberOfLines={1}>
                    Backup Preview
                  </Text>
                  <Pressable onPress={() => setRestorePreview(null)}>
                    <X size={19} color={tokens.textMuted} />
                  </Pressable>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  <CheckCircle2 size={15} color={tokens.success} />
                  <Text style={{ color: tokens.success, fontWeight: '700', fontSize: 12.5 }}>
                    Archive Verified
                  </Text>
                </View>
                <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 13.5 }}>
                  {restorePreview.name} · {formatBytes(restorePreview.sizeBytes)}
                </Text>
                <Text style={{ color: tokens.textSecondary, fontSize: 12.5, marginTop: 4, marginBottom: 10 }}>
                  Notes: {restorePreview.counts.notes} · Attachments: {restorePreview.counts.attachments} · Checklists: {restorePreview.counts.checklists} · Events: {restorePreview.counts.calendarEvents} · Vault: {restorePreview.counts.vaultEntries}
                </Text>
                {restorePreview.encryptedWithPassphrase && (
                  <TextInput
                    value={restorePassphrase}
                    onChangeText={setRestorePassphrase}
                    secureTextEntry
                    placeholder="Enter backup passphrase to unlock Vault…"
                    placeholderTextColor={tokens.textMuted}
                    style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                  />
                )}
                <View style={[styles.rowGap, { justifyContent: 'flex-end', marginTop: 12 }]}>
                  <MorphButton label="Cancel" variant="ghost" compact onPress={() => setRestorePreview(null)} />
                  <MorphButton
                    label="Restore Now"
                    variant="primary"
                    compact
                    onPress={async () => {
                      try {
                        setProgressLabel('Restoring backup…');
                        setProgressPct(0.5);
                        const res = await restorePickedBackup({
                          uri: restorePreview.uri,
                          kind: restorePreview.kind,
                          strategy: conflictStrategy,
                          passphrase: restorePassphrase,
                        });
                        setRestorePreview(null);
                        bumpAll();
                        setBusyMsg(`Restored ${res.importedNotes} notes (${res.importedTotal} items).`);
                      } catch (e) {
                        showError(e, 'backup');
                      } finally {
                        setProgressPct(null);
                        setProgressLabel('');
                      }
                    }}
                  />
                </View>
              </MorphSurface>
            </KeyboardAvoidingView>
          )}
        </Modal>

        {/* Google Drive Remote Backups Picker */}
        <Modal
          visible={driveFilesModal}
          transparent
          animationType="slide"
          onRequestClose={() => {
            setDriveFilesModal(false);
            setDriveRestoreItem(null);
          }}
        >
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalBackdrop}>
            <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
              <View style={styles.modalHeader}>
                <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 17 }}>
                  Google Drive Backups
                </Text>
                <Pressable
                  onPress={() => {
                    setDriveFilesModal(false);
                    setDriveRestoreItem(null);
                  }}
                >
                  <X size={19} color={tokens.textMuted} />
                </Pressable>
              </View>
              {driveFiles.length === 0 ? (
                <Text style={{ color: tokens.textSecondary, fontSize: 13, marginBottom: 10 }}>
                  No MySpace backups found in your Google Drive app folder yet.
                </Text>
              ) : (
                <ScrollView style={{ maxHeight: 240 }}>
                  {driveFiles.map((f) => {
                    const selected = driveRestoreItem?.id === f.id;
                    return (
                      <Pressable
                        key={f.id}
                        onPress={() => setDriveRestoreItem(f)}
                        style={{
                          padding: 10,
                          borderRadius: 10,
                          marginBottom: 6,
                          backgroundColor: selected ? tokens.accentSoft : tokens.surfaceInset,
                        }}
                      >
                        <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 13 }}>{f.name}</Text>
                        <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                          {formatBytes(f.sizeBytes)} · {new Date(f.modifiedTime).toLocaleString()}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}
              {driveRestoreItem && (
                <View style={{ marginTop: 8, gap: 8 }}>
                  <TextInput
                    value={driveRestorePass}
                    onChangeText={setDriveRestorePass}
                    secureTextEntry
                    placeholder="Passphrase (if encrypted)…"
                    placeholderTextColor={tokens.textMuted}
                    style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                  />
                  <MorphButton
                    label={`Restore ${driveRestoreItem.name}`}
                    variant="primary"
                    onPress={async () => {
                      const target = driveRestoreItem;
                      setDriveFilesModal(false);
                      setDriveRestoreItem(null);
                      try {
                        setProgressLabel('Downloading & verifying Google Drive backup…');
                        setProgressPct(0.5);
                        const res = await restoreBackupFromGoogleDrive({
                          fileId: target.id,
                          strategy: conflictStrategy,
                          passphrase: driveRestorePass,
                        });
                        bumpAll();
                        setBusyMsg(`Restored ${res.importedNotes} notes (${res.importedTotal} items).`);
                      } catch (e) {
                        showError(e, 'backup');
                      } finally {
                        setProgressPct(null);
                        setProgressLabel('');
                      }
                    }}
                  />
                </View>
              )}
            </MorphSurface>
          </KeyboardAvoidingView>
        </Modal>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
  },
  scrollPad: {
    paddingHorizontal: 16,
    paddingBottom: 100,
  },
  previewBanner: {
    marginBottom: 16,
  },
  previewActions: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'flex-end',
  },
  secLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 8,
    marginTop: 6,
  },
  subLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    marginBottom: 7,
    marginTop: 6,
  },
  cardGap: {
    marginBottom: 16,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    fontSize: 14,
    marginBottom: 4,
  },
  morphRow: {
    gap: 10,
    paddingRight: 8,
  },
  morphCard: {
    width: 148,
    height: 112,
  },
  morphHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  activeTag: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  accentDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
    marginTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 10,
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
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
});
