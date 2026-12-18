import { getDatabase } from './database';
import { BirthdayRecord } from '../types/models';
import { createId } from '../utils/id';
import { toDateISO } from '../utils/date';
import { enqueueLocalSyncOp } from '../sync/mobileSyncStore';

interface BirthdayRow {
  id: string;
  person_name: string;
  birth_date_iso: string;
  relationship: string;
  photo_uri: string | null;
  note: string;
  reminder_offsets_json: string;
  notification_ids_json: string;
  created_at: number;
  updated_at: number;
}

function parseNumArray(json: string, fallback: number[]): number[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed)
      ? parsed.map((n) => Number(n)).filter((n) => Number.isFinite(n))
      : fallback;
  } catch {
    return fallback;
  }
}

function parseStrArray(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function mapRow(r: BirthdayRow): BirthdayRecord {
  return {
    id: r.id,
    personName: r.person_name,
    birthDateISO: r.birth_date_iso,
    relationship: r.relationship ?? '',
    photoUri: r.photo_uri ?? null,
    note: r.note ?? '',
    reminderOffsets: parseNumArray(r.reminder_offsets_json, [0]),
    notificationIds: parseStrArray(r.notification_ids_json),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function parseBirthDateParts(birthDateISO: string): {
  year: number | null;
  month: number;
  day: number;
} {
  const parts = birthDateISO.split('-').map((p) => Number(p));
  const rawYear = parts[0] && parts[0] >= 1900 ? parts[0] : null;
  const month = Math.min(12, Math.max(1, parts[1] || 1));
  const day = Math.min(31, Math.max(1, parts[2] || 1));
  return { year: rawYear, month, day };
}

export function resolveOccurrenceDayForYear(month: number, day: number, year: number): number {
  if (month === 2 && day === 29 && !isLeapYear(year)) {
    return 28;
  }
  return day;
}

export function toIsoYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function birthdayOccursOnDate(birthDateISO: string, targetDateISO: string): boolean {
  const [ty, tm, td] = targetDateISO.split('-').map(Number);
  if (!ty || !tm || !td) return false;
  const { month, day } = parseBirthDateParts(birthDateISO);
  const resolvedDay = resolveOccurrenceDayForYear(month, day, ty);
  return tm === month && td === resolvedDay;
}

export interface BirthdayOccurrenceInfo {
  occurrenceISO: string;
  daysUntil: number;
  turningAge: number | null;
  isToday: boolean;
}

export function getNextBirthdayOccurrence(
  birthDateISO: string,
  fromDateISO = toDateISO(new Date()),
): BirthdayOccurrenceInfo {
  const { year: birthYear, month, day } = parseBirthDateParts(birthDateISO);
  const [fy, fm, fd] = fromDateISO.split('-').map(Number);
  const baseDate = new Date(fy, fm - 1, fd, 0, 0, 0, 0);

  const dayThisYear = resolveOccurrenceDayForYear(month, day, fy);
  let targetDate = new Date(fy, month - 1, dayThisYear, 0, 0, 0, 0);
  if (targetDate.getTime() < baseDate.getTime()) {
    const nextYear = fy + 1;
    const dayNextYear = resolveOccurrenceDayForYear(month, day, nextYear);
    targetDate = new Date(nextYear, month - 1, dayNextYear, 0, 0, 0, 0);
  }

  const diffDays = Math.round((targetDate.getTime() - baseDate.getTime()) / 86_400_000);
  const occYear = targetDate.getFullYear();
  const turningAge = birthYear ? Math.max(0, occYear - birthYear) : null;
  return {
    occurrenceISO: toIsoYmd(occYear, targetDate.getMonth() + 1, targetDate.getDate()),
    daysUntil: diffDays,
    turningAge,
    isToday: diffDays === 0,
  };
}

export interface BirthdayWithOccurrence {
  record: BirthdayRecord;
  occurrence: BirthdayOccurrenceInfo;
}

export interface GroupedBirthdays {
  today: BirthdayWithOccurrence[];
  thisWeek: BirthdayWithOccurrence[];
  thisMonth: BirthdayWithOccurrence[];
  upcoming: BirthdayWithOccurrence[];
  all: BirthdayWithOccurrence[];
}

export function groupBirthdaysByWindow(
  records: BirthdayRecord[],
  fromDateISO = toDateISO(new Date()),
): GroupedBirthdays {
  const enriched: BirthdayWithOccurrence[] = records
    .map((record) => ({
      record,
      occurrence: getNextBirthdayOccurrence(record.birthDateISO, fromDateISO),
    }))
    .sort((a, b) => {
      if (a.occurrence.daysUntil !== b.occurrence.daysUntil) {
        return a.occurrence.daysUntil - b.occurrence.daysUntil;
      }
      return a.record.personName.localeCompare(b.record.personName);
    });

  const [, currentMonth] = fromDateISO.split('-').map(Number);

  const today = enriched.filter((b) => b.occurrence.daysUntil === 0);
  const thisWeek = enriched.filter(
    (b) => b.occurrence.daysUntil > 0 && b.occurrence.daysUntil <= 7,
  );
  const thisMonth = enriched.filter((b) => {
    if (b.occurrence.daysUntil <= 7) return false;
    const occMonth = Number(b.occurrence.occurrenceISO.split('-')[1]);
    return occMonth === currentMonth && b.occurrence.daysUntil <= 31;
  });
  const upcoming = enriched.filter((b) => b.occurrence.daysUntil > 0);

  return { today, thisWeek, thisMonth, upcoming, all: enriched };
}

export async function listBirthdays(search?: string): Promise<BirthdayRecord[]> {
  const db = await getDatabase();
  const q = search?.trim();
  const rows = q
    ? await db.getAllAsync<BirthdayRow>(
        'SELECT * FROM birthdays WHERE LOWER(person_name) LIKE LOWER(?) OR LOWER(relationship) LIKE LOWER(?) OR LOWER(note) LIKE LOWER(?) ORDER BY person_name ASC',
        `%${q}%`,
        `%${q}%`,
        `%${q}%`,
      )
    : await db.getAllAsync<BirthdayRow>('SELECT * FROM birthdays ORDER BY person_name ASC');
  return rows.map(mapRow);
}

export async function getBirthdayById(id: string): Promise<BirthdayRecord | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<BirthdayRow>('SELECT * FROM birthdays WHERE id = ?', id);
  return row ? mapRow(row) : null;
}

export async function saveBirthday(input: {
  id?: string;
  personName: string;
  birthDateISO: string;
  relationship?: string;
  photoUri?: string | null;
  note?: string;
  reminderOffsets?: number[];
  notificationIds?: string[];
}): Promise<BirthdayRecord> {
  const db = await getDatabase();
  const now = Date.now();
  const id = input.id ?? createId('bday');
  const existing = input.id ? await getBirthdayById(input.id) : null;
  const record: BirthdayRecord = {
    id,
    personName: input.personName.trim(),
    birthDateISO: input.birthDateISO.trim(),
    relationship: (input.relationship ?? '').trim(),
    photoUri: input.photoUri ?? null,
    note: (input.note ?? '').trim(),
    reminderOffsets: input.reminderOffsets ?? existing?.reminderOffsets ?? [0],
    notificationIds: input.notificationIds ?? existing?.notificationIds ?? [],
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  await db.runAsync(
    `INSERT OR REPLACE INTO birthdays (
      id, person_name, birth_date_iso, relationship, photo_uri, note,
      reminder_offsets_json, notification_ids_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    record.id,
    record.personName,
    record.birthDateISO,
    record.relationship,
    record.photoUri,
    record.note,
    JSON.stringify(record.reminderOffsets),
    JSON.stringify(record.notificationIds),
    record.createdAt,
    record.updatedAt,
  );
  enqueueLocalSyncOp('birthday', record.id, 'upsert', record as unknown as Record<string, unknown>);
  return record;
}

export async function updateBirthdayNotificationIds(
  id: string,
  notificationIds: string[],
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'UPDATE birthdays SET notification_ids_json = ? WHERE id = ?',
    JSON.stringify(notificationIds),
    id,
  );
}

export async function deleteBirthday(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM birthdays WHERE id = ?', id);
  enqueueLocalSyncOp('birthday', id, 'delete', { id });
}
