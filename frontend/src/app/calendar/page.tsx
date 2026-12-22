"use client";

import { useCallback, useEffect, useState } from "react";
import AppLayout from "@/components/AppLayout";
import { api, ApiError } from "@/lib/api";

type CalendarEvent = {
  id: string;
  title: string;
  date: string;
  time: string;
  event_type: string;
  related_party: string;
  completed: boolean;
};

const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-5";
const inputClass =
  "mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";
const buttonClass =
  "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#318c5b] disabled:opacity-50";

export default function CalendarPage() {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [eventType, setEventType] = useState("Payment Due");
  const [party, setParty] = useState("");
  const [message, setMessage] = useState("");

  const loadEvents = useCallback(async () => {
    try {
      setEvents(await api.get<CalendarEvent[]>("/api/calendar/events"));
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Failed to load events.");
    }
  }, []);

  useEffect(() => {
    setDate(new Date().toISOString().slice(0, 10));
    void loadEvents();
  }, [loadEvents]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post("/api/calendar/events", {
        title: title.trim(),
        date,
        event_type: eventType,
        related_party: party.trim(),
      });
      setTitle("");
      setParty("");
      setMessage("Event saved to PostgreSQL.");
      await loadEvents();
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Could not save event.");
    }
  }

  async function toggle(id: string) {
    await api.patch(`/api/calendar/events/${id}/toggle`);
    await loadEvents();
  }

  return (
    <AppLayout>
      <main className="mx-auto max-w-[1500px] space-y-6 p-7">
        <header>
          <p className="text-xs font-semibold tracking-[2px] text-[#64c990]">MANAGEMENT / CALENDAR</p>
          <h1 className="mt-2 text-2xl font-semibold text-[#f0f2ee]">Calendar &amp; Reminders</h1>
          <p className="mt-1 text-sm text-[#879188]">PostgreSQL-backed business events and due-date reminders.</p>
        </header>

        {message && (
          <div className="rounded-lg border border-[#304234] bg-[#131b15] px-4 py-3 text-sm text-[#b9e6c9]">
            {message}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form onSubmit={handleCreate} className={`${cardClass} space-y-3`}>
            <h2 className="text-base font-semibold text-[#f0f2ee]">New Event</h2>
            <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" required />
            <input className={inputClass} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            <select className={inputClass} value={eventType} onChange={(e) => setEventType(e.target.value)}>
              <option>Payment Due</option>
              <option>Delivery</option>
              <option>Follow-up</option>
              <option>Meeting</option>
              <option>Other</option>
            </select>
            <input className={inputClass} value={party} onChange={(e) => setParty(e.target.value)} placeholder="Related Party" />
            <button type="submit" className={buttonClass}>Add Event</button>
          </form>

          <section className={`${cardClass} lg:col-span-2`}>
            <h2 className="text-base font-semibold text-[#f0f2ee]">Scheduled Events</h2>
            <div className="mt-4 space-y-2">
              {events.length === 0 ? (
                <p className="text-sm text-[#879188]">No events scheduled.</p>
              ) : (
                events.map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between rounded-lg border border-[#252b26] bg-[#0d100e] p-3 text-sm">
                    <div>
                      <p className={`font-medium ${ev.completed ? "line-through text-[#687169]" : "text-[#f0f2ee]"}`}>
                        {ev.title}
                      </p>
                      <p className="text-xs text-[#879188]">{ev.date} · {ev.event_type} {ev.related_party ? `· ${ev.related_party}` : ""}</p>
                    </div>
                    <button onClick={() => void toggle(ev.id)} className="rounded-lg border border-[#303831] px-3 py-1.5 text-xs text-[#83d6a2]">
                      {ev.completed ? "Reopen" : "Complete"}
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </main>
    </AppLayout>
  );
}
