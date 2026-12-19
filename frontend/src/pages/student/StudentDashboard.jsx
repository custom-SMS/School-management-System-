import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from '../../api/axios';
import StudentLayout from '../../components/StudentLayout';
import { useLanguage } from '../../context/LanguageContext';

const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const baseWeekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const weekendDays = ['Saturday', 'Sunday'];

const SLOT_TONES = [
  { bar: 'bg-amber-500', bg: 'bg-amber-50', text: 'text-amber-700' },
  { bar: 'bg-emerald-500', bg: 'bg-emerald-50', text: 'text-emerald-700' },
  { bar: 'bg-blue-500', bg: 'bg-blue-50', text: 'text-blue-700' },
];

function getSlotTone(label) {
  const str = String(label || '');
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return SLOT_TONES[hash % SLOT_TONES.length];
}

function buildTimetableGrid(slots) {
  const presentDays = new Set(slots.map((s) => s.dayOfWeek).filter(Boolean));
  const days = [
    ...baseWeekdays,
    ...weekendDays.filter((d) => presentDays.has(d)),
  ];

  const periodMap = new Map();
  const slotMap = new Map();

  for (const slot of slots) {
    const startTime = slot.startTime || '';
    const endTime = slot.endTime || '';
    const periodKey = `${startTime}|${endTime}`;
    if (!periodMap.has(periodKey)) {
      periodMap.set(periodKey, { key: periodKey, startTime, endTime });
    }
    const cellKey = `${slot.dayOfWeek}|${periodKey}`;
    if (!slotMap.has(cellKey)) slotMap.set(cellKey, []);
    slotMap.get(cellKey).push(slot);
  }

  const periods = [...periodMap.values()].sort(
    (a, b) => a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime)
  );

  return { days, periods, slotMap };
}

function FetchError({ onRetry, t }) {
  return (
    <div className="mt-6 rounded-2xl border border-red-200 bg-[#fdf3f2] p-8 text-center text-[#c53929]">
      <svg className="mx-auto mb-3 h-10 w-10 text-[#e0726b]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
      </svg>
      <p className="text-base font-bold text-[#c53929]">{t('couldNotLoadDashboard')}</p>
      <p className="mt-1 text-xs text-[#66889a]">{t('serverUnavailable')}</p>
      <button onClick={onRetry} className="mt-4 rounded-full bg-[#3b6b82] px-5 py-2 text-xs font-bold text-white transition hover:bg-[#203e4f]">{t('retry')}</button>
    </div>
  );
}

