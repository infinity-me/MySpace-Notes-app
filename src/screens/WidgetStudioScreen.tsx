import React, { useCallback, useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation } from '@react-navigation/native';
import {
  ArrowLeft,
  Calendar,
  Camera,
  Check,
  CheckSquare,
  Feather,
  Lock,
  Pin,
  Plus,
  StickyNote as StickyIcon,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import {
  ChecklistList,
  NoteListItem,
  StickyNote,
  WidgetConfig,
} from '../types/models';
import { loadWidgetConfigs, recordRecentSection, saveWidgetConfig } from '../db/settingsRepo';
import { queryNoteListItems } from '../db/notesRepo';
import { listChecklists } from '../db/checklistsRepo';
import { listStickyNotes } from '../db/stickiesRepo';
import {
  buildSanitizedWidgetSnapshot,
  SanitizedWidgetPayload,
  syncNativeWidgets,
} from '../services/widgets';
import { getContrastTextColor } from '../theme/tokens';
import { MorphSurface } from '../components/common/MorphSurface';

const WIDGET_BG_SWATCHES = ['#FAF8F4', '#F2EFFB', '#EEF5F0', '#FFF3B0', '#EDF4FA', '#FAF0F2', '#1B1D27'];

export function WidgetStudioScreen() {
  const { tokens } = useTheme();
  const nav = useNavigation();

  const [configs, setConfigs] = useState<WidgetConfig[]>([]);
  const [selectedId, setSelectedId] = useState('w_quick_add');
  const [snapshot, setSnapshot] = useState<SanitizedWidgetPayload | null>(null);
  const [notes, setNotes] = useState<NoteListItem[]>([]);
  const [checklists, setChecklists] = useState<ChecklistList[]>([]);
  const [stickies, setStickies] = useState<StickyNote[]>([]);
  const [syncBadge, setSyncBadge] = useState('');

  const loadAll = useCallback(async () => {
    const [cfgs, snap, nts, chks, stks] = await Promise.all([
      loadWidgetConfigs(),
      buildSanitizedWidgetSnapshot(),
      queryNoteListItems({ smartView: 'all', limit: 30 }),
      listChecklists(),
      listStickyNotes(),
    ]);
    setConfigs(cfgs);
    setSnapshot(snap);
    setNotes(nts);
    setChecklists(chks);
    setStickies(stks);
  }, []);

  useEffect(() => {
    loadAll();
    recordRecentSection({
      id: 'widget_studio',
      label: 'Widgets Studio',
      route: 'WidgetStudio',
    }).catch(() => {});
  }, [loadAll]);

  const activeConfig =
    configs.find((c) => c.id === selectedId) ?? configs[0];

  const updateConfig = async (patch: Partial<WidgetConfig>) => {
    if (!activeConfig) return;
    const updated = { ...activeConfig, ...patch };
    setConfigs((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    await saveWidgetConfig(updated);
    await syncNativeWidgets();
    setSnapshot(await buildSanitizedWidgetSnapshot());
    setSyncBadge('Synced with platform widgets');
    setTimeout(() => setSyncBadge(''), 2500);
  };

  const renderWidgetPreview = (cfg: WidgetConfig) => {
    const fg =
      cfg.theme === 'dark'
        ? '#F3F4FA'
        : cfg.theme === 'light'
        ? '#1E1F26'
        : getContrastTextColor(cfg.backgroundColor, '#1E1F26');

    const radius =
      cfg.cornerStyle === 'sharp' ? 6 : cfg.cornerStyle === 'pill' ? 28 : 20;
    const minH = cfg.size === 'small' ? 120 : cfg.size === 'large' ? 200 : 152;
    const fontSize = cfg.textSize === 'sm' ? 12 : cfg.textSize === 'lg' ? 15.5 : 13.5;

    return (
      <View
        style={[
          styles.widgetShell,
          {
            backgroundColor: cfg.backgroundColor,
            opacity: Math.max(0.45, cfg.transparency / 100),
            borderRadius: radius,
            minHeight: minH,
          },
        ]}
      >
        <View style={styles.widgetTop}>
          <Text style={{ color: `${fg}99`, fontSize: 10.5, fontWeight: '700', letterSpacing: 0.8 }}>
            {cfg.title.toUpperCase()}
          </Text>
          <Text style={{ color: `${fg}77`, fontSize: 10 }}>{cfg.size}</Text>
        </View>

        {cfg.kind === 'quick_add' && (
          <View style={styles.quickAddGrid}>
            {[
              { label: 'Note', Icon: Plus },
              { label: 'Journal', Icon: Feather },
              { label: 'Memory', Icon: Camera },
              { label: 'List', Icon: CheckSquare },
            ].map(({ label, Icon }) => (
              <View key={label} style={[styles.qaPill, { backgroundColor: `${fg}12` }]}>
                <Icon size={14} color={fg} />
                <Text style={{ color: fg, fontSize: 11.5, fontWeight: '600' }}>{label}</Text>
              </View>
            ))}
          </View>
        )}

        {cfg.kind === 'pinned_note' && snapshot?.pinnedNote && (
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 4 }}>
              {snapshot.pinnedNote.isProtected ? (
                <Lock size={13} color={fg} />
              ) : (
                <Pin size={13} color={fg} />
              )}
              <Text style={{ color: fg, fontWeight: '700', fontSize: fontSize + 1 }} numberOfLines={1}>
                {snapshot.pinnedNote.title}
              </Text>
            </View>
            {cfg.showPreview && (
              <Text style={{ color: `${fg}CC`, fontSize }} numberOfLines={3}>
                {snapshot.pinnedNote.excerpt}
              </Text>
            )}
          </View>
        )}

        {cfg.kind === 'daily_journal' && (
          <View>
            <Text style={{ color: fg, fontWeight: '700', fontSize: fontSize + 1, marginBottom: 4 }}>
              Today&apos;s Journal Prompt
            </Text>
            <Text style={{ color: `${fg}CC`, fontSize }} numberOfLines={3}>
              {cfg.showPreview ? snapshot?.dailyJournalPrompt : 'Tap to write private entry'}
            </Text>
          </View>
        )}

        {cfg.kind === 'sticky_notes' && (
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 4 }}>
              <StickyIcon size={13} color={fg} />
              <Text style={{ color: fg, fontWeight: '700', fontSize: fontSize + 1 }}>
                {snapshot?.stickyNote?.title ?? 'Sticky Note'}
              </Text>
            </View>
            <Text style={{ color: `${fg}CC`, fontSize }} numberOfLines={4}>
              {cfg.showPreview ? snapshot?.stickyNote?.content ?? 'Tap to pin a note' : 'Hidden'}
            </Text>
          </View>
        )}

        {cfg.kind === 'checklist' && (
          <View style={{ gap: 4 }}>
            <Text style={{ color: fg, fontWeight: '700', fontSize: fontSize + 1 }}>
              {snapshot?.checklist?.title ?? 'Checklist'} (
              {snapshot?.checklist?.done ?? 0}/{snapshot?.checklist?.total ?? 0})
            </Text>
            {cfg.showPreview &&
              snapshot?.checklist?.items.map((it, idx) => (
                <Text key={idx} style={{ color: `${fg}CC`, fontSize }} numberOfLines={1}>
                  {it.done ? '☑' : '☐'} {it.text}
                </Text>
              ))}
          </View>
        )}

        {(cfg.kind === 'calendar' || cfg.kind === 'calendar_events') && (
          <View style={{ gap: 5 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Calendar size={13} color={fg} />
              <Text style={{ color: fg, fontWeight: '700', fontSize }}>
                {cfg.kind === 'calendar' ? 'MySpace Calendar' : 'Upcoming Events'}
              </Text>
            </View>
            {cfg.kind === 'calendar' && (
              <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: fontSize - 1 }}>
                {new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}
              </Text>
            )}
            {(snapshot?.upcomingEvents.length ?? 0) === 0 ? (
              <Text style={{ color: `${fg}99`, fontSize: fontSize - 1 }}>
                No upcoming events scheduled
              </Text>
            ) : (
              snapshot?.upcomingEvents.slice(0, 3).map((ev) => (
                <Text key={ev.id} style={{ color: `${fg}CC`, fontSize: fontSize - 1 }} numberOfLines={1}>
                  • {ev.dateISO} {ev.timeStart ?? ''} — {ev.title}
                </Text>
              ))
            )}
          </View>
        )}

        {cfg.kind === 'quick_memory' && (
          <View>
            <Text style={{ color: fg, fontWeight: '700', fontSize: fontSize + 1 }}>
              Capture Memory
            </Text>
            <Text style={{ color: `${fg}CC`, fontSize, marginTop: 4 }}>
              Tap to save a moment, photo or story from today.
            </Text>
          </View>
        )}

        {cfg.kind === 'recent_notes' && (
          <View style={{ gap: 4 }}>
            <Text style={{ color: fg, fontWeight: '700', fontSize }}>Recent Notes</Text>
            {(snapshot?.recentNotes.length ?? 0) === 0 ? (
              <Text style={{ color: `${fg}99`, fontSize: fontSize - 1 }}>No unlocked notes yet</Text>
            ) : (
              snapshot?.recentNotes.slice(0, 3).map((n) => (
                <Text key={n.id} style={{ color: `${fg}CC`, fontSize: fontSize - 1 }} numberOfLines={1}>
                  • {n.title}
                </Text>
              ))
            )}
          </View>
        )}

        {cfg.kind === 'minimal_actions' && (
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {['+ Note', 'Audio', 'Voice', 'Link'].map((lbl) => (
              <View
                key={lbl}
                style={{
                  flex: 1,
                  paddingVertical: 7,
                  borderRadius: 10,
                  backgroundColor: `${fg}12`,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: fg, fontSize: fontSize - 1, fontWeight: '700' }}>{lbl}</Text>
              </View>
            ))}
          </View>
        )}

        {cfg.kind === 'audio_capture' && (
          <View>
            <Text style={{ color: fg, fontWeight: '700', fontSize: fontSize + 1 }}>Voice Memo</Text>
            <Text style={{ color: `${fg}CC`, fontSize, marginTop: 4 }}>
              Tap to start recording immediately offline.
            </Text>
          </View>
        )}

        {cfg.kind === 'saved_links' && (
          <View style={{ gap: 4 }}>
            <Text style={{ color: fg, fontWeight: '700', fontSize }}>Saved Links</Text>
            {(snapshot?.savedLinks.length ?? 0) === 0 ? (
              <Text style={{ color: `${fg}99`, fontSize: fontSize - 1 }}>
                Tap to bookmark articles & resources offline
              </Text>
            ) : (
              snapshot?.savedLinks.slice(0, 3).map((l) => (
                <Text key={l.id} style={{ color: `${fg}CC`, fontSize: fontSize - 1 }} numberOfLines={1}>
                  • {l.title} ({l.domain})
                </Text>
              ))
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        <View style={styles.header}>
          <Pressable onPress={() => nav.goBack()} hitSlop={10}>
            <ArrowLeft size={22} color={tokens.text} />
          </Pressable>
          <Text style={[styles.title, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
            Home Screen Widgets
          </Text>
          <View style={{ width: 22 }} />
        </View>

        {!!syncBadge && (
          <View style={[styles.syncPill, { backgroundColor: tokens.successSoft }]}>
            <Check size={13} color={tokens.success} />
            <Text style={{ color: tokens.success, fontSize: 12, fontWeight: '700' }}>
              {syncBadge}
            </Text>
          </View>
        )}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsRow}
          style={{ maxHeight: 44 }}
        >
          {configs.map((c) => {
            const active = c.id === selectedId;
            return (
              <Pressable
                key={c.id}
                onPress={() => setSelectedId(c.id)}
                style={[
                  styles.tabChip,
                  { backgroundColor: active ? tokens.accent : tokens.surface },
                ]}
              >
                <Text
                  style={{
                    color: active ? tokens.accentOnAccent : tokens.text,
                    fontSize: 12.5,
                    fontWeight: '700',
                  }}
                >
                  {c.title}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {activeConfig && (
          <ScrollView contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
            <Text style={[styles.secLabel, { color: tokens.textSecondary }]}>
              LIVE HOME SCREEN PREVIEW
            </Text>
            {renderWidgetPreview(activeConfig)}

            <Text style={[styles.secLabel, { color: tokens.textSecondary, marginTop: 18 }]}>
              WIDGET CUSTOMISATION
            </Text>
            <MorphSurface variant="card">
              <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Widget Size</Text>
              <View style={styles.chipRow}>
                {(['small', 'medium', 'large'] as const).map((sz) => (
                  <Pressable
                    key={sz}
                    onPress={() => updateConfig({ size: sz })}
                    style={[
                      styles.pill,
                      {
                        backgroundColor:
                          activeConfig.size === sz ? tokens.accent : tokens.surfaceInset,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color:
                          activeConfig.size === sz ? tokens.accentOnAccent : tokens.text,
                        fontSize: 12.5,
                        fontWeight: '600',
                      }}
                    >
                      {sz}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Background</Text>
              <View style={styles.chipRow}>
                {WIDGET_BG_SWATCHES.map((hex) => (
                  <Pressable
                    key={hex}
                    onPress={() => updateConfig({ backgroundColor: hex })}
                    style={[
                      styles.swatchDot,
                      {
                        backgroundColor: hex,
                        borderColor:
                          activeConfig.backgroundColor === hex
                            ? tokens.accent
                            : tokens.border,
                        borderWidth: activeConfig.backgroundColor === hex ? 2.5 : 1,
                      },
                    ]}
                  />
                ))}
              </View>

              <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>
                Corner Appearance & Text Size
              </Text>
              <View style={styles.chipRow}>
                {(['rounded', 'pill', 'sharp'] as const).map((cs) => (
                  <Pressable
                    key={cs}
                    onPress={() => updateConfig({ cornerStyle: cs })}
                    style={[
                      styles.pill,
                      {
                        backgroundColor:
                          activeConfig.cornerStyle === cs
                            ? tokens.accent
                            : tokens.surfaceInset,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color:
                          activeConfig.cornerStyle === cs
                            ? tokens.accentOnAccent
                            : tokens.text,
                        fontSize: 12,
                      }}
                    >
                      {cs}
                    </Text>
                  </Pressable>
                ))}
                {(['sm', 'md', 'lg'] as const).map((ts) => (
                  <Pressable
                    key={ts}
                    onPress={() => updateConfig({ textSize: ts })}
                    style={[
                      styles.pill,
                      {
                        backgroundColor:
                          activeConfig.textSize === ts ? tokens.accent : tokens.surfaceInset,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color:
                          activeConfig.textSize === ts ? tokens.accentOnAccent : tokens.text,
                        fontSize: 12,
                      }}
                    >
                      Text {ts.toUpperCase()}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>Transparency</Text>
              <View style={styles.chipRow}>
                {[70, 85, 95, 100].map((tr) => (
                  <Pressable
                    key={tr}
                    onPress={() => updateConfig({ transparency: tr })}
                    style={[
                      styles.pill,
                      {
                        backgroundColor:
                          activeConfig.transparency === tr
                            ? tokens.accent
                            : tokens.surfaceInset,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color:
                          activeConfig.transparency === tr
                            ? tokens.accentOnAccent
                            : tokens.text,
                        fontSize: 12,
                      }}
                    >
                      {tr}%
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.switchRow}>
                <Text style={{ color: tokens.text, fontWeight: '600', flex: 1 }}>
                  Show Content Preview
                </Text>
                <Switch
                  value={activeConfig.showPreview}
                  onValueChange={(v) => updateConfig({ showPreview: v })}
                  trackColor={{ true: tokens.accent }}
                />
              </View>

              {activeConfig.kind === 'quick_add' && (
                <>
                  <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>
                    Visible Quick Capture Shortcuts
                  </Text>
                  <View style={styles.chipRow}>
                    {(
                      [
                        ['note', 'Note'],
                        ['journal', 'Journal'],
                        ['memory', 'Memory'],
                        ['checklist', 'Checklist'],
                        ['audio', 'Audio'],
                        ['voice', 'Voice'],
                        ['link', 'Link'],
                      ] as const
                    ).map(([scKey, scLabel]) => {
                      const list = activeConfig.visibleShortcuts ?? [
                        'note',
                        'journal',
                        'memory',
                        'checklist',
                        'audio',
                        'voice',
                        'link',
                      ];
                      const active = list.includes(scKey);
                      return (
                        <Pressable
                          key={scKey}
                          onPress={() => {
                            const next = active
                              ? list.filter((x) => x !== scKey)
                              : [...list, scKey];
                            if (next.length > 0) updateConfig({ visibleShortcuts: next });
                          }}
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
                            {scLabel}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              )}

              {/* Content Binding Selector */}
              {activeConfig.kind === 'pinned_note' && (
                <>
                  <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>
                    Bound Note (Locked notes stay masked)
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.chipRow}>
                      {notes.slice(0, 8).map((n) => (
                        <Pressable
                          key={n.id}
                          onPress={() => updateConfig({ boundItemId: n.id })}
                          style={[
                            styles.pill,
                            {
                              backgroundColor:
                                activeConfig.boundItemId === n.id
                                  ? tokens.accent
                                  : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color:
                                activeConfig.boundItemId === n.id
                                  ? tokens.accentOnAccent
                                  : tokens.text,
                              fontSize: 12,
                            }}
                          >
                            {n.isLocked ? 'Locked Note' : n.title || 'Untitled'}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                </>
              )}

              {activeConfig.kind === 'checklist' && (
                <>
                  <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>
                    Bound Checklist
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.chipRow}>
                      {checklists.map((cl) => (
                        <Pressable
                          key={cl.id}
                          onPress={() => updateConfig({ boundItemId: cl.id })}
                          style={[
                            styles.pill,
                            {
                              backgroundColor:
                                activeConfig.boundItemId === cl.id
                                  ? tokens.accent
                                  : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color:
                                activeConfig.boundItemId === cl.id
                                  ? tokens.accentOnAccent
                                  : tokens.text,
                              fontSize: 12,
                            }}
                          >
                            {cl.title}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                </>
              )}

              {activeConfig.kind === 'sticky_notes' && (
                <>
                  <Text style={[styles.subLabel, { color: tokens.textSecondary }]}>
                    Bound Sticky Note
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.chipRow}>
                      {stickies.map((st) => (
                        <Pressable
                          key={st.id}
                          onPress={() => updateConfig({ boundItemId: st.id })}
                          style={[
                            styles.pill,
                            {
                              backgroundColor:
                                activeConfig.boundItemId === st.id
                                  ? tokens.accent
                                  : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color:
                                activeConfig.boundItemId === st.id
                                  ? tokens.accentOnAccent
                                  : tokens.text,
                              fontSize: 12,
                            }}
                          >
                            {st.title || 'Sticky Note'}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                </>
              )}
            </MorphSurface>
          </ScrollView>
        )}
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
  },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  tabsRow: {
    paddingHorizontal: 16,
    gap: 8,
  },
  tabChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  scrollPad: {
    padding: 16,
    paddingBottom: 90,
  },
  secLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    marginBottom: 8,
  },
  subLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 8,
    marginBottom: 7,
  },
  widgetShell: {
    padding: 16,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  widgetTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  quickAddGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  qaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    width: '48%',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 6,
  },
  pill: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  swatchDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
});
