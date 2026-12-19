import { getDatabase } from './database';
import { AppSettings, StudioLayoutConfig, WidgetConfig } from '../types/models';

export const DEFAULT_STUDIO_CONFIG: StudioLayoutConfig = {
  presetId: 'classic',
  homeSections: [
    'quick_shortcuts',
    'pinned_notes',
    'daily_journal',
    'upcoming_events',
    'sticky_preview',
    'recent_notes',
    'favourites',
    'recent_sections',
  ],
  hiddenSections: [],
  sectionSizes: {},
  shortcutOrder: [
    'notes',
    'journal',
    'gratitude',
    'memories',
    'stories',
    'checklists',
    'audio',
    'stickies',
    'links',
    'calendar',
    'birthdays',
    'widgets',
  ],
  desktopSidebarCollapsed: false,
  desktopSplitRatio: 0.34,
  accentOverrideHex: null,
  cornerRadius: 18,
  cardPadding: 14,
  cardSpacing: 12,
  shadowStrength: 1,
  transparency: 0.9,
  gridColumns: 2,
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  userName: 'Friend',
  profileAvatarUri: null,
  themeMode: 'light',
  morphismStyle: 'skeuomorphic',
  accentId: 'amber',
  customAccentHex: null,
  fontFamily: 'system',
  textScale: 1,
  cornerRadius: 18,
  cardDensity: 'balanced',
  transparencyLevel: 0.9,
  shadowIntensity: 1,
  reducedMotion: false,
  notesLayout: 'comfortable',
  notesPreviewMode: 'title_preview',
  notesColumns: 2,
  notesCardSize: 'md',
  notesCardSpacing: 12,
  showThumbnails: true,
  showMetadata: true,
  notesSortBy: 'pinned_first',
  notesPinnedFirst: true,
  folderSortOverrides: {},
  noteOpenMode: 'read',
  lastNoteWasEditing: false,
  primaryTabs: ['Home', 'Notes', 'Calendar', 'Vault', 'Settings'],
  homeSectionsOrder: DEFAULT_STUDIO_CONFIG.homeSections,
  hiddenHomeSections: [],
  quickShortcutsExpanded: false,
  checklistsPreviewExpanded: false,
  checklistSortPreference: 'updated_desc',
  shortcutOrder: DEFAULT_STUDIO_CONFIG.shortcutOrder,
  calendarWeekStart: 1,
  calendarDefaultView: 'monthly',
  calendarCellDesign: 'pills',
  calendarDensity: 'compact',
  autoLockTimeoutSec: 60,
  relockOnBackground: true,
  privacyModeHideSwitcher: false,
  biometricEnabled: true,
  protectedNotificationPreviews: true,
  linkPreviewsNetworkEnabled: true,
  hapticsEnabled: true,
  notificationPrefs: {
    calendar: true,
    notes: true,
    checklists: true,
    journal: true,
    custom: true,
    birthdays: true,
  },
  vaultBiometricPrompted: false,
  recentVaultIds: [],
  voiceTypingLanguage: 'auto',
  voiceHindiScript: 'devanagari',
  voiceOnlineConsentGranted: false,
  syncTransportMode: 'disabled',
  syncFrequency: 'manual',
  syncVaultOptIn: false,
  attachmentDownloadMode: 'wifi_only',
  googleDriveConnectedEmail: null,
  googleDriveSafUri: null,
  googleDriveSafName: null,
  cloudSyncEnabled: false,
  cloudSyncMode: 'off',
  cloudSyncWifiOnly: true,
  cloudSyncChargingOnly: false,
  cloudSyncLastStatus: 'idle',
  cloudSyncLastError: null,
  cloudSyncFailedItems: [],
  cloudSyncEndpoint: '',
  lastSyncedAt: null,
  autofillPromptDismissed: false,
  birthdayDefaultReminders: [0, 1440],
  studioConfig: DEFAULT_STUDIO_CONFIG,
  sampleDataDismissed: true,
};

