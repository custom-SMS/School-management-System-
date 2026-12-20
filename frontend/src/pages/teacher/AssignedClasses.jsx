import TeacherLayout from '../../components/TeacherLayout';
import { useTeacherClassesQuery } from '../../queries/teacherPortalQueries';

export default function AssignedClasses() {
  const { data, isLoading: loading, isError: error } = useTeacherClassesQuery();

  const classes = data?.classes || [];

  return (
    <TeacherLayout searchPlaceholder="Search classes...">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">Assigned Classes</h1>
          <p className="text-sm text-slate-500">Your current academic workload this semester.</p>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="h-4 w-28 rounded bg-slate-200" />
                <div className="h-6 w-16 rounded-full bg-slate-100" />
              </div>
              <div className="mt-4 h-6 w-36 rounded bg-slate-200" />
              <div className="mt-6 flex justify-between border-t border-slate-100 pt-4">
                <div className="h-8 w-24 rounded-lg bg-slate-100" />
                <div className="h-8 w-24 rounded-lg bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 py-10 text-center">
          <p className="font-semibold text-rose-700">Could not load class data.</p>
          <p className="mt-1 text-sm text-rose-500">The server may be unavailable. Please refresh and try again.</p>
        </div>
      ) : classes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-16 text-center text-slate-400">No classes assigned yet.</div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400">
                  <th className="rounded-l-lg px-4 py-3 font-semibold">Subject</th>
                  <th className="px-4 py-3 font-semibold">Class</th>
                  <th className="px-4 py-3 text-right font-semibold">Students</th>
                  <th className="px-4 py-3 text-right font-semibold">Sessions</th>
                  <th className="px-4 py-3 text-right font-semibold">Avg %</th>
                  <th className="rounded-r-lg px-4 py-3 text-right font-semibold">Attendance %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classes.map((c) => (
                  <tr key={c.classId} className="text-slate-700">
                    <td className="px-4 py-4 font-bold text-slate-900">{c.subject}</td>
                    <td className="px-4 py-4">{c.className} {c.stream ? `(${c.stream})` : ''}</td>
                    <td className="px-4 py-4 text-right">{c.studentCount}</td>
                    <td className="px-4 py-4 text-right">{c.attendanceSessions}</td>
                    <td className="px-4 py-4 text-right font-semibold">{c.averageGrade}%</td>
                    <td className="px-4 py-4 text-right font-semibold">{c.attendanceRate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </TeacherLayout>
  );
}
