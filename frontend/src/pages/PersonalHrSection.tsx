import { AlertCircle, CheckCircle2, Clock, XCircle } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { RoleBadge } from '../components/RoleBadge';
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
        hours: type === 'comp_off' ? Number(hours) : undefined,
        reason: reason.trim(),
      });
      setReason('');
      setMsg(`${title} submitted and sent to HR & Attendance Approvals.`);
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
            <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="field-input text-xs" />
          </div>

          {type === 'leave' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">End Date</label>
                <input type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} className="field-input text-xs" />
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
            </>
          )}

          {type === 'comp_off' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Extra Hours Worked</label>
              <input type="number" min={1} max={16} step={0.5} value={hours} onChange={(e) => setHours(Number(e.target.value))} className="field-input text-xs" />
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
                      {r.type === 'regularization' && `${r.requestedIn || '—'} – ${r.requestedOut || '—'}`}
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
                      {r.reviewedByName ? `${r.reviewedByName}${r.reviewNote ? ` ("${r.reviewNote}")` : ''}` : 'Pending HR'}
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
  const [requests, setRequests] = useState<HrRequestRecord[]>([]);
  const [canApprove, setCanApprove] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.hrRequests.approvals();
      setCanApprove(res.canApprove);
      setRequests(res.requests);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load approvals.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const decide = async (id: string, status: 'approved' | 'rejected') => {
    setErr('');
    setMsg('');
    try {
      await api.hrRequests.decide(id, status);
      setMsg(`Request ${status}.`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Action blocked.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="card-surface p-5">
        <h2 className="text-[15px] font-bold text-[#16232e]">HR &amp; Attendance Approvals</h2>
        <p className="mt-0.5 text-xs text-[#738391]">
          {canApprove
            ? 'HR Manager / Admin queue: Approve or reject Regularization, Leave, and Comp-Off requests across all departments.'
            : 'Showing only your own submitted requests (other employees’ HR records are strictly protected).'}
        </p>
      </div>

      {err && <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800"><AlertCircle className="h-4 w-4" />{err}</div>}
      {msg && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800"><CheckCircle2 className="h-4 w-4" />{msg}</div>}

      <div className="card-surface overflow-hidden">
        {requests.length === 0 ? (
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
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-3">
                      <div className="font-semibold text-[#16232e]">{r.displayName}</div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <RoleBadge role={r.role} />
                        <span className="text-[10.5px] text-[#738391]">{r.departmentSlug}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 capitalize font-medium text-[#2c3f4e]">{r.type.replace(/_/g, ' ')}</td>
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
                      {canApprove && r.status === 'pending' ? (
                        <div className="flex items-center gap-1.5">
                          <button type="button" onClick={() => decide(r.id, 'approved')} className="inline-flex items-center gap-1 rounded-full bg-[#157547] px-2.5 py-1 text-[11px] font-semibold text-white">
                            <CheckCircle2 className="h-3 w-3" /> Approve
                          </button>
                          <button type="button" onClick={() => decide(r.id, 'rejected')} className="inline-flex items-center gap-1 rounded-full bg-[#c95959] px-2.5 py-1 text-[11px] font-semibold text-white">
                            <XCircle className="h-3 w-3" /> Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-[#738391]">{r.reviewedByName || '—'}</span>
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
