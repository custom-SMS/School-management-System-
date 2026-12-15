import { useEffect, useState } from 'react';
import axios from '../../api/axios';
import TeacherLayout from '../../components/TeacherLayout';
import { Link } from 'react-router-dom';

export default function Homeroom() {
  const [homerooms, setHomerooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    axios.get('/stats/teacher/me')
      .then((r) => {
        if (!active) return;
        const classes = r.data?.classSummaries || [];
        const hms = classes.filter((c) => c.isHomeroom) || [];
        // Deduplicate by classId to prevent duplicate cards
        const uniqueHomerooms = new Map();
        hms.forEach((hm) => {
          if (!uniqueHomerooms.has(hm.classId)) {
            uniqueHomerooms.set(hm.classId, hm);
          }
        });
        setHomerooms(Array.from(uniqueHomerooms.values()));
      })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  return (
    <TeacherLayout searchPlaceholder="Search students...">
      <div className="mb-6">
        <h1 className="text-3xl font-black tracking-tight text-slate-900">Homeroom</h1>
        <p className="text-sm text-slate-500">Overview of classes where you are assigned as the homeroom teacher.</p>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2].map((i) => (
            <div key={i} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="h-6 w-36 rounded bg-slate-200" />
              <div className="mt-2 h-4 w-24 rounded bg-slate-100" />
              <div className="mt-6 flex justify-between">
                <div className="h-10 w-28 rounded-xl bg-slate-100" />
                <div className="h-10 w-28 rounded-xl bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
          <p className="font-semibold text-rose-700">Could not load homeroom data.</p>
          <p className="mt-1 text-sm text-rose-500">The server may be unavailable. Please refresh the page or try again later.</p>
        </div>
      ) : homerooms.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center text-slate-400">You are not assigned as a homeroom teacher for any class.</div>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {homerooms.map((hm) => (
            <div key={hm.classId} className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate text-lg font-bold text-slate-900 sm:text-xl">
                    {hm.sectionName ? `${hm.className} — ${hm.sectionName}` : hm.className}
                    {hm.stream ? ` (${hm.stream})` : ''}
                  </h3>
                  <p className="mt-0.5 text-xs font-medium text-slate-500 sm:text-sm">{hm.subject || '—'}</p>
                </div>
                <span className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold tabular-nums text-slate-700">
                  {hm.studentCount || 0} Students
                </span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                <Link
                  to={`/teacher/attendance?classId=${hm.classId}${hm.sectionId ? `&sectionId=${hm.sectionId}` : ''}`}
                  className="col-span-2 flex h-10 items-center justify-center rounded-lg bg-[#203e4f] px-3 text-xs font-bold text-white shadow-xs transition hover:bg-[#172d3a] sm:col-span-1 sm:text-sm"
                >
                  Open Attendance
                </Link>
                <Link
                  to={`/teacher/homeroom/grade-review?classId=${hm.classId}${hm.sectionId ? `&sectionId=${hm.sectionId}` : ''}`}
                  className="flex h-10 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-50 sm:text-sm"
                >
                  Review Grades
                </Link>
                <Link
                  to={`/teacher/homeroom/report-cards?classId=${hm.classId}${hm.sectionId ? `&sectionId=${hm.sectionId}` : ''}`}
                  className="flex h-10 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-50 sm:text-sm"
                >
                  Report Cards
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </TeacherLayout>
  );
}
