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
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  CheckSquare,
  Plus,
  Trash2,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';
import { ChecklistItem, ChecklistList, PriorityLevel } from '../types/models';
import { RootStackParamList } from '../types/navigation';
import {
  addChecklistItem,
  clearCompletedChecklistItems,
  createChecklistList,
  deleteChecklistItem,
  deleteChecklistList,
  listChecklists,
  reorderChecklistItems,
  toggleChecklistItem,
  updateChecklistItem,
  updateChecklistList,
} from '../db/checklistsRepo';
import { recordRecentSection } from '../db/settingsRepo';
import { MorphSurface } from '../components/common/MorphSurface';
import { EmptyState } from '../components/common/EmptyState';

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
  const [activeListId, setActiveListId] = useState<string | null>(
    route.params?.listId ?? null,
  );
  const [newItemText, setNewItemText] = useState('');
  const [newItemSection, setNewItemSection] = useState('General');
  const [newItemPriority, setNewItemPriority] = useState<PriorityLevel>('medium');
  const [newListModal, setNewListModal] = useState(false);
  const [newListTitle, setNewListTitle] = useState('');
  const [newListColor, setNewListColor] = useState(LIST_COLORS[0]);
  const [editingItem, setEditingItem] = useState<ChecklistItem | null>(null);

  const load = useCallback(async () => {
    const all = await listChecklists();
    setLists(all);
    if (all.length > 0 && (!activeListId || !all.some((l) => l.id === activeListId))) {
      setActiveListId(all[0].id);
    }
  }, [activeListId]);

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

  const activeList = useMemo(
    () => lists.find((l) => l.id === activeListId) ?? lists[0] ?? null,
    [lists, activeListId],
  );

  const sortedItems = useMemo(() => {
    if (!activeList) return [];
    const copy = [...activeList.items];
    if (activeList.sortMode === 'alpha') {
      return copy.sort((a, b) => a.text.localeCompare(b.text));
    }
    if (activeList.sortMode === 'completion') {
      return copy.sort((a, b) => Number(a.completed) - Number(b.completed));
    }
    return copy.sort((a, b) => a.sortOrder - b.sortOrder);
  }, [activeList]);

  const sections = useMemo(() => {
    const map = new Map<string, ChecklistItem[]>();
    for (const item of sortedItems) {
      const sec = item.section || 'General';
      const arr = map.get(sec) ?? [];
      arr.push(item);
      map.set(sec, arr);
    }
    return Array.from(map.entries());
  }, [sortedItems]);

  const doneCount = activeList ? activeList.items.filter((i) => i.completed).length : 0;
  const totalCount = activeList ? activeList.items.length : 0;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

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
    const ordered = [...sortedItems];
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
    const created = await createChecklistList({
      title: newListTitle,
      colorHex: newListColor,
    });
    setNewListTitle('');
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

        {/* Lists Selector Strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.listsStrip}
          style={{ maxHeight: 46 }}
        >
          {lists.map((l) => {
            const active = activeList?.id === l.id;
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
                  {l.title}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {!activeList ? (
          <EmptyState
            icon={<CheckSquare size={24} color={tokens.accent} />}
            title="No Checklists Yet"
            subtitle="Create lists for groceries, travel packing, study sprints, or daily routines."
            actionLabel="Create List"
            onAction={() => setNewListModal(true)}
          />
        ) : (
          <ScrollView contentContainerStyle={styles.contentPad} keyboardShouldPersistTaps="handled">
            {/* Completion Progress Card */}
            <MorphSurface variant="card" style={styles.progressCard}>
              <View style={styles.progressHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.listTitle, { color: tokens.text }]}>
                    {activeList.title}
                  </Text>
                  <Text style={{ color: tokens.textSecondary, fontSize: 12.5 }}>
                    {doneCount} of {totalCount} completed · {pct}%
                  </Text>
                </View>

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
                {(['manual', 'alpha', 'completion'] as const).map((sm) => {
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
                        {sm === 'manual' ? 'Manual' : sm === 'alpha' ? 'A–Z' : 'Pending First'}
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

            {/* Grouped Checklist Items */}
            {sections.map(([sectionName, secItems]) => (
              <View key={sectionName} style={{ marginTop: 14 }}>
                <Text style={[styles.secHeading, { color: tokens.textSecondary }]}>
                  {sectionName.toUpperCase()} ({secItems.length})
                </Text>
                <MorphSurface variant="card" noPadding>
                  {secItems.map((it, idx) => (
                    <View
                      key={it.id}
                      style={[
                        styles.itemRow,
                        idx < secItems.length - 1
                          ? {
                              borderBottomWidth: StyleSheet.hairlineWidth,
                              borderBottomColor: tokens.divider,
                            }
                          : null,
                      ]}
                    >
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

                      {activeList.sortMode === 'manual' && (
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
                  ))}
                </MorphSurface>
              </View>
            ))}
          </ScrollView>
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
              <TextInput
                value={newListTitle}
                onChangeText={setNewListTitle}
                onSubmitEditing={handleCreateList}
                placeholder="List title (e.g. Travel Packing)"
                placeholderTextColor={tokens.textMuted}
                style={[
                  styles.itemInput,
                  { backgroundColor: tokens.surfaceInset, color: tokens.text, marginBottom: 12 },
                ]}
              />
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
                <TextInput
                  value={editingItem.text}
                  onChangeText={(t) => setEditingItem({ ...editingItem, text: t })}
                  placeholder="Item title"
                  placeholderTextColor={tokens.textMuted}
                  style={[
                    styles.itemInput,
                    { backgroundColor: tokens.surfaceInset, color: tokens.text, marginBottom: 8 },
                  ]}
                />
                <TextInput
                  value={editingItem.description}
                  onChangeText={(d) => setEditingItem({ ...editingItem, description: d })}
                  placeholder="Description or note…"
                  placeholderTextColor={tokens.textMuted}
                  style={[
                    styles.itemInput,
                    { backgroundColor: tokens.surfaceInset, color: tokens.text, marginBottom: 8 },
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
                    styles.itemInput,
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
