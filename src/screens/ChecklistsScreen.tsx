import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { FlashList } from '@shopify/flash-list';
import {
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Edit3,
  GripVertical,
  Heart,
  Mic,
  MoreVertical,
  Pin,
  Plus,
  Search,
  Share2,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';
import { Category, ChecklistItem, ChecklistList, PriorityLevel } from '../types/models';
import { RootStackParamList } from '../types/navigation';
import {
  addChecklistItem,
  ChecklistFilterMode,
  ChecklistListSortMode,
  clearCompletedChecklistItems,
  createChecklistList,
  deleteChecklistItem,
  deleteChecklistList,
  filterAndSortChecklistLists,
  getChecklistCompletionPct,
  listChecklists,
  reorderChecklistItems,
  sortChecklistItems,
  toggleChecklistItem,
  updateChecklistItem,
  updateChecklistList,
} from '../db/checklistsRepo';
import { listCategories } from '../db/foldersRepo';
import { recordRecentSection } from '../db/settingsRepo';
import { MorphSurface } from '../components/common/MorphSurface';
import { EmptyState } from '../components/common/EmptyState';
import { VoiceTypingModal } from '../components/common/VoiceTypingModal';

const PRIORITY_META: Record<PriorityLevel, { label: string; color: string }> = {
  low: { label: 'Low', color: '#6E7781' },
  medium: { label: 'Medium', color: '#4F5D95' },
  high: { label: 'High', color: '#B87B24' },
  urgent: { label: 'Urgent', color: '#C94256' },
};

const LIST_COLORS = ['#3E8473', '#6D68B5', '#A85C6F', '#B68536', '#4F5D95', '#5A7D5B'];

const FILTER_OPTIONS: Array<[ChecklistFilterMode, string]> = [
  ['all', 'All Lists'],
  ['active', 'Active'],
  ['completed', 'Completed'],
  ['pinned', 'Pinned'],
  ['favourite', 'Favourites'],
  ['due', 'With Due Dates'],
  ['archived', 'Archived'],
];

const LIST_SORT_OPTIONS: Array<[ChecklistListSortMode, string]> = [
  ['updated_desc', 'Date Modified'],
  ['created_desc', 'Date Created'],
  ['alpha_asc', 'Alphabetical (A–Z)'],
  ['completion_desc', 'Completion %'],
  ['due_asc', 'Due Date'],
  ['priority_desc', 'Priority'],
];

const ITEM_SORT_OPTIONS: Array<[ChecklistList['sortMode'], string]> = [
  ['manual', 'Manual Order'],
  ['completion', 'Pending First'],
  ['completed_first', 'Completed First'],
  ['alpha', 'Alphabetical (A–Z)'],
  ['priority', 'Priority'],
  ['due_date', 'Due Date'],
  ['created_desc', 'Date Created'],
];

export function ChecklistsScreen() {
  const { settings, tokens, updateSettings } = useTheme();
  const { checklistsRev, bumpChecklists } = useAppData();
  const nav = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'Checklists'>>();

  const [lists, setLists] = useState<ChecklistList[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [globalQuery, setGlobalQuery] = useState('');
  const [listFilter, setListFilter] = useState<ChecklistFilterMode>('all');
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);

  const listSortBy: ChecklistListSortMode = settings.checklistSortPreference ?? 'updated_desc';

  // Bottom sheets & overflow menus
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [pendingFilter, setPendingFilter] = useState<ChecklistFilterMode>('all');
  const [pendingCategory, setPendingCategory] = useState<string | null>(null);
  const [sortSheetOpen, setSortSheetOpen] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);

  // Active list & item UI state
  const [activeListId, setActiveListId] = useState<string | null>(route.params?.listId ?? null);
  const [listBarExpanded, setListBarExpanded] = useState(false);
  const [inListSearchOpen, setInListSearchOpen] = useState(false);
  const [inListQuery, setInListQuery] = useState('');
  const [reorderMode, setReorderMode] = useState(false);

  // Simple add item + collapsible options
  const [newItemText, setNewItemText] = useState('');
  const [showAddOptions, setShowAddOptions] = useState(false);
  const [newItemSection, setNewItemSection] = useState('General');
  const [newItemPriority, setNewItemPriority] = useState<PriorityLevel>('medium');
  const [newItemDueDate, setNewItemDueDate] = useState('');
  const [newItemDescription, setNewItemDescription] = useState('');

  // Create / Rename List Modal
  const [newListModal, setNewListModal] = useState(Boolean(route.params?.createNew));
  const [newListTitle, setNewListTitle] = useState('');
  const [newListDescription, setNewListDescription] = useState('');
  const [newListTags, setNewListTags] = useState('');
  const [newListCategoryId, setNewListCategoryId] = useState<string | null>(null);
  const [newListColor, setNewListColor] = useState(LIST_COLORS[0]);
  const [editingListMeta, setEditingListMeta] = useState(false);

  // Item Edit & Voice Typing Modals
  const [editingItem, setEditingItem] = useState<ChecklistItem | null>(null);
  const [voiceTarget, setVoiceTarget] = useState<'item' | 'newListTitle' | 'editItem' | null>(null);

  const load = useCallback(async () => {
    const [all, cats] = await Promise.all([listChecklists(), listCategories()]);
    setLists(all);
    setCategories(cats);
  }, []);

  useEffect(() => {
    load();
    recordRecentSection({
      id: 'checklists',
      label: 'Checklists',
      route: 'Checklists',
    }).catch(() => {});
  }, [load, checklistsRev]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const categoryNamesMap = useMemo(() => {
    const m: Record<string, string> = {};
    for (const c of categories) m[c.id] = c.name;
    return m;
  }, [categories]);

  const filteredLists = useMemo(
    () =>
      filterAndSortChecklistLists(lists, {
        query: globalQuery,
        filter: listFilter,
        categoryId: categoryFilter,
        categoryNamesMap,
        sortBy: listSortBy,
      }),
    [lists, globalQuery, listFilter, categoryFilter, categoryNamesMap, listSortBy],
  );

  const activeList = useMemo(
    () =>
      filteredLists.find((l) => l.id === activeListId) ??
      lists.find((l) => l.id === activeListId) ??
      filteredLists[0] ??
      null,
    [filteredLists, lists, activeListId],
  );

  const sortedItems = useMemo(() => {
    if (!activeList) return [];
    const effectiveSort = reorderMode ? 'manual' : activeList.sortMode;
    return sortChecklistItems(activeList.items, effectiveSort, inListQuery);
  }, [activeList, reorderMode, inListQuery]);

  type ChecklistRenderRow =
    | { rowType: 'header'; id: string; title: string; count: number }
    | { rowType: 'item'; id: string; item: ChecklistItem };

  const virtualRows = useMemo<ChecklistRenderRow[]>(() => {
    const map = new Map<string, ChecklistItem[]>();
    for (const item of sortedItems) {
      const sec = item.section || 'General';
      const arr = map.get(sec) ?? [];
      arr.push(item);
      map.set(sec, arr);
    }
    const rows: ChecklistRenderRow[] = [];
    const multiSection = map.size > 1 || (map.size === 1 && !map.has('General'));
    for (const [sec, items] of map.entries()) {
      if (multiSection) {
        rows.push({ rowType: 'header', id: `sec_${sec}`, title: sec, count: items.length });
      }
      for (const it of items) {
        rows.push({ rowType: 'item', id: it.id, item: it });
      }
    }
    return rows;
  }, [sortedItems]);

  const doneCount = activeList ? activeList.items.filter((i) => i.completed).length : 0;
  const totalCount = activeList ? activeList.items.length : 0;
  const pct = activeList ? getChecklistCompletionPct(activeList) : 0;
  const hasActiveFilter = listFilter !== 'all' || categoryFilter !== null;

  const handleAddItem = async () => {
    if (!activeList || !newItemText.trim()) return;
    if (settings.hapticsEnabled !== false) {
      Haptics.selectionAsync().catch(() => {});
    }
    await addChecklistItem({
      listId: activeList.id,
      text: newItemText.trim(),
      section: newItemSection.trim() || 'General',
      priority: newItemPriority,
      dueDate: newItemDueDate.trim() || null,
      description: newItemDescription.trim(),
    });
    setNewItemText('');
    setNewItemDueDate('');
    setNewItemDescription('');
    bumpChecklists();
  };

  const handleMoveItem = async (item: ChecklistItem, dir: -1 | 1) => {
    if (!activeList) return;
    const ordered = [...activeList.items].sort((a, b) => a.sortOrder - b.sortOrder);
    const idx = ordered.findIndex((x) => x.id === item.id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= ordered.length) return;
    const [moved] = ordered.splice(idx, 1);
    ordered.splice(target, 0, moved);
    await reorderChecklistItems(
      activeList.id,
      ordered.map((x) => x.id),
    );
    bumpChecklists();
  };

  const openCreateListModal = () => {
    setEditingListMeta(false);
    setNewListTitle('');
    setNewListDescription('');
    setNewListTags('');
    setNewListCategoryId(null);
    setNewListColor(LIST_COLORS[0]);
    setNewListModal(true);
  };

  const openEditListModal = () => {
    if (!activeList) return;
    setEditingListMeta(true);
    setNewListTitle(activeList.title);
    setNewListDescription(activeList.description ?? '');
    setNewListTags((activeList.tags ?? []).join(', '));
    setNewListCategoryId(activeList.categoryId ?? null);
    setNewListColor(activeList.colorHex || LIST_COLORS[0]);
    setOverflowOpen(false);
    setNewListModal(true);
  };

  const handleSaveListModal = async () => {
    if (!newListTitle.trim()) return;
    const tags = newListTags
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (editingListMeta && activeList) {
      await updateChecklistList(activeList.id, {
        title: newListTitle.trim(),
        description: newListDescription.trim(),
        categoryId: newListCategoryId,
        tags,
        colorHex: newListColor,
      });
    } else {
      const created = await createChecklistList({
        title: newListTitle,
        description: newListDescription,
        categoryId: newListCategoryId,
        tags,
        colorHex: newListColor,
      });
      setActiveListId(created.id);
    }
    setNewListTitle('');
    setNewListDescription('');
    setNewListTags('');
    setNewListCategoryId(null);
    setEditingListMeta(false);
    setNewListModal(false);
    bumpChecklists();
  };

  const handleShareList = async () => {
    if (!activeList) return;
    setOverflowOpen(false);
    const lines = activeList.items.map((it) => `${it.completed ? '[x]' : '[ ]'} ${it.text}`);
    const body = [activeList.title, ...lines].join('\n');
    try {
      await Share.share({ message: body, title: activeList.title });
    } catch {
      // User dismissed share sheet
    }
  };

  const openFilterSheet = () => {
    setPendingFilter(listFilter);
    setPendingCategory(categoryFilter);
    setFilterSheetOpen(true);
  };

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          {/* 1. Page Header */}
          <View style={styles.header}>
            <Pressable onPress={() => nav.goBack()} hitSlop={10}>
              <ArrowLeft size={22} color={tokens.text} />
            </Pressable>
            <Text style={[styles.headerTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
              Checklists
            </Text>
            <Pressable
              onPress={openCreateListModal}
              style={[styles.addBtn, { backgroundColor: tokens.accent }]}
            >
              <Plus size={18} color={tokens.accentOnAccent} />
            </Pressable>
          </View>

          {/* 2. Search Bar + Compact Filter & Sort Icons */}
          <View style={styles.searchActionRow}>
            <View
              style={[
                styles.searchBar,
                { flex: 1, backgroundColor: tokens.surface, borderColor: tokens.border },
              ]}
            >
              <Search size={15} color={tokens.textMuted} />
              <TextInput
                value={globalQuery}
                onChangeText={setGlobalQuery}
                placeholder="Search checklists or items…"
                placeholderTextColor={tokens.textMuted}
                style={{ flex: 1, color: tokens.text, fontSize: 13.5 }}
              />
              {globalQuery.length > 0 && (
                <Pressable onPress={() => setGlobalQuery('')} hitSlop={8}>
                  <X size={15} color={tokens.textMuted} />
                </Pressable>
              )}
            </View>

            <Pressable
              onPress={openFilterSheet}
              accessibilityLabel="Filter checklists"
              style={[
                styles.iconActionBtn,
                {
                  backgroundColor: hasActiveFilter ? tokens.accentSoft : tokens.surface,
                  borderColor: hasActiveFilter ? tokens.accent : tokens.border,
                },
              ]}
            >
              <SlidersHorizontal
                size={17}
                color={hasActiveFilter ? tokens.accent : tokens.textSecondary}
              />
              {hasActiveFilter && (
                <View style={[styles.activeDot, { backgroundColor: tokens.accent }]} />
              )}
            </Pressable>

            <Pressable
              onPress={() => setSortSheetOpen(true)}
              accessibilityLabel="Sort checklists"
              style={[
                styles.iconActionBtn,
                { backgroundColor: tokens.surface, borderColor: tokens.border },
              ]}
            >
              <ArrowUpDown size={17} color={tokens.textSecondary} />
            </Pressable>
          </View>

          {/* 3. Clean Expandable Checklist Selection Area */}
          {filteredLists.length > 0 && (
            <View style={styles.listSelectorWrap}>
              {listBarExpanded ? (
                <View style={styles.listsGrid}>
                  {filteredLists.map((l) => {
                    const active = activeList?.id === l.id;
                    const listPct = getChecklistCompletionPct(l);
                    return (
                      <Pressable
                        key={l.id}
                        onPress={() => {
                          setActiveListId(l.id);
                          setReorderMode(false);
                        }}
                        style={[
                          styles.listPill,
                          {
                            backgroundColor: active ? l.colorHex : tokens.surface,
                            borderColor: active ? l.colorHex : tokens.border,
                            borderRadius: tokens.radiusSm,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: active ? '#FFF' : tokens.text,
                            fontWeight: '700',
                            fontSize: 13,
                          }}
                        >
                          {l.title} · {listPct}%
                        </Text>
                      </Pressable>
                    );
                  })}
                  <Pressable
                    onPress={() => setListBarExpanded(false)}
                    accessibilityLabel="Collapse checklists bar"
                    style={[
                      styles.listExpandBtn,
                      { backgroundColor: tokens.accentSoft, borderColor: tokens.accent, borderRadius: tokens.radiusSm },
                    ]}
                  >
                    <ChevronUp size={15} color={tokens.accent} />
                    <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 12 }}>Less</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={styles.listsBarRow}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.listsStripCompact}
                    style={{ flex: 1, maxHeight: 42 }}
                  >
                    {filteredLists.map((l) => {
                      const active = activeList?.id === l.id;
                      const listPct = getChecklistCompletionPct(l);
                      return (
                        <Pressable
                          key={l.id}
                          onPress={() => {
                            setActiveListId(l.id);
                            setReorderMode(false);
                          }}
                          style={[
                            styles.listPill,
                            {
                              backgroundColor: active ? l.colorHex : tokens.surface,
                              borderColor: active ? l.colorHex : tokens.border,
                              borderRadius: tokens.radiusSm,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color: active ? '#FFF' : tokens.text,
                              fontWeight: '700',
                              fontSize: 13,
                            }}
                          >
                            {l.title} · {listPct}%
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                  {filteredLists.length > 1 && (
                    <Pressable
                      onPress={() => setListBarExpanded(true)}
                      accessibilityLabel="Expand checklists bar"
                      style={[
                        styles.listExpandBtn,
                        { backgroundColor: tokens.surface, borderColor: tokens.border, borderRadius: tokens.radiusSm },
                      ]}
                    >
                      <ChevronDown size={15} color={tokens.textSecondary} />
                      <Text style={{ color: tokens.textSecondary, fontWeight: '700', fontSize: 12 }}>
                        {filteredLists.length}
                      </Text>
                    </Pressable>
                  )}
                </View>
              )}
            </View>
          )}

          {!activeList ? (
            <EmptyState
              icon={<CheckSquare size={24} color={tokens.accent} />}
              title={globalQuery || hasActiveFilter ? 'No Matching Checklists' : 'No Checklists Yet'}
              subtitle={
                globalQuery || hasActiveFilter
                  ? 'Try clearing your search or adjusting filters.'
                  : 'Create lists for groceries, packing, study sprints, or daily routines.'
              }
              actionLabel={hasActiveFilter ? 'Reset Filters' : 'Create List'}
              onAction={() => {
                if (hasActiveFilter) {
                  setListFilter('all');
                  setCategoryFilter(null);
                  setGlobalQuery('');
                } else {
                  openCreateListModal();
                }
              }}
            />
          ) : (
            <FlashList
              data={virtualRows}
              keyExtractor={(r) => r.id}
              getItemType={(r) => r.rowType}
              contentContainerStyle={styles.contentPad}
              ListHeaderComponent={
                <View>
                  {/* 4. Selected Checklist Title & Progress Header */}
                  <MorphSurface variant="card" style={styles.progressCard}>
                    <View style={styles.progressHeader}>
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          {activeList.isPinned && <Pin size={13} color={tokens.accent} fill={tokens.accent} />}
                          {activeList.isFavourite && <Heart size={13} color="#C94256" fill="#C94256" />}
                          <Text style={[styles.listTitle, { color: tokens.text }]} numberOfLines={1}>
                            {activeList.title}
                          </Text>
                        </View>
                        <Text style={{ color: tokens.textSecondary, fontSize: 12.5, marginTop: 2 }}>
                          {doneCount} of {totalCount} done · {pct}%
                        </Text>
                      </View>

                      {reorderMode ? (
                        <Pressable
                          onPress={() => setReorderMode(false)}
                          style={[styles.miniPillBtn, { backgroundColor: tokens.accentSoft }]}
                        >
                          <Text style={{ color: tokens.accent, fontSize: 12, fontWeight: '700' }}>
                            Done
                          </Text>
                        </Pressable>
                      ) : (
                        <Pressable
                          onPress={() => setOverflowOpen(true)}
                          hitSlop={10}
                          accessibilityLabel="Checklist options"
                          style={[styles.moreBtn, { backgroundColor: tokens.surfaceInset }]}
                        >
                          <MoreVertical size={18} color={tokens.text} />
                        </Pressable>
                      )}
                    </View>

                    <View style={[styles.barTrack, { backgroundColor: tokens.surfaceInset }]}>
                      <View
                        style={[
                          styles.barFill,
                          { width: `${pct}%`, backgroundColor: activeList.colorHex },
                        ]}
                      />
                    </View>

                    {(inListSearchOpen || inListQuery.length > 0) && (
                      <View
                        style={[
                          styles.inListSearch,
                          { backgroundColor: tokens.surfaceInset, borderColor: tokens.border },
                        ]}
                      >
                        <Search size={14} color={tokens.textMuted} />
                        <TextInput
                          value={inListQuery}
                          onChangeText={setInListQuery}
                          placeholder={`Find in "${activeList.title}"…`}
                          placeholderTextColor={tokens.textMuted}
                          style={{ flex: 1, color: tokens.text, fontSize: 13 }}
                          autoFocus={inListSearchOpen && inListQuery.length === 0}
                        />
                        <Pressable
                          onPress={() => {
                            setInListQuery('');
                            setInListSearchOpen(false);
                          }}
                          hitSlop={8}
                        >
                          <X size={14} color={tokens.textMuted} />
                        </Pressable>
                      </View>
                    )}
                  </MorphSurface>

                  {/* 5. Simple Item Creation Field */}
                  <MorphSurface variant="card" style={styles.addBox}>
                    <View style={styles.addInputRow}>
                      <TextInput
                        value={newItemText}
                        onChangeText={setNewItemText}
                        onSubmitEditing={handleAddItem}
                        placeholder="Add item…"
                        placeholderTextColor={tokens.textMuted}
                        style={[
                          styles.itemInput,
                          { backgroundColor: tokens.surfaceInset, color: tokens.text },
                        ]}
                      />
                      <Pressable
                        onPress={() => setVoiceTarget('item')}
                        accessibilityLabel="Voice typing"
                        style={[styles.addItemBtn, { backgroundColor: tokens.accentSoft }]}
                      >
                        <Mic size={16} color={tokens.accent} />
                      </Pressable>
                      <Pressable
                        onPress={() => setShowAddOptions((v) => !v)}
                        accessibilityLabel="Item options"
                        style={[
                          styles.addItemBtn,
                          {
                            backgroundColor: showAddOptions
                              ? tokens.accentSoft
                              : tokens.surfaceInset,
                          },
                        ]}
                      >
                        {showAddOptions ? (
                          <ChevronUp size={16} color={tokens.accent} />
                        ) : (
                          <ChevronDown size={16} color={tokens.textSecondary} />
                        )}
                      </Pressable>
                      <Pressable
                        onPress={handleAddItem}
                        accessibilityLabel="Add item"
                        style={[styles.addItemBtn, { backgroundColor: activeList.colorHex }]}
                      >
                        <Plus size={18} color="#FFF" />
                      </Pressable>
                    </View>

                    {showAddOptions && (
                      <View style={styles.advancedAddBox}>
                        <View style={styles.metaBar}>
                          <TextInput
                            value={newItemSection}
                            onChangeText={setNewItemSection}
                            placeholder="Group (e.g. Produce)"
                            placeholderTextColor={tokens.textMuted}
                            style={[
                              styles.sectionInput,
                              { backgroundColor: tokens.surfaceInset, color: tokens.text },
                            ]}
                          />
                          <TextInput
                            value={newItemDueDate}
                            onChangeText={setNewItemDueDate}
                            placeholder="Due YYYY-MM-DD"
                            placeholderTextColor={tokens.textMuted}
                            style={[
                              styles.sectionInput,
                              { backgroundColor: tokens.surfaceInset, color: tokens.text },
                            ]}
                          />
                        </View>
                        <View style={styles.metaBar}>
                          {(['low', 'medium', 'high', 'urgent'] as PriorityLevel[]).map((pr) => (
                            <Pressable
                              key={pr}
                              onPress={() => setNewItemPriority(pr)}
                              style={[
                                styles.prioPill,
                                {
                                  backgroundColor:
                                    newItemPriority === pr
                                      ? `${PRIORITY_META[pr].color}25`
                                      : tokens.surfaceInset,
                                  borderColor:
                                    newItemPriority === pr
                                      ? PRIORITY_META[pr].color
                                      : 'transparent',
                                  borderWidth: 1,
                                },
                              ]}
                            >
                              <Text
                                style={{
                                  color: PRIORITY_META[pr].color,
                                  fontSize: 11,
                                  fontWeight: '700',
                                }}
                              >
                                {PRIORITY_META[pr].label}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                        <TextInput
                          value={newItemDescription}
                          onChangeText={setNewItemDescription}
                          placeholder="Optional note or quantity…"
                          placeholderTextColor={tokens.textMuted}
                          style={[
                            styles.sectionInput,
                            {
                              marginTop: 6,
                              width: '100%',
                              backgroundColor: tokens.surfaceInset,
                              color: tokens.text,
                            },
                          ]}
                        />
                      </View>
                    )}
                  </MorphSurface>
                </View>
              }
              renderItem={({ item: row }) => {
                if (row.rowType === 'header') {
                  return (
                    <Text style={[styles.secHeading, { color: tokens.textSecondary, marginTop: 14 }]}>
                      {row.title.toUpperCase()} ({row.count})
                    </Text>
                  );
                }
                const it = row.item;
                return (
                  <MorphSurface variant="card" noPadding style={{ marginBottom: 6 }}>
                    <View style={styles.itemRow}>
                      {reorderMode && (
                        <GripVertical size={16} color={tokens.textMuted} />
                      )}
                      <Pressable
                        onPress={async () => {
                          if (settings.hapticsEnabled !== false) {
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                          }
                          await toggleChecklistItem(it.id, activeList.id, !it.completed);
                          bumpChecklists();
                        }}
                        hitSlop={6}
                        style={[
                          styles.checkbox,
                          {
                            borderColor: it.completed
                              ? activeList.colorHex
                              : tokens.textMuted,
                            backgroundColor: it.completed
                              ? activeList.colorHex
                              : 'transparent',
                          },
                        ]}
                      >
                        {it.completed && <Check size={13} color="#FFF" />}
                      </Pressable>

                      <Pressable onPress={() => setEditingItem(it)} style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.itemText,
                            {
                              color: it.completed ? tokens.textMuted : tokens.text,
                              textDecorationLine: it.completed ? 'line-through' : 'none',
                            },
                          ]}
                        >
                          {it.text}
                        </Text>
                        {(!!it.dueDate || it.priority === 'high' || it.priority === 'urgent') && (
                          <View style={styles.itemSubRow}>
                            {(it.priority === 'high' || it.priority === 'urgent') && (
                              <Text
                                style={{
                                  color: PRIORITY_META[it.priority].color,
                                  fontSize: 11,
                                  fontWeight: '700',
                                }}
                              >
                                {PRIORITY_META[it.priority].label}
                              </Text>
                            )}
                            {!!it.dueDate && (
                              <Text style={{ color: tokens.textMuted, fontSize: 11 }}>
                                Due {it.dueDate}
                              </Text>
                            )}
                          </View>
                        )}
                      </Pressable>

                      {reorderMode && !inListQuery.trim() && (
                        <View style={styles.moveBtns}>
                          <Pressable onPress={() => handleMoveItem(it, -1)} hitSlop={8}>
                            <ArrowUp size={15} color={tokens.textSecondary} />
                          </Pressable>
                          <Pressable onPress={() => handleMoveItem(it, 1)} hitSlop={8}>
                            <ArrowDown size={15} color={tokens.textSecondary} />
                          </Pressable>
                        </View>
                      )}
                    </View>
                  </MorphSurface>
                );
              }}
            />
          )}

          {/* Filter Bottom Sheet */}
          <Modal
            visible={filterSheetOpen}
            transparent
            animationType="slide"
            onRequestClose={() => setFilterSheetOpen(false)}
          >
            <Pressable style={styles.sheetBackdrop} onPress={() => setFilterSheetOpen(false)}>
              <Pressable style={{ width: '100%' }} onPress={() => {}}>
                <MorphSurface variant="elevated" style={styles.sheetCard}>
                  <View style={styles.progressHeader}>
                    <Text style={[styles.modalTitle, { color: tokens.text, marginBottom: 0 }]}>
                      Filter Checklists
                    </Text>
                    <Pressable onPress={() => setFilterSheetOpen(false)}>
                      <X size={18} color={tokens.textMuted} />
                    </Pressable>
                  </View>

                  <Text style={[styles.sheetLabel, { color: tokens.textSecondary }]}>STATUS</Text>
                  <View style={styles.wrapRow}>
                    {FILTER_OPTIONS.map(([fk, lbl]) => {
                      const active = pendingFilter === fk;
                      return (
                        <Pressable
                          key={fk}
                          onPress={() => setPendingFilter(fk)}
                          style={[
                            styles.miniChip,
                            { backgroundColor: active ? tokens.accent : tokens.surfaceInset },
                          ]}
                        >
                          <Text
                            style={{
                              color: active ? tokens.accentOnAccent : tokens.text,
                              fontSize: 12.5,
                              fontWeight: '700',
                            }}
                          >
                            {lbl}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {categories.length > 0 && (
                    <>
                      <Text style={[styles.sheetLabel, { color: tokens.textSecondary, marginTop: 14 }]}>
                        CATEGORY
                      </Text>
                      <View style={styles.wrapRow}>
                        <Pressable
                          onPress={() => setPendingCategory(null)}
                          style={[
                            styles.miniChip,
                            {
                              backgroundColor:
                                pendingCategory === null ? tokens.accent : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color: pendingCategory === null ? tokens.accentOnAccent : tokens.text,
                              fontSize: 12.5,
                              fontWeight: '700',
                            }}
                          >
                            All Categories
                          </Text>
                        </Pressable>
                        {categories.map((c) => {
                          const active = pendingCategory === c.id;
                          return (
                            <Pressable
                              key={c.id}
                              onPress={() => setPendingCategory(active ? null : c.id)}
                              style={[
                                styles.miniChip,
                                { backgroundColor: active ? c.colorHex : tokens.surfaceInset },
                              ]}
                            >
                              <Text
                                style={{
                                  color: active ? '#FFF' : tokens.text,
                                  fontSize: 12.5,
                                  fontWeight: '600',
                                }}
                              >
                                {c.name}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </>
                  )}

                  <View style={[styles.modalActions, { marginTop: 18 }]}>
                    <Pressable
                      onPress={() => {
                        setPendingFilter('all');
                        setPendingCategory(null);
                        setListFilter('all');
                        setCategoryFilter(null);
                        setFilterSheetOpen(false);
                      }}
                    >
                      <Text style={{ color: tokens.textSecondary, padding: 10, fontWeight: '600' }}>
                        Reset
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setListFilter(pendingFilter);
                        setCategoryFilter(pendingCategory);
                        setFilterSheetOpen(false);
                      }}
                      style={[styles.saveBtn, { backgroundColor: tokens.accent }]}
                    >
                      <Text style={{ color: tokens.accentOnAccent, fontWeight: '700' }}>Apply</Text>
                    </Pressable>
                  </View>
                </MorphSurface>
              </Pressable>
            </Pressable>
          </Modal>

          {/* Sort Bottom Sheet */}
          <Modal
            visible={sortSheetOpen}
            transparent
            animationType="slide"
            onRequestClose={() => setSortSheetOpen(false)}
          >
            <Pressable style={styles.sheetBackdrop} onPress={() => setSortSheetOpen(false)}>
              <Pressable style={{ width: '100%' }} onPress={() => {}}>
                <MorphSurface variant="elevated" style={styles.sheetCard}>
                  <View style={styles.progressHeader}>
                    <Text style={[styles.modalTitle, { color: tokens.text, marginBottom: 0 }]}>
                      Sort
                    </Text>
                    <Pressable onPress={() => setSortSheetOpen(false)}>
                      <X size={18} color={tokens.textMuted} />
                    </Pressable>
                  </View>

                  {activeList && (
                    <>
                      <Text style={[styles.sheetLabel, { color: tokens.textSecondary }]}>
                        ITEMS IN "{activeList.title.toUpperCase()}"
                      </Text>
                      <View style={styles.wrapRow}>
                        {ITEM_SORT_OPTIONS.map(([sm, lbl]) => {
                          const active = activeList.sortMode === sm;
                          return (
                            <Pressable
                              key={sm}
                              onPress={async () => {
                                await updateChecklistList(activeList.id, { sortMode: sm });
                                setReorderMode(false);
                                bumpChecklists();
                                setSortSheetOpen(false);
                              }}
                              style={[
                                styles.miniChip,
                                {
                                  backgroundColor: active ? tokens.accent : tokens.surfaceInset,
                                },
                              ]}
                            >
                              <Text
                                style={{
                                  color: active ? tokens.accentOnAccent : tokens.text,
                                  fontSize: 12.5,
                                  fontWeight: '700',
                                }}
                              >
                                {lbl}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </>
                  )}

                  <Text
                    style={[
                      styles.sheetLabel,
                      { color: tokens.textSecondary, marginTop: activeList ? 16 : 4 },
                    ]}
                  >
                    CHECKLISTS ORDER
                  </Text>
                  <View style={styles.wrapRow}>
                    {LIST_SORT_OPTIONS.map(([sk, lbl]) => {
                      const active = listSortBy === sk;
                      return (
                        <Pressable
                          key={sk}
                          onPress={() => {
                            updateSettings({ checklistSortPreference: sk });
                            setSortSheetOpen(false);
                          }}
                          style={[
                            styles.miniChip,
                            { backgroundColor: active ? tokens.accent : tokens.surfaceInset },
                          ]}
                        >
                          <Text
                            style={{
                              color: active ? tokens.accentOnAccent : tokens.text,
                              fontSize: 12.5,
                              fontWeight: '700',
                            }}
                          >
                            {lbl}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </MorphSurface>
              </Pressable>
            </Pressable>
          </Modal>

          {/* Checklist Overflow Menu Sheet */}
          <Modal
            visible={overflowOpen}
            transparent
            animationType="fade"
            onRequestClose={() => setOverflowOpen(false)}
          >
            {activeList && (
              <Pressable style={styles.sheetBackdrop} onPress={() => setOverflowOpen(false)}>
                <Pressable style={{ width: '100%' }} onPress={() => {}}>
                  <MorphSurface variant="elevated" style={styles.sheetCard}>
                    <View style={styles.progressHeader}>
                      <Text style={[styles.modalTitle, { color: tokens.text, marginBottom: 0 }]} numberOfLines={1}>
                        {activeList.title}
                      </Text>
                      <Pressable onPress={() => setOverflowOpen(false)}>
                        <X size={18} color={tokens.textMuted} />
                      </Pressable>
                    </View>

                    {[
                      {
                        label: activeList.isPinned ? 'Unpin Checklist' : 'Pin Checklist',
                        icon: <Pin size={17} color={activeList.isPinned ? tokens.accent : tokens.text} />,
                        onPress: async () => {
                          setOverflowOpen(false);
                          await updateChecklistList(activeList.id, { isPinned: !activeList.isPinned });
                          bumpChecklists();
                        },
                      },
                      {
                        label: activeList.isFavourite ? 'Remove from Favourites' : 'Add to Favourites',
                        icon: <Heart size={17} color={activeList.isFavourite ? '#C94256' : tokens.text} />,
                        onPress: async () => {
                          setOverflowOpen(false);
                          await updateChecklistList(activeList.id, { isFavourite: !activeList.isFavourite });
                          bumpChecklists();
                        },
                      },
                      {
                        label: 'Rename & Edit Details',
                        icon: <Edit3 size={17} color={tokens.text} />,
                        onPress: openEditListModal,
                      },
                      {
                        label: 'Search Inside List',
                        icon: <Search size={17} color={tokens.text} />,
                        onPress: () => {
                          setOverflowOpen(false);
                          setInListSearchOpen(true);
                        },
                      },
                      {
                        label: 'Reorder Items Manually',
                        icon: <GripVertical size={17} color={tokens.text} />,
                        onPress: async () => {
                          setOverflowOpen(false);
                          if (activeList.sortMode !== 'manual') {
                            await updateChecklistList(activeList.id, { sortMode: 'manual' });
                            bumpChecklists();
                          }
                          setReorderMode(true);
                        },
                      },
                      ...(doneCount > 0
                        ? [
                            {
                              label: `Clear Completed (${doneCount})`,
                              icon: <Check size={17} color={tokens.text} />,
                              onPress: async () => {
                                setOverflowOpen(false);
                                await clearCompletedChecklistItems(activeList.id);
                                bumpChecklists();
                              },
                            },
                          ]
                        : []),
                      {
                        label: 'Share Checklist',
                        icon: <Share2 size={17} color={tokens.text} />,
                        onPress: handleShareList,
                      },
                      {
                        label: activeList.isArchived ? 'Unarchive Checklist' : 'Archive Checklist',
                        icon: <Archive size={17} color={tokens.text} />,
                        onPress: async () => {
                          setOverflowOpen(false);
                          await updateChecklistList(activeList.id, { isArchived: !activeList.isArchived });
                          bumpChecklists();
                        },
                      },
                      {
                        label: 'Delete Checklist',
                        icon: <Trash2 size={17} color={tokens.danger} />,
                        danger: true,
                        onPress: () => {
                          setOverflowOpen(false);
                          Alert.alert('Delete List?', `Delete "${activeList.title}"?`, [
                            { text: 'Cancel', style: 'cancel' },
                            {
                              text: 'Delete',
                              style: 'destructive',
                              onPress: async () => {
                                await deleteChecklistList(activeList.id);
                                setActiveListId(null);
                                bumpChecklists();
                              },
                            },
                          ]);
                        },
                      },
                    ].map((act) => (
                      <Pressable
                        key={act.label}
                        onPress={act.onPress}
                        style={styles.overflowRow}
                      >
                        {act.icon}
                        <Text
                          style={{
                            color: act.danger ? tokens.danger : tokens.text,
                            fontSize: 14.5,
                            fontWeight: '600',
                          }}
                        >
                          {act.label}
                        </Text>
                      </Pressable>
                    ))}
                  </MorphSurface>
                </Pressable>
              </Pressable>
            )}
          </Modal>

          {/* Create / Edit Checklist Modal */}
          <Modal
            visible={newListModal}
            transparent
            animationType="fade"
            onRequestClose={() => setNewListModal(false)}
          >
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
              style={styles.modalBackdrop}
            >
              <MorphSurface variant="elevated" style={styles.modalCard}>
                <Text style={[styles.modalTitle, { color: tokens.text }]}>
                  {editingListMeta ? 'Edit Checklist' : 'New Checklist'}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TextInput
                    value={newListTitle}
                    onChangeText={setNewListTitle}
                    onSubmitEditing={handleSaveListModal}
                    placeholder="List title (e.g. Travel Packing)"
                    placeholderTextColor={tokens.textMuted}
                    style={[
                      styles.modalInput,
                      { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text },
                    ]}
                  />
                  <Pressable
                    onPress={() => setVoiceTarget('newListTitle')}
                    style={[styles.addItemBtn, { backgroundColor: tokens.accentSoft, marginBottom: 8 }]}
                  >
                    <Mic size={16} color={tokens.accent} />
                  </Pressable>
                </View>
                <TextInput
                  value={newListDescription}
                  onChangeText={setNewListDescription}
                  placeholder="Description (optional)"
                  placeholderTextColor={tokens.textMuted}
                  style={[
                    styles.modalInput,
                    { backgroundColor: tokens.surfaceInset, color: tokens.text },
                  ]}
                />
                <TextInput
                  value={newListTags}
                  onChangeText={setNewListTags}
                  placeholder="Tags (comma-separated)"
                  placeholderTextColor={tokens.textMuted}
                  style={[
                    styles.modalInput,
                    { backgroundColor: tokens.surfaceInset, color: tokens.text },
                  ]}
                />
                {categories.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {categories.map((c) => {
                        const active = newListCategoryId === c.id;
                        return (
                          <Pressable
                            key={c.id}
                            onPress={() => setNewListCategoryId(active ? null : c.id)}
                            style={[
                              styles.miniChip,
                              { backgroundColor: active ? c.colorHex : tokens.surfaceInset },
                            ]}
                          >
                            <Text style={{ color: active ? '#FFF' : tokens.text, fontSize: 11, fontWeight: '600' }}>
                              {c.name}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </ScrollView>
                )}
                <View style={styles.colorRow}>
                  {LIST_COLORS.map((c) => (
                    <Pressable
                      key={c}
                      onPress={() => setNewListColor(c)}
                      style={[
                        styles.colorDot,
                        {
                          backgroundColor: c,
                          borderColor: newListColor === c ? tokens.text : 'transparent',
                          borderWidth: newListColor === c ? 2.5 : 0,
                        },
                      ]}
                    />
                  ))}
                </View>
                <View style={styles.modalActions}>
                  <Pressable onPress={() => setNewListModal(false)}>
                    <Text style={{ color: tokens.textSecondary, padding: 8, fontWeight: '600' }}>
                      Cancel
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={handleSaveListModal}
                    style={[styles.saveBtn, { backgroundColor: tokens.accent }]}
                  >
                    <Text style={{ color: tokens.accentOnAccent, fontWeight: '700' }}>
                      {editingListMeta ? 'Save' : 'Create'}
                    </Text>
                  </Pressable>
                </View>
              </MorphSurface>
            </KeyboardAvoidingView>
          </Modal>

          {/* Edit Checklist Item Modal */}
          <Modal
            visible={Boolean(editingItem)}
            transparent
            animationType="fade"
            onRequestClose={() => setEditingItem(null)}
          >
            {editingItem && (
              <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                style={styles.modalBackdrop}
              >
                <MorphSurface variant="elevated" style={styles.modalCard}>
                  <View style={styles.progressHeader}>
                    <Text style={[styles.modalTitle, { color: tokens.text, marginBottom: 0 }]} numberOfLines={1}>
                      Edit Item
                    </Text>
                    <Pressable onPress={() => setEditingItem(null)}>
                      <X size={18} color={tokens.textMuted} />
                    </Pressable>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
                    <TextInput
                      value={editingItem.text}
                      onChangeText={(t) => setEditingItem({ ...editingItem, text: t })}
                      placeholder="Item title"
                      placeholderTextColor={tokens.textMuted}
                      style={[
                        styles.modalInput,
                        { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text },
                      ]}
                    />
                    <Pressable
                      onPress={() => setVoiceTarget('editItem')}
                      style={[styles.addItemBtn, { backgroundColor: tokens.accentSoft, marginBottom: 8 }]}
                    >
                      <Mic size={16} color={tokens.accent} />
                    </Pressable>
                  </View>
                  <TextInput
                    value={editingItem.description}
                    onChangeText={(d) => setEditingItem({ ...editingItem, description: d })}
                    placeholder="Description or note…"
                    placeholderTextColor={tokens.textMuted}
                    style={[
                      styles.modalInput,
                      { backgroundColor: tokens.surfaceInset, color: tokens.text },
                    ]}
                  />
                  <View style={styles.metaBar}>
                    <TextInput
                      value={editingItem.section}
                      onChangeText={(sec) => setEditingItem({ ...editingItem, section: sec })}
                      placeholder="Section"
                      placeholderTextColor={tokens.textMuted}
                      style={[
                        styles.sectionInput,
                        { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text },
                      ]}
                    />
                    <TextInput
                      value={editingItem.dueDate ?? ''}
                      onChangeText={(dd) =>
                        setEditingItem({ ...editingItem, dueDate: dd.trim() || null })
                      }
                      placeholder="Due YYYY-MM-DD"
                      placeholderTextColor={tokens.textMuted}
                      style={[
                        styles.sectionInput,
                        { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text },
                      ]}
                    />
                  </View>
                  <View style={[styles.metaBar, { marginBottom: 14 }]}>
                    {(['low', 'medium', 'high', 'urgent'] as PriorityLevel[]).map((pr) => (
                      <Pressable
                        key={pr}
                        onPress={() => setEditingItem({ ...editingItem, priority: pr })}
                        style={[
                          styles.prioPill,
                          {
                            backgroundColor:
                              editingItem.priority === pr
                                ? `${PRIORITY_META[pr].color}25`
                                : tokens.surfaceInset,
                            borderColor:
                              editingItem.priority === pr ? PRIORITY_META[pr].color : 'transparent',
                            borderWidth: 1,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: PRIORITY_META[pr].color,
                            fontSize: 11,
                            fontWeight: '700',
                          }}
                        >
                          {PRIORITY_META[pr].label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <View style={[styles.modalActions, { justifyContent: 'space-between', alignItems: 'center' }]}>
                    <Pressable
                      onPress={async () => {
                        await deleteChecklistItem(editingItem.id, editingItem.listId);
                        setEditingItem(null);
                        bumpChecklists();
                      }}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 5, padding: 6 }}
                    >
                      <Trash2 size={15} color={tokens.danger} />
                      <Text style={{ color: tokens.danger, fontWeight: '700', fontSize: 13 }}>
                        Delete
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={async () => {
                        await updateChecklistItem(editingItem.id, editingItem.listId, {
                          text: editingItem.text,
                          description: editingItem.description,
                          section: editingItem.section.trim() || 'General',
                          priority: editingItem.priority,
                          dueDate: editingItem.dueDate,
                        });
                        setEditingItem(null);
                        bumpChecklists();
                      }}
                      style={[styles.saveBtn, { backgroundColor: tokens.accent }]}
                    >
                      <Text style={{ color: tokens.accentOnAccent, fontWeight: '700' }}>
                        Save Item
                      </Text>
                    </Pressable>
                  </View>
                </MorphSurface>
              </KeyboardAvoidingView>
            )}
          </Modal>

          <VoiceTypingModal
            visible={Boolean(voiceTarget)}
            title="Voice Checklist Input"
            onClose={() => setVoiceTarget(null)}
            onInsertText={(text) => {
              if (voiceTarget === 'item') {
                setNewItemText((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text));
              } else if (voiceTarget === 'newListTitle') {
                setNewListTitle((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text));
              } else if (voiceTarget === 'editItem' && editingItem) {
                setEditingItem({
                  ...editingItem,
                  text: editingItem.text.trim()
                    ? `${editingItem.text.trimEnd()} ${text}`
                    : text,
                });
              }
            }}
          />
        </KeyboardAvoidingView>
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
  searchActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: 11,
    borderWidth: 1,
  },
  iconActionBtn: {
    width: 40,
    height: 40,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  activeDot: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  listSelectorWrap: {
    paddingHorizontal: 16,
    marginBottom: 4,
  },
  listsBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  listsStripCompact: {
    paddingVertical: 2,
    gap: 8,
    alignItems: 'center',
  },
  listsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 2,
    alignItems: 'center',
  },
  listExpandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
  },
  listPill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderWidth: 1,
  },
  contentPad: {
    padding: 16,
    paddingBottom: 100,
  },
  progressCard: {
    marginBottom: 10,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  listTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  moreBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniPillBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9,
  },
  barTrack: {
    height: 6,
    borderRadius: 4,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
  },
  inListSearch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    minHeight: 36,
    borderRadius: 9,
    borderWidth: 1,
    marginTop: 10,
  },
  addBox: {
    marginBottom: 8,
  },
  addInputRow: {
    flexDirection: 'row',
    gap: 7,
  },
  itemInput: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    fontSize: 14,
  },
  addItemBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  advancedAddBox: {
    marginTop: 8,
  },
  metaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  sectionInput: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    fontSize: 12.5,
    minWidth: 100,
  },
  prioPill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
  },
  miniChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 9,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  secHeading: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    marginBottom: 6,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemText: {
    fontSize: 15,
    fontWeight: '500',
  },
  itemSubRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  moveBtns: {
    flexDirection: 'row',
    gap: 10,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.45)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  sheetCard: {
    width: '100%',
    borderRadius: 20,
    paddingBottom: 18,
  },
  sheetLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 8,
    marginTop: 6,
  },
  overflowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 10,
  },
  modalInput: {
    width: '100%',
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    fontSize: 14.5,
    marginBottom: 8,
  },
  colorRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  colorDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  saveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
});
