import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import axios from '../../api/axios';
import CashierLayout from '../../components/CashierLayout';
import { ETHIOPIAN_MONTHS } from '../../constants/school';

const etb = (n) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n || 0));

const MONTHS = ['All Months', ...ETHIOPIAN_MONTHS];

export default function Payments() {
  const [payments, setPayments] = useState([]);
  const [paymentsPagination, setPaymentsPagination] = useState({ page: 1, totalPages: 1, totalItems: 0, limit: 10 });
  const [pendingCount, setPendingCount] = useState(0);
  const [outstandingCount, setOutstandingCount] = useState(0);
  const [totalOutstandingAmount, setTotalOutstandingAmount] = useState(0);
  const [totalLedgerAmount, setTotalLedgerAmount] = useState(0);
  const [loadingLedger, setLoadingLedger] = useState(true);

  const [filterStatus, setFilterStatus] = useState('');
  const [search, setSearch] = useState('');
  const [month, setMonth] = useState('');
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerLimit, setLedgerLimit] = useState(10);

  // Void payment modal states
  const [voidModalPayment, setVoidModalPayment] = useState(null);
  const [voidReason, setVoidReason] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);

  const fetchLedger = async (page = ledgerPage) => {
    setLoadingLedger(true);
    try {
      const res = await axios.get('/fees/payments', {
        params: {
          ...(filterStatus ? { status: filterStatus } : {}),
          ...(month ? { month } : {}),
          ...(search.trim() ? { q: search.trim() } : {}),
          page,
          limit: ledgerLimit,
        },
      });

      const items = res.data?.items || [];
      setPayments(items);
      setPaymentsPagination(res.data?.pagination || { page: 1, totalPages: 1, totalItems: 0, limit: ledgerLimit });
      const apiLedger = res.data?.totalLedgerAmount;
      if (apiLedger !== undefined && apiLedger !== null && Number(apiLedger) > 0) {
        setTotalLedgerAmount(Number(apiLedger));
      } else {
        setTotalLedgerAmount(items.reduce((s, p) => s + Number(p.amount || 0), 0));
      }
    } catch {
      setPayments([]);
      setPaymentsPagination({ page: 1, totalPages: 1, totalItems: 0, limit: ledgerLimit });
      setTotalLedgerAmount(0);
    } finally {
      setLoadingLedger(false);
    }
  };

  const fetchSummaryStats = async () => {
    try {
      const [pendingRes, outstandingRes] = await Promise.all([
        axios.get('/fees/pending-verifications').catch(() => ({ data: [] })),
        axios.get('/fees/outstanding', { params: { limit: 1 } }).catch(() => ({ data: {} })),
      ]);

      setPendingCount((pendingRes.data || []).length);
      const outData = outstandingRes.data;
      if (outData?.pagination?.totalItems !== undefined) {
        setOutstandingCount(outData.pagination.totalItems);
      }
      if (outData?.totalOutstandingAmount !== undefined) {
        setTotalOutstandingAmount(Number(outData.totalOutstandingAmount));
      }
    } catch {
      // silent
    }
  };

  useEffect(() => {
    fetchLedger();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterStatus, month, ledgerPage, ledgerLimit]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      setLedgerPage(1);
      fetchLedger();
    }, 300);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    fetchSummaryStats();
  }, []);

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

  const openVoidModal = (payment) => {
    setVoidModalPayment(payment);
    setVoidReason('Payment recorded by mistake at desk');
  };

  const closeVoidModal = () => {
    setVoidModalPayment(null);
    setVoidReason('');
  };

  const executeVoidPayment = async () => {
    if (!voidModalPayment) return;
    setIsVoiding(true);
    try {
      await axios.post(`/fees/payments/${voidModalPayment.id}/void`, {
        reason: voidReason.trim() || 'Mistake / Accidental entry',
      });
      toast.success('Payment successfully voided. Invoice restored to unpaid.');
      closeVoidModal();
      await Promise.all([fetchLedger(), fetchSummaryStats()]);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to void payment.');
    } finally {
      setIsVoiding(false);
    }
  };

  const verifiedCount = useMemo(
    () => payments.filter((p) => p.status === 'Verified').length,
    [payments],
  );

  const pendingPayments = useMemo(
    () => payments.filter((p) => p.status === 'Pending').length,
    [payments],
  );

  const statusClass = (status) => {
    const map = {
      Pending: 'bg-amber-100 text-amber-700',
      Verified: 'bg-emerald-100 text-emerald-700',
      Rejected: 'bg-rose-100 text-rose-700',
    };
    return map[status] || 'bg-slate-100 text-slate-600';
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
    <CashierLayout searchPlaceholder="Search student, receipt, or reference...">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link
          to="/finance/collect-cash"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-slate-300 hover:shadow"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Outstanding Invoices</p>
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-700">Cash Desk →</span>
          </div>
          <p className="mt-2 text-4xl font-black text-slate-900">{outstandingCount}</p>
          <p className="mt-2 text-xs font-medium text-slate-400">Awaiting collection</p>
        </Link>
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
          <p className="mt-2 text-xs font-semibold text-[#203e4f]">Go to verification →</p>
        </Link>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Ledger Value</p>
          <p className="mt-2 text-4xl font-black text-slate-900">ETB {etb(totalLedgerAmount)}</p>
          <p className="mt-2 text-xs font-medium text-slate-400">Total collected revenue</p>
        </div>
      </div>

      {/* Main Payments Ledger Table */}
      <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-bold text-slate-900">Payments Ledger</h2>
              <Link
                to="/finance/collect-cash"
                className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100"
              >
                <span>💵</span> Collect Cash at Desk →
              </Link>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              Audit log of all processed payments with verification details and receipt tracking.
            </p>
          </div>
          <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-4 lg:w-auto lg:min-w-190">
            <select
              value={filterStatus}
              onChange={(e) => {
                setLedgerPage(1);
                setFilterStatus(e.target.value);
              }}
              className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 outline-none transition focus:border-slate-300 focus:bg-white focus:ring-4 focus:ring-slate-900/5"
            >
              <option value="">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Verified">Verified</option>
              <option value="Rejected">Rejected</option>
            </select>
            <select
              value={month}
              onChange={(e) => {
                setLedgerPage(1);
                setMonth(e.target.value);
              }}
              className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 outline-none transition focus:border-slate-300 focus:bg-white focus:ring-4 focus:ring-slate-900/5"
            >
              {MONTHS.map((m) => (
                <option key={m} value={m === 'All Months' ? '' : m}>
                  {m}
                </option>
              ))}
            </select>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student, ref, bank"
              className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm outline-none transition focus:border-slate-300 focus:bg-white focus:ring-4 focus:ring-slate-900/5"
            />
            <select
              value={ledgerLimit}
              onChange={(e) => {
                setLedgerLimit(Number(e.target.value));
                setLedgerPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 outline-none transition focus:border-slate-300 focus:bg-white focus:ring-4 focus:ring-slate-900/5"
            >
              <option value={10}>10 / page</option>
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
            </select>
          </div>
        </div>

        {/* Ledger Quick Summary chips */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-4">
            <span className="text-xs font-semibold uppercase text-slate-400">Verified Payments</span>
            <p className="mt-1 text-2xl font-black text-slate-900">{verifiedCount}</p>
          </div>
          <div className="rounded-xl bg-slate-50 p-4">
            <span className="text-xs font-semibold uppercase text-slate-400">Pending Payments</span>
            <p className="mt-1 text-2xl font-black text-slate-900">{pendingPayments}</p>
          </div>
          <div className="rounded-xl bg-slate-50 p-4">
            <span className="text-xs font-semibold uppercase text-slate-400">Total Filtered Records</span>
            <p className="mt-1 text-2xl font-black text-slate-900">{paymentsPagination.totalItems}</p>
          </div>
        </div>

        {/* Ledger Table */}
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400">
                <th className="rounded-l-lg px-4 py-3 font-semibold">Student</th>
                <th className="px-4 py-3 font-semibold">Invoice</th>
                <th className="px-4 py-3 font-semibold">Method / Bank</th>
                <th className="px-4 py-3 font-semibold">Reference</th>
                <th className="px-4 py-3 text-right font-semibold">Amount</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="rounded-r-lg px-4 py-3 text-right font-semibold">Receipt & Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingLedger ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-slate-400">
                    Loading payment ledger…
                  </td>
                </tr>
              ) : payments.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-slate-400">
                    No payments found for the current filters.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className="transition hover:bg-slate-50/60 text-slate-700">
                    <td className="px-4 py-4">
                      <div className="font-semibold text-slate-900">{p.fee?.student?.user?.name || '—'}</div>
                      <div className="text-xs font-mono text-slate-400">{p.fee?.student?.studentId || '—'}</div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="font-semibold text-slate-900">{p.fee?.description || 'Tuition'}</div>
                      <div className="text-xs text-slate-400">{p.fee?.month || '—'}</div>
                    </td>
                    <td className="px-4 py-4">
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
                        {p.bankName === 'Cash' ? '💵 Cash' : `🏦 ${p.bankName || 'Bank'}`}
                      </span>
                    </td>
                    <td className="px-4 py-4 font-mono text-xs text-slate-600">{p.transactionReference || '—'}</td>
                    <td className="px-4 py-4 text-right font-bold text-slate-900">ETB {etb(p.amount)}</td>
                    <td className="px-4 py-4">
                      <div className="flex flex-col gap-1">
                        <span className={`inline-flex w-fit rounded-full px-2.5 py-0.5 text-xs font-bold ${statusClass(p.status)}`}>
                          {p.status}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {p.verifiedBy?.name ? `By ${p.verifiedBy.name}` : 'Awaiting confirmation'}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {p.receipt?.receiptNumber ? (
                          <button
                            type="button"
                            onClick={() => handlePrintReceipt(p.id)}
                            title="Print / Download Official Receipt"
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                            </svg>
                            {p.receipt.receiptNumber}
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">No receipt</span>
                        )}

                        {/* Void safety button for Cash or Verified records */}
                        <button
                          type="button"
                          onClick={() => openVoidModal(p)}
                          title="Void this payment if recorded by mistake"
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {paginationButtons(
          paymentsPagination.page,
          paymentsPagination.totalPages,
          () => setLedgerPage((p) => Math.max(1, p - 1)),
          () => setLedgerPage((p) => Math.min(paymentsPagination.totalPages, p + 1)),
        )}
      </div>

      {/* Void Confirmation Modal */}
      {voidModalPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 transition-all">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-slate-100 animate-fadeIn">
            <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 font-bold">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </span>
              <div>
                <h3 className="text-lg font-bold text-slate-900">Void Payment & Reset Invoice</h3>
                <p className="text-xs text-slate-500">Restore student invoice back to unpaid</p>
              </div>
            </div>

            <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50/50 p-4 text-xs text-rose-900 leading-relaxed">
              <p className="font-bold">Caution: This action will:</p>
              <ul className="mt-1 list-disc pl-4 space-y-0.5">
                <li>Delete the payment record from the ledger.</li>
                <li>Cancel and void official receipt <span className="font-mono font-bold">{voidModalPayment.receipt?.receiptNumber || 'N/A'}</span>.</li>
                <li>Reset the invoice for <span className="font-bold">{voidModalPayment.fee?.student?.user?.name}</span> back to <strong>Unpaid</strong>.</li>
              </ul>
            </div>

            <div className="mt-4 rounded-2xl bg-slate-50 p-4 border border-slate-100 text-xs text-slate-600 space-y-1.5">
              <div className="flex justify-between">
                <span>Student:</span>
                <span className="font-bold text-slate-900">{voidModalPayment.fee?.student?.user?.name}</span>
              </div>
              <div className="flex justify-between">
                <span>Amount:</span>
                <span className="font-bold text-[#203e4f]">ETB {etb(voidModalPayment.amount)}</span>
              </div>
              <div className="flex justify-between">
                <span>Payment Method:</span>
                <span className="font-medium text-slate-800">{voidModalPayment.bankName}</span>
              </div>
            </div>

            <div className="mt-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Reason for voiding:
              </label>
              <input
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g. Recorded by mistake at cash desk"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-800 outline-none transition focus:border-rose-300 focus:bg-white focus:ring-4 focus:ring-rose-500/10"
              />
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={closeVoidModal}
                disabled={isVoiding}
                className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
              >
                Keep Payment
              </button>
              <button
                type="button"
                disabled={isVoiding}
                onClick={executeVoidPayment}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-rose-700 shadow-sm disabled:opacity-50"
              >
                {isVoiding ? (
                  <>
                    <svg className="h-4 w-4 animate-spin text-white" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Voiding…
                  </>
                ) : (
                  'Confirm & Void Payment'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </CashierLayout>
  );
}
