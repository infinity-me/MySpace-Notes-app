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
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import {
  ArrowLeft,
  Calendar,
  Edit3,
  Heart,
  Mic,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';
import { GratitudeEntry, MoodType } from '../types/models';
import { RootStackParamList } from '../types/navigation';
import {
  addGratitudeEntry,
  deleteGratitudeEntry,
  listGratitudeEntries,
  updateGratitudeEntry,
} from '../db/gratitudeRepo';
import { recordRecentSection } from '../db/settingsRepo';
import { formatFullDateISO, toDateISO } from '../utils/date';
import { MorphSurface } from '../components/common/MorphSurface';
import { EmptyState } from '../components/common/EmptyState';
import { VoiceTypingModal } from '../components/common/VoiceTypingModal';

const GRATITUDE_CATEGORIES = ['Daily', 'People', 'Health', 'Moments', 'Work'];
const GRATITUDE_MOODS: { key: MoodType; label: string }[] = [
  { key: 'grateful', label: 'Grateful' },
  { key: 'calm', label: 'Calm' },
  { key: 'joyful', label: 'Joyful' },
  { key: 'inspired', label: 'Inspired' },
  { key: 'reflective', label: 'Reflective' },
];

export function GratitudeScreen() {
  const { tokens } = useTheme();
  const { gratitudeRev, bumpGratitude, showError } = useAppData();
  const nav = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'Gratitude'>>();

  const [entries, setEntries] = useState<GratitudeEntry[]>([]);
  const [content, setContent] = useState('');
  const [dateISO, setDateISO] = useState(route.params?.dateISO ?? toDateISO());
  const [category, setCategory] = useState('Daily');
  const [mood, setMood] = useState<MoodType | null>('grateful');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const [editing, setEditing] = useState<GratitudeEntry | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await listGratitudeEntries({ search: search.trim() || undefined });
      setEntries(list);
    } catch (err) {
      showError(err, 'gratitude', load);
    }
  }, [search, showError]);

  useEffect(() => {
    load();
    recordRecentSection({
      id: 'gratitude',
      label: 'Gratitude',
      route: 'Gratitude',
    }).catch(() => {});
  }, [load, gratitudeRev]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const handleSaveNew = async () => {
    const trimmed = content.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      await addGratitudeEntry({
        content: trimmed,
        dateISO: /^\d{4}-\d{2}-\d{2}$/.test(dateISO.trim()) ? dateISO.trim() : toDateISO(),
        mood,
        category,
      });
      setContent('');
      bumpGratitude();
      await load();
    } catch (err) {
      showError(err, 'gratitude', handleSaveNew);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editing || !editing.content.trim()) return;
    try {
      await updateGratitudeEntry(editing.id, {
        content: editing.content,
        dateISO: editing.dateISO,
        mood: editing.mood,
        category: editing.category,
      });
      setEditing(null);
      bumpGratitude();
      await load();
    } catch (err) {
      showError(err, 'gratitude');
    }
  };

  const handleDelete = (item: GratitudeEntry) => {
    Alert.alert('Delete Gratitude Entry?', 'Remove this gratitude reflection?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteGratitudeEntry(item.id);
            bumpGratitude();
            await load();
          } catch (err) {
            showError(err, 'gratitude');
          }
        },
      },
    ]);
  };

  const grouped = useMemo(() => {
    const map = new Map<string, GratitudeEntry[]>();
    for (const entry of entries) {
      const arr = map.get(entry.dateISO) ?? [];
      arr.push(entry);
      map.set(entry.dateISO, arr);
    }
    return Array.from(map.entries());
  }, [entries]);

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.header}>
            <Pressable onPress={() => nav.goBack()} hitSlop={10}>
              <ArrowLeft size={22} color={tokens.text} />
            </Pressable>
            <View style={{ alignItems: 'center' }}>
              <Text style={[styles.headerTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
                Gratitude
              </Text>
              <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                {entries.length} reflection{entries.length === 1 ? '' : 's'}
              </Text>
            </View>
            <View style={{ width: 22 }} />
          </View>

          <ScrollView
            contentContainerStyle={styles.scrollPad}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Composer */}
            <MorphSurface variant="elevated" style={styles.composerCard}>
              <View style={[styles.composerHeader, { justifyContent: 'space-between' }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={15} color={tokens.accent} />
                  <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14.5 }}>
                    I am grateful for…
                  </Text>
                </View>
                <Pressable
                  onPress={() => setVoiceOpen(true)}
                  style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, backgroundColor: tokens.accentSoft }}
                >
                  <Mic size={15} color={tokens.accent} />
                </Pressable>
              </View>

              <TextInput
                value={content}
                onChangeText={setContent}
                placeholder="A kind word, quiet morning coffee, progress on a goal…"
                placeholderTextColor={tokens.textMuted}
                multiline
                style={[
                  styles.composerInput,
                  { backgroundColor: tokens.surfaceInset, color: tokens.text },
                ]}
              />

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {GRATITUDE_CATEGORIES.map((c) => {
                  const active = category === c;
                  return (
                    <Pressable
                      key={c}
                      onPress={() => setCategory(c)}
                      style={[
                        styles.chip,
                        { backgroundColor: active ? tokens.accent : tokens.surfaceInset },
                      ]}
                    >
                      <Text
                        style={{
                          color: active ? tokens.accentOnAccent : tokens.textSecondary,
                          fontSize: 11.5,
                          fontWeight: '700',
                        }}
                      >
                        {c}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[styles.chipRow, { marginTop: 6 }]}
              >
                {GRATITUDE_MOODS.map((m) => {
                  const active = mood === m.key;
                  return (
                    <Pressable
                      key={m.key}
                      onPress={() => setMood(active ? null : m.key)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? tokens.accentSoft : tokens.surfaceInset,
                          borderColor: active ? tokens.accent : 'transparent',
                          borderWidth: 1,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: active ? tokens.accent : tokens.textSecondary,
                          fontSize: 11.5,
                          fontWeight: '600',
                        }}
                      >
                        {m.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={styles.composerFooter}>
                <View style={styles.dateRow}>
                  <Calendar size={13} color={tokens.accent} />
                  <TextInput
                    value={dateISO}
                    onChangeText={setDateISO}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={tokens.textMuted}
                    style={[
                      styles.dateInput,
                      { backgroundColor: tokens.surfaceInset, color: tokens.text },
                    ]}
                  />
                  <Pressable
                    onPress={() => setDateISO(toDateISO())}
                    style={[styles.todayPill, { backgroundColor: tokens.accentSoft }]}
                  >
                    <Text style={{ color: tokens.accent, fontSize: 11, fontWeight: '700' }}>
                      Today
                    </Text>
                  </Pressable>
                </View>

                <Pressable
                  onPress={handleSaveNew}
                  disabled={!content.trim() || saving}
                  style={[
                    styles.saveBtn,
                    {
                      backgroundColor: tokens.accent,
                      opacity: !content.trim() || saving ? 0.55 : 1,
                    },
                  ]}
                >
                  <Plus size={15} color={tokens.accentOnAccent} />
                  <Text style={{ color: tokens.accentOnAccent, fontWeight: '700', fontSize: 13 }}>
                    {saving ? 'Saving…' : 'Save'}
                  </Text>
                </Pressable>
              </View>
            </MorphSurface>

            {/* Search Filter */}
            <View style={[styles.searchBox, { backgroundColor: tokens.surface, borderColor: tokens.border }]}>
              <Search size={15} color={tokens.textMuted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search your gratitude memories…"
                placeholderTextColor={tokens.textMuted}
                style={{ flex: 1, color: tokens.text, fontSize: 13.5 }}
              />
              {search.length > 0 && (
                <Pressable onPress={() => setSearch('')}>
                  <X size={15} color={tokens.textMuted} />
                </Pressable>
              )}
            </View>

            {/* Entries Timeline */}
            {grouped.length === 0 ? (
              <EmptyState
                icon={<Heart size={24} color={tokens.accent} />}
                title="No gratitude entries yet"
                subtitle="Write one small thing you appreciated today. Every entry stays saved privately on your device."
              />
            ) : (
              grouped.map(([day, list]) => (
                <View key={day} style={{ marginTop: 14 }}>
                  <Text style={[styles.dayHeader, { color: tokens.textSecondary }]}>
                    {day === toDateISO() ? `TODAY · ${day}` : `${formatFullDateISO(day).toUpperCase()} · ${day}`}
                  </Text>
                  <View style={{ gap: 8 }}>
                    {list.map((entry) => (
                      <MorphSurface key={entry.id} variant="card" style={styles.entryCard}>
                        <View style={styles.entryRow}>
                          <Text style={[styles.entryText, { color: tokens.text }]}>
                            ✦ {entry.content}
                          </Text>
                          <View style={styles.entryActions}>
                            <Pressable onPress={() => setEditing({ ...entry })} hitSlop={8}>
                              <Edit3 size={15} color={tokens.textSecondary} />
                            </Pressable>
                            <Pressable onPress={() => handleDelete(entry)} hitSlop={8}>
                              <Trash2 size={15} color={tokens.danger} />
                            </Pressable>
                          </View>
                        </View>
                        <View style={styles.entryMeta}>
                          <View style={[styles.badge, { backgroundColor: tokens.surfaceInset }]}>
                            <Text style={{ color: tokens.textSecondary, fontSize: 10.5, fontWeight: '600' }}>
                              {entry.category}
                            </Text>
                          </View>
                          {entry.mood && (
                            <View style={[styles.badge, { backgroundColor: tokens.accentSoft }]}>
                              <Text style={{ color: tokens.accent, fontSize: 10.5, fontWeight: '700' }}>
                                {entry.mood}
                              </Text>
                            </View>
                          )}
                        </View>
                      </MorphSurface>
                    ))}
                  </View>
                </View>
              ))
            )}
          </ScrollView>
        </KeyboardAvoidingView>

        <Modal
          visible={Boolean(editing)}
          transparent
          animationType="fade"
          onRequestClose={() => setEditing(null)}
        >
          {editing && (
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
              style={styles.modalBackdrop}
            >
              <MorphSurface variant="elevated" style={styles.modalCard}>
                <View style={styles.modalHeader}>
                  <Text style={[styles.modalTitle, { color: tokens.text }]} numberOfLines={1}>
                    {editing.content.trim().slice(0, 32) || 'Edit Gratitude'}
                  </Text>
                  <Pressable onPress={() => setEditing(null)}>
                    <X size={18} color={tokens.textMuted} />
                  </Pressable>
                </View>
                <TextInput
                  value={editing.content}
                  onChangeText={(txt) => setEditing({ ...editing, content: txt })}
                  multiline
                  placeholder="Gratitude reflection…"
                  placeholderTextColor={tokens.textMuted}
                  style={[
                    styles.composerInput,
                    { backgroundColor: tokens.surfaceInset, color: tokens.text, minHeight: 80 },
                  ]}
                />
                <TextInput
                  value={editing.dateISO}
                  onChangeText={(d) => setEditing({ ...editing, dateISO: d })}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={tokens.textMuted}
                  style={[
                    styles.dateInput,
                    { backgroundColor: tokens.surfaceInset, color: tokens.text, marginTop: 8 },
                  ]}
                />
                <View style={styles.modalActions}>
                  <Pressable onPress={() => setEditing(null)}>
                    <Text style={{ color: tokens.textSecondary, fontWeight: '600', padding: 8 }}>
                      Cancel
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={handleSaveEdit}
                    style={[styles.saveBtn, { backgroundColor: tokens.accent }]}
                  >
                    <Text style={{ color: tokens.accentOnAccent, fontWeight: '700' }}>Save</Text>
                  </Pressable>
                </View>
              </MorphSurface>
            </KeyboardAvoidingView>
          )}
        </Modal>

        <VoiceTypingModal
          visible={voiceOpen}
          title="Gratitude Voice Entry"
          onClose={() => setVoiceOpen(false)}
          onInsertText={(text) =>
            setContent((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text))
          }
        />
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
  scrollPad: {
    paddingHorizontal: 16,
    paddingBottom: 90,
  },
  composerCard: {
    marginBottom: 12,
  },
  composerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  composerInput: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14.5,
    minHeight: 68,
    textAlignVertical: 'top',
  },
  chipRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 10,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 9,
  },
  composerFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    gap: 8,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  dateInput: {
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 6,
    fontSize: 12.5,
    minWidth: 102,
  },
  todayPill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 11,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  dayHeader: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    marginBottom: 7,
  },
  entryCard: {
    paddingVertical: 10,
  },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  entryText: {
    flex: 1,
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '500',
  },
  entryActions: {
    flexDirection: 'row',
    gap: 12,
    paddingTop: 2,
  },
  entryMeta: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 8,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 7,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    maxWidth: 400,
    width: '100%',
    alignSelf: 'center',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    flex: 1,
    marginRight: 8,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
  },
});
