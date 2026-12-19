import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as DocumentPicker from 'expo-document-picker';
import {
  AlarmClock,
  Bell,
  Briefcase,
  Cake,
  Calendar as CalIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  FileText,
  Heart,
  History,
  Link2,
  MapPin,
  Mic,
  Paperclip,
  Plus,
  Repeat,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useResponsiveLayout } from '../theme/responsive';
import { useAppData } from '../state/AppDataContext';
import {
  BirthdayRecord,
  CalendarCellDesign,
  CalendarEvent,
  CalendarEventType,
  CalendarViewMode,
  ChecklistList,
  GratitudeEntry,
  NoteListItem,
  PriorityLevel,
  RecurrenceRule,
} from '../types/models';
import { MainTabParamList, RootStackParamList } from '../types/navigation';
import {
  computeDaysUntilNextOccurrence,
  deleteCalendarEvent,
  duplicateCalendarEvent,
  getMemoriesFromPreviousYears,
  listAllCalendarEvents,
  markCalendarEventCompleted,
  occursOnDate,
  rescheduleCalendarEvent,
  upsertCalendarEvent,
} from '../db/calendarRepo';
import {
  birthdayOccursOnDate,
  getNextBirthdayOccurrence,
  listBirthdays,
} from '../db/birthdaysRepo';
import { queryNoteListItems } from '../db/notesRepo';
import { listChecklists } from '../db/checklistsRepo';
import { listGratitudeEntries } from '../db/gratitudeRepo';
import {
  cancelScheduledReminders,
  ensureNotificationPermission,
  scheduleEventReminders,
  snoozeEventReminder,
} from '../services/notifications';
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
import { VoiceTypingModal } from '../components/common/VoiceTypingModal';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const EVENT_COLORS = ['#B57424', '#3E8473', '#A85C6F', '#4F5D95', '#4A7B9D', '#C25464'];

const EVENT_TYPES: Array<{ key: CalendarEventType; label: string }> = [
  { key: 'general', label: 'Event' },
  { key: 'birthday', label: 'Birthday' },
  { key: 'anniversary', label: 'Anniversary' },
  { key: 'appointment', label: 'Appointment' },
  { key: 'meeting', label: 'Meeting' },
  { key: 'reminder', label: 'Reminder' },
  { key: 'task', label: 'Task' },
  { key: 'important', label: 'Important Date' },
  { key: 'custom', label: 'Custom' },
];

const PRIORITIES: PriorityLevel[] = ['low', 'medium', 'high', 'urgent'];

const CUSTOM_ICONS = [
  { key: 'calendar', label: 'Cal' },
  { key: 'cake', label: 'Bday' },
  { key: 'heart', label: 'Heart' },
  { key: 'briefcase', label: 'Work' },
  { key: 'bell', label: 'Alert' },
  { key: 'star', label: 'Star' },
  { key: 'check', label: 'Task' },
  { key: 'clock', label: 'Time' },
];

const REMINDER_PRESETS: Array<{ label: string; minutes: number }> = [
  { label: 'At time', minutes: 0 },
  { label: '5m', minutes: 5 },
  { label: '15m', minutes: 15 },
  { label: '30m', minutes: 30 },
  { label: '1h', minutes: 60 },
  { label: '1d', minutes: 1440 },
  { label: '1w', minutes: 10080 },
];

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function addDaysISO(baseISO: string, days: number): string {
  const d = parseDateISO(baseISO);
  d.setDate(d.getDate() + days);
  return toDateISO(d);
}

function renderEventIcon(iconKey: string | null | undefined, color: string, size = 14) {
  switch (iconKey) {
    case 'cake':
      return <Cake size={size} color={color} />;
    case 'heart':
      return <Heart size={size} color={color} />;
    case 'briefcase':
      return <Briefcase size={size} color={color} />;
    case 'bell':
      return <Bell size={size} color={color} />;
    case 'star':
      return <Star size={size} color={color} />;
    case 'check':
      return <Check size={size} color={color} />;
    case 'clock':
      return <Clock size={size} color={color} />;
    default:
      return <CalIcon size={size} color={color} />;
  }
}

