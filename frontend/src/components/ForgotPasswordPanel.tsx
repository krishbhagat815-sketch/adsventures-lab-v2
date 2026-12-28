import { AlertCircle, ArrowLeft, CheckCircle2, KeyRound, Mail } from 'lucide-react';
import React, { useState } from 'react';
import { api } from '../api';
import type { PortalType } from '../types';

type Step = 'email' | 'sent' | 'not_found';

export function ForgotPasswordPanel({
  portal,
  initialEmail = '',
  onBackToLogin,
}: {
  portal: PortalType;
  initialEmail?: string;
  onBackToLogin: (prefillEmail?: string, notice?: string) => void;
}) {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const handleSendLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    const trimmed = email.trim().toLowerCase();
    if (!trimmed) {
      setError('Please enter your email address.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.forgotPassword(trimmed, portal);
      if (res.ok && res.data.exists) {
        setEmail(trimmed);
        setMessage(
          res.data.message ||
            `Password recovery link sent to ${trimmed}. Check your email inbox.`
        );
        setStep('sent');
        return;
      }
      if (res.status === 404 && res.data.exists === false) {
        setEmail(trimmed);
        setMessage(res.data.error || 'No account found with this email address.');
        setStep('not_found');
        return;
      }
      setError(res.data.error || 'Could not send recovery email.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach server.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-6 space-y-4">
      <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
        <div className="flex items-center gap-2 text-[13.5px] font-bold text-[#16232e]">
          <KeyRound className="h-4 w-4 text-[#5b748c]" />
          <span>{step === 'sent' ? 'Check Your Email' : 'Email Recovery'}</span>
        </div>
        <button
          type="button"
          onClick={() => onBackToLogin(email.trim())}
          className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#5b748c] hover:text-[#16232e]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to login
        </button>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-800">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {step === 'email' && (
        <form onSubmit={handleSendLink} className="space-y-3.5">
          <p className="text-[12px] leading-relaxed text-[#5e707f]">
            Apna registered email enter karo. Hum aapke email inbox mein password recovery link bhejenge — us link par click karke aap apna password change kar sakte ho.
          </p>
          <div>
            <label htmlFor="recover-email" className="mb-1.5 block text-[12.5px] font-semibold text-[#3f5263]">
              Email Address
            </label>
            <input
              id="recover-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              className="w-full rounded-xl border border-[#cfd8e0] bg-white px-3.5 py-2.5 text-[13.5px] text-[#16232e] outline-none transition focus:border-[#5b748c] focus:ring-2 focus:ring-[#5b748c]/20"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-[#5b748c] py-2.5 text-[13px] font-bold text-white shadow-sm transition hover:bg-[#496178] disabled:opacity-55"
          >
            {busy ? 'Sending recovery email…' : 'Send Recovery Link'}
          </button>
        </form>
      )}

      {step === 'sent' && (
        <div className="space-y-3.5">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-[12px] text-emerald-900">
            <div className="flex items-start gap-2 font-semibold">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <span>Recovery link email par bhej diya gaya hai!</span>
            </div>
            <p className="mt-1.5 pl-6 text-[11.5px] leading-relaxed text-emerald-800">
              {message} (Check Spam/Junk folder bhi agar inbox mein na dikhe. Link 15 minutes tak valid hai.)
            </p>
          </div>

          <button
            type="button"
            onClick={() => onBackToLogin(email.trim())}
            className="w-full rounded-xl bg-[#5b748c] py-2.5 text-[13px] font-bold text-white shadow-sm transition hover:bg-[#496178]"
          >
            Back to Login
          </button>
        </div>
      )}

      {step === 'not_found' && (
        <div className="space-y-3.5">
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-[12px] text-amber-900">
            <div className="flex items-start gap-2 font-semibold">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>{message}</span>
            </div>
            <p className="mt-1.5 pl-6 text-[11.5px] text-amber-800">
              Email: <strong>{email}</strong> database mein registered nahi hai.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setError('');
              setMessage('');
              setStep('email');
            }}
            className="w-full rounded-xl border border-[#cfd8e0] bg-white py-2 text-[12.5px] font-semibold text-[#3f5263] hover:bg-[#f4f7f9]"
          >
            Try Another Email
          </button>
        </div>
      )}
    </div>
  );
}
