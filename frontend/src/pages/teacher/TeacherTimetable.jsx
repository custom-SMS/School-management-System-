import { useMemo, useState } from 'react';
import TeacherLayout from '../../components/TeacherLayout';
import { useTeacherTimetableQuery } from '../../queries/teacherPortalQueries';

const BASE_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const ALL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const BASE_HOURS = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00'];

// Pick a swatch colour by grade number for the block.
const gradeTone = (name) => {
  const n = Number(String(name || '').match(/\d+/)?.[0]) || 0;
  if (n <= 8) return { bar: 'bg-purple-500', bg: 'bg-purple-50', text: 'text-purple-700' };
  if (n <= 10) return { bar: 'bg-blue-500', bg: 'bg-blue-50', text: 'text-blue-700' };
  if (n === 11) return { bar: 'bg-amber-500', bg: 'bg-amber-50', text: 'text-amber-700' };
  return { bar: 'bg-emerald-500', bg: 'bg-emerald-50', text: 'text-emerald-700' };
};

const normalizeDay = (day) => {
  const raw = String(day || '').trim().toLowerCase();
  if (!raw) return '';
  return ALL_DAYS.find((d) => d.toLowerCase() === raw || d.slice(0, 3).toLowerCase() === raw) || String(day).trim();
};

const toHourKey = (t) => {
  const raw = String(t || '').trim();
  const match = raw.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
  if (!match) return raw ? `${raw.slice(0, 2).padStart(2, '0')}:00` : '';
  let hour = Number(match[1]);
  const meridiem = match[3]?.toUpperCase();
  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;
  return `${String(hour).padStart(2, '0')}:00`;
};