export const DEFAULT_WIDGET_CONFIGS: WidgetConfig[] = [
  {
    id: 'w_quick_add',
    kind: 'quick_add',
    title: 'Quick Capture',
    size: 'medium',
    backgroundColor: '#FAF8F4',
    accentColor: '#B57424',
    theme: 'auto',
    transparency: 95,
    cornerStyle: 'rounded',
    showPreview: true,
    textSize: 'md',
    iconStyle: 'soft',
    visibleShortcuts: ['note', 'journal', 'memory', 'checklist', 'audio', 'voice', 'link'],
    boundItemId: null,
  },
  {
    id: 'w_pinned_note',
    kind: 'pinned_note',
    title: 'Pinned Note',
    size: 'medium',
    backgroundColor: '#F2EFFB',
    accentColor: '#6D68B5',
    theme: 'auto',
    transparency: 95,
    cornerStyle: 'rounded',
    showPreview: true,
    textSize: 'md',
    boundItemId: null,
  },
  {
    id: 'w_recent_notes',
    kind: 'recent_notes',
    title: 'Recent Notes',
    size: 'medium',
    backgroundColor: '#FAF6EE',
    accentColor: '#B57424',
    theme: 'auto',
    transparency: 95,
    cornerStyle: 'rounded',
    showPreview: true,
    textSize: 'md',
    boundItemId: null,
  },
  {
    id: 'w_daily_journal',
    kind: 'daily_journal',
    title: 'Daily Journal',
    size: 'medium',
    backgroundColor: '#FBF7F0',
    accentColor: '#5A7D5B',
    theme: 'auto',
    transparency: 95,
    cornerStyle: 'rounded',
    showPreview: true,
    textSize: 'md',
    boundItemId: null,
  },
  {
    id: 'w_sticky_notes',
    kind: 'sticky_notes',
    title: 'Sticky Board',
    size: 'small',
    backgroundColor: '#FFF3B0',
    accentColor: '#8B5A18',
    theme: 'light',
    transparency: 100,
    cornerStyle: 'rounded',
    showPreview: true,
    textSize: 'md',
    boundItemId: null,
  },
  {
    id: 'w_checklist',
    kind: 'checklist',
    title: 'Interactive Checklist',
    size: 'medium',
    backgroundColor: '#EEF5F0',
    accentColor: '#3E8473',
    theme: 'auto',
    transparency: 95,
    cornerStyle: 'rounded',
    showPreview: true,
    textSize: 'md',
    boundItemId: null,
  },
  {
    id: 'w_calendar',
    kind: 'calendar',
    title: 'Calendar',
    size: 'medium',
    backgroundColor: '#FAF6EE',
    accentColor: '#B57424',
    theme: 'light',
    transparency: 98,
    cornerStyle: 'rounded',
    showPreview: true,
    textSize: 'md',
    boundItemId: null,
  },
  {
    id: 'w_calendar_events',
    kind: 'calendar_events',
    title: 'Upcoming Events',
    size: 'medium',
    backgroundColor: '#FAF6EE',
    accentColor: '#B57424',
    theme: 'light',
    transparency: 98,
    cornerStyle: 'rounded',
    showPreview: true,
    textSize: 'md',
    boundItemId: null,
  },
  {
    id: 'w_quick_memory',
    kind: 'quick_memory',
    title: 'Memories',
    size: 'small',
    backgroundColor: '#FAF0F2',
    accentColor: '#A85C6F',
    theme: 'auto',
    transparency: 95,
    cornerStyle: 'rounded',
    showPreview: true,
    textSize: 'md',
    boundItemId: null,
  },
  {
    id: 'w_minimal_actions',
    kind: 'minimal_actions',
    title: 'Minimal Quick Actions',
    size: 'small',
    backgroundColor: '#FAF8F4',
    accentColor: '#B57424',
    theme: 'auto',
    transparency: 95,
    cornerStyle: 'pill',
    showPreview: true,
    textSize: 'sm',
    visibleShortcuts: ['note', 'audio', 'checklist', 'link'],
    boundItemId: null,
  },
  {
    id: 'w_audio_capture',
    kind: 'audio_capture',
    title: 'Audio Capture',
    size: 'small',
    backgroundColor: '#F3EFFA',
    accentColor: '#6D68B5',
    theme: 'auto',
    transparency: 95,
    cornerStyle: 'rounded',
    showPreview: true,
    textSize: 'md',
    boundItemId: null,
  },
  {
    id: 'w_saved_links',
    kind: 'saved_links',
    title: 'Saved Links',
    size: 'medium',
    backgroundColor: '#EEF4FA',
    accentColor: '#4A7B9D',
    theme: 'auto',
    transparency: 95,
    cornerStyle: 'rounded',
    showPreview: true,
    textSize: 'md',
    boundItemId: null,
  },
];

