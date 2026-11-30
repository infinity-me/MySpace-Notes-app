import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Camera,
  Feather,
  Heart,
  MapPin,
  Plus,
  Sparkles,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';
import { useSecurity } from '../security/SecurityContext';
import { GratitudeEntry, NoteListItem } from '../types/models';
import { RootStackParamList } from '../types/navigation';
import { queryNoteListItems } from '../db/notesRepo';
import { listGratitudeEntries, addGratitudeEntry } from '../db/gratitudeRepo';
import { recordRecentSection } from '../db/settingsRepo';
import { formatReadableDate, toDateISO } from '../utils/date';
import { MorphSurface } from '../components/common/MorphSurface';
import { EmptyState } from '../components/common/EmptyState';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export function JournalMemoriesScreen() {
  const { tokens } = useTheme();
  const { notesRev, gratitudeRev, bumpGratitude, showError } = useAppData();
  const { requestAuthentication } = useSecurity();
  const nav = useNavigation<Nav>();
  const route = useRoute<RouteProp<RootStackParamList, 'JournalMemories'>>();

  const [tab, setTab] = useState<'journal' | 'memories' | 'stories' | 'gratitude'>(
    route.params?.initialTab ?? 'journal',
  );
  const [entries, setEntries] = useState<NoteListItem[]>([]);
  const [gratitudeList, setGratitudeList] = useState<GratitudeEntry[]>([]);
  const [yearFilter, setYearFilter] = useState<string>('ALL');

  const load = useCallback(async () => {
    if (tab === 'gratitude') {
      const g = await listGratitudeEntries({ limit: 200 });
      setGratitudeList(g);
      return;
    }
    const view =
      tab === 'journal' ? 'journal' : tab === 'memories' ? 'memories' : 'stories';
    const items = await queryNoteListItems({ smartView: view, sortBy: 'updated_desc', limit: 200 });
    setEntries(items);
  }, [tab]);

  useEffect(() => {
    load();
    recordRecentSection({
      id: 'journal_memories',
      label: 'Journal & Memories',
      route: 'JournalMemories',
    }).catch(() => {});
  }, [load, notesRev, gratitudeRev]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) {
      const y = (e.eventDate ?? toDateISO(new Date(e.createdAt))).slice(0, 4);
      set.add(y);
    }
    return ['ALL', ...Array.from(set).sort((a, b) => b.localeCompare(a))];
  }, [entries]);

  const filtered = useMemo(() => {
    if (yearFilter === 'ALL') return entries;
    return entries.filter((e) => {
      const y = (e.eventDate ?? toDateISO(new Date(e.createdAt))).slice(0, 4);
      return y === yearFilter;
    });
  }, [entries, yearFilter]);

  const openItem = async (item: NoteListItem) => {
    if (item.isLocked) {
      const ok = await requestAuthentication('Unlock entry');
      if (!ok) return;
    }
    nav.navigate('NoteEditor', { noteId: item.id });
  };

  const createNew = () => {
    if (tab === 'gratitude') {
      nav.navigate('Gratitude', { dateISO: toDateISO() });
      return;
    }
    nav.navigate('NoteEditor', {
      initialKind: tab === 'journal' ? 'journal' : tab === 'memories' ? 'memory' : 'story',
      initialDateISO: toDateISO(),
    });
  };

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable onPress={() => nav.goBack()} hitSlop={10}>
            <ArrowLeft size={22} color={tokens.text} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
            Life Studio
          </Text>
          <Pressable
            onPress={createNew}
            style={[styles.addBtn, { backgroundColor: tokens.accent }]}
          >
            <Plus size={18} color={tokens.accentOnAccent} />
          </Pressable>
        </View>

        {/* Segmented Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsRow}
          style={{ maxHeight: 50, marginBottom: 4 }}
        >
          {[
            { key: 'journal' as const, label: 'Journal', icon: Feather },
            { key: 'memories' as const, label: 'Memories', icon: Camera },
            { key: 'stories' as const, label: 'Stories', icon: BookOpen },
            { key: 'gratitude' as const, label: 'Gratitude', icon: Heart },
          ].map((t) => {
            const active = tab === t.key;
            const Icon = t.icon;
            return (
              <Pressable
                key={t.key}
                onPress={() => {
                  setYearFilter('ALL');
                  setTab(t.key);
                }}
                style={[
                  styles.segTab,
                  {
                    backgroundColor: active ? tokens.accent : tokens.surface,
                    borderColor: active ? tokens.accent : tokens.border,
                    borderRadius: tokens.radiusSm,
                    paddingHorizontal: 14,
                    flex: undefined,
                  },
                ]}
              >
                <Icon size={15} color={active ? tokens.accentOnAccent : tokens.textSecondary} />
                <Text
                  style={{
                    color: active ? tokens.accentOnAccent : tokens.text,
                    fontWeight: '700',
                    fontSize: 13,
                  }}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Year Filter Pills */}
        {availableYears.length > 2 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.yearsRow}
            style={{ maxHeight: 40 }}
          >
            {availableYears.map((y) => {
              const active = yearFilter === y;
              return (
                <Pressable
                  key={y}
                  onPress={() => setYearFilter(y)}
                  style={[
                    styles.yearChip,
                    { backgroundColor: active ? tokens.accentSoft : tokens.surface },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? tokens.accent : tokens.textSecondary,
                      fontWeight: '700',
                      fontSize: 12,
                    }}
                  >
                    {y === 'ALL' ? 'All Years' : y}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        <ScrollView contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
          {tab === 'gratitude' ? (
            <View style={{ gap: 10 }}>
              <Pressable
                onPress={() => nav.navigate('Gratitude', { dateISO: toDateISO() })}
                style={{
                  backgroundColor: tokens.accentSoft,
                  borderRadius: tokens.radiusSm,
                  padding: 14,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 14 }}>
                    Open Full Gratitude Log
                  </Text>
                  <Text style={{ color: tokens.textSecondary, fontSize: 12, marginTop: 2 }}>
                    Add daily reflections, filter by mood, and review past days.
                  </Text>
                </View>
                <Plus size={18} color={tokens.accent} />
              </Pressable>
              {gratitudeList.length === 0 ? (
                <EmptyState
                  icon={<Heart size={24} color={tokens.accent} />}
                  title="No gratitude notes yet"
                  subtitle="Capture small moments you appreciate each day."
                  actionLabel="Add Gratitude"
                  onAction={() => nav.navigate('Gratitude', { dateISO: toDateISO() })}
                />
              ) : (
                gratitudeList.map((g) => (
                  <MorphSurface key={g.id} variant="card">
                    <Text style={{ color: tokens.accent, fontSize: 11.5, fontWeight: '700', marginBottom: 4 }}>
                      {g.dateISO} · {g.category}{g.mood ? ` · ${g.mood}` : ''}
                    </Text>
                    <Text style={{ color: tokens.text, fontSize: 14.5, lineHeight: 20 }}>
                      ✦ {g.content}
                    </Text>
                  </MorphSurface>
                ))
              )}
            </View>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Sparkles size={24} color={tokens.accent} />}
              title={
                tab === 'journal'
                  ? 'A calm space for your thoughts'
                  : tab === 'memories'
                  ? 'Preserve moments worth keeping'
                  : 'Write your first story'
              }
              subtitle={
                tab === 'journal'
                  ? 'Reflect daily, weekly or monthly with mood and gratitude.'
                  : tab === 'memories'
                  ? 'Store places, special days, photographs, and conversations.'
                  : 'Organise creative writing and life stories into chapters.'
              }
              actionLabel={`New ${tab === 'journal' ? 'Entry' : tab === 'memories' ? 'Memory' : 'Story'}`}
              onAction={createNew}
            />
          ) : (
            <View style={{ gap: 12 }}>
              {filtered.map((item) => (
                <Pressable key={item.id} onPress={() => openItem(item)}>
                  <MorphSurface variant="card" noPadding>
                    <View style={styles.cardBody}>
                      {item.coverThumbnailUri && !item.isLocked && (
                        <Image
                          source={{ uri: item.coverThumbnailUri }}
                          style={[styles.heroImg, { borderRadius: tokens.radiusSm }]}
                          contentFit="cover"
                        />
                      )}

                      <View style={styles.metaLine}>
                        <View style={styles.metaLeft}>
                          <Calendar size={12} color={tokens.accent} />
                          <Text style={{ color: tokens.accent, fontSize: 12, fontWeight: '700' }}>
                            {item.eventDate ?? formatReadableDate(item.updatedAt)}
                          </Text>
                          {item.mood && (
                            <View style={[styles.moodBadge, { backgroundColor: tokens.accentSoft }]}>
                              <Text style={{ color: tokens.accent, fontSize: 10.5, fontWeight: '700' }}>
                                {item.mood}
                              </Text>
                            </View>
                          )}
                          {item.memoryType && (
                            <View style={[styles.moodBadge, { backgroundColor: tokens.surfaceInset }]}>
                              <Text style={{ color: tokens.textSecondary, fontSize: 10.5, fontWeight: '600' }}>
                                {item.memoryType}
                              </Text>
                            </View>
                          )}
                        </View>
                        {item.kind === 'story' && (
                          <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                            {Math.max(1, Math.ceil(item.wordCount / 200))} min read
                          </Text>
                        )}
                      </View>

                      <Text
                        style={[
                          styles.cardTitle,
                          { color: tokens.text, fontFamily: tokens.fontFamily },
                        ]}
                      >
                        {item.isLocked ? 'Locked Entry' : item.title || 'Untitled'}
                      </Text>

                      {!item.isLocked && !!item.excerpt && (
                        <Text
                          style={[styles.cardExcerpt, { color: tokens.textSecondary }]}
                          numberOfLines={3}
                        >
                          {item.excerpt}
                        </Text>
                      )}

                      {!!item.locationName && (
                        <View style={styles.locRow}>
                          <MapPin size={12} color={tokens.textMuted} />
                          <Text style={{ color: tokens.textMuted, fontSize: 12 }}>
                            {item.locationName}
                          </Text>
                        </View>
                      )}
                    </View>
                  </MorphSurface>
                </Pressable>
              ))}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  headerTitle: {
    fontSize: 21,
    fontWeight: '700',
  },
  addBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  segTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderWidth: 1,
  },
  yearsRow: {
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 8,
  },
  yearChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  scrollPad: {
    paddingHorizontal: 16,
    paddingBottom: 90,
  },
  cardBody: {
    padding: 14,
  },
  heroImg: {
    width: '100%',
    height: 150,
    marginBottom: 10,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  metaLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  moodBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 4,
  },
  cardExcerpt: {
    fontSize: 13.5,
    lineHeight: 19,
  },
  locRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 8,
  },
});
