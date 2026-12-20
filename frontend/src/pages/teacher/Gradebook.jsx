import { useEffect, useMemo, useState, useContext } from 'react';
import axios from '../../api/axios';
import { toast } from 'react-toastify';
import { showConfirmDialog } from '../../utils/sweetAlert';
import { useAuth } from '../../hooks/useAuth';
import TeacherLayout from '../../components/TeacherLayout';
import { useBranch } from '../../hooks/useBranch';



// emptyMarks & emptyErrors are built dynamically from components




export default function Gradebook() {
  const { user } = useAuth();
  const { activeSemester } = useBranch();

  const [classes, setClasses] = useState([]);

  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const [rows, setRows] = useState([]);
  const [markErrors, setMarkErrors] = useState({});

  const [saving, setSaving] = useState(false);

  const [publishing, setPublishing] = useState(false);
  const [recalling, setRecalling] = useState(false);
  const [gradeSubmissionOpen, setGradeSubmissionOpen] = useState(false);
  const [submissionStatusLoaded, setSubmissionStatusLoaded] = useState(false);

  const [error, setError] = useState(false);

  const [gradingConfig, setGradingConfig] = useState({ components: [
    { name: 'Quiz', weight: 10 }, { name: 'Assignment', weight: 20 },
    { name: 'Midterm', weight: 30 }, { name: 'Final', weight: 40 },
  ] });

  const components = useMemo(() =>
    gradingConfig.components.map(c => ({ field: c.name, label: c.name, weight: c.weight })),
    [gradingConfig]
  );

  const emptyMarks = useMemo(
    () => Object.fromEntries(components.map(c => [c.field, null])),
    [components],
  );

  const selectedClass = useMemo(
    () => classes.find((k) => (k.selectionKey || k._id) === selectedClassId) || null,
    [classes, selectedClassId],
  );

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

  const displayRows = useMemo(() => {
    if (selectedSectionId === 'all') return rows;
    return rows.filter((r) => r.student.sectionId === selectedSectionId || r.student.sectionName === selectedSectionId);
  }, [rows, selectedSectionId]);

  const totalPages = Math.max(1, Math.ceil(displayRows.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedRows = useMemo(
    () => displayRows.slice(startIndex, startIndex + pageSize),
    [displayRows, startIndex, pageSize],
  );



  // Calculate total percentage for a row's marks.

  // Teacher enters raw points out of the component weight (e.g., enter 8 for Quiz when weight=10).

  // The total is the sum of weighted contributions.

  const calcTotal = (marks) => components.reduce((sum, c) => {

    const raw = Number(marks?.[c.field]) || 0;

    const weight = Number(c.weight);

    if (weight === 0) return sum;

    // Handle both raw score input and percentage input from saved data

    // If raw > weight, it's likely a percentage (e.g., 80 for 80%), convert back to contribution

    // If raw <= weight, it's raw points (e.g., 8 out of 10), contribution is the raw value

    const contribution = raw > weight ? (raw / 100) * weight : raw;

    return sum + contribution;

  }, 0);



  const activeSemesterYearId = activeSemester?.academicYearId || activeSemester?.academicYear?.id || undefined;

  useEffect(() => {
    const params = {};
    if (selectedClass?.branchId) params.branchId = selectedClass.branchId;
    if (selectedClass?._id) params.classId = selectedClass._id;
    if (activeSemesterYearId) params.academicYearId = activeSemesterYearId;
    axios
      .get('/classroom/grading-structure', Object.keys(params).length ? { params } : undefined)
      .then((r) => {
        if (r.data?.components) setGradingConfig({ components: r.data.components });
      })
      .catch(() => {});
  }, [selectedClass?._id, selectedClass?.branchId, activeSemesterYearId]);

  useEffect(() => {
    axios
      .get('/settings/public')
      .then((r) => {
        setGradeSubmissionOpen(Boolean(r.data?.grading?.gradeSubmissionOpen));
      })
      .catch(() => {
        setGradeSubmissionOpen(false);
      })
      .finally(() => {
        setSubmissionStatusLoaded(true);
      });
  }, []);



  useEffect(() => {

    const endpoint = user?.role === 'Admin' ? '/assignments' : '/assignments/me';

    axios.get(endpoint).then((r) => {
      const classMap = new Map();
      (r.data || []).forEach((a) => {
        const k = a.class;
        if (!k) return;
        const selectionKey = `${k._id}::${k.subject || 'General'}`;
        if (!classMap.has(selectionKey)) {
          classMap.set(selectionKey, {
            ...k,
            selectionKey,
            sections: [...(k.sections || [])],
            students: [...(k.students || [])],
          });
          return;
        }
        const existing = classMap.get(selectionKey);
        const secIds = new Set((existing.sections || []).map((s) => s._id || s.id));
        (k.sections || []).forEach((s) => {
          const sid = s._id || s.id;
          if (sid && !secIds.has(sid)) {
            secIds.add(sid);
            existing.sections.push(s);
          }
        });
        const stuIds = new Set((existing.students || []).map((s) => s._id || s.id));
        (k.students || []).forEach((s) => {
          const stid = s._id || s.id;
          if (stid && !stuIds.has(stid)) {
            stuIds.add(stid);
            existing.students.push(s);
          }
        });
      });
      const list = Array.from(classMap.values());

      setClasses(list);

      if (list.length) setSelectedClassId((c) => c || list[0].selectionKey);

    }).catch((e) => {

      setError(true);

      toast.error(e.response?.data?.message || 'Failed to load classes');

    });

  }, [user]);



  const fetchGradesForClass = async (
    targetClass = selectedClass,
    signal = { active: true },
    { preserveOnError = false } = {},
  ) => {
    if (!targetClass) { setRows([]); return; }
    const query = new URLSearchParams();
    if (activeSemester?.id) query.set('semesterId', activeSemester.id);
    if (activeSemesterYearId) query.set('academicYearId', activeSemesterYearId);
    const semParam = query.toString() ? `?${query.toString()}` : '';
    const subjectName = String(targetClass.subject || '').trim();
    try {
      const r = await axios.get(
        `/classroom/grades/${targetClass._id}/${encodeURIComponent(subjectName)}${semParam}`,
        { headers: { 'x-no-cache': '1' } },
      );
      const map = new Map((r.data || []).map((g) => [g.student?._id || g.student, g]));

      const roster = (targetClass.students || []).map((s) => {
        const gradeEntry = map.get(s._id);
        const savedMarks = gradeEntry?.marks || {};
        const status = gradeEntry?.submissionStatus || 'Draft';

        const displayMarks = {};
        components.forEach((c) => {
          const rawVal = savedMarks[c.field];
          if (rawVal === null || rawVal === undefined || rawVal === '') {
            displayMarks[c.field] = null;
            return;
          }
          const raw = Number(rawVal);
          const weight = Number(c.weight);
          if (Number.isNaN(raw)) {
            displayMarks[c.field] = null;
            return;
          }
          // Raw scores are stored directly (0..weight); only scale if a legacy percentage (> weight) is returned
          displayMarks[c.field] = weight === 0 ? null : (raw > weight ? (raw / 100) * weight : raw);
        });

        return { student: s, marks: { ...emptyMarks, ...displayMarks }, status };
      });

      if (signal.active) setRows(roster);
    } catch (e) {
      toast.error(e.response?.data?.message || 'Failed to load saved grades.');
      if (signal.active && !preserveOnError) {
        setRows((targetClass.students || []).map((s) => ({ student: s, marks: { ...emptyMarks }, status: 'Draft' })));
      }
    }
  };

  useEffect(() => {
    const signal = { active: true };
    fetchGradesForClass(selectedClass, signal);
    return () => { signal.active = false; };
  }, [selectedClass, components, activeSemester?.id, activeSemesterYearId]);



  const handleChange = (sid, field, value) => {

    const component = components.find((c) => c.field === field);

    const maxAllowed = Number(component?.weight || 0);

    // Clear error state when field is emptied
    if (value === '') {
      setMarkErrors((prev) => ({ ...prev, [`${sid}_${field}`]: false }));
      setRows((cur) =>
        cur.map((row) => (row.student._id === sid ? { ...row, marks: { ...row.marks, [field]: null } } : row)),
      );
      return;
    }


    const numValue = Number(value);

    if (Number.isNaN(numValue) || numValue < 0) {
      setRows((cur) =>
        cur.map((row) =>
          row.student._id === sid ? { ...row, marks: { ...row.marks, [field]: 0 } } : row,
        ),
      );
      setMarkErrors((prev) => ({ ...prev, [`${sid}_${field}`]: false }));
      return;
    }

    // If value exceeds max, keep the typed value visible and warn the teacher
    if (numValue > maxAllowed) {
      setRows((cur) =>
        cur.map((row) =>
          row.student._id === sid ? { ...row, marks: { ...row.marks, [field]: numValue } } : row,
        ),
      );
      setMarkErrors((prev) => ({ ...prev, [`${sid}_${field}`]: true }));
      toast.warn(
        `⚠️ ${component.label} mark (${numValue}) exceeds the maximum allowed (${maxAllowed}). Please correct it before saving.`,
        { toastId: `mark-over-${sid}-${field}` }, // prevent duplicate toasts
      );
      return;
    }

    // Valid value — clear any previous error for this cell
    setMarkErrors((prev) => ({ ...prev, [`${sid}_${field}`]: false }));

    setRows((cur) =>
      cur.map((row) =>
        row.student._id === sid
          ? { ...row, marks: { ...row.marks, [field]: numValue } }
          : row,
      ),
    );

  };

  const hasMarkErrors = Object.values(markErrors).some(Boolean);

  const buildGradesPayload = () =>
    rows.map((r) => {
      const marks = {};
      components.forEach((c) => {
        const raw = r.marks[c.field];
        marks[c.field] = (raw === '' || raw === null || raw === undefined) ? null : Number(raw);
      });
      return { student: r.student._id, marks };
    });

  const handleSave = async () => {
    if (!selectedClass || !rows.length) return toast.error('Select a class with students first.');
    if (hasMarkErrors) return toast.error('Some marks exceed the allowed maximum. Please fix the highlighted fields before saving.');
    setSaving(true);

    try {
      const gradesData = buildGradesPayload();

      await axios.post('/classroom/grades', {
        classId: selectedClass._id,
        subject: String(selectedClass.subject || '').trim(),
        gradesData,
        semesterId: activeSemester?.id || undefined,
        academicYearId: activeSemesterYearId,
        publish: false,
      });

      await fetchGradesForClass(selectedClass, { active: true }, { preserveOnError: true });
      toast.success('Grades saved as draft.');
    } catch (e) {
      toast.error(e.response?.data?.message || 'Failed to save grades');
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    if (!selectedClass || !rows.length) return toast.error('Select a class with students first.');
    if (!gradeSubmissionOpen && user?.role !== 'SuperAdmin') {
      return toast.error('Grade submission is currently closed by the Super Admin.');
    }
    if (hasMarkErrors) return toast.error('Some marks exceed the allowed maximum. Please fix the highlighted fields before publishing.');

    const { isConfirmed } = await showConfirmDialog({
      title: 'Publish Grades to Homeroom Teacher?',
      text: `You are about to submit ${rows.length} student grade(s) for ${selectedClass.name} (${selectedClass.subject}). Submitted grades will be locked until recalled.`,
      confirmButtonText: 'Yes, Publish Grades',
    });
    if (!isConfirmed) return;

    setPublishing(true);

    try {
      const gradesData = buildGradesPayload();

      await axios.post('/classroom/grades', {
        classId: selectedClass._id,
        subject: String(selectedClass.subject || '').trim(),
        gradesData,
        semesterId: activeSemester?.id || undefined,
        academicYearId: activeSemesterYearId,
        submitToHomeroom: true,
      });

      await fetchGradesForClass(selectedClass, { active: true }, { preserveOnError: true });
      toast.success('Grades submitted to homeroom teacher for review.');

    } catch (e) {

      toast.error(e.response?.data?.message || 'Failed to publish grades');

    } finally {

      setPublishing(false);

    }

  };

  const hasSubmittedRows = useMemo(
    () => rows.some((r) => r.status === 'SubmittedToHomeroom'),
    [rows],
  );

  const handleRecall = async () => {
    if (!selectedClass || !hasSubmittedRows) return;
    if (!gradeSubmissionOpen && user?.role !== 'SuperAdmin') {
      return toast.error('Grade submission is currently closed by the Super Admin. Recall is unavailable.');
    }

    const { isConfirmed } = await showConfirmDialog({
      title: 'Recall Submitted Grades to Draft?',
      text: `This will reverse the grade publication for ${selectedClass.name} (${selectedClass.subject}) back to Draft so you can edit and republish them.`,
      confirmButtonText: 'Yes, Recall to Draft',
    });
    if (!isConfirmed) return;

    setRecalling(true);
    try {
      const res = await axios.post('/classroom/grades/recall', {
        classId: selectedClass._id,
        subject: String(selectedClass.subject || '').trim(),
        semesterId: activeSemester?.id || undefined,
      });
      await fetchGradesForClass(selectedClass, { active: true }, { preserveOnError: true });
      toast.success(res.data?.message || 'Grades recalled back to Draft for editing.');
    } catch (e) {
      toast.error(e.response?.data?.message || 'Failed to recall grades');
    } finally {
      setRecalling(false);
    }
  };



  // Analytics

  const graded = rows
    .filter((r) => components.some((c) => {
      const v = r.marks?.[c.field];
      return v !== null && v !== undefined && v !== '';
    }))
    .map((r) => calcTotal(r.marks));

  const classAvg = graded.length ? (graded.reduce((a, b) => a + b, 0) / graded.length).toFixed(1) : '0.0';

  const highest = graded.length ? Math.max(...graded).toFixed(0) : 0;

  const lowest = graded.length ? Math.min(...graded).toFixed(0) : 0;



  return (

    <TeacherLayout searchPlaceholder="Search students...">

      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">

        <div>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">Gradebook</h1>
          <p className="text-sm text-slate-500">Grade management and academic assessment entry.</p>
          {activeSemester && (
            <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-violet-50 border border-violet-200 px-3 py-1 text-xs font-bold text-violet-700">
              <div className="h-1.5 w-1.5 rounded-full bg-violet-500"></div>
              {activeSemester.name}{activeSemester.academicYear?.year ? ` · ${activeSemester.academicYear.year}` : ''}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">

          <button onClick={handleSave} disabled={saving || !selectedClass} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40">

            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor"><path d="M17 3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V7l-4-4zm-5 16c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3zm3-10H5V5h10v4z" /></svg>

            {saving ? 'Saving…' : 'Save Draft'}

          </button>

          {hasSubmittedRows && (gradeSubmissionOpen || user?.role === 'SuperAdmin') && (
            <button
              type="button"
              onClick={handleRecall}
              disabled={recalling || !selectedClass}
              className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-800 transition hover:bg-amber-100 disabled:opacity-40"
            >
              {recalling ? 'Recalling…' : 'Recall Submission to Edit'}
            </button>
          )}

          <button
            onClick={handlePublish}
            disabled={publishing || !selectedClass || (!gradeSubmissionOpen && user?.role !== 'SuperAdmin')}
            title={!gradeSubmissionOpen && user?.role !== 'SuperAdmin' ? 'Grade submission is currently closed by the Super Admin' : undefined}
            className="flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-slate-800 disabled:opacity-40"
          >

            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10l3-3 1.4 1.4L12 16.8 7.6 11.4 9 10l3 3V3zM4 19h16v2H4z" transform="rotate(180 12 12)" /></svg>

            {publishing ? 'Publishing…' : 'Publish Grades to Homeroom Teacher'}

          </button>

        </div>

      </div>

      {submissionStatusLoaded && !gradeSubmissionOpen && user?.role !== 'SuperAdmin' && (
        <div className="mb-5 flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 sm:text-sm">
          <span>🔒</span>
          <span>
            Grade submission is currently <strong>closed</strong> by the Super Admin. You can still enter and save drafts, but publishing to the Homeroom Teacher is disabled until the submission window is opened.
          </span>
        </div>
      )}



      <div className="mb-5 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="grid grid-cols-1 gap-3 lg:flex lg:flex-wrap lg:items-end lg:gap-4">
          <div className={`grid gap-3 ${availableSections.length > 0 ? 'grid-cols-2' : 'grid-cols-1'} lg:flex lg:items-end lg:gap-4`}>
            <div className="min-w-0 lg:min-w-[220px]">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">Class</label>
              <select
                value={selectedClassId}
                onChange={(e) => { setSelectedClassId(e.target.value); setSelectedSectionId('all'); setCurrentPage(1); }}
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700 outline-none focus:border-slate-400 focus:bg-white"
              >
                <option value="">Select class</option>
                {classes.map((k) => <option key={k.selectionKey || k._id} value={k.selectionKey || k._id}>{k.name} {k.stream ? `(${k.stream})` : ''} · {k.subject}</option>)}
              </select>
            </div>

            {availableSections.length > 0 && (
              <div className="min-w-0 lg:min-w-[150px]">
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">Section</label>
                <select
                  value={selectedSectionId}
                  onChange={(e) => { setSelectedSectionId(e.target.value); setCurrentPage(1); }}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700 outline-none focus:border-slate-400 focus:bg-white"
                >
                  <option value="all">All Sections</option>
                  {availableSections.map((sec) => (
                    <option key={sec._id || sec.id} value={sec._id || sec.id}>{sec.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">Weights</label>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {components.map((c) => (
                <span key={c.field} className="inline-flex items-center rounded-md border border-slate-200/80 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-600">
                  {c.label} <span className="ml-1 font-bold text-slate-800">{c.weight}%</span>
                </span>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 lg:ml-auto lg:block lg:border-t-0 lg:pt-0 lg:text-right">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Total / Graded</div>
            <div className="text-base font-black tabular-nums text-slate-900 sm:text-lg">{rows.length} / {graded.length}</div>
          </div>
        </div>
      </div>



      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.7fr_1fr]">

        {/* Score entry */}

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">

          <div className="overflow-x-auto">

            <table className="w-full text-left text-sm">

              <thead>

                <tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400">

                  <th className="rounded-l-lg px-3 py-3 font-semibold">Student</th>

                  {components.map((c) => <th key={c.field} className="px-3 py-3 text-center font-semibold">{c.label} ({c.weight}%)</th>)}

                  <th className="px-3 py-3 text-center font-semibold">Total (out of 100)</th>

                </tr>

              </thead>

              <tbody className="divide-y divide-slate-100">

                {error ? (

                  <tr><td colSpan={components.length + 2} className="py-10 text-center text-sm font-semibold text-rose-500">Failed to load gradebook data.</td></tr>

                ) : displayRows.length === 0 ? (

                  <tr><td colSpan={components.length + 2} className="py-10 text-center text-slate-400">{rows.length === 0 ? 'Select a class to load its roster.' : 'No students in this section.'}</td></tr>

                ) : (

                  paginatedRows.map((row) => {

                    const total = calcTotal(row.marks);

                    return (

                      <tr key={row.student._id} className="text-slate-700">

                        <td className="px-3 py-3">

                          <div className="font-semibold text-slate-900">{row.student.user?.name || row.student.studentId}</div>

                          <div className="flex flex-wrap items-center gap-2 mt-0.5">
                            <span className="text-xs text-slate-400">{row.student.studentId}</span>
                            {row.status && row.status !== 'Draft' && (
                              <span className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[9px] font-bold ring-1 ring-inset ${
                                row.status === 'SubmittedToHomeroom'
                                  ? 'bg-amber-50 text-amber-800 ring-amber-600/20'
                                  : 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
                              }`}>
                                {row.status === 'SubmittedToHomeroom' ? 'Submitted' : 'Approved'}
                              </span>
                            )}
                          </div>

                        </td>

                        {components.map((c) => {
                          const isOverLimit = !!markErrors[`${row.student._id}_${c.field}`];
                          const isLocked = row.status === 'SubmittedToHomeroom' || row.status === 'ApprovedByHomeroom';
                          return (

                            <td key={c.field} className="px-3 py-3 text-center">

                              <input

                                type="number" min="0"

                                value={row.marks[c.field] === null || row.marks[c.field] === undefined ? '' : row.marks[c.field]}

                                placeholder="-"

                                onChange={(e) => handleChange(row.student._id, c.field, e.target.value)}
                                disabled={isLocked}

                                className={`w-16 rounded-lg border p-1.5 text-center outline-none transition-colors ${isOverLimit
                                  ? 'border-red-400 bg-red-50 text-red-700 focus:border-red-500 focus:bg-red-50'
                                  : isLocked
                                  ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                                  : 'border-slate-200 bg-slate-50 focus:border-slate-400 focus:bg-white'
                                  }`}

                              />

                              <div className={`text-[10px] ${isOverLimit ? 'text-red-400 font-semibold' : 'text-slate-400'}`}>
                                / {c.weight}{isOverLimit && ' ⚠️'}
                              </div>

                            </td>

                          );
                        })}

                        <td className="px-3 py-3 text-center font-bold text-slate-900">{total.toFixed(2)}/100</td>

                      </tr>

                    );

                  })

                )}

              </tbody>

            </table>

          </div>

          {displayRows.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs text-slate-500">
              <div className="flex items-center gap-2">
                <span>
                  Showing <strong className="text-slate-700">{startIndex + 1}</strong>–
                  <strong className="text-slate-700">{Math.min(startIndex + pageSize, displayRows.length)}</strong> of{' '}
                  <strong className="text-slate-700">{displayRows.length}</strong> students
                </span>
                <select
                  aria-label="Students per page"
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

        </div>



        {/* Analytics */}

        <aside className="space-y-4">

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">

            <h3 className="text-lg font-bold text-slate-900">Analytics</h3>

            <div className="mt-4 rounded-xl bg-slate-50 p-4">

              <div className="text-xs font-semibold uppercase text-slate-400">Class Average</div>

              <div className="text-3xl font-black text-slate-900">{classAvg}%</div>

            </div>

            <div className="mt-4 space-y-3 text-sm">

              <div className="flex items-center justify-between"><span className="font-semibold text-slate-600">Highest Score</span><span className="font-bold text-slate-900">{highest}%</span></div>

              <div className="flex items-center justify-between"><span className="font-semibold text-slate-600">Lowest Score</span><span className="font-bold text-slate-900">{lowest}%</span></div>

            </div>

          </div>



          {/* Grade range removed per request */}



          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">

            <strong>Save Draft:</strong> Saves grades for later editing (not visible to students/parents).<br />

            <strong>Submit to Homeroom:</strong> Sends grades to homeroom teacher for review and approval.

          </div>

        </aside>

      </div>

    </TeacherLayout>

  );

}

