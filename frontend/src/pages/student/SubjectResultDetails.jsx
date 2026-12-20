import { useCallback, useEffect, useState, useMemo } from 'react';

import { useParams, useSearchParams, useLocation, Link } from 'react-router-dom';

import axios from '../../api/axios';

import StudentLayout from '../../components/StudentLayout';

import { toast } from 'react-toastify';

import { useBranch } from '../../hooks/useBranch';



const passMark = 50;



export default function SubjectResultDetails() {

  const { subjectKey } = useParams();

  const [searchParams] = useSearchParams();

  const { state: routeState } = useLocation();

  const { activeSemester } = useBranch();

  const semesterId = searchParams.get('semesterId') || activeSemester?.id || '';

  const [data, setData] = useState(null);

  const [loading, setLoading] = useState(true);

  const [error, setError] = useState(false);

  const [refreshing, setRefreshing] = useState(false);

  const [gradingConfig, setGradingConfig] = useState({ components: [
    { name: 'Quiz', weight: 10 }, { name: 'Assignment', weight: 20 },
    { name: 'Midterm', weight: 30 }, { name: 'Final', weight: 40 },
  ] });

  const dynamicComponents = useMemo(() =>
    gradingConfig.components.map(c => ({ field: c.name, label: c.name, weight: c.weight })),
    [gradingConfig]
  );

  // Fetch grading structure to get correct max values

  useEffect(() => {

    axios.get('/classroom/grading-structure').then((r) => { if (r.data?.components) setGradingConfig({ components: r.data.components }); }).catch(() => {});

  }, []);

  const load = useCallback(({ showToast = false } = {}) => {

    if (!subjectKey) return;

    setRefreshing(true);

    setError(false);

    const semQuery = semesterId ? `?semesterId=${encodeURIComponent(semesterId)}` : '';

    axios.get(`/students/me/subjects/${encodeURIComponent(subjectKey)}/results${semQuery}`)

      .then((r) => {

        setData(r.data);

        setLoading(false);

        if (showToast) toast.success('Grades refreshed successfully');

      })

      .catch(() => {

        // Fallback to stats endpoint if /me/subjects/:subjectKey/results is unavailable

        axios.get(`/stats/student/me${semQuery}`)

          .then((r) => {

            const grades = r.data?.grades || [];

            const decoded = decodeURIComponent(subjectKey);

            const subjectGrades = grades.filter((g) => {

              const id = String(g.subjectId || g.subject || g.subjectRef?.id || g._id || g.id || '');

              const name = String(g.subject || g.subjectRef?.name || '');

              return id === decoded || name === decoded;

            });

            if (subjectGrades.length > 0) {

              const primary = subjectGrades[0];

              const components = dynamicComponents;

              const assessments = components.map((c) => {

                const rawVal = primary.marks?.[c.field];

                const max = c.weight;

                if (rawVal === null || rawVal === undefined || rawVal === '') {

                  return {

                    id: c.field,

                    name: c.label,

                    score: null,

                    max,

                    percentage: null,

                    date: primary.updatedAt || primary.createdAt,

                  };

                }

                const numVal = Number(rawVal);

                return {

                  id: c.field,

                  name: c.label,

                  score: numVal,

                  max,

                  percentage: max > 0 ? (numVal / max) * 100 : numVal || 0,

                  date: primary.updatedAt || primary.createdAt,

                };

              });

              const filled = components.filter((c) => {
                const v = primary.marks?.[c.field];
                return v !== null && v !== undefined && v !== '';
              });

              const totalMarks = filled.reduce((sum, c) => {

                const raw = Number(primary.marks?.[c.field]) || 0;

                const weight = Number(c.weight);

                if (weight === 0) return sum;

                const contribution = raw > weight ? (raw / 100) * weight : raw;

                return sum + contribution;

              }, 0);

              const filledWeightSum = filled.reduce((s, c) => s + Number(c.weight || 0), 0);

              const computedPercentage = filledWeightSum > 0 ? (totalMarks / filledWeightSum) * 100 : null;

              setData({

                subject: {

                  name: primary.subject || primary.subjectRef?.name,

                  courseCode: primary.subjectRef?.code,

                  className: primary.class?.name || primary.classRef?.name,

                },

                assessments,

                summary: {

                  totalMarks: filled.length > 0 ? totalMarks : null,

                  percentage: computedPercentage,

                  maxTotal: filledWeightSum > 0 ? filledWeightSum : 100,

                  assessmentsCount: filled.length,

                  updatedAt: primary.updatedAt,

                },

              });

            } else {

              setData({ subject: { name: decoded }, assessments: [], summary: {} });

            }

            setLoading(false);

          })

          .catch(() => {

            setError(true);

            setLoading(false);

            toast.error('Failed to load grades');

          });

      })

      .finally(() => setRefreshing(false));

  }, [subjectKey, semesterId, dynamicComponents]);



  useEffect(() => {

    load();

  }, [load]);



  // Re-fetch when the tab regains focus so teacher updates appear

  useEffect(() => {

    const onFocus = () => load();

    window.addEventListener('focus', onFocus);

    return () => window.removeEventListener('focus', onFocus);

  }, [load]);



  const subject = data?.subject || {};

  const assessments = data?.assessments || [];

  const summary = data?.summary || {};

  const totalMarks = summary.totalMarks;

  const percentage = summary.percentage ?? summary.bestPercentage;

  const allAssessmentsCompleted = assessments.length > 0 && assessments.every((a) => a.score != null);

  const passStatus = allAssessmentsCompleted && percentage != null
    ? (percentage >= passMark ? 'Pass' : 'Fail')
    : assessments.some((a) => a.score != null)
    ? 'In Progress'
    : '—';



  return (

    <StudentLayout searchPlaceholder="Search records...">

      <div className="mb-6 flex items-center justify-between gap-4">

        <div className="flex items-center gap-3">

          <Link

            to="/student/academics"

            aria-label="Back to Subjects"

            title="Back to Subjects"

            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-xs transition hover:bg-slate-50 hover:text-slate-900"

          >

            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">

              <path d="M19 12H5" />

              <path d="M12 19l-7-7 7-7" />

            </svg>

          </Link>

          <div>

            <h1 className="text-3xl font-black tracking-tight text-slate-900">

              {(() => {
                if (subject.name) return subject.name;
                if (routeState?.subjectName) return routeState.subjectName;
                const decoded = decodeURIComponent(subjectKey || '');
                const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decoded);
                return isUuid ? (loading ? 'Loading…' : 'Subject') : (decoded || 'Subject');
              })()}

            </h1>

            <p className="text-sm text-slate-500">

              Course Code: {subject.courseCode || routeState?.courseCode || '—'}

              {subject.className ? ` · ${subject.className}` : ''}

            </p>

          </div>

        </div>

        <div className="flex items-center gap-3">

          <button

            onClick={() => load({ showToast: true })}

            disabled={refreshing}

            className="flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"

          >

            <svg className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} viewBox="0 0 24 24" fill="currentColor"><path d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z" /></svg>

            {refreshing ? 'Refreshing…' : 'Refresh'}

          </button>

        </div>

      </div>



      {loading ? (

        <div className="mt-6 flex flex-col items-center py-20 text-slate-400">

          <div className="mb-3 h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-slate-600" />

          Loading subject results…

        </div>

      ) : error ? (

        <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-10 text-center">

          <p className="text-lg font-bold text-rose-700">Could not load subject results</p>

          <button onClick={load} className="mt-4 rounded-xl bg-rose-600 px-5 py-2 text-sm font-bold text-white transition hover:bg-rose-700">

            Retry

          </button>

        </div>

      ) : (

        <div className="space-y-6">

          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">

            <h2 className="text-lg font-bold text-slate-900">Assessment Results</h2>

            <div className="mt-4 overflow-x-auto">

              <table className="w-full text-left text-sm">

                <thead>

                  <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">

                    <th className="py-3 pr-4 font-semibold">Assessment</th>

                    <th className="py-3 pr-4 font-semibold">Score</th>

                    <th className="py-3 pr-4 font-semibold">Max</th>

                    <th className="py-3 pr-4 font-semibold">Percentage</th>

                    <th className="py-3 pr-4 font-semibold">Date</th>

                  </tr>

                </thead>

                <tbody className="divide-y divide-slate-100">

                  {assessments.length ? (

                    assessments.map((r) => (

                      <tr key={r.id} className="text-slate-700">

                        <td className="py-3 pr-4 font-semibold">{r.name}</td>

                        <td className="py-3 pr-4">{r.score != null ? r.score : '-'}</td>

                        <td className="py-3 pr-4">{r.max != null ? r.max : '-'}</td>

                        <td className="py-3 pr-4">

                          {r.percentage != null && r.score != null ? Number(r.percentage).toFixed(2) + '%' : '-'}

                        </td>

                        <td className="py-3 pr-4 text-xs text-slate-400">

                          {r.date || r.recordedAt ? new Date(r.date || r.recordedAt).toLocaleDateString() : ''}

                        </td>

                      </tr>

                    ))

                  ) : (

                    <tr>

                      <td colSpan="5" className="py-8 text-center text-sm text-slate-400">

                        No detailed results published for this subject yet.

                      </td>

                    </tr>

                  )}

                </tbody>

              </table>

            </div>

          </section>



          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">

            <h2 className="text-lg font-bold text-slate-900">Summary</h2>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">

              <div className="rounded-2xl bg-slate-50 p-4 text-sm">

                <div className="text-xs uppercase tracking-[0.24em] text-slate-400">Total Marks</div>

                <div className="mt-2 text-lg font-bold text-slate-900">

                  {totalMarks != null ? (

                    <>

                      {Number(totalMarks).toFixed(2)}

                      {summary.maxTotal != null ? ` / ${summary.maxTotal}` : ''}

                    </>

                  ) : (

                    '—'

                  )}

                </div>

              </div>

              <div className="rounded-2xl bg-slate-50 p-4 text-sm">

                <div className="text-xs uppercase tracking-[0.24em] text-slate-400">Overall Percentage</div>

                <div className="mt-2 text-lg font-bold text-slate-900">

                  {percentage != null ? Number(percentage).toFixed(2) + '%' : '—'}

                </div>

              </div>

              <div className="rounded-2xl bg-slate-50 p-4 text-sm">

                <div className="text-xs uppercase tracking-[0.24em] text-slate-400">Assessments</div>

                <div className="mt-2 text-lg font-bold text-slate-900">{summary.assessmentsCount ?? 0}</div>

              </div>

              <div className="rounded-2xl bg-slate-50 p-4 text-sm">

                <div className="text-xs uppercase tracking-[0.24em] text-slate-400">Pass Status</div>

                <div className="mt-2 text-lg font-bold text-slate-900">{passStatus}</div>

              </div>

            </div>

            {summary.updatedAt && (

              <p className="mt-4 text-xs text-slate-400">

                Last updated: {new Date(summary.updatedAt).toLocaleString()}

              </p>

            )}

          </section>

        </div>

      )}

    </StudentLayout>

  );

}

