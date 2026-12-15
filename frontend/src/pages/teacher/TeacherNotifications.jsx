import { useState, useEffect, useMemo } from 'react';
import axios from '../../api/axios';
import { toast } from 'react-toastify';
import TeacherLayout from '../../components/TeacherLayout';

export default function TeacherNotifications() {
  const [assignments, setAssignments] = useState([]);
  const [students, setStudents] = useState([]);
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);
  const [recipient, setRecipient] = useState('parents'); // parents | students | both
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  // UI-only search, class filter, and pagination for student choice
  const [searchQuery, setSearchQuery] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 12;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    axios.get('/assignments/me').then(res => {
      if (!active) return;
      const list = res.data || [];
      setAssignments(list);
      // derive students with class metadata for display/filtering
      const studentsList = [];
      list.forEach(a => {
        const cls = a.class;
        (cls?.students || []).forEach(s => {
          studentsList.push({
            ...s,
            _classId: cls?.id || cls?._id || '',
            _className: cls?.name || '',
            _classStream: cls?.stream || '',
          });
        });
      });
      const unique = Array.from(new Map((studentsList || []).map(s => [s.id || s._id, s])).values());
      setStudents(unique);
    }).catch(err => {
      if (!active) return;
      console.error('Failed to load assignments', err);
      setError(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const classOptions = useMemo(() => {
    const map = new Map();
    assignments.forEach((a) => {
      const cls = a.class;
      const cid = cls?.id || cls?._id;
      if (cid && !map.has(cid)) {
        map.set(cid, {
          id: cid,
          name: cls.name,
          stream: cls.stream || '',
        });
      }
    });
    return Array.from(map.values());
  }, [assignments]);

  const getStudentName = (s) =>
    s.user?.name || s.name || `${s.firstName || ''} ${s.lastName || ''}`.trim() || 'Unknown Student';

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
      if (classFilter !== 'all' && s._classId !== classFilter) return false;
      if (!q) return true;
      const name = getStudentName(s).toLowerCase();
      const sid = (s.studentId || '').toLowerCase();
      const grade = (s.grade || s._className || '').toLowerCase();
      return name.includes(q) || sid.includes(q) || grade.includes(q);
    });
  }, [students, classFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedStudents = useMemo(
    () => filteredStudents.slice(startIndex, startIndex + pageSize),
    [filteredStudents, startIndex, pageSize],
  );

  const toggleStudent = (id) => {
    setSelectedStudentIds((cur) => cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]);
  };

  const allFilteredSelected =
    filteredStudents.length > 0 &&
    filteredStudents.every((s) => selectedStudentIds.includes(s.id || s._id));

  const toggleSelectFiltered = () => {
    const filteredIds = filteredStudents.map((s) => s.id || s._id);
    if (allFilteredSelected) {
      const removeSet = new Set(filteredIds);
      setSelectedStudentIds((cur) => cur.filter((id) => !removeSet.has(id)));
    } else {
      setSelectedStudentIds((cur) => Array.from(new Set([...cur, ...filteredIds])));
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (selectedStudentIds.length === 0) return toast.error('Select at least one student.');
    if (!message.trim()) return toast.error('Message is required.');
    setSending(true);
    try {
      const payload = { studentIds: selectedStudentIds, title, message };
      let url = '/notifications/parents';
      if (recipient === 'students') url = '/notifications/students';
      if (recipient === 'both') url = '/notifications/both';
      const res = await axios.post(url, payload);
      const data = res.data;

      // Show in-app notification success
      toast.success(data?.message || 'Notification sent.');

      // Show a separate warning if email delivery failed
      if (data?.emailFailed > 0) {
        const reason = data?.emailError || 'Unknown reason';
        toast.warn(
          `⚠️ In-app notification was sent, but email delivery failed: ${reason}`,
          { autoClose: 8000 }
        );
      }

      setTitle(''); setMessage(''); setSelectedStudentIds([]);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to send notification.');
    } finally { setSending(false); }
  };

  return (
    <TeacherLayout>
      <div className="mb-5 sm:mb-6">
        <h2 className="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Class Notifications</h2>
        <p className="mt-1 text-xs font-medium text-slate-500 sm:text-sm">
          Send messages to your assigned students or their parents.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* Compose panel */}
        <div className="lg:col-span-4">
          <form onSubmit={handleSend} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Compose</h3>
              {selectedStudentIds.length > 0 && (
                <span className="rounded-full bg-[#203e4f]/10 px-2.5 py-0.5 text-xs font-bold text-[#203e4f]">
                  {selectedStudentIds.length} recipient{selectedStudentIds.length === 1 ? '' : 's'}
                </span>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Recipients</label>
              <select
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800 outline-none transition focus:border-[#203e4f] focus:bg-white"
              >
                <option value="parents">Parents</option>
                <option value="students">Students</option>
                <option value="both">Both</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Title</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Optional subject or heading..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-[#203e4f] focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Message</label>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={5}
                placeholder="Write your announcement or note..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-[#203e4f] focus:bg-white"
              />
            </div>

            <button
              disabled={sending}
              type="submit"
              className="w-full rounded-xl bg-[#203e4f] px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#172d3a] disabled:opacity-50"
            >
              {sending
                ? 'Sending…'
                : selectedStudentIds.length > 0
                ? `Send to ${selectedStudentIds.length} Student${selectedStudentIds.length === 1 ? '' : 's'}`
                : 'Send'}
            </button>
          </form>
        </div>

        {/* Student Choice panel */}
        <div className="lg:col-span-8">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            {/* Header + quick selection actions */}
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-bold text-slate-900">Choose Students</h3>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600">
                  {students.length}
                </span>
                {selectedStudentIds.length > 0 && (
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                    {selectedStudentIds.length} selected
                  </span>
                )}
              </div>

              {!loading && !error && students.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleSelectFiltered}
                    disabled={filteredStudents.length === 0}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-40"
                  >
                    {allFilteredSelected ? 'Deselect All' : `Select All (${filteredStudents.length})`}
                  </button>
                  {selectedStudentIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedStudentIds([])}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-600 transition hover:bg-rose-100"
                    >
                      Clear
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Search & Class filter bar */}
            {!loading && !error && students.length > 0 && (
              <div className="mb-4 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <div className="relative sm:col-span-7">
                  <svg
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                    />
                  </svg>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                    placeholder="Search student name or ID..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-sm text-slate-800 outline-none transition focus:border-[#203e4f] focus:bg-white"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => { setSearchQuery(''); setCurrentPage(1); }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                    >
                      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  )}
                </div>

                <div className="sm:col-span-5">
                  <select
                    aria-label="Filter students by class"
                    value={classFilter}
                    onChange={(e) => { setClassFilter(e.target.value); setCurrentPage(1); }}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700 outline-none transition focus:border-[#203e4f] focus:bg-white"
                  >
                    <option value="all">All Classes ({students.length})</option>
                    {classOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}{c.stream ? ` (${c.stream})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Student cards grid */}
            {loading ? (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div key={i} className="animate-pulse flex items-center gap-3 rounded-xl border border-slate-100 p-3">
                    <div className="h-9 w-9 shrink-0 rounded-full bg-slate-200" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="h-4 w-32 rounded bg-slate-200" />
                      <div className="h-3 w-20 rounded bg-slate-100" />
                    </div>
                    <div className="h-5 w-5 shrink-0 rounded-full bg-slate-100" />
                  </div>
                ))}
              </div>
            ) : error ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-center text-sm font-semibold text-rose-600">
                Failed to load assigned students. Please refresh and try again.
              </div>
            ) : students.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-10 text-center text-sm text-slate-400">
                No assigned students found.
              </div>
            ) : filteredStudents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center">
                <p className="text-sm font-medium text-slate-500">No students match your search.</p>
                <button
                  type="button"
                  onClick={() => { setSearchQuery(''); setClassFilter('all'); setCurrentPage(1); }}
                  className="mt-2.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {paginatedStudents.map((s) => {
                    const sid = s.id || s._id;
                    const isChecked = selectedStudentIds.includes(sid);
                    const name = getStudentName(s);
                    const initials = name
                      .split(' ')
                      .filter(Boolean)
                      .map((x) => x[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase() || '?';
                    const metaParts = [
                      s.studentId,
                      s._className ? `${s._className}${s._classStream ? ` (${s._classStream})` : ''}` : s.grade,
                      s.sectionName || s.section,
                    ].filter(Boolean);

                    return (
                      <label
                        key={sid}
                        className={`group flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-all select-none ${
                          isChecked
                            ? 'border-[#203e4f] bg-[#203e4f]/[0.04] ring-1 ring-[#203e4f]/20 shadow-xs'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/80'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleStudent(sid)}
                          className="sr-only"
                        />

                        {/* Initials avatar */}
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                            isChecked
                              ? 'bg-[#203e4f] text-white'
                              : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200/80'
                          }`}
                        >
                          {initials}
                        </div>

                        {/* Student name & details */}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-bold text-slate-900">{name}</div>
                          <div className="truncate text-xs text-slate-500">
                            {metaParts.length > 0 ? metaParts.join(' · ') : 'Assigned student'}
                          </div>
                        </div>

                        {/* Visual check indicator */}
                        <span
                          aria-hidden="true"
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-all ${
                            isChecked
                              ? 'border-[#203e4f] bg-[#203e4f] text-white'
                              : 'border-slate-300 bg-white text-transparent group-hover:border-slate-400'
                          }`}
                        >
                          <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                        </span>
                      </label>
                    );
                  })}
                </div>

                {/* Pagination bar */}
                {filteredStudents.length > pageSize && (
                  <div className="mt-4 flex flex-col gap-2.5 border-t border-slate-100 pt-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
                    <span>
                      Showing <strong className="text-slate-700">{startIndex + 1}</strong>–
                      <strong className="text-slate-700">{Math.min(startIndex + pageSize, filteredStudents.length)}</strong> of{' '}
                      <strong className="text-slate-700">{filteredStudents.length}</strong> students
                    </span>
                    <div className="flex items-center justify-between gap-1.5 sm:justify-end">
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={safePage <= 1}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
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
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </TeacherLayout>
  );
}
