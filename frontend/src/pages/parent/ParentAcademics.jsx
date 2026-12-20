import { useEffect, useState } from 'react';
import axios from '../../api/axios';
import ParentLayout from '../../components/ParentLayout';
import { useParentChildren } from '../../hooks/useParentChildren';
import { getChildSubjectRows, summarizeChildGrades } from '../../utils/gradeCompleteness';

function buildFallbackAssessments(sub) {
  if (!sub?.marks || typeof sub.marks !== 'object') return [];
  return Object.entries(sub.marks).map(([name, val]) => {
    const hasVal = val !== null && val !== undefined && val !== '' && Number.isFinite(Number(val)) && Number(val) >= 0;
    return {
      id: name,
      name,
      score: hasVal ? Number(val) : null,
      max: null,
      percentage: null,
    };
  });
}

export default function ParentAcademics() {
  const { children, childId, setChildId, selectedChild, loading, error } = useParentChildren();
  const { assignedCount, completedCount, avgExact } = summarizeChildGrades(selectedChild);
  const subjectRows = getChildSubjectRows(selectedChild);
  const totalSubjectsCount = Math.max(assignedCount, subjectRows.length);
  const avg = avgExact != null ? avgExact.toFixed(1) : 'Incomplete';
  const name = selectedChild?.profile?.user?.name || 'Child';

  const [expandedId, setExpandedId] = useState(null);
  const [detailsByKey, setDetailsByKey] = useState({});
  const [loadingKey, setLoadingKey] = useState(null);

  useEffect(() => {
    setExpandedId(null);
  }, [childId]);

  const toggleSubject = (sub) => {
    const rowId = String(sub.id);
    if (expandedId === rowId) {
      setExpandedId(null);
      return;
    }

    setExpandedId(rowId);
    const cacheKey = `${childId || 'me'}:${rowId}`;
    if (detailsByKey[cacheKey] || !childId) return;

    setLoadingKey(cacheKey);
    const query = `?childStudentId=${encodeURIComponent(childId)}`;
    axios
      .get(`/students/me/subjects/${encodeURIComponent(rowId)}/results${query}`)
      .then((res) => {
        setDetailsByKey((prev) => ({ ...prev, [cacheKey]: res.data || { assessments: [], summary: {} } }));
      })
      .catch(() => {
        setDetailsByKey((prev) => ({
          ...prev,
          [cacheKey]: { assessments: buildFallbackAssessments(sub), summary: {} },
        }));
      })
      .finally(() => {
        setLoadingKey((cur) => (cur === cacheKey ? null : cur));
      });
  };

  return (
    <ParentLayout kids={children} childId={childId} onSelectChild={setChildId}>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Academic Performance</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          {name} · {selectedChild?.profile?.grade || ''}{selectedChild?.profile?.stream ? ` (${selectedChild.profile.stream})` : ''} · ID {selectedChild?.profile?.studentId || ''}
        </p>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-16 text-center text-sm text-slate-400">Loading…</div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 py-10 text-center">
          <p className="font-semibold text-rose-700">Could not load academic data.</p>
          <p className="mt-1 text-sm text-rose-500">The server may be unavailable. Please refresh the page or try again later.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-400">Average Score</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{avg}{avg !== 'Incomplete' ? '%' : ''}</div>
              {avg === 'Incomplete' && (
                <div className="mt-1 text-xs text-slate-400">Available when all assessments are graded</div>
              )}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-400">Subjects Completed</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{totalSubjectsCount ? `${completedCount}/${totalSubjectsCount}` : completedCount}</div>
            </div>
          </div>

          <section className="mt-6 rounded-2xl border border-slate-200 bg-white px-6 py-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Subject Performance</h2>
              <span className="text-xs text-slate-400">{subjectRows.length} subjects</span>
            </div>

            {subjectRows.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-400">No grades published yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {subjectRows.map((sub) => {
                  const rowId = String(sub.id);
                  const isExpanded = expandedId === rowId;
                  const cacheKey = `${childId || 'me'}:${rowId}`;
                  const detail = detailsByKey[cacheKey];
                  const isLoadingDetail = loadingKey === cacheKey;
                  const assessments = detail?.assessments ?? buildFallbackAssessments(sub);
                  const summary = detail?.summary;

                  const hasScore = sub.percentage != null && Number.isFinite(Number(sub.percentage));
                  const pct = hasScore ? `${Number(sub.percentage).toFixed(0)}%` : '-';
                  const status = sub.isComplete ? 'Completed' : hasScore ? 'In Progress' : 'Pending';

                  return (
                    <div key={rowId}>
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => toggleSubject(sub)}
                        className="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between rounded-lg px-2 py-3 text-left transition hover:bg-slate-50/80"
                      >
                        <span className="text-sm font-medium text-slate-800">{sub.subjectName}</span>
                        <div className="flex items-center gap-5">
                          <span className="text-xs text-slate-400">{status}</span>
                          <span className={`w-10 text-right text-sm font-semibold tabular-nums ${hasScore ? 'text-slate-900' : 'text-slate-400'}`}>
                            {pct}
                          </span>
                          <svg
                            className={`h-4 w-4 text-slate-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                          </svg>
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="mb-3 rounded-xl bg-slate-50/70 px-4 py-3">
                          {isLoadingDetail ? (
                            <p className="py-2 text-xs text-slate-400">Loading details…</p>
                          ) : assessments.length === 0 ? (
                            <p className="py-2 text-xs text-slate-400">No assessments recorded yet.</p>
                          ) : (
                            <div className="divide-y divide-slate-200/60">
                              <div className="grid grid-cols-4 pb-1.5 text-[11px] font-medium text-slate-400">
                                <span className="col-span-2">Assessment</span>
                                <span className="text-right">Score</span>
                                <span className="text-right">Result</span>
                              </div>
                              {assessments.map((a, idx) => (
                                <div key={a.id || idx} className="grid grid-cols-4 py-1.5 text-xs">
                                  <span className="col-span-2 font-medium text-slate-700">{a.name}</span>
                                  <span className="text-right tabular-nums text-slate-600">
                                    {a.score != null ? (a.max != null ? `${a.score}/${a.max}` : a.score) : '-'}
                                  </span>
                                  <span className="text-right font-semibold tabular-nums text-slate-800">
                                    {a.percentage != null ? `${Number(a.percentage).toFixed(0)}%` : '-'}
                                  </span>
                                </div>
                              ))}
                              {summary?.totalMarks != null && (
                                <div className="grid grid-cols-4 pt-2 text-xs font-semibold text-slate-900">
                                  <span className="col-span-2">Total</span>
                                  <span className="text-right tabular-nums">
                                    {summary.totalMarks}{summary.maxTotal != null ? `/${summary.maxTotal}` : ''}
                                  </span>
                                  <span className="text-right tabular-nums">
                                    {summary.percentage != null ? `${Number(summary.percentage).toFixed(0)}%` : '-'}
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </ParentLayout>
  );
}
