import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import {
  BirthdayRecord,
  CalendarEvent,
  ChecklistItem,
  NotificationCategoryPrefs,
} from '../types/models';
import { parseDateISO } from '../utils/date';
import { loadAppSettings } from '../db/settingsRepo';
import { listAllCalendarEvents, upsertCalendarEvent } from '../db/calendarRepo';
import { queryNoteListItems, updateNoteReminder } from '../db/notesRepo';
import { listChecklists } from '../db/checklistsRepo';
import {
  getNextBirthdayOccurrence,
  listBirthdays,
  parseBirthDateParts,
  resolveOccurrenceDayForYear,
  updateBirthdayNotificationIds,
} from '../db/birthdaysRepo';

export const NOTIFICATION_CHANNELS = {
  calendar: 'myspace_calendar',
  notes: 'myspace_notes',
  checklists: 'myspace_checklists',
  journal: 'myspace_journal',
  custom: 'myspace_custom',
  birthdays: 'myspace_birthdays',
} as const;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function configureNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Promise.all([
    Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.calendar, {
      name: 'Calendar Events & Reminders',
      importance: Notifications.AndroidImportance.HIGH,
    }),
    Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.notes, {
      name: 'Note Reminders',
      importance: Notifications.AndroidImportance.DEFAULT,
    }),
    Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.checklists, {
      name: 'Checklists & Tasks',
      importance: Notifications.AndroidImportance.DEFAULT,
    }),
    Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.journal, {
      name: 'Journal & Gratitude',
      importance: Notifications.AndroidImportance.DEFAULT,
    }),
    Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.custom, {
      name: 'Custom Reminders',
      importance: Notifications.AndroidImportance.DEFAULT,
    }),
    Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.birthdays, {
      name: 'Birthday Reminders',
      importance: Notifications.AndroidImportance.HIGH,
    }),
  ]);
}

export async function ensureNotificationPermission(): Promise<boolean> {
  try {
    const existing = await Notifications.getPermissionsAsync();
    if (existing.granted) {
      await configureNotificationChannels();
      return true;
    }
    const req = await Notifications.requestPermissionsAsync();
    if (req.granted) {
      await configureNotificationChannels();
    }
    return req.granted;
  } catch {
    return false;
  }
}

export async function getNotificationPermissionInfo(): Promise<{
  granted: boolean;
  canAskAgain: boolean;
}> {
  try {
    const p = await Notifications.getPermissionsAsync();
    return {
      granted: Boolean(p.granted),
      canAskAgain: p.canAskAgain ?? true,
    };
  } catch {
    return { granted: false, canAskAgain: false };
  }
}

export async function cancelScheduledReminder(notificationId: string | null | undefined): Promise<void> {
  if (!notificationId) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(notificationId);
  } catch {
    // Ignore if already delivered or expired
  }
}

export async function cancelScheduledReminders(
  ids: Array<string | null | undefined> | undefined,
): Promise<void> {
  if (!ids || ids.length === 0) return;
  await Promise.all(ids.filter(Boolean).map((id) => cancelScheduledReminder(id)));
}

function buildTriggerForEvent(
  event: CalendarEvent,
  triggerDate: Date,
  channelId: string,
): Notifications.NotificationTriggerInput {
  const hour = triggerDate.getHours();
  const minute = triggerDate.getMinutes();
  const interval = event.recurrenceInterval ?? 1;
  const weekdays = event.recurrenceWeekdays ?? [];

  if (interval > 1 || (event.recurrence === 'weekly' && weekdays.length > 1)) {
    return {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      channelId,
      date: triggerDate,
    };
  }

  switch (event.recurrence) {
    case 'daily':
      return {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        channelId,
        hour,
        minute,
      };
    case 'weekly': {
      const targetDay = weekdays.length === 1 ? weekdays[0] : triggerDate.getDay();
      return {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        channelId,
        weekday: targetDay + 1, // 1=Sunday .. 7=Saturday
        hour,
        minute,
      };
    }
    case 'monthly':
      return {
        type: Notifications.SchedulableTriggerInputTypes.MONTHLY,
        channelId,
        day: triggerDate.getDate(),
        hour,
        minute,
      };
    case 'yearly':
      return {
        type: Notifications.SchedulableTriggerInputTypes.YEARLY,
        channelId,
        day: triggerDate.getDate(),
        month: triggerDate.getMonth(),
        hour,
        minute,
      };
    case 'none':
    default:
      return {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        channelId,
        date: triggerDate,
      };
  }
}

