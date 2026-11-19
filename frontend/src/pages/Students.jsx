import { useEffect, useMemo, useState, useContext } from 'react';
import { showConfirmDialog } from '../utils/sweetAlert';
import { Link, useNavigate } from 'react-router-dom';
import axios from '../api/axios';
import { toast } from 'react-toastify';
import AdminLayout from '../components/AdminLayout';
import { useAuth } from '../hooks/useAuth';
import { useStudentsQuery } from '../queries/studentQueries';


const PAGE_SIZE = 10;

const normalizeLabel = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
const extractClassNumber = (value) => String(value || '').match(/\d+/)?.[0] || '';

const matchesClass = (studentGrade, className) => {
  const studentLabel = normalizeLabel(studentGrade);
  const classLabel = normalizeLabel(className);
  if (!studentLabel || !classLabel) return false;
  const studentNumber = extractClassNumber(studentGrade);
  const classNumber = extractClassNumber(className);
  return (
    studentLabel === classLabel ||
    studentLabel === normalizeLabel(`grade ${classNumber}`) ||
    classLabel === normalizeLabel(`grade ${studentNumber}`) ||
    (studentNumber && classNumber && studentNumber === classNumber)
  );
};

const AVATAR_COLORS = ['bg-gray-500', 'bg-blue-500', 'bg-teal-500', 'bg-green-500', 'bg-orange-500', 'bg-teal-500'];
const avatarColor = (name) => AVATAR_COLORS[(name?.charCodeAt(0) || 0) % AVATAR_COLORS.length];

const ACTIVE_ENROLLMENT_STATUSES = new Set(['Enrolled', 'Promoted', 'Repeated']);

const formatCurrency = (amount) =>
  `ETB ${Number(amount || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;

const resolveStudentStream = (student) => {
  if (student.stream) return String(student.stream).trim();
  const latestEnrollment = Array.isArray(student.enrollments) ? student.enrollments[0] : null;
  if (latestEnrollment?.stream) return String(latestEnrollment.stream).trim();
  if (latestEnrollment?.section?.class?.stream) return String(latestEnrollment.section.class.stream).trim();

  const studentClasses = Array.isArray(student.classes) ? student.classes : [];
  const classWithStream = studentClasses.find((c) => c.stream);
  if (classWithStream?.stream) return String(classWithStream.stream).trim();

  // Scan grade, section, class name for stream keywords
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

// Derive a financial summary from a student's real fee records.
const getFinancialStatus = (student) => {
  const fees = Array.isArray(student.fees) ? student.fees : [];
  if (!fees.length) return { label: 'No Fees', tone: 'neutral', outstanding: 0, overdue: false };

  const unpaid = fees.filter((f) => !f.paid);
  if (!unpaid.length) return { label: 'Cleared', tone: 'cleared', outstanding: 0, overdue: false };

  const outstanding = unpaid.reduce((sum, f) => sum + Number(f.amount || 0), 0);
  const now = Date.now();
  const overdue = unpaid.some((f) => f.dueDate && new Date(f.dueDate).getTime() < now);

  return {
    label: `${overdue ? 'Overdue' : 'Pending'} (${formatCurrency(outstanding)})`,
    tone: overdue ? 'overdue' : 'pending',
    outstanding,
    overdue,
  };
};

// Derive account status from latest enrollment + fee state.
const getAccountStatus = (student, financial) => {
  if (financial.overdue) return 'Restricted';
  const latest = Array.isArray(student.enrollments) ? student.enrollments[0] : null;
  if (latest && !ACTIVE_ENROLLMENT_STATUSES.has(latest.status)) return 'Inactive';
  return 'Active';
};

const getPrimaryGuardian = (student) => {
  const guardians = Array.isArray(student.guardians) && student.guardians.length > 0 ? student.guardians : null;
  if (guardians) return guardians[0];

  const contacts = Array.isArray(student.guardianContacts) ? student.guardianContacts : [];
  const primary = contacts.find((c) => c.primary) || contacts[0];
  if (primary) return primary;
  
  return null;
};

const FINANCIAL_STYLES = {
  cleared: 'bg-green-50 text-green-700',
  overdue: 'bg-red-50 text-red-700',
  pending: 'bg-orange-50 text-orange-700',
  neutral: 'bg-gray-100 text-gray-600',
};

const FinancialBadge = ({ status }) => (
  <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${FINANCIAL_STYLES[status.tone]}`}>
    {status.label}
  </span>
);

