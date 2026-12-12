"use client";

import AppLayout from "@/components/AppLayout";
import LinkedDueDates from "@/components/LinkedDueDates";
import { getLinkedDueDates, type LinkedDueDate } from "@/lib/reminders";
import { useEffect, useMemo, useState } from "react";

type EventType =
  | "Payment Due"
  | "Delivery"
  | "Follow-up"
  | "Meeting"
  | "Personal"
  | "Other";

type BusinessEvent = {
  id: number;
  title: string;
  date: string;
  time: string;
  type: EventType;
  relatedParty: string;
  notes: string;
  completed: boolean;
  createdAt: string;
};

const STORAGE_KEY = "bizflow.calendar.v1";

const eventTypes: EventType[] = [
  "Payment Due",
  "Delivery",
  "Follow-up",
  "Meeting",
  "Personal",
  "Other",
];

const typeStyles: Record<EventType, string> = {
  "Payment Due": "border-amber-500/30 bg-amber-500/10 text-amber-300",
  Delivery: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  "Follow-up": "border-violet-500/30 bg-violet-500/10 text-violet-300",
  Meeting: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  Personal: "border-pink-500/30 bg-pink-500/10 text-pink-300",
  Other: "border-[#39423b] bg-[#1b211c] text-[#b8c2b9]",
};

const pad = (value: number) => String(value).padStart(2, "0");

