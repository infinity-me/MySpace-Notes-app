import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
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
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Bell,
  Cake,
  Calendar as CalIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Heart,
  Plus,
  Repeat,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';
import {
  BirthdayRecord,
  CalendarCellDesign,
  CalendarEvent,
  CalendarViewMode,
  ChecklistList,
  GratitudeEntry,
  NoteListItem,
  RecurrenceRule,
} from '../types/models';
import { MainTabParamList, RootStackParamList } from '../types/navigation';
import {
  deleteCalendarEvent,
  getMemoriesFromPreviousYears,
  listAllCalendarEvents,
  occursOnDate,
  upsertCalendarEvent,
} from '../db/calendarRepo';
import { birthdayOccursOnDate, listBirthdays } from '../db/birthdaysRepo';
import { queryNoteListItems } from '../db/notesRepo';
import { listChecklists } from '../db/checklistsRepo';
import { listGratitudeEntries } from '../db/gratitudeRepo';
import {
  cancelScheduledReminders,
  ensureNotificationPermission,
  scheduleEventReminders,
} from '../services/notifications';
import { mapAppError } from '../utils/errors';
import {
  buildMonthGrid,
  formatFullDateISO,
  formatMonthYear,
  getOrderedWeekdays,
  getWeekDates,
  parseDateISO,
  toDateISO,
} from '../utils/date';
import { MorphSurface } from '../components/common/MorphSurface';
import { MorphButton } from '../components/common/MorphButton';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const EVENT_COLORS = ['#B57424', '#3E8473', '#A85C6F', '#4F5D95', '#4A7B9D', '#C25464'];
const REMINDER_PRESETS: Array<{ label: string; minutes: number }> = [
  { label: 'At time', minutes: 0 },
  { label: '5m', minutes: 5 },
  { label: '15m', minutes: 15 },
  { label: '30m', minutes: 30 },
  { label: '1h', minutes: 60 },
  { label: '1d', minutes: 1440 },
];

