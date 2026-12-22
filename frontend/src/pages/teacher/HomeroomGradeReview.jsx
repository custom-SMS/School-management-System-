import { useEffect, useState, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axios from '../../api/axios';
import TeacherLayout from '../../components/TeacherLayout';
import { toast } from 'react-toastify';
import { showConfirmDialog, showDangerConfirmDialog } from '../../utils/sweetAlert';
import { useBranch } from '../../hooks/useBranch';
import { useAuth } from '../../hooks/useAuth';
import { useSettings } from '../../hooks/useSettings';
import { useSubmissionWindows } from '../../hooks/useSubmissionWindows';
import SubmissionClosedBanner from '../../components/SubmissionClosedBanner';
import { printReportCard } from '../../utils/printReportCard';
import {
  useActiveYearQuery,
  useGradingStructureQuery,
  useClassListQuery,
  useTeacherClassSummaryQuery,
  useHomeroomDataQuery,
  useInvalidateHomeroomData,
} from '../../queries/homeroomQueries';


// ─── Constants ────────────────────────────────────────────────────────────────
const CONDUCT_OPTIONS = ['Excellent', 'Good', 'Satisfactory', 'Needs Improvement'];
const PROMOTION_OPTIONS = ['Pending', 'Promoted', 'Conditional Promotion', 'Not Promoted'];
const DEFAULT_COMPONENTS = [
  { name: 'Quiz', weight: 10 },
  { name: 'Assignment', weight: 20 },
  { name: 'Midterm', weight: 30 },
  { name: 'Final', weight: 40 },
];


// ─── Helpers ─────────────────────────────────────────────────────────────────
const gradeStatusBadge = (status) => {
  const map = {
    Draft: 'bg-slate-100 text-slate-500',
    SubmittedToHomeroom: 'bg-amber-50 text-amber-700 border border-amber-200',
    ApprovedByHomeroom: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  };
  return map[status] || 'bg-slate-100 text-slate-500';
};

const rcStatusBadge = (wf) => {
  const map = {
    Draft: 'bg-slate-100 text-slate-500',
    HomeroomReview: 'bg-amber-50 text-amber-700 border border-amber-200',
    BranchAdminReview: 'bg-blue-50 text-blue-700 border border-blue-200',
    AdminReview: 'bg-blue-50 text-blue-700 border border-blue-200',
    Published: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  };
  return map[wf] || 'bg-slate-100 text-slate-500';
};

// ─── Collapsible student row ──────────────────────────────────────────────────
function StudentCard({ studentId, studentMap, edit, onEditChange, onApproveAndSave, onPrintReportCard, classList, isSaving, gradingComponents, pctToRaw, registeredSubjects = [] }) {
  const [open, setOpen] = useState(false);
  const { student, grades = [], rc } = studentMap[studentId] || {};

  const pendingGrades = grades.filter((g) => g.submissionStatus === 'SubmittedToHomeroom');
  const approvedGrades = grades.filter((g) => g.submissionStatus === 'ApprovedByHomeroom');

  const isDirty =
    pendingGrades.length > 0 ||
    (edit?.conductGrade || '') !== (rc?.conductGrade || '') ||
    (edit?.promotionStatus || 'Pending') !== (rc?.promotionStatus || 'Pending') ||
    (edit?.homeroomRemarks || '') !== (rc?.homeroomRemarks || '');

  const rcStatus = rc?.workflowStatus || null;

  // Group grades by subject, merging registered courses that haven't been submitted yet
  const gradesBySubject = grades.reduce((acc, g) => {
    const subj = g.subject || 'General';
    if (!acc[subj]) acc[subj] = [];
    acc[subj].push(g);
    return acc;
  }, {});
  const seenSubjectKeys = new Set(Object.keys(gradesBySubject).map((s) => s.trim().toLowerCase()));
  (registeredSubjects || []).forEach((subj) => {
    const clean = String(subj || '').trim();
    const norm = clean.toLowerCase();
    if (clean && !seenSubjectKeys.has(norm)) {
      seenSubjectKeys.add(norm);
      gradesBySubject[clean] = [];
    }
  });
  const subjectEntries = Object.entries(gradesBySubject).sort(([a], [b]) => a.localeCompare(b));

  return (
    <div
      className={`rounded-2xl border bg-white shadow-sm transition-all ${
        rcStatus === 'BranchAdminReview' || rcStatus === 'Published'
          ? 'border-emerald-200'
          : 'border-slate-200'
      }`}
    >
      {/* ── Clickable header row ── */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-5 py-3.5 text-left transition hover:bg-slate-50 rounded-2xl"
      >
        {/* Left: avatar + name + ID */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-600">
            {(student?.user?.name || '?').charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="font-bold text-slate-900 truncate">{student?.user?.name || 'Unknown'}</div>
            <div className="text-xs text-slate-400">ID: {student?.studentId || '—'}</div>
          </div>
        </div>

        {/* Right: status badges + chevron */}
        <div className="flex flex-shrink-0 items-center gap-2 ml-3">
          {pendingGrades.length > 0 && (
            <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-bold text-amber-700">
              {pendingGrades.length} pending
            </span>
          )}
          {approvedGrades.length > 0 && pendingGrades.length === 0 && (
            <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
              ✓ {approvedGrades.length} approved
            </span>
          )}
          {rcStatus && (
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${rcStatusBadge(rcStatus)}`}>
              {rcStatus}
            </span>
          )}
          {isDirty && !isSaving && (
            <span className="rounded-full bg-orange-50 border border-orange-200 px-2 py-0.5 text-xs font-bold text-orange-600">
              Unsaved
            </span>
          )}
          {/* Chevron */}
          <svg
            className={`h-4 w-4 flex-shrink-0 text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </button>

      {/* ── Expandable body ── */}
      {open && (
        <div className="border-t border-slate-100 px-5 pb-5 pt-4 space-y-4">
          {/* Grades */}
          {subjectEntries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
              No grades submitted for this student yet.
            </div>
          ) : (
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                Subject Grades
              </h4>
              <div className="space-y-2">
                {subjectEntries.map(([subject, subjectGrades]) => (
                  <div key={subject} className="rounded-xl border border-slate-100 bg-slate-50 overflow-hidden">
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
                      <span className="text-xs font-bold text-slate-700">{subject}</span>
                      {subjectGrades.length === 0 && (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500">
                          Not Submitted
                        </span>
                      )}
                    </div>
                    {subjectGrades.map((grade) => (
                      <div key={grade.id} className="flex items-center justify-between px-4 py-2.5">
                        <div className="text-sm space-x-2">
                          <span className="font-semibold text-slate-900">
                            {grade.percentage?.toFixed(1) ?? 0}%
                          </span>
                          <span className="text-xs text-slate-400">
                            {gradingComponents.map((c, i) => {
                              // Try componentScores JSON first, then fixed field names
                              const pct = grade.componentScores?.[c.name]
                                ?? grade[c.name]
                                ?? grade[c.name.toLowerCase()];
                              return (
                                <span key={c.name}>
                                  {i > 0 && ' · '}
                                  {c.name.charAt(0)}:{pctToRaw(pct, c.weight)}
                                </span>
                              );
                            })}
                          </span>
                        </div>
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${gradeStatusBadge(grade.submissionStatus)}`}>
                          {grade.submissionStatus === 'ApprovedByHomeroom'
                            ? '✓ Approved'
                            : grade.submissionStatus === 'SubmittedToHomeroom'
                            ? 'Pending'
                            : grade.submissionStatus || 'Draft'}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Conduct, Promotion & Comments */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Conduct Grade</label>
              <select
                value={edit?.conductGrade || ''}
                onChange={(e) => onEditChange(studentId, 'conductGrade', e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none transition focus:border-slate-400 focus:bg-white"
              >
                <option value="">— Select —</option>
                {CONDUCT_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Promotion Status</label>
              <select
                value={edit?.promotionStatus || 'Pending'}
                onChange={(e) => onEditChange(studentId, 'promotionStatus', e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none transition focus:border-slate-400 focus:bg-white"
              >
                {PROMOTION_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Promoted To Class / Grade</label>
              <select
                value={edit?.promotedToClassId || ''}
                onChange={(e) => {
                  const targetId = e.target.value;
                  const matched = (classList || []).find((c) => (c.id || c._id) === targetId);
                  onEditChange(studentId, 'promotedToClassId', targetId);
                  if (matched) {
                    onEditChange(studentId, 'promotedToGrade', matched.name);
                  }
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none transition focus:border-slate-400 focus:bg-white"
              >
                <option value="">— Select Class —</option>
                {(classList || []).map((c) => (
                  <option key={c.id || c._id} value={c.id || c._id}>
                    {c.name} {c.stream ? `(${c.stream})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Semester 1 Comment</label>
                <textarea
                  rows={2}
                  value={edit?.semester1Comment || ''}
                  onChange={(e) => onEditChange(studentId, 'semester1Comment', e.target.value)}
                  placeholder="Semester 1 homeroom comment…"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none transition focus:border-slate-400 focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Semester 2 Comment</label>
                <textarea
                  rows={2}
                  value={edit?.semester2Comment || ''}
                  onChange={(e) => onEditChange(studentId, 'semester2Comment', e.target.value)}
                  placeholder="Semester 2 homeroom comment…"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none transition focus:border-slate-400 focus:bg-white"
                />
              </div>
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Overall Comment (Optional)</label>
              <textarea
                rows={2}
                value={edit?.overallComment || ''}
                onChange={(e) => onEditChange(studentId, 'overallComment', e.target.value)}
                placeholder="Optional overall comment for the entire academic year…"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none transition focus:border-slate-400 focus:bg-white"
              />
            </div>

            <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => onPrintReportCard(studentId)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition flex items-center gap-1.5"
              >
                📄 Preview &amp; Print A4 Landscape Report Card
              </button>

              <button
                onClick={() => onApproveAndSave(studentId)}
                disabled={isSaving || !isDirty}
                className="ml-auto rounded-xl bg-[#203e4f] px-6 py-2 text-sm font-bold text-white transition hover:bg-[#172d3a] shadow-xs disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {isSaving ? (
                  <>
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-white" />
                    Saving…
                  </>
                ) : pendingGrades.length > 0 ? '✓ Approve & Save' : 'Save Review'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────
export default function HomeroomGradeReview() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const classId = params.get('classId');
  const sectionId = params.get('sectionId');
  const { activeSemester, selectedBranchId } = useBranch();
  const { user } = useAuth();
  const { branding, logoUrl, grading } = useSettings();
  const { homeroomSubmissionOpen, loaded: submissionStatusLoaded } = useSubmissionWindows();
  const canSubmitToAdmin = homeroomSubmissionOpen || user?.role === 'SuperAdmin' || user?.role === 'Admin';

  // ─── React Query: all data fetched in parallel, cached ─────────────────────
  const { data: activeYear } = useActiveYearQuery();
  const { data: classList = [] } = useClassListQuery();
  const { data: activeClass } = useTeacherClassSummaryQuery(classId);
  const matchedClass = classList.find((c) => (c.id || c._id) === classId);
  const targetBranchId = activeClass?.branchId || matchedClass?.branchId || selectedBranchId || null;
  const { data: gradingComponents = DEFAULT_COMPONENTS } = useGradingStructureQuery(targetBranchId);
  const {
    data: homeroomData,
    isLoading: homeroomLoading,
    isError: homeroomError,
    error: homeroomErr,
  } = useHomeroomDataQuery(classId, activeYear?.id, activeSemester?.id, sectionId);
  const invalidateHomeroom = useInvalidateHomeroomData();

  const loading = homeroomLoading;
  const studentOrder = homeroomData?.studentOrder || [];
  const studentMapFetched = homeroomData?.studentMap || {};
  const registeredSubjects = homeroomData?.registeredSubjects || [];

  // ─── Local edit state ──────────────────────────────────────────────────────
  const [edits, setEdits] = useState({});
  const [savingStudentId, setSavingStudentId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [recalling, setRecalling] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  // Sync edits whenever fresh data arrives (e.g. after save/refetch)
  const [lastDataKey, setLastDataKey] = useState('');
  useEffect(() => {
    const key = studentOrder.join(',');
    if (!key || key === lastDataKey) return;
    setLastDataKey(key);
    const initial = {};
    studentOrder.forEach((sid) => {
      const rc = studentMapFetched[sid]?.rc;
      initial[sid] = {
        conductGrade: rc?.conductGrade || '',
        promotionStatus: rc?.promotionStatus || 'Pending',
        promotedToClassId: rc?.promotedToClassId || '',
        promotedToGrade: rc?.promotedToGrade || (rc?.promotedToClass?.name || ''),
        semester1Comment: rc?.semester1Comment || rc?.teacherComments || '',
        semester2Comment: rc?.semester2Comment || rc?.homeroomRemarks || '',
        overallComment: rc?.overallComment || '',
      };
    });
    setEdits(initial);
  }, [studentOrder, studentMapFetched, lastDataKey]);

  // Merge edits on top of fetched studentMap for display
  const studentMap = useMemo(() => studentMapFetched, [studentMapFetched]);

  // Raw score helper
  const pctToRaw = (raw, weight) => {
    if (raw == null || weight == null || Number(weight) === 0) return '—';
    return raw % 1 === 0 ? String(raw) : raw.toFixed(2);
  };

  // ─── Handlers ─────────────────────────────────────────────────────────────
  const setStudentEdit = useCallback((studentId, field, value) => {
    setEdits((prev) => ({ ...prev, [studentId]: { ...prev[studentId], [field]: value } }));
  }, []);

  const handlePrintReportCard = useCallback(async (studentId) => {
    if (!activeYear?.id) {
      toast.error('No active academic year found.');
      return;
    }
    try {
      toast.info('Loading dynamic landscape report card…');
      const res = await axios.get(`/report-cards/full/${studentId}/${activeYear.id}`);
      printReportCard({
        reportCardData: res.data,
        branding,
        logoUrl,
        passMark: grading?.passMark ?? 50,
      });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load report card for printing.');
    }
  }, [activeYear, branding, logoUrl, grading?.passMark]);

  const handleApproveAndSave = useCallback(async (studentId) => {
    const { student, grades, rc } = studentMap[studentId] || {};
    const edit = edits[studentId] || {};

    const pendingGradeIds = grades
      .filter((g) => g.submissionStatus === 'SubmittedToHomeroom')
      .map((g) => g.id);

    const hasGrades = pendingGradeIds.length > 0;
    const hasChanges =
      hasGrades ||
      (edit.conductGrade || '') !== (rc?.conductGrade || '') ||
      (edit.promotionStatus || 'Pending') !== (rc?.promotionStatus || 'Pending') ||
      (edit.promotedToClassId || '') !== (rc?.promotedToClassId || '') ||
      (edit.promotedToGrade || '') !== (rc?.promotedToGrade || '') ||
      (edit.semester1Comment || '') !== (rc?.semester1Comment || rc?.teacherComments || '') ||
      (edit.semester2Comment || '') !== (rc?.semester2Comment || rc?.homeroomRemarks || '') ||
      (edit.overallComment || '') !== (rc?.overallComment || '');

    if (!hasChanges) { toast.info('Nothing to save.'); return; }

    if (hasGrades) {
      const { isConfirmed } = await showConfirmDialog({
        title: 'Approve & Finalize Grades?',
        text: `Approve ${pendingGradeIds.length} submitted grade(s) for ${student?.user?.name || 'this student'}? Once approved, only an Admin or Super Admin can recall them.`,
        confirmButtonText: 'Yes, Approve & Save',
      });
      if (!isConfirmed) return;
    }

    setSavingStudentId(studentId);
    try {
      if (hasGrades) {
        await axios.post('/classroom/grades/approve', { gradeIds: pendingGradeIds });
      }

      const payload = {
        studentId,
        academicYearId: activeYear?.id,
        semester1Comment: edit.semester1Comment || '',
        semester2Comment: edit.semester2Comment || '',
        overallComment: edit.overallComment || '',
        conductGrade: edit.conductGrade || '',
        promotionStatus: edit.promotionStatus || 'Pending',
        promotedToClassId: edit.promotedToClassId || null,
        promotedToGrade: edit.promotedToGrade || null,
      };
      await axios.put(`/report-cards/full/${studentId}/${activeYear.id}`, payload);
      await axios.patch('/report-cards/homeroom-review/upsert', {
        studentId,
        academicYearId: activeYear?.id,
        semesterId: activeSemester?.id || null,
        conductGrade: edit.conductGrade || '',
        promotionStatus: edit.promotionStatus || 'Pending',
        homeroomRemarks: edit.semester2Comment || edit.overallComment || '',
      });

      toast.success(
        hasGrades
          ? `Approved ${pendingGradeIds.length} grade(s) + saved report card review for ${student?.user?.name || 'student'}.`
          : `Report card review saved for ${student?.user?.name || 'student'}.`
      );

      // Invalidate cache so next open gets fresh data, but don't block UI
      invalidateHomeroom(classId);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save student review.');
    } finally {
      setSavingStudentId(null);
    }
  }, [studentMap, edits, activeYear, activeSemester, classId, invalidateHomeroom]);

  const handleSubmitToAdmin = async () => {
    if (!canSubmitToAdmin) {
      toast.error('Report card submission to Branch Admin is currently closed by the Super Admin.');
      return;
    }
    const rcIds = studentOrder.map((sid) => studentMap[sid]?.rc?.id).filter(Boolean);
    if (rcIds.length === 0) {
      toast.error('No saved student reviews to submit. Approve & Save each student first.');
      return;
    }
    const unapproved = studentOrder.filter((sid) =>
      (studentMap[sid]?.grades || []).some((g) => g.submissionStatus === 'SubmittedToHomeroom')
    );
    if (unapproved.length > 0) {
      toast.warn(
        `${unapproved.length} student(s) still have unapproved grades. Submitting anyway.`,
        { autoClose: 5000 }
      );
    }
    setSubmitting(true);
    try {
      await axios.post('/report-cards/submit-to-admin', { reportCardIds: rcIds });
      toast.success(`${rcIds.length} student review(s) submitted to Branch Admin.`);
      invalidateHomeroom(classId);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit to Branch Admin.');
    } finally {
      setSubmitting(false);
    }
  };

  const submittedRcIds = useMemo(
    () =>
      studentOrder
        .map((sid) => studentMap[sid]?.rc)
        .filter((rc) => rc?.id && ['BranchAdminReview', 'AdminReview'].includes(rc.workflowStatus))
        .map((rc) => rc.id),
    [studentOrder, studentMap],
  );

  const handleRecallFromAdmin = async () => {
    if (user?.role !== 'SuperAdmin' || submittedRcIds.length === 0) return;
    const { isConfirmed } = await showDangerConfirmDialog({
      title: 'Recall Submitted Report Cards?',
      text: `Return ${submittedRcIds.length} submitted report card(s) from Branch Admin back to Homeroom Review?`,
      confirmButtonText: `Yes, Recall ${submittedRcIds.length} Card(s)`,
    });
    if (!isConfirmed) return;

    setRecalling(true);
    try {
      const res = await axios.post('/report-cards/recall-from-admin', { reportCardIds: submittedRcIds });
      toast.success(res.data?.message || 'Report cards recalled to Homeroom Review.');
      invalidateHomeroom(classId);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to recall report cards.');
    } finally {
      setRecalling(false);
    }
  };

  const stats = useMemo(() => {
    const total = studentOrder.length;
    let reviewed = 0;
    let pendingGrades = 0;
    studentOrder.forEach((sid) => {
      const { rc, grades } = studentMap[sid] || {};
      if (rc) reviewed++;
      pendingGrades += (grades || []).filter((g) => g.submissionStatus === 'SubmittedToHomeroom').length;
    });
    return { total, reviewed, pendingGrades };
  }, [studentOrder, studentMap]);

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <TeacherLayout searchPlaceholder="Search homeroom...">
      {/* Header */}
      <div className="mb-6">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="mb-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
            <path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z" />
          </svg>
          Back
        </button>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black tracking-tight text-slate-900">
              Homeroom Review
              {activeClass
                ? `: ${activeClass.className}${activeClass.stream ? ` (${activeClass.stream})` : ''}`
                : ''}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Click a student name to expand. Approve grades &amp; add conduct remarks, then submit to Branch Admin.
            </p>
          </div>

          {studentOrder.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {user?.role === 'SuperAdmin' && submittedRcIds.length > 0 && (
                <button
                  type="button"
                  onClick={handleRecallFromAdmin}
                  disabled={recalling}
                  className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-800 transition hover:bg-amber-100 disabled:opacity-40"
                >
                  {recalling ? 'Recalling…' : `Recall ${submittedRcIds.length} from Branch Admin`}
                </button>
              )}
              <button
                onClick={handleSubmitToAdmin}
                disabled={submitting || !canSubmitToAdmin}
                title={!canSubmitToAdmin ? 'Report card submission to Branch Admin is currently closed by the Super Admin' : undefined}
                className="inline-flex items-center gap-2 rounded-xl bg-[#203e4f] px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#172d3a] disabled:opacity-40"
              >
                {submitting ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-400 border-t-white" />
                    Submitting…
                  </>
                ) : (
                  <>
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
                    </svg>
                    Submit All to Branch Admin
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Stats */}
      {submissionStatusLoaded && !canSubmitToAdmin && (
        <SubmissionClosedBanner
          message={
            <>
              Report card submission to Branch Admin is currently <strong>closed</strong> by the Super Admin. You can still review grades and save conduct remarks, but submitting report cards is disabled until the submission season is opened.
            </>
          }
        />
      )}

      <div className="mb-6 grid grid-cols-3 gap-3">
        {[
          { label: 'Total Students', value: stats.total },
          { label: 'Reviewed', value: stats.reviewed, color: 'text-emerald-700' },
          { label: 'Grades Pending Approval', value: stats.pendingGrades, color: 'text-amber-700' },
        ].map((s) => (
          <div key={s.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{s.label}</p>
            <p className={`mt-1 text-2xl font-black ${s.color || 'text-slate-900'}`}>{s.value}</p>
          </div>
        ))}
      </div>

      {/* Student list */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-full bg-slate-200" />
                  <div>
                    <div className="h-4 w-36 rounded bg-slate-200" />
                    <div className="mt-1.5 h-3 w-24 rounded bg-slate-100" />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-6 w-20 rounded-full bg-slate-100" />
                  <div className="h-6 w-16 rounded-full bg-slate-100" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : homeroomError ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-8 text-center text-red-700">
          {homeroomErr?.response?.data?.message || 'Failed to load class data.'}
        </div>
      ) : studentOrder.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center text-slate-400">
          No students found in this homeroom class.
        </div>
      ) : (() => {
        const totalPages = Math.max(1, Math.ceil(studentOrder.length / pageSize));
        const safePage = Math.min(currentPage, totalPages);
        const startIndex = (safePage - 1) * pageSize;
        const paginatedStudentOrder = studentOrder.slice(startIndex, startIndex + pageSize);
        return (
          <div className="space-y-2">
            {paginatedStudentOrder.map((sid) => (
              <StudentCard
                key={sid}
                studentId={sid}
                studentMap={studentMap}
                edit={edits[sid]}
                onEditChange={setStudentEdit}
                onApproveAndSave={handleApproveAndSave}
                onPrintReportCard={handlePrintReportCard}
                classList={classList}
                isSaving={savingStudentId === sid}
                gradingComponents={gradingComponents}
                pctToRaw={pctToRaw}
                registeredSubjects={registeredSubjects}
              />
            ))}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500">
              <div className="flex items-center gap-2">
                <span>
                  Showing <strong className="text-slate-700">{startIndex + 1}</strong>–
                  <strong className="text-slate-700">{Math.min(startIndex + pageSize, studentOrder.length)}</strong> of{' '}
                  <strong className="text-slate-700">{studentOrder.length}</strong> students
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
          </div>
        );
      })()}
    </TeacherLayout>
  );
}
