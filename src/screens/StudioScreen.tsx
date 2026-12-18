import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Modal,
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
import { useNavigation } from '@react-navigation/native';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  Eye,
  EyeOff,
  FolderPlus,
  Layout,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import { useTheme } from '../theme/ThemeContext';
import { HomeSectionId, StudioLayoutConfig, StudioProfile } from '../types/models';
import { DEFAULT_STUDIO_CONFIG } from '../db/settingsRepo';
import {
  activateStudioProfile,
  clampStudioConfig,
  deleteStudioProfile,
  exportStudioConfigJson,
  listStudioProfiles,
  parseAndValidateStudioConfigJson,
  saveStudioProfile,
  STUDIO_PRESETS,
} from '../db/studioRepo';
import { MorphSurface } from '../components/common/MorphSurface';
import { MorphButton } from '../components/common/MorphButton';

const SECTION_LABELS: Record<HomeSectionId, string> = {
  quick_shortcuts: 'Quick Shortcuts',
  pinned_notes: 'Pinned Notes',
  daily_journal: 'Daily Journal Prompt',
  upcoming_events: 'Upcoming Events & Birthdays',
  sticky_preview: 'Sticky Note Preview',
  recent_notes: 'Recent Notes',
  favourites: 'Favourites',
  recent_sections: 'Recent Sections',
};

const STUDIO_ACCENTS = [null, '#B57424', '#6D68B5', '#3E8473', '#C25464', '#4A7B9D', '#C96A42'];