export function CalendarScreen() {
  const { settings, tokens, updateSettings } = useTheme();
  const { calendarRev, notesRev, checklistsRev, gratitudeRev, bumpCalendar, showError } = useAppData();
  const nav = useNavigation<Nav>();
  const route = useRoute<RouteProp<MainTabParamList, 'Calendar'>>();

  const todayISO = toDateISO(new Date());
  const [selectedISO, setSelectedISO] = useState(route.params?.dateISO ?? todayISO);
  const [cursorYear, setCursorYear] = useState(() =>
    route.params?.dateISO ? parseDateISO(route.params.dateISO).getFullYear() : new Date().getFullYear(),
  );
  const [cursorMonth, setCursorMonth] = useState(() =>
    route.params?.dateISO ? parseDateISO(route.params.dateISO).getMonth() : new Date().getMonth(),
  );
  const [viewMode, setViewMode] = useState<CalendarViewMode>(settings.calendarDefaultView);

  const [allEvents, setAllEvents] = useState<CalendarEvent[]>([]);
  const [birthdays, setBirthdays] = useState<BirthdayRecord[]>([]);
  const [allNotes, setAllNotes] = useState<NoteListItem[]>([]);
  const [checklists, setChecklists] = useState<ChecklistList[]>([]);
  const [gratitudeForDay, setGratitudeForDay] = useState<GratitudeEntry[]>([]);
  const [prevYearMemories, setPrevYearMemories] = useState<NoteListItem[]>([]);
  const [customReminderMin, setCustomReminderMin] = useState('');
  const [notifWarning, setNotifWarning] = useState<string | null>(null);

  const [eventModal, setEventModal] = useState<
    (Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) | null
  >(null);
  const [calSettingsOpen, setCalSettingsOpen] = useState(false);

  const load = useCallback(async () => {
    const [evs, bdays, nts, chks, mems, grats] = await Promise.all([
      listAllCalendarEvents(),
      listBirthdays(),
      queryNoteListItems({ smartView: 'all', limit: 300 }),
      listChecklists(),
      getMemoriesFromPreviousYears(selectedISO),
      listGratitudeEntries({ dateISO: selectedISO }),
    ]);
    setAllEvents(evs);
    setBirthdays(bdays);
    setAllNotes(nts);
    setChecklists(chks);
    setPrevYearMemories(mems);
    setGratitudeForDay(grats);
  }, [selectedISO]);

  useEffect(() => {
    if (route.params?.dateISO) {
      setSelectedISO(route.params.dateISO);
      const d = parseDateISO(route.params.dateISO);
      setCursorYear(d.getFullYear());
      setCursorMonth(d.getMonth());
    }
  }, [route.params?.dateISO]);

  useEffect(() => {
    load();
  }, [load, calendarRev, notesRev, checklistsRev, gratitudeRev]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const weekdays = useMemo(
    () => getOrderedWeekdays(settings.calendarWeekStart),
    [settings.calendarWeekStart],
  );

  const monthCells = useMemo(
    () => buildMonthGrid(cursorYear, cursorMonth, settings.calendarWeekStart),
    [cursorYear, cursorMonth, settings.calendarWeekStart],
  );

  const weekDates = useMemo(
    () => getWeekDates(selectedISO, settings.calendarWeekStart),
    [selectedISO, settings.calendarWeekStart],
  );

  const eventsByDateMap = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    const datesToCheck =
      viewMode === 'weekly'
        ? weekDates
        : monthCells.map((c) => c.dateISO);
    for (const d of datesToCheck) {
      map.set(
        d,
        allEvents.filter((ev) => occursOnDate(ev, d)),
      );
    }
    return map;
  }, [allEvents, monthCells, weekDates, viewMode]);

  const notesForSelectedDay = useMemo(() => {
    return allNotes.filter((n) => {
      const createdISO = toDateISO(new Date(n.createdAt));
      return n.eventDate === selectedISO || createdISO === selectedISO;
    });
  }, [allNotes, selectedISO]);

  const eventsForSelectedDay = useMemo(
    () => allEvents.filter((e) => occursOnDate(e, selectedISO)),
    [allEvents, selectedISO],
  );

  const birthdaysByDateMap = useMemo(() => {
    const map = new Map<string, BirthdayRecord[]>();
    const datesToCheck =
      viewMode === 'weekly' ? weekDates : monthCells.map((c) => c.dateISO);
    for (const d of datesToCheck) {
      const list = birthdays.filter((b) => birthdayOccursOnDate(b.birthDateISO, d));
      if (list.length > 0) map.set(d, list);
    }
    return map;
  }, [birthdays, monthCells, weekDates, viewMode]);

  const birthdaysForSelectedDay = useMemo(
    () => birthdays.filter((b) => birthdayOccursOnDate(b.birthDateISO, selectedISO)),
    [birthdays, selectedISO],
  );

  const tasksForSelectedDay = useMemo(() => {
    const res: Array<{ listTitle: string; text: string; done: boolean; listId: string }> = [];
    for (const cl of checklists) {
      for (const it of cl.items) {
        if (it.dueDate === selectedISO) {
          res.push({
            listTitle: cl.title,
            text: it.text,
            done: it.completed,
            listId: cl.id,
          });
        }
      }
    }
    return res;
  }, [checklists, selectedISO]);

  const shiftMonth = (delta: number) => {
    const d = new Date(cursorYear, cursorMonth + delta, 1);
    setCursorYear(d.getFullYear());
    setCursorMonth(d.getMonth());
  };

  const jumpToday = () => {
    const now = new Date();
    setSelectedISO(toDateISO(now));
    setCursorYear(now.getFullYear());
    setCursorMonth(now.getMonth());
  };

  const openNewEvent = () => {
    setNotifWarning(null);
    setCustomReminderMin('');
    setEventModal({
      title: '',
      description: '',
      dateISO: selectedISO,
      timeStart: '09:00',
      timeEnd: '10:00',
      colorHex: EVENT_COLORS[0],
      categoryId: null,
      recurrence: 'none',
      reminderMinutesBefore: 15,
      notificationId: null,
      reminderOffsets: [15],
      notificationIds: [],
      linkedNoteId: null,
      attachmentUri: null,
      isImportant: false,
      isSample: false,
    });
  };

  const toggleReminderOffset = (min: number) => {
    if (!eventModal) return;
    const curr = eventModal.reminderOffsets ?? [];
    const next = curr.includes(min)
      ? curr.filter((m) => m !== min)
      : [...curr, min].sort((a, b) => a - b);
    setEventModal({
      ...eventModal,
      reminderOffsets: next,
      reminderMinutesBefore: next.length > 0 ? next[0] : null,
    });
  };

  const handleSaveEvent = async () => {
    if (!eventModal || !eventModal.title.trim()) return;
    try {
      const saved = await upsertCalendarEvent(eventModal);
      const offsets = saved.reminderOffsets ?? [];
      if (offsets.length > 0) {
        const permGranted = await ensureNotificationPermission();
        if (!permGranted) {
          setNotifWarning('Event saved, but notification permission is disabled in Android Settings.');
        } else {
          const notifIds = await scheduleEventReminders(
            saved,
            settings.protectedNotificationPreviews,
            settings.notificationPrefs,
          );
          await upsertCalendarEvent({
            ...saved,
            notificationId: notifIds[0] ?? null,
            notificationIds: notifIds,
          });
        }
      } else {
        await cancelScheduledReminders([
          saved.notificationId,
          ...(saved.notificationIds ?? []),
        ]);
      }
      setEventModal(null);
      bumpCalendar();
    } catch (err) {
      showError(err, 'calendar', handleSaveEvent);
    }
  };

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={[styles.title, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
              {formatMonthYear(cursorYear, cursorMonth)}
            </Text>
            <Text style={{ color: tokens.textMuted, fontSize: 12 }}>
              {formatFullDateISO(selectedISO)}
            </Text>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              onPress={() =>
                updateSettings({
                  calendarDensity:
                    settings.calendarDensity === 'compact' ? 'comfortable' : 'compact',
                })
              }
              style={[styles.todayBtn, { backgroundColor: tokens.surface }]}
            >
              <Text style={{ color: tokens.textSecondary, fontWeight: '700', fontSize: 11.5 }}>
                {settings.calendarDensity === 'compact' ? 'Compact' : 'Expanded'}
              </Text>
            </Pressable>
            <Pressable
              onPress={jumpToday}
              style={[styles.todayBtn, { backgroundColor: tokens.accentSoft }]}
            >
              <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 12 }}>
                Today
              </Text>
            </Pressable>
            <Pressable
              onPress={() => nav.navigate('Birthdays', {})}
              style={[styles.iconBtn, { backgroundColor: tokens.surface }]}
            >
              <Cake size={17} color="#C25464" />
            </Pressable>
            <Pressable
              onPress={() => setCalSettingsOpen(true)}
              style={[styles.iconBtn, { backgroundColor: tokens.surface }]}
            >
              <SlidersHorizontal size={17} color={tokens.text} />
            </Pressable>
            <Pressable
              onPress={openNewEvent}
              style={[styles.iconBtn, { backgroundColor: tokens.accent }]}
            >
              <Plus size={18} color={tokens.accentOnAccent} />
            </Pressable>
          </View>
        </View>

        {/* View Mode Switcher */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.viewTabs}
          style={{ maxHeight: 40, marginBottom: 8 }}
        >
          {(['monthly', 'weekly', 'daily', 'agenda', 'timeline'] as CalendarViewMode[]).map(
            (vm) => {
              const active = viewMode === vm;
              return (
                <Pressable
                  key={vm}
                  onPress={() => setViewMode(vm)}
                  style={[
                    styles.viewPill,
                    {
                      backgroundColor: active ? tokens.accent : tokens.surface,
                      borderRadius: tokens.radiusSm,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? tokens.accentOnAccent : tokens.textSecondary,
                      fontSize: 12.5,
                      fontWeight: '700',
                    }}
                  >
                    {vm.charAt(0).toUpperCase() + vm.slice(1)}
                  </Text>
                </Pressable>
              );
            },
          )}
        </ScrollView>

        <ScrollView contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
          {/* Monthly Grid */}
          {viewMode === 'monthly' && (
            <MorphSurface variant="card" style={{ marginBottom: 14 }}>
              <View style={styles.monthNav}>
                <Pressable onPress={() => shiftMonth(-1)} hitSlop={10}>
                  <ChevronLeft size={20} color={tokens.text} />
                </Pressable>
                <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14.5 }}>
                  {formatMonthYear(cursorYear, cursorMonth)}
                </Text>
                <Pressable onPress={() => shiftMonth(1)} hitSlop={10}>
                  <ChevronRight size={20} color={tokens.text} />
                </Pressable>
              </View>

              <View style={styles.weekRow}>
                {weekdays.map((wd) => (
                  <Text key={wd} style={[styles.wdLabel, { color: tokens.textMuted }]}>
                    {wd}
                  </Text>
                ))}
              </View>

              <View style={styles.gridWrap}>
                {monthCells.map((cell) => {
                  const evs = eventsByDateMap.get(cell.dateISO) ?? [];
                  const dayBdays = birthdaysByDateMap.get(cell.dateISO) ?? [];
                  const dayHasNoteOrTask =
                    dayBdays.length > 0 ||
                    allNotes.some(
                      (n) => (n.eventDate ?? toDateISO(new Date(n.createdAt))) === cell.dateISO,
                    ) ||
                    checklists.some((cl) => cl.items.some((it) => it.dueDate === cell.dateISO));
                  const isSel = cell.dateISO === selectedISO;
                  const cellH = settings.calendarDensity === 'compact' ? 42 : 56;
                  return (
                    <Pressable
                      key={cell.dateISO}
                      onPress={() => {
                        setSelectedISO(cell.dateISO);
                        const d = parseDateISO(cell.dateISO);
                        setCursorYear(d.getFullYear());
                        setCursorMonth(d.getMonth());
                      }}
                      style={[
                        styles.dayCell,
                        {
                          height: cellH,
                          backgroundColor: isSel
                            ? tokens.accent
                            : evs.length > 0 && cell.inCurrentMonth
                            ? `${evs[0].colorHex}18`
                            : cell.isToday
                            ? tokens.accentSoft
                            : 'transparent',
                          borderColor:
                            evs.length > 0 && !isSel ? `${evs[0].colorHex}55` : 'transparent',
                          borderWidth: evs.length > 0 && !isSel ? 1 : 0,
                          borderRadius: 11,
                          opacity: cell.inCurrentMonth ? 1 : 0.35,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: isSel
                            ? tokens.accentOnAccent
                            : cell.isToday
                            ? tokens.accent
                            : tokens.text,
                          fontWeight: isSel || cell.isToday || evs.length > 0 ? '700' : '500',
                          fontSize: 13.5,
                        }}
                      >
                        {cell.day}
                      </Text>

                      {evs.length > 0 && settings.calendarDensity !== 'compact' && (
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 8.5,
                            fontWeight: '700',
                            color: isSel ? '#FFFFFF' : evs[0].colorHex,
                            maxWidth: '92%',
                            marginTop: 1,
                          }}
                        >
                          {evs[0].title}
                        </Text>
                      )}

                      {(evs.length > 0 || dayBdays.length > 0 || dayHasNoteOrTask) &&
                        settings.calendarCellDesign !== 'minimal' && (
                        <View style={styles.dotsRow}>
                          {dayBdays.length > 0 && (
                            <View
                              style={[
                                styles.dot,
                                { backgroundColor: isSel ? '#FFF' : '#C25464' },
                              ]}
                            />
                          )}
                          {evs.length > 0 ? (
                            settings.calendarCellDesign === 'badges' ? (
                              <Text
                                style={{
                                  fontSize: 9,
                                  fontWeight: '700',
                                  color: isSel ? '#FFF' : tokens.accent,
                                }}
                              >
                                {evs.length}
                              </Text>
                            ) : (
                              evs.slice(0, 3).map((e) => (
                                <View
                                  key={e.id}
                                  style={[
                                    styles.dot,
                                    { backgroundColor: isSel ? '#FFF' : e.colorHex },
                                  ]}
                                />
                              ))
                            )
                          ) : dayBdays.length === 0 ? (
                            <View
                              style={[
                                styles.dot,
                                { backgroundColor: isSel ? '#FFF' : tokens.textMuted },
                              ]}
                            />
                          ) : null}
                        </View>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </MorphSurface>
          )}

          {/* Weekly Strip */}
          {viewMode === 'weekly' && (
            <MorphSurface variant="card" style={{ marginBottom: 14 }}>
              <View style={styles.weekRow}>
                {weekDates.map((iso, idx) => {
                  const d = parseDateISO(iso);
                  const isSel = iso === selectedISO;
                  const evs = eventsByDateMap.get(iso) ?? [];
                  const wBdays = birthdaysByDateMap.get(iso) ?? [];
                  return (
                    <Pressable
                      key={iso}
                      onPress={() => setSelectedISO(iso)}
                      style={[
                        styles.weekCol,
                        {
                          backgroundColor: isSel ? tokens.accent : tokens.surfaceInset,
                          borderRadius: 12,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: isSel ? tokens.accentOnAccent : tokens.textMuted,
                          fontSize: 10.5,
                          fontWeight: '700',
                        }}
                      >
                        {weekdays[idx]}
                      </Text>
                      <Text
                        style={{
                          color: isSel ? tokens.accentOnAccent : tokens.text,
                          fontSize: 16,
                          fontWeight: '700',
                          marginVertical: 4,
                        }}
                      >
                        {d.getDate()}
                      </Text>
                      {(evs.length > 0 || wBdays.length > 0) && (
                        <View
                          style={[
                            styles.dot,
                            {
                              backgroundColor: isSel
                                ? '#FFF'
                                : wBdays.length > 0
                                  ? '#C25464'
                                  : evs[0].colorHex,
                            },
                          ]}
                        />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </MorphSurface>
          )}

          {/* Agenda / Timeline Full List */}
          {(viewMode === 'agenda' || viewMode === 'timeline') && (
            <MorphSurface variant="card" style={{ marginBottom: 14 }}>
              <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>
                {viewMode === 'agenda' ? 'UPCOMING AGENDA' : 'CHRONOLOGICAL TIMELINE'}
              </Text>
              {allEvents.length === 0 ? (
                <Text style={{ color: tokens.textMuted, fontSize: 13 }}>
                  No scheduled events yet. Tap + to create one.
                </Text>
              ) : (
                <View style={{ gap: 10 }}>
                  {allEvents.map((ev) => (
                    <Pressable
                      key={ev.id}
                      onPress={() => setEventModal(ev)}
                      style={styles.agendaRow}
                    >
                      <View style={[styles.agendaBar, { backgroundColor: ev.colorHex }]} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14 }}>
                          {ev.title}
                        </Text>
                        <Text style={{ color: tokens.textMuted, fontSize: 12 }}>
                          {ev.dateISO} {ev.timeStart ? `· ${ev.timeStart}` : ''}
                          {ev.recurrence !== 'none' ? ` · ${ev.recurrence}` : ''}
                        </Text>
                      </View>
                      {ev.isImportant && <Star size={14} color="#B87B24" fill="#B87B24" />}
                    </Pressable>
                  ))}
                </View>
              )}
            </MorphSurface>
          )}

          {/* Dedicated Date Detail Section */}
          <View style={styles.detailHeader}>
            <Text style={[styles.detailTitle, { color: tokens.text }]}>
              {selectedISO === todayISO ? 'Today' : formatFullDateISO(selectedISO)}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                onPress={() =>
                  nav.navigate('NoteEditor', {
                    initialKind: 'journal',
                    initialDateISO: selectedISO,
                  })
                }
                style={[styles.quickDayChip, { backgroundColor: tokens.accentSoft }]}
              >
                <Text style={{ color: tokens.accent, fontSize: 12, fontWeight: '700' }}>
                  + Note on Day
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Birthdays on Selected Date */}
          {birthdaysForSelectedDay.length > 0 && (
            <MorphSurface variant="card" style={{ marginBottom: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={[styles.sectionKicker, { color: '#C25464', marginBottom: 0 }]}>
                  BIRTHDAYS ({birthdaysForSelectedDay.length})
                </Text>
                <Pressable onPress={() => nav.navigate('Birthdays', {})}>
                  <Text style={{ color: tokens.accent, fontSize: 12, fontWeight: '700' }}>
                    View All
                  </Text>
                </Pressable>
              </View>
              <View style={{ gap: 8 }}>
                {birthdaysForSelectedDay.map((b) => (
                  <Pressable
                    key={b.id}
                    onPress={() => nav.navigate('Birthdays', { birthdayId: b.id })}
                    style={[styles.linkedRow, { backgroundColor: tokens.accentSoft }]}
                  >
                    <Cake size={16} color="#C25464" />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14 }}>
                        {b.personName}&apos;s Birthday
                      </Text>
                      {!!b.relationship && (
                        <Text style={{ color: tokens.textSecondary, fontSize: 12 }}>
                          {b.relationship}
                        </Text>
                      )}
                    </View>
                  </Pressable>
                ))}
              </View>
            </MorphSurface>
          )}

          {/* Events for Selected Date */}
          <MorphSurface variant="card" style={{ marginBottom: 12 }}>
            <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>
              EVENTS & REMINDERS ({eventsForSelectedDay.length})
            </Text>
            {eventsForSelectedDay.length === 0 ? (
              <Text style={{ color: tokens.textMuted, fontSize: 13 }}>
                No events on this date.
              </Text>
            ) : (
              <View style={{ gap: 10 }}>
                {eventsForSelectedDay.map((ev) => (
                  <Pressable
                    key={ev.id}
                    onPress={() => setEventModal(ev)}
                    style={styles.agendaRow}
                  >
                    <View style={[styles.agendaBar, { backgroundColor: ev.colorHex }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14.5 }}>
                        {ev.title}
                      </Text>
                      {!!ev.description && (
                        <Text style={{ color: tokens.textSecondary, fontSize: 12.5 }}>
                          {ev.description}
                        </Text>
                      )}
                      <View style={styles.evMetaRow}>
                        {!!ev.timeStart && (
                          <View style={styles.metaChip}>
                            <Clock size={11} color={tokens.textMuted} />
                            <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                              {ev.timeStart}
                              {ev.timeEnd ? ` – ${ev.timeEnd}` : ''}
                            </Text>
                          </View>
                        )}
                        {ev.recurrence !== 'none' && (
                          <View style={styles.metaChip}>
                            <Repeat size={11} color={tokens.accent} />
                            <Text style={{ color: tokens.accent, fontSize: 11.5 }}>
                              {ev.recurrence}
                            </Text>
                          </View>
                        )}
                        {(ev.reminderOffsets?.length || ev.reminderMinutesBefore !== null) && (
                          <View style={styles.metaChip}>
                            <Bell size={11} color={tokens.textMuted} />
                            <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                              {(ev.reminderOffsets && ev.reminderOffsets.length > 0
                                ? ev.reminderOffsets
                                : ev.reminderMinutesBefore !== null
                                ? [ev.reminderMinutesBefore]
                                : []
                              )
                                .map((m) => (m === 0 ? 'At time' : `${m}m`))
                                .join(', ')}
                            </Text>
                          </View>
                        )}
                      </View>
                    </View>
                  </Pressable>
                ))}
              </View>
            )}
          </MorphSurface>

          {/* Notes & Journal & Tasks on this day */}
          <MorphSurface variant="card" style={{ marginBottom: 12 }}>
            <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>
              NOTES, JOURNAL & TASKS ({notesForSelectedDay.length + tasksForSelectedDay.length})
            </Text>
            {notesForSelectedDay.length === 0 && tasksForSelectedDay.length === 0 ? (
              <Text style={{ color: tokens.textMuted, fontSize: 13 }}>
                No notes or tasks linked to this date.
              </Text>
            ) : (
              <View style={{ gap: 8 }}>
                {notesForSelectedDay.map((n) => (
                  <Pressable
                    key={n.id}
                    onPress={() => nav.navigate('NoteEditor', { noteId: n.id })}
                    style={[styles.linkedRow, { backgroundColor: tokens.surfaceInset }]}
                  >
                    <FileText size={15} color={tokens.accent} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 13.5 }}>
                        {n.isLocked ? 'Locked Note' : n.title || 'Untitled'}
                      </Text>
                      <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                        {n.kind.toUpperCase()}
                      </Text>
                    </View>
                  </Pressable>
                ))}
                {tasksForSelectedDay.map((t, idx) => (
                  <Pressable
                    key={idx}
                    onPress={() => nav.navigate('Checklists', { listId: t.listId })}
                    style={[styles.linkedRow, { backgroundColor: tokens.surfaceInset }]}
                  >
                    <CalIcon size={15} color={tokens.success} />
                    <Text style={{ color: tokens.text, fontSize: 13.5, flex: 1 }}>
                      {t.text} ({t.listTitle})
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          </MorphSurface>

          {/* Gratitude on this day */}
          <MorphSurface variant="card" style={{ marginBottom: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <Text style={[styles.sectionKicker, { color: tokens.textSecondary, marginBottom: 0 }]}>
                GRATITUDE ({gratitudeForDay.length})
              </Text>
              <Pressable onPress={() => nav.navigate('Gratitude', { dateISO: selectedISO })}>
                <Text style={{ color: tokens.accent, fontSize: 12, fontWeight: '700' }}>
                  + Add Gratitude
                </Text>
              </Pressable>
            </View>
            {gratitudeForDay.length === 0 ? (
              <Text style={{ color: tokens.textMuted, fontSize: 13 }}>
                No gratitude reflection recorded for this day yet.
              </Text>
            ) : (
              <View style={{ gap: 6 }}>
                {gratitudeForDay.map((g) => (
                  <View key={g.id} style={[styles.linkedRow, { backgroundColor: tokens.surfaceInset }]}>
                    <Heart size={14} color={tokens.accent} />
                    <Text style={{ color: tokens.text, fontSize: 13.5, flex: 1 }}>
                      {g.content}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </MorphSurface>

          {/* On This Day — Memories from Previous Years */}
          {prevYearMemories.length > 0 && (
            <MorphSurface variant="card">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <Sparkles size={15} color={tokens.accent} />
                <Text style={[styles.sectionKicker, { color: tokens.accent, marginBottom: 0 }]}>
                  MEMORIES FROM PREVIOUS YEARS
                </Text>
              </View>
              <View style={{ gap: 8 }}>
                {prevYearMemories.map((m) => (
                  <Pressable
                    key={m.id}
                    onPress={() => nav.navigate('NoteEditor', { noteId: m.id })}
                    style={[styles.linkedRow, { backgroundColor: tokens.accentSoft }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14 }}>
                        {m.title}
                      </Text>
                      <Text style={{ color: tokens.textSecondary, fontSize: 12 }} numberOfLines={2}>
                        {m.eventDate} · {m.excerpt}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            </MorphSurface>
          )}
        </ScrollView>

        {/* Create / Edit Event Modal */}
        <Modal
          visible={Boolean(eventModal)}
          transparent
          animationType="slide"
          onRequestClose={() => setEventModal(null)}
        >
          {eventModal && (
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
              style={styles.flex}
            >
            <Pressable style={styles.modalBackdrop} onPress={() => setEventModal(null)}>
              <Pressable onPress={(e) => e.stopPropagation()} style={{ maxHeight: '88%' }}>
                <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
                  <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                  <View style={styles.modalHeader}>
                    <Text
                      style={{ color: tokens.text, fontWeight: '700', fontSize: 17, flex: 1, marginRight: 8 }}
                      numberOfLines={1}
                    >
                      {eventModal.title.trim() ? eventModal.title.trim() : eventModal.id ? 'Edit Event' : 'New Event'}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 14 }}>
                      <Pressable
                        onPress={() =>
                          setEventModal({
                            ...eventModal,
                            isImportant: !eventModal.isImportant,
                          })
                        }
                      >
                        <Star
                          size={19}
                          color={eventModal.isImportant ? '#B87B24' : tokens.textMuted}
                          fill={eventModal.isImportant ? '#B87B24' : 'none'}
                        />
                      </Pressable>
                      {eventModal.id && (
                        <Pressable
                          onPress={async () => {
                            await cancelScheduledReminders([
                              eventModal.notificationId,
                              ...(eventModal.notificationIds ?? []),
                            ]);
                            await deleteCalendarEvent(eventModal.id!);
                            setEventModal(null);
                            bumpCalendar();
                          }}
                        >
                          <Trash2 size={19} color={tokens.danger} />
                        </Pressable>
                      )}
                      <Pressable onPress={() => setEventModal(null)}>
                        <X size={20} color={tokens.textMuted} />
                      </Pressable>
                    </View>
                  </View>

                  {!!notifWarning && (
                    <Text style={{ color: tokens.warning, fontSize: 12, marginBottom: 8 }}>
                      {notifWarning}
                    </Text>
                  )}

                  <TextInput
                    value={eventModal.title}
                    onChangeText={(v) => setEventModal({ ...eventModal, title: v })}
                    placeholder="Event title"
                    placeholderTextColor={tokens.textMuted}
                    style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                  />
                  <TextInput
                    value={eventModal.description}
                    onChangeText={(v) => setEventModal({ ...eventModal, description: v })}
                    placeholder="Description / details"
                    placeholderTextColor={tokens.textMuted}
                    style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                  />
                  <View style={styles.rowGap}>
                    <TextInput
                      value={eventModal.dateISO}
                      onChangeText={(v) => setEventModal({ ...eventModal, dateISO: v })}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor={tokens.textMuted}
                      style={[styles.input, { flex: 1.3, backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                    />
                    <TextInput
                      value={eventModal.timeStart ?? ''}
                      onChangeText={(v) =>
                        setEventModal({ ...eventModal, timeStart: v.trim() || null })
                      }
                      placeholder="HH:mm"
                      placeholderTextColor={tokens.textMuted}
                      style={[styles.input, { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                    />
                  </View>

                  <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>REPEAT</Text>
                  <View style={styles.chipWrap}>
                    {(['none', 'daily', 'weekly', 'monthly', 'yearly'] as RecurrenceRule[]).map(
                      (r) => (
                        <Pressable
                          key={r}
                          onPress={() => setEventModal({ ...eventModal, recurrence: r })}
                          style={[
                            styles.miniOpt,
                            {
                              backgroundColor:
                                eventModal.recurrence === r
                                  ? tokens.accent
                                  : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color:
                                eventModal.recurrence === r
                                  ? tokens.accentOnAccent
                                  : tokens.text,
                              fontSize: 12,
                              fontWeight: '600',
                            }}
                          >
                            {r}
                          </Text>
                        </Pressable>
                      ),
                    )}
                  </View>

                  <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>
                    REMINDERS (MULTI-SELECT)
                  </Text>
                  <View style={styles.chipWrap}>
                    {REMINDER_PRESETS.map((p) => {
                      const active = (eventModal.reminderOffsets ?? []).includes(p.minutes);
                      return (
                        <Pressable
                          key={p.minutes}
                          onPress={() => toggleReminderOffset(p.minutes)}
                          style={[
                            styles.miniOpt,
                            {
                              backgroundColor: active ? tokens.accent : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color: active ? tokens.accentOnAccent : tokens.text,
                              fontSize: 12,
                              fontWeight: '600',
                            }}
                          >
                            {p.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <View style={[styles.rowGap, { marginBottom: 12, alignItems: 'center' }]}>
                    <TextInput
                      value={customReminderMin}
                      onChangeText={(t) => setCustomReminderMin(t.replace(/[^0-9]/g, ''))}
                      keyboardType="number-pad"
                      placeholder="Custom mins before (e.g. 45)"
                      placeholderTextColor={tokens.textMuted}
                      style={[
                        styles.input,
                        { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text, marginBottom: 0 },
                      ]}
                    />
                    <Pressable
                      onPress={() => {
                        const m = parseInt(customReminderMin, 10);
                        if (!Number.isFinite(m) || m < 0) return;
                        if (!(eventModal.reminderOffsets ?? []).includes(m)) {
                          toggleReminderOffset(m);
                        }
                        setCustomReminderMin('');
                      }}
                      style={[styles.miniOpt, { backgroundColor: tokens.accentSoft }]}
                    >
                      <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 12 }}>
                        + Add
                      </Text>
                    </Pressable>
                  </View>

                  <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>COLOUR</Text>
                  <View style={[styles.chipWrap, { marginBottom: 14 }]}>
                    {EVENT_COLORS.map((c) => (
                      <Pressable
                        key={c}
                        onPress={() => setEventModal({ ...eventModal, colorHex: c })}
                        style={[
                          styles.colorDot,
                          {
                            backgroundColor: c,
                            borderColor:
                              eventModal.colorHex === c ? tokens.text : 'transparent',
                            borderWidth: eventModal.colorHex === c ? 2.5 : 0,
                          },
                        ]}
                      />
                    ))}
                  </View>

                  <MorphButton label="Save Event" variant="primary" onPress={handleSaveEvent} />
                  </ScrollView>
                </MorphSurface>
              </Pressable>
            </Pressable>
            </KeyboardAvoidingView>
          )}
        </Modal>

        {/* Calendar Customisation Modal */}
        <Modal
          visible={calSettingsOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setCalSettingsOpen(false)}
        >
          <Pressable style={styles.modalBackdrop} onPress={() => setCalSettingsOpen(false)}>
            <Pressable onPress={(e) => e.stopPropagation()}>
              <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
                <View style={styles.modalHeader}>
                  <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 17 }}>
                    Calendar Customisation
                  </Text>
                  <Pressable onPress={() => setCalSettingsOpen(false)}>
                    <X size={20} color={tokens.textMuted} />
                  </Pressable>
                </View>

                <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>
                  WEEK STARTS ON
                </Text>
                <View style={styles.chipWrap}>
                  {(
                    [
                      [1, 'Monday'],
                      [0, 'Sunday'],
                      [6, 'Saturday'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <Pressable
                      key={val}
                      onPress={() => updateSettings({ calendarWeekStart: val })}
                      style={[
                        styles.miniOpt,
                        {
                          backgroundColor:
                            settings.calendarWeekStart === val
                              ? tokens.accent
                              : tokens.surfaceInset,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color:
                            settings.calendarWeekStart === val
                              ? tokens.accentOnAccent
                              : tokens.text,
                          fontSize: 12.5,
                          fontWeight: '600',
                        }}
                      >
                        {lbl}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>
                  DATE CELL INDICATOR DESIGN
                </Text>
                <View style={styles.chipWrap}>
                  {(['dots', 'pills', 'badges', 'minimal'] as CalendarCellDesign[]).map((d) => (
                    <Pressable
                      key={d}
                      onPress={() => updateSettings({ calendarCellDesign: d })}
                      style={[
                        styles.miniOpt,
                        {
                          backgroundColor:
                            settings.calendarCellDesign === d
                              ? tokens.accent
                              : tokens.surfaceInset,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color:
                            settings.calendarCellDesign === d
                              ? tokens.accentOnAccent
                              : tokens.text,
                          fontSize: 12.5,
                          fontWeight: '600',
                        }}
                      >
                        {d}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>
                  DENSITY
                </Text>
                <View style={styles.chipWrap}>
                  {(
                    [
                      ['compact', 'Compact'],
                      ['comfortable', 'Expanded'],
                    ] as const
                  ).map(([den, label]) => (
                    <Pressable
                      key={den}
                      onPress={() => updateSettings({ calendarDensity: den })}
                      style={[
                        styles.miniOpt,
                        {
                          backgroundColor:
                            settings.calendarDensity === den
                              ? tokens.accent
                              : tokens.surfaceInset,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color:
                            settings.calendarDensity === den
                              ? tokens.accentOnAccent
                              : tokens.text,
                          fontSize: 12.5,
                          fontWeight: '600',
                        }}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  ))}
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
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  title: {
    fontSize: 21,
    fontWeight: '700',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  todayBtn: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 11,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewTabs: {
    paddingHorizontal: 16,
    gap: 8,
  },
  viewPill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  scrollPad: {
    paddingHorizontal: 16,
    paddingBottom: 110,
  },
  monthNav: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  wdLabel: {
    width: '14.2%',
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
  },
  gridWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.28%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotsRow: {
    flexDirection: 'row',
    gap: 2.5,
    marginTop: 2,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  weekCol: {
    width: '13.5%',
    paddingVertical: 10,
    alignItems: 'center',
  },
  detailHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  detailTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  quickDayChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
  },
  sectionKicker: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    marginBottom: 10,
  },
  agendaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  agendaBar: {
    width: 4,
    height: 36,
    borderRadius: 2,
  },
  evMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 3,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  linkedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 10,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.5)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  modalSheet: {
    marginBottom: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    fontSize: 14,
    marginBottom: 8,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  miniOpt: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
  },
  colorDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
});
