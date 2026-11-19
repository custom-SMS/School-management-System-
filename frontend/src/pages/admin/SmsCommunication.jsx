import { useEffect, useMemo, useState, useCallback } from 'react';
import { toast } from 'react-toastify';
import { showConfirmDialog } from '../../utils/sweetAlert';
import axios from '../../api/axios';
import AdminLayout from '../../components/AdminLayout';

const PAGE_SIZE = 10;

const normalizeLabel = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
const extractClassNumber = (value) => String(value || '').match(/\d+/)?.[0] || '';

const resolveStudentStream = (student) => {
  if (student.stream) return String(student.stream).trim();
  const latestEnrollment = Array.isArray(student.enrollments) ? student.enrollments[0] : null;
  if (latestEnrollment?.stream) return String(latestEnrollment.stream).trim();
  if (latestEnrollment?.section?.class?.stream) return String(latestEnrollment.section.class.stream).trim();

  const studentClasses = Array.isArray(student.classes) ? student.classes : [];
  const classWithStream = studentClasses.find((c) => c.stream);
  if (classWithStream?.stream) return String(classWithStream.stream).trim();

  const textToScan = [
    student.grade,
    student.section,
    latestEnrollment?.section?.name,
    ...(studentClasses.map((c) => c.name)),
  ].filter(Boolean).join(' ');

  if (/\bnatural\b/i.test(textToScan)) return 'Natural';
  if (/\bsocial\b/i.test(textToScan)) return 'Social';

  return null;
};

const getPrimaryGuardian = (student) => {
  const guardians = Array.isArray(student.guardians) && student.guardians.length > 0 ? student.guardians : null;
  if (guardians) {
    const withPhone = guardians.find((g) => g.phone);
    return withPhone || guardians[0];
  }

  const contacts = Array.isArray(student.guardianContacts) ? student.guardianContacts : [];
  const primaryWithPhone = contacts.find((c) => c.phone && c.primary);
  if (primaryWithPhone) return primaryWithPhone;
  const anyWithPhone = contacts.find((c) => c.phone);
  if (anyWithPhone) return anyWithPhone;

  return contacts[0] || null;
};