function localDateString(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseLocalDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatDate(value: string) {
  if (!value) return "—";
  return parseLocalDate(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function emptyForm() {
  return {
    title: "",
    date: "",
    time: "",
    type: "Other" as EventType,
    relatedParty: "",
    notes: "",
  };
}

export default function CalendarPage() {
  const [events, setEvents] = useState<BusinessEvent[]>([]);
  const [linkedDueDates, setLinkedDueDates] = useState<LinkedDueDate[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [selectedDate, setSelectedDate] = useState("");
  // Use a deterministic initial value for prerendering; set the real month after hydration.
  const [visibleMonth, setVisibleMonth] = useState(() => new Date(2000, 0, 1));
  const [today, setToday] = useState("");
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("Upcoming");
  const [view, setView] = useState<"Month" | "List">("Month");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const now = new Date();
    const currentDate = localDateString(now);
    setToday(currentDate);
    setSelectedDate(currentDate);
    setForm((current) => ({ ...current, date: current.date || currentDate }));
    setVisibleMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setLinkedDueDates(getLinkedDueDates());

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) setEvents(parsed as BusinessEvent[]);
      }
    } catch {
      setMessage("Saved calendar data could not be read. Existing browser data was left untouched.");
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (hydrated) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(events));
    }
  }, [events, hydrated]);

  const filteredEvents = useMemo(() => {
    return events
      .filter((event) => {
        const searchText = `${event.title} ${event.relatedParty} ${event.notes}`.toLowerCase();
        const matchesQuery = searchText.includes(query.toLowerCase());
        const matchesType = typeFilter === "All" || event.type === typeFilter;
        const matchesStatus =
          statusFilter === "All" ||
          (statusFilter === "Upcoming" && !event.completed && event.date >= today) ||
          (statusFilter === "Completed" && event.completed) ||
          (statusFilter === "Overdue" && !event.completed && event.date < today);
        return matchesQuery && matchesType && matchesStatus;
      })
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  }, [events, query, typeFilter, statusFilter, today]);

  const selectedDayEvents = useMemo(
    () =>
      filteredEvents.filter((event) => event.date === selectedDate),
    [filteredEvents, selectedDate]
  );

  const monthDays = useMemo(() => {
    const year = visibleMonth.getFullYear();
    const month = visibleMonth.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ date: string; day: number; inMonth: boolean }> = [];

    for (let i = 0; i < firstDay; i++) {
      const date = new Date(year, month, i - firstDay + 1);
      cells.push({ date: localDateString(date), day: date.getDate(), inMonth: false });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(year, month, day);
      cells.push({ date: localDateString(date), day, inMonth: true });
    }
    while (cells.length % 7 !== 0) {
      const last = parseLocalDate(cells[cells.length - 1].date);
      last.setDate(last.getDate() + 1);
      cells.push({ date: localDateString(last), day: last.getDate(), inMonth: false });
    }
    return cells;
  }, [visibleMonth]);

  const upcomingCount = events.filter((event) => !event.completed && event.date >= today).length;
  const overdueCount = events.filter((event) => !event.completed && event.date < today).length;
  const completedCount = events.filter((event) => event.completed).length;

  function saveEvent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.title.trim() || !form.date) {
      setMessage("Add an event title and date.");
      return;
    }

    if (editingId !== null) {
      setEvents((current) =>
        current.map((event) =>
          event.id === editingId
            ? { ...event, ...form, title: form.title.trim(), relatedParty: form.relatedParty.trim() }
            : event
        )
      );
      setMessage("Event updated.");
    } else {
      const newEvent: BusinessEvent = {
        id: Date.now(),
        ...form,
        title: form.title.trim(),
        relatedParty: form.relatedParty.trim(),
        completed: false,
        createdAt: new Date().toISOString(),
      };
      setEvents((current) => [...current, newEvent]);
      setMessage("Event saved on this device.");
    }

    setSelectedDate(form.date);
    setVisibleMonth(parseLocalDate(form.date));
    setForm(emptyForm());
    setEditingId(null);
  }

  function editEvent(event: BusinessEvent) {
    setEditingId(event.id);
    setForm({
      title: event.title,
      date: event.date,
      time: event.time,
      type: event.type,
      relatedParty: event.relatedParty,
      notes: event.notes,
    });
    setMessage("");
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(emptyForm());
  }

  function toggleCompleted(id: number) {
    setEvents((current) =>
      current.map((event) =>
        event.id === id ? { ...event, completed: !event.completed } : event
      )
    );
  }

  function deleteEvent(id: number) {
    if (!window.confirm("Delete this calendar event?")) return;
    setEvents((current) => current.filter((event) => event.id !== id));
    if (editingId === id) cancelEdit();
    setMessage("Event deleted.");
  }

  function changeMonth(offset: number) {
    setVisibleMonth(
      (current) => new Date(current.getFullYear(), current.getMonth() + offset, 1)
    );
  }

  function EventRow({ event }: { event: BusinessEvent }) {
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-[#252d27] bg-[#111612] p-4 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className={`font-medium ${event.completed ? "text-[#778078] line-through" : "text-[#edf1ec]"}`}>
              {event.title}
            </p>
            <span className={`rounded-full border px-2 py-0.5 text-[10px] ${typeStyles[event.type]}`}>
              {event.type}
            </span>
            {event.completed && (
              <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
                Completed
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-[#879188]">
            {formatDate(event.date)}{event.time ? ` · ${event.time}` : ""}
            {event.relatedParty ? ` · ${event.relatedParty}` : ""}
          </p>
          {event.notes && <p className="mt-2 whitespace-pre-wrap text-xs text-[#aab4ab]">{event.notes}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button onClick={() => toggleCompleted(event.id)} className="rounded-lg border border-[#344038] px-3 py-2 text-xs text-[#c4cec5] hover:bg-[#1b241d]">
            {event.completed ? "Reopen" : "Complete"}
          </button>
          <button onClick={() => editEvent(event)} className="rounded-lg border border-[#344038] px-3 py-2 text-xs text-[#c4cec5] hover:bg-[#1b241d]">
            Edit
          </button>
          <button onClick={() => deleteEvent(event.id)} className="rounded-lg border border-red-500/20 px-3 py-2 text-xs text-red-300 hover:bg-red-500/10">
            Delete
          </button>
        </div>
      </div>
    );
  }

  return (
    <AppLayout>
      <main className="min-h-screen bg-[#0b0d0c] px-4 py-6 text-[#f0f2ee] sm:px-6 lg:px-8">
        <div className="mx-auto max-w-[1500px]">
          <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="mb-2 text-[10px] font-semibold tracking-[2px] text-[#64c990]">MANAGEMENT / SCHEDULE</p>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Business Calendar</h1>
              <p className="mt-2 text-sm text-[#879188]">Keep track of payment dates, deliveries, meetings and follow-ups.</p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => { setSelectedDate(today); setVisibleMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1)); }} className="rounded-lg border border-[#303a32] px-4 py-2.5 text-xs text-[#cbd4cc] hover:bg-[#171d18]">Today</button>
              <button onClick={() => { setEditingId(null); setForm({ ...emptyForm(), date: selectedDate }); setMessage(""); }} className="rounded-lg bg-[#1c6b43] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#247d50]">+ Add event</button>
            </div>
          </div>

          <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              { label: "Upcoming", value: upcomingCount, tone: "text-sky-300" },
              { label: "Overdue", value: overdueCount, tone: "text-amber-300" },
              { label: "Completed", value: completedCount, tone: "text-emerald-300" },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-[#252d27] bg-[#101511] p-4">
                <p className="text-xs text-[#849087]">{item.label}</p>
                <p className={`mt-2 text-2xl font-semibold tabular-nums ${item.tone}`}>{item.value}</p>
              </div>
            ))}
          </div>

          <div className="mb-6">
            <LinkedDueDates />
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(340px,0.85fr)]">
            <section className="rounded-2xl border border-[#252d27] bg-[#101511] p-4 sm:p-5">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">Schedule</h2>
                  <p className="mt-1 text-xs text-[#778279]">Select a date to view its events.</p>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => changeMonth(-1)} aria-label="Previous month" className="rounded-lg border border-[#303a32] px-3 py-2 text-sm hover:bg-[#1a211b]">‹</button>
                  <p className="min-w-[135px] text-center text-sm font-medium">
                    {visibleMonth.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
                  </p>
                  <button onClick={() => changeMonth(1)} aria-label="Next month" className="rounded-lg border border-[#303a32] px-3 py-2 text-sm hover:bg-[#1a211b]">›</button>
                </div>
              </div>

              <div className="mb-2 grid grid-cols-7 text-center text-[10px] font-semibold uppercase tracking-wide text-[#69756c]">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <div key={day} className="py-2">{day}</div>)}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {monthDays.map((cell) => {
                  const dayEvents = events.filter((event) => event.date === cell.date);
                  const dayDueDates = linkedDueDates.filter((item) => item.dueDate === cell.date);
                  const isSelected = selectedDate === cell.date;
                  return (
                    <button
                      key={cell.date}
                      onClick={() => setSelectedDate(cell.date)}
                      className={`flex min-h-[76px] flex-col items-start rounded-lg border p-2 text-left transition sm:min-h-[91px] ${
                        isSelected ? "border-[#3e9d68] bg-[#173322]" : "border-[#202821] bg-[#0c100d] hover:border-[#3a493d]"
                      } ${!cell.inMonth ? "opacity-35" : ""}`}
                    >
                      <span className={`text-xs ${cell.date === today ? "font-bold text-[#70d49a]" : "text-[#c1cbc2]"}`}>{cell.day}</span>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {dayEvents.slice(0, 4).map((event) => (
                          <span key={event.id} title={event.title} className={`h-1.5 w-1.5 rounded-full ${event.completed ? "bg-[#647168]" : event.type === "Payment Due" ? "bg-amber-400" : event.type === "Meeting" ? "bg-emerald-400" : event.type === "Delivery" ? "bg-sky-400" : event.type === "Follow-up" ? "bg-violet-400" : "bg-[#9aa69b]"}`} />
                        ))}
                        {dayDueDates.slice(0, 4).map((item) => (
                          <span key={item.id} title={`${item.source}: ${item.title}`} className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                        ))}
                      </div>
                      {(dayEvents.length > 0 || dayDueDates.length > 0) && <span className="mt-auto pt-1 text-[9px] text-[#7e8b80]">{dayEvents.length + dayDueDates.length} item{dayEvents.length + dayDueDates.length === 1 ? "" : "s"}</span>}
                    </button>
                  );
                })}
              </div>

              <div className="mt-5 border-t border-[#252d27] pt-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">{formatDate(selectedDate)}</h3>
                    <p className="mt-1 text-[11px] text-[#778279]">{selectedDayEvents.length} matching event{selectedDayEvents.length === 1 ? "" : "s"}</p>
                  </div>
                  <button onClick={() => { setForm({ ...emptyForm(), date: selectedDate }); setEditingId(null); }} className="text-xs font-medium text-[#70d49a] hover:text-[#9be4b7]">+ Add on this date</button>
                </div>
                {selectedDayEvents.length ? (
                  <div className="space-y-2">{selectedDayEvents.map((event) => <EventRow key={event.id} event={event} />)}</div>
                ) : (
                  <div className="rounded-xl border border-dashed border-[#303a32] px-4 py-8 text-center">
                    <p className="text-sm text-[#aeb8af]">No events match this date and your current filters.</p>
                    <p className="mt-1 text-xs text-[#707b72]">Add an event or adjust the filters.</p>
                  </div>
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-[#252d27] bg-[#101511] p-4 sm:p-5">
              <div className="mb-4">
                <h2 className="text-base font-semibold">{editingId === null ? "Create an event" : "Edit event"}</h2>
                <p className="mt-1 text-xs text-[#778279]">Events are currently saved in this browser on this device.</p>
              </div>
              <form onSubmit={saveEvent} className="space-y-3">
                <div>
                  <label className="mb-1.5 block text-xs text-[#aab5ac]">Event title *</label>
                  <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Supplier payment" className="w-full rounded-lg border border-[#303a32] bg-[#0b100c] px-3 py-2.5 text-sm outline-none placeholder:text-[#59645b] focus:border-[#39875a]" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1.5 block text-xs text-[#aab5ac]">Date *</label>
                    <input required type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="w-full rounded-lg border border-[#303a32] bg-[#0b100c] px-3 py-2.5 text-xs text-[#e6ebe6] outline-none focus:border-[#39875a]" />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs text-[#aab5ac]">Time</label>
                    <input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} className="w-full rounded-lg border border-[#303a32] bg-[#0b100c] px-3 py-2.5 text-xs text-[#e6ebe6] outline-none focus:border-[#39875a]" />
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs text-[#aab5ac]">Event type</label>
                  <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as EventType })} className="w-full rounded-lg border border-[#303a32] bg-[#0b100c] px-3 py-2.5 text-sm text-[#e6ebe6] outline-none focus:border-[#39875a]">
                    {eventTypes.map((type) => <option key={type} value={type}>{type}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs text-[#aab5ac]">Related person / business</label>
                  <input value={form.relatedParty} onChange={(e) => setForm({ ...form, relatedParty: e.target.value })} placeholder="Customer, supplier or contact" className="w-full rounded-lg border border-[#303a32] bg-[#0b100c] px-3 py-2.5 text-sm outline-none placeholder:text-[#59645b] focus:border-[#39875a]" />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs text-[#aab5ac]">Notes</label>
                  <textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Add details or reminders..." className="w-full resize-y rounded-lg border border-[#303a32] bg-[#0b100c] px-3 py-2.5 text-sm outline-none placeholder:text-[#59645b] focus:border-[#39875a]" />
                </div>
                <div className="flex gap-2 pt-1">
                  <button type="submit" className="flex-1 rounded-lg bg-[#1c6b43] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#247d50]">{editingId === null ? "Save event" : "Update event"}</button>
                  {editingId !== null && <button type="button" onClick={cancelEdit} className="rounded-lg border border-[#344038] px-4 py-2.5 text-xs text-[#c4cec5]">Cancel</button>}
                </div>
                {message && <p role="status" className="text-xs text-[#83d6a2]">{message}</p>}
              </form>
            </section>
          </div>

          <section className="mt-5 rounded-2xl border border-[#252d27] bg-[#101511] p-4 sm:p-5">
            <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-base font-semibold">All calendar events</h2>
                <p className="mt-1 text-xs text-[#778279]">Search and review your event register.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setView("Month")} className={`rounded-lg px-3 py-2 text-xs ${view === "Month" ? "bg-[#1b3424] text-[#8de0ac]" : "border border-[#303a32] text-[#9ca79e]"}`}>Month view</button>
                <button onClick={() => setView("List")} className={`rounded-lg px-3 py-2 text-xs ${view === "List" ? "bg-[#1b3424] text-[#8de0ac]" : "border border-[#303a32] text-[#9ca79e]"}`}>List view</button>
              </div>
            </div>
            <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_180px_180px]">
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, person or notes..." className="rounded-lg border border-[#303a32] bg-[#0b100c] px-3 py-2.5 text-xs outline-none placeholder:text-[#59645b] focus:border-[#39875a]" />
              <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="rounded-lg border border-[#303a32] bg-[#0b100c] px-3 py-2.5 text-xs text-[#dce3dc] outline-none">
                <option value="All">All event types</option>
                {eventTypes.map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-[#303a32] bg-[#0b100c] px-3 py-2.5 text-xs text-[#dce3dc] outline-none">
                <option value="Upcoming">Upcoming</option>
                <option value="Overdue">Overdue</option>
                <option value="Completed">Completed</option>
                <option value="All">All statuses</option>
              </select>
            </div>
            {view === "List" ? (
              <div className="space-y-2">
                {filteredEvents.length ? filteredEvents.map((event) => <EventRow key={event.id} event={event} />) : <p className="rounded-xl border border-dashed border-[#303a32] p-7 text-center text-sm text-[#7f8b81]">No events found.</p>}
              </div>
            ) : (
              <p className="rounded-lg bg-[#0b100c] px-3 py-3 text-xs text-[#7f8b81]">Month view is shown above. Use the filters here to narrow the events displayed on each date.</p>
            )}
          </section>

          <div className="mt-5 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
            <p className="text-xs font-semibold text-amber-200">Current integration status</p>
            <p className="mt-1 text-xs leading-5 text-[#a9b2a9]">Linked due dates are read directly from their source modules. General calendar events remain separate. Google Calendar sync, cross-device sync and background push notifications are planned for later phases.</p>
          </div>
        </div>
      </main>
    </AppLayout>
  );
}
