import { useEffect, useMemo, useState, useContext, useRef } from 'react';
import { showConfirmDialog, showDangerConfirmDialog, showPromptDialog } from '../utils/sweetAlert';
import axios from '../api/axios';
import AdminLayout from '../components/AdminLayout';
import SuperAdminLayout from '../components/SuperAdminLayout';
import { toast } from 'react-toastify';
import { useSettings } from '../hooks/useSettings';
import { printReportCard } from '../utils/printReportCard';
import { useBranch } from '../hooks/useBranch';
import { useAuth } from '../hooks/useAuth';

const getStudentOptionId = (s) => s?._id || s?.id || '';
const getStudentDisplayName = (s) => s?.user?.name || s?.name || 'Student';
const getGradeSubjectLabel = (g) => g?.subjectRef?.name || g?.subject || g?.class?.subject || 'Subject';
const getGradeClassLabel = (g) => g?.class ? `${g.class.name}${g.class.stream ? ` (${g.class.stream})` : ''}` : '—';

const WORKFLOW_LABELS = {
  Draft: { label: 'Draft', cls: 'bg-slate-100 text-slate-500' },
  HomeroomReview: { label: 'Homeroom Review', cls: 'bg-amber-50 text-amber-700' },
  BranchAdminReview: { label: 'Branch Admin Review', cls: 'bg-blue-50 text-blue-700' },
  AdminReview: { label: 'Branch Admin Review', cls: 'bg-blue-50 text-blue-700' },
  Published: { label: 'Published', cls: 'bg-emerald-50 text-emerald-700' },
};

