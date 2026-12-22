import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import axios from "../../api/axios";
import AdminLayout from "../../components/AdminLayout";

const money = (n) =>
  `ETB ${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n || 0))}`;
const pct = (n) => `${Number(n || 0)}%`;
const plain = (n) => (n === null || n === undefined || n === "" ? "\u2014" : n);

const REPORTS = {
  academic: {
    title: "Academic Report",
    subtitle: "Grade performance and top performers across the school.",
    summary: [
      { key: "totalEntries", label: "Graded Entries", icon: "pencil" },
      { key: "overallAverage", label: "Overall Average", format: pct, icon: "chart" },
      { key: "subjectsAssessed", label: "Subjects Assessed", icon: "book" },
      { key: "passRate", label: "Pass Rate", format: pct, icon: "check" },
    ],
    tables: [],
    custom: "gradePerformance",
  },
  attendance: {
    title: "Attendance Report",
    subtitle: "School-wide attendance and tardiness statistics.",
    summary: [
      { key: "totalSessions", label: "Sessions", icon: "calendar" },
      { key: "totalRecords", label: "Records", icon: "list" },
      { key: "attendanceRate", label: "Attendance Rate", format: pct, icon: "check" },
      { key: "absenteeismRate", label: "Absenteeism", format: pct, icon: "x" },
      { key: "tardinessRate", label: "Tardiness", format: pct, icon: "clock" },
    ],
    tables: [
      {
        title: "Breakdown by Class",
        dataKey: "byClass",
        columns: [
          { key: "className", label: "Class" },
          { key: "subject", label: "Subject" },
          { key: "sessions", label: "Sessions" },
          { key: "present", label: "Present" },
          { key: "absent", label: "Absent" },
          { key: "late", label: "Late" },
          { key: "attendanceRate", label: "Rate", format: pct, bar: true },
          { key: "tardinessRate", label: "Tardiness", format: pct },
        ],
      },
    ],
  },
  enrollment: {
    title: "Enrollment Report",
    subtitle: "Demographics and new student statistics.",
    summary: [
      { key: "totalStudents", label: "Total Students", icon: "users" },
      { key: "gradeLevels", label: "Grade Levels", icon: "school" },
      { key: "newLast30Days", label: "New (30 days)", icon: "new" },
      { key: "enrollmentsThisYear", label: "This Year", icon: "calendar" },
      { key: "activeYear", label: "Active Year", icon: "star" },
    ],
    tables: [
      {
        title: "By Grade",
        dataKey: "byGrade",
        columns: [
          { key: "grade", label: "Grade" },
          { key: "count", label: "Students" },
          { key: "percentage", label: "Share", format: pct, bar: true },
        ],
      },
      {
        title: "By Gender",
        dataKey: "byGender",
        columns: [
          { key: "gender", label: "Gender" },
          { key: "count", label: "Students" },
          { key: "percentage", label: "Share", format: pct, bar: true },
        ],
      },
    ],
  },
  financial: {
    title: "Financial Summary",
    subtitle: "High-level view of fee collections (read-only).",
    summary: [
      { key: "totalBilled", label: "Total Billed", format: money, icon: "receipt" },
      { key: "totalCollected", label: "Collected", format: money, icon: "money" },
      { key: "totalPending", label: "Pending", format: money, icon: "pending" },
      { key: "collectionRate", label: "Collection Rate", format: pct, icon: "chart" },
      { key: "invoices", label: "Invoices", icon: "list" },
    ],
    tables: [
      {
        title: "By Month",
        dataKey: "byMonth",
        columns: [
          { key: "month", label: "Month" },
          { key: "billed", label: "Billed", format: money },
          { key: "collected", label: "Collected", format: money },
          { key: "pending", label: "Pending", format: money },
        ],
      },
      {
        title: "By Grade",
        dataKey: "byGrade",
        columns: [
          { key: "grade", label: "Grade" },
          { key: "billed", label: "Billed", format: money },
          { key: "collected", label: "Collected", format: money },
          { key: "pending", label: "Pending", format: money },
          { key: "collectionRate", label: "Rate", format: pct, bar: true },
        ],
      },
    ],
  },
};

