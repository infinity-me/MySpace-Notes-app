import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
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
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { FlashList } from '@shopify/flash-list';
import {
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  CheckSquare,
  Heart,
  Mic,
  Pin,
  Plus,
  Search,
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

export function ChecklistsScreen() {
  const { tokens } = useTheme();
  const { checklistsRev, bumpChecklists } = useAppData();
  const nav = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'Checklists'>>();

  const [lists, setLists] = useState<ChecklistList[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [globalQuery, setGlobalQuery] = useState('');
  const [listFilter, setListFilter] = useState<ChecklistFilterMode>('all');
  const [listSortBy, setListSortBy] = useState<ChecklistListSortMode>('updated_desc');
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [inListQuery, setInListQuery] = useState('');
  const [activeListId, setActiveListId] = useState<string | null>(
    route.params?.listId ?? null,
  );
  const [newItemText, setNewItemText] = useState('');
  const [newItemSection, setNewItemSection] = useState('General');
  const [newItemPriority, setNewItemPriority] = useState<PriorityLevel>('medium');
  const [newListModal, setNewListModal] = useState(Boolean(route.params?.createNew));
  const [newListTitle, setNewListTitle] = useState('');
  const [newListDescription, setNewListDescription] = useState('');
  const [newListTags, setNewListTags] = useState('');
  const [newListCategoryId, setNewListCategoryId] = useState<string | null>(null);
  const [newListColor, setNewListColor] = useState(LIST_COLORS[0]);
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
    const q = inListQuery.trim().toLowerCase();
    const copy = activeList.items.filter(
      (it) =>
        !q ||
        it.text.toLowerCase().includes(q) ||
        it.description.toLowerCase().includes(q) ||
        it.section.toLowerCase().includes(q),
    );
    const prRank: Record<PriorityLevel, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
    switch (activeList.sortMode) {
      case 'alpha':
        return copy.sort((a, b) => a.text.localeCompare(b.text));
      case 'completion':
        return copy.sort((a, b) => Number(a.completed) - Number(b.completed));
      case 'priority':
        return copy.sort((a, b) => prRank[a.priority] - prRank[b.priority] || a.sortOrder - b.sortOrder);
      case 'due_date':
        return copy.sort((a, b) => (a.dueDate ?? '9999-99-99').localeCompare(b.dueDate ?? '9999-99-99'));
      case 'created_desc':
        return copy.sort((a, b) => b.createdAt - a.createdAt);
      case 'manual':
      default:
        return copy.sort((a, b) => a.sortOrder - b.sortOrder);
    }
  }, [activeList, inListQuery]);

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
    for (const [sec, items] of map.entries()) {
      rows.push({ rowType: 'header', id: `sec_${sec}`, title: sec, count: items.length });
      for (const it of items) {
        rows.push({ rowType: 'item', id: it.id, item: it });
      }
    }
    return rows;
  }, [sortedItems]);

  const doneCount = activeList ? activeList.items.filter((i) => i.completed).length : 0;
  const totalCount = activeList ? activeList.items.length : 0;
  const pct = activeList ? getChecklistCompletionPct(activeList) : 0;

  const handleAddItem = async () => {
    if (!activeList || !newItemText.trim()) return;
    Haptics.selectionAsync().catch(() => {});
    await addChecklistItem({
      listId: activeList.id,
      text: newItemText.trim(),
      section: newItemSection.trim() || 'General',
      priority: newItemPriority,
    });
    setNewItemText('');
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

  const handleCreateList = async () => {
    if (!newListTitle.trim()) return;
    const tags = newListTags
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const created = await createChecklistList({
      title: newListTitle,
      description: newListDescription,
      categoryId: newListCategoryId,
      tags,
      colorHex: newListColor,
    });
    setNewListTitle('');
    setNewListDescription('');
    setNewListTags('');
    setNewListCategoryId(null);
    setNewListModal(false);
    setActiveListId(created.id);
    bumpChecklists();
  };

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
        {/* Header */}
        <View style={styles.header}>
          <Pressable onPress={() => nav.goBack()} hitSlop={10}>
            <ArrowLeft size={22} color={tokens.text} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
            Checklists
          </Text>
          <Pressable
            onPress={() => setNewListModal(true)}
            style={[styles.addBtn, { backgroundColor: tokens.accent }]}
          >
            <Plus size={18} color={tokens.accentOnAccent} />
          </Pressable>
        </View>

        {/* Global Checklist Search */}
        <View style={{ paddingHorizontal: 16, marginBottom: 8 }}>
          <View style={[styles.searchBar, { backgroundColor: tokens.surface, borderColor: tokens.border }]}>
            <Search size={16} color={tokens.textMuted} />
            <TextInput
              value={globalQuery}
              onChangeText={setGlobalQuery}
              placeholder="Search lists, items, descriptions, tags…"
              placeholderTextColor={tokens.textMuted}
              style={{ flex: 1, color: tokens.text, fontSize: 13.5 }}
            />
            {globalQuery.length > 0 && (
              <Pressable onPress={() => setGlobalQuery('')} hitSlop={8}>
                <X size={15} color={tokens.textMuted} />
              </Pressable>
            )}
          </View>
        </View>

        {/* List Filters & Sort */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.listsStrip, { marginBottom: 6 }]}
          style={{ maxHeight: 36 }}
        >
          {(
            [
              ['all', 'All'],
              ['active', 'Active'],
              ['completed', 'Completed'],
              ['pinned', 'Pinned'],
              ['favourite', 'Favourite'],
              ['due', 'Due Dates'],
              ['archived', 'Archived'],
            ] as Array<[ChecklistFilterMode, string]>
          ).map(([fk, lbl]) => {
            const active = listFilter === fk;
            return (
              <Pressable
                key={fk}
                onPress={() => setListFilter(fk)}
                style={[
                  styles.miniChip,
                  { backgroundColor: active ? tokens.accent : tokens.surface },
                ]}
              >
                <Text style={{ color: active ? tokens.accentOnAccent : tokens.textSecondary, fontSize: 11.5, fontWeight: '700' }}>
                  {lbl}
                </Text>
              </Pressable>
            );
          })}
          {(
            [
              ['updated_desc', 'Sort: Modified'],
              ['created_desc', 'Sort: Created'],
              ['alpha_asc', 'Sort: A–Z'],
              ['completion_desc', 'Sort: % Done'],
              ['due_asc', 'Sort: Due'],
              ['priority_desc', 'Sort: Priority'],
            ] as Array<[ChecklistListSortMode, string]>
          ).map(([sk, lbl]) => {
            const active = listSortBy === sk;
            return (
              <Pressable
                key={sk}
                onPress={() => setListSortBy(sk)}
                style={[
                  styles.miniChip,
                  { backgroundColor: active ? tokens.accentSoft : tokens.surfaceInset },
                ]}
              >
                <Text style={{ color: active ? tokens.accent : tokens.textMuted, fontSize: 11.5, fontWeight: '600' }}>
                  {lbl}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {categories.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[styles.listsStrip, { marginBottom: 6 }]}
            style={{ maxHeight: 32 }}
          >
            {categories.slice(0, 8).map((c) => {
              const active = categoryFilter === c.id;
              return (
                <Pressable
                  key={c.id}
                  onPress={() => setCategoryFilter(active ? null : c.id)}
                  style={[
                    styles.miniChip,
                    { backgroundColor: active ? c.colorHex : tokens.surfaceInset },
                  ]}
                >
                  <Text style={{ color: active ? '#FFF' : tokens.textSecondary, fontSize: 11, fontWeight: '600' }}>
                    {c.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {/* Lists Selector Strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.listsStrip}
          style={{ maxHeight: 46 }}
        >
          {filteredLists.map((l) => {
            const active = activeList?.id === l.id;
            const listPct = getChecklistCompletionPct(l);
            return (
              <Pressable
                key={l.id}
                onPress={() => setActiveListId(l.id)}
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
                  {l.title} ({listPct}%)
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {!activeList ? (
          <EmptyState
            icon={<CheckSquare size={24} color={tokens.accent} />}
            title={globalQuery || listFilter !== 'all' ? 'No Matching Checklists' : 'No Checklists Yet'}
            subtitle={
              globalQuery || listFilter !== 'all'
                ? 'Try clearing your search or switching filters.'
                : 'Create lists for groceries, travel packing, study sprints, or daily routines.'
            }
            actionLabel="Create List"
            onAction={() => setNewListModal(true)}
          />
        ) : (
          <FlashList
            data={virtualRows}
            keyExtractor={(r) => r.id}
            getItemType={(r) => r.rowType}
            contentContainerStyle={styles.contentPad}
            ListHeaderComponent={
              <View>
                {/* Completion Progress Card */}
                <MorphSurface variant="card" style={styles.progressCard}>
                  <View style={styles.progressHeader}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={[styles.listTitle, { color: tokens.text }]}>
                        {activeList.title}
                      </Text>
                      <Text style={{ color: tokens.textSecondary, fontSize: 12.5 }}>
                        {doneCount} of {totalCount} completed · {pct}%
                      </Text>
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Pressable
                        onPress={async () => {
                          await updateChecklistList(activeList.id, { isPinned: !activeList.isPinned });
                          bumpChecklists();
                        }}
                        hitSlop={6}
                      >
                        <Pin
                          size={16}
                          color={activeList.isPinned ? tokens.accent : tokens.textMuted}
                          fill={activeList.isPinned ? tokens.accent : 'none'}
                        />
                      </Pressable>
                      <Pressable
                        onPress={async () => {
                          await updateChecklistList(activeList.id, { isFavourite: !activeList.isFavourite });
                          bumpChecklists();
                        }}
                        hitSlop={6}
                      >
                        <Heart
                          size={16}
                          color={activeList.isFavourite ? '#C94256' : tokens.textMuted}
                          fill={activeList.isFavourite ? '#C94256' : 'none'}
                        />
                      </Pressable>
                      <Pressable
                        onPress={async () => {
                          await updateChecklistList(activeList.id, { isArchived: !activeList.isArchived });
                          bumpChecklists();
                        }}
                        hitSlop={6}
                      >
                        <Archive
                          size={16}
                          color={activeList.isArchived ? tokens.warning : tokens.textMuted}
                        />
                      </Pressable>
                      <Pressable
                        onPress={() => {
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
                        }}
                      >
                        <Trash2 size={17} color={tokens.danger} />
                      </Pressable>
                    </View>
                  </View>

                  <View style={[styles.barTrack, { backgroundColor: tokens.surfaceInset }]}>
                    <View
                      style={[
                        styles.barFill,
                        { width: `${pct}%`, backgroundColor: activeList.colorHex },
                      ]}
                    />
                  </View>

                  {/* Sort & Clear Controls */}
                  <View style={styles.sortRow}>
                    {(
                      [
                        ['manual', 'Manual'],
                        ['alpha', 'A–Z'],
                        ['completion', 'Pending First'],
                        ['priority', 'Priority'],
                        ['due_date', 'Due Date'],
                        ['created_desc', 'Newest'],
                      ] as Array<[ChecklistList['sortMode'], string]>
                    ).map(([sm, label]) => {
                      const active = activeList.sortMode === sm;
                      return (
                        <Pressable
                          key={sm}
                          onPress={async () => {
                            await updateChecklistList(activeList.id, { sortMode: sm });
                            bumpChecklists();
                          }}
                          style={[
                            styles.miniChip,
                            {
                              backgroundColor: active
                                ? tokens.accentSoft
                                : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color: active ? tokens.accent : tokens.textSecondary,
                              fontSize: 11.5,
                              fontWeight: '700',
                            }}
                          >
                            {label}
                          </Text>
                        </Pressable>
                      );
                    })}
                    {doneCount > 0 && (
                      <Pressable
                        onPress={async () => {
                          await clearCompletedChecklistItems(activeList.id);
                          bumpChecklists();
                        }}
                        style={[styles.miniChip, { backgroundColor: tokens.dangerSoft }]}
                      >
                        <Text style={{ color: tokens.danger, fontSize: 11.5, fontWeight: '700' }}>
                          Clear Done
                        </Text>
                      </Pressable>
                    )}
                  </View>
                </MorphSurface>

                {/* In-List Search Filter */}
                <View style={[styles.searchBar, { backgroundColor: tokens.surface, borderColor: tokens.border, marginBottom: 10 }]}>
                  <Search size={14} color={tokens.textMuted} />
                  <TextInput
                    value={inListQuery}
                    onChangeText={setInListQuery}
                    placeholder={`Search inside "${activeList.title}"…`}
                    placeholderTextColor={tokens.textMuted}
                    style={{ flex: 1, color: tokens.text, fontSize: 13 }}
                  />
                  {inListQuery.length > 0 && (
                    <Pressable onPress={() => setInListQuery('')} hitSlop={8}>
                      <X size={14} color={tokens.textMuted} />
                    </Pressable>
                  )}
                </View>

                {/* Quick Add Item Box */}
                <MorphSurface variant="card" style={styles.addBox}>
                  <View style={styles.addInputRow}>
                    <TextInput
                      value={newItemText}
                      onChangeText={setNewItemText}
                      onSubmitEditing={handleAddItem}
                      placeholder="Add item (e.g. Milk, Sourdough, Charger)…"
                      placeholderTextColor={tokens.textMuted}
                      style={[
                        styles.itemInput,
                        { backgroundColor: tokens.surfaceInset, color: tokens.text },
                      ]}
                    />
                    <Pressable
                      onPress={() => setVoiceTarget('item')}
                      style={[styles.addItemBtn, { backgroundColor: tokens.accentSoft }]}
                    >
                      <Mic size={16} color={tokens.accent} />
                    </Pressable>
                    <Pressable
                      onPress={handleAddItem}
                      style={[styles.addItemBtn, { backgroundColor: activeList.colorHex }]}
                    >
                      <Plus size={18} color="#FFF" />
                    </Pressable>
                  </View>

                  <View style={styles.metaBar}>
                    <TextInput
                      value={newItemSection}
                      onChangeText={setNewItemSection}
                      placeholder="Section"
                      placeholderTextColor={tokens.textMuted}
                      style={[
                        styles.sectionInput,
                        { backgroundColor: tokens.surfaceInset, color: tokens.text },
                      ]}
                    />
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
                              newItemPriority === pr ? PRIORITY_META[pr].color : 'transparent',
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
                    <Pressable
                      onPress={async () => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                        await toggleChecklistItem(it.id, activeList.id, !it.completed);
                        bumpChecklists();
                      }}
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

                    <Pressable
                      onPress={() => setEditingItem(it)}
                      style={{ flex: 1 }}
                    >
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
                      {(!!it.description || !!it.dueDate || it.priority !== 'medium') && (
                        <View style={styles.itemSubRow}>
                          {it.priority !== 'medium' && (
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
                          {!!it.description && (
                            <Text style={{ color: tokens.textSecondary, fontSize: 11.5 }} numberOfLines={1}>
                              {it.description}
                            </Text>
                          )}
                        </View>
                      )}
                    </Pressable>

                    {activeList.sortMode === 'manual' && !inListQuery.trim() && (
                      <View style={styles.moveBtns}>
                        <Pressable onPress={() => handleMoveItem(it, -1)} hitSlop={6}>
                          <ArrowUp size={14} color={tokens.textMuted} />
                        </Pressable>
                        <Pressable onPress={() => handleMoveItem(it, 1)} hitSlop={6}>
                          <ArrowDown size={14} color={tokens.textMuted} />
                        </Pressable>
                      </View>
                    )}

                    <Pressable
                      onPress={async () => {
                        await deleteChecklistItem(it.id, activeList.id);
                        bumpChecklists();
                      }}
                      hitSlop={8}
                    >
                      <Trash2 size={15} color={tokens.danger} />
                    </Pressable>
                  </View>
                </MorphSurface>
              );
            }}
          />
        )}

        {/* New Checklist Modal */}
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
              <Text style={[styles.modalTitle, { color: tokens.text }]}>New Checklist</Text>
              <View
                style={{
                  backgroundColor: `${newListColor}18`,
                  borderColor: `${newListColor}55`,
                  borderWidth: 1,
                  borderRadius: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  marginBottom: 10,
                }}
              >
                <Text style={{ color: tokens.textMuted, fontSize: 10.5, fontWeight: '700' }}>
                  LIVE PREVIEW
                </Text>
                <Text style={{ color: newListColor, fontSize: 16, fontWeight: '700', marginTop: 2 }} numberOfLines={1}>
                  {newListTitle.trim() || 'Untitled List'}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TextInput
                  value={newListTitle}
                  onChangeText={setNewListTitle}
                  onSubmitEditing={handleCreateList}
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
                    {categories.slice(0, 8).map((c) => {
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
                  onPress={handleCreateList}
                  style={[styles.saveBtn, { backgroundColor: tokens.accent }]}
                >
                  <Text style={{ color: tokens.accentOnAccent, fontWeight: '700' }}>Create</Text>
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
                  <Text style={[styles.modalTitle, { color: tokens.text }]} numberOfLines={1}>
                    {editingItem.text.trim() || 'Edit Item'}
                  </Text>
                  <Pressable onPress={() => setEditingItem(null)}>
                    <X size={18} color={tokens.textMuted} />
                  </Pressable>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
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
                <TextInput
                  value={editingItem.dueDate ?? ''}
                  onChangeText={(dd) =>
                    setEditingItem({ ...editingItem, dueDate: dd.trim() || null })
                  }
                  placeholder="Due date (YYYY-MM-DD)"
                  placeholderTextColor={tokens.textMuted}
                  style={[
                    styles.modalInput,
                    { backgroundColor: tokens.surfaceInset, color: tokens.text, marginBottom: 10 },
                  ]}
                />
                <Pressable
                  onPress={async () => {
                    await updateChecklistItem(editingItem.id, editingItem.listId, {
                      text: editingItem.text,
                      description: editingItem.description,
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
  listsStrip: {
    paddingHorizontal: 16,
    gap: 8,
    alignItems: 'center',
  },
  listPill: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderWidth: 1,
  },
  contentPad: {
    padding: 16,
    paddingBottom: 100,
  },
  progressCard: {
    marginBottom: 12,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  listTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  barTrack: {
    height: 7,
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 10,
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
  },
  sortRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  miniChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  addBox: {},
  addInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  itemInput: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    fontSize: 14,
  },
  addItemBtn: {
    width: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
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
  modalInput: {
    width: '100%',
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    fontSize: 14.5,
    marginBottom: 8,
  },
  metaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  sectionInput: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    fontSize: 12,
    minWidth: 86,
  },
  prioPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 7,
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
    gap: 8,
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
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 10,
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
