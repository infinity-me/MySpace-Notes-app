import { getDatabase } from './database';
import {
  CalendarEvent,
  CalendarEventType,
  NoteListItem,
  PriorityLevel,
  RecurrenceRule,
} from '../types/models';
import { createId } from '../utils/id';
import { parseDateISO, toDateISO } from '../utils/date';
import { queryNoteListItems } from './notesRepo';
import { enqueueLocalSyncOp } from '../sync/mobileSyncStore';

interface EventRow {
  id: string;
  title: string;
  description: string;
  date_iso: string;
  time_start: string | null;
  time_end: string | null;
  event_type?: string | null;
  is_all_day?: number | null;
  location?: string | null;
  custom_icon?: string | null;
  priority?: string | null;
  color_hex: string;
  category_id: string | null;
  recurrence: string;
  recurrence_interval?: number | null;
  recurrence_weekdays_json?: string | null;
  recurrence_end_iso?: string | null;
  reminder_minutes: number | null;
  notification_id: string | null;
  reminder_offsets_json?: string | null;
  notification_ids_json?: string | null;
  linked_note_id: string | null;
  attachment_uri: string | null;
  completed_at?: number | null;
  snoozed_until?: number | null;
  is_important: number;
  is_sample: number;
  created_at: number;
  updated_at: number;
}

function parseJsonNumArray(raw: string | null | undefined, fallbackSingle: number | null): number[] {
  if (raw) {
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length > 0) {
        return arr.map(Number).filter((n) => Number.isFinite(n));
      }
    } catch {
      // Fallback below
    }
  }
  return fallbackSingle !== null && fallbackSingle !== undefined ? [fallbackSingle] : [];
}

function parseJsonStrArray(raw: string | null | undefined, fallbackSingle: string | null): string[] {
  if (raw) {
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length > 0) {
        return arr.map(String).filter(Boolean);
      }
    } catch {
      // Fallback below
    }
  }
  return fallbackSingle ? [fallbackSingle] : [];
}