const AccountBadge = ({ status }) => {
  const isActive = status === 'Active';
  const isRestricted = status === 'Restricted';
  return (
    <div className="flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${isActive ? 'bg-green-500' : isRestricted ? 'bg-red-500' : 'bg-gray-400'}`}></span>
      <span className="text-sm font-semibold text-gray-700">{status}</span>
    </div>
  );
};

export default function Students() {
  const navigate = useNavigate();
  const { user, permissions } = useAuth();
  const canManage = user?.role === 'SuperAdmin' || permissions.includes('student_registration');

  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [selectedClass, setSelectedClass] = useState('All');
  const [selectedSection, setSelectedSection] = useState('All');
  const [streamFilter, setStreamFilter] = useState('All');

  const [statusFilter, setStatusFilter] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);

  const studentsQuery = useStudentsQuery({
    role: user?.role,
    branchId: user?.branchId,
  });

  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [menuOpenId, setMenuOpenId] = useState(null);
  const [updatingStatusId, setUpdatingStatusId] = useState('');

  // Replace manual axios fetching with TanStack Query.
  useEffect(() => {
    if (studentsQuery.isLoading) {
      setLoading(true);
      return;
    }

    if (studentsQuery.isError) {
      setLoading(false);
      toast.error(studentsQuery.error?.response?.data?.message || 'Failed to load student records');
      return;
    }

    const payload = studentsQuery.data;
    const allStudents = Array.isArray(payload) ? payload : (payload?.students || []);
    setStudents(allStudents);

    const derivedClasses = Array.from(
      new Map(
        allStudents
          .map((s) => String(s.grade || '').trim())
          .filter(Boolean)
          .map((grade) => [grade, { _id: grade, name: grade }])
      ).values()
    );
    setClasses(derivedClasses);
    setLoading(false);
  }, [studentsQuery.isLoading, studentsQuery.isError, studentsQuery.data, studentsQuery.error]);


  const availableClasses = useMemo(() =>
    [...classes].sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' }))
  , [classes]);

  // Pre-compute derived status once per student so cards, filters and rows agree.
 const enrichedStudents = useMemo(() => {
  if (!Array.isArray(students)) {
    return [];
  }

 

  return students.map((student) => {
    const financial = getFinancialStatus(student);
    const derivedAccount = getAccountStatus(student, financial);
    const userIsActive = student.user?.isActive ?? true;
    const account = userIsActive ? derivedAccount : 'Inactive';
    const stream = resolveStudentStream(student);

    return {
      ...student,
      stream,
      isActive: userIsActive,
      _financial: financial,
      _account: account,
    };
  });
}, [students]);

  // Sections available for the currently-selected grade and stream (derived from student data)
  const availableSections = useMemo(() => {
    let source = selectedClass === 'All'
      ? enrichedStudents
      : enrichedStudents.filter((s) => matchesClass(s.grade, selectedClass));

    if (streamFilter !== 'All') {
      source = source.filter((s) => String(s.stream || '').trim().toLowerCase() === streamFilter.trim().toLowerCase());
    }

    const seen = new Map();
    source.forEach((s) => {
      if (s.section && s.sectionId && !seen.has(s.sectionId)) {
        seen.set(s.sectionId, { id: s.sectionId, name: s.section });
      }
    });
    return [...seen.values()].sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' }));
  }, [selectedClass, streamFilter, enrichedStudents]);

  // Streams available for the currently-selected grade (derived from student data & known stream grades)
  const availableStreams = useMemo(() => {
    const source = selectedClass === 'All'
      ? enrichedStudents
      : enrichedStudents.filter((s) => matchesClass(s.grade, selectedClass));
    const seen = new Set();

    // Grade 11 and 12 in the curriculum have Natural and Social streams
    const isStreamGrade = selectedClass === 'All'
      ? source.some((s) => extractClassNumber(s.grade) === '11' || extractClassNumber(s.grade) === '12')
      : (extractClassNumber(selectedClass) === '11' || extractClassNumber(selectedClass) === '12');

    if (isStreamGrade) {
      seen.add('Natural');
      seen.add('Social');
    }

    source.forEach((s) => {
      if (s.stream) seen.add(s.stream);
    });

    return [...seen].sort((a, b) => String(a).localeCompare(String(b), undefined, { sensitivity: 'base' }));
  }, [selectedClass, enrichedStudents]);

  const filteredStudents = useMemo(() => {
    const term = normalizeLabel(searchTerm);
    return enrichedStudents.filter((student) => {
      const matchesCls = selectedClass === 'All' || matchesClass(student.grade, selectedClass);
      if (!matchesCls) return false;
      if (selectedSection !== 'All' && student.sectionId !== selectedSection) return false;
      if (streamFilter !== 'All') {
        const studentStream = String(student.stream || '').trim().toLowerCase();
        const filterStream = String(streamFilter || '').trim().toLowerCase();
        if (studentStream !== filterStream) return false;
      }
      if (statusFilter !== 'All' && student._account !== statusFilter) return false;
      if (!term) return true;
      const guardian = getPrimaryGuardian(student);
      const haystacks = [student.user?.name, student.studentId, student.user?.email, student.grade, guardian?.phone, guardian?.fullName]
        .map(normalizeLabel).join(' | ');
      return haystacks.includes(term);
    });
  }, [searchTerm, selectedClass, selectedSection, streamFilter, statusFilter, enrichedStudents]);

  // Reset to first page whenever the result set changes shape.
  // Reset section and stream when grade changes; reset section when stream changes
  useEffect(() => { setSelectedSection('All'); setStreamFilter('All'); }, [selectedClass]);
  useEffect(() => { setSelectedSection('All'); }, [streamFilter]);
  useEffect(() => { setPage(1); }, [searchTerm, selectedClass, selectedSection, streamFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedStudents = useMemo(
    () => filteredStudents.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filteredStudents, currentPage]
  );

  const summary = useMemo(() => {
    const backendTotal = studentsQuery.data?.pagination?.total;
    const total = typeof backendTotal === 'number' ? backendTotal : enrichedStudents.length;
    const active = enrichedStudents.filter((s) => s.isActive && s._account === 'Active').length;
    const now = new Date();
    const newThisMonth = enrichedStudents.filter((s) => {
      if (!s.enrollmentDate) return false;
      const d = new Date(s.enrollmentDate);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length;
    const outstanding = enrichedStudents.filter((s) => (s._financial?.outstanding || 0) > 0).length;
    return { total, active, newThisMonth, outstanding };
  }, [studentsQuery.data, enrichedStudents]);

  const pageIds = pagedStudents.map((s) => s._id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));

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

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleStatusToggle = async (student) => {

    setMenuOpenId(null);
    const studentName = student.user?.name || student.studentId || 'this student';
    const nextIsActive = !(student.isActive ?? true);
    const actionLabel = nextIsActive ? 'activate' : 'deactivate';

    const { isConfirmed } = await showConfirmDialog({
      title: `${actionLabel.charAt(0).toUpperCase() + actionLabel.slice(1)} student?`,
      text: `Are you sure you want to ${actionLabel} ${studentName}?`,
    });
    if (!isConfirmed) return;

    setUpdatingStatusId(student._id);
    try {
      await axios.patch(`/users/${student.userId || student.user?.id}/status`, { isActive: nextIsActive });
      toast.success(`${studentName} ${nextIsActive ? 'activated' : 'deactivated'} successfully.`);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(student._id);
        return next;
      });
      await studentsQuery.refetch();
    } catch (error) {
      toast.error(error.response?.data?.message || `Failed to ${actionLabel} student.`);
    } finally {
      setUpdatingStatusId('');
    }
  };

  const handleBulkStatusToggle = async () => {
    const selectedStudents = enrichedStudents.filter((student) => selectedIds.has(student._id));
    if (!selectedStudents.length) return;

    const activeSelected = selectedStudents.filter((student) => student.isActive);
    const inactiveSelected = selectedStudents.filter((student) => !student.isActive);

    const shouldActivate = activeSelected.length === 0;
    const targetStudents = shouldActivate ? inactiveSelected : activeSelected;
    const actionLabel = shouldActivate ? 'activate' : 'deactivate';

    if (!targetStudents.length) {
      toast.info(`No students available to ${actionLabel}.`);
      return;
    }

    const { isConfirmed } = await showConfirmDialog({
      title: `${actionLabel.charAt(0).toUpperCase() + actionLabel.slice(1)} students?`,
      text: `Are you sure you want to ${actionLabel} ${targetStudents.length} selected student(s)?`,
    });
    if (!isConfirmed) return;

    setUpdatingStatusId('bulk');
    try {
      const results = await Promise.allSettled(
        targetStudents.map((student) =>
          axios.patch(`/users/${student.userId || student.user?.id}/status`, { isActive: shouldActivate })
        )
      );

      const failed = results.filter((result) => result.status === 'rejected').length;
      const succeeded = targetStudents.length - failed;

      if (failed && succeeded) {
        toast.warn(`${succeeded} student(s) ${shouldActivate ? 'activated' : 'deactivated'}, ${failed} failed.`);
      } else if (failed) {
        toast.error(`Failed to ${actionLabel} selected student(s).`);
      } else {
        toast.success(`${succeeded} student(s) ${shouldActivate ? 'activated' : 'deactivated'} successfully.`);
      }

      setSelectedIds(new Set());
      await studentsQuery.refetch();
    } finally {
      setUpdatingStatusId('');
    }
  };

  const startIndex = filteredStudents.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const endIndex = Math.min(currentPage * PAGE_SIZE, filteredStudents.length);

  return (
    <AdminLayout pageTitle="System Management" headerAction={
      canManage && (
        <button
          onClick={() => navigate('/admin/registration')}
          className="flex items-center gap-2 flex-nowrap whitespace-nowrap shrink-0 rounded-xl bg-[#203e4f] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#172d3a] shadow-xs"
        >
          <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/></svg>
          Enroll New Student
        </button>
      )
    }>
      {/* Breadcrumb */}
      <div className="mb-4 flex items-center gap-2 text-sm text-gray-500">
        <span className="cursor-pointer hover:text-gray-900">User Management</span>
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"/></svg>
        <span className="font-semibold text-gray-900">Student Directory</span>
      </div>

      {/* Page Title */}
      <div className="mb-6 flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Student Directory</h2>
          <p className="text-sm text-gray-500">Manage central academic records.</p>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="mb-1 text-xs font-semibold text-gray-500">Total Students</div>
          <div className="text-3xl font-bold text-gray-900">{summary.total.toLocaleString()}</div>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="mb-1 text-xs font-semibold text-gray-500">Active Students</div>
          <div className="text-3xl font-bold text-gray-900">{summary.active.toLocaleString()}</div>
          <div className="mt-1 text-xs text-gray-500">{summary.total ? Math.round((summary.active / summary.total) * 100) : 0}% Total</div>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="mb-1 text-xs font-semibold text-gray-500">New Enrollments</div>
          <div className="text-3xl font-bold text-gray-900">{summary.newThisMonth.toLocaleString()}</div>
          <div className="mt-1 text-xs text-gray-500">This Month</div>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="mb-1 text-xs font-semibold text-gray-500">Outstanding Fees</div>
          <div className="text-3xl font-bold text-orange-600">{summary.outstanding.toLocaleString()}</div>
          <div className="mt-1 text-xs text-gray-500">Students with balances</div>
        </div>
      </div>

      {/* Filters */}
      <div className="sticky top-16 z-40 mb-4 flex flex-wrap items-center gap-3 bg-slate-50/50 py-2 -mx-4 px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 backdrop-blur-sm">
        <div className="relative flex items-center flex-1 min-w-60 max-w-md">
          <svg className="absolute left-3 h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><circle cx="11" cy="11" r="8" strokeWidth="2"/><line x1="21" y1="21" x2="16.65" y2="16.65" strokeWidth="2"/></svg>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by name, ID, or parent contact..."
            className="w-full rounded-lg border border-gray-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none focus:border-gray-300"
          />
        </div>

        <select
          value={selectedClass}
          onChange={(e) => setSelectedClass(e.target.value)}
          className="rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 outline-none focus:border-gray-300"
        >
          <option value="All">All Grades</option>
          {availableClasses.map((c) => <option key={c._id} value={c.name}>{c.name}</option>)}
        </select>

        <select
          value={selectedSection}
          onChange={(e) => setSelectedSection(e.target.value)}
          disabled={availableSections.length === 0}
          className="rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 outline-none focus:border-gray-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <option value="All">All Sections</option>
          {availableSections.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <select 
          value={streamFilter}
          onChange={(e) => setStreamFilter(e.target.value)}
          disabled={availableStreams.length === 0}
          className="rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 outline-none focus:border-gray-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <option value="All">All Streams</option>
          {availableStreams.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 outline-none focus:border-gray-300"
        >
          <option value="All">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Restricted">Restricted</option>
          <option value="Inactive">Inactive</option>
        </select>

        {canManage && (
          <button
            onClick={handleBulkStatusToggle}
            disabled={selectedIds.size === 0 || updatingStatusId === 'bulk'}
            className="ml-auto rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {updatingStatusId === 'bulk' ? 'Updating…' : `Update Selected${selectedIds.size ? ` (${selectedIds.size})` : ''}`}
          </button>
        )}
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-xs font-semibold uppercase text-gray-500">
              <tr>
                <th className="w-10 px-5 py-4">
                  <input type="checkbox" className="rounded" checked={allPageSelected} onChange={toggleSelectAllOnPage} />
                </th>
                <th className="px-5 py-4">Student Name</th>
                <th className="px-5 py-4">Grade / Section</th>
                <th className="px-5 py-4">Parent Contact</th>
                <th className="px-5 py-4">Financial Status</th>
                <th className="px-5 py-4">Account Status</th>
                <th className="px-5 py-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading && (
                <tr><td colSpan={7} className="py-8 text-center text-gray-500">Loading students…</td></tr>
              )}
              {!loading && filteredStudents.length === 0 && (
                <tr><td colSpan={7} className="py-8 text-center text-gray-500">No students found.</td></tr>
              )}
              {!loading && pagedStudents.map((student) => {
                const name = student.user?.name || 'Unknown';
                const initials = name.split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2);
                const guardian = getPrimaryGuardian(student);
                return (
                  <tr key={student._id} className="transition hover:bg-gray-50">
                    <td className="px-5 py-4">
                      <input type="checkbox" className="rounded" checked={selectedIds.has(student._id)} onChange={() => toggleSelect(student._id)} />
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white ${avatarColor(name)}`}>{initials}</div>
                        <div>
                          <Link to={`/admin/students/${student._id}`} className="font-bold text-gray-900 hover:text-indigo-600 hover:underline">
                            {name}
                          </Link>
                          <div className="text-xs text-gray-500">ID: #{student.studentId}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-gray-600">
                      <div>{student.grade ? `${student.grade}${student.section ? ` ${student.section}` : ''}` : '—'}</div>
                      {student.stream && <div className="text-xs text-blue-600 font-medium">{student.stream}</div>}
                    </td>
                    <td className="px-5 py-4">
                      <div className="text-gray-700">{guardian?.phone || '—'}</div>
                      <div className="text-xs text-gray-400">{guardian?.relationship || (guardian ? 'Guardian' : 'No contact')}</div>
                    </td>
                    <td className="px-5 py-4">
                      <FinancialBadge status={student._financial} />
                    </td>
                    <td className="px-5 py-4">
                      <AccountBadge status={student._account} />
                    </td>
                    <td className="px-5 py-4">
                      <div className="relative">
                        <button
                          onClick={() => setMenuOpenId(menuOpenId === student._id ? null : student._id)}
                          className="text-gray-400 hover:text-gray-700"
                        >⋮</button>
                        {menuOpenId === student._id && (
                          <>
                            <div className="fixed inset-0 z-10" onClick={() => setMenuOpenId(null)} />
                            <div className="absolute right-0 z-20 mt-2 w-40 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
                              {/* <button
                                onClick={() => { setMenuOpenId(null); navigate(`/teacher/students/${student._id}`); }}
                                className="block w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"
                              >View profile</button> */}
                              {/* {canManage && (
                                <button
                                  onClick={() => { setMenuOpenId(null); navigate(`/students/${student._id}/edit`); }}
                                  className="block w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"
                                >Edit</button>
                              )} */}
                              {canManage && (
                                <button
                                  onClick={() => handleStatusToggle(student)}
                                  disabled={updatingStatusId === student._id}
                                  className={`block w-full px-4 py-2 text-left text-sm ${
                                    student.isActive ? 'text-amber-600 hover:bg-amber-50' : 'text-emerald-600 hover:bg-emerald-50'
                                  } disabled:opacity-50`}
                                >
                                  {updatingStatusId === student._id ? 'Updating…' : student.isActive ? 'Deactivate' : 'Activate'}
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {!loading && filteredStudents.length > 0 && (
          <div className="flex items-center justify-between border-t border-gray-100 bg-gray-50/50 px-6 py-3">
            <span className="text-sm text-gray-500">
              Showing {startIndex} to {endIndex} of {filteredStudents.length.toLocaleString()} entries
            </span>
            <div className="flex gap-1">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="flex h-8 w-8 items-center justify-center rounded border border-gray-200 bg-white text-gray-400 hover:bg-gray-50 disabled:opacity-40"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7"/></svg>
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1)
                .filter((p) => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1)
                .reduce((acc, p) => {
                  if (acc.length && p - acc[acc.length - 1] > 1) acc.push('...');
                  acc.push(p);
                  return acc;
                }, [])
                .map((p, idx) => (
                  typeof p === 'number' ? (
                    <button
                      key={p}
                      onClick={() => setPage(p)}
                      className={`flex h-8 w-8 items-center justify-center rounded font-semibold text-sm ${p === currentPage ? 'bg-black text-white' : 'border border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}
                    >{p}</button>
                  ) : (
                    <span key={`gap-${idx}`} className="flex h-8 w-8 items-center justify-center text-gray-400">...</span>
                  )
                ))}
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="flex h-8 w-8 items-center justify-center rounded border border-gray-200 bg-white text-gray-400 hover:bg-gray-50 disabled:opacity-40"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"/></svg>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Footer Banner */}
      <div className="mt-6 rounded-xl bg-gray-900 p-6">
        <h3 className="mb-1 font-bold text-gray-100">Academic Integrity Portal</h3>
        <p className="max-w-md text-sm text-gray-400">All student data is encrypted and subject to Ministry of Education data privacy protocols.</p>
      </div>
    </AdminLayout>
  );
}