export function StudioScreen() {
  const { settings, tokens, updateSettings } = useTheme();
  const nav = useNavigation();

  const initialCfg = useMemo(
    () => clampStudioConfig(settings.studioConfig),
    [settings.studioConfig],
  );

  const [draft, setDraft] = useState<StudioLayoutConfig>(initialCfg);
  const [undoStack, setUndoStack] = useState<StudioLayoutConfig[]>([]);
  const [redoStack, setRedoStack] = useState<StudioLayoutConfig[]>([]);
  const [profiles, setProfiles] = useState<StudioProfile[]>([]);
  const [tab, setTab] = useState<'presets' | 'layout' | 'style'>('presets');
  const [selectedSection, setSelectedSection] = useState<HomeSectionId | null>(null);
  const [saveProfileModal, setSaveProfileModal] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [ioModal, setIoModal] = useState<'export' | 'import' | null>(null);
  const [importText, setImportText] = useState('');

  const loadProfiles = useCallback(async () => {
    setProfiles(await listStudioProfiles());
  }, []);

  useEffect(() => {
    loadProfiles();
  }, [loadProfiles]);

  const commitChange = (updater: (prev: StudioLayoutConfig) => StudioLayoutConfig) => {
    setDraft((prev) => {
      const next = clampStudioConfig(updater(prev));
      setUndoStack((u) => [...u.slice(-24), prev]);
      setRedoStack([]);
      return next;
    });
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, draft]);
    setUndoStack((u) => u.slice(0, -1));
    setDraft(previous);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, draft]);
    setRedoStack((r) => r.slice(0, -1));
    setDraft(next);
  };

  const applyStudioToApp = async (cfg: StudioLayoutConfig = draft) => {
    const clean = clampStudioConfig(cfg);
    await updateSettings({
      studioConfig: clean,
      homeSectionsOrder: clean.homeSections,
      hiddenHomeSections: clean.hiddenSections,
      shortcutOrder: clean.shortcutOrder,
      cornerRadius: clean.cornerRadius,
      transparencyLevel: clean.transparency,
      shadowIntensity: clean.shadowStrength,
      customAccentHex: clean.accentOverrideHex,
      notesColumns: clean.gridColumns >= 3 ? 3 : 2,
    });
    nav.goBack();
  };

  const moveSection = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= draft.homeSections.length) return;
    commitChange((prev) => {
      const nextArr = [...prev.homeSections];
      const [moved] = nextArr.splice(idx, 1);
      nextArr.splice(target, 0, moved);
      return { ...prev, presetId: 'custom', homeSections: nextArr };
    });
  };

  const toggleSectionVisibility = (secId: HomeSectionId) => {
    commitChange((prev) => {
      const isHidden = prev.hiddenSections.includes(secId);
      const nextHidden = isHidden
        ? prev.hiddenSections.filter((s) => s !== secId)
        : [...prev.hiddenSections, secId];
      return { ...prev, presetId: 'custom', hiddenSections: nextHidden };
    });
  };

  const previewAccent = draft.accentOverrideHex || tokens.accent;

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        {/* Top Bar */}
        <View style={styles.header}>
          <Pressable
            onPress={() => nav.goBack()}
            style={[styles.iconBtn, { backgroundColor: tokens.surface }]}
          >
            <ArrowLeft size={18} color={tokens.text} />
          </Pressable>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={[styles.title, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
              MySpace Studio
            </Text>
            <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
              Live Visual Layout Editor · Edit Mode
            </Text>
          </View>
          <View style={styles.headerRight}>
            <Pressable
              onPress={handleUndo}
              disabled={undoStack.length === 0}
              style={[
                styles.iconBtn,
                { backgroundColor: tokens.surface, opacity: undoStack.length > 0 ? 1 : 0.4 },
              ]}
            >
              <Undo2 size={16} color={tokens.text} />
            </Pressable>
            <Pressable
              onPress={handleRedo}
              disabled={redoStack.length === 0}
              style={[
                styles.iconBtn,
                { backgroundColor: tokens.surface, opacity: redoStack.length > 0 ? 1 : 0.4 },
              ]}
            >
              <Redo2 size={16} color={tokens.text} />
            </Pressable>
            <Pressable
              onPress={() => applyStudioToApp()}
              style={[styles.applyBtn, { backgroundColor: previewAccent }]}
            >
              <Check size={15} color="#FFF" />
              <Text style={{ color: '#FFF', fontWeight: '700', fontSize: 12.5 }}>Apply</Text>
            </Pressable>
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
          {/* Live Interactive Miniature Preview */}
          <MorphSurface
            variant="elevated"
            radius={draft.cornerRadius}
            style={{
              marginBottom: 14,
              padding: draft.cardPadding,
              opacity: Math.max(0.75, draft.transparency),
            }}
          >
            <View style={styles.previewHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Sparkles size={14} color={previewAccent} />
                <Text style={{ color: previewAccent, fontSize: 11, fontWeight: '800', letterSpacing: 0.7 }}>
                  LIVE HOME PREVIEW
                </Text>
              </View>
              <Text style={{ color: tokens.textMuted, fontSize: 11 }}>
                {draft.gridColumns} cols · {draft.cornerRadius}px radius
              </Text>
            </View>

            <View style={{ gap: Math.max(4, Math.round(draft.cardSpacing * 0.55)) }}>
              {draft.homeSections
                .filter((id) => !draft.hiddenSections.includes(id))
                .slice(0, 5)
                .map((id) => {
                  const sz = draft.sectionSizes[id] ?? 'standard';
                  const isSelected = selectedSection === id;
                  const idx = draft.homeSections.indexOf(id);
                  return (
                    <Pressable
                      key={id}
                      onLongPress={() => setSelectedSection(id)}
                      onPress={() => setSelectedSection(isSelected ? null : id)}
                      style={[
                        styles.previewCard,
                        {
                          borderRadius: Math.max(8, Math.round(draft.cornerRadius * 0.65)),
                          padding: Math.max(7, Math.round(draft.cardPadding * 0.65)),
                          backgroundColor: tokens.surfaceInset,
                          borderWidth: isSelected ? 1.5 : 1,
                          borderColor: isSelected ? previewAccent : tokens.border,
                        },
                      ]}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                          <View
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: 4,
                              backgroundColor: previewAccent,
                            }}
                          />
                          <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 12 }} numberOfLines={1}>
                            {SECTION_LABELS[id]}
                          </Text>
                          <Text style={{ color: tokens.textMuted, fontSize: 10 }}>({sz})</Text>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 4 }}>
                          <Pressable onPress={() => moveSection(idx, -1)} hitSlop={6} style={{ padding: 2 }}>
                            <ArrowUp size={13} color={tokens.textSecondary} />
                          </Pressable>
                          <Pressable onPress={() => moveSection(idx, 1)} hitSlop={6} style={{ padding: 2 }}>
                            <ArrowDown size={13} color={tokens.textSecondary} />
                          </Pressable>
                        </View>
                      </View>
                      {id === 'quick_shortcuts' && (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                          {draft.shortcutOrder.slice(0, draft.gridColumns * 2).map((sc) => (
                            <View
                              key={sc}
                              style={{
                                width: `${Math.floor(94 / draft.gridColumns)}%`,
                                paddingVertical: 4,
                                borderRadius: 6,
                                backgroundColor: tokens.surface,
                                alignItems: 'center',
                              }}
                            >
                              <Text style={{ color: tokens.textSecondary, fontSize: 9.5, fontWeight: '600' }}>
                                {sc}
                              </Text>
                            </View>
                          ))}
                        </View>
                      )}
                    </Pressable>
                  );
                })}
            </View>
          </MorphSurface>

          {/* Studio Mode Tabs */}
          <View style={styles.tabRow}>
            {(
              [
                ['presets', 'Presets & Profiles'],
                ['layout', 'Sections'],
                ['style', 'Style & Density'],
              ] as const
            ).map(([k, label]) => {
              const active = tab === k;
              return (
                <Pressable
                  key={k}
                  onPress={() => setTab(k)}
                  style={[
                    styles.tabPill,
                    { backgroundColor: active ? previewAccent : tokens.surface },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? '#FFF' : tokens.textSecondary,
                      fontWeight: '700',
                      fontSize: 12.5,
                    }}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Tab 1: Presets & Named Profiles */}
          {tab === 'presets' && (
            <View style={{ gap: 12 }}>
              <MorphSurface variant="card">
                <Text style={[styles.kicker, { color: tokens.textSecondary }]}>LAYOUT PRESETS</Text>
                <View style={{ gap: 8 }}>
                  {STUDIO_PRESETS.map((p) => {
                    const active = draft.presetId === p.id;
                    return (
                      <Pressable
                        key={p.id}
                        onPress={() => commitChange(() => p.config)}
                        style={[
                          styles.presetRow,
                          {
                            backgroundColor: active ? tokens.accentSoft : tokens.surfaceInset,
                            borderColor: active ? previewAccent : 'transparent',
                            borderWidth: active ? 1.2 : 0,
                          },
                        ]}
                      >
                        <Layout size={16} color={active ? previewAccent : tokens.textMuted} />
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14 }}>
                            {p.label}
                          </Text>
                          <Text style={{ color: tokens.textMuted, fontSize: 12 }}>{p.description}</Text>
                        </View>
                        {active && <Check size={16} color={previewAccent} />}
                      </Pressable>
                    );
                  })}
                </View>
              </MorphSurface>

              <MorphSurface variant="card">
                <View style={styles.rowBetween}>
                  <Text style={[styles.kicker, { color: tokens.textSecondary, marginBottom: 0 }]}>
                    SAVED PROFILES ({profiles.length})
                  </Text>
                  <Pressable
                    onPress={() => {
                      setProfileName('');
                      setSaveProfileModal(true);
                    }}
                    style={[styles.smallBtn, { backgroundColor: previewAccent }]}
                  >
                    <Save size={13} color="#FFF" />
                    <Text style={{ color: '#FFF', fontWeight: '700', fontSize: 11.5 }}>
                      Save Profile
                    </Text>
                  </Pressable>
                </View>
                {profiles.length === 0 ? (
                  <Text style={{ color: tokens.textMuted, fontSize: 12.5, marginTop: 8 }}>
                    Save custom layouts as named profiles to switch anytime.
                  </Text>
                ) : (
                  <View style={{ gap: 8, marginTop: 10 }}>
                    {profiles.map((prof) => (
                      <View
                        key={prof.id}
                        style={[styles.presetRow, { backgroundColor: tokens.surfaceInset }]}
                      >
                        <Pressable
                          onPress={async () => {
                            await activateStudioProfile(prof.id);
                            commitChange(() => prof.config);
                            loadProfiles();
                          }}
                          style={{ flex: 1 }}
                        >
                          <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14 }}>
                            {prof.name}
                          </Text>
                          <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                            Preset: {prof.presetId}
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={async () => {
                            await deleteStudioProfile(prof.id);
                            loadProfiles();
                          }}
                          hitSlop={8}
                        >
                          <Trash2 size={15} color={tokens.danger} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                )}

                <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                  <MorphButton
                    label="Export JSON"
                    variant="soft"
                    onPress={() => setIoModal('export')}
                    style={{ flex: 1 }}
                  />
                  <MorphButton
                    label="Import JSON"
                    variant="soft"
                    onPress={() => {
                      setImportText('');
                      setIoModal('import');
                    }}
                    style={{ flex: 1 }}
                  />
                </View>
              </MorphSurface>
            </View>
          )}

          {/* Tab 2: Sections Order, Size & Visibility */}
          {tab === 'layout' && (
            <MorphSurface variant="card">
              <View style={styles.rowBetween}>
                <Text style={[styles.kicker, { color: tokens.textSecondary, marginBottom: 0 }]}>
                  HOME SECTIONS (LONG-PRESS OR ARROWS TO REORDER)
                </Text>
                <Pressable
                  onPress={() =>
                    commitChange((prev) => ({
                      ...prev,
                      homeSections: DEFAULT_STUDIO_CONFIG.homeSections,
                      hiddenSections: [],
                      sectionSizes: {},
                    }))
                  }
                >
                  <Text style={{ color: previewAccent, fontSize: 12, fontWeight: '700' }}>
                    Reset
                  </Text>
                </Pressable>
              </View>

              <View style={{ gap: 8, marginTop: 12 }}>
                {draft.homeSections.map((secId, idx) => {
                  const visible = !draft.hiddenSections.includes(secId);
                  const sz = draft.sectionSizes[secId] ?? 'md';
                  return (
                    <View
                      key={secId}
                      style={[styles.sectionEditRow, { backgroundColor: tokens.surfaceInset }]}
                    >
                      <Pressable onPress={() => toggleSectionVisibility(secId)} hitSlop={8}>
                        {visible ? (
                          <Eye size={17} color={previewAccent} />
                        ) : (
                          <EyeOff size={17} color={tokens.textMuted} />
                        )}
                      </Pressable>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            color: visible ? tokens.text : tokens.textMuted,
                            fontWeight: '700',
                            fontSize: 13.5,
                          }}
                        >
                          {SECTION_LABELS[secId]}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 5, marginTop: 5 }}>
                          {(['sm', 'md', 'lg'] as const).map((s) => (
                            <Pressable
                              key={s}
                              onPress={() =>
                                commitChange((prev) => ({
                                  ...prev,
                                  presetId: 'custom',
                                  sectionSizes: { ...prev.sectionSizes, [secId]: s },
                                }))
                              }
                              style={{
                                paddingHorizontal: 8,
                                paddingVertical: 3,
                                borderRadius: 7,
                                backgroundColor:
                                  sz === s ? previewAccent : tokens.surface,
                              }}
                            >
                              <Text
                                style={{
                                  color: sz === s ? '#FFF' : tokens.textSecondary,
                                  fontSize: 10.5,
                                  fontWeight: '700',
                                }}
                              >
                                {s === 'sm' ? 'Compact' : s === 'md' ? 'Standard' : 'Expanded'}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <Pressable onPress={() => moveSection(idx, -1)} style={{ padding: 5 }}>
                          <ArrowUp size={16} color={tokens.textSecondary} />
                        </Pressable>
                        <Pressable onPress={() => moveSection(idx, 1)} style={{ padding: 5 }}>
                          <ArrowDown size={16} color={tokens.textSecondary} />
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
            </MorphSurface>
          )}

          {/* Tab 3: Visual Geometry & Surface Customisation */}
          {tab === 'style' && (
            <MorphSurface variant="card" style={{ gap: 14 }}>
              <View style={styles.rowBetween}>
                <Text style={[styles.kicker, { color: tokens.textSecondary, marginBottom: 0 }]}>
                  APPEARANCE CONTROLS
                </Text>
                <Pressable onPress={() => commitChange(() => DEFAULT_STUDIO_CONFIG)}>
                  <Text style={{ color: previewAccent, fontSize: 12, fontWeight: '700' }}>
                    Reset Layout
                  </Text>
                </Pressable>
              </View>

              {/* Stepper controls */}
              {(
                [
                  {
                    label: 'Corner Radius',
                    value: `${draft.cornerRadius} px`,
                    minus: () =>
                      commitChange((p) => ({
                        ...p,
                        presetId: 'custom',
                        cornerRadius: p.cornerRadius - 2,
                      })),
                    plus: () =>
                      commitChange((p) => ({
                        ...p,
                        presetId: 'custom',
                        cornerRadius: p.cornerRadius + 2,
                      })),
                  },
                  {
                    label: 'Card Padding',
                    value: `${draft.cardPadding} px`,
                    minus: () =>
                      commitChange((p) => ({
                        ...p,
                        presetId: 'custom',
                        cardPadding: p.cardPadding - 2,
                      })),
                    plus: () =>
                      commitChange((p) => ({
                        ...p,
                        presetId: 'custom',
                        cardPadding: p.cardPadding + 2,
                      })),
                  },
                  {
                    label: 'Section Spacing',
                    value: `${draft.cardSpacing} px`,
                    minus: () =>
                      commitChange((p) => ({
                        ...p,
                        presetId: 'custom',
                        cardSpacing: p.cardSpacing - 2,
                      })),
                    plus: () =>
                      commitChange((p) => ({
                        ...p,
                        presetId: 'custom',
                        cardSpacing: p.cardSpacing + 2,
                      })),
                  },
                  {
                    label: 'Shadow Intensity',
                    value: `${Math.round(draft.shadowStrength * 100)}%`,
                    minus: () =>
                      commitChange((p) => ({
                        ...p,
                        presetId: 'custom',
                        shadowStrength: Number((p.shadowStrength - 0.15).toFixed(2)),
                      })),
                    plus: () =>
                      commitChange((p) => ({
                        ...p,
                        presetId: 'custom',
                        shadowStrength: Number((p.shadowStrength + 0.15).toFixed(2)),
                      })),
                  },
                  {
                    label: 'Card Opacity',
                    value: `${Math.round(draft.transparency * 100)}%`,
                    minus: () =>
                      commitChange((p) => ({
                        ...p,
                        presetId: 'custom',
                        transparency: Number((p.transparency - 0.05).toFixed(2)),
                      })),
                    plus: () =>
                      commitChange((p) => ({
                        ...p,
                        presetId: 'custom',
                        transparency: Number((p.transparency + 0.05).toFixed(2)),
                      })),
                  },
                ] as const
              ).map((ctrl) => (
                <View key={ctrl.label} style={styles.rowBetween}>
                  <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 13.5 }}>
                    {ctrl.label}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Pressable
                      onPress={ctrl.minus}
                      style={[styles.stepBtn, { backgroundColor: tokens.surfaceInset }]}
                    >
                      <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 15 }}>−</Text>
                    </Pressable>
                    <Text style={{ color: tokens.text, fontWeight: '700', width: 52, textAlign: 'center' }}>
                      {ctrl.value}
                    </Text>
                    <Pressable
                      onPress={ctrl.plus}
                      style={[styles.stepBtn, { backgroundColor: tokens.surfaceInset }]}
                    >
                      <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 15 }}>+</Text>
                    </Pressable>
                  </View>
                </View>
              ))}

              {/* Grid Columns */}
              <View style={styles.rowBetween}>
                <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 13.5 }}>
                  Grid Columns
                </Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {([1, 2, 3] as const).map((cols) => (
                    <Pressable
                      key={cols}
                      onPress={() =>
                        commitChange((p) => ({ ...p, presetId: 'custom', gridColumns: cols }))
                      }
                      style={[
                        styles.tabPill,
                        {
                          backgroundColor:
                            draft.gridColumns === cols ? previewAccent : tokens.surfaceInset,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: draft.gridColumns === cols ? '#FFF' : tokens.text,
                          fontWeight: '700',
                          fontSize: 12,
                        }}
                      >
                        {cols}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {/* Accent Colour Override */}
              <View>
                <Text style={[styles.kicker, { color: tokens.textSecondary }]}>ACCENT OVERRIDE</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  {STUDIO_ACCENTS.map((hex, i) => {
                    const active = (draft.accentOverrideHex ?? null) === hex;
                    return (
                      <Pressable
                        key={i}
                        onPress={() =>
                          commitChange((p) => ({ ...p, presetId: 'custom', accentOverrideHex: hex }))
                        }
                        style={[
                          styles.colorCircle,
                          {
                            backgroundColor: hex ?? tokens.accent,
                            borderColor: active ? tokens.text : 'transparent',
                            borderWidth: active ? 2.5 : 0,
                          },
                        ]}
                      >
                        {hex === null && (
                          <Text style={{ color: '#FFF', fontSize: 9, fontWeight: '800' }}>Theme</Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </MorphSurface>
          )}
        </ScrollView>

        {/* Save Profile Modal */}
        <Modal
          visible={saveProfileModal}
          transparent
          animationType="fade"
          onRequestClose={() => setSaveProfileModal(false)}
        >
          <Pressable style={styles.modalBackdrop} onPress={() => setSaveProfileModal(false)}>
            <Pressable onPress={(e) => e.stopPropagation()}>
              <MorphSurface variant="elevated" radius={20} style={{ padding: 18 }}>
                <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 17, marginBottom: 10 }}>
                  Save Layout Profile
                </Text>
                <TextInput
                  value={profileName}
                  onChangeText={setProfileName}
                  placeholder="Profile name (e.g. Work Desk, Weekend)"
                  placeholderTextColor={tokens.textMuted}
                  style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                />
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                  <MorphButton
                    label="Cancel"
                    variant="soft"
                    onPress={() => setSaveProfileModal(false)}
                    style={{ flex: 1 }}
                  />
                  <MorphButton
                    label="Save Profile"
                    variant="primary"
                    onPress={async () => {
                      await saveStudioProfile({
                        name: profileName.trim() || 'Custom Profile',
                        presetId: draft.presetId,
                        config: draft,
                        setActive: true,
                      });
                      setSaveProfileModal(false);
                      loadProfiles();
                    }}
                    style={{ flex: 1 }}
                  />
                </View>
              </MorphSurface>
            </Pressable>
          </Pressable>
        </Modal>

        {/* Export / Import Layout Modal */}
        <Modal
          visible={Boolean(ioModal)}
          transparent
          animationType="fade"
          onRequestClose={() => setIoModal(null)}
        >
          <Pressable style={styles.modalBackdrop} onPress={() => setIoModal(null)}>
            <Pressable onPress={(e) => e.stopPropagation()}>
              <MorphSurface variant="elevated" radius={20} style={{ padding: 18 }}>
                <View style={styles.rowBetween}>
                  <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 17 }}>
                    {ioModal === 'export' ? 'Export Layout Configuration' : 'Import Layout Configuration'}
                  </Text>
                  <Pressable onPress={() => setIoModal(null)}>
                    <X size={19} color={tokens.textMuted} />
                  </Pressable>
                </View>
                <TextInput
                  value={ioModal === 'export' ? exportStudioConfigJson(draft) : importText}
                  onChangeText={ioModal === 'import' ? setImportText : undefined}
                  editable={ioModal === 'import'}
                  multiline
                  placeholder="Paste layout JSON configuration here..."
                  placeholderTextColor={tokens.textMuted}
                  style={[
                    styles.input,
                    {
                      backgroundColor: tokens.surfaceInset,
                      color: tokens.text,
                      minHeight: 150,
                      maxHeight: 240,
                      marginTop: 10,
                      textAlignVertical: 'top',
                    },
                  ]}
                />
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                  {ioModal === 'export' ? (
                    <MorphButton
                      label="Copy Configuration"
                      variant="primary"
                      onPress={async () => {
                        await Clipboard.setStringAsync(exportStudioConfigJson(draft));
                        setIoModal(null);
                      }}
                      style={{ flex: 1 }}
                    />
                  ) : (
                    <MorphButton
                      label="Apply Imported Layout"
                      variant="primary"
                      onPress={() => {
                        const parsed = parseAndValidateStudioConfigJson(importText);
                        if (!parsed) {
                          Alert.alert(
                            'Could Not Import',
                            'The pasted layout text is incomplete or formatted incorrectly.',
                          );
                          return;
                        }
                        commitChange(() => parsed);
                        setIoModal(null);
                      }}
                      style={{ flex: 1 }}
                    />
                  )}
                </View>
              </MorphSurface>
            </Pressable>
          </Pressable>
        </Modal>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  applyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 11,
  },
  scrollPad: {
    paddingHorizontal: 16,
    paddingBottom: 60,
  },
  previewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  previewCard: {
    justifyContent: 'center',
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  tabPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  kicker: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  presetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 12,
  },
  sectionEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 12,
  },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stepBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.52)',
    justifyContent: 'center',
    padding: 18,
  },
  input: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
});
