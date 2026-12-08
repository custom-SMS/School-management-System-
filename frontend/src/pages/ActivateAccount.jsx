import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import axios from '../api/axios';

export default function ActivateAccount() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') || '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!token) {
      setError('Activation token is missing. Please use the full link sent to your email.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await axios.post('/auth/activate', { token, password });
      setSuccess(true);
      setTimeout(() => navigate('/login', { replace: true }), 2000);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to activate account. The link may be invalid or expired.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#e7eff3] flex flex-col items-center justify-center p-4 sm:p-6 font-sans text-[#203e4f]">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-[#d8e5ec] p-8">
        <div className="text-center">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[#203e4f] text-white flex items-center justify-center font-black text-xl">
            A
          </div>
          <h1 className="mt-4 text-2xl font-black tracking-tight">Activate Your Account</h1>
          <p className="mt-1 text-sm text-slate-500">
            Set a strong password to complete registration and sign in.
          </p>
        </div>

        {success ? (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center text-emerald-900">
            <div className="font-bold text-base">Account Activated!</div>
            <p className="mt-1 text-sm text-emerald-700">
              Your password has been saved. Redirecting you to login...
            </p>
            <Link
              to="/login"
              className="mt-4 inline-block rounded-xl bg-[#203e4f] px-5 py-2.5 text-sm font-bold text-white"
            >
              Go to Login
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
                {error}
              </div>
            )}

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                New Password
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm outline-none focus:border-[#203e4f] focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                Confirm Password
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm outline-none focus:border-[#203e4f] focus:bg-white"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[#203e4f] py-3 text-sm font-bold text-white hover:bg-[#193240] disabled:opacity-60 transition"
            >
              {submitting ? 'Activating...' : 'Activate Account'}
            </button>

            <div className="text-center pt-2">
              <Link to="/login" className="text-xs font-semibold text-[#33566b] hover:underline">
                Back to Login
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
