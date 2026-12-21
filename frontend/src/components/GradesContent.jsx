/**
 * Shared grades view/edit content used by both AdminGrades and SuperAdminGrades.
 * - Admin: view-only (canEdit=false)
 * - SuperAdmin: view + edit (canEdit=true)
 * Pass canEdit as a prop from the wrapper page.
 */
import { Fragment, useEffect, useMemo, useState, useCallback } from 'react';
import axios from '../api/axios';
import { toast } from 'react-toastify';
import { useBranch } from '../hooks/useBranch';
import { useAuth } from '../hooks/useAuth';
import { useSettings } from '../hooks/useSettings';
import { showDangerConfirmDialog, showPromptDialog } from '../utils/sweetAlert';
import { useAppSelector } from '../store/hooks';
import { useAcademicYear } from '../context/AcademicYearContext';

// ─── helpers ─────────────────────────────────────────────────────────────────
const clampMark = (value, max = 100) => {
  if (value == null) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = Number(value);
  if (Number.isNaN(n)) return null;
  if (n < 0) return 0;
  if (n > max) return max;
  return n;
};

const isSubjectGradeComplete = (grade, components) => {
  if (!grade || grade.isVirtualUngraded || grade.isGraded === false) return false;
  const marks = grade.marks;
  if (!marks || typeof marks !== 'object') return false;
  if (!Array.isArray(components) || components.length === 0) {
    return grade.percentage != null && Number.isFinite(Number(grade.percentage));
  }
  return components.every((c) => {
    const val = marks[c.field];
    if (val === null || val === undefined || val === '') return false;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0;
  });
};