function WorkflowBadge({ status }) {
  const { label, cls } = WORKFLOW_LABELS[status] || WORKFLOW_LABELS.Draft;
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${cls}`}>{label}</span>
  );
}

export default function ReportCards() {
  const { branding, logoUrl, grading } = useSettings();
  const { activeSemester, selectedBranchId } = useBranch();
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SuperAdmin';

  // Grading structure from SuperAdmin Settings → fetched from /classroom/grading-structure
  const DEFAULT_COMPONENTS = [
    { name: 'Quiz', weight: 10 },
    { name: 'Assignment', weight: 20 },
    { name: 'Midterm', weight: 30 },
    { name: 'Final', weight: 40 },
  ];
  const [gradingComponents, setGradingComponents] = useState(DEFAULT_COMPONENTS);

  // Raw score is now stored directly, no conversion needed
  // e.g. pctToRaw(8, 10) → '8'  |  pctToRaw(9, 10) → '9'
  const pctToRaw = (raw, weight) => {
    if (raw == null || weight == null || Number(weight) === 0) return '—';
    return raw % 1 === 0 ? String(raw) : raw.toFixed(2);
  };

  const [years, setYears] = useState([]);
  const [selectedYear, setSelectedYear] = useState('');
  const [selectedSemesterId, setSelectedSemesterId] = useState('');
  const [students, setStudents] = useState([]);
  const [selectedStudent, setSelectedStudent] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [studentPage, setStudentPage] = useState(1);
  const [studentPickerOpen, setStudentPickerOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [comments, setComments] = useState('');
  const [busy, setBusy] = useState('');

  // Historical editing state
  const [historicalEditEnabled, setHistoricalEditEnabled] = useState(false);
  const [historicalReason, setHistoricalReason] = useState('');

  // Track toast IDs to prevent duplicates
  const toastIdRef = useRef(null);

  // Helper to show toast without duplicates
  const showToast = (message, type = 'success') => {
    if (toastIdRef.current) {
      toast.dismiss(toastIdRef.current);
    }
    let id;
    if (type === 'success') {
      id = toast.success(message);
    } else if (type === 'error') {
      id = toast.error(message);
    } else if (type === 'info') {
      id = toast.info(message);
    } else {
      id = toast(message);
    }
    toastIdRef.current = id;
  };

  const activeYear = useMemo(
    () => years.find((y) => y.id === selectedYear) || years.find((y) => y.isActive) || null,
    [years, selectedYear]
  );

  // Derive whether the selected year is archived
  const isArchivedYear = useMemo(() => activeYear && !activeYear.isActive, [activeYear]);

  // Historical editing is only valid for SuperAdmin when viewing an archived year
  const canEditHistorical = isSuperAdmin && isArchivedYear;

  // In historical mode, all mutating calls must include the reason header
  const getHistoricalHeaders = () =>
    historicalEditEnabled && historicalReason
      ? { 'x-modification-reason': historicalReason }
      : {};

  // When year switches, disable historical editing
  useEffect(() => {
    setHistoricalEditEnabled(false);
    setHistoricalReason('');
  }, [selectedYear]);

  // Class-level report card list for pipeline view
  const [classCards, setClassCards] = useState([]);
  const [classCardSearch, setClassCardSearch] = useState('');
  const [classCardPage, setClassCardPage] = useState(1);
  const [loadingYears, setLoadingYears] = useState(true);
  const [loadingClasses, setLoadingClasses] = useState(false);
  const [loadingClassCards, setLoadingClassCards] = useState(false);
  const [loadedCardsQueryKey, setLoadedCardsQueryKey] = useState('');
  const [rawClasses, setRawClasses] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');

  // Semesters available for the chosen year
  const yearSemesters = useMemo(
    () => activeYear?.semesters || [],
    [activeYear]
  );

  // Derived current class object and its sections
  const currentClass = useMemo(() => (
    rawClasses.find((c) => (c._id || c.id) === selectedClassId) || null
  ), [rawClasses, selectedClassId]);

  const availableSections = useMemo(() => (
    currentClass?.sections || []
  ), [currentClass]);

  // Target ID to fetch class/section report cards
  const effectiveTargetId = selectedSectionId || selectedClassId;
  const currentCardsQueryKey = effectiveTargetId && selectedYear
    ? `${effectiveTargetId}:${selectedYear}:${selectedSemesterId || ''}`
    : '';
  const isLoadingClassOverview =
    loadingYears ||
    loadingClasses ||
    loadingClassCards ||
    (Boolean(currentCardsQueryKey) && loadedCardsQueryKey !== currentCardsQueryKey);

  const CLASS_CARDS_PAGE_SIZE = 15;

  const filteredClassCards = useMemo(() => {
    if (!Array.isArray(classCards)) return [];
    const q = classCardSearch.toLowerCase().trim();
    if (!q) return classCards;
    return classCards.filter((rc) =>
      (rc.student?.user?.name || '').toLowerCase().includes(q) ||
      (rc.student?.studentId || '').toLowerCase().includes(q)
    );
  }, [classCards, classCardSearch]);

  const totalClassCardPages = Math.max(1, Math.ceil(filteredClassCards.length / CLASS_CARDS_PAGE_SIZE));
  const safeClassCardPage = Math.min(classCardPage, totalClassCardPages);
  const classCardStartIndex = (safeClassCardPage - 1) * CLASS_CARDS_PAGE_SIZE;
  const paginatedClassCards = useMemo(
    () => filteredClassCards.slice(classCardStartIndex, classCardStartIndex + CLASS_CARDS_PAGE_SIZE),
    [filteredClassCards, classCardStartIndex]
  );

  useEffect(() => {
    setClassCardPage(1);
  }, [effectiveTargetId, selectedYear, selectedSemesterId]);

  // Process classes data into clean deduplicated class entries
  const processClassesData = (classesData) => {
    const uniqueClasses = [];
    const seenIds = new Set();
    classesData.forEach((c) => {
      const cid = c._id || c.id;
      if (cid && !seenIds.has(cid)) {
        seenIds.add(cid);
        uniqueClasses.push(c);
      }
    });
    setRawClasses(uniqueClasses);
    if (uniqueClasses.length > 0) {
      setSelectedClassId((prev) =>
        prev && uniqueClasses.some((uc) => (uc._id || uc.id) === prev) ? prev : (uniqueClasses[0]._id || uniqueClasses[0].id)
      );
    } else {
      setSelectedClassId('');
      setSelectedSectionId('');
      setClassCards([]);
    }
  };

  // Auto-select active semester when year or activeSemester changes
  useEffect(() => {
    if (!yearSemesters.length) return;
    // Prefer the globally active semester if it belongs to this year
    const match = yearSemesters.find((s) => s.id === activeSemester?.id);
    if (match) {
      setSelectedSemesterId(match.id);
    } else {
      // Fall back to Semester 1
      const sem1 = yearSemesters.find((s) => s.order === 1) || yearSemesters[0];
      if (sem1) setSelectedSemesterId(sem1.id);
    }
  }, [yearSemesters, activeSemester]);

  // Re-fetch classes whenever the selected year changes (also handles initial load)
  useEffect(() => {
    if (!selectedYear) return;
    let cancelled = false;
    setLoadingClasses(true);
    axios.get('/classroom/classes').then((r) => {
      if (cancelled) return;
      const classesData = r.data || [];
      processClassesData(classesData);
    }).catch(() => {
      if (!cancelled) {
        setRawClasses([]);
        setSelectedClassId('');
        setSelectedSectionId('');
        setClassCards([]);
        setLoadingClassCards(false);
      }
    }).finally(() => {
      if (!cancelled) setLoadingClasses(false);
    });
    return () => { cancelled = true; };
  }, [selectedYear]);

  const STUDENT_PAGE_SIZE = 15;

  const sortedStudents = useMemo(() => (
    [...students].sort((a, b) => getStudentDisplayName(a).localeCompare(getStudentDisplayName(b)))
  ), [students]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.toLowerCase().trim();
    if (!q) return sortedStudents;
    return sortedStudents.filter((s) =>
      getStudentDisplayName(s).toLowerCase().includes(q) ||
      (s.studentId || '').toLowerCase().includes(q) ||
      (s.grade || '').toLowerCase().includes(q) ||
      (s.stream || '').toLowerCase().includes(q)
    );
  }, [sortedStudents, studentSearch]);

  const totalStudentPages = Math.max(1, Math.ceil(filteredStudents.length / STUDENT_PAGE_SIZE));
  const safeStudentPage = Math.min(studentPage, totalStudentPages);
  const studentStartIndex = (safeStudentPage - 1) * STUDENT_PAGE_SIZE;
  const paginatedStudents = useMemo(
    () => filteredStudents.slice(studentStartIndex, studentStartIndex + STUDENT_PAGE_SIZE),
    [filteredStudents, studentStartIndex]
  );

  useEffect(() => {
    let cancelled = false;
    setLoadingYears(true);
    axios.get('/academic-years').then((r) => {
      if (cancelled) return;
      const yearList = r.data || [];
      setYears(yearList);
      const active = yearList.find((y) => y.isActive) || yearList[0];
      if (active) {
        setLoadingClasses(true);
        setSelectedYear(active.id);
      }
    }).catch(console.error).finally(() => {
      if (!cancelled) setLoadingYears(false);
    });

    axios.get('/students').then((r) => {
      if (cancelled) return;
      const payload = r.data;
      setStudents(Array.isArray(payload) ? payload : (payload?.students || []));
    }).catch(console.error);

    return () => { cancelled = true; };
  }, []);

  // Load grading structure configured for the selected class/branch (falls back to school default)
  useEffect(() => {
    const branchId = currentClass?.branchId || selectedBranchId || null;
    axios.get('/classroom/grading-structure', branchId ? { params: { branchId } } : undefined)
      .then((r) => {
        if (r.data?.components && Array.isArray(r.data.components) && r.data.components.length > 0) {
          setGradingComponents(r.data.components);
        }
      })
      .catch(() => { /* use defaults */ });
  }, [currentClass?.branchId, selectedBranchId]);

  // Load class-level cards when target class/section, year, or semester changes
  useEffect(() => {
    if (!effectiveTargetId || !selectedYear) return;
    let cancelled = false;
    const queryKey = currentCardsQueryKey;
    setLoadingClassCards(true);
    const params = selectedSemesterId ? `?semesterId=${selectedSemesterId}` : '';
    axios.get(`/report-cards/class/${effectiveTargetId}/${selectedYear}${params}`)
      .then((r) => {
        if (cancelled) return;
        const data = r.data;
        if (Array.isArray(data)) {
          setClassCards(data);
        } else if (data && typeof data === 'object') {
          setClassCards([]);
        } else {
          setClassCards([]);
        }
      })
      .catch(() => {
        if (!cancelled) setClassCards([]);
      })
      .finally(() => {
        if (!cancelled) {
          setLoadedCardsQueryKey(queryKey);
          setLoadingClassCards(false);
        }
      });
    return () => { cancelled = true; };
  }, [effectiveTargetId, selectedYear, selectedSemesterId, currentCardsQueryKey]);

  // ── Compile ────────────────────────────────────────────────────────────────
  const handleCompile = async () => {
    if (!selectedYear) return;
    if (isArchivedYear && !historicalEditEnabled) {
      toast.error('Enable Historical Editing first to compile archived report cards.');
      return;
    }
    const semLabel = yearSemesters.find((s) => s.id === selectedSemesterId)?.name || 'current semester';
    const { isConfirmed } = await showConfirmDialog({
      title: 'Compile report cards?',
      text: `This will compile ${semLabel} report cards. Averages, ranks and attendance will be recalculated.`,
      confirmButtonText: 'Compile',
    });
    if (!isConfirmed) return;
    setBusy('compile');
    try {
      const res = await axios.post('/report-cards/compile', {
        academicYearId: selectedYear,
        semesterId: selectedSemesterId || undefined,
      }, { headers: getHistoricalHeaders() });
      toast.success(res.data?.message || 'Report cards compiled.');
      if (effectiveTargetId) {
        const params = selectedSemesterId ? `?semesterId=${selectedSemesterId}` : '';
        const r = await axios.get(`/report-cards/class/${effectiveTargetId}/${selectedYear}${params}`);
        setClassCards(r.data || []);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to compile report cards.');
    } finally {
      setBusy('');
    }
  };

  // ── Publish all ────────────────────────────────────────────────────────────
  const handlePublish = async () => {
    if (!selectedYear) return;
    const { isConfirmed } = await showConfirmDialog({
      title: 'Publish all report cards?',
      text: 'Students and parents will be notified immediately.',
      confirmButtonText: 'Publish All',
    });
    if (!isConfirmed) return;
    setBusy('publish');
    try {
      const res = await axios.post('/report-cards/publish', {
        academicYearId: selectedYear,
        semesterId: selectedSemesterId || undefined,
      });
      showToast(res.data?.message || 'Report cards published.');
      if (preview && selectedStudent) loadPreview(selectedStudent);
      if (effectiveTargetId) {
        const params = selectedSemesterId ? `?semesterId=${selectedSemesterId}` : '';
        const r = await axios.get(`/report-cards/class/${effectiveTargetId}/${selectedYear}${params}`);
        setClassCards(r.data || []);
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to publish.', 'error');
    } finally {
      setBusy('');
    }
  };

  // ── Unpublish all ──────────────────────────────────────────────────────────
  const handleUnpublish = async () => {
    if (!selectedYear) return;
    const { isConfirmed } = await showConfirmDialog({
      title: 'Unpublish all report cards?',
      text: 'Report cards will be hidden from students and parents.',
      confirmButtonText: 'Unpublish',
    });
    if (!isConfirmed) return;
    setBusy('unpublish');
    try {
      await axios.post('/report-cards/unpublish', {
        academicYearId: selectedYear,
        semesterId: selectedSemesterId || undefined,
      });
      showToast('Report cards unpublished.');
      if (preview && selectedStudent) loadPreview(selectedStudent);
      if (effectiveTargetId) {
        const params = selectedSemesterId ? `?semesterId=${selectedSemesterId}` : '';
        const r = await axios.get(`/report-cards/class/${effectiveTargetId}/${selectedYear}${params}`);
        setClassCards(r.data || []);
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to unpublish.', 'error');
    } finally {
      setBusy('');
    }
  };

  // ── Toggle single card ─────────────────────────────────────────────────────
  const handleToggleOne = async (rc) => {
    const nextPublished = !rc.published;
    try {
      await axios.patch(`/report-cards/${rc.id}/publish`, { published: nextPublished });
      showToast(nextPublished ? 'Report card published.' : 'Report card unpublished.');
      setClassCards((prev) => prev.map((c) =>
        c.id === rc.id ? { ...c, published: nextPublished, workflowStatus: nextPublished ? 'Published' : 'BranchAdminReview' } : c
      ));
      if (preview?.reportCard?.id === rc.id) loadPreview(selectedStudent);
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to toggle publish.', 'error');
    }
  };

  const recallableFromAdminCards = useMemo(
    () => (Array.isArray(classCards) ? classCards.filter((rc) => ['BranchAdminReview', 'AdminReview'].includes(rc.workflowStatus)) : []),
    [classCards],
  );

  const handleRecallFromAdmin = async (cards, targetLabel) => {
    if (!isSuperAdmin || !Array.isArray(cards) || cards.length === 0) return;
    const { isConfirmed } = await showDangerConfirmDialog({
      title: 'Recall Report Cards to Homeroom?',
      text: `Return ${cards.length} submitted report card(s) for ${targetLabel} back to Homeroom Review so the homeroom teacher can edit and resubmit?`,
      confirmButtonText: `Yes, Recall ${cards.length} Card(s)`,
    });
    if (!isConfirmed) return;

    setBusy(cards.length === 1 ? `recall:${cards[0].id}` : 'recall-all');
    try {
      const res = await axios.post('/report-cards/recall-from-admin', {
        reportCardIds: cards.map((c) => c.id),
      });
      showToast(res.data?.message || 'Report cards recalled to Homeroom Review.');
      if (effectiveTargetId && selectedYear) {
        const params = selectedSemesterId ? `?semesterId=${selectedSemesterId}` : '';
        const r = await axios.get(`/report-cards/class/${effectiveTargetId}/${selectedYear}${params}`);
        setClassCards(Array.isArray(r.data) ? r.data : []);
      }
      if (preview && selectedStudent) loadPreview(selectedStudent);
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to recall report cards.', 'error');
    } finally {
      setBusy('');
    }
  };

  // ── Preview ────────────────────────────────────────────────────────────────
  const loadPreview = async (studentId) => {
    setPreview(null);
    setPreviewError('');
    if (!studentId || !selectedYear) return;
    try {
      const params = selectedSemesterId ? `?semesterId=${selectedSemesterId}` : '';
      const res = await axios.get(`/report-cards/${studentId}/${selectedYear}${params}`);
      setPreview(res.data);
      setComments(res.data?.reportCard?.teacherComments || '');
    } catch (err) {
      setPreviewError(err.response?.data?.message || 'No compiled report card found for this student/year.');
    }
  };

  const handleStudentChange = (id) => { setSelectedStudent(id); };

  useEffect(() => {
    if (selectedStudent) {
      loadPreview(selectedStudent);
    } else {
      setPreview(null);
    }
  }, [selectedStudent, selectedYear, selectedSemesterId]);

  const handleSaveComments = async () => {
    if (!preview?.reportCard?.id) return;
    if (isArchivedYear && !historicalEditEnabled) {
      showToast('Enable Historical Editing to modify archived records.', 'error');
      return;
    }
    setBusy('comments');
    try {
      await axios.patch(`/report-cards/${preview.reportCard.id}/comments`, { comments }, { headers: getHistoricalHeaders() });
      showToast('Comments saved.');
      loadPreview(selectedStudent);
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to save comments.', 'error');
    } finally {
      setBusy('');
    }
  };

  const getStudentClassSize = (rc) => {
    if (!rc) return 0;
    if (classCards.length && classCards.some(c => c.studentId === rc.studentId)) {
      return classCards.length;
    }
    const student = students.find(s => getStudentOptionId(s) === rc.studentId);
    if (student) {
      const classSiblings = students.filter(s => s.grade === student.grade && s.stream === student.stream);
      return classSiblings.length || 1;
    }
    return 1;
  };

  const handleDownload = async () => {
    if (!selectedStudent || !selectedYear) return;
    try {
      toast.info('Loading dynamic landscape report card…');
      const res = await axios.get(`/report-cards/full/${selectedStudent}/${selectedYear}`);
      printReportCard({
        reportCardData: res.data,
        branding,
        logoUrl,
        passMark: grading?.passMark ?? 50,
      });
    } catch (err) {
      toast.error('Failed to fetch full report card.');
    }
  };

  const handlePrintSingleClassCard = async (rc) => {
    if (!rc.studentId || !selectedYear) return;

    // Open window synchronously to bypass mobile popup blockers
    const win = window.open('', '_blank', 'width=800,height=700,scrollbars=yes');
    if (!win) {
      showToast('Popup blocked. Please allow popups and try again.', 'error');
      return;
    }
    win.document.write('<h2>Loading Report Card...</h2><p>Please wait while we fetch the latest report card.</p>');

    try {
      const res = await axios.get(`/report-cards/full/${rc.studentId}/${selectedYear}`);
      if (res.data) {
        win.document.body.innerHTML = ''; // Clear loading text
        printReportCard({
          reportCardData: res.data,
          branding,
          logoUrl,
          passMark: grading?.passMark ?? 50,
          preOpenedWindow: win,
        });
      } else {
        win.close();
      }
    } catch (err) {
      win.close();
      showToast('Failed to fetch grades for report card PDF generation.', 'error');
    }
  };

  // ── Historical Editing Mode ───────────────────────────────────────────────
  const handleEnableHistoricalEdit = async () => {
    const { isConfirmed } = await showDangerConfirmDialog({
      title: 'Enable Historical Editing?',
      html: `<p class="text-left text-sm text-slate-600 mb-3">You are about to edit <strong>archived academic records</strong> for <strong>${activeYear?.year}</strong>.</p><p class="text-left text-sm text-slate-600">This action will be fully audited. Every change will be permanently logged with your account and reason.</p>`,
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
    showToast('Historical editing enabled. All changes will be audited.');
  };

  const handleDisableHistoricalEdit = () => {
    setHistoricalEditEnabled(false);
    setHistoricalReason('');
    showToast('Historical editing disabled. Viewing in read-only mode.', 'info');
  };

  const inputClass = 'w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 outline-none transition focus:border-gray-400 focus:bg-white focus:ring-4 focus:ring-gray-500/10';
  const card = preview?.reportCard;
  const grades = preview?.grades || [];
  const Layout = isSuperAdmin ? SuperAdminLayout : AdminLayout;

  return (
    <Layout pageTitle="Report Cards">
      <div className="mb-6">
        <h2 className="text-2xl font-black tracking-tight text-slate-900">Report Cards</h2>
        <p className="text-sm font-medium text-slate-500">
          Compile → review homeroom submissions → publish to students and parents.
        </p>
      </div>

      {/* Historical Read-Only Banner */}
      {isArchivedYear && (
        <div className={`mb-5 rounded-2xl border px-5 py-4 ${historicalEditEnabled
          ? 'border-amber-300 bg-amber-50'
          : 'border-slate-300 bg-slate-100'
          }`}>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800">
              {historicalEditEnabled
                ? <svg className="h-4 w-4 text-amber-300" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z" /></svg>
                : <svg className="h-4 w-4 text-white" viewBox="0 0 24 24" fill="currentColor"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1s3.1 1.39 3.1 3.1v2z" /></svg>
              }
            </div>
            <div className="flex-1 min-w-0">
              <p className={`font-bold text-sm ${historicalEditEnabled ? 'text-amber-800' : 'text-slate-700'}`}>
                {historicalEditEnabled
                  ? `⚠️  Historical Editing Enabled — ${activeYear?.year}`
                  : `🔒  Viewing: ${activeYear?.year} — Read Only`
                }
              </p>
              <p className={`text-xs mt-0.5 ${historicalEditEnabled ? 'text-amber-700' : 'text-slate-500'}`}>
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
      )}

      {/* Academic year + top actions */}
      <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-end gap-4">
          {/* Academic Year — read-only pill for normal users, dropdown for SuperAdmin */}
          <div className="min-w-[180px] flex-1">
            <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-400">Academic Year</span>
            {isSuperAdmin ? (
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                disabled={loadingYears}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-800 outline-none transition focus:border-indigo-400 focus:bg-white cursor-pointer disabled:opacity-60"
              >
                {loadingYears ? (
                  <option value="">Loading…</option>
                ) : years.length === 0 ? (
                  <option value="">No years available</option>
                ) : (
                  years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.year} {y.isActive ? '(Active)' : ''}
                    </option>
                  ))
                )}
              </select>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <svg className="h-4 w-4 shrink-0 text-slate-400" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M7 2v2H5a2 2 0 0 0-2 2v14h18V6a2 2 0 0 0-2-2h-2V2h-2v2H9V2H7zm12 8H5V6h14v4z" />
                </svg>
                <span className="font-bold text-slate-800">
                  {loadingYears ? 'Loading…' : activeYear ? activeYear.year : 'No year'}
                </span>
                {activeYear?.isActive && (
                  <span className="ml-auto rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">Active</span>
                )}
                {isArchivedYear && (
                  <span className="ml-auto rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-500">Archived</span>
                )}
              </div>
            )}
          </div>

          {/* Semester — pill tab toggle */}
          <div className="min-w-[220px] flex-1">
            <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-400">Semester</span>
            {loadingYears ? (
              <div className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-400">
                Loading…
              </div>
            ) : yearSemesters.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-400">
                No semesters available
              </div>
            ) : (
              <div className="flex gap-1.5">
                {yearSemesters.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedSemesterId(s.id)}
                    className={`relative flex-1 rounded-xl border px-4 py-3 text-sm font-bold transition ${selectedSemesterId === s.id
                      ? 'border-[#203e4f] bg-[#203e4f] text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white'
                      }`}
                  >
                    {s.name}
                    {s.isActive && (
                      <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[9px] font-black ${selectedSemesterId === s.id ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-700'
                        }`}>ACTIVE</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={handleCompile}
            disabled={!selectedYear || busy === 'compile'}
            className="flex items-center gap-2 rounded-xl bg-[#203e4f] px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-[#172d3a] disabled:opacity-50"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2a10 10 0 1 0 0 20A10 10 0 0 0 12 2zm1 14.5-4.5-4.5 1.41-1.41L13 13.67l6.09-6.08 1.41 1.41L13 16.5z" />
            </svg>
            {busy === 'compile' ? 'Compiling…' : 'Compile Report Cards'}
          </button>
        </div>
      </div>

      {/* Class pipeline view */}
      <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Class Overview</h3>
            <p className="text-xs text-slate-400">Select a grade and section to view the report card pipeline</p>
          </div>
          {/* Class & Section selectors */}
          <div className="flex flex-wrap items-center gap-3">
            {isSuperAdmin && recallableFromAdminCards.length > 0 && (
              <button
                type="button"
                onClick={() => handleRecallFromAdmin(recallableFromAdminCards, currentClass?.name || 'this class')}
                disabled={busy === 'recall-all'}
                className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
              >
                {busy === 'recall-all'
                  ? 'Recalling…'
                  : `Recall ${recallableFromAdminCards.length} to Homeroom`}
              </button>
            )}
            {/* Class / Grade Selector */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Grade:</span>
              <select
                value={selectedClassId}
                onChange={(e) => {
                  setSelectedClassId(e.target.value);
                  setSelectedSectionId('');
                }}
                disabled={loadingYears || loadingClasses || rawClasses.length === 0}
                className="min-w-[150px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-bold text-slate-800 outline-none transition focus:border-[#3b6b82] focus:bg-white focus:ring-2 focus:ring-[#3b6b82]/20 cursor-pointer disabled:opacity-60"
              >
                {loadingYears || loadingClasses ? (
                  <option value="">Loading…</option>
                ) : rawClasses.length === 0 ? (
                  <option value="">No classes available</option>
                ) : (
                  rawClasses.map((c) => (
                    <option key={c._id || c.id} value={c._id || c.id}>
                      {c.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Section Selector */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Section:</span>
              <select
                value={selectedSectionId}
                onChange={(e) => setSelectedSectionId(e.target.value)}
                disabled={availableSections.length === 0}
                className="min-w-[140px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-bold text-slate-800 outline-none transition focus:border-[#3b6b82] focus:bg-white focus:ring-2 focus:ring-[#3b6b82]/20 cursor-pointer disabled:opacity-50"
              >
                <option value="">All Sections</option>
                {availableSections.map((sec) => (
                  <option key={sec._id || sec.id} value={sec._id || sec.id}>
                    {sec.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {isLoadingClassOverview ? (
          <div className="flex items-center justify-center py-10 text-slate-400">
            <div className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-slate-600" />
            Loading…
          </div>
        ) : rawClasses.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">No classes available for this academic year.</p>
        ) : !Array.isArray(classCards) || classCards.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">No report cards compiled yet for this class.</p>
        ) : (
          <div>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full sm:max-w-xs">
                <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M10 4a6 6 0 1 0 3.5 10.9l4.3 4.3 1.4-1.4-4.3-4.3A6 6 0 0 0 10 4zm0 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8z" />
                </svg>
                <input
                  type="text"
                  aria-label="Search class report cards"
                  placeholder="Search student by name or ID…"
                  value={classCardSearch}
                  onChange={(e) => { setClassCardSearch(e.target.value); setClassCardPage(1); }}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-sm text-slate-800 outline-none transition focus:border-[#3b6b82] focus:bg-white focus:ring-2 focus:ring-[#3b6b82]/20"
                />
                {classCardSearch && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => { setClassCardSearch(''); setClassCardPage(1); }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" /></svg>
                  </button>
                )}
              </div>
              <span className="text-xs font-medium text-slate-400">
                {filteredClassCards.length} of {classCards.length} student{classCards.length === 1 ? '' : 's'}
              </span>
            </div>

            {filteredClassCards.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-400">
                No students match &ldquo;{classCardSearch}&rdquo;.
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                        <th className="px-3 py-3">Student</th>
                        <th className="px-3 py-3 text-center">Avg</th>
                        <th className="px-3 py-3 text-center">Rank</th>
                        <th className="px-3 py-3 text-center">Attendance</th>
                        <th className="px-3 py-3 text-center">Conduct</th>
                        <th className="px-3 py-3 text-center">Promotion</th>
                        <th className="px-3 py-3 text-center">Status</th>
                        <th className="px-3 py-3 text-center">Workflow</th>
                        <th className="px-3 py-3 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {paginatedClassCards.map((rc) => (
                        <tr key={rc.id} className="hover:bg-slate-50 transition">
                          <td className="px-3 py-3 font-semibold text-slate-900">
                            {rc.student?.user?.name || '—'}
                            <div className="text-xs font-normal text-slate-400">{rc.student?.studentId}</div>
                          </td>
                          <td className="px-3 py-3 text-center font-bold">{rc.averageScore != null ? `${rc.averageScore}%` : 'Incomplete'}</td>
                          <td className="px-3 py-3 text-center">{rc.rank ? `${rc.rank}/${classCards.length}` : '—'}</td>
                          <td className="px-3 py-3 text-center">
                            <div>{rc.attendancePercentage}%</div>
                            <div className="text-[10px] text-slate-400">
                              P:{rc.attendancePresent} A:{rc.attendanceAbsent} L:{rc.attendanceLate}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-center text-xs">{rc.conductGrade || '—'}</td>
                          <td className="px-3 py-3 text-center">
                            <span className={`text-xs font-semibold ${rc.promotionStatus === 'Promoted' ? 'text-emerald-700'
                              : rc.promotionStatus === 'Not Promoted' ? 'text-rose-600'
                                : rc.promotionStatus === 'Conditional Promotion' ? 'text-amber-600'
                                  : 'text-slate-400'
                              }`}>
                              {rc.promotionStatus || 'Pending'}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-center">
                            <span className={`text-xs font-bold ${rc.status === 'Pass'
                              ? 'text-emerald-700'
                              : rc.status === 'Incomplete'
                                ? 'text-amber-600'
                                : 'text-rose-600'
                              }`}>
                              {rc.status}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-center">
                            <WorkflowBadge status={rc.workflowStatus} />
                          </td>
                          <td className="px-3 py-3 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              {isSuperAdmin && ['BranchAdminReview', 'AdminReview'].includes(rc.workflowStatus) && (
                                <button
                                  type="button"
                                  title="Recall back to Homeroom Review"
                                  disabled={busy === `recall:${rc.id}`}
                                  onClick={() => handleRecallFromAdmin([rc], rc.student?.user?.name || 'student')}
                                  className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 transition disabled:opacity-50"
                                >
                                  {busy === `recall:${rc.id}` ? '…' : 'Recall'}
                                </button>
                              )}
                              <button
                                title="Download PDF"
                                onClick={() => handlePrintSingleClassCard(rc)}
                                className="rounded-lg bg-[#eaf2f6] px-2.5 py-1.5 text-xs font-bold text-[#203e4f] hover:bg-[#d8e5ec] transition"
                              >
                                PDF
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {filteredClassCards.length > CLASS_CARDS_PAGE_SIZE && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
                    <span>
                      Showing <strong className="text-slate-700">{classCardStartIndex + 1}</strong>–
                      <strong className="text-slate-700">{Math.min(classCardStartIndex + CLASS_CARDS_PAGE_SIZE, filteredClassCards.length)}</strong> of{' '}
                      <strong className="text-slate-700">{filteredClassCards.length}</strong> students
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setClassCardPage((p) => Math.max(1, p - 1))}
                        disabled={safeClassCardPage <= 1}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
                      >
                        Previous
                      </button>
                      <span className="px-2 font-semibold text-slate-700">
                        Page {safeClassCardPage} of {totalClassCardPages}
                      </span>
                      <button
                        type="button"
                        onClick={() => setClassCardPage((p) => Math.min(totalClassCardPages, p + 1))}
                        disabled={safeClassCardPage >= totalClassCardPages}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Individual preview + comments */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="border-b border-slate-100 bg-slate-50 px-6 py-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-bold text-slate-900">Preview &amp; Edit Student Report Card</h3>
              <p className="text-xs text-slate-400">Search and select a student to view or edit their report card</p>
            </div>
            {selectedStudent && (
              <button
                type="button"
                onClick={() => { setSelectedStudent(''); setStudentSearch(''); setStudentPage(1); setStudentPickerOpen(false); }}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-500 transition hover:border-slate-400 hover:text-slate-800"
              >
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" /></svg>
                Clear selection
              </button>
            )}
          </div>
        </div>

        <div className="p-6">
          {/* ── Student search-and-select ───────────────────────────────────── */}
          <div className="mb-6">
            {/* Selected student badge */}
            {selectedStudent ? (() => {
              const s = sortedStudents.find(s => getStudentOptionId(s) === selectedStudent);
              const name = s ? getStudentDisplayName(s) : 'Student';
              const initials = name.split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase();
              return (
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-black text-white">{initials}</span>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-slate-900 truncate">{name}</div>
                    <div className="text-xs text-slate-500">
                      ID: {s?.studentId || '—'}
                      {s?.grade && <span className="ml-2 rounded-md bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">{s.grade}{s.stream ? ` · ${s.stream}` : ''}</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setStudentPage(1); setStudentPickerOpen(true); }}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 transition hover:border-slate-400"
                  >
                    Change
                  </button>
                </div>
              );
            })() : (
              <button
                type="button"
                onClick={() => { setStudentPage(1); setStudentPickerOpen(true); }}
                className="flex w-full items-center gap-3 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-left transition hover:border-slate-400 hover:bg-white"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-slate-200 text-slate-400">
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-5.33 0-8 2.67-8 4v1h16v-1c0-1.33-2.67-4-8-4z" /></svg>
                </span>
                <span className="text-sm font-semibold text-slate-500">Click to select a student…</span>
                <svg className="ml-auto h-4 w-4 shrink-0 text-slate-400" viewBox="0 0 24 24" fill="currentColor"><path d="M7 10l5 5 5-5z" /></svg>
              </button>
            )}

            {/* Picker dropdown */}
            {studentPickerOpen && (
              <div className="mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
                {/* Search bar */}
                <div className="border-b border-slate-100 p-3">
                  <div className="relative">
                    <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M10 4a6 6 0 1 0 3.5 10.9l4.3 4.3 1.4-1.4-4.3-4.3A6 6 0 0 0 10 4zm0 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8z" />
                    </svg>
                    <input
                      autoFocus
                      type="text"
                      placeholder="Search by name, ID, or grade…"
                      value={studentSearch}
                      onChange={(e) => { setStudentSearch(e.target.value); setStudentPage(1); }}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-4 text-sm text-slate-800 outline-none transition focus:border-slate-400 focus:bg-white"
                    />
                    {studentSearch && (
                      <button type="button" onClick={() => { setStudentSearch(''); setStudentPage(1); }} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700">
                        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" /></svg>
                      </button>
                    )}
                  </div>
                </div>
                {/* Results */}
                <div className="max-h-64 overflow-y-auto">
                  {filteredStudents.length === 0 ? (
                    <div className="flex flex-col items-center py-10 text-slate-400">
                      <svg className="mb-2 h-8 w-8" viewBox="0 0 24 24" fill="currentColor"><path d="M11 5a6 6 0 1 0 0 12A6 6 0 0 0 11 5zm7.07 12.66 3.54 3.53-1.41 1.41-3.54-3.53A8 8 0 1 1 18.07 17.66z" /></svg>
                      <span className="text-sm font-semibold">No students match "{studentSearch}"</span>
                    </div>
                  ) : (
                    paginatedStudents.map((s) => {
                      const sid = getStudentOptionId(s);
                      const name = getStudentDisplayName(s);
                      const initials = name.split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase();
                      const isSelected = selectedStudent === sid;
                      return (
                        <button
                          key={sid}
                          type="button"
                          onClick={() => { handleStudentChange(sid); setStudentPickerOpen(false); setStudentSearch(''); setStudentPage(1); }}
                          className={`flex w-full items-center gap-3 px-4 py-3 text-left transition ${isSelected ? 'bg-slate-900 text-white' : 'hover:bg-slate-50'
                            }`}
                        >
                          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-black ${isSelected ? 'bg-white/20 text-white' : 'bg-slate-900 text-white'
                            }`}>
                            {initials}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className={`truncate text-sm font-semibold ${isSelected ? 'text-white' : 'text-slate-900'}`}>{name}</div>
                            <div className={`text-xs ${isSelected ? 'text-white/70' : 'text-slate-400'}`}>{s.studentId || ''}</div>
                          </div>
                          {(s.grade || s.stream) && (
                            <span className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ${isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                              }`}>
                              {s.grade}{s.stream ? ` · ${s.stream}` : ''}
                            </span>
                          )}
                          {isSelected && (
                            <svg className="h-4 w-4 shrink-0 text-white" viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" /></svg>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
                {/* Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-4 py-2.5">
                  <span className="text-xs text-slate-400">
                    {filteredStudents.length === 0
                      ? '0 students'
                      : `Showing ${studentStartIndex + 1}–${Math.min(studentStartIndex + STUDENT_PAGE_SIZE, filteredStudents.length)} of ${filteredStudents.length} students`}
                  </span>
                  <div className="flex items-center gap-2">
                    {filteredStudents.length > STUDENT_PAGE_SIZE && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setStudentPage((p) => Math.max(1, p - 1))}
                          disabled={safeStudentPage <= 1}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-40"
                        >
                          Previous
                        </button>
                        <span className="text-xs font-semibold text-slate-600">
                          Page {safeStudentPage} of {totalStudentPages}
                        </span>
                        <button
                          type="button"
                          onClick={() => setStudentPage((p) => Math.min(totalStudentPages, p + 1))}
                          disabled={safeStudentPage >= totalStudentPages}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-40"
                        >
                          Next
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => { setStudentPickerOpen(false); setStudentSearch(''); setStudentPage(1); }}
                      className="text-xs font-semibold text-slate-500 transition hover:text-slate-900"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {previewError && (
            <p className="mb-6 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-600">
              {previewError}
            </p>
          )}

          {card && (
            <div className="space-y-6">
              {/* Live-calculated notice */}
              {card._liveCalculated && (
                <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5">
                  <span className="text-base">⚠️</span>
                  <p className="text-xs font-semibold text-amber-800">
                    Averages shown are <span className="font-black">live estimates</span> calculated directly from submitted grades.
                    They will become official once the Homeroom Teacher approves the grades and you click <span className="font-black">Compile Report Cards</span>.
                  </p>
                </div>
              )}

              {/* KPI strip */}
              <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
                {[
                  { label: 'Average', value: card.averageScore != null ? `${Math.round(card.averageScore)}%` : 'Incomplete' },
                  { label: 'Rank', value: card.rank ? `${card.rank}/${card.classSize || getStudentClassSize(card)}` : '—' },
                  { label: 'Attendance', value: `${Math.round(card.attendancePercentage)}%` },
                  { label: 'Result', value: card.status || 'Pending' },
                  { label: 'Promotion', value: card.promotionStatus || 'Pending' },
                  { label: 'Published', value: card.published ? 'Yes' : 'Draft' },
                ].map((k) => (
                  <div key={k.label} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-500">{k.label}</div>
                    <div className="mt-1 text-xl font-black text-slate-900">{k.value}</div>
                  </div>
                ))}
              </div>

              {/* Workflow status */}
              <div className="flex items-center gap-3">
                <span className="text-sm font-semibold text-slate-600">Workflow:</span>
                <WorkflowBadge status={card.workflowStatus} />
                {card.homeroomRemarks && (
                  <span className="ml-4 text-sm text-slate-500">
                    <span className="font-semibold text-slate-700">Homeroom:</span> {card.homeroomRemarks}
                  </span>
                )}
                {card.conductGrade && (
                  <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700">
                    Conduct: {card.conductGrade}
                  </span>
                )}
              </div>

              {/* Attendance breakdown */}
              {card.attendanceTotal > 0 && (
                <div className="grid grid-cols-4 gap-3">
                  {[
                    { label: 'Total Sessions', value: card.attendanceTotal, cls: 'text-slate-900' },
                    { label: 'Present', value: card.attendancePresent, cls: 'text-emerald-700' },
                    { label: 'Absent', value: card.attendanceAbsent, cls: 'text-rose-600' },
                    { label: 'Late', value: card.attendanceLate, cls: 'text-amber-600' },
                  ].map((a) => (
                    <div key={a.label} className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-center">
                      <div className="text-xs text-slate-400">{a.label}</div>
                      <div className={`text-lg font-black ${a.cls}`}>{a.value}</div>
                    </div>
                  ))}
                </div>
              )}

              {/* Grades table — marks converted from stored % to raw score per component weight */}
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50">
                    <tr className="text-xs uppercase tracking-wide text-slate-400">
                      <th className="px-5 py-3">Subject</th>
                      <th className="px-4 py-3">Class</th>
                      {gradingComponents.map((c) => (
                        <th key={c.name} className="px-4 py-3 text-center">
                          {c.name}<span className="ml-1 text-slate-300">/{c.weight}</span>
                        </th>
                      ))}
                      <th className="px-4 py-3 text-center font-semibold text-slate-600">Total</th>
                      <th className="px-4 py-3 text-center font-semibold text-slate-600">%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {grades.length > 0 ? grades.map((g) => (
                      <tr key={g.id} className="hover:bg-slate-50 transition">
                        <td className="px-5 py-3 font-semibold text-slate-900">{getGradeSubjectLabel(g)}</td>
                        <td className="px-4 py-3 text-slate-500">{getGradeClassLabel(g)}</td>
                        {gradingComponents.map((c) => {
                          // componentScores is a JSON field with named keys matching component names
                          const pct = g.componentScores?.[c.name] ?? g[c.name] ?? g[c.name.toLowerCase()];
                          return (
                            <td key={c.name} className="px-4 py-3 text-center">
                              {pctToRaw(pct, c.weight)}
                            </td>
                          );
                        })}
                        <td className="px-4 py-3 text-center font-bold text-slate-900">{g.total ?? '—'}</td>
                        <td className="px-4 py-3 text-center font-bold text-slate-900">{g.percentage != null ? `${g.percentage}%` : '—'}</td>
                      </tr>
                    )) : (
                      <tr>
                        <td colSpan={2 + gradingComponents.length + 2} className="px-5 py-8 text-center text-slate-400">No grades recorded.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Admin comments */}
              <div>
                <label className="mb-2 block text-sm font-bold text-slate-700">Admin / Teacher Comments</label>
                <textarea
                  className={inputClass}
                  rows={3}
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                  placeholder="Add comments visible on the student's report card…"
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    onClick={handleSaveComments}
                    disabled={busy === 'comments'}
                    className="rounded-xl bg-[#203e4f] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#172d3a] shadow-xs disabled:opacity-50"
                  >
                    {busy === 'comments' ? 'Saving…' : 'Save Comments'}
                  </button>
                  <button
                    onClick={handleDownload}
                    className="flex items-center gap-2 rounded-xl bg-[#3b6b82] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#203e4f] shadow-xs"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
                    </svg>
                    Download / Print PDF
                  </button>
                  {/* <button
                    onClick={() => handleToggleOne(card)}
                    className={`rounded-xl px-5 py-2.5 text-sm font-bold transition ${card.published
                      ? 'border border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                      : 'bg-emerald-600 text-white hover:bg-emerald-700'
                      }`}
                  >
                    {card.published ? 'Unpublish This Card' : 'Publish This Card'}
                  </button> */}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
