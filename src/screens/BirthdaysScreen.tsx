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
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Bell,
  Cake,
  Calendar as CalendarIcon,
  Camera,
  ChevronLeft,
  Gift,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';
import { BirthdayRecord } from '../types/models';
import { RootStackParamList } from '../types/navigation';
import {
  BirthdayWithOccurrence,
  deleteBirthday,
  groupBirthdaysByWindow,
  listBirthdays,
  parseBirthDateParts,
  saveBirthday,
  toIsoYmd,
  updateBirthdayNotificationIds,
} from '../db/birthdaysRepo';
import {
  cancelScheduledReminders,
  scheduleBirthdayNotifications,
} from '../services/notifications';
import { MorphSurface } from '../components/common/MorphSurface';
import { MorphButton } from '../components/common/MorphButton';
import { EmptyState } from '../components/common/EmptyState';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const RELATIONSHIPS = ['Family', 'Friend', 'Best Friend', 'Partner', 'Colleague'];
const BIRTHDAY_REMINDER_OPTIONS: Array<{ label: string; offsetMin: number }> = [
  { label: 'On the day', offsetMin: 0 },
  { label: '1 day before', offsetMin: 1440 },
  { label: '1 week before', offsetMin: 10080 },
];

interface DraftBirthday {
  id?: string;
  personName: string;
  month: number; // 1..12
  day: number; // 1..31
  yearText: string;
  relationship: string;
  photoUri: string | null;
  note: string;
  reminderOffsets: number[];
  notificationIds: string[];
}

function daysInMonthNumber(month: number, year?: number): number {
  const y = year && year >= 1900 ? year : 2024; // Allow Feb 29 if year omitted
  return new Date(y, month, 0).getDate();
}