export default function TeacherTimetable() {
  const { data, isLoading: loading, isError: error } = useTeacherTimetableQuery();

  const slots = data?.timetable || [];
  const academicYear = data?.academicYear || null;

  const todayName = ALL_DAYS[(new Date().getDay() + 6) % 7];
  const [selectedDay, setSelectedDay] = useState(() => (BASE_DAYS.includes(todayName) ? todayName : 'Monday'));

  // Index slots by "Day|HH:00" as arrays so multiple sections/slots in the same hour all render,
  // and dynamically include any extra days (e.g. Saturday) or hours (e.g. 07:00, 16:00) present in data.
  const { grid, days, hours } = useMemo(() => {
    const map = {};
    const daySet = new Set(BASE_DAYS);
    const hourSet = new Set(BASE_HOURS);

    slots.forEach((s) => {
      const day = normalizeDay(s.dayOfWeek);
      const hour = toHourKey(s.startTime);
      if (!day || !hour) return;
      daySet.add(day);
      hourSet.add(hour);
      const key = `${day}|${hour}`;
      if (!map[key]) map[key] = [];
      map[key].push(s);
    });

    const orderedDays = [
      ...ALL_DAYS.filter((d) => daySet.has(d)),
      ...Array.from(daySet).filter((d) => !ALL_DAYS.includes(d)),
    ];
    const orderedHours = Array.from(hourSet).sort();

    return { grid: map, days: orderedDays, hours: orderedHours };
  }, [slots]);

  const totalHours = slots.length;
  const sections = new Set(slots.map((s) => s.class?.name)).size;
  const studentsImpacted = slots.reduce((sum, s) => sum + (s.class?.students?.length || 0), 0);

  return (
    <TeacherLayout searchPlaceholder="Search schedule...">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">Weekly Timetable</h1>
          <p className="text-sm text-slate-500">{academicYear?.name ? `Academic Year ${academicYear.name}` : 'Current academic year'}</p>
        </div>
        <button className="flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600">
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor"><path d="M6 2h12v6H6V2zM4 9h16a2 2 0 0 1 2 2v7h-4v4H6v-4H2v-7a2 2 0 0 1 2-2zm4 9v3h8v-5H8v2z" /></svg>
          Print Schedule
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        {loading ? (
          <div className="animate-pulse space-y-4 p-4">
            <div className="h-10 w-full rounded-lg bg-slate-100" />
            <div className="grid grid-cols-5 gap-3">
              {[1, 2, 3, 4, 5].map((col) => (
                <div key={col} className="space-y-3">
                  <div className="h-16 rounded-xl bg-slate-100" />
                  <div className="h-16 rounded-xl bg-slate-100" />
                  <div className="h-16 rounded-xl bg-slate-100" />
                </div>
              ))}
            </div>
          </div>
        ) : error ? (
          <div className="py-16 text-center">
            <p className="font-semibold text-rose-600">Could not load timetable data.</p>
            <p className="mt-1 text-sm text-slate-400">The server may be unavailable. Please refresh the page or try again later.</p>
          </div>
        ) : (
          <>
            {/* Mobile compact day-by-day view (no horizontal scrolling) */}
            <div className="md:hidden">
              <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1">
                {days.map((d) => {
                  const active = (days.includes(selectedDay) ? selectedDay : days[0]) === d;
                  const count = hours.reduce((sum, h) => sum + (grid[`${d}|${h}`]?.length || 0), 0);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setSelectedDay(d)}
                      className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                        active
                          ? 'bg-slate-900 text-white shadow-sm'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <span>{d.slice(0, 3)}</span>
                      {count > 0 && (
                        <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${active ? 'bg-white/20 text-white' : 'bg-white text-slate-700'}`}>
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {(() => {
                const activeDay = days.includes(selectedDay) ? selectedDay : days[0];
                const daySlots = hours.flatMap((h) =>
                  (grid[`${activeDay}|${h}`] || []).map((slot) => ({ ...slot, _hour: h }))
                );

                if (daySlots.length === 0) {
                  return (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-10 text-center">
                      <p className="text-sm font-semibold text-slate-500">No classes scheduled for {activeDay}</p>
                      <p className="mt-1 text-xs text-slate-400">Select another day above to view its periods.</p>
                    </div>
                  );
                }

                return (
                  <div className="space-y-2.5">
                    {daySlots.map((slot) => {
                      const tone = gradeTone(slot.class?.name);
                      return (
                        <div key={slot.id} className={`flex items-center gap-3 rounded-xl ${tone.bg} p-3`}>
                          <span className={`h-10 w-1 shrink-0 rounded-full ${tone.bar}`} />
                          <div className="min-w-0 flex-1">
                            <div className={`truncate text-[11px] font-bold uppercase tracking-wide ${tone.text}`}>
                              {slot.subject?.name || 'Class'}
                            </div>
                            <div className="truncate text-sm font-bold text-slate-900">
                              {slot.class?.name}{slot.section?.name ? ` (${slot.section.name})` : ''}
                            </div>
                            {slot.room && <div className="truncate text-xs text-slate-500">Room {slot.room}</div>}
                          </div>
                          <div className="shrink-0 rounded-lg bg-white/80 px-2.5 py-1.5 text-right text-[11px] font-bold text-slate-700 shadow-xs">
                            <div>{slot.startTime || slot._hour}</div>
                            {slot.endTime && <div className="text-[10px] font-medium text-slate-400">{slot.endTime}</div>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* Desktop weekly grid */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[820px] border-collapse">
              <thead>
                <tr>
                  <th className="w-20 border-b border-slate-100 p-2"></th>
                  {days.map((d) => (
                    <th key={d} className="border-b border-slate-100 p-3 text-center text-xs font-bold uppercase tracking-wide text-slate-500">{d}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {hours.map((h) => (
                  <tr key={h}>
                    <td className="border-r border-slate-100 p-2 align-top text-xs font-semibold text-slate-400">{h}</td>
                    {days.map((d) => {
                      const cellSlots = grid[`${d}|${h}`] || [];
                      if (h === '12:00' && cellSlots.length === 0) {
                        return <td key={d} className="border border-slate-50 p-1"><div className="rounded-md bg-slate-50 py-4 text-center text-[10px] font-bold uppercase tracking-widest text-slate-300">Lunch</div></td>;
                      }
                      if (cellSlots.length === 0) return <td key={d} className="border border-slate-50 p-1 h-16"></td>;
                      return (
                        <td key={d} className="border border-slate-50 p-1 align-top">
                          <div className="space-y-1">
                            {cellSlots.map((slot) => {
                              const tone = gradeTone(slot.class?.name);
                              return (
                                <div key={slot.id} className={`flex h-full gap-2 rounded-lg ${tone.bg} p-2`}>
                                  <span className={`w-1 rounded-full ${tone.bar}`} />
                                  <div className="min-w-0">
                                    <div className={`truncate text-[10px] font-bold uppercase ${tone.text}`}>{slot.subject?.name || 'Class'}</div>
                                    <div className="truncate text-sm font-bold text-slate-900">{slot.class?.name}</div>
                                    {slot.room && <div className="truncate text-xs text-slate-400">Room {slot.room}</div>}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Legend + summary */}
      <div className="mt-6 grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-[1fr_2fr]">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-400">Color Code by Grade</h3>
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-1 sm:text-sm">
            <div className="flex items-center gap-2"><span className="h-3 w-3 shrink-0 rounded-full bg-purple-500" /> KG &amp; Grade 1–8</div>
            <div className="flex items-center gap-2"><span className="h-3 w-3 shrink-0 rounded-full bg-blue-500" /> Grade 9–10</div>
            <div className="flex items-center gap-2"><span className="h-3 w-3 shrink-0 rounded-full bg-amber-500" /> Grade 11</div>
            <div className="flex items-center gap-2"><span className="h-3 w-3 shrink-0 rounded-full bg-emerald-500" /> Grade 12</div>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-6">
            <div className="text-[10px] font-semibold uppercase text-slate-400 sm:text-xs">Total Slots</div>
            <div className="mt-1 text-xl font-black text-slate-900 sm:text-2xl">{totalHours}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-6">
            <div className="text-[10px] font-semibold uppercase text-slate-400 sm:text-xs">Total Sections</div>
            <div className="mt-1 text-xl font-black text-slate-900 sm:text-2xl">{sections}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-6">
            <div className="text-[10px] font-semibold uppercase text-slate-400 sm:text-xs">Students Impacted</div>
            <div className="mt-1 text-xl font-black text-slate-900 sm:text-2xl">{studentsImpacted}</div>
          </div>
        </div>
      </div>
    </TeacherLayout>
  );
}
