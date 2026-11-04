import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import axios from '../../api/axios';
import CashierLayout from '../../components/CashierLayout';
import { GRADES, ETHIOPIAN_MONTHS } from '../../constants/school';

const etb = (n) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n || 0));

const MONTHS = ['All Months', ...ETHIOPIAN_MONTHS];
const GRADE_OPTIONS = ['All Grades', ...GRADES];

export default function CollectCash() {
  const [outstanding, setOutstanding] = useState([]);
  const [outstandingPagination, setOutstandingPagination] = useState({ page: 1, totalPages: 1, totalItems: 0, limit: 10 });
  const [pendingCount, setPendingCount] = useState(0);
  const [loadingOutstanding, setLoadingOutstanding] = useState(true);
  const [payingId, setPayingId] = useState(null);

  const [outstandingSearch, setOutstandingSearch] = useState('');
  const [outstandingMonth, setOutstandingMonth] = useState('');
  const [outstandingGrade, setOutstandingGrade] = useState('');
  const [outstandingPage, setOutstandingPage] = useState(1);
  const [outstandingLimit, setOutstandingLimit] = useState(10);
  const [totalOutstandingAmount, setTotalOutstandingAmount] = useState(0);

  // Safe payment confirmation modal states
  const [confirmFee, setConfirmFee] = useState(null);
  const [confirmedChecked, setConfirmedChecked] = useState(false);
  const [receiptSuccess, setReceiptSuccess] = useState(null);

  const fetchOutstanding = async (page = outstandingPage) => {
    setLoadingOutstanding(true);
    try {
      const res = await axios.get('/fees/outstanding', {
        params: {
          ...(outstandingMonth ? { month: outstandingMonth } : {}),
          ...(outstandingGrade ? { grade: outstandingGrade } : {}),
          ...(outstandingSearch.trim() ? { q: outstandingSearch.trim() } : {}),
          page,
          limit: outstandingLimit,
        },
      });

      const items = res.data?.items || [];
      const totalCount = res.data?.pagination?.totalItems || 0;
      setOutstanding(items);
      setOutstandingPagination(res.data?.pagination || { page: 1, totalPages: 1, totalItems: 0, limit: outstandingLimit });

      const apiAmount = res.data?.totalOutstandingAmount;
      if (apiAmount !== undefined && apiAmount !== null && Number(apiAmount) > 0) {
        setTotalOutstandingAmount(Number(apiAmount));
      } else if (items.length > 0 && totalCount > 0) {
        const avg = items.reduce((s, x) => s + Number(x.amount || 0), 0) / items.length;
        setTotalOutstandingAmount(avg * totalCount);
      } else {
        setTotalOutstandingAmount(0);
      }
    } catch {
      setOutstanding([]);
      setOutstandingPagination({ page: 1, totalPages: 1, totalItems: 0, limit: outstandingLimit });
      setTotalOutstandingAmount(0);
    } finally {
      setLoadingOutstanding(false);
    }
  };

  const fetchPendingCount = async () => {
    try {
      const pendingRes = await axios.get('/fees/pending-verifications');
      setPendingCount((pendingRes.data || []).length);
    } catch {
      setPendingCount(0);
    }
  };

  useEffect(() => {
    fetchOutstanding();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outstandingMonth, outstandingGrade, outstandingPage, outstandingLimit]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      setOutstandingPage(1);
      fetchOutstanding();
    }, 300);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outstandingSearch]);

  useEffect(() => {
    fetchPendingCount();
  }, []);

  const openConfirmModal = (fee) => {
    setConfirmFee(fee);
    setConfirmedChecked(false);
  };

  const closeModals = () => {
    setConfirmFee(null);
    setConfirmedChecked(false);
    setReceiptSuccess(null);
  };

  const executeCashPayment = async () => {
    if (!confirmFee || !confirmedChecked) return;
    setPayingId(confirmFee.id);
    try {
      const res = await axios.patch(`/fees/${confirmFee.id}/pay`);
      const paymentData = res.data?.payment;
      const receiptData = res.data?.receipt;

      toast.success(
        `Cash payment recorded for ${confirmFee.student?.user?.name || 'student'}. Receipt issued.`
      );

      setReceiptSuccess({
        fee: confirmFee,
        payment: paymentData,
        receipt: receiptData,
      });
      setConfirmFee(null);
      await Promise.all([fetchOutstanding(), fetchPendingCount()]);
    } catch (e) {
      toast.error(e.response?.data?.message || 'Failed to record cash payment.');
    } finally {
      setPayingId(null);
    }
  };

  const handlePrintReceipt = (paymentId) => {
    const token = localStorage.getItem('token');
    const envUrl = import.meta.env.VITE_API_BASE_URL;
    const isBrowser = typeof window !== 'undefined';
    const isProductionDomain = isBrowser && !['localhost', '127.0.0.1'].includes(window.location.hostname);
    const baseUrl =
      isProductionDomain && (!envUrl || envUrl.includes('localhost'))
        ? 'https://school-management-system-1-bd84.onrender.com/api'
        : envUrl || 'http://localhost:8000/api';

    window.open(`${baseUrl}/fees/receipts/${paymentId}/pdf?token=${token}`, '_blank');
  };

  const paginationButtons = (page, totalPages, onPrev, onNext) => (
    <div className="mt-4 flex items-center justify-between gap-3 text-sm text-slate-500">
      <span>
        Page {page} of {totalPages}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onPrev}
          disabled={page <= 1}
          className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
        >
          Prev
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={page >= totalPages}
          className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );

  return (
    <CashierLayout searchPlaceholder="Search student or invoice...">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Outstanding Invoices</p>
          <p className="mt-2 text-4xl font-black text-slate-900">{outstandingPagination.totalItems}</p>
          <p className="mt-2 text-xs font-medium text-slate-400">Awaiting desk or bank collection</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Total Outstanding</p>
          <p className="mt-2 text-4xl font-black text-slate-900">ETB {etb(totalOutstandingAmount)}</p>
          <p className="mt-2 text-xs font-medium text-slate-400">Across all unpaid invoices</p>
        </div>
        <Link
          to="/finance/verification"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-slate-300 hover:shadow"
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Bank Slips to Verify</p>
          <p className="mt-2 text-4xl font-black text-slate-900">{pendingCount}</p>
          <p className="mt-2 text-xs font-semibold text-[#203e4f]">Go to verification queue →</p>
        </Link>
        <Link
          to="/finance/payments"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-slate-300 hover:shadow"
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Payments Ledger</p>
          <p className="mt-2 text-sm font-bold text-slate-700">Audit Journal & Receipts</p>
          <p className="mt-2 text-xs font-semibold text-[#203e4f]">View payment records →</p>
        </Link>
      </div>

      {/* Main Collect Cash at Desk workspace */}
      <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 font-bold">
                ETB
              </span>
              <h2 className="text-xl font-bold text-slate-900">Collect Cash at Desk</h2>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              Search a student and click to collect cash. You will review and confirm cash receipt before issuing the official receipt.
            </p>
          </div>
          <div className="grid w-full gap-3 sm:grid-cols-2 xl:w-auto xl:min-w-190 xl:grid-cols-4">
            <select
              value={outstandingMonth}
              onChange={(e) => {
                setOutstandingPage(1);
                setOutstandingMonth(e.target.value);
              }}
              className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 outline-none transition focus:border-slate-300 focus:bg-white focus:ring-4 focus:ring-slate-900/5"
            >
              {MONTHS.map((m) => (
                <option key={m} value={m === 'All Months' ? '' : m}>
                  {m}
                </option>
              ))}
            </select>
            <select
              value={outstandingGrade}
              onChange={(e) => {
                setOutstandingPage(1);
                setOutstandingGrade(e.target.value);
              }}
              className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 outline-none transition focus:border-slate-300 focus:bg-white focus:ring-4 focus:ring-slate-900/5"
            >
              {GRADE_OPTIONS.map((g) => (
                <option key={g} value={g === 'All Grades' ? '' : g}>
                  {g}
                </option>
              ))}
            </select>
            <input
              value={outstandingSearch}
              onChange={(e) => setOutstandingSearch(e.target.value)}
              placeholder="Search student or invoice"
              className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm outline-none transition focus:border-slate-300 focus:bg-white focus:ring-4 focus:ring-slate-900/5"
            />
            <select
              value={outstandingLimit}
              onChange={(e) => {
                setOutstandingLimit(Number(e.target.value));
                setOutstandingPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 outline-none transition focus:border-slate-300 focus:bg-white focus:ring-4 focus:ring-slate-900/5"
            >
              <option value={10}>10 / page</option>
              <option value={20}>20 / page</option>
              <option value={50}>50 / page</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400">
                <th className="rounded-l-lg px-4 py-3 font-semibold">Student</th>
                <th className="px-4 py-3 font-semibold">Grade</th>
                <th className="px-4 py-3 font-semibold">Description</th>
                <th className="px-4 py-3 font-semibold">Month</th>
                <th className="px-4 py-3 text-right font-semibold">Amount</th>
                <th className="rounded-r-lg px-4 py-3 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingOutstanding ? (
                <tr>
                  <td colSpan="6" className="py-12 text-center text-slate-400">
                    Loading invoices…
                  </td>
                </tr>
              ) : outstanding.length === 0 ? (
                <tr>
                  <td colSpan="6" className="py-12 text-center font-semibold text-emerald-600">
                    ✅ No outstanding invoices found matching current filters.
                  </td>
                </tr>
              ) : (
                outstanding.map((f) => (
                  <tr key={f.id} className="transition hover:bg-slate-50/60 text-slate-700">
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#eef4f8] text-xs font-bold text-[#203e4f]">
                          {(f.student?.user?.name || 'NA')
                            .split(' ')
                            .filter(Boolean)
                            .map((x) => x[0])
                            .slice(0, 2)
                            .join('')}
                        </span>
                        <div>
                          <div className="font-semibold text-slate-900">{f.student?.user?.name || '—'}</div>
                          <div className="text-xs font-mono text-slate-400">{f.student?.studentId || ''}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
                        {f.student?.grade || '—'}
                      </span>
                    </td>
                    <td className="px-4 py-4">{f.description || 'Tuition'}</td>
                    <td className="px-4 py-4">
                      <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                        {f.month || '—'}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-right font-bold text-slate-900">ETB {etb(f.amount)}</td>
                    <td className="px-4 py-4 text-right">
                      <button
                        onClick={() => openConfirmModal(f)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#203e4f] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#172d3a] shadow-xs active:scale-95"
                      >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
                        </svg>
                        Collect Cash
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {paginationButtons(
          outstandingPagination.page,
          outstandingPagination.totalPages,
          () => setOutstandingPage((p) => Math.max(1, p - 1)),
          () => setOutstandingPage((p) => Math.min(outstandingPagination.totalPages, p + 1)),
        )}
        <p className="mt-4 text-xs text-slate-400">
          Showing {outstanding.length} outstanding invoice{outstanding.length === 1 ? '' : 's'} on this page ({outstandingPagination.totalItems} total)
        </p>
      </div>

      {/* STEP 1: Two-Step Confirmation Modal (Prevents Accidental Clicks) */}
      {confirmFee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 transition-all">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-slate-100 transition-all">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#eef4f8] text-[#203e4f]">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                </span>
                <div>
                  <h3 className="text-lg font-bold text-[#203e4f]">Confirm Cash Collection</h3>
                  <p className="text-xs text-[#567a8c]">Please verify student details and cash in hand</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeModals}
                className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
              >
                ✕
              </button>
            </div>

            {/* Student & Invoice details card */}
            <div className="mt-5 rounded-2xl border border-[#d8e5ec] bg-[#f8fafc] p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-400">Student</p>
                  <p className="mt-0.5 text-base font-bold text-slate-900">{confirmFee.student?.user?.name || '—'}</p>
                  <p className="text-xs font-mono text-slate-500">
                    ID: {confirmFee.student?.studentId} &bull; {confirmFee.student?.grade}
                  </p>
                </div>
                <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
                  {confirmFee.month || 'Fee'}
                </span>
              </div>
              <div className="mt-4 border-t border-slate-200/60 pt-3 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">{confirmFee.description || 'Monthly Tuition'}</span>
                <span className="text-xl font-black text-[#203e4f]">ETB {etb(confirmFee.amount)}</span>
              </div>
            </div>

            {/* Cash confirmation toggle */}
            <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={confirmedChecked}
                  onChange={(e) => setConfirmedChecked(e.target.checked)}
                  className="mt-1 h-5 w-5 rounded-md border-amber-300 text-[#203e4f] focus:ring-[#203e4f]"
                />
                <span className="text-xs font-semibold text-slate-800 leading-relaxed">
                  I confirm that I have physically counted and received{' '}
                  <span className="font-bold text-amber-900">ETB {etb(confirmFee.amount)}</span> in cash from the
                  student or parent.
                </span>
              </label>
            </div>

            {/* Modal actions */}
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={closeModals}
                className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!confirmedChecked || payingId === confirmFee.id}
                onClick={executeCashPayment}
                className="inline-flex items-center gap-2 rounded-xl bg-[#203e4f] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[#172d3a] shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
              >
                {payingId === confirmFee.id ? (
                  <>
                    <svg className="h-4 w-4 animate-spin text-white" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Recording Payment…
                  </>
                ) : (
                  <>
                    <span>✓</span> Confirm & Issue Receipt
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: Instant Receipt Modal (Post-Payment Success) */}
      {receiptSuccess && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 transition-all">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-slate-100 text-center animate-fadeIn">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
              <svg className="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h3 className="mt-4 text-xl font-black text-slate-900">Payment Recorded!</h3>
            <p className="mt-1 text-xs font-medium text-slate-500">
              Receipt issued for {receiptSuccess.fee?.student?.user?.name || 'student'}
            </p>

            <div className="mt-5 rounded-2xl bg-slate-50 p-4 border border-slate-100 text-left">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Receipt Number</span>
                <span className="font-mono font-bold text-slate-800">
                  {receiptSuccess.receipt?.receiptNumber || 'REC-ISSUED'}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                <span>Month</span>
                <span className="font-semibold text-slate-800">{receiptSuccess.fee?.month}</span>
              </div>
              <div className="mt-2 border-t border-slate-200/60 pt-2 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">Amount Paid</span>
                <span className="text-lg font-black text-emerald-700">ETB {etb(receiptSuccess.fee?.amount)}</span>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2.5">
              {receiptSuccess.payment?.id && (
                <button
                  type="button"
                  onClick={() => handlePrintReceipt(receiptSuccess.payment.id)}
                  className="w-full rounded-xl bg-[#203e4f] py-3 text-sm font-bold text-white transition hover:bg-[#172d3a] shadow-sm flex items-center justify-center gap-2"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                  </svg>
                  Print Official Receipt PDF
                </button>
              )}
              <button
                type="button"
                onClick={closeModals}
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Done / Next Student
              </button>
            </div>
          </div>
        </div>
      )}
    </CashierLayout>
  );
}