const SummaryCard = ({ label, value }) => (
  <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm flex flex-col gap-1 min-w-0">
    <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400 truncate">{label}</div>
    <div className="text-lg sm:text-xl font-black text-gray-900 break-words leading-tight mt-1">{value}</div>
  </div>
);

const BarCell = ({ value, rawValue }) => {
  const numericSource = rawValue !== undefined && rawValue !== null ? rawValue : String(value || '').replace('%', '');
  const num = Math.min(Math.max(Number(numericSource) || 0, 0), 100);
  const color = num >= 80 ? "bg-emerald-500" : num >= 60 ? "bg-amber-500" : "bg-red-500";
  return (
    <div className="flex items-center gap-2">
      <div className="w-14 bg-gray-100 rounded-full h-1.5 shrink-0">
        <div className={`h-1.5 rounded-full ${color}`} style={{ width: `${num}%` }} />
      </div>
      <span className="font-bold text-sm">{value}</span>
    </div>
  );
};

const STATUS_BADGE = {
  Present: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Absent: "bg-rose-50 text-rose-700 border-rose-200",
  Late: "bg-amber-50 text-amber-700 border-amber-200",
};

const formatDate = (value) => {
  if (!value) return "\u2014";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "\u2014";
  return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
};

const formatMonthLabel = (monthKey) => {
  const match = /^(\d{4})-(\d{2})$/.exec(String(monthKey || ""));
  if (!match) return monthKey || "\u2014";
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", timeZone: "UTC" });
};

const SESSIONS_PER_PAGE = 5;
const RECORDS_PER_PAGE = 50;