export function BirthdaysScreen() {
  const { tokens, settings } = useTheme();
  const { calendarRev, bumpCalendar } = useAppData();
  const nav = useNavigation<Nav>();
  const route = useRoute<RouteProp<RootStackParamList, 'Birthdays'>>();

  const [records, setRecords] = useState<BirthdayRecord[]>([]);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<DraftBirthday | null>(null);
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    const items = await listBirthdays(search);
    setRecords(items);
  }, [search]);

  useEffect(() => {
    load();
  }, [load, calendarRev]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useEffect(() => {
    if (route.params?.openComposer) {
      openComposer();
    } else if (route.params?.birthdayId && records.length > 0) {
      const target = records.find((r) => r.id === route.params?.birthdayId);
      if (target) openEdit(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params?.openComposer, route.params?.birthdayId]);

  const grouped = useMemo(() => groupBirthdaysByWindow(records), [records]);

  const openComposer = () => {
    const now = new Date();
    setFormError('');
    setDraft({
      personName: '',
      month: now.getMonth() + 1,
      day: now.getDate(),
      yearText: '',
      relationship: 'Friend',
      photoUri: null,
      note: '',
      reminderOffsets: settings.birthdayDefaultReminders ?? [0, 1440],
      notificationIds: [],
    });
  };

  const openEdit = (rec: BirthdayRecord) => {
    const parts = parseBirthDateParts(rec.birthDateISO);
    setFormError('');
    setDraft({
      id: rec.id,
      personName: rec.personName,
      month: parts.month,
      day: parts.day,
      yearText: parts.year ? String(parts.year) : '',
      relationship: rec.relationship,
      photoUri: rec.photoUri,
      note: rec.note,
      reminderOffsets: rec.reminderOffsets,
      notificationIds: rec.notificationIds,
    });
  };

  const handlePickPhoto = async () => {
    if (!draft) return;
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return;
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (!res.canceled && res.assets[0]?.uri) {
        setDraft({ ...draft, photoUri: res.assets[0].uri });
      }
    } catch {
      // Ignore picker error gracefully
    }
  };

  const toggleReminderOffset = (offsetMin: number) => {
    if (!draft) return;
    const exists = draft.reminderOffsets.includes(offsetMin);
    const next = exists
      ? draft.reminderOffsets.filter((o) => o !== offsetMin)
      : [...draft.reminderOffsets, offsetMin];
    setDraft({ ...draft, reminderOffsets: next });
  };

  const handleSave = async () => {
    if (!draft) return;
    const name = draft.personName.trim();
    if (!name) {
      setFormError('Please enter a name.');
      return;
    }
    const parsedYear = Number(draft.yearText.trim());
    const validYear =
      draft.yearText.trim().length === 4 &&
      Number.isFinite(parsedYear) &&
      parsedYear >= 1900 &&
      parsedYear <= new Date().getFullYear()
        ? parsedYear
        : 0;

    const maxD = daysInMonthNumber(draft.month, validYear || undefined);
    const clampedDay = Math.min(maxD, Math.max(1, draft.day));
    const birthDateISO = toIsoYmd(validYear, draft.month, clampedDay);

    const saved = await saveBirthday({
      id: draft.id,
      personName: name,
      birthDateISO,
      relationship: draft.relationship,
      photoUri: draft.photoUri,
      note: draft.note,
      reminderOffsets: draft.reminderOffsets,
      notificationIds: draft.notificationIds,
    });

    const newIds = await scheduleBirthdayNotifications(
      saved,
      settings.protectedNotificationPreviews,
      settings.notificationPrefs,
    );
    await updateBirthdayNotificationIds(saved.id, newIds);

    setDraft(null);
    setFormError('');
    bumpCalendar();
    await load();
  };

  const handleDelete = (item: BirthdayRecord) => {
    Alert.alert('Remove Birthday?', `Remove ${item.personName}'s birthday and its reminders?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await cancelScheduledReminders(item.notificationIds);
          await deleteBirthday(item.id);
          setDraft(null);
          bumpCalendar();
          await load();
        },
      },
    ]);
  };

  const renderCard = (entry: BirthdayWithOccurrence, highlightToday = false) => {
    const { record, occurrence } = entry;
    const parts = parseBirthDateParts(record.birthDateISO);
    const dateLabel = `${MONTHS[parts.month - 1]} ${parts.day}`;
    const countdown = occurrence.isToday
      ? 'Today!'
      : occurrence.daysUntil === 1
        ? 'Tomorrow'
        : `In ${occurrence.daysUntil} days`;

    return (
      <Pressable key={record.id} onPress={() => openEdit(record)}>
        <MorphSurface
          variant="card"
          style={[
            styles.bdayCard,
            highlightToday && {
              borderColor: tokens.accent,
              borderWidth: 1.5,
              backgroundColor: tokens.accentSoft,
            },
          ]}
        >
          <View style={styles.bdayLeft}>
            {record.photoUri ? (
              <Image source={{ uri: record.photoUri }} style={styles.avatar} contentFit="cover" />
            ) : (
              <View style={[styles.avatarFallback, { backgroundColor: tokens.accentSoft }]}>
                <Cake size={20} color={tokens.accent} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text
                style={[styles.personName, { color: tokens.text, fontFamily: tokens.fontFamily }]}
                numberOfLines={1}
              >
                {record.personName}
              </Text>
              <Text style={{ color: tokens.textSecondary, fontSize: 12.5 }}>
                {dateLabel}
                {occurrence.turningAge !== null ? ` · Turning ${occurrence.turningAge}` : ''}
                {record.relationship ? ` · ${record.relationship}` : ''}
              </Text>
              {!!record.note && (
                <Text style={{ color: tokens.textMuted, fontSize: 11.5, marginTop: 2 }} numberOfLines={1}>
                  {record.note}
                </Text>
              )}
            </View>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <View
              style={[
                styles.countPill,
                { backgroundColor: occurrence.isToday ? tokens.accent : tokens.surfaceInset },
              ]}
            >
              <Text
                style={{
                  color: occurrence.isToday ? tokens.accentOnAccent : tokens.accent,
                  fontSize: 11.5,
                  fontWeight: '700',
                }}
              >
                {countdown}
              </Text>
            </View>
            {record.reminderOffsets.length > 0 && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                <Bell size={11} color={tokens.textMuted} />
                <Text style={{ color: tokens.textMuted, fontSize: 10.5 }}>
                  {record.reminderOffsets.length} alert{record.reminderOffsets.length > 1 ? 's' : ''}
                </Text>
              </View>
            )}
          </View>
        </MorphSurface>
      </Pressable>
    );
  };

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        <View style={styles.header}>
          <Pressable
            onPress={() => nav.goBack()}
            style={[styles.iconBtn, { backgroundColor: tokens.surface }]}
          >
            <ChevronLeft size={20} color={tokens.text} />
          </Pressable>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={[styles.headerTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
              Birthdays
            </Text>
            <Text style={{ color: tokens.textMuted, fontSize: 12 }}>
              {records.length} {records.length === 1 ? 'person saved' : 'people saved'}
            </Text>
          </View>
          <Pressable
            onPress={() => nav.navigate('MainTabs', { screen: 'Calendar' } as never)}
            style={[styles.iconBtn, { backgroundColor: tokens.surface, marginRight: 8 }]}
          >
            <CalendarIcon size={18} color={tokens.textSecondary} />
          </Pressable>
          <Pressable
            onPress={openComposer}
            style={[styles.iconBtn, { backgroundColor: tokens.accent }]}
          >
            <Plus size={19} color={tokens.accentOnAccent} />
          </Pressable>
        </View>

        <View style={{ paddingHorizontal: 16, marginBottom: 10 }}>
          <MorphSurface variant="card" noPadding style={styles.searchBar}>
            <Search size={16} color={tokens.textMuted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search birthdays, relationship, gift notes…"
              placeholderTextColor={tokens.textMuted}
              style={{ flex: 1, color: tokens.text, fontSize: 14 }}
            />
          </MorphSurface>
        </View>

        <ScrollView contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
          {records.length === 0 ? (
            <EmptyState
              icon={<Gift size={26} color={tokens.accent} />}
              title="No birthdays added yet"
              subtitle="Add birthdays for friends and family to track dates cleanly and receive timely reminders."
              actionLabel="Add Birthday"
              onAction={openComposer}
            />
          ) : (
            <View style={{ gap: 16 }}>
              {grouped.today.length > 0 && (
                <View style={styles.sectionBlock}>
                  <Text style={[styles.sectionTitle, { color: tokens.accent }]}>TODAY</Text>
                  <View style={{ gap: 8 }}>
                    {grouped.today.map((b) => renderCard(b, true))}
                  </View>
                </View>
              )}

              {grouped.thisWeek.length > 0 && (
                <View style={styles.sectionBlock}>
                  <Text style={[styles.sectionTitle, { color: tokens.textSecondary }]}>THIS WEEK</Text>
                  <View style={{ gap: 8 }}>
                    {grouped.thisWeek.map((b) => renderCard(b))}
                  </View>
                </View>
              )}

              {grouped.thisMonth.length > 0 && (
                <View style={styles.sectionBlock}>
                  <Text style={[styles.sectionTitle, { color: tokens.textSecondary }]}>THIS MONTH</Text>
                  <View style={{ gap: 8 }}>
                    {grouped.thisMonth.map((b) => renderCard(b))}
                  </View>
                </View>
              )}

              {grouped.upcoming.length > 0 && (
                <View style={styles.sectionBlock}>
                  <Text style={[styles.sectionTitle, { color: tokens.textSecondary }]}>ALL UPCOMING</Text>
                  <View style={{ gap: 8 }}>
                    {grouped.upcoming.map((b) => renderCard(b))}
                  </View>
                </View>
              )}
            </View>
          )}
        </ScrollView>

        {/* Add / Edit Birthday Modal */}
        <Modal
          visible={Boolean(draft)}
          transparent
          animationType="slide"
          onRequestClose={() => setDraft(null)}
        >
          {draft && (
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
              style={styles.flex}
            >
              <Pressable style={styles.modalBackdrop} onPress={() => setDraft(null)}>
                <Pressable onPress={(e) => e.stopPropagation()} style={{ maxHeight: '90%' }}>
                  <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
                    <View style={styles.modalHeader}>
                      <Text style={{ color: tokens.text, fontSize: 17, fontWeight: '700' }}>
                        {draft.id ? 'Edit Birthday' : 'Add Birthday'}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 14 }}>
                        {draft.id && (
                          <Pressable
                            onPress={() => {
                              const existing = records.find((r) => r.id === draft.id);
                              if (existing) handleDelete(existing);
                            }}
                          >
                            <Trash2 size={19} color={tokens.danger} />
                          </Pressable>
                        )}
                        <Pressable onPress={() => setDraft(null)}>
                          <X size={20} color={tokens.textMuted} />
                        </Pressable>
                      </View>
                    </View>

                    <ScrollView style={{ maxHeight: 500 }} showsVerticalScrollIndicator={false}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                        <Pressable
                          onPress={handlePickPhoto}
                          style={[styles.photoPicker, { backgroundColor: tokens.surfaceInset }]}
                        >
                          {draft.photoUri ? (
                            <Image source={{ uri: draft.photoUri }} style={styles.photoPickerImg} contentFit="cover" />
                          ) : (
                            <Camera size={18} color={tokens.accent} />
                          )}
                        </Pressable>
                        <TextInput
                          value={draft.personName}
                          onChangeText={(v) => {
                            setFormError('');
                            setDraft({ ...draft, personName: v });
                          }}
                          placeholder="Name *"
                          placeholderTextColor={tokens.textMuted}
                          style={[styles.field, { flex: 1, marginBottom: 0, backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                        />
                      </View>

                      <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>MONTH</Text>
                      <View style={styles.wrapRow}>
                        {MONTHS.map((m, idx) => {
                          const mNum = idx + 1;
                          const active = draft.month === mNum;
                          return (
                            <Pressable
                              key={m}
                              onPress={() => setDraft({ ...draft, month: mNum })}
                              style={[
                                styles.chip,
                                { backgroundColor: active ? tokens.accent : tokens.surfaceInset },
                              ]}
                            >
                              <Text
                                style={{
                                  color: active ? tokens.accentOnAccent : tokens.text,
                                  fontWeight: '600',
                                  fontSize: 12,
                                }}
                              >
                                {m}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>

                      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>DAY</Text>
                          <TextInput
                            value={String(draft.day)}
                            onChangeText={(v) => {
                              const num = Number(v.replace(/[^0-9]/g, ''));
                              setDraft({ ...draft, day: num || 1 });
                            }}
                            keyboardType="number-pad"
                            placeholder="Day (1–31)"
                            placeholderTextColor={tokens.textMuted}
                            style={[styles.field, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                          />
                        </View>
                        <View style={{ flex: 1.2 }}>
                          <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>
                            BIRTH YEAR (OPTIONAL)
                          </Text>
                          <TextInput
                            value={draft.yearText}
                            onChangeText={(v) =>
                              setDraft({ ...draft, yearText: v.replace(/[^0-9]/g, '').slice(0, 4) })
                            }
                            keyboardType="number-pad"
                            placeholder="e.g. 1998"
                            placeholderTextColor={tokens.textMuted}
                            style={[styles.field, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                          />
                        </View>
                      </View>

                      <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>RELATIONSHIP</Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          {RELATIONSHIPS.map((rel) => {
                            const active = draft.relationship === rel;
                            return (
                              <Pressable
                                key={rel}
                                onPress={() => setDraft({ ...draft, relationship: rel })}
                                style={[
                                  styles.chip,
                                  { backgroundColor: active ? tokens.accent : tokens.surfaceInset },
                                ]}
                              >
                                <Text style={{ color: active ? tokens.accentOnAccent : tokens.text, fontSize: 12, fontWeight: '600' }}>
                                  {rel}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </ScrollView>
                      <TextInput
                        value={draft.relationship}
                        onChangeText={(v) => setDraft({ ...draft, relationship: v })}
                        placeholder="Relationship (optional)"
                        placeholderTextColor={tokens.textMuted}
                        style={[styles.field, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                      />

                      <TextInput
                        value={draft.note}
                        onChangeText={(v) => setDraft({ ...draft, note: v })}
                        placeholder="Gift ideas or personal note (optional)"
                        placeholderTextColor={tokens.textMuted}
                        multiline
                        style={[styles.field, { backgroundColor: tokens.surfaceInset, color: tokens.text, minHeight: 62 }]}
                      />

                      <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>REMINDERS</Text>
                      <View style={[styles.wrapRow, { marginBottom: 14 }]}>
                        <Pressable
                          onPress={() => setDraft({ ...draft, reminderOffsets: [] })}
                          style={[
                            styles.chip,
                            {
                              backgroundColor:
                                draft.reminderOffsets.length === 0 ? tokens.accent : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color:
                                draft.reminderOffsets.length === 0 ? tokens.accentOnAccent : tokens.text,
                              fontWeight: '600',
                              fontSize: 12,
                            }}
                          >
                            None
                          </Text>
                        </Pressable>
                        {BIRTHDAY_REMINDER_OPTIONS.map((opt) => {
                          const active = draft.reminderOffsets.includes(opt.offsetMin);
                          return (
                            <Pressable
                              key={opt.offsetMin}
                              onPress={() => toggleReminderOffset(opt.offsetMin)}
                              style={[
                                styles.chip,
                                { backgroundColor: active ? tokens.accent : tokens.surfaceInset },
                              ]}
                            >
                              <Text
                                style={{
                                  color: active ? tokens.accentOnAccent : tokens.text,
                                  fontWeight: '600',
                                  fontSize: 12,
                                }}
                              >
                                {opt.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>

                      {!!formError && (
                        <Text style={{ color: tokens.danger, fontSize: 12.5, fontWeight: '600', marginBottom: 10 }}>
                          {formError}
                        </Text>
                      )}

                      <MorphButton label="Save Birthday" variant="primary" onPress={handleSave} />
                    </ScrollView>
                  </MorphSurface>
                </Pressable>
              </Pressable>
            </KeyboardAvoidingView>
          )}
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
  headerTitle: { fontSize: 22, fontWeight: '700' },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: 44,
  },
  scrollPad: { padding: 16, paddingBottom: 80 },
  sectionBlock: { gap: 8 },
  sectionTitle: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.7 },
  bdayCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  bdayLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  avatar: { width: 44, height: 44, borderRadius: 15 },
  avatarFallback: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  personName: { fontSize: 15.5, fontWeight: '700' },
  countPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.5)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  modalSheet: { marginBottom: 8 },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  photoPicker: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photoPickerImg: { width: 48, height: 48 },
  groupLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6, marginBottom: 6, marginTop: 4 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 9 },
  field: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    fontSize: 14,
    marginBottom: 8,
  },
});
