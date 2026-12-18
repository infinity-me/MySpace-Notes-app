import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayoutAnimation,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  UIManager,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Cake,
  Calendar as CalendarIcon,
  Camera,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Feather,
  FileText,
  Heart,
  LayoutGrid,
  Link2,
  Mic,
  Pin,
  Plus,
  Search,
  Sparkles,
  StickyNote as StickyIcon,
  User,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';
import { useSecurity } from '../security/SecurityContext';
import { useResponsiveLayout } from '../theme/responsive';
import { RootStackParamList } from '../types/navigation';
import {
  CalendarEvent,
  Category,
  ChecklistList,
  HomeSectionId,
  NoteListItem,
  StickyNote,
} from '../types/models';
import { queryNoteListItems } from '../db/notesRepo';
import { listCategories } from '../db/foldersRepo';
import { listChecklists } from '../db/checklistsRepo';
import { listStickyNotes } from '../db/stickiesRepo';
import { getUpcomingEvents } from '../db/calendarRepo';
import { getRecentSections, RecentSectionEntry } from '../db/settingsRepo';
import { getGreeting, formatReadableDate, toDateISO } from '../utils/date';
import { MorphSurface } from '../components/common/MorphSurface';
import { NoteCard } from '../components/notes/NoteCard';
import { QuickCreateActionId, QuickCreateSheet } from '../components/common/QuickCreateSheet';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type Nav = NativeStackNavigationProp<RootStackParamList>;