function formatOffsetLabel(offsetMin: number): string {
  if (offsetMin === 0) return 'Starting now';
  if (offsetMin >= 10080 && offsetMin % 10080 === 0) {
    const weeks = Math.round(offsetMin / 10080);
    return weeks === 1 ? 'In 1 week' : `In ${weeks} weeks`;
  }
  if (offsetMin >= 1440) {
    const days = Math.round(offsetMin / 1440);
    return days === 1 ? 'In 1 day' : `In ${days} days`;
  }
  if (offsetMin >= 60) {
    const hrs = Math.round(offsetMin / 60);
    return hrs === 1 ? 'In 1 hour' : `In ${hrs} hrs`;
  }
  return `In ${offsetMin} min`;
}

export async function scheduleEventReminders(
  event: CalendarEvent,
  protectedPreview: boolean,
  prefs?: NotificationCategoryPrefs,
): Promise<string[]> {
  await cancelScheduledReminders([
    event.notificationId,
    ...(event.notificationIds ?? []),
  ]);

  if (prefs && !prefs.calendar) {
    return [];
  }
  if (event.completedAt) {
    return [];
  }

  const offsets =
    event.reminderOffsets && event.reminderOffsets.length > 0
      ? event.reminderOffsets
      : event.reminderMinutesBefore !== null && event.reminderMinutesBefore !== undefined
      ? [event.reminderMinutesBefore]
      : [];

  if (offsets.length === 0) return [];

  const granted = await ensureNotificationPermission();
  if (!granted) return [];

  const baseDate = parseDateISO(event.dateISO);
  if (!event.isAllDay && event.timeStart) {
    const [hh, mm] = event.timeStart.split(':').map(Number);
    baseDate.setHours(Number.isFinite(hh) ? hh : 9, Number.isFinite(mm) ? mm : 0, 0, 0);
  } else {
    baseDate.setHours(9, 0, 0, 0);
  }

  if (event.recurrenceEndISO) {
    const endDate = parseDateISO(event.recurrenceEndISO);
    endDate.setHours(23, 59, 59, 999);
    if (Date.now() > endDate.getTime()) {
      return [];
    }
  }

  const scheduledIds: string[] = [];
  const seenOffsets = new Set<number>();

  for (const offsetMin of offsets) {
    if (seenOffsets.has(offsetMin)) continue;
    seenOffsets.add(offsetMin);

    let triggerDate = new Date(baseDate.getTime() - offsetMin * 60_000);
    if (triggerDate.getTime() <= Date.now() + 2000) {
      if (event.recurrence === 'none') continue;
      // Advance next concrete trigger if recurring with custom interval/DATE trigger
      const stepDays =
        event.recurrence === 'daily'
          ? Math.max(1, event.recurrenceInterval ?? 1)
          : event.recurrence === 'weekly'
          ? Math.max(1, event.recurrenceInterval ?? 1) * 7
          : event.recurrence === 'monthly'
          ? 30 * Math.max(1, event.recurrenceInterval ?? 1)
          : event.recurrence === 'yearly'
          ? 365 * Math.max(1, event.recurrenceInterval ?? 1)
          : Math.max(1, event.recurrenceInterval ?? 1);
      while (triggerDate.getTime() <= Date.now() + 2000) {
        triggerDate = new Date(triggerDate.getTime() + stepDays * 86_400_000);
      }
      if (event.recurrenceEndISO) {
        const endDate = parseDateISO(event.recurrenceEndISO);
        endDate.setHours(23, 59, 59, 999);
        if (triggerDate.getTime() > endDate.getTime()) continue;
      }
    }

    const offsetLabel = formatOffsetLabel(offsetMin);
    const timeDetail = event.isAllDay
      ? 'All day'
      : event.timeStart
      ? ` · ${event.timeStart}`
      : '';
    const locDetail = event.location ? ` · ${event.location}` : '';

    try {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: protectedPreview ? 'MySpace Reminder' : event.title,
          body: protectedPreview
            ? 'You have an upcoming scheduled event in MySpace.'
            : `${offsetLabel}${timeDetail}${locDetail}${
                event.description ? ` — ${event.description}` : ''
              }`,
          data: {
            kind: 'calendar',
            eventId: event.id,
            dateISO: event.dateISO,
            route: 'Calendar',
          },
        },
        trigger: buildTriggerForEvent(
          event,
          triggerDate,
          NOTIFICATION_CHANNELS.calendar,
        ),
      });
      scheduledIds.push(id);
    } catch {
      // Continue scheduling remaining offsets
    }
  }

  return scheduledIds;
}

