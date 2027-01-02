import { AlertCircle, CheckCircle2, Clock, RefreshCw, X, XCircle } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { DateInputDMY } from '../components/DateInputDMY';
import { broadcastTaskSync, subscribeTaskSync } from '../components/liveSync';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import type { HrRequestRecord, HrRequestType } from '../types';

const STATUS_BADGE: Record<HrRequestRecord['status'], string> = {
  pending: 'bg-[#fdf4df] text-[#9b6b12]',
  approved: 'bg-[#e4f3ea] text-[#177045]',
  rejected: 'bg-[#fbeaea] text-[#b43c3c]',
};

export function HrRequestFormPage({ type }: { type: HrRequestType }) {
  const [requests, setRequests] = useState<HrRequestRecord[]>([]);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [subType, setSubType] = useState(type === 'leave' ? 'Casual Leave' : 'Missed Punch');
  const [requestedIn, setRequestedIn] = useState('09:30');
  const [requestedOut, setRequestedOut] = useState('18:30');
  const [requestedBreakStr, setRequestedBreakStr] = useState('');
  const [hours, setHours] = useState(4);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.hrRequests.me();
      setRequests(res.requests.filter((r) => r.type === type));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load requests.');
    }
  }, [type]);

  useEffect(() => {
    load();
  }, [load]);

  const title =
    type === 'regularization'
      ? 'Attendance Regularization'
      : type === 'leave'
        ? 'Leave Applications'
        : 'Comp-Off Requests';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    setBusy(true);
    try {
      await api.hrRequests.create({
        type,
        date,
        endDate: type === 'leave' ? endDate : undefined,
        subType: type !== 'comp_off' ? subType : undefined,
        requestedIn: type === 'regularization' ? requestedIn : undefined,
        requestedOut: type === 'regularization' ? requestedOut : undefined,
        requestedBreakMinutes:
          type === 'regularization' && requestedBreakStr.trim() !== ''
            ? Math.max(0, Math.min(480, Math.floor(Number(requestedBreakStr) || 0)))
            : undefined,
        hours: type === 'comp_off' ? Number(hours) : undefined,
        reason: reason.trim(),
      });
      setReason('');
      setRequestedBreakStr('');
      setMsg(`${title} submitted and sent to HR & Attendance Approvals.`);
      broadcastTaskSync();
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Submission failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="card-surface p-5">
        <h2 className="text-[15px] font-bold text-[#16232e]">{title}</h2>
        <p className="mt-0.5 text-xs text-[#738391]">
          Available across every department by default. Reviewed strictly by HR Manager &amp; Admin.
        </p>

        {err && <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800"><AlertCircle className="h-4 w-4" />{err}</div>}
        {msg && <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800"><CheckCircle2 className="h-4 w-4" />{msg}</div>}

        <form onSubmit={submit} className="mt-4 grid gap-3 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#556776]">
              {type === 'leave' ? 'Start Date' : type === 'comp_off' ? 'Worked Date' : 'Date'}
            </label>
            <DateInputDMY required value={date} onChange={setDate} />
          </div>

          {type === 'leave' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">End Date</label>
                <DateInputDMY required value={endDate} onChange={setEndDate} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Leave Type</label>
                <select value={subType} onChange={(e) => setSubType(e.target.value)} className="field-input text-xs">
                  <option value="Casual Leave">Casual Leave</option>
                  <option value="Sick Leave">Sick Leave</option>
                  <option value="Paid Leave">Paid Leave</option>
                  <option value="Unpaid Leave">Unpaid Leave</option>
                </select>
              </div>
            </>
          )}

          {type === 'regularization' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Requested IN</label>
                <input type="time" value={requestedIn} onChange={(e) => setRequestedIn(e.target.value)} className="field-input text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Requested OUT</label>
                <input type="time" value={requestedOut} onChange={(e) => setRequestedOut(e.target.value)} className="field-input text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Break (mins)</label>
                <input
                  type="number"
                  min={0}
                  max={480}
                  placeholder="e.g. 30, 45, 60"
                  value={requestedBreakStr}
                  onChange={(e) => setRequestedBreakStr(e.target.value.replace(/^0+(?=\d)/, ''))}
                  className="field-input text-xs"
                />
              </div>
            </>
          )}

          {type === 'comp_off' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Extra Hours Worked</label>
              <input
                type="number"
                min={1}
                max={16}
                step={0.5}
                placeholder="0"
                value={hours === 0 ? '' : hours}
                onChange={(e) => {
                  const clean = e.target.value.replace(/^0+(?=\d)/, '');
                  setHours(clean === '' ? 0 : Math.max(0, Number(clean) || 0));
                }}
                className="field-input text-xs"
              />
            </div>
          )}

          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-[#556776]">Reason</label>
            <input required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Brief reason for request..." className="field-input text-xs" />
          </div>
          <div className="flex items-end">
            <button type="submit" disabled={busy} className="btn-primary w-full py-2 text-xs">
              {busy ? 'Submitting…' : 'Submit Request'}
            </button>
          </div>
        </form>
      </div>

      <div className="card-surface overflow-hidden">
        <div className="border-b border-[#e8edf1] px-5 py-3 text-[13.5px] font-bold text-[#16232e]">
          My {title} ({requests.length})
        </div>
        {requests.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#738391]">No requests submitted yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
                <tr>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-3 py-3">Details</th>
                  <th className="px-3 py-3">Reason</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-5 py-3">Reviewed By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf1f4]">
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-3 font-medium text-[#16232e]">
                      {r.date}{r.endDate && r.endDate !== r.date ? ` → ${r.endDate}` : ''}
                    </td>
                    <td className="px-3 py-3 text-[#4c5e6d]">
                      {r.type === 'regularization' && (
                        <span>
                          {r.requestedIn || '—'} – {r.requestedOut || '—'}
                          {(r.requestedBreakMinutes ?? 0) > 0 && (
                            <span className="ml-1.5 rounded bg-[#f1f5f9] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#334656]">
                              Break: {r.requestedBreakMinutes}m
                            </span>
                          )}
                        </span>
                      )}
                      {r.type === 'leave' && (r.subType || 'Leave')}
                      {r.type === 'comp_off' && `${r.hours || 0}h extra`}
                    </td>
                    <td className="px-3 py-3 text-[#4c5e6d]">{r.reason}</td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${STATUS_BADGE[r.status]}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-[11.5px] text-[#738391]">
                      {r.reviewedByName ? (
                        <div>
                          <div className="font-medium text-[#334656]">{r.reviewedByName}</div>
                          {r.reviewNote && (
                            <div
                              className={`mt-0.5 text-[11px] font-semibold ${
                                r.status === 'rejected' ? 'text-rose-700' : 'text-[#556776]'
                              }`}
                            >
                              {r.status === 'rejected' ? 'Reason: ' : 'Note: '}
                              {r.reviewNote}
                            </div>
                          )}
                        </div>
                      ) : (
                        'Pending HR'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function HrApprovalsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [requests, setRequests] = useState<HrRequestRecord[]>([]);
  const [canApprove, setCanApprove] = useState(false);
  const [filter, setFilter] = useState<'all' | 'pending' | 'leave' | 'regularization' | 'comp_off'>('all');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [rejectingReq, setRejectingReq] = useState<HrRequestRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectErr, setRejectErr] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.hrRequests.approvals();
      setCanApprove(res.canApprove);
      setRequests(res.requests);
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load approvals.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
    const unsub = subscribeTaskSync(() => void load(true));
    return () => unsub();
  }, [load]);

  const decide = async (id: string, status: 'approved' | 'rejected', reviewNote?: string) => {
    setErr('');
    setMsg('');
    if (status === 'rejected') {
      const clean = (reviewNote || '').trim();
      if (clean.length < 2) {
        setRejectErr('Rejection reason is compulsory. Please enter why this request is rejected.');
        return;
      }
    }
    setBusyId(id);
    try {
      await api.hrRequests.decide(id, status, reviewNote?.trim() || undefined);
      setMsg(`Request ${status}. Employee has been notified.`);
      setRejectingReq(null);
      setRejectReason('');
      setRejectErr('');
      broadcastTaskSync();
      await load(true);
    } catch (e) {
      const text = e instanceof Error ? e.message : 'Action blocked.';
      if (status === 'rejected') setRejectErr(text);
      else setErr(text);
    } finally {
      setBusyId(null);
    }
  };

  useEffect(() => {
    if (!rejectingReq) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRejectingReq(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rejectingReq]);

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const filtered = requests.filter((r) => {
    if (filter === 'pending') return r.status === 'pending';
    if (filter === 'leave' || filter === 'regularization' || filter === 'comp_off') return r.type === filter;
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-bold text-[#16232e]">HR &amp; Attendance Approvals</h2>
            {pendingCount > 0 && (
              <span className="rounded-full bg-[#fdf4df] px-2.5 py-0.5 text-[11px] font-bold text-[#9b6b12]">
                {pendingCount} pending
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#738391]">
            {canApprove
              ? 'HR Manager / Admin queue: Approve or reject Regularization, Leave, and Comp-Off requests across all departments.'
              : 'Showing only your own submitted requests (other employees’ HR records are strictly protected).'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(false)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#dce3e9] bg-white px-3 py-1.5 text-xs font-semibold text-[#4c5e6d] hover:bg-[#f4f7f9]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { key: 'all', label: `All (${requests.length})` },
            { key: 'pending', label: `Pending (${pendingCount})` },
            { key: 'leave', label: `Leave (${requests.filter((r) => r.type === 'leave').length})` },
            { key: 'regularization', label: `Regularization (${requests.filter((r) => r.type === 'regularization').length})` },
            { key: 'comp_off', label: `Comp-Off (${requests.filter((r) => r.type === 'comp_off').length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            className={`rounded-lg border px-3 py-1 text-[11.5px] font-semibold transition ${
              filter === tab.key
                ? 'border-[#1b2936] bg-[#1b2936] text-white'
                : 'border-[#dce3e9] bg-white text-[#4c5e6d] hover:bg-[#f4f7f9]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {err && <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800"><AlertCircle className="h-4 w-4" />{err}</div>}
      {msg && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800"><CheckCircle2 className="h-4 w-4" />{msg}</div>}

      <div className="card-surface overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#738391]">Loading approval requests…</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#738391]">
            <Clock className="mx-auto mb-2 h-6 w-6 text-[#8c9aa6]" />
            No Regularization, Leave, or Comp-Off requests found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
                <tr>
                  <th className="px-5 py-3">Employee</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3">Reason</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-5 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf1f4]">
                {filtered.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-3">
                      <div className="font-semibold text-[#16232e]">{r.displayName}</div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <RoleBadge role={r.role} />
                        <span className="text-[10.5px] text-[#738391]">{r.departmentSlug}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 capitalize font-medium text-[#2c3f4e]">
                      {r.type.replace(/_/g, ' ')}
                      {r.subType && <div className="text-[10.5px] font-normal text-[#738391]">{r.subType}</div>}
                      {r.type === 'regularization' && (r.requestedIn || r.requestedOut || (r.requestedBreakMinutes ?? 0) > 0) && (
                        <div className="mt-0.5 text-[10.5px] font-normal normal-case text-[#738391]">
                          {r.requestedIn || '—'} – {r.requestedOut || '—'}
                          {(r.requestedBreakMinutes ?? 0) > 0 ? ` · Break: ${r.requestedBreakMinutes}m` : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-[#4c5e6d]">
                      {r.date}{r.endDate && r.endDate !== r.date ? ` → ${r.endDate}` : ''}
                    </td>
                    <td className="px-3 py-3 text-xs text-[#4c5e6d]">{r.reason}</td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${STATUS_BADGE[r.status]}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      {(() => {
                        const needsAdmin =
                          Boolean(r.requiresAdminApproval) ||
                          r.role === 'hr_manager' ||
                          r.role === 'sr_pm' ||
                          r.role === 'jr_pm' ||
                          r.departmentSlug === 'hr';
                        const isSelf = r.uid === user?.uid;
                        const canActOnRow =
                          canApprove && r.status === 'pending' && (isAdmin || (!needsAdmin && !isSelf));
                        if (canActOnRow) {
                          return (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === r.id}
                                onClick={() => decide(r.id, 'approved')}
                                className="inline-flex items-center gap-1 rounded-full bg-[#157547] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0f5d38] disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Approve
                              </button>
                              <button
                                type="button"
                                disabled={busyId === r.id}
                                onClick={() => {
                                  setRejectingReq(r);
                                  setRejectReason('');
                                  setRejectErr('');
                                }}
                                className="inline-flex items-center gap-1 rounded-full bg-[#c95959] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#a93b3b] disabled:opacity-50"
                              >
                                <XCircle className="h-3 w-3" /> Reject
                              </button>
                            </div>
                          );
                        }
                        if (r.status === 'pending' && (needsAdmin || isSelf) && !isAdmin) {
                          return (
                            <span className="inline-flex rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10.5px] font-bold text-indigo-700">
                              Pending Admin Approval
                            </span>
                          );
                        }
                        return (
                          <div className="text-[11px] text-[#738391]">
                            <div>{r.reviewedByName || (r.status === 'pending' ? 'Pending HR' : '—')}</div>
                            {r.reviewNote && (
                              <div
                                className={`mt-0.5 max-w-[200px] text-[10.5px] font-semibold ${
                                  r.status === 'rejected' ? 'text-rose-700' : 'text-[#556776]'
                                }`}
                              >
                                {r.status === 'rejected' ? 'Reason: ' : 'Note: '}
                                {r.reviewNote}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Compulsory Rejection Reason Modal */}
      {rejectingReq && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4"
          onClick={() => setRejectingReq(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void decide(rejectingReq.id, 'rejected', rejectReason);
            }}
            onClick={(e) => e.stopPropagation()}
            className="card-surface w-full max-w-md space-y-3 p-5"
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#edf1f4] pb-3">
              <div>
                <h3 className="text-[14.5px] font-bold text-[#16232e]">Reject Request — Reason Required</h3>
                <p className="mt-0.5 text-[11.5px] text-[#738391]">
                  <strong>{rejectingReq.displayName}</strong> ·{' '}
                  <span className="capitalize">{rejectingReq.type.replace(/_/g, ' ')}</span> ({rejectingReq.date}
                  {rejectingReq.endDate && rejectingReq.endDate !== rejectingReq.date ? ` → ${rejectingReq.endDate}` : ''})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRejectingReq(null)}
                aria-label="Close"
                className="rounded-lg p-1 text-[#738391] hover:bg-[#f1f5f9]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {rejectErr && (
              <div role="alert" className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {rejectErr}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">
                Rejection Reason <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows={3}
                autoFocus
                required
                maxLength={400}
                value={rejectReason}
                onChange={(e) => {
                  setRejectReason(e.target.value);
                  if (rejectErr) setRejectErr('');
                }}
                placeholder="Enter compulsory reason for rejecting this request..."
                className="field-input text-xs"
              />
              <p className="mt-1 text-[10.5px] text-[#738391]">
                Employee ko notification aur request history mein ye reason dikhega.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setRejectingReq(null)} className="btn-secondary">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === rejectingReq.id || rejectReason.trim().length < 2}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#c95959] px-4 py-2 text-xs font-bold text-white hover:bg-[#a93b3b] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <XCircle className="h-3.5 w-3.5" />
                {busyId === rejectingReq.id ? 'Rejecting…' : 'Confirm Reject'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
