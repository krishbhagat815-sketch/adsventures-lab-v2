import { AlertCircle, CheckCircle2, KeyRound } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { api } from '../api';
import type { PortalType } from '../types';

export function ResetPasswordPage({
  portal,
  onGoLogin,
}: {
  portal: PortalType;
  onGoLogin: () => void;
}) {
  const [token] = useState(() => new URLSearchParams(window.location.search).get('token') || '');
  const [status, setStatus] = useState<'checking' | 'valid' | 'invalid' | 'done'>('checking');
  const [email, setEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) {
      setStatus('invalid');
      setError('Recovery token is missing. Please open the link from your email.');
      return;
    }
    api
      .verifyResetToken(token)
      .then((res) => {
        setEmail(res.email);
        setStatus('valid');
      })
      .catch((err) => {
        setStatus('invalid');
        setError(err instanceof Error ? err.message : 'This recovery link is invalid or has expired.');
      });
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.resetPassword({ token, newPassword });
      setMessage(res.message);
      setStatus('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#f0f4f7] p-4">
      <div
        className="w-full max-w-[390px] rounded-[24px] border border-[#e3e9ee] bg-white px-9 py-10"
        style={{ boxShadow: '0 20px 60px rgba(22, 35, 46, 0.06)' }}
      >
        <img src="/brand/adsventureslab.png" alt="AdsVentures Lab" className="h-10 w-auto object-contain" />
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="text-[12.5px] font-medium text-[#5e707f]">Change Password</p>
          {portal === 'admin' && (
            <span className="rounded-full bg-[#1b2936] px-2.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-[#f3a878]">
              Admin
            </span>
          )}
        </div>

        {status === 'checking' && (
          <div className="mt-8 text-center text-xs font-semibold text-[#5e707f]">
            <div className="mx-auto mb-3 h-6 w-6 animate-spin rounded-full border-2 border-[#dce3e9] border-t-[#5b748c]" />
            Verifying recovery link…
          </div>
        )}

        {status === 'invalid' && (
          <div className="mt-6 space-y-4">
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[12px] font-semibold text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={onGoLogin}
              className="w-full rounded-xl bg-[#5b748c] py-2.5 text-[13px] font-bold text-white shadow-sm hover:bg-[#496178]"
            >
              Back to Login
            </button>
          </div>
        )}

        {status === 'valid' && (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div className="flex items-center gap-2 rounded-xl border border-[#d6e2ec] bg-[#f4f8fb] px-3 py-2 text-[12px] text-[#334e66]">
              <KeyRound className="h-4 w-4 shrink-0" />
              <span className="truncate">Resetting password for <strong>{email}</strong></span>
            </div>

            <div>
              <label htmlFor="reset-new-pass" className="mb-1.5 block text-[12.5px] font-semibold text-[#3f5263]">
                New Password
              </label>
              <input
                id="reset-new-pass"
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full rounded-xl border border-[#cfd8e0] bg-white px-3.5 py-2.5 text-[13.5px] text-[#16232e] outline-none focus:border-[#5b748c] focus:ring-2 focus:ring-[#5b748c]/20"
              />
            </div>

            <div>
              <label htmlFor="reset-confirm-pass" className="mb-1.5 block text-[12.5px] font-semibold text-[#3f5263]">
                Confirm New Password
              </label>
              <input
                id="reset-confirm-pass"
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full rounded-xl border border-[#cfd8e0] bg-white px-3.5 py-2.5 text-[13.5px] text-[#16232e] outline-none focus:border-[#5b748c] focus:ring-2 focus:ring-[#5b748c]/20"
              />
            </div>

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-800">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[#5b748c] py-2.5 text-[13.5px] font-bold text-white shadow-sm hover:bg-[#496178] disabled:opacity-55"
            >
              {busy ? 'Changing password…' : 'Change Password'}
            </button>
          </form>
        )}

        {status === 'done' && (
          <div className="mt-6 space-y-4">
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-[12px] font-semibold text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <span>{message}</span>
            </div>
            <button
              type="button"
              onClick={onGoLogin}
              className="w-full rounded-xl bg-[#5b748c] py-2.5 text-[13px] font-bold text-white shadow-sm hover:bg-[#496178]"
            >
              Go to Login
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