export async function snoozeEventReminder(
  event: CalendarEvent,
  delayMinutes: number,
  protectedPreview: boolean,
  prefs?: NotificationCategoryPrefs,
): Promise<string | null> {
  if (prefs && !prefs.calendar) return null;
  const granted = await ensureNotificationPermission();
  if (!granted) return null;
  const triggerAt = new Date(Date.now() + Math.max(1, delayMinutes) * 60_000);
  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: protectedPreview ? 'MySpace Snoozed Reminder' : `Snoozed: ${event.title}`,
        body: protectedPreview
          ? 'Tap to open your reminder in MySpace.'
          : event.description || 'Tap to view event details.',
        data: {
          kind: 'calendar',
          eventId: event.id,
          dateISO: event.dateISO,
          route: 'Calendar',
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        channelId: NOTIFICATION_CHANNELS.calendar,
        date: triggerAt,
      },
    });
  } catch {
    return null;
  }
}

/**
 * Backward-compatible single-ID wrapper for callers expecting string | null.
 */
export async function scheduleEventReminder(
  event: CalendarEvent,
  protectedPreview: boolean,
): Promise<string | null> {
  const settings = await loadAppSettings();
  const ids = await scheduleEventReminders(
    event,
    protectedPreview,
    settings.notificationPrefs,
  );
  return ids[0] ?? null;
}

export async function scheduleNoteReminder(params: {
  noteId: string;
  title: string;
  triggerAtMs: number;
  protectedPreview: boolean;
  isLocked?: boolean;
  existingNotificationId?: string | null;
  prefs?: NotificationCategoryPrefs;
}): Promise<string | null> {
  await cancelScheduledReminder(params.existingNotificationId);
  if (params.prefs && !params.prefs.notes) return null;
  if (params.triggerAtMs <= Date.now() + 2000) return null;

  const granted = await ensureNotificationPermission();
  if (!granted) return null;

  const hideTitle = params.protectedPreview || params.isLocked;
  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: hideTitle ? 'MySpace Note Reminder' : params.title || 'Note Reminder',
        body: hideTitle
          ? 'Tap to open your private note in MySpace.'
          : 'Tap to review this note in MySpace.',
        data: {
          kind: 'note',
          noteId: params.noteId,
          route: 'NoteEditor',
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        channelId: NOTIFICATION_CHANNELS.notes,
        date: new Date(params.triggerAtMs),
      },
    });
  } catch {
    return null;
  }
}

export async function scheduleChecklistReminder(params: {
  item: ChecklistItem;
  listTitle: string;
  protectedPreview: boolean;
  prefs?: NotificationCategoryPrefs;
}): Promise<string | null> {
  await cancelScheduledReminder(params.item.notificationId);
  if (params.prefs && !params.prefs.checklists) return null;
  if (params.item.completed || !params.item.reminderAt) return null;
  if (params.item.reminderAt <= Date.now() + 2000) return null;

  const granted = await ensureNotificationPermission();
  if (!granted) return null;

  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: params.protectedPreview
          ? 'MySpace Task Reminder'
          : `${params.item.text}`,
        body: params.protectedPreview
          ? 'You have a checklist task due.'
          : `Checklist: ${params.listTitle}`,
        data: {
          kind: 'checklist',
          listId: params.item.listId,
          itemId: params.item.id,
          route: 'Checklists',
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        channelId: NOTIFICATION_CHANNELS.checklists,
        date: new Date(params.item.reminderAt),
      },
    });
  } catch {
    return null;
  }
}