export default function SmsCommunication() {
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedGrade, setSelectedGrade] = useState('all');
  const [selectedStream, setSelectedStream] = useState('all');
  const [selectedSection, setSelectedSection] = useState('all');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [smsMessage, setSmsMessage] = useState('');
  const [sending, setSending] = useState(false);

  // Load all students with parent phone numbers
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const studentsRes = await axios.get('/students');
      const payload = studentsRes.data;
      const allStudents = Array.isArray(payload) ? payload : (payload?.students || []);

      // Filter to students whose guardians have at least one phone number
      const studentsWithPhones = allStudents.filter((student) => {
        const guardians = student.guardians || [];
        const contacts = student.guardianContacts || [];
        return guardians.some((g) => g.phone) || contacts.some((c) => c.phone);
      });

      setStudents(studentsWithPhones);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to load student records');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Extract distinct grades sorted logically
  const availableGrades = useMemo(() => {
    const gradeMap = new Map();
    students.forEach((s) => {
      const g = s.grade?.trim();
      if (g) {
        gradeMap.set(g, (gradeMap.get(g) || 0) + 1);
      }
    });

    return Array.from(gradeMap.entries())
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
      .map(([name, count]) => ({ name, count }));
  }, [students]);

  // Extract distinct streams for the currently selected class (or detect stream grades 11/12)
  const availableStreams = useMemo(() => {
    if (selectedGrade === 'all') return [];
    const streamSet = new Set();
    const classNum = extractClassNumber(selectedGrade);
    if (classNum === '11' || classNum === '12') {
      streamSet.add('Natural');
      streamSet.add('Social');
    }
    students.forEach((s) => {
      if (s.grade === selectedGrade) {
        const str = resolveStudentStream(s);
        if (str) streamSet.add(str);
      }
    });
    return Array.from(streamSet).sort();
  }, [students, selectedGrade]);

  // Extract distinct sections for the currently selected class and stream
  const availableSections = useMemo(() => {
    if (selectedGrade === 'all') return [];
    const secSet = new Set();
    students.forEach((s) => {
      if (s.grade === selectedGrade) {
        if (selectedStream !== 'all') {
          const str = resolveStudentStream(s);
          if (!str || str.toLowerCase() !== selectedStream.toLowerCase()) {
            return;
          }
        }
        const sec = s.section || s.enrollments?.[0]?.section?.name;
        if (sec) secSet.add(sec.trim());
      }
    });
    return Array.from(secSet).sort();
  }, [students, selectedGrade, selectedStream]);

  // Filter students by Grade, Stream, Section, and Search term
  const filteredStudents = useMemo(() => {
    const term = normalizeLabel(searchTerm);
    return students.filter((student) => {
      if (selectedGrade !== 'all' && student.grade !== selectedGrade) {
        return false;
      }

      if (selectedStream !== 'all') {
        const str = resolveStudentStream(student);
        if (!str || str.toLowerCase() !== selectedStream.toLowerCase()) {
          return false;
        }
      }

      if (selectedSection !== 'all') {
        const sec = student.section || student.enrollments?.[0]?.section?.name;
        if (sec !== selectedSection) return false;
      }

      if (!term) return true;

      const guardian = getPrimaryGuardian(student);
      const haystacks = [
        student.user?.name,
        student.studentId,
        student.grade,
        student.section,
        guardian?.phone,
        guardian?.fullName || guardian?.name,
      ].map(normalizeLabel).join(' | ');

      return haystacks.includes(term);
    });
  }, [searchTerm, selectedGrade, selectedStream, selectedSection, students]);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, selectedGrade, selectedStream, selectedSection]);

  // Count unique phone numbers among selected students
  const uniquePhoneCount = useMemo(() => {
    const phoneSet = new Set();
    students.forEach((s) => {
      if (selectedIds.has(s.id)) {
        (s.guardians || []).forEach((g) => {
          if (g.phone) phoneSet.add(g.phone);
        });
        (s.guardianContacts || []).forEach((c) => {
          if (c.phone) phoneSet.add(c.phone);
        });
      }
    });
    return phoneSet.size;
  }, [selectedIds, students]);

  // Pagination calculations
  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedStudents = useMemo(
    () => filteredStudents.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filteredStudents, currentPage]
  );

  const pageIds = pagedStudents.map((s) => s.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const allFilteredSelected = filteredStudents.length > 0 && filteredStudents.every((s) => selectedIds.has(s.id));

  // Selection actions
  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleSelectAllOnPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        pageIds.forEach((id) => next.delete(id));
      } else {
        pageIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const toggleSelectFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredStudents.forEach((s) => next.delete(s.id));
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredStudents.forEach((s) => next.add(s.id));
        return next;
      });
    }
  };

  const isEntireSchoolSelected = students.length > 0 && selectedIds.size === students.length;

  const toggleEntireSchool = () => {
    if (isEntireSchoolSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(students.map((s) => s.id)));
    }
  };

  const hasActiveSelectionsOrFilters =
    selectedIds.size > 0 ||
    selectedGrade !== 'all' ||
    selectedStream !== 'all' ||
    selectedSection !== 'all' ||
    Boolean(searchTerm.trim());

  const clearAllSelection = () => {
    setSelectedIds(new Set());
    setSelectedGrade('all');
    setSelectedStream('all');
    setSelectedSection('all');
    setSearchTerm('');
    setPage(1);
  };

  const handleSendSms = async () => {
    if (selectedIds.size === 0) {
      toast.warn('Please select at least one student.');
      return;
    }
    if (!smsMessage.trim()) {
      toast.warn('Please enter a message.');
      return;
    }

    const { isConfirmed } = await showConfirmDialog({
      title: 'Send SMS?',
      text: `Are you sure you want to send this SMS to ${uniquePhoneCount} parent(s)? This action cannot be undone.`,
      icon: 'warning',
    });

    if (!isConfirmed) return;

    setSending(true);
    try {
      const res = await axios.post('/notifications/sms/parents', {
        studentIds: Array.from(selectedIds),
        message: smsMessage.trim(),
      });

      toast.success(res.data.message || 'SMS processing complete.');
      setSmsMessage('');
      setSelectedIds(new Set());
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to send SMS.');
    } finally {
      setSending(false);
    }
  };

  const startIndex = filteredStudents.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const endIndex = Math.min(currentPage * PAGE_SIZE, filteredStudents.length);

  return (
    <AdminLayout pageTitle="SMS Communication">
      <div className="mb-4 flex items-center gap-2 text-sm text-gray-500">
        <span className="cursor-pointer hover:text-gray-900 font-medium">Communications</span>
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
        </svg>
        <span className="font-semibold text-gray-900">Parent SMS</span>
      </div>

      <div className="mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Direct SMS to Parents</h2>
        <p className="text-sm text-gray-500">Send direct mobile SMS to parents. (Note: standard SMS rates apply).</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Side: Student Selection */}
        <div className="lg:col-span-2 flex flex-col space-y-4">
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm h-full">
            <div className="mb-4 flex justify-between items-center">
              <h3 className="font-bold text-gray-800">Select Recipients</h3>
              <div className="text-sm font-semibold text-blue-600 bg-blue-50 px-3 py-1 rounded-full">
                {selectedIds.size} Selected
                {selectedIds.size > 0 && uniquePhoneCount !== selectedIds.size && (
                  <span className="ml-1 text-xs text-blue-500 font-normal">({uniquePhoneCount} phones)</span>
                )}
              </div>
            </div>

            {/* Search, Class Filter, and Section Filter Row */}
            <div className="mb-4 flex flex-col sm:flex-row gap-2.5">
              {/* Search Bar */}
              <div className="flex-1 relative flex items-center">
                <svg className="absolute left-3 h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <circle cx="11" cy="11" r="8" strokeWidth="2" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" strokeWidth="2" />
                </svg>
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search student, parent, ID, or phone..."
                  className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pl-10 pr-4 text-sm outline-none focus:border-blue-500 focus:bg-white transition-all"
                />
              </div>

              {/* Class / Grade Dropdown */}
              <select
                value={selectedGrade}
                onChange={(e) => {
                  setSelectedGrade(e.target.value);
                  setSelectedStream('all');
                  setSelectedSection('all');
                }}
                className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:bg-white transition-all text-gray-700 font-medium"
              >
                <option value="all">All Classes / Grades</option>
                {availableGrades.map((g) => (
                  <option key={g.name} value={g.name}>
                    {g.name} ({g.count})
                  </option>
                ))}
              </select>

              {/* Stream Filter Dropdown (shown when class has streams) */}
              {selectedGrade !== 'all' && availableStreams.length > 0 && (
                <select
                  value={selectedStream}
                  onChange={(e) => {
                    setSelectedStream(e.target.value);
                    setSelectedSection('all');
                  }}
                  className="rounded-lg border border-purple-200 bg-purple-50/50 px-3 py-2 text-sm outline-none focus:border-purple-500 focus:bg-white transition-all text-purple-900 font-semibold"
                >
                  <option value="all">All Streams ({availableStreams.length})</option>
                  {availableStreams.map((st) => (
                    <option key={st} value={st}>
                      {st} Stream
                    </option>
                  ))}
                </select>
              )}

              {/* Section Filter Dropdown (shown after selecting a class) */}
              {selectedGrade !== 'all' && availableSections.length > 0 && (
                <select
                  value={selectedSection}
                  onChange={(e) => setSelectedSection(e.target.value)}
                  className="rounded-lg border border-blue-200 bg-blue-50/50 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:bg-white transition-all text-blue-900 font-semibold"
                >
                  <option value="all">All Sections ({availableSections.length})</option>
                  {availableSections.map((sec) => (
                    <option key={sec} value={sec}>
                      Section {sec}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Action Row: Filtered Selection on Left, Entire School on Right */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
              {/* Left Side: Select All Filtered & Clear */}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={toggleSelectFiltered}
                  className="text-blue-600 hover:text-blue-800 transition font-bold cursor-pointer"
                >
                  {allFilteredSelected ? '✕ Deselect Filtered' : `✓ Select All Filtered (${filteredStudents.length})`}
                </button>

                {hasActiveSelectionsOrFilters && (
                  <>
                    <span className="text-gray-300">|</span>
                    <button
                      type="button"
                      onClick={clearAllSelection}
                      className="text-red-500 hover:text-red-700 transition font-bold cursor-pointer"
                      title="Clear checked students and reset class/section selections"
                    >
                      Clear Selection
                    </button>
                  </>
                )}
              </div>

              {/* Right Side (Other Side): Select Entire School */}
              <div>
                <button
                  type="button"
                  onClick={toggleEntireSchool}
                  className={`rounded-md border px-2.5 py-1 transition font-bold cursor-pointer ${
                    isEntireSchoolSelected
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : 'border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-700 hover:text-gray-900'
                  }`}
                >
                  {isEntireSchoolSelected
                    ? `✓ Entire School Selected (${students.length}) — Click to Deselect`
                    : `Select Entire School (${students.length})`}
                </button>
              </div>
            </div>

            {/* Recipient Table */}
            <div className="overflow-hidden rounded-lg border border-gray-100">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-xs font-semibold uppercase text-gray-500">
                  <tr>
                    {/* Numbering Column Header */}
                    <th className="w-10 px-3 py-3 text-center text-gray-400">#</th>
                    <th className="w-10 px-3 py-3">
                      <input
                        type="checkbox"
                        className="rounded"
                        checked={allPageSelected}
                        onChange={toggleSelectAllOnPage}
                      />
                    </th>
                    <th className="px-4 py-3">Student Name</th>
                    <th className="px-4 py-3">Grade / Section</th>
                    <th className="px-4 py-3">Parent Phone</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {loading && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-gray-500">
                        Loading...
                      </td>
                    </tr>
                  )}
                  {!loading && filteredStudents.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-gray-500">
                        No students found matching your filters.
                      </td>
                    </tr>
                  )}
                  {!loading &&
                    pagedStudents.map((student, idx) => {
                      const rowNumber = (currentPage - 1) * PAGE_SIZE + idx + 1;
                      const guardian = getPrimaryGuardian(student);
                      const sec = student.section || student.enrollments?.[0]?.section?.name;
                      const stream = resolveStudentStream(student);

                      return (
                        <tr
                          key={student.id}
                          className="hover:bg-blue-50/50 transition cursor-pointer"
                          onClick={() => toggleSelect(student.id)}
                        >
                          {/* Continuous Row Number */}
                          <td
                            className="px-3 py-3 text-center text-xs font-mono text-gray-400 font-semibold"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {rowNumber}
                          </td>
                          <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              className="rounded border-gray-300"
                              checked={selectedIds.has(student.id)}
                              onChange={() => toggleSelect(student.id)}
                            />
                          </td>
                          <td className="px-4 py-3 font-medium text-gray-900">
                            <span>{student.user?.name || student.studentId}</span>
                            <span className="block text-[11px] font-mono text-gray-400">{student.studentId}</span>
                          </td>
                          <td className="px-4 py-3 text-gray-600">
                            <span>{student.grade || '—'}</span>
                            {stream && (
                              <span className="ml-1.5 text-xs text-purple-700 font-bold bg-purple-50 border border-purple-200 px-1.5 py-0.5 rounded">
                                {stream}
                              </span>
                            )}
                            {sec && (
                              <span className="ml-1.5 text-xs text-blue-600 font-bold bg-blue-50 px-1.5 py-0.5 rounded">
                                Sec {sec}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-gray-600 font-mono text-xs">{guardian?.phone || 'N/A'}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {!loading && filteredStudents.length > 0 && (
              <div className="mt-4 flex items-center justify-between">
                <span className="text-xs text-gray-500">
                  Showing {startIndex} - {endIndex} of {filteredStudents.length}
                </span>
                <div className="flex gap-1">
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="p-1 rounded text-gray-500 hover:bg-gray-100 disabled:opacity-30"
                  >
                    &lt;
                  </button>
                  <span className="text-xs font-semibold py-1 px-2">
                    {currentPage} / {totalPages}
                  </span>
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="p-1 rounded text-gray-500 hover:bg-gray-100 disabled:opacity-30"
                  >
                    &gt;
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Message Composer */}
        <div className="lg:col-span-1">
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm sticky top-24">
            <h3 className="font-bold text-gray-800 mb-4 flex items-center gap-2">
              <svg className="h-5 w-5 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
                />
              </svg>
              Compose Message
            </h3>

            <div className="mb-4">
              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
                Message Text
              </label>
              <textarea
                value={smsMessage}
                onChange={(e) => setSmsMessage(e.target.value)}
                placeholder="Write your SMS here..."
                className="w-full h-40 rounded-xl border border-gray-200 p-3 text-sm text-gray-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all resize-none"
              ></textarea>
              <div className="mt-2 flex justify-between text-xs text-gray-500">
                <span>
                  Characters:{' '}
                  <span className={`font-bold ${smsMessage.length > 160 ? 'text-red-500' : 'text-gray-700'}`}>
                    {smsMessage.length}
                  </span>
                </span>
                {smsMessage.length > 160 && (
                  <span className="text-red-500">Will be sent as {Math.ceil(smsMessage.length / 160)} messages</span>
                )}
              </div>
            </div>

            <button
              onClick={handleSendSms}
              disabled={sending || selectedIds.size === 0 || !smsMessage.trim()}
              className="w-full flex flex-col justify-center items-center rounded-xl bg-[#203e4f] py-3 px-4 text-sm font-bold text-white shadow-xs transition-transform active:scale-[0.98] hover:bg-[#172d3a] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 cursor-pointer"
            >
              {sending ? (
                <span className="flex items-center gap-2">
                  <svg className="h-4 w-4 animate-spin text-white" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                    ></path>
                  </svg>
                  Sending SMS...
                </span>
              ) : (
                <>
                  <span className="flex items-center gap-2">
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                    </svg>
                    Send SMS to {uniquePhoneCount} Parent{uniquePhoneCount === 1 ? '' : 's'}
                  </span>
                  {selectedIds.size > 0 && (
                    <span className="text-[11px] font-normal text-slate-300 mt-0.5">
                      ({selectedIds.size} student{selectedIds.size === 1 ? '' : 's'} selected)
                    </span>
                  )}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </AdminLayout>
  );
}