const SETTINGS_KEY = 'app_settings_v1';

export async function loadAppSettings(): Promise<AppSettings> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    SETTINGS_KEY,
  );
  if (!row) return { ...DEFAULT_APP_SETTINGS };
  try {
    const parsed = JSON.parse(row.value) as Partial<AppSettings>;
    return { ...DEFAULT_APP_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export async function saveAppSettings(settings: AppSettings): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
    SETTINGS_KEY,
    JSON.stringify(settings),
  );
}

export async function loadWidgetConfigs(): Promise<WidgetConfig[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ config_json: string }>(
    'SELECT config_json FROM widget_configs',
  );
  if (rows.length === 0) {
    for (const cfg of DEFAULT_WIDGET_CONFIGS) {
      await db.runAsync(
        'INSERT OR REPLACE INTO widget_configs (id, kind, config_json) VALUES (?, ?, ?)',
        cfg.id,
        cfg.kind,
        JSON.stringify(cfg),
      );
    }
    return DEFAULT_WIDGET_CONFIGS;
  }
  const byId = new Map<string, WidgetConfig>();
  for (const r of rows) {
    try {
      const parsed = JSON.parse(r.config_json) as WidgetConfig;
      byId.set(parsed.id, parsed);
    } catch {
      // Ignore malformed row
    }
  }
  return DEFAULT_WIDGET_CONFIGS.map((def) => byId.get(def.id) ?? def);
}

export async function saveWidgetConfig(config: WidgetConfig): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'INSERT OR REPLACE INTO widget_configs (id, kind, config_json) VALUES (?, ?, ?)',
    config.id,
    config.kind,
    JSON.stringify(config),
  );
}

export async function getRecentSearches(limit = 8): Promise<string[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ query: string }>(
    'SELECT query FROM recent_searches ORDER BY searched_at DESC LIMIT ?',
    limit,
  );
  return rows.map((r) => r.query);
}

export async function recordRecentSearch(query: string): Promise<void> {
  const q = query.trim();
  if (!q) return;
  const db = await getDatabase();
  await db.runAsync(
    'INSERT OR REPLACE INTO recent_searches (query, searched_at) VALUES (?, ?)',
    q,
    Date.now(),
  );
}

export async function clearRecentSearches(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM recent_searches');
}

export interface RecentSectionEntry {
  id: string;
  label: string;
  route: string;
  visitedAt: number;
}

const RECENT_SECTIONS_KEY = 'recent_sections_v1';

export async function getRecentSections(): Promise<RecentSectionEntry[]> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    RECENT_SECTIONS_KEY,
  );
  if (!row) return [];
  try {
    return JSON.parse(row.value) as RecentSectionEntry[];
  } catch {
    return [];
  }
}

export async function recordRecentSection(
  entry: Omit<RecentSectionEntry, 'visitedAt'>,
): Promise<RecentSectionEntry[]> {
  const existing = await getRecentSections();
  const next: RecentSectionEntry[] = [
    { ...entry, visitedAt: Date.now() },
    ...existing.filter((e) => e.id !== entry.id),
  ].slice(0, 6);
  const db = await getDatabase();
  await db.runAsync(
    'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
    RECENT_SECTIONS_KEY,
    JSON.stringify(next),
  );
  return next;
}
