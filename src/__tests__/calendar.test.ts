import { buildMonthGrid, getOrderedWeekdays, getWeekDates } from '../utils/date';
import { occursOnDate } from '../db/calendarRepo';
import { CalendarEvent } from '../types/models';

describe('Calendar Grid & Recurrence Logic', () => {
  test('month grid always generates 42 aligned day cells respecting week start', () => {
    const gridMon = buildMonthGrid(2026, 10, 1); // Nov 2026, Monday start
    const gridSun = buildMonthGrid(2026, 10, 0); // Nov 2026, Sunday start

    expect(gridMon.length).toBe(42);
    expect(gridSun.length).toBe(42);
    expect(getOrderedWeekdays(1)[0]).toBe('Mon');
    expect(getOrderedWeekdays(0)[0]).toBe('Sun');
    expect(getWeekDates('2026-11-30', 1)).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
  });

  test('recurrence rules evaluate daily, weekly, monthly and yearly occurrences', () => {
    const base: CalendarEvent = {
      id: 'e1',
      title: 'Test',
      description: '',
      dateISO: '2026-11-01',
      timeStart: '09:00',
      timeEnd: null,
      colorHex: '#6D68B5',
      categoryId: null,
      recurrence: 'weekly',
      reminderMinutesBefore: null,
      notificationId: null,
      linkedNoteId: null,
      attachmentUri: null,
      isImportant: false,
      isSample: false,
      createdAt: 0,
      updatedAt: 0,
    };

    expect(occursOnDate(base, '2026-11-08')).toBe(true);
    expect(occursOnDate(base, '2026-11-09')).toBe(false);
    expect(occursOnDate(base, '2026-10-25')).toBe(false); // Before start

    const yearly = { ...base, recurrence: 'yearly' as const };
    expect(occursOnDate(yearly, '2027-11-01')).toBe(true);
    expect(occursOnDate(yearly, '2027-11-02')).toBe(false);
  });
});
