import { getDatabase } from './database';
import { DEFAULT_STUDIO_CONFIG } from './settingsRepo';
import {
  HomeSectionId,
  StudioLayoutConfig,
  StudioProfile,
} from '../types/models';
import { createId } from '../utils/id';

export type StudioPresetId = StudioLayoutConfig['presetId'];

interface StudioProfileRow {
  id: string;
  name: string;
  preset_id: string;
  config_json: string;
  is_active: number;
  created_at: number;
  updated_at: number;
}

export const ALL_HOME_SECTIONS: HomeSectionId[] = [
  'quick_shortcuts',
  'pinned_notes',
  'daily_journal',
  'upcoming_events',
  'sticky_preview',
  'recent_notes',
  'favourites',
  'recent_sections',
];

export const ALL_SHORTCUT_IDS: string[] = [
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
];

export const STUDIO_PRESETS: Array<{
  id: StudioPresetId;
  label: string;
  description: string;
  config: StudioLayoutConfig;
}> = [
  {
    id: 'classic',
    label: 'Classic',
    description: 'Warm notebook balance with shortcuts, pinned notes and events.',
    config: { ...DEFAULT_STUDIO_CONFIG, presetId: 'classic' },
  },
  {
    id: 'minimal',
    label: 'Minimal',
    description: 'Quiet uncluttered surface focusing purely on core notes.',
    config: {
      ...DEFAULT_STUDIO_CONFIG,
      presetId: 'minimal',
      hiddenSections: ['sticky_preview', 'upcoming_events', 'favourites', 'recent_sections'],
      cornerRadius: 16,
      cardPadding: 14,
      cardSpacing: 14,
      shadowStrength: 0.4,
      gridColumns: 2,
    },
  },
  {
    id: 'compact',
    label: 'Compact',
    description: 'Tight card rhythm showing maximum information per screen.',
    config: {
      ...DEFAULT_STUDIO_CONFIG,
      presetId: 'compact',
      cornerRadius: 12,
      cardPadding: 10,
      cardSpacing: 8,
      shadowStrength: 0.65,
      gridColumns: 3,
      sectionSizes: {
        quick_shortcuts: 'sm',
        pinned_notes: 'sm',
        recent_notes: 'sm',
      },
    },
  },
  {
    id: 'spacious',
    label: 'Spacious',
    description: 'Editorial breathing room with generous radius and calm whitespace.',
    config: {
      ...DEFAULT_STUDIO_CONFIG,
      presetId: 'spacious',
      cornerRadius: 24,
      cardPadding: 18,
      cardSpacing: 16,
      shadowStrength: 0.9,
      gridColumns: 2,
      sectionSizes: {
        pinned_notes: 'lg',
        recent_notes: 'lg',
      },
    },
  },
  {
    id: 'productivity',
    label: 'Productivity',
    description: 'Calendar, sticky board and shortcuts elevated to the top.',
    config: {
      ...DEFAULT_STUDIO_CONFIG,
      presetId: 'productivity',
      homeSections: [
        'quick_shortcuts',
        'upcoming_events',
        'sticky_preview',
        'pinned_notes',
        'recent_notes',
        'daily_journal',
        'favourites',
        'recent_sections',
      ],
      gridColumns: 3,
      cornerRadius: 14,
    },
  },
  {
    id: 'journal',
    label: 'Journal-Focused',
    description: 'Brings daily reflection, memories and gratitude front and centre.',
    config: {
      ...DEFAULT_STUDIO_CONFIG,
      presetId: 'journal',
      homeSections: [
        'daily_journal',
        'quick_shortcuts',
        'pinned_notes',
        'recent_notes',
        'upcoming_events',
        'favourites',
        'sticky_preview',
        'recent_sections',
      ],
      hiddenSections: ['sticky_preview'],
      cornerRadius: 22,
      cardPadding: 16,
    },
  },
  {
    id: 'dashboard',
    label: 'Dashboard',
    description: 'Multi-panel overview with all widgets and collections visible.',
    config: {
      ...DEFAULT_STUDIO_CONFIG,
      presetId: 'dashboard',
      hiddenSections: [],
      gridColumns: 3,
      cornerRadius: 16,
      cardPadding: 12,
      cardSpacing: 10,
    },
  },
  {
    id: 'custom',
    label: 'Custom',
    description: 'Your personal arrangement and spacing profile.',
    config: { ...DEFAULT_STUDIO_CONFIG, presetId: 'custom' },
  },
];

