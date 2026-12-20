export default function SubmissionClosedBanner({ message }) {
  return (
    <div className="mb-5 flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 sm:text-sm">
      <span aria-hidden="true">🔒</span>
      <span>{message}</span>
    </div>
  );
}
