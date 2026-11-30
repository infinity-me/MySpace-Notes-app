import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { FlashList } from '@shopify/flash-list';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ArrowLeft, CheckSquare, Clock, Search, Sparkles, X } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useSecurity } from '../security/SecurityContext';
import { RootStackParamList } from '../types/navigation';
import {
  Category,
  ChecklistList,
  Folder,
  NoteListItem,
  Tag,
} from '../types/models';
import { queryNoteListItems } from '../db/notesRepo';
import { searchChecklists } from '../db/checklistsRepo';
import { listCategories, listFolders, listTags } from '../db/foldersRepo';
import {
  clearRecentSearches,
  getRecentSearches,
  recordRecentSearch,
} from '../db/settingsRepo';
import { MorphSurface } from '../components/common/MorphSurface';
import { NoteCard } from '../components/notes/NoteCard';
import { EmptyState } from '../components/common/EmptyState';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export function SearchScreen() {
  const { settings, tokens } = useTheme();
  const { requestAuthentication } = useSecurity();
  const nav = useNavigation<Nav>();

  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);

  const [filterCatId, setFilterCatId] = useState<string | null>(null);
  const [filterFolderId, setFilterFolderId] = useState<string | null>(null);
  const [filterTagId, setFilterTagId] = useState<string | null>(null);
  const [filterAttType, setFilterAttType] = useState<'all' | 'audio' | 'pdf' | 'attachments'>('all');
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [onlyFav, setOnlyFav] = useState(false);
  const [daysBack, setDaysBack] = useState<number | null>(null);

  const [results, setResults] = useState<NoteListItem[]>([]);
  const [checklistMatches, setChecklistMatches] = useState<ChecklistList[]>([]);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    (async () => {
      const [rec, cats, flds, tgs] = await Promise.all([
        getRecentSearches(),
        listCategories(),
        listFolders(),
        listTags(),
      ]);
      setRecent(rec);
      setCategories(cats);
      setFolders(flds.filter((f) => !f.isPrivate));
      setTags(tgs);
    })();
  }, []);

  const runSearch = useCallback(
    async (text: string) => {
      const hasAnyFilter =
        Boolean(text.trim()) ||
        Boolean(filterCatId) ||
        Boolean(filterFolderId) ||
        Boolean(filterTagId) ||
        filterAttType !== 'all' ||
        onlyPinned ||
        onlyFav ||
        Boolean(daysBack);

      if (!hasAnyFilter) {
        setResults([]);
        setChecklistMatches([]);
        return;
      }

      const [noteRes, chkRes] = await Promise.all([
        queryNoteListItems({
          search: text,
          categoryId: filterCatId,
          folderId: filterFolderId,
          tagId: filterTagId,
          smartView:
            filterAttType !== 'all'
              ? filterAttType
              : onlyPinned
              ? 'pinned'
              : onlyFav
              ? 'favourites'
              : 'all',
          smartFilter: {
            favouriteOnly: onlyFav || undefined,
            pinnedOnly: onlyPinned || undefined,
            dateDaysBack: daysBack ?? undefined,
          },
          limit: 120,
        }),
        text.trim() ? searchChecklists(text) : Promise.resolve([]),
      ]);

      setResults(noteRes);
      setChecklistMatches(chkRes);
    },
    [filterCatId, filterFolderId, filterTagId, filterAttType, onlyPinned, onlyFav, daysBack],
  );

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      runSearch(query);
    }, 180);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, runSearch]);

  const handleSubmit = async () => {
    if (query.trim()) {
      await recordRecentSearch(query);
      setRecent(await getRecentSearches());
    }
  };

  const openNote = async (n: NoteListItem) => {
    if (n.isLocked) {
      const ok = await requestAuthentication('Unlock note');
      if (!ok) return;
    }
    if (query.trim()) {
      await recordRecentSearch(query);
    }
    nav.navigate('NoteEditor', { noteId: n.id });
  };

  const suggestions = ['Journal', 'Travel', 'Checklist', 'Story', 'Ideas'];

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        {/* Search Input Bar */}
        <View style={styles.searchHeader}>
          <Pressable onPress={() => nav.goBack()} hitSlop={10}>
            <ArrowLeft size={22} color={tokens.text} />
          </Pressable>
          <MorphSurface variant="card" noPadding style={styles.inputBox}>
            <Search size={17} color={tokens.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={handleSubmit}
              placeholder="Search titles, content, tags, links, files…"
              placeholderTextColor={tokens.textMuted}
              autoFocus
              returnKeyType="search"
              style={[
                styles.input,
                { color: tokens.text, fontFamily: tokens.fontFamily },
              ]}
            />
            {query.length > 0 && (
              <Pressable onPress={() => setQuery('')} hitSlop={8}>
                <X size={16} color={tokens.textMuted} />
              </Pressable>
            )}
          </MorphSurface>
        </View>

        {/* Filter Chips */}
        <View style={{ marginBottom: 8 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            <Pressable
              onPress={() => setOnlyPinned((p) => !p)}
              style={[
                styles.chip,
                { backgroundColor: onlyPinned ? tokens.accent : tokens.surface },
              ]}
            >
              <Text style={{ color: onlyPinned ? tokens.accentOnAccent : tokens.textSecondary, fontSize: 12, fontWeight: '600' }}>
                Pinned
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setOnlyFav((p) => !p)}
              style={[
                styles.chip,
                { backgroundColor: onlyFav ? tokens.accent : tokens.surface },
              ]}
            >
              <Text style={{ color: onlyFav ? tokens.accentOnAccent : tokens.textSecondary, fontSize: 12, fontWeight: '600' }}>
                Favourites
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setDaysBack((d) => (d === 7 ? null : 7))}
              style={[
                styles.chip,
                { backgroundColor: daysBack === 7 ? tokens.accent : tokens.surface },
              ]}
            >
              <Text style={{ color: daysBack === 7 ? tokens.accentOnAccent : tokens.textSecondary, fontSize: 12, fontWeight: '600' }}>
                Last 7 Days
              </Text>
            </Pressable>
            {(['attachments', 'audio', 'pdf'] as const).map((att) => {
              const active = filterAttType === att;
              return (
                <Pressable
                  key={att}
                  onPress={() => setFilterAttType(active ? 'all' : att)}
                  style={[
                    styles.chip,
                    { backgroundColor: active ? tokens.accent : tokens.surface },
                  ]}
                >
                  <Text style={{ color: active ? tokens.accentOnAccent : tokens.textSecondary, fontSize: 12, fontWeight: '600' }}>
                    {att.toUpperCase()}
                  </Text>
                </Pressable>
              );
            })}
            {categories.slice(0, 6).map((c) => {
              const active = filterCatId === c.id;
              return (
                <Pressable
                  key={c.id}
                  onPress={() => setFilterCatId(active ? null : c.id)}
                  style={[
                    styles.chip,
                    { backgroundColor: active ? c.colorHex : tokens.surface },
                  ]}
                >
                  <Text style={{ color: active ? '#fff' : tokens.textSecondary, fontSize: 12, fontWeight: '600' }}>
                    {c.name}
                  </Text>
                </Pressable>
              );
            })}
            {folders.slice(0, 4).map((f) => {
              const active = filterFolderId === f.id;
              return (
                <Pressable
                  key={f.id}
                  onPress={() => setFilterFolderId(active ? null : f.id)}
                  style={[
                    styles.chip,
                    { backgroundColor: active ? tokens.accent : tokens.surface },
                  ]}
                >
                  <Text style={{ color: active ? tokens.accentOnAccent : tokens.textSecondary, fontSize: 12, fontWeight: '600' }}>
                    {f.name}
                  </Text>
                </Pressable>
              );
            })}
            {tags.slice(0, 6).map((t) => {
              const active = filterTagId === t.id;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => setFilterTagId(active ? null : t.id)}
                  style={[
                    styles.chip,
                    { backgroundColor: active ? t.colorHex : `${t.colorHex}20` },
                  ]}
                >
                  <Text style={{ color: active ? '#fff' : t.colorHex, fontSize: 12, fontWeight: '600' }}>
                    #{t.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* Empty query -> Recent & Suggestions */}
        {query.trim() === '' &&
        !filterCatId &&
        !filterFolderId &&
        !filterTagId &&
        filterAttType === 'all' &&
        !onlyPinned &&
        !onlyFav &&
        !daysBack ? (
          <ScrollView contentContainerStyle={styles.idlePad}>
            {recent.length > 0 && (
              <View style={styles.block}>
                <View style={styles.blockHeader}>
                  <Text style={[styles.blockTitle, { color: tokens.textSecondary }]}>
                    RECENT SEARCHES
                  </Text>
                  <Pressable
                    onPress={async () => {
                      await clearRecentSearches();
                      setRecent([]);
                    }}
                  >
                    <Text style={{ color: tokens.accent, fontSize: 12.5, fontWeight: '600' }}>
                      Clear
                    </Text>
                  </Pressable>
                </View>
                <View style={styles.wrapChips}>
                  {recent.map((r) => (
                    <Pressable key={r} onPress={() => setQuery(r)}>
                      <MorphSurface variant="pill" noPadding style={styles.recentPill}>
                        <Clock size={13} color={tokens.textMuted} />
                        <Text style={{ color: tokens.text, fontSize: 13 }}>{r}</Text>
                      </MorphSurface>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            <View style={styles.block}>
              <Text style={[styles.blockTitle, { color: tokens.textSecondary, marginBottom: 10 }]}>
                SUGGESTIONS
              </Text>
              <View style={styles.wrapChips}>
                {suggestions.map((s) => (
                  <Pressable key={s} onPress={() => setQuery(s)}>
                    <MorphSurface variant="pill" noPadding style={styles.recentPill}>
                      <Sparkles size={13} color={tokens.accent} />
                      <Text style={{ color: tokens.text, fontSize: 13 }}>{s}</Text>
                    </MorphSurface>
                  </Pressable>
                ))}
              </View>
            </View>
          </ScrollView>
        ) : (
          <FlashList
            data={results}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.resultsPad}
            ListHeaderComponent={
              checklistMatches.length > 0 ? (
                <View style={{ marginBottom: 14 }}>
                  <Text style={[styles.blockTitle, { color: tokens.textSecondary, marginBottom: 8 }]}>
                    CHECKLISTS ({checklistMatches.length})
                  </Text>
                  {checklistMatches.map((cl) => (
                    <Pressable
                      key={cl.id}
                      onPress={() => nav.navigate('Checklists', { listId: cl.id })}
                      style={{ marginBottom: 8 }}
                    >
                      <MorphSurface variant="card" noPadding style={styles.chkRow}>
                        <CheckSquare size={16} color={cl.colorHex} />
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14 }}>
                            {cl.title}
                          </Text>
                          <Text style={{ color: tokens.textMuted, fontSize: 12 }}>
                            {cl.items.filter((i) => i.completed).length}/{cl.items.length} done
                          </Text>
                        </View>
                      </MorphSurface>
                    </Pressable>
                  ))}
                </View>
              ) : null
            }
            ListEmptyComponent={
              checklistMatches.length === 0 ? (
                <EmptyState
                  icon={<Search size={24} color={tokens.accent} />}
                  title="No matching entries"
                  subtitle="Try fewer keywords or clear active filters. Locked and hidden notes remain protected."
                />
              ) : null
            }
            renderItem={({ item }) => (
              <View style={{ marginBottom: 10 }}>
                <NoteCard
                  note={item}
                  layout="comfortable"
                  globalPreviewMode={settings.notesPreviewMode}
                  selected={false}
                  selectionMode={false}
                  onPress={openNote}
                  onLongPress={() => {}}
                />
              </View>
            )}
          />
        )}
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  searchHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  inputBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: 46,
  },
  input: {
    flex: 1,
    fontSize: 15,
  },
  chipRow: {
    paddingHorizontal: 16,
    gap: 8,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
  },
  idlePad: {
    padding: 18,
  },
  block: {
    marginBottom: 24,
  },
  blockHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  blockTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  wrapChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  recentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  resultsPad: {
    paddingHorizontal: 16,
    paddingBottom: 60,
  },
  chkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
  },
});
