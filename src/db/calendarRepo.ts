import { getDatabase } from './database';
import { CalendarEvent, NoteListItem, RecurrenceRule } from '../types/models';
import { createId } from '../utils/id';
import { parseDateISO, toDateISO } from '../utils/date';
import { queryNoteListItems } from './notesRepo';

interface EventRow {
  id: string;
  title: string;
  description: string;
  date_iso: string;
  time_start: string | null;
  time_end: string | null;
  color_hex: string;
  category_id: string | null;
  recurrence: string;
  reminder_minutes: number | null;
  notification_id: string | null;
  reminder_offsets_json?: string | null;
  notification_ids_json?: string | null;
  linked_note_id: string | null;
  attachment_uri: string | null;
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
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    dateISO: r.date_iso,
    timeStart: r.time_start,
    timeEnd: r.time_end,
    colorHex: r.color_hex,
    categoryId: r.category_id,
    recurrence: (r.recurrence as RecurrenceRule) || 'none',
    reminderMinutesBefore:
      reminderOffsets.length > 0 ? reminderOffsets[0] : r.reminder_minutes,
    notificationId: notificationIds.length > 0 ? notificationIds[0] : r.notification_id,
    reminderOffsets,
    notificationIds,
    linkedNoteId: r.linked_note_id,
    attachmentUri: r.attachment_uri,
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
  const start = parseDateISO(event.dateISO);
  const target = parseDateISO(targetDateISO);
  switch (event.recurrence) {
    case 'daily':
      return true;
    case 'weekly':
      return start.getDay() === target.getDay();
    case 'monthly':
      return start.getDate() === target.getDate();
    case 'yearly':
      return (
        start.getMonth() === target.getMonth() &&
        start.getDate() === target.getDate()
      );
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

  const record: CalendarEvent = {
    ...input,
    id,
    reminderMinutesBefore: effectiveOffsets.length > 0 ? effectiveOffsets[0] : null,
    notificationId: effectiveNotifIds.length > 0 ? effectiveNotifIds[0] : null,
    reminderOffsets: effectiveOffsets,
    notificationIds: effectiveNotifIds,
    createdAt: existing?.created_at ?? now,
    updatedAt: now,
  };
  await db.runAsync(
    `INSERT OR REPLACE INTO calendar_events (
      id, title, description, date_iso, time_start, time_end, color_hex, category_id,
      recurrence, reminder_minutes, notification_id, reminder_offsets_json, notification_ids_json,
      linked_note_id, attachment_uri, is_important, is_sample, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    record.id,
    record.title.trim(),
    record.description,
    record.dateISO,
    record.timeStart,
    record.timeEnd,
    record.colorHex,
    record.categoryId,
    record.recurrence,
    record.reminderMinutesBefore,
    record.notificationId,
    JSON.stringify(effectiveOffsets),
    JSON.stringify(effectiveNotifIds),
    record.linkedNoteId,
    record.attachmentUri,
    record.isImportant ? 1 : 0,
    record.isSample ? 1 : 0,
    record.createdAt,
    record.updatedAt,
  );
  return record;
}

export async function deleteCalendarEvent(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM calendar_events WHERE id = ?', id);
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
