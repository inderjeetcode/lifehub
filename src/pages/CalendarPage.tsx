import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { addDays, addMonths, addWeeks, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, startOfMonth, startOfWeek, subMonths, subWeeks } from 'date-fns';
import { Bell, Cake, ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { BirthdayRecord, CalendarEventRecord, ReminderRecord, TaskRecord } from '../shared/types.ts';
import { ErrorState, GlassCard, LoadingState, Modal, useToast } from '../components/ui/Primitives.tsx';

export function CalendarPage({ refreshKey }: { refreshKey: number }) {
  const { pushToast } = useToast();
  const [events, setEvents] = useState<CalendarEventRecord[]>([]);
  const [birthdays, setBirthdays] = useState<BirthdayRecord[]>([]);
  const [reminders, setReminders] = useState<ReminderRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [view, setView] = useState<'month' | 'week'>('month');
  const [cursorDate, setCursorDate] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState(new Date());

  const [eventModal, setEventModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEventRecord | null>(null);
  const [birthdayModal, setBirthdayModal] = useState(false);
  const [reminderModal, setReminderModal] = useState(false);

  const [evTitle, setEvTitle] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evType, setEvType] = useState('event');
  const [evDate, setEvDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [evStart, setEvStart] = useState('10:00');
  const [evEnd, setEvEnd] = useState('11:00');
  const [evColor, setEvColor] = useState('#0ea5e9');
  const [evRecur, setEvRecur] = useState('none');
  const [evLoc, setEvLoc] = useState('');

  const [bName, setBName] = useState('');
  const [bDate, setBDate] = useState('');
  const [bNotes, setBNotes] = useState('');

  const [rTitle, setRTitle] = useState('');
  const [rDateTime, setRDateTime] = useState('');
  const [rDesc, setRDesc] = useState('');

  const loadCalendar = useCallback(async () => {
    try {
      setError(null);
      const res = await apiRequest<{
        events: CalendarEventRecord[];
        birthdays: BirthdayRecord[];
        reminders: ReminderRecord[];
        tasks: TaskRecord[];
      }>('/calendar/events');
      setEvents(res.events);
      setBirthdays(res.birthdays);
      setReminders(res.reminders);
      setTasks(res.tasks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load calendar.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar, refreshKey]);

  const calendarDays = useMemo(() => {
    if (view === 'week') {
      const start = startOfWeek(cursorDate);
      return Array.from({ length: 7 }, (_, i) => addDays(start, i));
    }
    const start = startOfWeek(startOfMonth(cursorDate));
    const end = endOfWeek(endOfMonth(cursorDate));
    const out: Date[] = [];
    let d = start;
    while (d <= end) {
      out.push(d);
      d = addDays(d, 1);
    }
    return out;
  }, [cursorDate, view]);

  const itemsForDay = useCallback(
    (day: Date) => {
      const key = format(day, 'yyyy-MM-dd');
      const mmdd = format(day, 'MM-dd');
      return {
        events: events.filter((e) => format(new Date(e.startAt), 'yyyy-MM-dd') === key),
        tasks: tasks.filter((t) => t.dueDate === key),
        birthdays: birthdays.filter((b) => b.date.slice(5) === mmdd),
        reminders: reminders.filter((r) => format(new Date(r.scheduledAt), 'yyyy-MM-dd') === key),
      };
    },
    [events, tasks, birthdays, reminders],
  );

  const openNewEvent = (day?: Date) => {
    setEditingEvent(null);
    setEvTitle('');
    setEvDesc('');
    setEvType('event');
    setEvDate(format(day ?? selectedDay, 'yyyy-MM-dd'));
    setEvStart('10:00');
    setEvEnd('11:00');
    setEvColor('#0ea5e9');
    setEvRecur('none');
    setEvLoc('');
    setEventModal(true);
  };

  const openEditEvent = (ev: CalendarEventRecord) => {
    setEditingEvent(ev);
    setEvTitle(ev.title);
    setEvDesc(ev.description);
    setEvType(ev.eventType);
    const s = new Date(ev.startAt);
    const e = new Date(ev.endAt);
    setEvDate(format(s, 'yyyy-MM-dd'));
    setEvStart(format(s, 'HH:mm'));
    setEvEnd(format(e, 'HH:mm'));
    setEvColor(ev.color);
    setEvRecur(ev.recurrenceRule);
    setEvLoc(ev.location);
    setEventModal(true);
  };

  const handleSaveEvent = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        title: evTitle,
        description: evDesc,
        eventType: evType,
        startAt: new Date(`${evDate}T${evStart}:00`).toISOString(),
        endAt: new Date(`${evDate}T${evEnd}:00`).toISOString(),
        color: evColor,
        recurrenceRule: evRecur,
        location: evLoc,
      };
      if (editingEvent) {
        await apiRequest(`/calendar/events/${editingEvent.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        pushToast('Event updated.');
      } else {
        await apiRequest('/calendar/events', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        pushToast('Event created.');
      }
      setEventModal(false);
      loadCalendar();
    } catch {
      pushToast('Unable to save event.', 'error');
    }
  };

  const handleSaveBirthday = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/calendar/birthdays', {
        method: 'POST',
        body: JSON.stringify({ name: bName, date: bDate, notes: bNotes, reminderEnabled: true }),
      });
      pushToast('Birthday saved.');
      setBirthdayModal(false);
      setBName('');
      setBDate('');
      setBNotes('');
      loadCalendar();
    } catch {
      pushToast('Unable to save birthday.', 'error');
    }
  };

  const handleSaveReminder = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/calendar/reminders', {
        method: 'POST',
        body: JSON.stringify({
          title: rTitle,
          scheduledAt: new Date(rDateTime).toISOString(),
          description: rDesc,
        }),
      });
      pushToast('Reminder created.');
      setReminderModal(false);
      setRTitle('');
      setRDateTime('');
      setRDesc('');
      loadCalendar();
    } catch {
      pushToast('Unable to create reminder.', 'error');
    }
  };

  const selectedItems = itemsForDay(selectedDay);

  if (loading) return <LoadingState label="Loading calendar..." />;
  if (error) return <ErrorState message={error} onRetry={loadCalendar} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Calendar</h2>
          <p className="text-sm lh-text-muted">{format(cursorDate, view === 'month' ? 'MMMM yyyy' : "'Week of' MMM d, yyyy")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-1 rounded-xl lh-glass-tile">
            <button type="button" onClick={() => setView('month')} className={`px-3 py-1.5 rounded-lg text-xs font-medium ${view === 'month' ? 'lh-btn-primary' : 'lh-text-muted'}`}>
              Month
            </button>
            <button type="button" onClick={() => setView('week')} className={`px-3 py-1.5 rounded-lg text-xs font-medium ${view === 'week' ? 'lh-btn-primary' : 'lh-text-muted'}`}>
              Week
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              const t = new Date();
              setCursorDate(t);
              setSelectedDay(t);
            }}
            className="px-3 py-2 rounded-xl lh-glass-control text-xs font-medium"
          >
            Today
          </button>
          <div className="flex items-center rounded-xl lh-glass-control overflow-hidden">
            <button
              type="button"
              onClick={() => setCursorDate((d) => (view === 'month' ? subMonths(d, 1) : subWeeks(d, 1)))}
              className="p-2 hover:bg-white/35 dark:hover:bg-white/10 rounded-l-xl"
              aria-label="Previous"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setCursorDate((d) => (view === 'month' ? addMonths(d, 1) : addWeeks(d, 1)))}
              className="p-2 hover:bg-white/35 dark:hover:bg-white/10 rounded-r-xl"
              aria-label="Next"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <button type="button" onClick={() => openNewEvent()} className="px-3.5 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5" /> Event
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <GlassCard className="xl:col-span-2 !p-4">
          <div className="grid grid-cols-7 gap-1 mb-2">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="text-center text-[11px] font-semibold lh-text-muted py-1">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {calendarDays.map((day) => {
              const items = itemsForDay(day);
              const isToday = isSameDay(day, new Date());
              const isSel = isSameDay(day, selectedDay);
              const inMonth = view === 'week' || isSameMonth(day, cursorDate);
              return (
                <button
                  key={day.toISOString()}
                  type="button"
                  onClick={() => setSelectedDay(day)}
                  className={`min-h-[76px] sm:min-h-[88px] rounded-2xl p-2 text-left flex flex-col transition-all ${
                    isSel
                      ? 'border border-sky-500 bg-sky-500/14 backdrop-blur-sm shadow-sm'
                      : 'lh-glass-tile hover:scale-[1.01]'
                  } ${!inMonth ? 'opacity-40' : ''}`}
                >
                  <span
                    className={`text-xs font-semibold tabular-nums w-6 h-6 rounded-full flex items-center justify-center ${
                      isToday ? 'lh-btn-primary' : ''
                    }`}
                  >
                    {format(day, 'd')}
                  </span>
                  <div className="mt-1 space-y-1 overflow-hidden w-full">
                    {items.events.slice(0, 2).map((ev) => (
                      <div key={ev.id} className="text-[10px] font-medium truncate rounded px-1 py-0.5 text-white" style={{ backgroundColor: ev.color }}>
                        {ev.title}
                      </div>
                    ))}
                    {items.tasks.slice(0, 1).map((t) => (
                      <div key={t.id} className="text-[10px] truncate rounded px-1 py-0.5 bg-slate-500/15">
                        {t.title}
                      </div>
                    ))}
                    {items.birthdays.length > 0 && (
                      <div className="text-[10px] truncate text-pink-600 dark:text-pink-400 font-medium">
                        {items.birthdays[0]?.name} B'day
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </GlassCard>

        {/* Selected Day Details */}
        <GlassCard className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b lh-border">
            <div>
              <h3 className="text-base font-semibold">{format(selectedDay, 'EEEE, MMM d')}</h3>
              <p className="text-xs lh-text-muted">Events, tasks, reminders & birthdays</p>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setBirthdayModal(true)} className="p-2 rounded-xl lh-glass-control" title="Add Birthday" aria-label="Add Birthday">
                <Cake className="w-4 h-4 text-pink-500" />
              </button>
              <button type="button" onClick={() => setReminderModal(true)} className="p-2 rounded-xl lh-glass-control" title="Add Reminder" aria-label="Add Reminder">
                <Bell className="w-4 h-4 text-amber-500" />
              </button>
            </div>
          </div>

          <div className="space-y-4 flex-1 overflow-y-auto">
            <div>
              <h4 className="text-xs font-semibold lh-text-muted mb-2">Events ({selectedItems.events.length})</h4>
              {selectedItems.events.length === 0 ? (
                <p className="text-xs lh-text-muted">No events scheduled.</p>
              ) : (
                <div className="space-y-2">
                  {selectedItems.events.map((ev) => (
                    <div key={ev.id} className="rounded-2xl lh-glass-tile p-3 flex items-start justify-between gap-2">
                      <button type="button" onClick={() => openEditEvent(ev)} className="text-left min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ev.color }} />
                          <span className="text-sm font-medium truncate">{ev.title}</span>
                        </div>
                        <div className="text-xs lh-text-muted mt-0.5 tabular-nums">
                          {format(new Date(ev.startAt), 'h:mm a')} – {format(new Date(ev.endAt), 'h:mm a')}
                          {ev.location ? ` · ${ev.location}` : ''}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/calendar/events/${ev.id}`, { method: 'DELETE' });
                          loadCalendar();
                        }}
                        className="p-1.5 lh-text-muted hover:text-rose-500"
                        aria-label="Delete event"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold lh-text-muted mb-2">Due Tasks ({selectedItems.tasks.length})</h4>
              {selectedItems.tasks.length === 0 ? (
                <p className="text-xs lh-text-muted">No tasks due.</p>
              ) : (
                <div className="space-y-1.5">
                  {selectedItems.tasks.map((t) => (
                    <div key={t.id} className="text-xs py-1.5 flex items-center justify-between gap-2">
                      <span className={t.status === 'completed' ? 'line-through opacity-55' : 'font-medium'}>{t.title}</span>
                      <span className="lh-text-muted capitalize">{t.priority}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold lh-text-muted mb-2">Reminders ({selectedItems.reminders.length})</h4>
              {selectedItems.reminders.map((r) => (
                <div key={r.id} className="flex items-center justify-between text-xs py-1.5 gap-2">
                  <div>
                    <div className="font-medium">{r.title}</div>
                    <div className="lh-text-muted tabular-nums">{format(new Date(r.scheduledAt), 'h:mm a')}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/calendar/reminders/${r.id}`, { method: 'DELETE' });
                      loadCalendar();
                    }}
                    className="p-1 lh-text-muted hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {selectedItems.birthdays.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold lh-text-muted mb-2">Birthdays</h4>
                {selectedItems.birthdays.map((b) => (
                  <div key={b.id} className="flex items-center justify-between text-xs py-1.5">
                    <span className="font-medium text-pink-600 dark:text-pink-400">{b.name}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/calendar/birthdays/${b.id}`, { method: 'DELETE' });
                        loadCalendar();
                      }}
                      className="p-1 lh-text-muted hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </GlassCard>
      </div>

      {/* Event Modal */}
      <Modal open={eventModal} onClose={() => setEventModal(false)} title={editingEvent ? 'Edit Event' : 'Create Event'}>
        <form onSubmit={handleSaveEvent} className="space-y-3.5">
          <input type="text" required value={evTitle} onChange={(e) => setEvTitle(e.target.value)} placeholder="Event title" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <select value={evType} onChange={(e) => setEvType(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="event">General</option>
              <option value="work">Work</option>
              <option value="personal">Personal</option>
              <option value="health">Health</option>
              <option value="study">Study</option>
            </select>
            <input type="date" required value={evDate} onChange={(e) => setEvDate(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input type="time" required value={evStart} onChange={(e) => setEvStart(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm" />
            <input type="time" required value={evEnd} onChange={(e) => setEvEnd(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <select value={evRecur} onChange={(e) => setEvRecur(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="none">Does not repeat</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
            <div className="flex items-center gap-2">
              {['#0ea5e9', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899'].map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setEvColor(col)}
                  className={`w-7 h-7 rounded-full ${evColor === col ? 'ring-2 ring-offset-2 ring-slate-500' : ''}`}
                  style={{ backgroundColor: col }}
                  aria-label={`Color ${col}`}
                />
              ))}
            </div>
          </div>
          <input type="text" value={evLoc} onChange={(e) => setEvLoc(e.target.value)} placeholder="Location (optional)" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <textarea rows={2} value={evDesc} onChange={(e) => setEvDesc(e.target.value)} placeholder="Description (optional)" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEventModal(false)} className="px-4 py-2 rounded-xl lh-glass-control text-sm">Cancel</button>
            <button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Event</button>
          </div>
        </form>
      </Modal>

      <Modal open={birthdayModal} onClose={() => setBirthdayModal(false)} title="Add Birthday">
        <form onSubmit={handleSaveBirthday} className="space-y-3.5">
          <input type="text" required value={bName} onChange={(e) => setBName(e.target.value)} placeholder="Person's name" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <input type="date" required value={bDate} onChange={(e) => setBDate(e.target.value)} className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <input type="text" value={bNotes} onChange={(e) => setBNotes(e.target.value)} placeholder="Gift or note (optional)" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Birthday</button>
          </div>
        </form>
      </Modal>

      <Modal open={reminderModal} onClose={() => setReminderModal(false)} title="Schedule Reminder">
        <form onSubmit={handleSaveReminder} className="space-y-3.5">
          <input type="text" required value={rTitle} onChange={(e) => setRTitle(e.target.value)} placeholder="Reminder title" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <input type="datetime-local" required value={rDateTime} onChange={(e) => setRDateTime(e.target.value)} className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <textarea rows={2} value={rDesc} onChange={(e) => setRDesc(e.target.value)} placeholder="Details (optional)" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Reminder</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