export default function ReportView() {
  const { type } = useParams();
  const navigate = useNavigate();
  const config = REPORTS[type];

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Attendance class drill-down drawer state
  const [selectedClassRow, setSelectedClassRow] = useState(null);
  const [classDetails, setClassDetails] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [sectionFilter, setSectionFilter] = useState("All");
  const [studentSearch, setStudentSearch] = useState("");
  const [selectedMonth, setSelectedMonth] = useState("latest");
  const [sessionPage, setSessionPage] = useState(1);
  const [expandedSessionId, setExpandedSessionId] = useState(undefined);
  const [recordPages, setRecordPages] = useState({});

  const loadData = () => {
    if (!config) { setLoading(false); return; }
    setLoading(true);
    setError("");
    axios
      .get(`/reports/${type}`)
      .then((res) => setData(res.data))
      .catch((err) => setError(err.response?.data?.message || "Failed to load report."))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    setSelectedClassRow(null);
    setClassDetails(null);
    loadData();
  }, [type]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchClassDetails = (row, month = "latest") => {
    if (!row?.classId) return;
    setDetailsError("");
    setSessionPage(1);
    setExpandedSessionId(undefined);
    setRecordPages({});
    setLoadingDetails(true);
    axios
      .get(`/reports/attendance/${row.classId}`, { params: { month } })
      .then((res) => {
        setClassDetails(res.data);
        if (res.data?.selectedMonth) {
          setSelectedMonth(res.data.selectedMonth);
        } else if (month !== "latest") {
          setSelectedMonth(month);
        }
      })
      .catch((err) => setDetailsError(err.response?.data?.message || "Failed to load class attendance details."))
      .finally(() => setLoadingDetails(false));
  };

  const loadClassDetails = (row) => {
    if (!row?.classId) return;
    setSelectedClassRow(row);
    setClassDetails(null);
    setStatusFilter("All");
    setSectionFilter("All");
    setStudentSearch("");
    setSelectedMonth("latest");
    fetchClassDetails(row, "latest");
  };

  const handleMonthChange = (nextMonth) => {
    if (!selectedClassRow || !nextMonth || nextMonth === selectedMonth) return;
    setSelectedMonth(nextMonth);
    fetchClassDetails(selectedClassRow, nextMonth);
  };

  const closeClassDetails = () => {
    setSelectedClassRow(null);
    setClassDetails(null);
    setDetailsError("");
  };

  useEffect(() => {
    if (!selectedClassRow) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") closeClassDetails();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedClassRow]);

  const handleDownloadClassCSV = () => {
    if (!classDetails) return;
    const cls = classDetails.class || {};
    const lines = [];
    lines.push(`Attendance Details - ${cls.name || ""} (${cls.subject || ""})`);
    lines.push(`Generated,${new Date().toLocaleString()}`);
    lines.push("");
    const hasSections = Boolean(classDetails.hasSections);
    lines.push(hasSections ? "Date,Recorded By,Student ID,Student Name,Grade,Section,Status" : "Date,Recorded By,Student ID,Student Name,Grade,Status");
    (classDetails.sessions || []).forEach((session) => {
      const dateLabel = formatDate(session.date);
      (session.records || []).forEach((rec) => {
        const cols = hasSections
          ? [dateLabel, session.recordedByName, rec.studentCode, rec.studentName, rec.grade, rec.sectionName || "Unassigned", rec.status]
          : [dateLabel, session.recordedByName, rec.studentCode, rec.studentName, rec.grade, rec.status];
        lines.push(
          cols
            .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
            .join(",")
        );
      });
    });
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `attendance-${(cls.name || "class").toLowerCase().replace(/\s+/g, "-")}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Class attendance exported as CSV.");
  };

  const handleDownloadCSV = () => {
    if (!data) return;
    const lines = [];
    lines.push(config.title);
    lines.push(`Generated,${new Date().toLocaleString()}`);
    lines.push("");
    lines.push("Summary");
    config.summary.forEach((s) => {
      const raw = data.summary?.[s.key];
      lines.push(`${s.label},${s.format ? s.format(raw) : plain(raw)}`);
    });
    lines.push("");
    config.tables.forEach((table) => {
      const rows = data[table.dataKey] || [];
      lines.push(table.title);
      lines.push(table.columns.map((c) => c.label).join(","));
      rows.forEach((row) => {
        lines.push(
          table.columns
            .map((c) => {
              const val = c.format ? c.format(row[c.key]) : plain(row[c.key]);
              return `"${String(val).replace(/"/g, '""')}"`;
            })
            .join(",")
        );
      });
      lines.push("");
    });
    if (config.custom === "gradePerformance") {
      (data.gradePerformance || []).forEach(({ gradeLevel, topStudents }) => {
        lines.push(`Grade Performance - ${gradeLevel}`);
        lines.push("Rank,Student,Average Score,Entries");
        topStudents.forEach((s, i) => {
          lines.push(`"${i + 1}","${s.name}","${pct(s.averageScore)}","${s.entries}"`);
        });
        lines.push("");
      });
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${type}-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Report exported as CSV.");
  };

  if (!config) {
    return (
      <AdminLayout pageTitle="Report">
        <div className="rounded-xl border border-dashed border-gray-300 bg-white py-12 text-center text-gray-500">
          <p className="font-semibold">Unknown report type.</p>
          <button
            onClick={() => navigate("/admin/academic-reports")}
            className="mt-4 rounded-lg bg-black px-5 py-2.5 text-sm font-semibold text-white hover:bg-gray-900"
          >
            Back to Reports
          </button>
        </div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout
      pageTitle={config.title}
      headerAction={
        <button
          onClick={handleDownloadCSV}
          disabled={!data}
          className="flex items-center gap-2 flex-nowrap whitespace-nowrap shrink-0 rounded-lg bg-black px-4 py-2 text-sm font-bold text-white transition hover:bg-gray-800 disabled:opacity-50"
        >
          <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
          </svg>
          Download CSV
        </button>
      }
    >
      {/* Back + Title */}
      <div className="mb-6">
        <button
          onClick={() => navigate("/admin/academic-reports")}
          className="mb-2 flex items-center gap-1 text-sm font-semibold text-gray-500 hover:text-black transition"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
          </svg>
          Back to Reporting Module
        </button>
        <h2 className="text-xl sm:text-2xl font-bold text-gray-900">{config.title}</h2>
        <p className="mt-1 text-sm text-gray-500">{config.subtitle}</p>
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm animate-pulse">
                <div className="h-3 w-16 bg-gray-200 rounded mb-3" />
                <div className="h-7 w-20 bg-gray-200 rounded" />
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-gray-200 bg-white p-6 animate-pulse">
            <div className="h-4 w-32 bg-gray-200 rounded mb-4" />
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-8 bg-gray-100 rounded mb-2" />
            ))}
          </div>
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 py-12 text-center">
          <p className="font-semibold text-red-600">{error}</p>
          <button
            onClick={loadData}
            className="mt-4 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-100 transition"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          {/* Summary Cards */}
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {config.summary.map((s) => {
              const raw = data?.summary?.[s.key];
              return (
                <SummaryCard key={s.key} label={s.label} value={s.format ? s.format(raw) : plain(raw)} />
              );
            })}
          </div>

          {/* Data Tables */}
          {config.tables.map((table) => {
            const rows = data[table.dataKey] || [];
            return (
              <div key={table.dataKey} className="mb-6 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
                <div className="border-b border-gray-100 bg-gray-50 px-4 sm:px-6 py-4 flex items-center justify-between">
                  <h3 className="text-base font-bold text-gray-900">{table.title}</h3>
                  <span className="text-xs font-semibold text-gray-400">{rows.length} row{rows.length !== 1 ? "s" : ""}</span>
                </div>
                {rows.length === 0 ? (
                  <div className="px-6 py-10 text-center text-sm text-gray-500">No data available yet.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm whitespace-nowrap">
                      <thead className="border-b border-gray-200 bg-gray-50">
                        <tr>
                          {table.columns.map((c) => (
                            <th key={c.key} className="px-4 sm:px-6 py-3 text-xs font-bold uppercase tracking-wider text-gray-500">
                              {c.label}
                            </th>
                          ))}
                          {type === "attendance" && (
                            <th className="px-4 sm:px-6 py-3 text-right text-xs font-bold uppercase tracking-wider text-gray-500">
                              Details
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
                        {rows.map((row, i) => {
                          const isDrillable = type === "attendance" && Boolean(row.classId);
                          return (
                            <tr
                              key={row.classId || i}
                              onClick={isDrillable ? () => loadClassDetails(row) : undefined}
                              onKeyDown={
                                isDrillable
                                  ? (e) => {
                                      if (e.key === "Enter" || e.key === " ") {
                                        e.preventDefault();
                                        loadClassDetails(row);
                                      }
                                    }
                                  : undefined
                              }
                              tabIndex={isDrillable ? 0 : undefined}
                              role={isDrillable ? "button" : undefined}
                              className={`transition ${
                                isDrillable
                                  ? "cursor-pointer hover:bg-indigo-50/50 focus:bg-indigo-50/60 focus:outline-none"
                                  : "hover:bg-gray-50"
                              }`}
                            >
                              {table.columns.map((c) => (
                                <td key={c.key} className="px-4 sm:px-6 py-3 text-sm">
                                  {c.bar ? (
                                    <BarCell value={c.format ? c.format(row[c.key]) : plain(row[c.key])} rawValue={row[c.key]} />
                                  ) : (
                                    c.format ? c.format(row[c.key]) : plain(row[c.key])
                                  )}
                                </td>
                              ))}
                              {type === "attendance" && (
                                <td className="px-4 sm:px-6 py-3 text-right text-xs font-bold text-indigo-600">
                                  {row.classId ? "View Details →" : "—"}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}

          {/* Grade Performance (Academic Report only) */}
          {config.custom === "gradePerformance" &&
            (() => {
              const gradePerformance = data.gradePerformance || [];
              return (
                <>
                  <div className="mb-4">
                    <h3 className="text-lg font-bold text-gray-900">Grade Performance</h3>
                    <p className="text-sm text-gray-500">Top 5 students per grade level based on recorded marks.</p>
                  </div>
                  {gradePerformance.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-gray-300 bg-white py-12 text-center text-gray-500 text-sm">
                      No grade performance data yet — marks have not been recorded.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                      {gradePerformance.map(({ gradeLevel, topStudents }) => (
                        <div key={gradeLevel} className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
                          <div className="border-b border-gray-100 bg-gray-50 px-4 sm:px-6 py-3">
                            <h4 className="text-sm font-bold text-gray-900">{gradeLevel}</h4>
                            <p className="text-xs text-gray-500">
                              Top {topStudents.length} performer{topStudents.length !== 1 ? "s" : ""}
                            </p>
                          </div>
                          <div className="divide-y divide-gray-100">
                            {topStudents.map((student, idx) => (
                              <div key={idx} className="flex items-center gap-3 px-4 sm:px-6 py-3">
                                <span
                                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold
                                  ${idx === 0 ? "bg-yellow-100 text-yellow-700" : idx === 1 ? "bg-gray-200 text-gray-600" : idx === 2 ? "bg-orange-100 text-orange-600" : "bg-gray-100 text-gray-500"}`}
                                >
                                  {idx + 1}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-semibold text-gray-900">{student.name}</p>
                                  <p className="text-xs text-gray-500">
                                    {student.entries} subject{student.entries !== 1 ? "s" : ""}
                                  </p>
                                </div>
                                <span
                                  className={`shrink-0 rounded-lg px-2 py-0.5 text-xs font-bold
                                  ${student.averageScore >= 90 ? "bg-green-100 text-green-700" : student.averageScore >= 75 ? "bg-blue-100 text-blue-700" : student.averageScore >= 60 ? "bg-yellow-100 text-yellow-700" : "bg-red-100 text-red-700"}`}
                                >
                                  {pct(student.averageScore)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
        </>
      )}

      {/* Attendance Class Drill-Down Drawer */}
      {selectedClassRow && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
          onClick={closeClassDetails}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Attendance details for ${selectedClassRow.className}`}
            className="relative flex h-full w-full max-w-3xl flex-col bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-6 py-5">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                  Class Attendance Details
                </p>
                <h3 className="text-xl font-black text-gray-900 truncate mt-0.5">
                  {classDetails?.class?.name || selectedClassRow.className}
                  {(classDetails?.class?.subject || selectedClassRow.subject) && (
                    <span className="ml-2 text-sm font-semibold text-gray-500">
                      • {classDetails?.class?.subject || selectedClassRow.subject}
                    </span>
                  )}
                </h3>
                {classDetails?.class?.branchName && (
                  <p className="text-xs text-gray-500 mt-0.5">Branch: {classDetails.class.branchName}</p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadClassCSV}
                  disabled={!classDetails}
                  className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs font-bold text-gray-700 hover:bg-gray-100 transition disabled:opacity-40"
                >
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={closeClassDetails}
                  aria-label="Close details"
                  className="rounded-lg border border-gray-200 p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition"
                >
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {loadingDetails ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[1, 2, 3, 4].map((i) => (
                      <div key={i} className="h-16 rounded-xl bg-gray-100 animate-pulse" />
                    ))}
                  </div>
                  <div className="h-48 rounded-xl bg-gray-100 animate-pulse" />
                </div>
              ) : detailsError ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center">
                  <p className="text-sm font-semibold text-red-700">{detailsError}</p>
                  <button
                    type="button"
                    onClick={() => loadClassDetails(selectedClassRow)}
                    className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 transition"
                  >
                    Retry
                  </button>
                </div>
              ) : classDetails ? (
                <>
                  {/* Class Summary */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <SummaryCard label="Sessions" value={classDetails.summary?.totalSessions ?? 0} />
                    <SummaryCard label="Present" value={classDetails.summary?.present ?? 0} />
                    <SummaryCard label="Absent" value={classDetails.summary?.absent ?? 0} />
                    <SummaryCard label="Late" value={classDetails.summary?.late ?? 0} />
                    <SummaryCard label="Rate" value={pct(classDetails.summary?.attendanceRate)} />
                  </div>

                  {/* Month Pagination */}
                  {Array.isArray(classDetails.availableMonths) && classDetails.availableMonths.length > 0 && (() => {
                    const months = classDetails.availableMonths;
                    const activeMonth = classDetails.selectedMonth || selectedMonth;
                    const currentMonthIdx = months.indexOf(activeMonth);
                    const hasOlderMonth = currentMonthIdx >= 0 && currentMonthIdx < months.length - 1;
                    const hasNewerMonth = currentMonthIdx > 0;
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-gray-50 px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                            Month:
                          </span>
                          <select
                            aria-label="Select attendance month"
                            value={activeMonth}
                            onChange={(e) => handleMonthChange(e.target.value)}
                            className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-gray-800 outline-none focus:border-indigo-500"
                          >
                            {months.map((m) => (
                              <option key={m} value={m}>
                                {formatMonthLabel(m)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => hasOlderMonth && handleMonthChange(months[currentMonthIdx + 1])}
                            disabled={!hasOlderMonth}
                            className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-100 transition disabled:opacity-40"
                          >
                            Previous Month
                          </button>
                          <button
                            type="button"
                            onClick={() => hasNewerMonth && handleMonthChange(months[currentMonthIdx - 1])}
                            disabled={!hasNewerMonth}
                            className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-100 transition disabled:opacity-40"
                          >
                            Next Month
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Section Breakdown (when sections exist) */}
                  {classDetails.hasSections && (classDetails.sections || []).length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                        By Section
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => { setSectionFilter("All"); setSessionPage(1); setRecordPages({}); }}
                          className={`rounded-xl px-3 py-1.5 text-xs font-bold border transition ${
                            sectionFilter === "All"
                              ? "bg-indigo-600 text-white border-indigo-600"
                              : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
                          }`}
                        >
                          All Sections
                        </button>
                        {classDetails.sections.map((sec) => (
                          <button
                            key={sec.id}
                            type="button"
                            onClick={() => { setSectionFilter(sec.name); setSessionPage(1); setRecordPages({}); }}
                            className={`rounded-xl px-3 py-1.5 text-xs font-bold border transition ${
                              sectionFilter === sec.name
                                ? "bg-indigo-600 text-white border-indigo-600"
                                : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
                            }`}
                          >
                            {sec.name}
                            <span className={`ml-1.5 ${sectionFilter === sec.name ? "text-indigo-100" : "text-gray-400"}`}>
                              ({pct(sec.attendanceRate)})
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Filters */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-1.5">
                      {["All", "Absent", "Late", "Present"].map((status) => (
                        <button
                          key={status}
                          type="button"
                          onClick={() => { setStatusFilter(status); setSessionPage(1); setRecordPages({}); }}
                          className={`rounded-full px-3 py-1 text-xs font-bold border transition ${
                            statusFilter === status
                              ? "bg-gray-900 text-white border-gray-900"
                              : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
                          }`}
                        >
                          {status}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(e) => { setStudentSearch(e.target.value); setSessionPage(1); setRecordPages({}); }}
                      placeholder="Search student name or ID…"
                      className="w-full sm:w-64 rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2 text-xs text-gray-900 outline-none focus:border-gray-400 focus:bg-white"
                    />
                  </div>

                  {/* Sessions List */}
                  {(classDetails.sessions || []).length === 0 ? (
                    <div className="rounded-xl border border-dashed border-gray-300 py-12 text-center text-sm text-gray-500">
                      No attendance sessions recorded for this class.
                    </div>
                  ) : (() => {
                    const allSessions = classDetails.sessions || [];
                    const totalSessionPages = Math.max(1, Math.ceil(allSessions.length / SESSIONS_PER_PAGE));
                    const safeSessionPage = Math.min(sessionPage, totalSessionPages);
                    const sessionStart = (safeSessionPage - 1) * SESSIONS_PER_PAGE;
                    const visibleSessions = allSessions.slice(sessionStart, sessionStart + SESSIONS_PER_PAGE);
                    const activeExpandedSessionId =
                      expandedSessionId === null
                        ? null
                        : expandedSessionId && visibleSessions.some((s) => s.id === expandedSessionId)
                        ? expandedSessionId
                        : visibleSessions[0]?.id || null;

                    return (
                      <div className="space-y-3">
                        {visibleSessions.map((session) => {
                          const isExpanded = session.id === activeExpandedSessionId;
                          const query = studentSearch.trim().toLowerCase();
                          const filteredRecords = (session.records || []).filter((rec) => {
                            const matchesStatus = statusFilter === "All" || rec.status === statusFilter;
                            const matchesSection =
                              !classDetails.hasSections ||
                              sectionFilter === "All" ||
                              (rec.sectionName || "Unassigned") === sectionFilter;
                            const matchesQuery =
                              !query ||
                              rec.studentName.toLowerCase().includes(query) ||
                              String(rec.studentCode || "").toLowerCase().includes(query);
                            return matchesStatus && matchesSection && matchesQuery;
                          });

                          const totalRecordPages = Math.max(1, Math.ceil(filteredRecords.length / RECORDS_PER_PAGE));
                          const currentRecordPage = Math.min(recordPages[session.id] || 1, totalRecordPages);
                          const recordStart = (currentRecordPage - 1) * RECORDS_PER_PAGE;
                          const paginatedRecords = filteredRecords.slice(recordStart, recordStart + RECORDS_PER_PAGE);

                          return (
                            <div key={session.id} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => setExpandedSessionId(isExpanded ? null : session.id)}
                                className={`flex w-full flex-wrap items-center justify-between gap-2 bg-gray-50 px-4 py-3 text-left transition hover:bg-gray-100/80 ${
                                  isExpanded ? "border-b border-gray-100" : ""
                                }`}
                              >
                                <div>
                                  <p className="text-sm font-bold text-gray-900">{formatDate(session.date)}</p>
                                  <p className="text-xs text-gray-500">
                                    Recorded by {session.recordedByName}
                                  </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-700 border border-emerald-200">
                                    {session.present} Present
                                  </span>
                                  <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-rose-700 border border-rose-200">
                                    {session.absent} Absent
                                  </span>
                                  <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-700 border border-amber-200">
                                    {session.late} Late
                                  </span>
                                  <span className="text-gray-700 ml-1">{pct(session.attendanceRate)}</span>
                                  <svg
                                    className={`h-4 w-4 text-gray-400 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                  >
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                                  </svg>
                                </div>
                              </button>

                              {isExpanded && (filteredRecords.length === 0 ? (
                                <div className="px-4 py-6 text-center text-xs text-gray-400">
                                  No matching student records in this session.
                                </div>
                              ) : (
                                <>
                                  <div className="overflow-x-auto">
                                    <table className="w-full text-left text-xs">
                                      <thead className="border-b border-gray-100 bg-white text-[11px] font-bold uppercase tracking-wider text-gray-400">
                                        <tr>
                                          <th className="px-4 py-2.5">Student ID</th>
                                          <th className="px-4 py-2.5">Student Name</th>
                                          <th className="px-4 py-2.5">Grade</th>
                                          {classDetails.hasSections && (
                                            <th className="px-4 py-2.5">Section</th>
                                          )}
                                          <th className="px-4 py-2.5 text-right">Status</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-gray-100">
                                        {paginatedRecords.map((rec) => (
                                          <tr key={rec.id} className="hover:bg-gray-50/70">
                                            <td className="px-4 py-2.5 font-mono text-gray-500">{rec.studentCode}</td>
                                            <td className="px-4 py-2.5 font-semibold text-gray-900">{rec.studentName}</td>
                                            <td className="px-4 py-2.5 text-gray-600">{rec.grade}</td>
                                            {classDetails.hasSections && (
                                              <td className="px-4 py-2.5">
                                                <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                                  {rec.sectionName || "Unassigned"}
                                                </span>
                                              </td>
                                            )}
                                            <td className="px-4 py-2.5 text-right">
                                              <span
                                                className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                                                  STATUS_BADGE[rec.status] || "bg-gray-100 text-gray-700 border-gray-200"
                                                }`}
                                              >
                                                {rec.status}
                                              </span>
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>

                                  {filteredRecords.length > RECORDS_PER_PAGE && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 bg-gray-50 px-4 py-2.5 text-xs text-gray-500">
                                      <span>
                                        Showing <strong className="text-gray-700">{recordStart + 1}</strong>–
                                        <strong className="text-gray-700">{Math.min(recordStart + RECORDS_PER_PAGE, filteredRecords.length)}</strong> of{" "}
                                        <strong className="text-gray-700">{filteredRecords.length}</strong> records
                                      </span>
                                      <div className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => setRecordPages((prev) => ({ ...prev, [session.id]: Math.max(1, currentRecordPage - 1) }))}
                                          disabled={currentRecordPage <= 1}
                                          className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 font-semibold text-gray-600 hover:bg-gray-100 disabled:opacity-40"
                                        >
                                          Previous
                                        </button>
                                        <span className="px-1.5 font-semibold text-gray-700">
                                          Page {currentRecordPage} of {totalRecordPages}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => setRecordPages((prev) => ({ ...prev, [session.id]: Math.min(totalRecordPages, currentRecordPage + 1) }))}
                                          disabled={currentRecordPage >= totalRecordPages}
                                          className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 font-semibold text-gray-600 hover:bg-gray-100 disabled:opacity-40"
                                        >
                                          Next
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </>
                              ))}
                            </div>
                          );
                        })}

                        {allSessions.length > SESSIONS_PER_PAGE && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-gray-50 px-4 py-2.5 text-xs text-gray-500">
                            <span>
                              Showing sessions <strong className="text-gray-700">{sessionStart + 1}</strong>–
                              <strong className="text-gray-700">{Math.min(sessionStart + SESSIONS_PER_PAGE, allSessions.length)}</strong> of{" "}
                              <strong className="text-gray-700">{allSessions.length}</strong>
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => { setSessionPage((p) => Math.max(1, p - 1)); setExpandedSessionId(undefined); }}
                                disabled={safeSessionPage <= 1}
                                className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 font-semibold text-gray-600 hover:bg-gray-100 disabled:opacity-40"
                              >
                                Previous
                              </button>
                              <span className="px-1.5 font-semibold text-gray-700">
                                Page {safeSessionPage} of {totalSessionPages}
                              </span>
                              <button
                                type="button"
                                onClick={() => { setSessionPage((p) => Math.min(totalSessionPages, p + 1)); setExpandedSessionId(undefined); }}
                                disabled={safeSessionPage >= totalSessionPages}
                                className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 font-semibold text-gray-600 hover:bg-gray-100 disabled:opacity-40"
                              >
                                Next
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
