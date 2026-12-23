import React, { useMemo, useState } from 'react';
import {
  Bell,
  Cake,
  Calendar as CalIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Gift,
  MapPin,
  Maximize2,
  Minimize2,
  Plus,
  Repeat,
  Search,
  Trash2,
} from 'lucide-react';
import { BirthdayRecord, CalendarEvent, ChecklistList, PriorityLevel } from '@shared/types/models';
import {
  deleteDesktopBirthday,
  deleteDesktopEvent,
  DesktopNoteRow,
  newId,
  saveDesktopBirthday,
  saveDesktopEvent,
} from '../desktopRepo';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const EVENT_COLORS = ['#B57424', '#3E8473', '#6D68B5', '#C25464', '#3F6EA6'];

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function eventOccursOnDate(ev: CalendarEvent, dateISO: string): boolean {
  if (ev.dateISO === dateISO) return true;
  if (ev.dateISO > dateISO) return false;
  if (ev.recurrence === 'daily') return true;
  if (ev.recurrence === 'weekly') {
    const a = new Date(`${ev.dateISO}T00:00:00`).getDay();
    const b = new Date(`${dateISO}T00:00:00`).getDay();
    return a === b;
  }
  if (ev.recurrence === 'monthly') {
    return ev.dateISO.slice(8, 10) === dateISO.slice(8, 10);
  }
  if (ev.recurrence === 'yearly') {
    return ev.dateISO.slice(5, 10) === dateISO.slice(5, 10);
  }
  return false;
}

function birthdayOccursOnDate(b: BirthdayRecord, dateISO: string): boolean {
  return b.birthDateISO.slice(5, 10) === dateISO.slice(5, 10);
}