function mapEventRow(r: EventRow): CalendarEvent {
  const reminderOffsets = parseJsonNumArray(r.reminder_offsets_json, r.reminder_minutes);
  const notificationIds = parseJsonStrArray(r.notification_ids_json, r.notification_id);
  const recurrenceWeekdays = parseJsonNumArray(r.recurrence_weekdays_json, null);
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    dateISO: r.date_iso,
    timeStart: r.time_start,
    timeEnd: r.time_end,
    eventType: (r.event_type as CalendarEventType) || 'general',
    isAllDay: Boolean(r.is_all_day),
    location: r.location ?? '',
    customIcon: r.custom_icon ?? null,
    priority: (r.priority as PriorityLevel) || 'medium',
    colorHex: r.color_hex,
    categoryId: r.category_id,
    recurrence: (r.recurrence as RecurrenceRule) || 'none',
    recurrenceInterval: Math.max(1, r.recurrence_interval ?? 1),
    recurrenceWeekdays,
    recurrenceEndISO: r.recurrence_end_iso ?? null,
    reminderMinutesBefore:
      reminderOffsets.length > 0 ? reminderOffsets[0] : r.reminder_minutes,
    notificationId: notificationIds.length > 0 ? notificationIds[0] : r.notification_id,
    reminderOffsets,
    notificationIds,
    linkedNoteId: r.linked_note_id,
    attachmentUri: r.attachment_uri,
    completedAt: r.completed_at ?? null,
    snoozedUntil: r.snoozed_until ?? null,
    isImportant: Boolean(r.is_important),
    isSample: Boolean(r.is_sample),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listAllCalendarEvents(): Promise<CalendarEvent[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<EventRow>(
    'SELECT * FROM calendar_events ORDER BY date_iso ASC, COALESCE(time_start, "23:59") ASC',
  );
  return rows.map(mapEventRow);
}

export function occursOnDate(event: CalendarEvent, targetDateISO: string): boolean {
  if (event.dateISO === targetDateISO) return true;
  if (event.recurrence === 'none' || targetDateISO < event.dateISO) return false;
  if (event.recurrenceEndISO && targetDateISO > event.recurrenceEndISO) return false;

  const start = parseDateISO(event.dateISO);
  const target = parseDateISO(targetDateISO);
  const interval = Math.max(1, event.recurrenceInterval ?? 1);
  const dayDiff = Math.round(
    (Date.UTC(target.getFullYear(), target.getMonth(), target.getDate()) -
      Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) /
      86_400_000,
  );
  if (dayDiff < 0) return false;

  switch (event.recurrence) {
    case 'daily':
      return dayDiff % interval === 0;
    case 'weekly': {
      const weeksDiff = Math.floor(dayDiff / 7);
      if (weeksDiff % interval !== 0 && !(event.recurrenceWeekdays && event.recurrenceWeekdays.length > 0 && weeksDiff === 0)) {
        return false;
      }
      if (event.recurrenceWeekdays && event.recurrenceWeekdays.length > 0) {
        return event.recurrenceWeekdays.includes(target.getDay());
      }
      return start.getDay() === target.getDay();
    }
    case 'monthly': {
      const monthsDiff =
        (target.getFullYear() - start.getFullYear()) * 12 +
        (target.getMonth() - start.getMonth());
      return monthsDiff >= 0 && monthsDiff % interval === 0 && start.getDate() === target.getDate();
    }
    case 'yearly': {
      const yearsDiff = target.getFullYear() - start.getFullYear();
      return (
        yearsDiff >= 0 &&
        yearsDiff % interval === 0 &&
        start.getMonth() === target.getMonth() &&
        start.getDate() === target.getDate()
      );
    }
    default:
      return false;
  }
}

export async function getEventsForDate(dateISO: string): Promise<CalendarEvent[]> {
  const all = await listAllCalendarEvents();
  return all.filter((e) => occursOnDate(e, dateISO));
}

export async function getUpcomingEvents(daysAhead = 14, limit = 8): Promise<
  Array<CalendarEvent & { occurrenceDateISO: string }>
> {
  const all = await listAllCalendarEvents();
  const today = new Date();
  const out: Array<CalendarEvent & { occurrenceDateISO: string }> = [];
  for (let offset = 0; offset <= daysAhead; offset++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const iso = toDateISO(d);
    for (const ev of all) {
      if (occursOnDate(ev, iso)) {
        out.push({ ...ev, occurrenceDateISO: iso });
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}

export async function upsertCalendarEvent(
  input: Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
): Promise<CalendarEvent> {
  const db = await getDatabase();
  const now = Date.now();
  const id = input.id ?? createId('evt');
  const existing = await db.getFirstAsync<{ created_at: number }>(
    'SELECT created_at FROM calendar_events WHERE id = ?',
    id,
  );
  const effectiveOffsets =
    input.reminderOffsets && input.reminderOffsets.length > 0
      ? input.reminderOffsets
      : input.reminderMinutesBefore !== null && input.reminderMinutesBefore !== undefined
      ? [input.reminderMinutesBefore]
      : [];
  const effectiveNotifIds =
    input.notificationIds && input.notificationIds.length > 0
      ? input.notificationIds
      : input.notificationId
      ? [input.notificationId]
      : [];

  const effectiveWeekdays = input.recurrenceWeekdays ?? [];

  const record: CalendarEvent = {
    ...input,
    id,
    eventType: input.eventType ?? 'general',
    isAllDay: Boolean(input.isAllDay),
    location: input.location ?? '',
    customIcon: input.customIcon ?? null,
    priority: input.priority ?? 'medium',
    recurrenceInterval: Math.max(1, input.recurrenceInterval ?? 1),
    recurrenceWeekdays: effectiveWeekdays,
    recurrenceEndISO: input.recurrenceEndISO ?? null,
    completedAt: input.completedAt ?? null,
    snoozedUntil: input.snoozedUntil ?? null,
    reminderMinutesBefore: effectiveOffsets.length > 0 ? effectiveOffsets[0] : null,
    notificationId: effectiveNotifIds.length > 0 ? effectiveNotifIds[0] : null,
    reminderOffsets: effectiveOffsets,
    notificationIds: effectiveNotifIds,
    createdAt: existing?.created_at ?? now,
    updatedAt: now,
  };
  await db.runAsync(
    `INSERT OR REPLACE INTO calendar_events (
      id, title, description, date_iso, time_start, time_end,
      event_type, is_all_day, location, custom_icon, priority,
      color_hex, category_id, recurrence, recurrence_interval, recurrence_weekdays_json, recurrence_end_iso,
      reminder_minutes, notification_id, reminder_offsets_json, notification_ids_json,
      linked_note_id, attachment_uri, completed_at, snoozed_until,
      is_important, is_sample, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    record.id,
    record.title.trim(),
    record.description,
    record.dateISO,
    record.timeStart,
    record.timeEnd,
    record.eventType ?? 'general',
    record.isAllDay ? 1 : 0,
    record.location ?? '',
    record.customIcon ?? null,
    record.priority ?? 'medium',
    record.colorHex,
    record.categoryId,
    record.recurrence,
    record.recurrenceInterval ?? 1,
    JSON.stringify(effectiveWeekdays),
    record.recurrenceEndISO ?? null,
    record.reminderMinutesBefore,
    record.notificationId,
    JSON.stringify(effectiveOffsets),
    JSON.stringify(effectiveNotifIds),
    record.linkedNoteId,
    record.attachmentUri,
    record.completedAt ?? null,
    record.snoozedUntil ?? null,
    record.isImportant ? 1 : 0,
    record.isSample ? 1 : 0,
    record.createdAt,
    record.updatedAt,
  );
  enqueueLocalSyncOp('calendar_event', record.id, 'upsert', record as unknown as Record<string, unknown>);
  return record;
}

export async function deleteCalendarEvent(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM calendar_events WHERE id = ?', id);
  enqueueLocalSyncOp('calendar_event', id, 'delete', { id });
}

export async function markCalendarEventCompleted(
  id: string,
  completed: boolean,
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'UPDATE calendar_events SET completed_at = ?, updated_at = ? WHERE id = ?',
    completed ? Date.now() : null,
    Date.now(),
    id,
  );
}

export async function rescheduleCalendarEvent(
  id: string,
  newDateISO: string,
  newTimeStart?: string | null,
): Promise<void> {
  const db = await getDatabase();
  if (newTimeStart !== undefined) {
    await db.runAsync(
      'UPDATE calendar_events SET date_iso = ?, time_start = ?, updated_at = ? WHERE id = ?',
      newDateISO,
      newTimeStart,
      Date.now(),
      id,
    );
  } else {
    await db.runAsync(
      'UPDATE calendar_events SET date_iso = ?, updated_at = ? WHERE id = ?',
      newDateISO,
      Date.now(),
      id,
    );
  }
}

export async function duplicateCalendarEvent(id: string): Promise<CalendarEvent | null> {
  const all = await listAllCalendarEvents();
  const src = all.find((e) => e.id === id);
  if (!src) return null;
  const { id: _old, createdAt: _c, updatedAt: _u, notificationId: _n, notificationIds: _ns, ...rest } = src;
  return upsertCalendarEvent({
    ...rest,
    title: `${src.title} (Copy)`,
    notificationId: null,
    notificationIds: [],
  });
}

export function computeDaysUntilNextOccurrence(
  event: CalendarEvent,
  fromISO: string = toDateISO(new Date()),
): number | null {
  for (let offset = 0; offset <= 366; offset++) {
    const base = parseDateISO(fromISO);
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
    const iso = toDateISO(d);
    if (occursOnDate(event, iso)) return offset;
  }
  return null;
}

export async function getMemoriesFromPreviousYears(
  dateISO: string,
): Promise<NoteListItem[]> {
  // Match notes/memories/journals whose eventDate OR created_at shares MM-DD in a strictly earlier year
  const [, mm, dd] = dateISO.split('-');
  const currentYear = Number(dateISO.slice(0, 4));
  const memories = await queryNoteListItems({ smartView: 'all', limit: 300 });
  return memories.filter((n) => {
    if (n.isLocked || n.isHidden) return false;
    const dStr = n.eventDate ?? toDateISO(new Date(n.createdAt));
    const y = Number(dStr.slice(0, 4));
    return y < currentYear && dStr.slice(5) === `${mm}-${dd}`;
  });
}