export function clampStudioConfig(raw: Partial<StudioLayoutConfig> | null | undefined): StudioLayoutConfig {
  const base = { ...DEFAULT_STUDIO_CONFIG, ...(raw ?? {}) };
  const mergedSections: HomeSectionId[] = Array.isArray(base.homeSections)
    ? [
        ...base.homeSections.filter((s): s is HomeSectionId => ALL_HOME_SECTIONS.includes(s)),
        ...ALL_HOME_SECTIONS.filter((s) => !base.homeSections?.includes(s)),
      ]
    : [...ALL_HOME_SECTIONS];

  const hiddenRaw = Array.isArray(base.hiddenSections) ? base.hiddenSections : [];
  // Safety guarantee: never allow ALL sections to be hidden simultaneously
  const safeHidden =
    hiddenRaw.length >= mergedSections.length
      ? hiddenRaw.filter((x) => x !== 'quick_shortcuts' && x !== 'recent_notes')
      : hiddenRaw;

  const mergedShortcuts = Array.isArray(base.shortcutOrder)
    ? [
        ...base.shortcutOrder.filter((id) => ALL_SHORTCUT_IDS.includes(id)),
        ...ALL_SHORTCUT_IDS.filter((id) => !base.shortcutOrder?.includes(id)),
      ]
    : [...ALL_SHORTCUT_IDS];

  return {
    presetId: base.presetId ?? 'custom',
    homeSections: mergedSections,
    hiddenSections: safeHidden,
    sectionSizes: base.sectionSizes ?? {},
    shortcutOrder: mergedShortcuts,
    desktopSidebarCollapsed: Boolean(base.desktopSidebarCollapsed),
    desktopSplitRatio: Math.max(0.24, Math.min(0.5, Number(base.desktopSplitRatio ?? 0.34))),
    accentOverrideHex:
      typeof base.accentOverrideHex === 'string' && /^#[0-9A-Fa-f]{6}$/.test(base.accentOverrideHex)
        ? base.accentOverrideHex
        : null,
    cornerRadius: Math.max(6, Math.min(30, Math.round(Number(base.cornerRadius ?? 18)))),
    cardPadding: Math.max(8, Math.min(24, Math.round(Number(base.cardPadding ?? 14)))),
    cardSpacing: Math.max(6, Math.min(24, Math.round(Number(base.cardSpacing ?? 12)))),
    shadowStrength: Math.max(0, Math.min(1.5, Number(base.shadowStrength ?? 1))),
    transparency: Math.max(0.55, Math.min(1, Number(base.transparency ?? 0.9))),
    gridColumns: Math.max(1, Math.min(3, Math.round(Number(base.gridColumns ?? 2)))) as 1 | 2 | 3,
  };
}

export function exportStudioConfigJson(config: StudioLayoutConfig): string {
  return JSON.stringify({ myspaceStudioVersion: 1, config: clampStudioConfig(config) }, null, 2);
}

export function parseAndValidateStudioConfigJson(raw: string): StudioLayoutConfig | null {
  try {
    const parsed = JSON.parse(raw);
    const candidate = parsed?.config ?? parsed;
    if (!candidate || typeof candidate !== 'object') return null;
    return clampStudioConfig(candidate as Partial<StudioLayoutConfig>);
  } catch {
    return null;
  }
}

function mapProfileRow(r: StudioProfileRow): StudioProfile {
  let cfg = DEFAULT_STUDIO_CONFIG;
  try {
    cfg = clampStudioConfig(JSON.parse(r.config_json));
  } catch {
    cfg = DEFAULT_STUDIO_CONFIG;
  }
  return {
    id: r.id,
    name: r.name,
    presetId: (r.preset_id as StudioPresetId) || 'custom',
    config: cfg,
    isActive: Boolean(r.is_active),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listStudioProfiles(): Promise<StudioProfile[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<StudioProfileRow>(
    'SELECT * FROM studio_profiles ORDER BY is_active DESC, updated_at DESC',
  );
  return rows.map(mapProfileRow);
}

export async function saveStudioProfile(input: {
  id?: string;
  name: string;
  presetId: StudioPresetId;
  config: StudioLayoutConfig;
  setActive?: boolean;
}): Promise<StudioProfile> {
  const db = await getDatabase();
  const now = Date.now();
  const id = input.id ?? createId('stu');
  const existing = await db.getFirstAsync<{ created_at: number }>(
    'SELECT created_at FROM studio_profiles WHERE id = ?',
    id,
  );
  const clamped = clampStudioConfig(input.config);
  const makeActive = input.setActive ?? true;
  await db.withTransactionAsync(async () => {
    if (makeActive) {
      await db.runAsync('UPDATE studio_profiles SET is_active = 0');
    }
    await db.runAsync(
      `INSERT OR REPLACE INTO studio_profiles
        (id, name, preset_id, config_json, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.name.trim() || 'Custom Profile',
      input.presetId,
      JSON.stringify(clamped),
      makeActive ? 1 : 0,
      existing?.created_at ?? now,
      now,
    );
  });
  return {
    id,
    name: input.name.trim() || 'Custom Profile',
    presetId: input.presetId,
    config: clamped,
    isActive: makeActive,
    createdAt: existing?.created_at ?? now,
    updatedAt: now,
  };
}

export async function activateStudioProfile(id: string): Promise<StudioProfile | null> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE studio_profiles SET is_active = 0');
    await db.runAsync(
      'UPDATE studio_profiles SET is_active = 1, updated_at = ? WHERE id = ?',
      Date.now(),
      id,
    );
  });
  const row = await db.getFirstAsync<StudioProfileRow>(
    'SELECT * FROM studio_profiles WHERE id = ?',
    id,
  );
  return row ? mapProfileRow(row) : null;
}

export async function deleteStudioProfile(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM studio_profiles WHERE id = ?', id);
}