// ─── component ────────────────────────────────────────────────────────────────
export default function GradesContent({ canEdit = false }) {
  const { selectedBranchId, branches, switchBranch, canSwitchBranch, activeSemester } = useBranch();
  const { selectedYear, isViewingHistory, activeYear } = useAcademicYear();

  // ── grading components (dynamic, from API) ──────────────────────────────
  const [gradingConfig, setGradingConfig] = useState({
    components: [
      { name: 'Quiz', weight: 10 },
      { name: 'Assignment', weight: 20 },
      { name: 'Midterm', weight: 30 },
      { name: 'Final', weight: 40 },
    ],
    passMark: 50,
  });

  // components array: [{field: 'Quiz', label: 'Quiz', weight: 10}, ...]
  const components = useMemo(() =>
    gradingConfig.components.map(c => ({ field: c.name, label: c.name, weight: c.weight })),
    [gradingConfig]
  );

  const getMaxForField = useCallback(() => 100, []);

  // ── class list view ──────────────────────────────────────────────────────
  const [classes, setClasses] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('all');
  const [loadingClasses, setLoadingClasses] = useState(false);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [summarySemester, setSummarySemester] = useState(null);
  const [summarySubjects, setSummarySubjects] = useState([]);
  const [summaryGrades, setSummaryGrades] = useState([]);
  const [summaryStudents, setSummaryStudents] = useState([]);
  const [classSearch, setClassSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const { branding, formatDateTime } = useSettings();

  const selectedClass = useMemo(
    () => classes.find((c) => c._id === selectedClassId) || null,
    [classes, selectedClassId],
  );

  const activeGradingBranchId = selectedClass?.branchId || selectedBranchId || null;

  useEffect(() => {
    axios
      .get('/classroom/grading-structure', activeGradingBranchId ? { params: { branchId: activeGradingBranchId } } : undefined)
      .then((r) => {
        if (r.data?.components) {
          setGradingConfig({
            components: r.data.components,
            passMark: r.data.passMark ?? 50,
          });
        }
      })
      .catch(() => {});
  }, [activeGradingBranchId]);

  const availableSections = useMemo(() => {
    if (!selectedClass) return [];
    if (selectedClass.sections && selectedClass.sections.length > 0) {
      return selectedClass.sections;
    }
    const secMap = new Map();
    (selectedClass.students || []).forEach((s) => {
      if (s.sectionId && s.sectionName) {
        secMap.set(s.sectionId, { _id: s.sectionId, id: s.sectionId, name: s.sectionName });
      }
    });
    return Array.from(secMap.values());
  }, [selectedClass]);

  const user = useAppSelector((state) => state.auth.user);

  // Historical Year configuration for Grades page
  const [historicalEditEnabled, setHistoricalEditEnabled] = useState(false);
  const [historicalReason, setHistoricalReason] = useState('');

  const isArchivedYear = useMemo(() => isViewingHistory && selectedYear && activeYear && selectedYear.id !== activeYear.id, [isViewingHistory, selectedYear, activeYear]);
  const isSuperAdmin = user?.role === 'SuperAdmin';
  const canEditHistorical = isSuperAdmin && isArchivedYear;
  const canEditEffective = canEdit && (!isArchivedYear || historicalEditEnabled);

  const handleEnableHistoricalEdit = async () => {
    const { isConfirmed } = await showDangerConfirmDialog({
      title: 'Enable Historical Editing?',
      html: `<p class="text-left text-sm text-slate-600 mb-3">You are about to edit <strong>archived grade records</strong> for <strong>${selectedYear?.year}</strong>.</p><p class="text-left text-sm text-slate-600">This action will be fully audited. Every change will be permanently logged with your account and reason.</p>`,
      confirmButtonText: 'Continue',
    });
    if (!isConfirmed) return;

    const { value: reason, isConfirmed: reasonConfirmed } = await showPromptDialog({
      title: 'Reason for modification',
      inputLabel: 'Provide a brief explanation (required)',
      inputPlaceholder: 'e.g. Correcting data entry error — student grade was entered incorrectly on 2024-03-15',
      inputValidator: (v) => !v || v.trim().length < 10 ? 'Please provide a clear reason (minimum 10 characters)' : null,
      confirmButtonText: 'Enable Historical Editing',
    });
    if (!reasonConfirmed || !reason) return;

    setHistoricalReason(reason.trim());
    setHistoricalEditEnabled(true);
    toast.success('Historical editing enabled. All changes will be audited.', { icon: '⚠️' });
  };

  const handleDisableHistoricalEdit = () => {
    setHistoricalEditEnabled(false);
    setHistoricalReason('');
    toast.info('Historical editing disabled. Viewing in read-only mode.');
  };

  const renderHistoricalBanner = () => {
    if (!isArchivedYear) return null;
    return (
      <div className={`mb-5 rounded-2xl border px-5 py-4 ${
        historicalEditEnabled
          ? 'border-amber-300 bg-amber-50'
          : 'border-slate-300 bg-slate-100'
      }`}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800">
            {historicalEditEnabled
              ? <svg className="h-4 w-4 text-amber-300" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z"/></svg>
              : <svg className="h-4 w-4 text-white" viewBox="0 0 24 24" fill="currentColor"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1s3.1 1.39 3.1 3.1v2z"/></svg>
            }
          </div>
          <div className="flex-1 min-w-0">
            <p className={`font-bold text-sm ${ historicalEditEnabled ? 'text-amber-800' : 'text-slate-700' }`}>
              {historicalEditEnabled
                ? `⚠️  Historical Editing Enabled — ${selectedYear?.year}`
                : `🔒  Viewing: ${selectedYear?.year} — Read Only`
              }
            </p>
            <p className={`text-xs mt-0.5 ${ historicalEditEnabled ? 'text-amber-700' : 'text-slate-500' }`}>
              {historicalEditEnabled
                ? `Reason: "${historicalReason}" — Every change is being permanently logged.`
                : 'This is an archived academic year. All records are read-only.'}
            </p>
          </div>
          {canEditHistorical && (
            historicalEditEnabled ? (
              <button
                onClick={handleDisableHistoricalEdit}
                className="shrink-0 rounded-xl border border-amber-400 bg-white px-4 py-2 text-xs font-bold text-amber-700 transition hover:bg-amber-50"
              >
                Exit Historical Editing
              </button>
            ) : (
              <button
                onClick={handleEnableHistoricalEdit}
                className="shrink-0 rounded-xl border border-slate-400 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
              >
                Enable Historical Editing
              </button>
            )
          )}
        </div>
      </div>
    );
  };

  const userId = user?.id || user?._id || null;

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoadingClasses(true);
    const isAdminOrSuper = user?.role === 'SuperAdmin' || ['SchoolAdmin', 'BranchAdmin', 'LevelAdmin'].includes(user?.scopeType);
    const endpoint = isAdminOrSuper ? '/classroom/options?lean=true' : '/assignments/me';

    // Pass branch filter as a header so the backend scopes the query correctly.
    // This is more reliable than client-side filtering by c.branchId, which
    // breaks whenever a class was created without a branchId (null in DB).
    const headers = selectedBranchId ? { 'x-branch-id': selectedBranchId } : {};

    axios.get(endpoint, { headers })
      .then((r) => {
        if (!active) return;
        let available = [];
        if (isAdminOrSuper) {
          available = r.data?.classes || [];
        } else {
          available = Array.from(
            new Map(
              (r.data || []).map((a) => a.class).filter(Boolean).map((c) => [c._id, c]),
            ).values(),
          );
        }
        setClasses(available);
        setSelectedClassId((prev) =>
          prev && available.some((c) => c._id === prev) ? prev : (available[0]?._id || ''),
        );
      })
      .catch(() => { if (active) toast.error('Failed to load classes.'); })
      .finally(() => { if (active) setLoadingClasses(false); });
    return () => { active = false; };
  }, [selectedBranchId, userId, user?.role, user?.scopeType, selectedYear?.id]);

  useEffect(() => {
    if (!selectedClass?._id) {
      setSummarySemester(null);
      setSummarySubjects([]);
      setSummaryGrades([]);
      setSummaryStudents([]);
      return;
    }
    let active = true;
    setLoadingSummary(true);
    const params = activeSemester?.id ? { semesterId: activeSemester.id } : undefined;
    axios.get(`/classroom/grades/class-summary/${selectedClass._id}`, { params })
      .then((r) => {
        if (!active) return;
        setSummarySemester(r.data?.semester || null);
        setSummarySubjects(Array.isArray(r.data?.subjects) ? r.data.subjects : []);
        setSummaryGrades(Array.isArray(r.data?.grades) ? r.data.grades : []);
        setSummaryStudents(Array.isArray(r.data?.students) ? r.data.students : (selectedClass.students || []));
      })
      .catch(() => {
        if (!active) return;
        setSummarySubjects([]);
        setSummaryGrades([]);
        setSummaryStudents(selectedClass.students || []);
      })
      .finally(() => {
        if (active) setLoadingSummary(false);
      });
    return () => { active = false; };
  }, [selectedClass?._id, activeSemester?.id]);

  const buildStudentCourseRows = useCallback((studentId, existingGrades = [], subjectsList = [], klass = selectedClass) => {
    const fallbackClassId = klass?._id || klass?.id || existingGrades[0]?.class || '';
    const byNorm = new Map();
    const rows = (existingGrades || []).map((g) => {
      const subjLabel = String(g.subject || 'General').trim();
      byNorm.set(subjLabel.toLowerCase(), true);
      return {
        ...g,
        classRef: g.classRef || (klass ? { _id: klass._id, id: klass._id, name: klass.name } : null),
      };
    });

    (subjectsList || []).forEach((subjName) => {
      const cleanName = String(subjName || '').trim();
      const norm = cleanName.toLowerCase();
      if (!cleanName || byNorm.has(norm)) return;
      byNorm.set(norm, true);
      rows.push({
        _id: `ungraded::${cleanName}`,
        isVirtualUngraded: true,
        student: studentId,
        class: fallbackClassId,
        subject: cleanName,
        marks: {},
        submissionStatus: 'NotGraded',
        total: null,
        percentage: null,
        isGraded: false,
        classRef: klass ? { _id: klass._id, id: klass._id, name: klass.name } : null,
        semester: summarySemester || activeSemester || null,
      });
    });

    return rows.sort((a, b) => String(a.subject || '').localeCompare(String(b.subject || '')));
  }, [selectedClass, summarySemester, activeSemester]);

  const studentSubjectGradeMap = useMemo(() => {
    const map = new Map();
    summaryGrades.forEach((g) => {
      const sid = g.student;
      const subjKey = String(g.subject || 'General').trim().toLowerCase();
      if (!sid) return;
      if (!map.has(sid)) map.set(sid, new Map());
      map.get(sid).set(subjKey, g);
    });
    return map;
  }, [summaryGrades]);

  const classRows = useMemo(
    () => (summaryStudents.length > 0 ? summaryStudents : (selectedClass?.students || [])).map((student) => ({ student })),
    [summaryStudents, selectedClass],
  );

  const filteredClassRows = useMemo(() => {
    let list = classRows;
    if (selectedSectionId !== 'all') {
      list = list.filter((r) => r.student.sectionId === selectedSectionId || r.student.sectionName === selectedSectionId);
    }
    const q = classSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((r) =>
      (r.student.user?.name || '').toLowerCase().includes(q) ||
      (r.student.studentId || '').toLowerCase().includes(q),
    );
  }, [classRows, selectedSectionId, classSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredClassRows.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedClassRows = useMemo(
    () => filteredClassRows.slice(startIndex, startIndex + pageSize),
    [filteredClassRows, startIndex, pageSize],
  );

  // ── student detail view ──────────────────────────────────────────────────
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [studentGrades, setStudentGrades] = useState([]);
  const [loadingStudentGrades, setLoadingStudentGrades] = useState(false);
  const [expandedGradeIds, setExpandedGradeIds] = useState(() => new Set());
  const [editingId, setEditingId] = useState(null);
  const [editMarks, setEditMarks] = useState({});
  const [saving, setSaving] = useState(false);
  const [recallingGradeId, setRecallingGradeId] = useState(null);
  const [massRecallSubject, setMassRecallSubject] = useState('ALL');
  const [massRecalling, setMassRecalling] = useState(false);

  const openStudent = useCallback((student) => {
    setSelectedStudent(student);
    setExpandedGradeIds(new Set());
    setEditingId(null);

    // Use already-loaded class summary grades merged with all registered subjects
    const preloaded = summaryGrades.filter((g) => g.student === student._id);

    if (preloaded.length > 0 || !loadingSummary) {
      setStudentGrades(buildStudentCourseRows(student._id, preloaded, summarySubjects, selectedClass));
      setLoadingStudentGrades(false);
      return;
    }

    setStudentGrades([]);
    setLoadingStudentGrades(true);
    axios.get(`/classroom/grades/student/${student._id}`)
      .then((r) => setStudentGrades(buildStudentCourseRows(student._id, r.data || [], summarySubjects, selectedClass)))
      .catch(() => toast.error('Failed to load student grades.'))
      .finally(() => setLoadingStudentGrades(false));
  }, [summaryGrades, summarySubjects, selectedClass, loadingSummary, buildStudentCourseRows]);

  const toggleDetails = (gradeId) => {
    setExpandedGradeIds((prev) => {
      const next = new Set(prev);
      next.has(gradeId) ? next.delete(gradeId) : next.add(gradeId);
      return next;
    });
  };

  const startEdit = (grade) => {
    setEditingId(grade._id);
    setExpandedGradeIds((prev) => new Set(prev).add(grade._id));
    // Build edit state keyed by component name
    const initial = {};
    components.forEach(c => {
      initial[c.field] = grade.marks?.[c.field] ?? null;
    });
    setEditMarks(initial);
  };

  const handleRecallGrade = async (grade) => {
    const { isConfirmed } = await showDangerConfirmDialog({
      title: 'Recall Grade to Draft?',
      text: `Recall ${grade.subject || 'this subject'} for ${selectedStudent?.user?.name || 'this student'} back to Draft so the teacher can edit and resubmit?`,
      confirmButtonText: 'Yes, Recall to Draft',
    });
    if (!isConfirmed) return;

    setRecallingGradeId(grade._id);
    try {
      const res = await axios.post('/classroom/grades/recall', {
        classId: grade.class,
        subject: grade.subject || 'General',
        studentIds: [selectedStudent._id],
        semesterId: grade.semester?.id || undefined,
      });
      toast.success(res.data?.message || 'Grade recalled to Draft.');
      const refreshed = await axios.get(`/classroom/grades/student/${selectedStudent._id}`, { headers: { 'x-no-cache': '1' } });
      const freshList = refreshed.data || [];
      setStudentGrades(freshList);
      setSummaryGrades((prev) =>
        prev.map((g) => freshList.find((fg) => fg._id === g._id) || g),
      );
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to recall grade.');
    } finally {
      setRecallingGradeId(null);
    }
  };

  const handleEditChange = (field, value) => {
    const component = components.find(c => c.field === field);
    const maxScore = component?.weight || 100;
    setEditMarks((prev) => ({ ...prev, [field]: value === '' || value === null ? null : Math.min(maxScore, Math.max(0, Number(value))) }));
  };

  const handleSave = async (grade) => {
    setSaving(true);
    try {
      // Build marks object using component names as keys
      const marks = {};
      components.forEach(c => { marks[c.field] = editMarks[c.field] ?? null; });
      const targetClassId = grade.class || selectedClass?._id;
      const targetSemesterId = grade.semester?.id || summarySemester?.id || activeSemester?.id || undefined;

      await axios.post('/classroom/grades', {
        classId: targetClassId,
        subject: grade.subject || 'General',
        semesterId: targetSemesterId,
        gradesData: [{ student: selectedStudent._id, marks }],
      }, {
        headers: historicalEditEnabled && historicalReason ? { 'x-modification-reason': historicalReason } : {}
      });
      toast.success('Grade saved.');
      setEditingId(null);
      if (selectedClass?._id) {
        try {
          const refreshed = await axios.get(`/classroom/grades/class-summary/${selectedClass._id}`, {
            params: targetSemesterId ? { semesterId: targetSemesterId } : undefined,
            headers: { 'x-no-cache': '1' },
          });
          const freshSubjects = Array.isArray(refreshed.data?.subjects) ? refreshed.data.subjects : summarySubjects;
          const freshGrades = Array.isArray(refreshed.data?.grades) ? refreshed.data.grades : [];
          setSummarySemester(refreshed.data?.semester || null);
          setSummarySubjects(freshSubjects);
          setSummaryGrades(freshGrades);
          const studentFresh = freshGrades.filter((g) => g.student === selectedStudent._id);
          setStudentGrades(buildStudentCourseRows(selectedStudent._id, studentFresh, freshSubjects, selectedClass));
        } catch {
          toast.error('Failed to reload grades.');
        }
      } else {
        axios.get(`/classroom/grades/student/${selectedStudent._id}`, { headers: { 'x-no-cache': '1' } })
          .then((r) => {
            const freshList = r.data || [];
            setStudentGrades(buildStudentCourseRows(selectedStudent._id, freshList, summarySubjects, selectedClass));
          })
          .catch(() => toast.error('Failed to reload grades.'));
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save grade.');
    } finally {
      setSaving(false);
    }
  };

  const filteredStudentIdsSet = useMemo(
    () => new Set(filteredClassRows.map((r) => r.student._id)),
    [filteredClassRows],
  );

  const recallableGrades = useMemo(
    () =>
      summaryGrades.filter((g) => {
        if (!filteredStudentIdsSet.has(g.student)) return false;
        if (g.submissionStatus !== 'SubmittedToHomeroom' && g.submissionStatus !== 'ApprovedByHomeroom') {
          return false;
        }
        if (massRecallSubject !== 'ALL' && (g.subject || 'General') !== massRecallSubject) {
          return false;
        }
        return true;
      }),
    [summaryGrades, filteredStudentIdsSet, massRecallSubject],
  );

  const handleMassRecall = async () => {
    if (!selectedClass?._id || recallableGrades.length === 0) return;
    const scopeText = massRecallSubject === 'ALL' ? 'all subjects' : massRecallSubject;
    const isFiltered = selectedSectionId !== 'all' || Boolean(classSearch.trim());
    const { isConfirmed } = await showDangerConfirmDialog({
      title: 'Mass Recall Grades to Draft?',
      text: `Recall ${recallableGrades.length} submitted/approved grade(s) for ${scopeText} in ${selectedClass.name}${isFiltered ? ' (filtered students)' : ''} back to Draft? Teachers will be able to edit and resubmit them.`,
      confirmButtonText: `Yes, Recall ${recallableGrades.length} Grade(s)`,
    });
    if (!isConfirmed) return;

    setMassRecalling(true);
    try {
      const res = await axios.post('/classroom/grades/recall', {
        classId: selectedClass._id,
        ...(massRecallSubject !== 'ALL' ? { subject: massRecallSubject } : {}),
        semesterId: summarySemester?.id || activeSemester?.id || undefined,
        ...(isFiltered ? { studentIds: Array.from(filteredStudentIdsSet) } : {}),
      });
      toast.success(res.data?.message || 'Grades recalled to Draft.');
      const refreshed = await axios.get(`/classroom/grades/class-summary/${selectedClass._id}`, {
        params: (summarySemester?.id || activeSemester?.id) ? { semesterId: summarySemester?.id || activeSemester?.id } : undefined,
        headers: { 'x-no-cache': '1' },
      });
      setSummarySemester(refreshed.data?.semester || null);
      setSummarySubjects(Array.isArray(refreshed.data?.subjects) ? refreshed.data.subjects : []);
      setSummaryGrades(Array.isArray(refreshed.data?.grades) ? refreshed.data.grades : []);
      setSummaryStudents(Array.isArray(refreshed.data?.students) ? refreshed.data.students : (selectedClass.students || []));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to recall grades.');
    } finally {
      setMassRecalling(false);
    }
  };

  // ── render ────────────────────────────────────────────────────────────────
  return selectedStudent ? (
    /* ── Student detail ───────────────────────────────────────────────────── */
    <div>
      {/* Header */}
      <div className="mb-6 flex items-center gap-4">
        <button
          onClick={() => { setSelectedStudent(null); setEditingId(null); }}
          className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
            <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z" />
          </svg>
          Back to class
        </button>
        <div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900">
            {selectedStudent.user?.name || '—'}
          </h1>
          <p className="text-sm text-slate-500">
            {selectedStudent.studentId} · All subjects
            {canEdit && (
              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-700">
                Edit enabled
              </span>
            )}
          </p>
        </div>
      </div>

      {renderHistoricalBanner()}

      {/* Notice */}
      {canEditEffective ? (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <svg className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2a10 10 0 1 0 0 20A10 10 0 0 0 12 2zm0 15.5a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm1-5h-2V7h2v5.5z" />
          </svg>
          <p className="text-xs font-medium text-amber-800">
            Every edit is permanently recorded in the audit log with your user ID and timestamp.
          </p>
        </div>
      ) : (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3">
          <svg className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2a10 10 0 1 0 0 20A10 10 0 0 0 12 2zm0 15.5a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm1-5h-2V7h2v5.5z" />
          </svg>
          <p className="text-xs font-medium text-blue-800">View-only.</p>
        </div>
      )}

      {/* Subject grades table */}
      {loadingStudentGrades ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-20 text-slate-400 shadow-sm">
          <div className="mr-3 h-5 w-5 animate-spin rounded-full border-2 border-slate-200 border-t-slate-600" />
          Loading grades…
        </div>
      ) : studentGrades.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white py-16 text-center text-sm text-slate-400 shadow-sm">
          No grade records for this student yet.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-3.5 font-semibold">Subject</th>
                  <th className="px-4 py-3.5 font-semibold">Class / Semester</th>
                  <th className="px-4 py-3.5 font-semibold">Status</th>
                  <th className="px-4 py-3.5 text-center font-semibold">Total Score</th>
                  <th className="px-4 py-3.5 text-center font-semibold">Result</th>
                  <th className="px-5 py-3.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {studentGrades.map((grade) => {
                  const isEditing = editingId === grade._id;
                  const isExpanded = expandedGradeIds.has(grade._id) || isEditing;
                  const displayMarks = isEditing ? editMarks : (grade.marks || {});
                  const hasScore = grade.isGraded !== false && grade.percentage != null && Number.isFinite(Number(grade.percentage));
                  const isComplete = isSubjectGradeComplete(grade, components);
                  const totalScore = hasScore ? Number(grade.percentage ?? grade.total ?? 0) : null;
                  const passMark = Number(gradingConfig.passMark ?? 50);
                  const isPassed = isComplete && hasScore && totalScore >= passMark;
                  const status = grade.submissionStatus || 'Draft';
                  const statusBadge =
                    status === 'ApprovedByHomeroom'
                      ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
                      : status === 'SubmittedToHomeroom'
                      ? 'bg-amber-50 text-amber-800 ring-amber-600/20'
                      : status === 'NotGraded'
                      ? 'bg-slate-50 text-slate-400 ring-slate-300/40'
                      : 'bg-slate-100 text-slate-600 ring-slate-500/20';
                  const statusLabel =
                    status === 'ApprovedByHomeroom'
                      ? 'Approved'
                      : status === 'SubmittedToHomeroom'
                      ? 'Submitted'
                      : status === 'NotGraded'
                      ? 'Not Graded'
                      : 'Draft';

                  return (
                    <Fragment key={grade._id}>
                      <tr className="transition hover:bg-slate-50/70">
                        <td className="px-5 py-3.5 font-bold text-slate-900">
                          {grade.subject || 'General'}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-500">
                          <div className="font-medium text-slate-700">{grade.classRef?.name || '—'}</div>
                          {grade.semester?.name && <div>{grade.semester.name}</div>}
                        </td>
                        <td className="px-4 py-3.5">
                          <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ring-inset ${statusBadge}`}>
                            {statusLabel}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-center font-black tabular-nums text-slate-900">
                          {hasScore ? (
                            <>
                              {totalScore.toFixed(1)} <span className="text-xs font-normal text-slate-400">/ 100</span>
                            </>
                          ) : (
                            <span className="font-semibold text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          {isComplete && hasScore ? (
                            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              isPassed ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                            }`}>
                              {isPassed ? 'Pass' : 'Fail'}
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">
                              Pending
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => toggleDetails(grade._id)}
                              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                            >
                              {isExpanded ? 'Hide Details' : 'Show Details'}
                            </button>
                            {canEdit && canEditEffective && (status === 'SubmittedToHomeroom' || status === 'ApprovedByHomeroom') && !isEditing && (
                              <button
                                type="button"
                                onClick={() => handleRecallGrade(grade)}
                                disabled={recallingGradeId === grade._id}
                                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
                              >
                                {recallingGradeId === grade._id ? 'Recalling…' : 'Recall to Draft'}
                              </button>
                            )}
                            {canEdit && canEditEffective && (
                              isEditing ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setEditingId(null)}
                                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSave(grade)}
                                    disabled={saving}
                                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                                  >
                                    {saving ? 'Saving…' : 'Save'}
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => startEdit(grade)}
                                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500"
                                >
                                  Edit
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr key={`${grade._id}-details`} className="bg-slate-50/70">
                          <td colSpan={6} className="px-5 py-4">
                            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                              <table className="w-full text-left text-xs">
                                <thead>
                                  <tr className="border-b border-slate-100 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-400">
                                    <th className="px-4 py-2.5 font-semibold">Assessment</th>
                                    <th className="px-4 py-2.5 text-center font-semibold">Weight</th>
                                    <th className="px-4 py-2.5 text-center font-semibold">Score</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {components.map((c) => (
                                    <tr key={c.field}>
                                      <td className="px-4 py-2.5 font-semibold text-slate-800">{c.label}</td>
                                      <td className="px-4 py-2.5 text-center text-slate-500">{c.weight}%</td>
                                      <td className="px-4 py-2.5 text-center">
                                        {isEditing ? (
                                          <input
                                            type="number"
                                            min="0"
                                            max={c.weight}
                                            value={displayMarks[c.field] ?? ''}
                                            onChange={(e) => handleEditChange(c.field, e.target.value === '' ? null : e.target.value)}
                                            className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-center text-xs font-bold outline-none focus:border-indigo-400 focus:bg-white"
                                            placeholder="—"
                                          />
                                        ) : (
                                          <span className={`font-bold tabular-nums ${displayMarks[c.field] != null ? 'text-slate-900' : 'text-slate-300'}`}>
                                            {displayMarks[c.field] != null ? `${displayMarks[c.field]} / ${c.weight}` : '—'}
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  ) : (
    /* ── Class list ───────────────────────────────────────────────────────── */
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">Grade Management</h1>
          <p className="mt-1 text-sm text-slate-500">
            Active semester marks by subject are shown beside each student. Click Show Details for per-assessment scores.
            {canEditEffective && ' SuperAdmin can edit or recall grades.'}
          </p>
        </div>
        {(summarySemester || activeSemester) && (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-xs font-bold text-violet-700">
            <span className="h-1.5 w-1.5 rounded-full bg-violet-500" />
            <span>{(summarySemester || activeSemester).name}</span>
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="mb-5 flex flex-wrap items-end gap-3">
        {canSwitchBranch && (
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">Branch</label>
            <select
              value={selectedBranchId || ''}
              onChange={(e) => switchBranch(e.target.value || null)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 outline-none transition focus:border-slate-300 focus:ring-4 focus:ring-slate-900/5"
            >
              <option value="">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">Class</label>
          <select
            value={selectedClassId}
            onChange={(e) => { setSelectedClassId(e.target.value); setSelectedSectionId('all'); setClassSearch(''); setCurrentPage(1); }}
            disabled={loadingClasses}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 outline-none transition focus:border-slate-300 focus:ring-4 focus:ring-slate-900/5"
          >
            {classes.length === 0 && <option value="">No classes</option>}
            {classes.map((c) => (
              <option key={c._id} value={c._id}>{c.name} {c.stream ? `(${c.stream})` : ''} · {c.subject || 'General'}</option>
            ))}
          </select>
        </div>
        {availableSections.length > 0 && (
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">Section</label>
            <select
              value={selectedSectionId}
              onChange={(e) => { setSelectedSectionId(e.target.value); setCurrentPage(1); }}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 outline-none transition focus:border-slate-300 focus:ring-4 focus:ring-slate-900/5"
            >
              <option value="all">All Sections</option>
              {availableSections.map((sec) => (
                <option key={sec._id || sec.id} value={sec._id || sec.id}>{sec.name}</option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">Search</label>
          <input
            value={classSearch}
            onChange={(e) => { setClassSearch(e.target.value); setCurrentPage(1); }}
            placeholder="Name or ID…"
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm outline-none transition focus:border-slate-300 focus:ring-4 focus:ring-slate-900/5"
          />
        </div>
        {canEdit && canEditEffective && summarySubjects.length > 0 && (
          <div className="lg:ml-auto">
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">Mass Recall</label>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Mass recall subject scope"
                value={massRecallSubject}
                onChange={(e) => setMassRecallSubject(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 outline-none transition focus:border-slate-300 focus:ring-4 focus:ring-slate-900/5"
              >
                <option value="ALL">All Subjects</option>
                {summarySubjects.map((subj) => (
                  <option key={subj} value={subj}>{subj}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleMassRecall}
                disabled={massRecalling || recallableGrades.length === 0}
                className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-800 transition hover:bg-amber-100 disabled:opacity-40"
              >
                {massRecalling ? 'Recalling…' : `Recall to Draft (${recallableGrades.length})`}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Student table */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        {loadingClasses ? (
          <div className="flex items-center justify-center py-20 text-slate-400">
            <div className="mr-3 h-5 w-5 animate-spin rounded-full border-2 border-slate-200 border-t-slate-600" />
            Loading…
          </div>
        ) : !selectedClass ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400">
            <svg className="mb-4 h-12 w-12 text-slate-200" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
            </svg>
            <p className="text-sm font-semibold text-slate-500">No classes assigned</p>
            <p className="mt-1 text-xs text-slate-400">You have no classes assigned yet. Contact your administrator.</p>
          </div>
        ) : filteredClassRows.length === 0 ? (
          <p className="py-16 text-center text-sm text-slate-400">
            {classRows.length === 0 ? 'No students in this class.' : 'No students match your search.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="sticky left-0 z-10 bg-slate-50 px-5 py-3.5 font-semibold">Student</th>
                  {summarySubjects.map((subj) => (
                    <th key={subj} className="whitespace-nowrap px-3 py-3.5 text-center font-semibold">
                      {subj}
                    </th>
                  ))}
                  {summarySubjects.length > 0 && (
                    <th className="whitespace-nowrap px-3 py-3.5 text-center font-semibold">Avg</th>
                  )}
                  <th className="px-5 py-3.5 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedClassRows.map((row) => {
                  const subjMap = studentSubjectGradeMap.get(row.student._id);
                  const gradedTotals = summarySubjects
                    .map((subj) => subjMap?.get(String(subj).trim().toLowerCase()))
                    .filter((g) => g && g.isGraded !== false && g.percentage != null && Number.isFinite(Number(g.percentage)))
                    .map((g) => Number(g.percentage ?? g.total ?? 0));
                  const avg = gradedTotals.length > 0
                    ? (gradedTotals.reduce((a, b) => a + b, 0) / gradedTotals.length).toFixed(1)
                    : null;
                  const passMark = Number(gradingConfig.passMark ?? 50);

                  return (
                    <tr key={row.student._id} className="transition hover:bg-slate-50">
                      <td className="sticky left-0 z-10 bg-white px-5 py-3.5">
                        <button onClick={() => openStudent(row.student)} className="group text-left">
                          <div className="font-semibold text-indigo-600 group-hover:underline">
                            {row.student.user?.name || '—'}
                          </div>
                          <div className="text-xs text-slate-400">{row.student.studentId}</div>
                        </button>
                      </td>
                      {summarySubjects.map((subj) => {
                        const g = subjMap?.get(String(subj).trim().toLowerCase());
                        if (!g || g.isGraded === false || g.percentage == null || !Number.isFinite(Number(g.percentage))) {
                          return (
                            <td key={subj} className="px-3 py-3.5 text-center text-xs text-slate-300">
                              —
                            </td>
                          );
                        }
                        const score = Number(g.percentage ?? g.total ?? 0);
                        const isComplete = isSubjectGradeComplete(g, components);
                        const passed = score >= passMark;
                        const pillTone = !isComplete
                          ? 'bg-slate-100 text-slate-700'
                          : passed
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-rose-50 text-rose-700';
                        const dotColor =
                          g.submissionStatus === 'ApprovedByHomeroom'
                            ? 'bg-emerald-500'
                            : g.submissionStatus === 'SubmittedToHomeroom'
                            ? 'bg-amber-500'
                            : 'bg-slate-400';
                        return (
                          <td key={subj} className="px-3 py-3.5 text-center">
                            <span
                              title={`${subj}: ${score.toFixed(1)}/100 (${isComplete ? (passed ? 'Pass' : 'Fail') : 'Pending'})`}
                              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-bold tabular-nums ${pillTone}`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
                              {score.toFixed(1)}
                            </span>
                          </td>
                        );
                      })}
                      {summarySubjects.length > 0 && (
                        <td className="px-3 py-3.5 text-center font-black tabular-nums text-slate-900">
                          {avg != null ? `${avg}%` : '—'}
                        </td>
                      )}
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => openStudent(row.student)}
                          className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                        >
                          {loadingSummary ? 'Loading…' : 'Show Details'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {filteredClassRows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
            <div className="flex items-center gap-2">
              <span>
                Showing <strong className="text-slate-700">{startIndex + 1}</strong>–
                <strong className="text-slate-700">{Math.min(startIndex + pageSize, filteredClassRows.length)}</strong> of{' '}
                <strong className="text-slate-700">{filteredClassRows.length}</strong> students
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
        )}
      </section>
    </div>
  );
}