export default function StudentDashboard() {
  const { t } = useLanguage();
  const [stats, setStats] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [timetable, setTimetable] = useState([]);
  const [gradingSettings, setGradingSettings] = useState({ gpaEnabled: false, passMark: 50 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = () => {
    setLoading(true);
    setError(false);
    let statsOk = false;
    const p1 = axios.get('/stats/student/me')
      .then((r) => { setStats(r.data); statsOk = true; })
      .catch(() => { });
    const p2 = axios.get('/timetables/student/me')
      .then((r) => setTimetable(r.data?.timetable || []))
      .catch(() => { });
    const p3 = axios.get('/settings/public')
      .then((r) => setGradingSettings(r.data?.grading || { gpaEnabled: false, passMark: 50 }))
      .catch(() => { });
    const p4 = axios.get('/students/me/subjects')
      .then((r) => setSubjects(r.data?.subjects || []))
      .catch(() => { });
    Promise.all([p1, p2, p3, p4]).finally(() => {
      if (!statsOk) setError(true);
      setLoading(false);
    });
  };

  useEffect(load, []);

  const name = stats?.profile?.user?.name || t('student');
  const firstName = name.split(' ')[0];
  const grades = stats?.grades || [];
  const attendanceRate = stats?.attendanceRate ?? 0;

  const allComplete = subjects.length > 0 && subjects.every((s) =>
    s.allAssessmentsGraded !== undefined
      ? Boolean(s.allAssessmentsGraded)
      : (s.latestPercentage != null && Number.isFinite(Number(s.latestPercentage)))
  );
  const avgPct = allComplete
    ? subjects.reduce((sum, s) => sum + Number(s.latestPercentage), 0) / subjects.length
    : null;
  const gpa = avgPct != null ? (avgPct / 100 * 4).toFixed(2) : null;
  const passStatus = avgPct != null ? (avgPct >= gradingSettings.passMark ? t('pass') : t('fail')) : 'Incomplete';

  const todayName = dayNames[new Date().getDay()] || 'Monday';
  const { days: timetableDays, periods: timetablePeriods, slotMap: timetableSlotMap } = useMemo(
    () => buildTimetableGrid(timetable),
    [timetable]
  );

  const statusLabel = (status) => {
    if (status === 'Absent') return t('absent');
    if (status === 'Late') return t('late');
    if (status === 'Present') return t('present');
    if (status === 'Permission') return t('permission');
    return status || t('absent');
  };

  return (
    <StudentLayout searchPlaceholder={t('searchPlaceholder')}>
      {/* Hero Card */}
      <div className="rounded-2xl bg-[#203e4f] p-6 sm:p-8 text-white shadow-md relative overflow-hidden">
        <div className="relative z-10">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{t('helloStudent', { name: firstName })}</h1>
          <p className="mt-1 text-xs sm:text-sm text-[#cbe1eb]">{t('readyToStudy')}</p>
          <Link to="/student/academics" className="mt-5 inline-block rounded-full bg-white px-5 py-2.5 text-xs font-bold text-[#203e4f] shadow-md transition hover:bg-slate-100">
            {t('viewAcademics')}
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="mt-6 flex flex-col items-center py-20 text-[#63889b]">
          <div className="mb-3 h-8 w-8 animate-spin rounded-full border-4 border-[#d8e6ed] border-t-[#203e4f]" />
          {t('loadingDashboard')}
        </div>
      ) : error ? (
        <FetchError onRetry={load} t={t} />
      ) : (
        <>
          {/* GPA/Score + Attendance */}
          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
            {gradingSettings.gpaEnabled ? (
              <div className="rounded-2xl border border-[#d8e6ed] bg-white p-6 text-center shadow-sm">
                <div className="text-xs font-bold uppercase tracking-wider text-[#63889b]">{t('currentGpa')}</div>
                {gpa != null ? (
                  <>
                    <div className="mx-auto mt-3 flex h-24 w-24 items-center justify-center rounded-full border-4 border-[#203e4f] bg-[#f0f6f9] text-2xl font-black text-[#203e4f] shadow-inner">{gpa}</div>
                    <div className="mt-3 text-xs font-medium text-[#66889a]">{t('basedOnSubjects', { count: subjects.length, plural: subjects.length === 1 ? '' : 's' })}</div>
                  </>
                ) : (
                  <>
                    <div className="mx-auto mt-3 flex h-24 w-24 items-center justify-center rounded-full border-4 border-[#e2edf2] text-sm font-bold text-[#88a7b8]">—</div>
                    <div className="mt-3 text-xs font-medium text-[#66889a]">{t('pendingGrades')}</div>
                  </>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-[#d8e6ed] bg-white p-6 text-center shadow-sm">
                <div className="text-xs font-bold uppercase tracking-wider text-[#63889b]">{t('averageScore')}</div>
                {avgPct != null ? (
                  <>
                    <div className="mx-auto mt-3 flex h-24 w-24 items-center justify-center rounded-full border-4 border-[#203e4f] bg-[#f0f6f9] text-2xl font-black text-[#203e4f] shadow-inner">{avgPct.toFixed(0)}%</div>
                    <div className={`mt-2 text-xs font-bold ${passStatus === t('pass') ? 'text-[#2d7a64]' : 'text-[#c53929]'}`}>{t('statusLabel', { status: passStatus })}</div>
                    <div className="mt-0.5 text-xs text-[#66889a]">{t('passMarkLabel', { mark: gradingSettings.passMark })}</div>
                  </>
                ) : (
                  <>
                    <div className="mx-auto mt-3 flex h-24 w-24 items-center justify-center rounded-full border-4 border-[#e2edf2] text-sm font-bold text-[#88a7b8]">—</div>
                    <div className="mt-3 text-xs font-medium text-[#66889a]">{t('pendingGrades')}</div>
                  </>
                )}
              </div>
            )}

            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#d8e6ed] bg-white p-6 text-center shadow-sm">
              <div className="text-xs font-bold uppercase tracking-wider text-[#63889b]">{t('attendance')}</div>
              <div className="mt-2 text-3xl font-black text-[#203e4f]">{attendanceRate}%</div>
              <div className="mt-1 text-xs font-medium text-[#66889a]">{attendanceRate >= 90 ? t('excellentConsistency') : t('keepItUp')}</div>
            </div>
          </div>

          {/* Timetable (half page) + Recent grades (other half) */}
          <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
            {/* Timetable */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#203e4f]">{t('timetable')}</h2>
              </div>
              {timetable.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#66889a]">{t('noTimetable')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[440px] border-collapse">
                    <thead>
                      <tr>
                        <th className="w-12 border-b border-slate-100 p-1.5 text-left">
                          <span className="sr-only">{t('time')}</span>
                        </th>
                        {timetableDays.map((day) => {
                          const isToday = day === todayName;
                          return (
                            <th
                              key={day}
                              className={`border-b border-slate-100 px-1.5 py-2 text-center text-[10px] font-bold uppercase tracking-wide ${
                                isToday ? 'bg-slate-50/80 text-[#203e4f]' : 'text-slate-500'
                              }`}
                            >
                              {day}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {timetablePeriods.map((period) => (
                        <tr key={period.key}>
                          <td className="border-r border-slate-100 px-1.5 py-1.5 align-top text-[10px] font-semibold text-slate-400 whitespace-nowrap">
                            <div>{period.startTime}</div>
                            {period.endTime && (
                              <div className="text-[9px] font-normal text-slate-300">{period.endTime}</div>
                            )}
                          </td>
                          {timetableDays.map((day) => {
                            const isToday = day === todayName;
                            const cellSlots = timetableSlotMap.get(`${day}|${period.key}`) || [];
                            return (
                              <td
                                key={`${day}|${period.key}`}
                                className={`border border-slate-50 p-1 align-top ${
                                  isToday ? 'bg-slate-50/40' : ''
                                }`}
                              >
                                {cellSlots.length === 0 ? (
                                  <div className="h-9" />
                                ) : (
                                  <div className="space-y-1">
                                    {cellSlots.map((slot, idx) => {
                                      const title = slot.subject?.name || slot.class?.name || 'Class';
                                      const subtitle = [
                                        slot.subject?.name ? slot.class?.name : null,
                                        slot.section?.name,
                                        slot.room ? `${t('room')} ${slot.room}` : null,
                                      ].filter(Boolean).join(' · ');
                                      const tone = getSlotTone(title);
                                      return (
                                        <div
                                          key={slot.id || idx}
                                          title={subtitle ? `${title} — ${subtitle}` : title}
                                          className={`flex gap-1.5 rounded-lg ${tone.bg} px-2 py-1.5`}
                                        >
                                          <span className={`w-1 shrink-0 rounded-full ${tone.bar}`} />
                                          <div className="min-w-0">
                                            <div className={`truncate text-[9px] font-bold uppercase leading-tight ${tone.text}`}>
                                              {title}
                                            </div>
                                            {subtitle && (
                                              <div className="truncate text-[11px] font-bold leading-tight text-slate-900">
                                                {subtitle}
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Recent grades */}
            <section className="rounded-2xl border border-[#d8e6ed] bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-bold text-[#203e4f]">{t('recentGradesLabel')}</h2>
                <Link to="/student/academics" className="text-xs font-bold text-[#3b6b82] hover:underline">{t('viewAll')}</Link>
              </div>
              <div className="divide-y divide-[#edf3f6]">
                {grades.slice(0, 5).map((g, i) => {
                  const pct = Number(g.percentage || 0);
                  return (
                    <div key={g._id || i} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex items-center gap-3">
                        <span className={`flex h-9 w-9 items-center justify-center rounded-lg text-xs font-black ${
                          pct >= 80 ? 'bg-[#dcf5eb] text-[#2d7a64]' : pct >= 60 ? 'bg-amber-50 text-amber-700' : 'bg-[#fdf3f2] text-[#c53929]'
                        }`}>
                          {pct.toFixed(0)}
                        </span>
                        <div>
                          <div className="text-xs font-bold text-[#203e4f]">{g.subject || t('subject')}</div>
                          <div className="text-[11px] text-[#66889a]">{g.examName || g.class || ''}</div>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs font-extrabold text-[#203e4f]">{pct.toFixed(0)}/100</div>
                        <div className="text-[10px] text-[#66889a]">{g.class || ''}</div>
                      </div>
                    </div>
                  );
                })}
                {grades.length === 0 && <p className="py-8 text-center text-xs text-[#66889a]">{t('noGradesYet')}</p>}
              </div>
            </section>
          </div>

          {/* Attendance history */}
          <section className="mt-6 rounded-2xl border border-[#d8e6ed] bg-white p-6 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-[#203e4f]">{t('attendanceHistory')}</h2>
              <Link to="/student/attendance" className="text-xs font-bold text-[#3b6b82] hover:underline">{t('viewFullHistory')}</Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e2edf2] text-[10px] font-bold uppercase tracking-wider text-[#63889b]">
                    <th className="py-2.5 pr-4">{t('date')}</th>
                    <th className="py-2.5 pr-4">{t('status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f6f9]">
                  {(stats?.attendance || []).slice(0, 8).map((a, i) => (
                    <tr key={i} className="hover:bg-[#f7fafc]">
                      <td className="py-2.5 pr-4 font-bold text-[#203e4f]">{a.date ? new Date(a.date).toLocaleDateString() : '—'}</td>
                      <td className="py-2.5 pr-4">
                        <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          a.status === 'Absent' ? 'bg-[#fdf3f2] text-[#c53929]' : a.status === 'Late' ? 'bg-amber-50 text-amber-700' : 'bg-[#dcf5eb] text-[#2d7a64]'
                        }`}>
                          {statusLabel(a.status).toUpperCase()}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {(stats?.attendance || []).length === 0 && (
                    <tr><td colSpan="2" className="py-8 text-center text-xs text-[#66889a]">{t('noAttendanceRecordsAvail')}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </StudentLayout>
  );
}