export function CalendarWorkspace({
  events,
  birthdays,
  notes,
  checklists,
  compactCalendar,
  defaultView,
  onToggleCompact,
  onReload,
  onOpenNote,
}: {
  events: CalendarEvent[];
  birthdays: BirthdayRecord[];
  notes: DesktopNoteRow[];
  checklists: ChecklistList[];
  compactCalendar: boolean;
  defaultView: 'monthly' | 'weekly' | 'daily' | 'agenda';
  onToggleCompact: () => void;
  onReload: () => Promise<void> | void;
  onOpenNote: (noteId: string) => void;
}) {
  const [view, setView] = useState<'monthly' | 'weekly' | 'daily' | 'agenda'>(defaultView);
  const [cursorDate, setCursorDate] = useState(() => new Date());
  const [selectedDateISO, setSelectedDateISO] = useState(() => todayIso());
  const [search, setSearch] = useState('');
  const [composerOpen, setComposerOpen] = useState(false);

  // Composer state
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [evTitle, setEvTitle] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evDate, setEvDate] = useState(() => todayIso());
  const [evTimeStart, setEvTimeStart] = useState('');
  const [evTimeEnd, setEvTimeEnd] = useState('');
  const [evAllDay, setEvAllDay] = useState(true);
  const [evType, setEvType] = useState<CalendarEvent['eventType']>('general');
  const [evLocation, setEvLocation] = useState('');
  const [evColor, setEvColor] = useState(EVENT_COLORS[0]);
  const [evRecurrence, setEvRecurrence] = useState<CalendarEvent['recurrence']>('none');
  const [evPriority, setEvPriority] = useState<PriorityLevel>('medium');
  const [evReminderMin, setEvReminderMin] = useState<number>(15);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const year = cursorDate.getFullYear();
  const month = cursorDate.getMonth();
  const today = todayIso();

  const monthCells = useMemo(() => {
    const first = new Date(year, month, 1);
    const startOffset = (first.getDay() + 6) % 7; // Monday first
    const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(year, month, 1 - startOffset + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      cells.push({ iso, day: d.getDate(), inMonth: d.getMonth() === month });
    }
    return cells;
  }, [year, month]);

  const weekCells = useMemo(() => {
    const sel = new Date(`${selectedDateISO}T00:00:00`);
    const offset = (sel.getDay() + 6) % 7;
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(sel);
      d.setDate(sel.getDate() - offset + i);
      return {
        iso: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
        label: SHORT_DAYS[i],
        day: d.getDate(),
      };
    });
  }, [selectedDateISO]);

  const openComposer = (dateIso = selectedDateISO, existing?: CalendarEvent) => {
    if (existing) {
      setEditingId(existing.id);
      setEvTitle(existing.title);
      setEvDesc(existing.description);
      setEvDate(existing.dateISO);
      setEvTimeStart(existing.timeStart || '');
      setEvTimeEnd(existing.timeEnd || '');
      setEvAllDay(Boolean(existing.isAllDay));
      setEvType(existing.eventType || 'general');
      setEvLocation(existing.location || '');
      setEvColor(existing.colorHex || EVENT_COLORS[0]);
      setEvRecurrence(existing.recurrence || 'none');
      setEvPriority(existing.priority || 'medium');
      setEvReminderMin(existing.reminderOffsets?.[0] ?? 15);
    } else {
      setEditingId(undefined);
      setEvTitle('');
      setEvDesc('');
      setEvDate(dateIso);
      setEvTimeStart('09:00');
      setEvTimeEnd('10:00');
      setEvAllDay(true);
      setEvType('general');
      setEvLocation('');
      setEvColor(EVENT_COLORS[0]);
      setEvRecurrence('none');
      setEvPriority('medium');
      setEvReminderMin(15);
    }
    setComposerOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim()) return;
    await saveDesktopEvent({
      id: editingId ?? newId('ev'),
      title: evTitle.trim(),
      description: evDesc.trim(),
      dateISO: evDate || selectedDateISO,
      timeStart: evAllDay ? null : evTimeStart || null,
      timeEnd: evAllDay ? null : evTimeEnd || null,
      eventType: evType,
      isAllDay: evAllDay,
      location: evLocation.trim(),
      colorHex: evColor,
      categoryId: null,
      priority: evPriority,
      recurrence: evRecurrence,
      reminderMinutesBefore: evReminderMin,
      notificationId: null,
      reminderOffsets: evReminderMin >= 0 ? [evReminderMin] : [],
      linkedNoteId: null,
      attachmentUri: null,
      completedAt: null,
      isImportant: evPriority === 'high' || evPriority === 'urgent',
      isSample: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    setComposerOpen(false);
    setSelectedDateISO(evDate || selectedDateISO);
    await onReload();
  };

  const dayEvents = useMemo(() => events.filter((ev) => eventOccursOnDate(ev, selectedDateISO)), [events, selectedDateISO]);
  const dayBirthdays = useMemo(() => birthdays.filter((b) => birthdayOccursOnDate(b, selectedDateISO)), [birthdays, selectedDateISO]);
  const dayNotes = useMemo(() => notes.filter((n) => n.eventDate === selectedDateISO && !n.isDeleted), [notes, selectedDateISO]);
  const dayDueChecklists = useMemo(
    () => checklists.filter((c) => !c.isArchived && (c.dueDate === selectedDateISO || c.items.some((i) => i.dueDate === selectedDateISO))),
    [checklists, selectedDateISO],
  );

  const filteredAgenda = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events
      .filter((e) => !q || e.title.toLowerCase().includes(q) || (e.description || '').toLowerCase().includes(q) || (e.location || '').toLowerCase().includes(q))
      .sort((a, b) => a.dateISO.localeCompare(b.dateISO));
  }, [events, search]);

  return (
    <div className="scroll-y" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Header Controls */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className="btn"
            onClick={() => setCursorDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))}
            aria-label="Previous month"
          >
            <ChevronLeft size={15} />
          </button>
          <strong style={{ fontSize: 16, minWidth: 150, textAlign: 'center' }}>
            {MONTHS[month]} {year}
          </strong>
          <button
            className="btn"
            onClick={() => setCursorDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))}
            aria-label="Next month"
          >
            <ChevronRight size={15} />
          </button>
          <button
            className="btn soft"
            onClick={() => {
              const now = new Date();
              setCursorDate(now);
              setSelectedDateISO(todayIso());
            }}
          >
            Today
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {(['monthly', 'weekly', 'daily', 'agenda'] as const).map((v) => (
            <button key={v} className={`chip ${view === v ? 'active' : ''}`} onClick={() => setView(v)}>
              {v[0].toUpperCase() + v.slice(1)}
            </button>
          ))}
          {view === 'monthly' && (
            <button className="btn" onClick={onToggleCompact} title="Toggle Compact / Expanded Calendar">
              {compactCalendar ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
              {compactCalendar ? 'Compact' : 'Expanded'}
            </button>
          )}
          <button className="btn primary" onClick={() => openComposer(selectedDateISO)}>
            <Plus size={14} /> Add Event
          </button>
        </div>
      </div>

      {/* Main Split: Calendar View + Selected Date Inspector */}
      <div className="grid-2-responsive">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {view === 'monthly' && (
            <>
              <div className="cal-grid-7" style={{ textAlign: 'center', fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)' }}>
                {SHORT_DAYS.map((d) => <div key={d}>{d}</div>)}
              </div>
              <div className="cal-grid-7">
                {monthCells.map((cell) => {
                  const evCount = events.filter((e) => eventOccursOnDate(e, cell.iso)).length;
                  const bCount = birthdays.filter((b) => birthdayOccursOnDate(b, cell.iso)).length;
                  const isSel = cell.iso === selectedDateISO;
                  const isToday = cell.iso === today;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() => setSelectedDateISO(cell.iso)}
                      className={`cal-cell ${compactCalendar ? 'compact' : ''} ${isSel ? 'selected' : ''} ${isToday ? 'today' : ''} ${!cell.inMonth ? 'muted' : ''}`}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                        <span style={{ fontWeight: isToday ? 800 : 600, fontSize: 12, color: isToday ? 'var(--accent)' : 'var(--text)' }}>
                          {cell.day}
                        </span>
                        <div style={{ display: 'flex', gap: 3 }}>
                          {bCount > 0 && <span title={`${bCount} birthday`} style={{ width: 6, height: 6, borderRadius: 99, background: '#C25464' }} />}
                          {evCount > 0 && <span title={`${evCount} event`} style={{ width: 6, height: 6, borderRadius: 99, background: 'var(--accent)' }} />}
                        </div>
                      </div>
                      {!compactCalendar && evCount > 0 && (
                        <div style={{ fontSize: 10.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', width: '100%' }}>
                          {events.find((e) => eventOccursOnDate(e, cell.iso))?.title}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {view === 'weekly' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8 }}>
              {weekCells.map((wc) => {
                const wcEvents = events.filter((e) => eventOccursOnDate(e, wc.iso));
                const wcBdays = birthdays.filter((b) => birthdayOccursOnDate(b, wc.iso));
                return (
                  <button
                    key={wc.iso}
                    type="button"
                    onClick={() => setSelectedDateISO(wc.iso)}
                    className={`card ${wc.iso === selectedDateISO ? 'note-item active' : ''}`}
                    style={{ textAlign: 'left', padding: 10, cursor: 'pointer' }}
                  >
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700 }}>{wc.label} · {wc.day}</div>
                    <div style={{ fontSize: 12, marginTop: 6, fontWeight: 600 }}>
                      {wcEvents.length + wcBdays.length === 0 ? 'Clear' : `${wcEvents.length} ev · ${wcBdays.length} bday`}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {view === 'daily' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong>Daily Schedule · {selectedDateISO}</strong>
              {dayEvents.length === 0 && dayBirthdays.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No scheduled events or birthdays on this date.</div>
              ) : (
                dayEvents.map((ev) => (
                  <div key={ev.id} className="card" style={{ borderLeft: `4px solid ${ev.colorHex}`, padding: 10 }}>
                    <div style={{ fontWeight: 700 }}>{ev.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {ev.isAllDay ? 'All day' : `${ev.timeStart || ''} – ${ev.timeEnd || ''}`}
                      {ev.location ? ` · ${ev.location}` : ''}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {view === 'agenda' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <Search size={14} color="var(--text-muted)" />
                <input
                  className="input"
                  placeholder="Search calendar events or locations..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {filteredAgenda.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No events match your search.</div>
              ) : (
                filteredAgenda.map((ev) => (
                  <div
                    key={ev.id}
                    onClick={() => setSelectedDateISO(ev.dateISO)}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: 10,
                      borderRadius: 8,
                      background: 'var(--surface-inset)',
                      cursor: 'pointer',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>{ev.title}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {ev.dateISO} {ev.location ? `· ${ev.location}` : ''}
                      </div>
                    </div>
                    <span className="badge">{ev.eventType}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Date Detail Inspector */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 15 }}>
              <CalIcon size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              {selectedDateISO === today ? `Today · ${selectedDateISO}` : selectedDateISO}
            </strong>
            <button className="btn soft" onClick={() => openComposer(selectedDateISO)}>
              <Plus size={13} /> New
            </button>
          </div>

          {dayBirthdays.map((b) => (
            <div key={b.id} style={{ padding: 9, borderRadius: 9, background: 'var(--accent-soft)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Cake size={16} color="var(--accent)" />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{b.personName}&apos;s Birthday</div>
                {b.relationship && <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{b.relationship}</div>}
              </div>
            </div>
          ))}

          {dayEvents.map((ev) => (
            <div key={ev.id} style={{ padding: 10, borderRadius: 9, background: 'var(--surface-inset)', borderLeft: `3px solid ${ev.colorHex}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                <strong style={{ fontSize: 13.5, textDecoration: ev.completedAt ? 'line-through' : 'none' }}>{ev.title}</strong>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    className="btn"
                    style={{ padding: '2px 7px', fontSize: 11 }}
                    onClick={async () => {
                      await saveDesktopEvent({ ...ev, completedAt: ev.completedAt ? null : Date.now() });
                      await onReload();
                    }}
                  >
                    <Check size={11} />
                  </button>
                  <button className="btn" style={{ padding: '2px 7px', fontSize: 11 }} onClick={() => openComposer(selectedDateISO, ev)}>
                    Edit
                  </button>
                  {confirmDeleteId === ev.id ? (
                    <button
                      className="btn danger-solid"
                      style={{ padding: '2px 7px', fontSize: 11 }}
                      onClick={async () => {
                        await deleteDesktopEvent(ev.id);
                        setConfirmDeleteId(null);
                        await onReload();
                      }}
                    >
                      Confirm
                    </button>
                  ) : (
                    <button className="btn danger" style={{ padding: '2px 7px', fontSize: 11 }} onClick={() => setConfirmDeleteId(ev.id)}>
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 3, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <span><Clock size={11} /> {ev.isAllDay ? 'All day' : `${ev.timeStart || ''}–${ev.timeEnd || ''}`}</span>
                {ev.recurrence !== 'none' && <span><Repeat size={11} /> {ev.recurrence}</span>}
                {ev.location && <span><MapPin size={11} /> {ev.location}</span>}
              </div>
              {ev.description && <div style={{ fontSize: 12, marginTop: 4 }}>{ev.description}</div>}
            </div>
          ))}

          {dayNotes.map((n) => (
            <button key={n.id} className="btn soft" style={{ justifyContent: 'flex-start' }} onClick={() => onOpenNote(n.id)}>
              Journal / Memory: {n.title || 'Untitled Note'}
            </button>
          ))}

          {dayDueChecklists.map((c) => (
            <div key={c.id} style={{ fontSize: 12.5, padding: 8, borderRadius: 8, background: 'var(--surface-inset)' }}>
              Checklist Due: <strong>{c.title}</strong>
            </div>
          ))}

          {dayEvents.length === 0 && dayBirthdays.length === 0 && dayNotes.length === 0 && dayDueChecklists.length === 0 && (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              Nothing scheduled on this day yet. Click <strong>New</strong> above to add an event or reminder.
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Event Modal */}
      {composerOpen && (
        <div className="modal-backdrop" onClick={() => setComposerOpen(false)}>
          <form className="modal-card" onSubmit={handleSave} onClick={(e) => e.stopPropagation()}>
            <strong style={{ fontSize: 16 }}>{editingId ? 'Edit Calendar Event' : 'Create Event / Reminder'}</strong>
            <input className="input" placeholder="Event title *" value={evTitle} onChange={(e) => setEvTitle(e.target.value)} required autoFocus />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <input className="input" type="date" value={evDate} onChange={(e) => setEvDate(e.target.value)} required />
              <select className="select" value={evType} onChange={(e) => setEvType(e.target.value as CalendarEvent['eventType'])}>
                <option value="general">Event</option>
                <option value="reminder">Reminder</option>
                <option value="meeting">Meeting</option>
                <option value="appointment">Appointment</option>
                <option value="task">Task</option>
                <option value="anniversary">Anniversary</option>
              </select>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={evAllDay} onChange={(e) => setEvAllDay(e.target.checked)} />
              All-day event
            </label>
            {!evAllDay && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input className="input" type="time" value={evTimeStart} onChange={(e) => setEvTimeStart(e.target.value)} />
                <input className="input" type="time" value={evTimeEnd} onChange={(e) => setEvTimeEnd(e.target.value)} />
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <select className="select" value={evRecurrence} onChange={(e) => setEvRecurrence(e.target.value as CalendarEvent['recurrence'])}>
                <option value="none">Does not repeat</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
              <select className="select" value={evReminderMin} onChange={(e) => setEvReminderMin(Number(e.target.value))}>
                <option value={0}>At event time</option>
                <option value={15}>15 mins before</option>
                <option value={60}>1 hour before</option>
                <option value={1440}>1 day before</option>
                <option value={-1}>No reminder</option>
              </select>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <input className="input" placeholder="Location (optional)" value={evLocation} onChange={(e) => setEvLocation(e.target.value)} />
              <select className="select" value={evPriority} onChange={(e) => setEvPriority(e.target.value as PriorityLevel)}>
                <option value="low">Low Priority</option>
                <option value="medium">Medium Priority</option>
                <option value="high">High Priority</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <textarea className="textarea" rows={2} placeholder="Description / notes (optional)" value={evDesc} onChange={(e) => setEvDesc(e.target.value)} />
            <div style={{ display: 'flex', gap: 6 }}>
              {EVENT_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setEvColor(hex)}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 99,
                    background: hex,
                    border: evColor === hex ? '2px solid var(--text)' : '2px solid transparent',
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn" onClick={() => setComposerOpen(false)}>Cancel</button>
              <button type="submit" className="btn primary">Save Event</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export function BirthdaysWorkspace({
  birthdays,
  onReload,
}: {
  birthdays: BirthdayRecord[];
  onReload: () => Promise<void> | void;
}) {
  const [name, setName] = useState('');
  const [dateIso, setDateIso] = useState('2000-01-01');
  const [rel, setRel] = useState('Friend');
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);
  const [reminderPref, setReminderPref] = useState('0');

  const todayMd = todayIso().slice(5);
  const enriched = useMemo(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return birthdays
      .filter((b) => !search.trim() || b.personName.toLowerCase().includes(search.toLowerCase()) || b.relationship.toLowerCase().includes(search.toLowerCase()))
      .map((b) => {
        const parts = b.birthDateISO.split('-').map(Number);
        const m = (parts[1] || 1) - 1;
        const d = parts[2] || 1;
        let next = new Date(now.getFullYear(), m, d);
        if (next < now) next = new Date(now.getFullYear() + 1, m, d);
        const daysLeft = Math.round((next.getTime() - now.getTime()) / 86_400_000);
        return { ...b, daysLeft, isToday: b.birthDateISO.slice(5) === todayMd };
      })
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [birthdays, search, todayMd]);

  const submitBirthday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const offsets = reminderPref === 'none' ? [] : reminderPref === 'both' ? [0, 1440] : [Number(reminderPref)];
    await saveDesktopBirthday({
      id: editingId ?? newId('bday'),
      personName: name.trim(),
      birthDateISO: dateIso,
      relationship: rel.trim(),
      photoUri: null,
      note: note.trim(),
      reminderOffsets: offsets,
      notificationIds: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    setEditingId(undefined);
    setName('');
    setNote('');
    await onReload();
  };

  return (
    <div className="scroll-y" style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 960 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <strong style={{ fontSize: 18 }}>Birthdays &amp; Annual Reminders</strong>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Automatically shown across every year in Calendar</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 240 }}>
          <Search size={14} color="var(--text-muted)" />
          <input className="input" placeholder="Search birthdays..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      <form onSubmit={submitBirthday} className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'center' }}>
        <input className="input" placeholder="Person's name *" value={name} onChange={(e) => setName(e.target.value)} required />
        <input className="input" type="date" value={dateIso} onChange={(e) => setDateIso(e.target.value)} required />
        <input className="input" placeholder="Relationship (optional)" value={rel} onChange={(e) => setRel(e.target.value)} />
        <select className="select" value={reminderPref} onChange={(e) => setReminderPref(e.target.value)}>
          <option value="0">Remind on birthday</option>
          <option value="1440">1 day before</option>
          <option value="both">On day + 1 day before</option>
          <option value="none">No notification</option>
        </select>
        <input className="input" placeholder="Gift idea / note..." value={note} onChange={(e) => setNote(e.target.value)} />
        <button type="submit" className="btn primary">
          <Gift size={14} /> {editingId ? 'Update' : 'Save Birthday'}
        </button>
      </form>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10 }}>
        {enriched.map((b) => (
          <div key={b.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 14.5 }}>{b.personName}</strong>
              <span className="badge">
                <Bell size={11} /> {b.isToday ? 'Today!' : `In ${b.daysLeft}d`}
              </span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {b.birthDateISO} {b.relationship ? `· ${b.relationship}` : ''}
            </div>
            {b.note && <div style={{ fontSize: 12.5 }}>{b.note}</div>}
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              <button
                className="btn"
                style={{ padding: '4px 8px', fontSize: 12 }}
                onClick={() => {
                  setEditingId(b.id);
                  setName(b.personName);
                  setDateIso(b.birthDateISO);
                  setRel(b.relationship);
                  setNote(b.note);
                }}
              >
                Edit
              </button>
              {confirmDelId === b.id ? (
                <button
                  className="btn danger-solid"
                  style={{ padding: '4px 8px', fontSize: 12 }}
                  onClick={async () => {
                    await deleteDesktopBirthday(b.id);
                    setConfirmDelId(null);
                    await onReload();
                  }}
                >
                  Confirm Delete
                </button>
              ) : (
                <button className="btn danger" style={{ padding: '4px 8px', fontSize: 12 }} onClick={() => setConfirmDelId(b.id)}>
                  <Trash2 size={12} /> Remove
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