export function HomeScreen({ onOpenQuickCreate }: { onOpenQuickCreate?: () => void }) {
  const { settings, tokens, updateSettings } = useTheme();
  const { dbReady, notesRev, checklistsRev, stickiesRev, calendarRev, metaRev } = useAppData();
  const { requestAuthentication } = useSecurity();
  const nav = useNavigation<Nav>();
  const responsive = useResponsiveLayout();

  const [pinned, setPinned] = useState<NoteListItem[]>([]);
  const [recent, setRecent] = useState<NoteListItem[]>([]);
  const [favourites, setFavourites] = useState<NoteListItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [checklists, setChecklists] = useState<ChecklistList[]>([]);
  const [stickies, setStickies] = useState<StickyNote[]>([]);
  const [events, setEvents] = useState<Array<CalendarEvent & { occurrenceDateISO: string }>>([]);
  const [recentSections, setRecentSections] = useState<RecentSectionEntry[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [reorderShortcutsModal, setReorderShortcutsModal] = useState(false);

  const loadDashboard = useCallback(async () => {
    if (!dbReady) return;
    const [pinList, recList, favList, cats, chks, stks, upEvents, recSec] =
      await Promise.all([
        queryNoteListItems({ smartView: 'pinned', limit: 8 }),
        queryNoteListItems({ smartView: 'recent_modified', sortBy: 'updated_desc', limit: 8 }),
        queryNoteListItems({ smartView: 'favourites', limit: 8 }),
        listCategories(),
        listChecklists(),
        listStickyNotes(),
        getUpcomingEvents(14, 5),
        getRecentSections(),
      ]);
    setPinned(pinList);
    setRecent(recList);
    setFavourites(favList);
    setCategories(cats);
    setChecklists(chks.filter((c) => !c.isArchived).slice(0, 5));
    setStickies(stks.slice(0, 6));
    setEvents(upEvents);
    setRecentSections(recSec);
  }, [dbReady]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard, notesRev, checklistsRev, stickiesRev, calendarRev, metaRev]);

  useFocusEffect(
    useCallback(() => {
      loadDashboard();
    }, [loadDashboard]),
  );

  const openNote = async (note: NoteListItem) => {
    if (note.isLocked) {
      const ok = await requestAuthentication('Unlock this protected note');
      if (!ok) return;
    }
    nav.navigate('NoteEditor', { noteId: note.id });
  };

  const handleQuickAction = (action: QuickCreateActionId) => {
    switch (action) {
      case 'text_note':
        nav.navigate('NoteEditor', { initialKind: 'note' });
        break;
      case 'journal':
        nav.navigate('NoteEditor', { initialKind: 'journal', initialDateISO: toDateISO() });
        break;
      case 'memory':
        nav.navigate('NoteEditor', { initialKind: 'memory', initialDateISO: toDateISO() });
        break;
      case 'story':
        nav.navigate('NoteEditor', { initialKind: 'story' });
        break;
      case 'audio':
        nav.navigate('NoteEditor', { initialKind: 'audio', openAudioRecorder: true });
        break;
      case 'document':
        nav.navigate('NoteEditor', { initialKind: 'document', openAttachmentPicker: true });
        break;
      case 'checklist':
        nav.navigate('Checklists', {});
        break;
      case 'sticky':
        nav.navigate('StickyNotes');
        break;
      case 'credential':
        (nav as any).navigate('Vault');
        break;
    }
  };

  const renderSectionHeader = (
    title: string,
    icon: React.ReactNode,
    actionLabel?: string,
    onAction?: () => void,
  ) => (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionTitleWrap}>
        {icon}
        <Text
          style={[
            styles.sectionTitle,
            { color: tokens.text, fontFamily: tokens.fontFamily },
          ]}
        >
          {title}
        </Text>
      </View>
      {actionLabel && onAction && (
        <Pressable onPress={onAction} hitSlop={8}>
          <Text style={[styles.sectionAction, { color: tokens.accent }]}>
            {actionLabel}
          </Text>
        </Pressable>
      )}
    </View>
  );

  const allShortcuts = useMemo(
    () => [
      {
        id: 'notes',
        label: 'Notes',
        color: '#6D68B5',
        icon: <FileText size={18} color="#6D68B5" />,
        onPress: () => (nav as any).navigate('Notes'),
      },
      {
        id: 'journal',
        label: 'Journal',
        color: '#5A7D5B',
        icon: <Feather size={18} color="#5A7D5B" />,
        onPress: () => nav.navigate('JournalMemories', { initialTab: 'journal' }),
      },
      {
        id: 'gratitude',
        label: 'Gratitude',
        color: '#B57424',
        icon: <Heart size={18} color="#B57424" />,
        onPress: () => nav.navigate('Gratitude', {}),
      },
      {
        id: 'memories',
        label: 'Memories',
        color: '#A85C6F',
        icon: <Camera size={18} color="#A85C6F" />,
        onPress: () => nav.navigate('JournalMemories', { initialTab: 'memories' }),
      },
      {
        id: 'stories',
        label: 'Stories',
        color: '#8C6D9B',
        icon: <BookOpen size={18} color="#8C6D9B" />,
        onPress: () => nav.navigate('JournalMemories', { initialTab: 'stories' }),
      },
      {
        id: 'checklists',
        label: 'Checklists',
        color: '#3E8473',
        icon: <CheckSquare size={18} color="#3E8473" />,
        onPress: () => nav.navigate('Checklists', {}),
      },
      {
        id: 'audio',
        label: 'Audio Notes',
        color: '#6D68B5',
        icon: <Mic size={18} color="#6D68B5" />,
        onPress: () => nav.navigate('AudioNotes', {}),
      },
      {
        id: 'stickies',
        label: 'Sticky Notes',
        color: '#B68536',
        icon: <StickyIcon size={18} color="#B68536" />,
        onPress: () => nav.navigate('StickyNotes'),
      },
      {
        id: 'links',
        label: 'Saved Links',
        color: '#4A7B9D',
        icon: <Link2 size={18} color="#4A7B9D" />,
        onPress: () => nav.navigate('Links', {}),
      },
      {
        id: 'calendar',
        label: 'Calendar',
        color: '#B57424',
        icon: <CalendarIcon size={18} color="#B57424" />,
        onPress: () => (nav as any).navigate('Calendar'),
      },
      {
        id: 'birthdays',
        label: 'Birthdays',
        color: '#C25464',
        icon: <Cake size={18} color="#C25464" />,
        onPress: () => nav.navigate('Birthdays', {}),
      },
      {
        id: 'widgets',
        label: 'Widgets',
        color: tokens.accent,
        icon: <LayoutGrid size={18} color={tokens.accent} />,
        onPress: () => nav.navigate('WidgetStudio'),
      },
    ],
    [nav, tokens.accent],
  );

  const orderedShortcuts = useMemo(() => {
    const order = settings.shortcutOrder ?? [];
    if (order.length === 0) return allShortcuts;
    const rank = new Map(order.map((id, i) => [id, i]));
    return [...allShortcuts].sort(
      (a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999),
    );
  }, [allShortcuts, settings.shortcutOrder]);

  const toggleShortcutsExpanded = () => {
    if (!settings.reducedMotion) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
    updateSettings({ quickShortcutsExpanded: !settings.quickShortcutsExpanded });
  };

  const toggleChecklistsPreviewExpanded = () => {
    if (!settings.reducedMotion) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
    updateSettings({ checklistsPreviewExpanded: !settings.checklistsPreviewExpanded });
  };

  const moveShortcut = (id: string, dir: -1 | 1) => {
    const list = orderedShortcuts.map((s) => s.id);
    const idx = list.indexOf(id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= list.length) return;
    const [m] = list.splice(idx, 1);
    list.splice(target, 0, m);
    updateSettings({ shortcutOrder: list });
  };

  const renderSection = (id: HomeSectionId) => {
    if (settings.hiddenHomeSections.includes(id)) return null;

    switch (id) {
      case 'quick_shortcuts': {
        const expanded = Boolean(settings.quickShortcutsExpanded);
        const gridCols = responsive.listColumns(3);
        const tileWidth = `${Math.floor(100 / gridCols) - 2}%` as any;
        return (
          <View key={id} style={styles.sectionBlock}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionTitleWrap}>
                <LayoutGrid size={15} color={tokens.accent} />
                <Text style={[styles.sectionTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
                  Quick Shortcuts
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Pressable onPress={() => setReorderShortcutsModal(true)} hitSlop={6}>
                  <Text style={{ color: tokens.textMuted, fontSize: 12, fontWeight: '600' }}>
                    Reorder
                  </Text>
                </Pressable>
                <Pressable
                  onPress={toggleShortcutsExpanded}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                  hitSlop={6}
                >
                  <Text style={{ color: tokens.accent, fontSize: 12.5, fontWeight: '700' }}>
                    {expanded ? 'Collapse' : 'Show All'}
                  </Text>
                  {expanded ? (
                    <ChevronUp size={15} color={tokens.accent} />
                  ) : (
                    <ChevronDown size={15} color={tokens.accent} />
                  )}
                </Pressable>
              </View>
            </View>

            {expanded ? (
              <View style={styles.shortcutGrid}>
                {orderedShortcuts.map((sc) => (
                  <Pressable key={sc.id} onPress={sc.onPress} style={{ width: tileWidth }}>
                    <MorphSurface variant="card" radius={tokens.radius} style={styles.shortcutGridTile}>
                      <View style={[styles.studioIcon, { backgroundColor: `${sc.color}1E` }]}>
                        {sc.icon}
                      </View>
                      <Text
                        style={[
                          styles.studioLabel,
                          { color: tokens.text, fontFamily: tokens.fontFamily },
                        ]}
                        numberOfLines={1}
                      >
                        {sc.label}
                      </Text>
                    </MorphSurface>
                  </Pressable>
                ))}
              </View>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.horizontalGap}
              >
                {orderedShortcuts.map((sc) => (
                  <Pressable key={sc.id} onPress={sc.onPress}>
                    <MorphSurface variant="card" radius={tokens.radius} style={styles.studioPill}>
                      <View style={[styles.studioIcon, { backgroundColor: `${sc.color}1E` }]}>
                        {sc.icon}
                      </View>
                      <Text
                        style={[
                          styles.studioLabel,
                          { color: tokens.text, fontFamily: tokens.fontFamily },
                        ]}
                        numberOfLines={1}
                      >
                        {sc.label}
                      </Text>
                    </MorphSurface>
                  </Pressable>
                ))}
              </ScrollView>
            )}

            {/* Category shortcuts */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[styles.horizontalGap, { marginTop: 10 }]}
            >
              {categories.slice(0, 10).map((cat) => (
                <Pressable
                  key={cat.id}
                  onPress={() =>
                    nav.navigate('NotesFilterView', {
                      title: cat.name,
                      categoryId: cat.id,
                    })
                  }
                >
                  <MorphSurface variant="pill" noPadding style={styles.catChip}>
                    <View style={[styles.catDot, { backgroundColor: cat.colorHex }]} />
                    <Text
                      style={[
                        styles.catText,
                        { color: tokens.textSecondary, fontFamily: tokens.fontFamily },
                      ]}
                    >
                      {cat.name}
                    </Text>
                  </MorphSurface>
                </Pressable>
              ))}
            </ScrollView>

            {/* Expandable Checklists Preview Card */}
            {checklists.length > 0 && (
              <View style={{ marginTop: 14 }}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionTitleWrap}>
                    <CheckSquare size={15} color="#3E8473" />
                    <Text style={[styles.sectionTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
                      Checklists ({checklists.length})
                    </Text>
                  </View>
                  <Pressable
                    onPress={toggleChecklistsPreviewExpanded}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                  >
                    <Text style={{ color: tokens.accent, fontSize: 12.5, fontWeight: '700' }}>
                      {settings.checklistsPreviewExpanded ? 'Collapse' : 'Expand'}
                    </Text>
                    {settings.checklistsPreviewExpanded ? (
                      <ChevronUp size={15} color={tokens.accent} />
                    ) : (
                      <ChevronDown size={15} color={tokens.accent} />
                    )}
                  </Pressable>
                </View>
                {(settings.checklistsPreviewExpanded ? checklists : checklists.slice(0, 2)).map((cl) => {
                  const done = cl.items.filter((it) => it.completed).length;
                  const pct = cl.items.length > 0 ? Math.round((done / cl.items.length) * 100) : 0;
                  return (
                    <Pressable
                      key={cl.id}
                      onPress={() => nav.navigate('Checklists', { listId: cl.id })}
                      style={{ marginBottom: 8 }}
                    >
                      <MorphSurface variant="card">
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                          <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14 }}>{cl.title}</Text>
                          <Text style={{ color: cl.colorHex, fontWeight: '700', fontSize: 12 }}>
                            {done}/{cl.items.length} · {pct}%
                          </Text>
                        </View>
                        {settings.checklistsPreviewExpanded && cl.items.slice(0, 3).map((it) => (
                          <Text key={it.id} style={{ color: tokens.textSecondary, fontSize: 12, marginTop: 3 }} numberOfLines={1}>
                            {it.completed ? '☑' : '☐'} {it.text}
                          </Text>
                        ))}
                      </MorphSurface>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        );
      }

      case 'daily_journal':
        return (
          <View key={id} style={styles.sectionBlock}>
            <Pressable
              onPress={() =>
                nav.navigate('NoteEditor', {
                  initialKind: 'journal',
                  initialDateISO: toDateISO(),
                })
              }
            >
              <MorphSurface variant="card" style={styles.journalHero}>
                <View style={styles.journalRow}>
                  <View style={[styles.journalIconBox, { backgroundColor: tokens.accentSoft }]}>
                    <Sparkles size={18} color={tokens.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.journalKicker,
                        { color: tokens.accent, fontFamily: tokens.fontFamily },
                      ]}
                    >
                      TODAY&apos;S REFLECTION
                    </Text>
                    <Text
                      style={[
                        styles.journalPrompt,
                        { color: tokens.text, fontFamily: tokens.fontFamily },
                      ]}
                    >
                      Capture a thought, mood, or quiet moment from today.
                    </Text>
                  </View>
                  <View style={[styles.writeBadge, { backgroundColor: tokens.accent }]}>
                    <Text style={{ color: tokens.accentOnAccent, fontWeight: '700', fontSize: 12 }}>
                      Write
                    </Text>
                  </View>
                </View>
              </MorphSurface>
            </Pressable>
          </View>
        );

      case 'pinned_notes':
        if (pinned.length === 0) return null;
        return (
          <View key={id} style={styles.sectionBlock}>
            {renderSectionHeader(
              'Pinned',
              <Pin size={16} color={tokens.accent} />,
              'See all',
              () => nav.navigate('NotesFilterView', { title: 'Pinned Notes', smartView: 'pinned' }),
            )}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalGap}
            >
              {pinned.map((n) => (
                <NoteCard
                  key={n.id}
                  note={n}
                  layout="comfortable"
                  globalPreviewMode={settings.notesPreviewMode}
                  selected={false}
                  selectionMode={false}
                  onPress={openNote}
                  onLongPress={() => {}}
                  cardWidth={248}
                />
              ))}
            </ScrollView>
          </View>
        );

      case 'upcoming_events':
        return (
          <View key={id} style={styles.sectionBlock}>
            {renderSectionHeader(
              'Upcoming & Reminders',
              <CalendarIcon size={16} color={tokens.accent} />,
              'Calendar',
              () => (nav as any).navigate('Calendar'),
            )}
            {events.length === 0 ? (
              <MorphSurface variant="card">
                <Text style={{ color: tokens.textMuted, fontSize: 13.5 }}>
                  Your calendar is clear for the next few days.
                </Text>
              </MorphSurface>
            ) : (
              <MorphSurface variant="card" noPadding>
                {events.map((ev, idx) => (
                  <Pressable
                    key={`${ev.id}_${ev.occurrenceDateISO}_${idx}`}
                    onPress={() => (nav as any).navigate('Calendar')}
                    style={[
                      styles.eventRow,
                      idx < events.length - 1
                        ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: tokens.divider }
                        : null,
                    ]}
                  >
                    <View style={[styles.eventBar, { backgroundColor: ev.colorHex }]} />
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.eventTitle,
                          { color: tokens.text, fontFamily: tokens.fontFamily },
                        ]}
                        numberOfLines={1}
                      >
                        {ev.title}
                      </Text>
                      <Text style={[styles.eventMeta, { color: tokens.textSecondary }]}>
                        {ev.occurrenceDateISO === toDateISO() ? 'Today' : ev.occurrenceDateISO}
                        {ev.timeStart ? ` · ${ev.timeStart}` : ''}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </MorphSurface>
            )}
          </View>
        );

      case 'sticky_preview':
        if (stickies.length === 0) return null;
        return (
          <View key={id} style={styles.sectionBlock}>
            {renderSectionHeader(
              'Sticky Notes',
              <StickyIcon size={16} color="#B68536" />,
              'Open Board',
              () => nav.navigate('StickyNotes'),
            )}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalGap}
            >
              {stickies.map((s) => (
                <Pressable
                  key={s.id}
                  onPress={() => nav.navigate('StickyNotes')}
                  style={[
                    styles.stickyPreviewCard,
                    {
                      backgroundColor: s.colorHex,
                      borderRadius: tokens.radiusSm,
                    },
                  ]}
                >
                  <Text style={styles.stickyPreviewTitle} numberOfLines={1}>
                    {s.title || 'Sticky Note'}
                  </Text>
                  <Text style={styles.stickyPreviewBody} numberOfLines={4}>
                    {s.isChecklist
                      ? s.checklistRows
                          .map((r) => `${r.done ? '☑' : '☐'} ${r.text}`)
                          .join('\n')
                      : s.content || 'Tap to edit…'}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        );

      case 'recent_notes':
        return (
          <View key={id} style={styles.sectionBlock}>
            {renderSectionHeader(
              'Recently Edited',
              <Feather size={16} color={tokens.accent} />,
              'All Notes',
              () => (nav as any).navigate('Notes'),
            )}
            <View style={{ gap: 10 }}>
              {recent.slice(0, 4).map((n) => (
                <NoteCard
                  key={n.id}
                  note={n}
                  layout="compact"
                  globalPreviewMode={settings.notesPreviewMode}
                  selected={false}
                  selectionMode={false}
                  onPress={openNote}
                  onLongPress={() => {}}
                />
              ))}
            </View>
          </View>
        );

      case 'favourites':
        if (favourites.length === 0) return null;
        return (
          <View key={id} style={styles.sectionBlock}>
            {renderSectionHeader(
              'Favourites',
              <Heart size={16} color="#C94256" />,
              'View all',
              () =>
                nav.navigate('NotesFilterView', {
                  title: 'Favourites',
                  smartView: 'favourites',
                }),
            )}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalGap}
            >
              {favourites.map((n) => (
                <NoteCard
                  key={n.id}
                  note={n}
                  layout="comfortable"
                  globalPreviewMode={settings.notesPreviewMode}
                  selected={false}
                  selectionMode={false}
                  onPress={openNote}
                  onLongPress={() => {}}
                  cardWidth={230}
                />
              ))}
            </ScrollView>
          </View>
        );

      case 'recent_sections':
        if (recentSections.length === 0) return null;
        return (
          <View key={id} style={styles.sectionBlock}>
            {renderSectionHeader(
              'Recently Accessed',
              <LayoutGrid size={16} color={tokens.textSecondary} />,
            )}
            <View style={styles.recentWrap}>
              {recentSections.map((rs) => (
                <Pressable
                  key={rs.id}
                  onPress={() => {
                    if (rs.route === 'Checklists') nav.navigate('Checklists', {});
                    else if (rs.route === 'StickyNotes') nav.navigate('StickyNotes');
                    else if (rs.route === 'JournalMemories')
                      nav.navigate('JournalMemories', {});
                    else if (rs.route === 'WidgetStudio') nav.navigate('WidgetStudio');
                  }}
                >
                  <MorphSurface variant="pill" noPadding style={styles.recentChip}>
                    <Text style={{ color: tokens.textSecondary, fontSize: 12.5, fontWeight: '600' }}>
                      {rs.label}
                    </Text>
                  </MorphSurface>
                </Pressable>
              ))}
            </View>
          </View>
        );

      default:
        return null;
    }
  };

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await loadDashboard();
                setRefreshing(false);
              }}
              tintColor={tokens.accent}
            />
          }
        >
          {/* Header: Greeting & Profile Avatar */}
          <View style={styles.topHeader}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                <Image
                  source={require('../../assets/icon.png')}
                  style={{ width: 16, height: 16 }}
                  contentFit="contain"
                />
                <Text style={[styles.dateKicker, { color: tokens.textMuted }]}>
                  {formatReadableDate(Date.now()).toUpperCase()} · MYSPACE
                </Text>
              </View>
              <Text
                style={[
                  styles.greeting,
                  {
                    color: tokens.text,
                    fontFamily: tokens.fontFamily,
                    fontSize: 26 * tokens.fontScale,
                  },
                ]}
              >
                {getGreeting()}, {settings.userName || 'Friend'}
              </Text>
            </View>

            <Pressable
              onPress={() => (nav as any).navigate('Settings')}
              style={[
                styles.avatarBtn,
                {
                  backgroundColor: tokens.accentSoft,
                  borderColor: tokens.border,
                },
              ]}
            >
              {settings.profileAvatarUri ? (
                <Image
                  source={{ uri: settings.profileAvatarUri }}
                  style={styles.avatarImg}
                  contentFit="cover"
                />
              ) : (
                <User size={20} color={tokens.accent} />
              )}
            </Pressable>
          </View>

          {/* Search Bar + Quick Create Button */}
          <View style={styles.searchActionRow}>
            <Pressable
              style={{ flex: 1 }}
              onPress={() => nav.navigate('Search', {})}
            >
              <MorphSurface variant="card" noPadding style={styles.searchBar}>
                <Search size={18} color={tokens.textMuted} />
                <Text
                  style={[
                    styles.searchPlaceholder,
                    { color: tokens.textMuted, fontFamily: tokens.fontFamily },
                  ]}
                >
                  Search notes, memories, tags, files…
                </Text>
              </MorphSurface>
            </Pressable>

            <Pressable
              onPress={() =>
                onOpenQuickCreate ? onOpenQuickCreate() : setQuickCreateOpen(true)
              }
              style={[
                styles.quickCreateBtn,
                {
                  backgroundColor: tokens.accent,
                  borderRadius: tokens.radius,
                },
              ]}
            >
              <Plus size={22} color={tokens.accentOnAccent} />
            </Pressable>
          </View>

          {/* Ordered User Dashboard Sections */}
          {settings.homeSectionsOrder.map((secId) => renderSection(secId))}
        </ScrollView>

        <QuickCreateSheet
          visible={quickCreateOpen}
          onClose={() => setQuickCreateOpen(false)}
          onSelect={handleQuickAction}
        />

        {/* Reorder Home Shortcuts Modal */}
        <Modal
          visible={reorderShortcutsModal}
          transparent
          animationType="slide"
          onRequestClose={() => setReorderShortcutsModal(false)}
        >
          <View style={styles.modalBackdrop}>
            <MorphSurface variant="elevated" style={styles.modalCard}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: tokens.text }]}>Reorder Shortcuts</Text>
                <Pressable onPress={() => setReorderShortcutsModal(false)}>
                  <X size={18} color={tokens.textMuted} />
                </Pressable>
              </View>
              <ScrollView style={{ maxHeight: 380 }}>
                {orderedShortcuts.map((sc, idx) => (
                  <View
                    key={sc.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingVertical: 10,
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: tokens.divider,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      {sc.icon}
                      <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 14 }}>
                        {sc.label}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <Pressable onPress={() => moveShortcut(sc.id, -1)} disabled={idx === 0} hitSlop={8}>
                        <ArrowUp size={16} color={idx === 0 ? tokens.textMuted : tokens.accent} />
                      </Pressable>
                      <Pressable
                        onPress={() => moveShortcut(sc.id, 1)}
                        disabled={idx === orderedShortcuts.length - 1}
                        hitSlop={8}
                      >
                        <ArrowDown
                          size={16}
                          color={idx === orderedShortcuts.length - 1 ? tokens.textMuted : tokens.accent}
                        />
                      </Pressable>
                    </View>
                  </View>
                ))}
              </ScrollView>
            </MorphSurface>
          </View>
        </Modal>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 110,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  dateKicker: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.1,
    marginBottom: 3,
  },
  greeting: {
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  avatarBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    overflow: 'hidden',
  },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
  searchActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 20,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    height: 48,
  },
  searchPlaceholder: {
    fontSize: 14.5,
  },
  quickCreateBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionBlock: {
    marginBottom: 22,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  sectionAction: {
    fontSize: 13,
    fontWeight: '600',
  },
  horizontalGap: {
    gap: 12,
    paddingRight: 8,
  },
  studioPill: {
    width: 106,
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 8,
  },
  studioIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 7,
  },
  studioLabel: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  catDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  catText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  journalHero: {},
  journalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  journalIconBox: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  journalKicker: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.9,
    marginBottom: 2,
  },
  journalPrompt: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 19,
  },
  writeBadge: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
  },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 12,
  },
  eventBar: {
    width: 4,
    height: 30,
    borderRadius: 2,
  },
  eventTitle: {
    fontSize: 14.5,
    fontWeight: '600',
  },
  eventMeta: {
    fontSize: 12,
    marginTop: 2,
  },
  stickyPreviewCard: {
    width: 152,
    height: 132,
    padding: 12,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  stickyPreviewTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#26231C',
    marginBottom: 5,
  },
  stickyPreviewBody: {
    fontSize: 12.5,
    lineHeight: 17,
    color: '#3F3A2E',
  },
  recentWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  recentChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  shortcutGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  shortcutGridTile: {
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 6,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
});
