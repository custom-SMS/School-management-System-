import { useEffect, useState, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axios from '../../api/axios';
import TeacherLayout from '../../components/TeacherLayout';
import { toast } from 'react-toastify';
import { showDangerConfirmDialog } from '../../utils/sweetAlert';
import { useBranch } from '../../hooks/useBranch';
import { useAuth } from '../../hooks/useAuth';
import { useSubmissionWindows } from '../../hooks/useSubmissionWindows';
import SubmissionClosedBanner from '../../components/SubmissionClosedBanner';

const statusBadge = (wf) => {
  const map = {
    Draft: 'bg-slate-100 text-slate-500',
    HomeroomReview: 'bg-amber-50 text-amber-700 border border-amber-200',
    BranchAdminReview: 'bg-blue-50 text-blue-700 border border-blue-200',
    AdminReview: 'bg-blue-50 text-blue-700 border border-blue-200',
    Published: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  };
  return map[wf] || 'bg-slate-100 text-slate-500';
};

// ─── Collapsible report card row (matches HomeroomGradeReview layout) ─────────
function ReportCardRow({ rc, isSelected, onToggleSelect }) {
  const [open, setOpen] = useState(false);

  return (
    <div
      className={`rounded-2xl border bg-white shadow-sm transition-all ${isSelected ? 'border-indigo-300 ring-2 ring-indigo-100' : 'border-slate-200'
        }`}
    >
      {/* ── Clickable header row ── */}
      <div className="flex items-center gap-2.5 rounded-2xl px-3.5 py-3 transition hover:bg-slate-50 sm:gap-3 sm:px-5 sm:py-3.5">
        <input
          type="checkbox"
          aria-label={`Select ${rc.student?.user?.name || 'student'}`}
          checked={isSelected}
          onChange={() => onToggleSelect(rc.id)}
          className="h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-[#203e4f] focus:ring-[#203e4f]"
        />

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
        >
          {/* Left: avatar + name + ID */}
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-600">
              {(rc.student?.user?.name || '?').charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-slate-900 sm:text-base">
                {rc.student?.user?.name || 'Unknown'}
              </div>
              <div className="truncate text-xs text-slate-400">
                {rc.student?.studentId || '—'} · Grade {rc.grade}
              </div>
            </div>
          </div>

          {/* Right: workflow badge + chevron */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <span
              className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold sm:px-2.5 sm:text-xs ${statusBadge(
                rc.workflowStatus,
              )}`}
            >
              {rc.workflowStatus || 'Draft'}
            </span>
            <svg
              className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''
                }`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
            >
              <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </button>
      </div>

      {/* ── Expandable body ── */}
      {open && (
        <div className="space-y-3.5 border-t border-slate-100 px-4 pb-4 pt-3.5 sm:px-5 sm:pb-5 sm:pt-4">
          {/* Stats grid */}
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-100 bg-slate-50/80 p-3.5 sm:grid-cols-4 sm:p-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Avg Score</div>
              <div className="mt-1 text-base font-black text-slate-900 sm:text-lg">
                {rc.averageScore != null ? `${rc.averageScore}%` : 'Incomplete'}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Attendance</div>
              <div className="mt-1 text-base font-black text-slate-900 sm:text-lg">{rc.attendancePercentage}%</div>
              <div className="text-[11px] text-slate-400">
                P:{rc.attendancePresent} A:{rc.attendanceAbsent} L:{rc.attendanceLate}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Status</div>
              <div
                className={`mt-1 text-sm font-bold ${rc.status === 'Pass'
                    ? 'text-emerald-700'
                    : rc.status === 'Incomplete'
                      ? 'text-amber-600'
                      : 'text-rose-600'
                  }`}
              >
                {rc.status}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Rank</div>
              <div className="mt-1 text-sm font-bold text-slate-900">
                {rc.rank ? `#${rc.rank}` : '—'}
              </div>
            </div>
          </div>

          {/* Read-only conduct summary (if set) */}
          {(rc.conductGrade || rc.promotionStatus || rc.homeroomRemarks) && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-100 bg-white p-3.5 text-sm sm:grid-cols-2 sm:p-4">
              {rc.conductGrade && (
                <div>
                  <span className="mb-0.5 block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Conduct
                  </span>
                  <span className="font-semibold text-slate-800">{rc.conductGrade}</span>
                </div>
              )}
              {rc.promotionStatus && (
                <div>
                  <span className="mb-0.5 block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Promotion
                  </span>
                  <span className="font-semibold text-slate-800">{rc.promotionStatus}</span>
                </div>
              )}
              {rc.homeroomRemarks && (
                <div className="sm:col-span-2">
                  <span className="mb-0.5 block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Homeroom Remarks
                  </span>
                  <span className="italic text-slate-700">{rc.homeroomRemarks}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * HomeroomReportCards — READ-ONLY view of compiled report cards for a class.
 *
 * Conduct, promotion, and remarks editing now live in HomeroomGradeReview.
 * This page is for reviewing the final compiled results after Admin has run
 * the compile step, and for submitting approved cards to Branch Admin.
 */
export default function HomeroomReportCards() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const classId = params.get('classId');
  const sectionId = params.get('sectionId');
  const { activeSemester } = useBranch();
  const { user } = useAuth();
  const { homeroomSubmissionOpen, loaded: submissionStatusLoaded } = useSubmissionWindows();
  const canSubmitToAdmin = homeroomSubmissionOpen || user?.role === 'SuperAdmin' || user?.role === 'Admin';

  const [reportCards, setReportCards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeYear, setActiveYear] = useState(null);
  const [classes, setClasses] = useState([]);

  // Selected cards for bulk submit
  const [selected, setSelected] = useState(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [recalling, setRecalling] = useState(false);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const load = async () => {
    setLoading(true);
    try {
      const yrs = await axios.get('/academic-years');
      const ay = (yrs.data || []).find((y) => y.isActive) || (yrs.data || [])[0] || null;
      setActiveYear(ay);

      const statsRes = await axios.get('/stats/teacher/me');
      setClasses(statsRes.data?.classSummaries || []);

      if (!classId || !ay) { setReportCards([]); return; }
      const semParam = activeSemester?.id ? `?semesterId=${activeSemester.id}` : '';
      const res = await axios.get(`/report-cards/class/${classId}/${ay.id}${semParam}`);
      setReportCards(res.data || []);
    } catch {
      toast.error('Failed to load compiled report cards.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setCurrentPage(1);
    load();
  }, [classId, activeSemester]);

  const handleSubmitToAdmin = async () => {
    if (!canSubmitToAdmin) {
      toast.error('Report card submission to Branch Admin is currently closed by the Super Admin.');
      return;
    }
    const ids = Array.from(selected);
    if (ids.length === 0) { toast.error('Select at least one report card.'); return; }
    setSubmitting(true);
    try {
      await axios.post('/report-cards/submit-to-admin', { reportCardIds: ids });
      toast.success(`${ids.length} report card(s) submitted to Branch Admin.`);
      setSelected(new Set());
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit.');
    } finally {
      setSubmitting(false);
    }
  };

  const submittedCardIds = useMemo(
    () =>
      reportCards
        .filter((rc) => ['BranchAdminReview', 'AdminReview'].includes(rc.workflowStatus))
        .map((rc) => rc.id),
    [reportCards],
  );

  const recallTargetIds = useMemo(() => {
    const submittedSet = new Set(submittedCardIds);
    if (selected.size > 0) {
      return Array.from(selected).filter((id) => submittedSet.has(id));
    }
    return submittedCardIds;
  }, [selected, submittedCardIds]);

  const handleRecallFromAdmin = async () => {
    if (user?.role !== 'SuperAdmin' || recallTargetIds.length === 0) return;
    const { isConfirmed } = await showDangerConfirmDialog({
      title: 'Recall Submitted Report Cards?',
      text: `Return ${recallTargetIds.length} submitted report card(s) from Branch Admin back to Homeroom Review?`,
      confirmButtonText: `Yes, Recall ${recallTargetIds.length} Card(s)`,
    });
    if (!isConfirmed) return;

    setRecalling(true);
    try {
      const res = await axios.post('/report-cards/recall-from-admin', { reportCardIds: recallTargetIds });
      toast.success(res.data?.message || 'Report cards recalled to Homeroom Review.');
      setSelected(new Set());
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to recall report cards.');
    } finally {
      setRecalling(false);
    }
  };

  const toggleSelect = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (selected.size === reportCards.length) setSelected(new Set());
    else setSelected(new Set(reportCards.map((rc) => rc.id)));
  };

  const stats = useMemo(() => ({
    total: reportCards.length,
    submitted: reportCards.filter((rc) =>
      ['BranchAdminReview', 'AdminReview', 'Published'].includes(rc.workflowStatus)
    ).length,
    pending: reportCards.filter((rc) => rc.workflowStatus === 'Draft' || rc.workflowStatus === 'HomeroomReview').length,
  }), [reportCards]);

  const totalPages = Math.max(1, Math.ceil(reportCards.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedCards = useMemo(
    () => reportCards.slice(startIndex, startIndex + pageSize),
    [reportCards, startIndex, pageSize],
  );

  const activeClass = classes.find((c) => c.classId === classId);

  return (
    <TeacherLayout searchPlaceholder="Search students...">
      <div className="mb-5 sm:mb-6">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="mb-3 sm:mb-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 sm:py-2 text-xs sm:text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
            <path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z" />
          </svg>
          Back
        </button>
        <h1 className="text-2xl font-black tracking-tight text-slate-900 break-words sm:text-3xl">
          Compiled Report Cards{activeClass ? `: ${activeClass.className}${activeClass.stream ? ` (${activeClass.stream})` : ''}` : ''}
        </h1>
        <p className="mt-1 text-xs leading-relaxed text-slate-500 sm:text-sm">
          Academic Year: <span className="font-semibold">{activeYear?.year || '—'}</span>
          {' · '}Click a student to expand details.
        </p>
      </div>

      {/* Summary cards */}
      {submissionStatusLoaded && !canSubmitToAdmin && (
        <SubmissionClosedBanner
          message={
            <>
              Report card submission to Branch Admin is currently <strong>closed</strong> by the Super Admin. Submitting report cards is disabled until the submission season is opened.
            </>
          }
        />
      )}

      <div className="mb-5 grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
        {[
          { label: 'Total Students', value: stats.total },
          { label: 'Submitted to Admin', value: stats.submitted, color: 'text-blue-700' },
          { label: 'Pending Submission', value: stats.pending, color: 'text-amber-700' },
        ].map((s) => (
          <div
            key={s.label}
            className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm sm:block sm:p-4"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 sm:text-xs">{s.label}</p>
            <p className={`text-xl font-black sm:mt-1 sm:text-2xl ${s.color || 'text-slate-900'}`}>{s.value}</p>
          </div>
        ))}
      </div>

      {/* Bulk actions */}
      {reportCards.length > 0 && (
        <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs text-slate-500 sm:text-sm">
            {selected.size > 0 ? `${selected.size} selected` : 'Select report cards to submit to Branch Admin'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {user?.role === 'SuperAdmin' && recallTargetIds.length > 0 && (
              <button
                type="button"
                onClick={handleRecallFromAdmin}
                disabled={recalling}
                className="w-full rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-800 transition hover:bg-amber-100 disabled:opacity-40 sm:w-auto"
              >
                {recalling ? 'Recalling…' : `Recall ${recallTargetIds.length} to Homeroom`}
              </button>
            )}
            <button
              onClick={handleSubmitToAdmin}
              disabled={submitting || selected.size === 0 || !canSubmitToAdmin}
              title={!canSubmitToAdmin ? 'Report card submission to Branch Admin is currently closed by the Super Admin' : undefined}
              className="w-full rounded-xl bg-[#203e4f] px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#172d3a] disabled:opacity-40 sm:w-auto"
            >
              {submitting ? 'Submitting…' : `Submit ${selected.size > 0 ? selected.size : ''} to Branch Admin`}
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="h-4 w-4 rounded bg-slate-200" />
                  <div className="h-9 w-9 rounded-full bg-slate-200" />
                  <div>
                    <div className="h-4 w-32 rounded bg-slate-200 sm:w-40" />
                    <div className="mt-1.5 h-3 w-20 rounded bg-slate-100" />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-5 w-16 rounded-full bg-slate-100" />
                  <div className="h-4 w-4 rounded bg-slate-100" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : reportCards.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center sm:p-12">
          <p className="text-slate-400">No compiled report cards found.</p>
          <p className="mt-2 text-sm text-slate-400">
            Ask Admin to compile report cards. Use the <strong>Review Grades</strong> page to approve grades and add conduct remarks first.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {/* Select all header + page summary */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 py-1">
            <label className="inline-flex cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                checked={selected.size === reportCards.length && reportCards.length > 0}
                onChange={toggleAll}
                className="h-4 w-4 rounded border-slate-300 text-[#203e4f] focus:ring-[#203e4f]"
              />
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Select All ({reportCards.length})
              </span>
            </label>
            <span className="text-xs font-medium text-slate-400">
              Page {safePage} of {totalPages}
            </span>
          </div>

          {paginatedCards.map((rc) => (
            <ReportCardRow
              key={rc.id}
              rc={rc}
              isSelected={selected.has(rc.id)}
              onToggleSelect={toggleSelect}
            />
          ))}

          {/* Pagination bar */}
          <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-start">
              <span>
                Showing <strong className="text-slate-700">{startIndex + 1}</strong>–
                <strong className="text-slate-700">{Math.min(startIndex + pageSize, reportCards.length)}</strong> of{' '}
                <strong className="text-slate-700">{reportCards.length}</strong> students
              </span>
              <select
                aria-label="Report cards per page"
                value={pageSize}
                onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 outline-none"
              >
                <option value={10}>10 / page</option>
                <option value={15}>15 / page</option>
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
              </select>
            </div>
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
        </div>
      )}
    </TeacherLayout>
  );
}