export function CalendarScreen() {
  const { settings, tokens, updateSettings } = useTheme();
  const layout = useResponsiveLayout();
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

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCompleted, setShowCompleted] = useState(false);
  const [showBirthdaysSection, setShowBirthdaysSection] = useState(true);
  const [showTasksSection, setShowTasksSection] = useState(true);
  const [showJournalSection, setShowJournalSection] = useState(true);
  const [showGratitudeSection, setShowGratitudeSection] = useState(true);

  const [dateDetailModalOpen, setDateDetailModalOpen] = useState(false);
  const [notePickerOpen, setNotePickerOpen] = useState(false);
  const [customReminderMin, setCustomReminderMin] = useState('');
  const [notifWarning, setNotifWarning] = useState<string | null>(null);
  const [voiceField, setVoiceField] = useState<'title' | 'description' | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const [eventModal, setEventModal] = useState<
    (Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) | null
  >(null);
  const [calSettingsOpen, setCalSettingsOpen] = useState(false);

  const showToast = (msg: string) => {
    setStatusToast(msg);
    setTimeout(() => setStatusToast(null), 2600);
  };

  const load = useCallback(async () => {
    const [evs, bdays, nts, chks, mems, grats] = await Promise.all([
      listAllCalendarEvents(),
      listBirthdays(),
      queryNoteListItems({ smartView: 'all', limit: 350 }),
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

  const activeEvents = useMemo(
    () => allEvents.filter((e) => (showCompleted ? Boolean(e.completedAt) : !e.completedAt)),
    [allEvents, showCompleted],
  );

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeEvents;
    return activeEvents.filter(
      (e) =>
        e.title.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        (e.location ?? '').toLowerCase().includes(q) ||
        (e.eventType ?? '').toLowerCase().includes(q),
    );
  }, [activeEvents, searchQuery]);

  const eventsByDateMap = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    const datesToCheck =
      viewMode === 'weekly' ? weekDates : monthCells.map((c) => c.dateISO);
    for (const d of datesToCheck) {
      map.set(
        d,
        allEvents.filter((ev) => !ev.completedAt && occursOnDate(ev, d)),
      );
    }
    return map;
  }, [allEvents, monthCells, weekDates, viewMode]);

  const notesForSelectedDay = useMemo(() => {
    return allNotes.filter((n) => {
      if (n.isHidden) return false;
      const createdISO = toDateISO(new Date(n.createdAt));
      return n.eventDate === selectedISO || createdISO === selectedISO;
    });
  }, [allNotes, selectedISO]);

  const journalForSelectedDay = useMemo(
    () => notesForSelectedDay.filter((n) => n.kind === 'journal'),
    [notesForSelectedDay],
  );
  const memoriesForSelectedDay = useMemo(
    () => notesForSelectedDay.filter((n) => n.kind === 'memory'),
    [notesForSelectedDay],
  );
  const plainNotesForSelectedDay = useMemo(
    () => notesForSelectedDay.filter((n) => n.kind !== 'journal' && n.kind !== 'memory'),
    [notesForSelectedDay],
  );

  const eventsForSelectedDay = useMemo(
    () => activeEvents.filter((e) => occursOnDate(e, selectedISO)),
    [activeEvents, selectedISO],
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
      if (cl.dueDate === selectedISO && cl.items.length === 0) {
        res.push({
          listTitle: cl.title,
          text: cl.title,
          done: false,
          listId: cl.id,
        });
      }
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

  // Countdown pills for upcoming Birthdays + Important/Anniversary events within 60 days
  const countdowns = useMemo(() => {
    const items: Array<{
      id: string;
      kind: 'birthday' | 'event';
      title: string;
      days: number;
      dateISO: string;
      event?: CalendarEvent;
      birthdayId?: string;
    }> = [];

    for (const b of birthdays) {
      const occ = getNextBirthdayOccurrence(b.birthDateISO);
      if (occ.daysUntil <= 60) {
        items.push({
          id: `bday-${b.id}`,
          kind: 'birthday',
          title: b.personName,
          days: occ.daysUntil,
          dateISO: occ.occurrenceISO,
          birthdayId: b.id,
        });
      }
    }

    for (const ev of allEvents) {
      if (ev.completedAt) continue;
      if (ev.isImportant || ev.eventType === 'anniversary' || ev.eventType === 'important' || ev.eventType === 'birthday') {
        const d = computeDaysUntilNextOccurrence(ev, todayISO);
        if (d !== null && d <= 60) {
          items.push({
            id: `ev-${ev.id}`,
            kind: 'event',
            title: ev.title,
            days: d,
            dateISO: addDaysISO(todayISO, d),
            event: ev,
          });
        }
      }
    }

    return items.sort((a, b) => a.days - b.days).slice(0, 12);
  }, [birthdays, allEvents, todayISO]);

  const shiftMonth = (delta: number) => {
    const d = new Date(cursorYear, cursorMonth + delta, 1);
    setCursorYear(d.getFullYear());
    setCursorMonth(d.getMonth());
  };

  const jumpToday = () => {
    const now = new Date();
    const iso = toDateISO(now);
    setSelectedISO(iso);
    setCursorYear(now.getFullYear());
    setCursorMonth(now.getMonth());
  };

  const openNewEvent = (presetType: CalendarEventType = 'general', targetISO = selectedISO) => {
    setNotifWarning(null);
    setCustomReminderMin('');
    const isBdayOrAnniv = presetType === 'birthday' || presetType === 'anniversary';
    setEventModal({
      title: '',
      description: '',
      dateISO: targetISO,
      timeStart: isBdayOrAnniv ? null : '09:00',
      timeEnd: isBdayOrAnniv ? null : '10:00',
      eventType: presetType,
      isAllDay: isBdayOrAnniv,
      location: '',
      customIcon: presetType === 'birthday' ? 'cake' : presetType === 'anniversary' ? 'heart' : 'calendar',
      priority: 'medium',
      colorHex:
        presetType === 'birthday'
          ? '#C25464'
          : presetType === 'anniversary'
          ? '#A85C6F'
          : EVENT_COLORS[0],
      categoryId: null,
      recurrence: isBdayOrAnniv ? 'yearly' : 'none',
      recurrenceInterval: 1,
      recurrenceWeekdays: [],
      recurrenceEndISO: null,
      reminderMinutesBefore: isBdayOrAnniv ? 0 : 15,
      notificationId: null,
      reminderOffsets: isBdayOrAnniv ? [0, 1440] : [15],
      notificationIds: [],
      linkedNoteId: null,
      attachmentUri: null,
      completedAt: null,
      snoozedUntil: null,
      isImportant: isBdayOrAnniv || presetType === 'important',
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

  const toggleWeekday = (wd: number) => {
    if (!eventModal) return;
    const curr = eventModal.recurrenceWeekdays ?? [];
    const next = curr.includes(wd)
      ? curr.filter((d) => d !== wd)
      : [...curr, wd].sort((a, b) => a - b);
    setEventModal({ ...eventModal, recurrenceWeekdays: next });
  };

  const handleSaveEvent = async () => {
    if (!eventModal || !eventModal.title.trim()) return;
    try {
      const saved = await upsertCalendarEvent(eventModal);
      const offsets = saved.reminderOffsets ?? [];
      if (offsets.length > 0 && !saved.completedAt) {
        const permGranted = await ensureNotificationPermission();
        if (!permGranted) {
          setNotifWarning('Event saved on this device, but notification permission is disabled in Android settings.');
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
      showToast('Event saved');
    } catch (err) {
      showError(err, 'calendar', handleSaveEvent);
    }
  };

  const handleToggleCompleted = async (ev: CalendarEvent) => {
    const nextCompleted = !ev.completedAt;
    await markCalendarEventCompleted(ev.id, nextCompleted);
    if (nextCompleted) {
      await cancelScheduledReminders([ev.notificationId, ...(ev.notificationIds ?? [])]);
    } else if ((ev.reminderOffsets?.length ?? 0) > 0) {
      await scheduleEventReminders(
        { ...ev, completedAt: null },
        settings.protectedNotificationPreviews,
        settings.notificationPrefs,
      );
    }
    bumpCalendar();
    showToast(nextCompleted ? 'Marked completed' : 'Restored reminder');
  };

  const handleSnooze = async (ev: CalendarEvent, mins: number) => {
    await snoozeEventReminder(
      ev,
      mins,
      settings.protectedNotificationPreviews,
      settings.notificationPrefs,
    );
    await upsertCalendarEvent({
      ...ev,
      snoozedUntil: Date.now() + mins * 60_000,
    });
    bumpCalendar();
    showToast(mins >= 1440 ? 'Snoozed for 1 day' : mins >= 60 ? 'Snoozed for 1 hour' : `Snoozed ${mins}m`);
  };

  const handleQuickReschedule = async (ev: CalendarEvent, plusDays: number) => {
    const nextISO = addDaysISO(ev.dateISO, plusDays);
    await rescheduleCalendarEvent(ev.id, nextISO);
    const updated = { ...ev, dateISO: nextISO };
    if (!updated.completedAt && (updated.reminderOffsets?.length ?? 0) > 0) {
      const notifIds = await scheduleEventReminders(
        updated,
        settings.protectedNotificationPreviews,
        settings.notificationPrefs,
      );
      await upsertCalendarEvent({
        ...updated,
        notificationId: notifIds[0] ?? null,
        notificationIds: notifIds,
      });
    }
    bumpCalendar();
    showToast(`Moved to ${nextISO}`);
  };

  const handleDuplicate = async (ev: CalendarEvent) => {
    const copy = await duplicateCalendarEvent(ev.id);
    if (copy) {
      bumpCalendar();
      showToast('Event duplicated');
      setEventModal(copy);
    }
  };

  const pickAttachmentForEvent = async () => {
    if (!eventModal) return;
    try {
      const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (!res.canceled && res.assets[0]) {
        setEventModal({ ...eventModal, attachmentUri: res.assets[0].uri });
      }
    } catch {
      showToast('Could not select attachment');
    }
  };

  const onDateTapped = (iso: string) => {
    setSelectedISO(iso);
    const d = parseDateISO(iso);
    setCursorYear(d.getFullYear());
    setCursorMonth(d.getMonth());
    setDateDetailModalOpen(true);
  };

  const selectableNotes = useMemo(
    () => allNotes.filter((n) => !n.isHidden && !n.isLocked),
    [allNotes],
  );

  const isCompact = settings.calendarDensity === 'compact';
  const cellHeight = layout.calendarCellSize(isCompact);

  const renderEventRow = (ev: CalendarEvent, showDateBadge = false) => {
    const isDone = Boolean(ev.completedAt);
    return (
      <MorphSurface
        key={ev.id}
        variant="card"
        radius={12}
        noPadding
        style={{ padding: 10, backgroundColor: tokens.surfaceInset, opacity: isDone ? 0.65 : 1 }}
      >
        <View style={styles.agendaRow}>
          <Pressable
            onPress={() => handleToggleCompleted(ev)}
            hitSlop={8}
            style={{
              width: 22,
              height: 22,
              borderRadius: 11,
              borderWidth: 1.8,
              borderColor: ev.colorHex,
              backgroundColor: isDone ? ev.colorHex : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {isDone && <Check size={13} color="#FFF" />}
          </Pressable>
          <View style={[styles.agendaBar, { backgroundColor: ev.colorHex }]} />
          <Pressable onPress={() => setEventModal(ev)} style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {renderEventIcon(ev.customIcon, ev.colorHex, 14)}
              <Text
                style={{
                  color: tokens.text,
                  fontWeight: '700',
                  fontSize: 14,
                  textDecorationLine: isDone ? 'line-through' : 'none',
                  flex: 1,
                }}
                numberOfLines={1}
              >
                {ev.title}
              </Text>
              {ev.priority && ev.priority !== 'medium' && (
                <Text
                  style={{
                    fontSize: 10,
                    fontWeight: '700',
                    color:
                      ev.priority === 'urgent' || ev.priority === 'high'
                        ? tokens.danger
                        : tokens.textMuted,
                    textTransform: 'uppercase',
                  }}
                >
                  {ev.priority}
                </Text>
              )}
              {ev.isImportant && <Star size={13} color="#B87B24" fill="#B87B24" />}
            </View>
            {!!ev.description && (
              <Text style={{ color: tokens.textSecondary, fontSize: 12, marginTop: 2 }} numberOfLines={2}>
                {ev.description}
              </Text>
            )}
            <View style={styles.evMetaRow}>
              {showDateBadge && (
                <View style={styles.metaChip}>
                  <CalIcon size={11} color={tokens.textMuted} />
                  <Text style={{ color: tokens.textMuted, fontSize: 11 }}>{ev.dateISO}</Text>
                </View>
              )}
              {(ev.isAllDay || ev.timeStart) && (
                <View style={styles.metaChip}>
                  <Clock size={11} color={tokens.textMuted} />
                  <Text style={{ color: tokens.textMuted, fontSize: 11 }}>
                    {ev.isAllDay
                      ? 'All day'
                      : `${ev.timeStart}${ev.timeEnd ? ` – ${ev.timeEnd}` : ''}`}
                  </Text>
                </View>
              )}
              {!!ev.location && (
                <View style={styles.metaChip}>
                  <MapPin size={11} color={tokens.textMuted} />
                  <Text style={{ color: tokens.textMuted, fontSize: 11 }}>{ev.location}</Text>
                </View>
              )}
              {ev.recurrence !== 'none' && (
                <View style={styles.metaChip}>
                  <Repeat size={11} color={tokens.accent} />
                  <Text style={{ color: tokens.accent, fontSize: 11 }}>
                    {(ev.recurrenceInterval ?? 1) > 1
                      ? `Every ${ev.recurrenceInterval} ${ev.recurrence}`
                      : ev.recurrence}
                  </Text>
                </View>
              )}
              {(ev.reminderOffsets?.length || ev.reminderMinutesBefore !== null) && (
                <View style={styles.metaChip}>
                  <Bell size={11} color={tokens.textMuted} />
                  <Text style={{ color: tokens.textMuted, fontSize: 11 }}>
                    {(ev.reminderOffsets && ev.reminderOffsets.length > 0
                      ? ev.reminderOffsets
                      : ev.reminderMinutesBefore !== null
                      ? [ev.reminderMinutesBefore]
                      : []
                    )
                      .map((m) =>
                        m === 0 ? 'At time' : m >= 10080 ? '1w' : m >= 1440 ? `${m / 1440}d` : `${m}m`,
                      )
                      .join(', ')}
                  </Text>
                </View>
              )}
            </View>
          </Pressable>
        </View>
        {!isDone && (
          <View style={styles.quickActionStrip}>
            <Pressable
              onPress={() => handleSnooze(ev, 15)}
              style={[styles.tinyChip, { backgroundColor: tokens.surface }]}
            >
              <AlarmClock size={11} color={tokens.textSecondary} />
              <Text style={[styles.tinyChipText, { color: tokens.textSecondary }]}>+15m</Text>
            </Pressable>
            <Pressable
              onPress={() => handleQuickReschedule(ev, 1)}
              style={[styles.tinyChip, { backgroundColor: tokens.surface }]}
            >
              <Text style={[styles.tinyChipText, { color: tokens.textSecondary }]}>Tomorrow</Text>
            </Pressable>
            <Pressable
              onPress={() => handleDuplicate(ev)}
              style={[styles.tinyChip, { backgroundColor: tokens.surface }]}
            >
              <Copy size={11} color={tokens.textSecondary} />
              <Text style={[styles.tinyChipText, { color: tokens.textSecondary }]}>Duplicate</Text>
            </Pressable>
            {ev.linkedNoteId && (
              <Pressable
                onPress={() => nav.navigate('NoteEditor', { noteId: ev.linkedNoteId! })}
                style={[styles.tinyChip, { backgroundColor: tokens.accentSoft }]}
              >
                <Link2 size={11} color={tokens.accent} />
                <Text style={[styles.tinyChipText, { color: tokens.accent }]}>Note</Text>
              </Pressable>
            )}
          </View>
        )}
      </MorphSurface>
    );
  };

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
              {formatMonthYear(cursorYear, cursorMonth)}
            </Text>
            <Text style={{ color: tokens.textMuted, fontSize: 12 }}>
              {formatFullDateISO(selectedISO)}
            </Text>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => setSearchOpen((v) => !v)}
              style={[
                styles.iconBtn,
                { backgroundColor: searchOpen ? tokens.accentSoft : tokens.surface },
              ]}
            >
              <Search size={17} color={searchOpen ? tokens.accent : tokens.text} />
            </Pressable>
            <Pressable
              onPress={() => setShowCompleted((v) => !v)}
              style={[
                styles.iconBtn,
                { backgroundColor: showCompleted ? tokens.accentSoft : tokens.surface },
              ]}
            >
              <History size={17} color={showCompleted ? tokens.accent : tokens.text} />
            </Pressable>
            <Pressable
              onPress={jumpToday}
              style={[styles.todayBtn, { backgroundColor: tokens.accentSoft }]}
            >
              <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 12 }}>Today</Text>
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
              onPress={() => openNewEvent('general', selectedISO)}
              style={[styles.iconBtn, { backgroundColor: tokens.accent }]}
            >
              <Plus size={18} color={tokens.accentOnAccent} />
            </Pressable>
          </View>
        </View>

        {!!statusToast && (
          <View style={[styles.toastBanner, { backgroundColor: tokens.accentSoft }]}>
            <CheckCircle2 size={14} color={tokens.accent} />
            <Text style={{ color: tokens.accent, fontSize: 12.5, fontWeight: '700' }}>
              {statusToast}
            </Text>
          </View>
        )}

        {/* Search Input */}
        {searchOpen && (
          <View style={{ paddingHorizontal: 16, marginBottom: 8 }}>
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search events, reminders, locations..."
              placeholderTextColor={tokens.textMuted}
              style={[
                styles.input,
                { backgroundColor: tokens.surface, color: tokens.text, marginBottom: 0 },
              ]}
            />
          </View>
        )}

        {/* View Mode Switcher + Compact/Expanded quick switch */}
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
          <Pressable
            onPress={() =>
              updateSettings({
                calendarDensity:
                  settings.calendarDensity === 'compact' ? 'comfortable' : 'compact',
              })
            }
            style={[
              styles.viewPill,
              {
                backgroundColor: tokens.surfaceInset,
                borderRadius: tokens.radiusSm,
              },
            ]}
          >
            <Text style={{ color: tokens.textSecondary, fontSize: 12, fontWeight: '700' }}>
              {settings.calendarDensity === 'compact' ? 'Compact' : 'Expanded'}
            </Text>
          </Pressable>
        </ScrollView>

        <ScrollView contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
          {/* Upcoming Countdowns Strip */}
          {countdowns.length > 0 && !searchQuery.trim() && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingBottom: 10 }}
            >
              {countdowns.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() =>
                    c.kind === 'birthday' && c.birthdayId
                      ? nav.navigate('Birthdays', { birthdayId: c.birthdayId })
                      : c.event
                      ? setEventModal(c.event)
                      : onDateTapped(c.dateISO)
                  }
                  style={[
                    styles.countdownPill,
                    {
                      backgroundColor:
                        c.days === 0 ? tokens.accentSoft : tokens.surface,
                      borderColor: c.days === 0 ? tokens.accent : tokens.border,
                    },
                  ]}
                >
                  {c.kind === 'birthday' ? (
                    <Cake size={13} color="#C25464" />
                  ) : (
                    <Star size={13} color={tokens.accent} />
                  )}
                  <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 12 }} numberOfLines={1}>
                    {c.title}
                  </Text>
                  <Text
                    style={{
                      color: c.days === 0 ? tokens.accent : tokens.textMuted,
                      fontWeight: '700',
                      fontSize: 11,
                    }}
                  >
                    {c.days === 0 ? 'Today' : c.days === 1 ? 'Tomorrow' : `${c.days}d`}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}

          {/* Search Results / Completed Reminder History Mode */}
          {(searchQuery.trim().length > 0 || showCompleted) && (
            <MorphSurface variant="card" style={{ marginBottom: 14 }}>
              <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>
                {showCompleted
                  ? `COMPLETED REMINDERS (${filteredEvents.length})`
                  : `MATCHING EVENTS (${filteredEvents.length})`}
              </Text>
              {filteredEvents.length === 0 ? (
                <Text style={{ color: tokens.textMuted, fontSize: 13 }}>
                  {showCompleted ? 'No completed reminders recorded yet.' : 'No matching events found.'}
                </Text>
              ) : (
                <View style={{ gap: 10 }}>
                  {filteredEvents.map((ev) => renderEventRow(ev, true))}
                </View>
              )}
            </MorphSurface>
          )}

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
                    checklists.some(
                      (cl) =>
                        cl.dueDate === cell.dateISO ||
                        cl.items.some((it) => it.dueDate === cell.dateISO),
                    );
                  const isSel = cell.dateISO === selectedISO;
                  return (
                    <Pressable
                      key={cell.dateISO}
                      onPress={() => onDateTapped(cell.dateISO)}
                      style={[
                        styles.dayCell,
                        {
                          height: cellHeight,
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
                      onPress={() => onDateTapped(iso)}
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
              {activeEvents.length === 0 ? (
                <Text style={{ color: tokens.textMuted, fontSize: 13 }}>
                  No scheduled events yet. Tap + to create one.
                </Text>
              ) : (
                <View style={{ gap: 10 }}>
                  {activeEvents.map((ev) => renderEventRow(ev, true))}
                </View>
              )}
            </MorphSurface>
          )}

          {/* Dedicated Date Detail Header */}
          <View style={styles.detailHeader}>
            <Pressable onPress={() => setDateDetailModalOpen(true)} style={{ flex: 1 }}>
              <Text style={[styles.detailTitle, { color: tokens.text }]}>
                {selectedISO === todayISO ? 'Today' : formatFullDateISO(selectedISO)}
              </Text>
              <Text style={{ color: tokens.accent, fontSize: 11.5, fontWeight: '600' }}>
                Tap date for full day drawer
              </Text>
            </Pressable>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                onPress={() => openNewEvent('general', selectedISO)}
                style={[styles.quickDayChip, { backgroundColor: tokens.accent }]}
              >
                <Text style={{ color: tokens.accentOnAccent, fontSize: 12, fontWeight: '700' }}>
                  + Event
                </Text>
              </Pressable>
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
                  + Journal
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Birthdays on Selected Date */}
          {showBirthdaysSection && birthdaysForSelectedDay.length > 0 && (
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
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <Text style={[styles.sectionKicker, { color: tokens.textSecondary, marginBottom: 0 }]}>
                EVENTS & REMINDERS ({eventsForSelectedDay.length})
              </Text>
              <Pressable onPress={() => openNewEvent('reminder', selectedISO)}>
                <Text style={{ color: tokens.accent, fontSize: 12, fontWeight: '700' }}>
                  + Quick Reminder
                </Text>
              </Pressable>
            </View>
            {eventsForSelectedDay.length === 0 ? (
              <Text style={{ color: tokens.textMuted, fontSize: 13 }}>
                No active events on this date.
              </Text>
            ) : (
              <View style={{ gap: 10 }}>
                {eventsForSelectedDay.map((ev) => renderEventRow(ev, false))}
              </View>
            )}
          </MorphSurface>

          {/* Notes & Journal & Tasks on this day */}
          {(showJournalSection || showTasksSection) && (
            <MorphSurface variant="card" style={{ marginBottom: 12 }}>
              <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>
                NOTES, JOURNAL, MEMORIES & TASKS ({notesForSelectedDay.length + tasksForSelectedDay.length})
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
                  {showTasksSection &&
                    tasksForSelectedDay.map((t, idx) => (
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
          )}

          {/* Gratitude on this day */}
          {showGratitudeSection && (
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
          )}

          {/* On This Day — Memories from Previous Years */}
          {prevYearMemories.length > 0 && (
            <MorphSurface variant="card">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <Sparkles size={15} color={tokens.accent} />
                <Text style={[styles.sectionKicker, { color: tokens.accent, marginBottom: 0 }]}>
                  ON THIS DAY — PREVIOUS YEARS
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

        {/* Rich Date Detail Bottom Drawer */}
        <Modal
          visible={dateDetailModalOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setDateDetailModalOpen(false)}
        >
          <Pressable style={styles.modalBackdrop} onPress={() => setDateDetailModalOpen(false)}>
            <Pressable onPress={(e) => e.stopPropagation()} style={{ maxHeight: '86%' }}>
              <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
                <View style={styles.modalHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 18 }}>
                      {selectedISO === todayISO ? 'Today' : formatFullDateISO(selectedISO)}
                    </Text>
                    <Text style={{ color: tokens.textMuted, fontSize: 12 }}>{selectedISO}</Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      setDateDetailModalOpen(false);
                      openNewEvent('general', selectedISO);
                    }}
                    style={[styles.quickDayChip, { backgroundColor: tokens.accent, marginRight: 10 }]}
                  >
                    <Text style={{ color: tokens.accentOnAccent, fontWeight: '700', fontSize: 12.5 }}>
                      + Add
                    </Text>
                  </Pressable>
                  <Pressable onPress={() => setDateDetailModalOpen(false)}>
                    <X size={20} color={tokens.textMuted} />
                  </Pressable>
                </View>

                <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 460 }}>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
                    <Pressable
                      onPress={() => {
                        setDateDetailModalOpen(false);
                        openNewEvent('reminder', selectedISO);
                      }}
                      style={[styles.miniOpt, { backgroundColor: tokens.accentSoft }]}
                    >
                      <Text style={{ color: tokens.accent, fontSize: 12, fontWeight: '700' }}>
                        + Reminder
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setDateDetailModalOpen(false);
                        openNewEvent('anniversary', selectedISO);
                      }}
                      style={[styles.miniOpt, { backgroundColor: tokens.surfaceInset }]}
                    >
                      <Text style={{ color: tokens.text, fontSize: 12, fontWeight: '700' }}>
                        + Anniversary
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setDateDetailModalOpen(false);
                        nav.navigate('Birthdays', { openComposer: true });
                      }}
                      style={[styles.miniOpt, { backgroundColor: tokens.surfaceInset }]}
                    >
                      <Text style={{ color: '#C25464', fontSize: 12, fontWeight: '700' }}>
                        + Birthday
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setDateDetailModalOpen(false);
                        nav.navigate('NoteEditor', { initialKind: 'journal', initialDateISO: selectedISO });
                      }}
                      style={[styles.miniOpt, { backgroundColor: tokens.surfaceInset }]}
                    >
                      <Text style={{ color: tokens.text, fontSize: 12, fontWeight: '700' }}>
                        + Journal
                      </Text>
                    </Pressable>
                  </View>

                  {/* Birthdays */}
                  {birthdaysForSelectedDay.length > 0 && (
                    <View style={{ marginBottom: 12 }}>
                      <Text style={[styles.sectionKicker, { color: '#C25464' }]}>BIRTHDAYS</Text>
                      {birthdaysForSelectedDay.map((b) => (
                        <Pressable
                          key={b.id}
                          onPress={() => {
                            setDateDetailModalOpen(false);
                            nav.navigate('Birthdays', { birthdayId: b.id });
                          }}
                          style={[styles.linkedRow, { backgroundColor: tokens.accentSoft, marginBottom: 6 }]}
                        >
                          <Cake size={15} color="#C25464" />
                          <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 13.5 }}>
                            {b.personName}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  )}

                  {/* Events & Anniversaries */}
                  <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>
                    EVENTS, REMINDERS & IMPORTANT DATES ({eventsForSelectedDay.length})
                  </Text>
                  {eventsForSelectedDay.length === 0 ? (
                    <Text style={{ color: tokens.textMuted, fontSize: 13, marginBottom: 12 }}>
                      Nothing scheduled yet. Tap + Add to create one.
                    </Text>
                  ) : (
                    <View style={{ gap: 8, marginBottom: 12 }}>
                      {eventsForSelectedDay.map((ev) => renderEventRow(ev, false))}
                    </View>
                  )}

                  {/* Journal & Memories */}
                  {(journalForSelectedDay.length > 0 || memoriesForSelectedDay.length > 0 || prevYearMemories.length > 0) && (
                    <View style={{ marginBottom: 12 }}>
                      <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>
                        JOURNAL & MEMORIES
                      </Text>
                      {[...journalForSelectedDay, ...memoriesForSelectedDay, ...prevYearMemories].map((n) => (
                        <Pressable
                          key={n.id}
                          onPress={() => {
                            setDateDetailModalOpen(false);
                            nav.navigate('NoteEditor', { noteId: n.id });
                          }}
                          style={[styles.linkedRow, { backgroundColor: tokens.surfaceInset, marginBottom: 6 }]}
                        >
                          <Sparkles size={14} color={tokens.accent} />
                          <Text style={{ color: tokens.text, fontSize: 13.5, flex: 1 }}>
                            {n.isLocked ? 'Locked Entry' : n.title || 'Untitled'} ({n.kind})
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  )}

                  {/* Plain Notes & Scheduled Tasks */}
                  {(plainNotesForSelectedDay.length > 0 || tasksForSelectedDay.length > 0) && (
                    <View style={{ marginBottom: 8 }}>
                      <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>
                        NOTES & SCHEDULED TASKS
                      </Text>
                      {plainNotesForSelectedDay.map((n) => (
                        <Pressable
                          key={n.id}
                          onPress={() => {
                            setDateDetailModalOpen(false);
                            nav.navigate('NoteEditor', { noteId: n.id });
                          }}
                          style={[styles.linkedRow, { backgroundColor: tokens.surfaceInset, marginBottom: 6 }]}
                        >
                          <FileText size={14} color={tokens.accent} />
                          <Text style={{ color: tokens.text, fontSize: 13.5, flex: 1 }}>
                            {n.isLocked ? 'Locked Note' : n.title || 'Untitled'}
                          </Text>
                        </Pressable>
                      ))}
                      {tasksForSelectedDay.map((t, idx) => (
                        <Pressable
                          key={idx}
                          onPress={() => {
                            setDateDetailModalOpen(false);
                            nav.navigate('Checklists', { listId: t.listId });
                          }}
                          style={[styles.linkedRow, { backgroundColor: tokens.surfaceInset, marginBottom: 6 }]}
                        >
                          <Check size={14} color={tokens.success} />
                          <Text style={{ color: tokens.text, fontSize: 13.5, flex: 1 }}>
                            {t.text} · {t.listTitle}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  )}
                </ScrollView>
              </MorphSurface>
            </Pressable>
          </Pressable>
        </Modal>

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
                <Pressable onPress={(e) => e.stopPropagation()} style={{ maxHeight: '90%' }}>
                  <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
                    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                      <View style={styles.modalHeader}>
                        <Text
                          style={{ color: tokens.text, fontWeight: '700', fontSize: 17, flex: 1, marginRight: 8 }}
                          numberOfLines={1}
                        >
                          {eventModal.title.trim()
                            ? eventModal.title.trim()
                            : eventModal.id
                            ? 'Edit Event'
                            : 'New Event'}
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
                                showToast('Event removed');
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

                      <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>TYPE</Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          {EVENT_TYPES.map((t) => {
                            const active = (eventModal.eventType ?? 'general') === t.key;
                            return (
                              <Pressable
                                key={t.key}
                                onPress={() =>
                                  setEventModal({
                                    ...eventModal,
                                    eventType: t.key,
                                    recurrence:
                                      (t.key === 'birthday' || t.key === 'anniversary') &&
                                      eventModal.recurrence === 'none'
                                        ? 'yearly'
                                        : eventModal.recurrence,
                                  })
                                }
                                style={[
                                  styles.miniOpt,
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
                                  {t.label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </ScrollView>

                      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                        <TextInput
                          value={eventModal.title}
                          onChangeText={(v) => setEventModal({ ...eventModal, title: v })}
                          placeholder="Event or reminder title"
                          placeholderTextColor={tokens.textMuted}
                          style={[
                            styles.input,
                            { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text },
                          ]}
                        />
                        <Pressable
                          onPress={() => setVoiceField('title')}
                          style={[styles.iconBtn, { backgroundColor: tokens.accentSoft, marginBottom: 8 }]}
                        >
                          <Mic size={16} color={tokens.accent} />
                        </Pressable>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                        <TextInput
                          value={eventModal.description}
                          onChangeText={(v) => setEventModal({ ...eventModal, description: v })}
                          placeholder="Description / details"
                          placeholderTextColor={tokens.textMuted}
                          multiline
                          style={[
                            styles.input,
                            { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text, minHeight: 62 },
                          ]}
                        />
                        <Pressable
                          onPress={() => setVoiceField('description')}
                          style={[styles.iconBtn, { backgroundColor: tokens.accentSoft, marginTop: 2 }]}
                        >
                          <Mic size={16} color={tokens.accent} />
                        </Pressable>
                      </View>
                      <TextInput
                        value={eventModal.location ?? ''}
                        onChangeText={(v) => setEventModal({ ...eventModal, location: v })}
                        placeholder="Location (optional)"
                        placeholderTextColor={tokens.textMuted}
                        style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                      />

                      <View style={[styles.rowBetween, { marginBottom: 8 }]}>
                        <Text style={{ color: tokens.text, fontSize: 13.5, fontWeight: '600' }}>
                          All-day event
                        </Text>
                        <Switch
                          value={Boolean(eventModal.isAllDay)}
                          onValueChange={(v) => setEventModal({ ...eventModal, isAllDay: v })}
                        />
                      </View>

                      <View style={styles.rowGap}>
                        <TextInput
                          value={eventModal.dateISO}
                          onChangeText={(v) => setEventModal({ ...eventModal, dateISO: v })}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor={tokens.textMuted}
                          style={[
                            styles.input,
                            { flex: 1.3, backgroundColor: tokens.surfaceInset, color: tokens.text },
                          ]}
                        />
                        {!eventModal.isAllDay && (
                          <>
                            <TextInput
                              value={eventModal.timeStart ?? ''}
                              onChangeText={(v) =>
                                setEventModal({ ...eventModal, timeStart: v.trim() || null })
                              }
                              placeholder="Start HH:mm"
                              placeholderTextColor={tokens.textMuted}
                              style={[
                                styles.input,
                                { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text },
                              ]}
                            />
                            <TextInput
                              value={eventModal.timeEnd ?? ''}
                              onChangeText={(v) =>
                                setEventModal({ ...eventModal, timeEnd: v.trim() || null })
                              }
                              placeholder="End HH:mm"
                              placeholderTextColor={tokens.textMuted}
                              style={[
                                styles.input,
                                { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text },
                              ]}
                            />
                          </>
                        )}
                      </View>

                      <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>PRIORITY</Text>
                      <View style={styles.chipWrap}>
                        {PRIORITIES.map((p) => {
                          const active = (eventModal.priority ?? 'medium') === p;
                          return (
                            <Pressable
                              key={p}
                              onPress={() => setEventModal({ ...eventModal, priority: p })}
                              style={[
                                styles.miniOpt,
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
                                {p.charAt(0).toUpperCase() + p.slice(1)}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>

                      <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>ICON</Text>
                      <View style={styles.chipWrap}>
                        {CUSTOM_ICONS.map((ic) => {
                          const active = (eventModal.customIcon ?? 'calendar') === ic.key;
                          return (
                            <Pressable
                              key={ic.key}
                              onPress={() => setEventModal({ ...eventModal, customIcon: ic.key })}
                              style={[
                                styles.miniOpt,
                                {
                                  backgroundColor: active ? tokens.accent : tokens.surfaceInset,
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 4,
                                },
                              ]}
                            >
                              {renderEventIcon(ic.key, active ? tokens.accentOnAccent : tokens.text, 12)}
                              <Text
                                style={{
                                  color: active ? tokens.accentOnAccent : tokens.text,
                                  fontSize: 11.5,
                                  fontWeight: '600',
                                }}
                              >
                                {ic.label}
                              </Text>
                            </Pressable>
                          );
                        })}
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

                      {eventModal.recurrence !== 'none' && (
                        <View style={{ marginBottom: 10 }}>
                          <View style={styles.rowGap}>
                            <TextInput
                              value={String(eventModal.recurrenceInterval ?? 1)}
                              onChangeText={(t) =>
                                setEventModal({
                                  ...eventModal,
                                  recurrenceInterval: Math.max(1, parseInt(t.replace(/[^0-9]/g, '') || '1', 10)),
                                })
                              }
                              keyboardType="number-pad"
                              placeholder="Every N"
                              placeholderTextColor={tokens.textMuted}
                              style={[
                                styles.input,
                                { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text },
                              ]}
                            />
                            <TextInput
                              value={eventModal.recurrenceEndISO ?? ''}
                              onChangeText={(v) =>
                                setEventModal({ ...eventModal, recurrenceEndISO: v.trim() || null })
                              }
                              placeholder="End YYYY-MM-DD (optional)"
                              placeholderTextColor={tokens.textMuted}
                              style={[
                                styles.input,
                                { flex: 1.6, backgroundColor: tokens.surfaceInset, color: tokens.text },
                              ]}
                            />
                          </View>

                          {eventModal.recurrence === 'weekly' && (
                            <View style={styles.chipWrap}>
                              {SHORT_WEEKDAYS.map((wdName, wdIdx) => {
                                const active = (eventModal.recurrenceWeekdays ?? []).includes(wdIdx);
                                return (
                                  <Pressable
                                    key={wdName}
                                    onPress={() => toggleWeekday(wdIdx)}
                                    style={[
                                      styles.miniOpt,
                                      {
                                        backgroundColor: active
                                          ? tokens.accent
                                          : tokens.surfaceInset,
                                      },
                                    ]}
                                  >
                                    <Text
                                      style={{
                                        color: active ? tokens.accentOnAccent : tokens.text,
                                        fontSize: 11.5,
                                        fontWeight: '600',
                                      }}
                                    >
                                      {wdName}
                                    </Text>
                                  </Pressable>
                                );
                              })}
                            </View>
                          )}
                        </View>
                      )}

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

                      <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>
                        LINK NOTE OR ATTACHMENT
                      </Text>
                      <View style={[styles.rowGap, { marginBottom: 12 }]}>
                        <Pressable
                          onPress={() => setNotePickerOpen(true)}
                          style={[
                            styles.miniOpt,
                            {
                              flex: 1,
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 6,
                              backgroundColor: eventModal.linkedNoteId
                                ? tokens.accentSoft
                                : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <Link2 size={14} color={tokens.accent} />
                          <Text
                            style={{ color: tokens.text, fontSize: 12.5, fontWeight: '600', flex: 1 }}
                            numberOfLines={1}
                          >
                            {eventModal.linkedNoteId
                              ? selectableNotes.find((n) => n.id === eventModal.linkedNoteId)?.title ||
                                'Linked Note'
                              : 'Link a Note'}
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={pickAttachmentForEvent}
                          style={[
                            styles.miniOpt,
                            {
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 6,
                              backgroundColor: eventModal.attachmentUri
                                ? tokens.accentSoft
                                : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <Paperclip size={14} color={tokens.accent} />
                          <Text style={{ color: tokens.text, fontSize: 12.5, fontWeight: '600' }}>
                            {eventModal.attachmentUri ? 'Attached' : 'Attach File'}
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

        {/* Note Picker Modal */}
        <Modal
          visible={notePickerOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setNotePickerOpen(false)}
        >
          <Pressable style={styles.modalBackdrop} onPress={() => setNotePickerOpen(false)}>
            <Pressable onPress={(e) => e.stopPropagation()} style={{ maxHeight: '70%' }}>
              <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
                <View style={styles.modalHeader}>
                  <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 16 }}>
                    Link Note to Event
                  </Text>
                  <Pressable onPress={() => setNotePickerOpen(false)}>
                    <X size={19} color={tokens.textMuted} />
                  </Pressable>
                </View>
                <ScrollView style={{ maxHeight: 320 }}>
                  {eventModal?.linkedNoteId && (
                    <Pressable
                      onPress={() => {
                        setEventModal({ ...eventModal, linkedNoteId: null });
                        setNotePickerOpen(false);
                      }}
                      style={[styles.linkedRow, { backgroundColor: tokens.surfaceInset, marginBottom: 6 }]}
                    >
                      <Text style={{ color: tokens.danger, fontWeight: '600', fontSize: 13 }}>
                        Remove Linked Note
                      </Text>
                    </Pressable>
                  )}
                  {selectableNotes.slice(0, 40).map((n) => (
                    <Pressable
                      key={n.id}
                      onPress={() => {
                        if (eventModal) {
                          setEventModal({ ...eventModal, linkedNoteId: n.id });
                        }
                        setNotePickerOpen(false);
                      }}
                      style={[styles.linkedRow, { backgroundColor: tokens.surfaceInset, marginBottom: 6 }]}
                    >
                      <FileText size={14} color={tokens.accent} />
                      <Text style={{ color: tokens.text, fontSize: 13.5, flex: 1 }} numberOfLines={1}>
                        {n.title || 'Untitled Note'}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </MorphSurface>
            </Pressable>
          </Pressable>
        </Modal>

        {/* Voice Typing for Event / Reminder Fields */}
        <VoiceTypingModal
          visible={Boolean(voiceField)}
          title={voiceField === 'title' ? 'Voice Event Title' : 'Voice Event Description'}
          onClose={() => setVoiceField(null)}
          onInsertText={(text) => {
            if (!eventModal) return;
            if (voiceField === 'title') {
              setEventModal({
                ...eventModal,
                title: eventModal.title.trim() ? `${eventModal.title.trimEnd()} ${text}` : text,
              });
              return;
            }
            setEventModal({
              ...eventModal,
              description: eventModal.description.trim()
                ? `${eventModal.description.trimEnd()} ${text}`
                : text,
            });
          }}
        />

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

                <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>DENSITY</Text>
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

                <Text style={[styles.sectionKicker, { color: tokens.textSecondary }]}>
                  VISIBLE SECTIONS
                </Text>
                <View style={styles.rowBetween}>
                  <Text style={{ color: tokens.text, fontSize: 13 }}>Birthdays on Date</Text>
                  <Switch value={showBirthdaysSection} onValueChange={setShowBirthdaysSection} />
                </View>
                <View style={styles.rowBetween}>
                  <Text style={{ color: tokens.text, fontSize: 13 }}>Notes & Journal</Text>
                  <Switch value={showJournalSection} onValueChange={setShowJournalSection} />
                </View>
                <View style={styles.rowBetween}>
                  <Text style={{ color: tokens.text, fontSize: 13 }}>Scheduled Checklist Tasks</Text>
                  <Switch value={showTasksSection} onValueChange={setShowTasksSection} />
                </View>
                <View style={styles.rowBetween}>
                  <Text style={{ color: tokens.text, fontSize: 13 }}>Gratitude Section</Text>
                  <Switch value={showGratitudeSection} onValueChange={setShowGratitudeSection} />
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
    gap: 6,
  },
  todayBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 11,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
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
  countdownPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    maxWidth: 190,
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
  quickActionStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
    paddingLeft: 32,
  },
  tinyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  tinyChipText: {
    fontSize: 11,
    fontWeight: '600',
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
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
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
