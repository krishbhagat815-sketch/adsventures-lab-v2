import { AlertCircle, CheckCircle2 } from 'lucide-react';
import React, { useState } from 'react';
import { ForgotPasswordPanel } from '../components/ForgotPasswordPanel';
import { useAuth } from '../context/AuthContext';

export function AdminLoginPage({
  onSuccess,
  onGoUserLogin,
}: {
  onSuccess: () => void;
  onGoUserLogin: () => void;
}) {
  const { loginAdmin } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [showForgot, setShowForgot] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!email.trim() || !password) {
      setError('Admin email and password are required.');
      return;
    }
    setBusy(true);
    try {
      await loginAdmin({ email: email.trim(), password });
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin login denied.');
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
        <img
          src="/brand/adsventureslab.png"
          alt="AdsVentures Lab"
          className="h-10 w-auto object-contain"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="text-[12.5px] font-medium text-[#5e707f]">Project &amp; Client Management</p>
          <span className="rounded-full bg-[#1b2936] px-2.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-[#f3a878]">
            Admin
          </span>
        </div>

        {showForgot ? (
          <ForgotPasswordPanel
            portal="admin"
            initialEmail={email}
            onBackToLogin={(prefillEmail, notice) => {
              if (prefillEmail) setEmail(prefillEmail);
              setPassword('');
              setError('');
              if (notice) setInfo(notice);
              setShowForgot(false);
            }}
          />
        ) : (
          <>
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="admin-email" className="mb-1.5 block text-[12.5px] font-semibold text-[#3f5263]">
                  Email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-[#cfd8e0] bg-white px-3.5 py-2.5 text-[13.5px] text-[#16232e] outline-none transition focus:border-[#5b748c] focus:ring-2 focus:ring-[#5b748c]/20"
                />
              </div>

              <div>
                <label htmlFor="admin-password" className="mb-1.5 block text-[12.5px] font-semibold text-[#3f5263]">
                  Password
                </label>
                <input
                  id="admin-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-[#cfd8e0] bg-white px-3.5 py-2.5 text-[13.5px] text-[#16232e] outline-none transition focus:border-[#5b748c] focus:ring-2 focus:ring-[#5b748c]/20"
                />
              </div>

              {error && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-800">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {info && (
                <div role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] font-semibold text-emerald-900">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                  <span>{info}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="mt-1 w-full rounded-xl bg-[#5b748c] py-2.5 text-[13.5px] font-bold text-white shadow-sm transition hover:bg-[#496178] disabled:opacity-55"
              >
                {busy ? 'Logging in…' : 'Log in'}
              </button>
            </form>

            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setInfo('');
                  setShowForgot(true);
                }}
                className="text-[12.5px] font-semibold text-[#47647e] underline hover:text-[#1f3447]"
              >
                Forgot password?
              </button>
            </div>

            <p className="mt-4 text-center text-[11.5px] leading-relaxed text-[#6b7d8c]">
              Authorised Admin accounts only. There is no self-registration.
            </p>
          </>
        )}

        <div className="mt-5 border-t border-[#edf1f4] pt-3.5 text-center">
          <button
            type="button"
            onClick={onGoUserLogin}
            className="text-[11.5px] font-semibold text-[#5b748c] hover:text-[#16232e] hover:underline"
          >
            ← User Portal Login
          </button>
        </div>
      </div>
    </div>
  );
}
