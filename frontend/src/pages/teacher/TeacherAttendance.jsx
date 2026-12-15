import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import axios from '../../api/axios';
import { toast } from 'react-toastify';
import { useAuth } from '../../hooks/useAuth';
import TeacherLayout from '../../components/TeacherLayout';

const STATUSES = ['Present', 'Absent', 'Late'];

function todayString() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function daysDiff(dateStr) {
  const target = new Date(dateStr);
  target.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((today - target) / (1000 * 60 * 60 * 24));
}

export default function TeacherAttendance() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const [classes, setClasses] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [date, setDate] = useState(todayString());
  const [attendance, setAttendance] = useState({});
  const [saving, setSaving] = useState(false);
  const [classesError, setClassesError] = useState(false);
  const [sessionInfo, setSessionInfo] = useState(null); // { exists, ageDays, isAutoLocked }
  const [loadingSession, setLoadingSession] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  // Keep a ref to latest students so fetch callback can use it
  const studentsRef = useRef([]);

  // --- Load assigned classes ---
  useEffect(() => {
    const endpoint = user?.role === 'Admin' ? '/assignments' : '/assignments/me';
    axios
      .get(endpoint)
      .then((res) => {
        const list = Array.from(
          new Map(
            (res.data || []).map((a) => a.class).filter(Boolean).map((k) => [k._id, k]),
          ).values(),
        );
        setClasses(list);
        if (list.length) setSelectedClassId((c) => c || list[0]._id);
        try {
          const qp = new URLSearchParams(window.location.search);
          const qClass = qp.get('classId');
          const qSection = qp.get('sectionId');
          if (qClass && list.some((l) => l._id === qClass)) setSelectedClassId(qClass);
          if (qSection) setSelectedSectionId(qSection);
        } catch (_) { /* ignore */ }
      })
      .catch((err) => {
        setClassesError(true);
        toast.error(err.response?.data?.message || 'Failed to load classes');
      });
  }, [user]);

  const selectedClass = classes.find((k) => k._id === selectedClassId);
  const students = useMemo(() => selectedClass?.students || [], [selectedClass]);

  // Keep ref updated
  useEffect(() => { studentsRef.current = students; }, [students]);

  // --- Fetch existing session info whenever class or date changes ---
  useEffect(() => {
    if (!selectedClassId || !date) {
      setSessionInfo(null);
      return;
    }

    let cancelled = false;
    setLoadingSession(true);

    (async () => {
      try {
        const regRes = await axios.get('/classroom/attendance/register', {
          params: { classId: selectedClassId, startDate: date, endDate: date },
        });
        if (cancelled) return;

        const regData = regRes.data;
        const hasSession = (regData?.dates || []).some((col) => col.date === date && col.hasSession);

        if (hasSession && (regData?.students || []).length > 0) {
          // Load existing marks into attendance
          const marks = {};
          regData.students.forEach((st) => {
            const status = st.marksByDate?.[date];
            marks[st.id] = status === 'P' ? 'Present' : status === 'A' ? 'Absent' : status === 'L' ? 'Late' : 'Present';
          });
          setAttendance(marks);
        } else {
          // Fresh session — default everyone to Present
          const initial = {};
          studentsRef.current.forEach((s) => { initial[s._id] = 'Present'; });
          setAttendance(initial);
        }

        const diff = daysDiff(date);
        setSessionInfo({ exists: hasSession, ageDays: diff, isAutoLocked: diff > 7 });
      } catch (_) {
        if (cancelled) return;
        // Fallback: just compute lock status from date, reset attendance
        const diff = daysDiff(date);
        setSessionInfo({ exists: false, ageDays: diff, isAutoLocked: diff > 7 });
        const initial = {};
        studentsRef.current.forEach((s) => { initial[s._id] = 'Present'; });
        setAttendance(initial);
      } finally {
        if (!cancelled) setLoadingSession(false);
      }
    })();

    return () => { cancelled = true; };
  }, [selectedClassId, date]);

  // When students change without a session load (initial class selection), seed attendance
  useEffect(() => {
    setAttendance((prev) => {
      const hasExisting = students.some((s) => prev[s._id] != null);
      if (hasExisting) return prev;
      const initial = {};
      students.forEach((s) => { initial[s._id] = 'Present'; });
      return initial;
    });
  }, [students]);

  const counts = useMemo(() => {
    const c = { Present: 0, Absent: 0, Late: 0 };
    Object.values(attendance).forEach((v) => { if (c[v] != null) c[v] += 1; });
    return c;
  }, [attendance]);

  const setAll = (status) => {
    const next = {};
    students.forEach((s) => { next[s._id] = status; });
    setAttendance(next);
  };

  const isLocked = !!(sessionInfo?.isAutoLocked);
  const isFuture = date > todayString();

  const handleSubmit = async () => {
    if (!selectedClassId) return toast.error('Select a class first.');
    if (isFuture) return toast.error('Cannot record attendance for a future date.');
    if (isLocked) return toast.error('This session is locked. Ask the SuperAdmin to unlock it.');
    setSaving(true);
    try {
      const records = students.map((s) => ({
        student: s._id,
        status: attendance[s._id] || 'Present',
      }));
      await axios.post('/classroom/attendance', {
        classId: selectedClassId,
        date,
        records,
        teacherId: user._id || user.id,
      });
      toast.success(sessionInfo?.exists ? 'Attendance updated!' : 'Attendance submitted!');
      // Refresh session info so badge updates
      const diff = daysDiff(date);
      setSessionInfo((prev) => ({ ...prev, exists: true, ageDays: diff }));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save attendance');
    } finally {
      setSaving(false);
    }
  };

  const toneFor = (status, active) => {
    if (!active) return 'bg-white text-slate-500 hover:bg-slate-50';
    if (status === 'Present') return 'bg-slate-900 text-white';
    if (status === 'Absent') return 'bg-rose-600 text-white';
    return 'bg-amber-500 text-white';
  };

  const sessionLabel = isLocked
    ? '🔒 Locked'
    : sessionInfo?.exists
    ? '✏️ Editing'
    : sessionInfo
    ? '🆕 New Session'
    : null;

  const sessionBadgeClass = isLocked
    ? 'bg-amber-100 text-amber-700'
    : sessionInfo?.exists
    ? 'bg-indigo-100 text-indigo-700'
    : 'bg-emerald-100 text-emerald-700';

  return (
    <TeacherLayout searchPlaceholder="Search students...">
      {/* Controls */}
      <div className="mb-5 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="grid grid-cols-1 gap-3 lg:flex lg:flex-wrap lg:items-end lg:gap-4">
          <div className="lg:min-w-[240px]">
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Class / Section
            </label>
            <select
              value={selectedClassId}
              onChange={(e) => { setSelectedClassId(e.target.value); setCurrentPage(1); }}
              className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700 outline-none focus:border-slate-400 focus:bg-white"
            >
              <option value="">Select class</option>
              {classes.map((k) => (
                <option key={k._id} value={k._id}>
                  {k.name} {k.stream ? `(${k.stream})` : ''}{k.subject ? ` - ${k.subject}` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:flex lg:items-end lg:gap-4">
            <div className="min-w-0">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Subject
              </label>
              <div className="mt-1 flex h-10 items-center truncate rounded-lg border border-slate-200/70 bg-slate-50 px-3 text-sm font-semibold text-slate-700">
                {selectedClass?.subject || '—'}
              </div>
            </div>
            <div className="min-w-0">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Date
              </label>
              <input
                type="date"
                value={date}
                max={todayString()}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700 outline-none focus:border-slate-400 focus:bg-white"
              />
            </div>
          </div>

          <div className={`grid gap-2.5 pt-1 lg:ml-auto lg:flex lg:items-center lg:pt-0 ${isLocked ? 'grid-cols-1' : 'grid-cols-2'}`}>
            <Link
              to={selectedClassId ? `/teacher/attendance-records?classId=${selectedClassId}` : '/teacher/attendance-records'}
              className={`flex h-10 items-center justify-center gap-2 rounded-lg border px-4 text-xs sm:text-sm font-bold transition ${
                selectedClassId
                  ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  : 'pointer-events-none border-slate-200 bg-slate-100 text-slate-400'
              }`}
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor">
                <path d="M4 5a2 2 0 0 1 2-2h9l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5zm2 0v14h12V9h-4V5H6zm2 7h8v2H8v-2zm0-4h5v2H8V8zm0 8h8v2H8v-2z" />
              </svg>
              <span>View Records</span>
            </Link>
            {!isLocked && (
              <button
                type="button"
                onClick={() => setAll('Present')}
                className="flex h-10 items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-xs sm:text-sm font-bold text-white transition hover:bg-slate-800"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" />
                </svg>
                <span>Mark All Present</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Lock banner */}
      {isLocked && (
        <div className="mb-6 flex items-start gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 shadow-sm">
          <div className="mt-0.5 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-amber-100 text-xl">
            🔒
          </div>
          <div className="flex-1">
            <div className="text-sm font-bold text-amber-900">Attendance Session Locked</div>
            <div className="mt-1 text-sm text-amber-700">
              This date is{' '}
              <strong>{sessionInfo?.ageDays} day{sessionInfo?.ageDays !== 1 ? 's' : ''} old</strong>{' '}
              and has been automatically locked after 7 days.
              {sessionInfo?.exists ? ' The existing records are shown below in read-only mode.' : ''}
            </div>
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-700">
              ℹ️ Contact your SuperAdmin → Attendance Governance → Approve Unlock
            </div>
          </div>
        </div>
      )}

      {/* Editing notice */}
      {!isLocked && sessionInfo?.exists && (
        <div className="mb-6 flex items-center gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 px-5 py-3 shadow-sm">
          <span className="text-lg">✏️</span>
          <span className="text-sm font-semibold text-indigo-800">
            Editing existing attendance for{' '}
            <strong>
              {new Date(date + 'T12:00:00').toLocaleDateString('en-US', {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })}
            </strong>.
            {' '}Changes will overwrite the current records.
          </span>
        </div>
      )}

      {/* Compact summary bar */}
      <div className="mb-5 grid grid-cols-4 divide-x divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="px-3 py-3 sm:px-5 sm:py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Total</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-slate-900 sm:text-2xl">{students.length}</div>
        </div>
        <div className="px-3 py-3 sm:px-5 sm:py-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            <span>Present</span>
          </div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-emerald-600 sm:text-2xl">{counts.Present}</div>
        </div>
        <div className="px-3 py-3 sm:px-5 sm:py-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
            <span>Absent</span>
          </div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-rose-600 sm:text-2xl">{counts.Absent}</div>
        </div>
        <div className="px-3 py-3 sm:px-5 sm:py-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            <span>Late</span>
          </div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-amber-600 sm:text-2xl">{counts.Late}</div>
        </div>
      </div>

      {/* Register */}
      <div className={`rounded-2xl border bg-white p-6 shadow-sm transition ${isLocked ? 'border-amber-200' : 'border-slate-200'}`}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">Student Register</h2>
          <div className="flex items-center gap-2">
            {loadingSession && (
              <span className="text-xs font-medium text-slate-400 animate-pulse">Loading…</span>
            )}
            {!loadingSession && sessionLabel && (
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${sessionBadgeClass}`}>
                {sessionLabel}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {classesError ? (
            <div className="col-span-full py-12 text-center text-sm font-semibold text-rose-500">
              Failed to load classes or students.
            </div>
          ) : !selectedClass ? (
            <div className="col-span-full py-12 text-center text-slate-400">
              Select a class to mark attendance.
            </div>
          ) : students.length === 0 ? (
            <div className="col-span-full py-12 text-center text-slate-400">
              No students in this class.
            </div>
          ) : (() => {
            const totalPages = Math.max(1, Math.ceil(students.length / pageSize));
            const safePage = Math.min(currentPage, totalPages);
            const startIndex = (safePage - 1) * pageSize;
            const paginatedStudents = students.slice(startIndex, startIndex + pageSize);
            return (
              <>
                {paginatedStudents.map((s) => (
                  <div
                    key={s._id}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition ${
                      isLocked ? 'border-slate-100 bg-slate-50/50' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-500">
                        {(s.user?.name || 'NA').split(' ').map((x) => x[0]).slice(0, 2).join('')}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-slate-900">{s.user?.name || 'Student'}</div>
                        <div className="text-xs text-slate-400">ID: {s.studentId}</div>
                      </div>
                    </div>
                    <div className={`flex shrink-0 overflow-hidden rounded-lg border text-xs font-bold uppercase ${isLocked ? 'border-slate-100 pointer-events-none opacity-60' : 'border-slate-200'}`}>
                      {STATUSES.map((st) => (
                        <button
                          key={st}
                          type="button"
                          aria-label={st}
                          title={st}
                          disabled={isLocked}
                          onClick={() => setAttendance((a) => ({ ...a, [s._id]: st }))}
                          className={`px-3 py-2 text-center transition ${toneFor(st, attendance[s._id] === st)}`}
                        >
                          <span className="sm:hidden">{st[0]}</span>
                          <span className="hidden sm:inline">{st}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </>
            );
          })()}
        </div>

        {students.length > 0 && (() => {
          const totalPages = Math.max(1, Math.ceil(students.length / pageSize));
          const safePage = Math.min(currentPage, totalPages);
          const startIndex = (safePage - 1) * pageSize;
          return (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs text-slate-500">
              <div className="flex items-center gap-2">
                <span>
                  Showing <strong className="text-slate-700">{startIndex + 1}</strong>–
                  <strong className="text-slate-700">{Math.min(startIndex + pageSize, students.length)}</strong> of{' '}
                  <strong className="text-slate-700">{students.length}</strong> students
                </span>
                <select
                  aria-label="Students per page"
                  value={pageSize}
                  onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 outline-none"
                >
                  <option value={15}>15 / page</option>
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                </select>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="px-2 font-semibold text-slate-700">
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          );
        })()}

        <div className="mt-6 flex items-center justify-between">
          <span className="text-xs text-slate-400">
            {isLocked
              ? '🔒 Read-only — session is locked'
              : sessionInfo?.exists
              ? '✏️ Editing existing session — submit to overwrite'
              : 'Submit to record attendance'}
          </span>
          <button
            onClick={handleSubmit}
            disabled={saving || students.length === 0 || isLocked || isFuture}
            className="flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-sm font-bold text-white transition hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
              <path d="M5 3h11l5 5v13H5V3zm2 2v5h8V7.8L13.2 5H7zm0 9v5h10v-5H7z" />
            </svg>
            {saving ? 'Saving…' : sessionInfo?.exists ? 'Update Attendance' : 'Submit Attendance'}
          </button>
        </div>
      </div>
    </TeacherLayout>
  );
}