export async function scheduleJournalDailyReminder(params: {
  enabled: boolean;
  hour?: number;
  minute?: number;
  protectedPreview: boolean;
}): Promise<string | null> {
  const existing = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  for (const item of existing) {
    if (item.content?.data?.kind === 'journal_daily') {
      await cancelScheduledReminder(item.identifier);
    }
  }
  if (!params.enabled) return null;

  const granted = await ensureNotificationPermission();
  if (!granted) return null;

  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: 'MySpace Journal',
        body: params.protectedPreview
          ? 'Take a quiet moment for yourself in MySpace.'
          : 'Pause for a moment to jot down today’s reflection & gratitude.',
        data: {
          kind: 'journal_daily',
          route: 'JournalMemories',
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        channelId: NOTIFICATION_CHANNELS.journal,
        hour: params.hour ?? 20,
        minute: params.minute ?? 30,
      },
    });
  } catch {
    return null;
  }
}

export async function scheduleCustomReminder(params: {
  title: string;
  body: string;
  triggerAtMs: number;
  protectedPreview: boolean;
}): Promise<string | null> {
  if (params.triggerAtMs <= Date.now() + 2000) return null;
  const granted = await ensureNotificationPermission();
  if (!granted) return null;

  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: params.protectedPreview ? 'MySpace Reminder' : params.title.trim() || 'MySpace Reminder',
        body: params.protectedPreview ? 'Scheduled personal reminder.' : params.body.trim(),
        data: { kind: 'custom', route: 'Home' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        channelId: NOTIFICATION_CHANNELS.custom,
        date: new Date(params.triggerAtMs),
      },
    });
  } catch {
    return null;
  }
}

export async function scheduleBirthdayNotifications(
  birthday: BirthdayRecord,
  protectedPreview: boolean,
  prefs?: NotificationCategoryPrefs,
): Promise<string[]> {
  await cancelScheduledReminders(birthday.notificationIds);
  if (prefs && prefs.birthdays === false) return [];
  const offsets = birthday.reminderOffsets ?? [];
  if (offsets.length === 0) return [];

  const granted = await ensureNotificationPermission();
  if (!granted) return [];

  const { month, day } = parseBirthDateParts(birthday.birthDateISO);
  const nextOcc = getNextBirthdayOccurrence(birthday.birthDateISO);
  const [occYear] = nextOcc.occurrenceISO.split('-').map(Number);
  const occDay = resolveOccurrenceDayForYear(month, day, occYear);
  const occDate = new Date(occYear, month - 1, occDay, 9, 0, 0, 0);

  const scheduledIds: string[] = [];
  const seen = new Set<number>();

  for (const offsetMin of offsets) {
    if (seen.has(offsetMin)) continue;
    seen.add(offsetMin);

    let triggerDate = new Date(occDate.getTime() - offsetMin * 60_000);
    if (triggerDate.getTime() <= Date.now() + 2000) {
      const nextYr = occYear + 1;
      const nextYrDay = resolveOccurrenceDayForYear(month, day, nextYr);
      triggerDate = new Date(new Date(nextYr, month - 1, nextYrDay, 9, 0, 0, 0).getTime() - offsetMin * 60_000);
    }

    const person = birthday.personName.trim() || 'Your friend';
    const isSameDay = offsetMin === 0;
    const isTomorrow = offsetMin === 1440;
    const isWeek = offsetMin >= 10080;

    const title = protectedPreview
      ? isSameDay
        ? 'Birthday Today'
        : 'Upcoming Birthday'
      : isSameDay
        ? "Today's Birthday"
        : isTomorrow
          ? 'Birthday Tomorrow'
          : isWeek
            ? 'Birthday Next Week'
            : 'Birthday Reminder';

    const body = protectedPreview
      ? 'Tap to view upcoming birthday celebration details in MySpace.'
      : isSameDay
        ? `It's ${person}'s birthday today. Don't forget to wish them!`
        : isTomorrow
          ? `${person}'s birthday is tomorrow. Prepare your wishes!`
          : isWeek
            ? `${person}'s birthday is in 1 week.`
            : `${person}'s birthday is coming up soon.`;

    try {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          data: {
            kind: 'birthday',
            birthdayId: birthday.id,
            dateISO: nextOcc.occurrenceISO,
            route: 'Birthdays',
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.YEARLY,
          channelId: NOTIFICATION_CHANNELS.birthdays,
          day: triggerDate.getDate(),
          month: triggerDate.getMonth(),
          hour: 9,
          minute: 0,
        },
      });
      scheduledIds.push(id);
    } catch {
      // Continue scheduling remaining offsets
    }
  }

  return scheduledIds;
}

/**
 * Reconciles pending reminders on app startup / device reboot so modified or missing
 * scheduled triggers are restored cleanly without creating duplicates.
 */
export async function reconcileAllNotifications(): Promise<void> {
  try {
    const perms = await Notifications.getPermissionsAsync();
    if (!perms.granted) return;
    await configureNotificationChannels();

    const [settings, events, notes, lists, birthdays, scheduled] = await Promise.all([
      loadAppSettings(),
      listAllCalendarEvents(),
      queryNoteListItems({ smartView: 'all', limit: 300 }),
      listChecklists(),
      listBirthdays(),
      Notifications.getAllScheduledNotificationsAsync(),
    ]);

    const activeIds = new Set(scheduled.map((s) => s.identifier));
    const prefs = settings.notificationPrefs;

    // 1. Reconcile calendar events
    for (const ev of events) {
      if (ev.completedAt) continue;
      const existingIds = ev.notificationIds ?? (ev.notificationId ? [ev.notificationId] : []);
      const offsets = ev.reminderOffsets ?? (ev.reminderMinutesBefore !== null ? [ev.reminderMinutesBefore] : []);
      if (offsets.length === 0) continue;

      const missingOnOS =
        existingIds.length === 0 || existingIds.some((id) => !activeIds.has(id));
      if (missingOnOS) {
        const nextIds = await scheduleEventReminders(
          ev,
          settings.protectedNotificationPreviews,
          prefs,
        );
        if (nextIds.length > 0) {
          await upsertCalendarEvent({
            ...ev,
            notificationId: nextIds[0],
            notificationIds: nextIds,
          });
        }
      }
    }

    // 2. Reconcile note reminders
    for (const n of notes) {
      if (n.reminderAt && n.reminderAt > Date.now() + 5000) {
        if (!n.notificationId || !activeIds.has(n.notificationId)) {
          const id = await scheduleNoteReminder({
            noteId: n.id,
            title: n.title,
            triggerAtMs: n.reminderAt,
            protectedPreview: settings.protectedNotificationPreviews,
            isLocked: n.isLocked,
            existingNotificationId: n.notificationId,
            prefs,
          });
          if (id) {
            await updateNoteReminder(n.id, n.reminderAt, id);
          }
        }
      }
    }

    // 3. Reconcile checklist reminders (check & log cleanly without duplicates)
    for (const cl of lists) {
      for (const item of cl.items) {
        if (!item.completed && item.reminderAt && item.reminderAt > Date.now() + 5000) {
          if (!item.notificationId || !activeIds.has(item.notificationId)) {
            await scheduleChecklistReminder({
              item,
              listTitle: cl.title,
              protectedPreview: settings.protectedNotificationPreviews,
              prefs,
            });
          }
        }
      }
    }

    // 4. Reconcile annual birthday reminders
    for (const b of birthdays) {
      if (!b.reminderOffsets || b.reminderOffsets.length === 0) continue;
      const missingOnOS =
        !b.notificationIds ||
        b.notificationIds.length === 0 ||
        b.notificationIds.some((id) => !activeIds.has(id));
      if (missingOnOS) {
        const nextIds = await scheduleBirthdayNotifications(
          b,
          settings.protectedNotificationPreviews,
          prefs,
        );
        if (nextIds.length > 0) {
          await updateBirthdayNotificationIds(b.id, nextIds);
        }
      }
    }
  } catch {
    // Never crash startup on notification reconciliation
  }
}
