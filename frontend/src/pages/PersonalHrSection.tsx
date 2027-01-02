import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Plus,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { DateInputDMY } from '../components/DateInputDMY';
import { broadcastTaskSync, subscribeTaskSync } from '../components/liveSync';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import type { AttendanceRecord, HrRequestRecord, HrRequestType, RegularizationBreakEntry } from '../types';

const REGULARIZATION_REASONS = [
  'Forgot to mark IN',
  'Forgot to mark OUT',
  'Incorrect IN time',
  'Incorrect OUT time',
  'Incorrect or missing break',
  'Incorrect attendance status',
  'Other correction',
] as const;

function hmTo12h(hm?: string | null): string {
  if (!hm) return '—';
  const m = String(hm).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return hm;
  let h = Number(m[1]);
  const min = m[2];
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${min} ${ampm}`;
}

function isoToIstHmLocal(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const hh = parts.find((p) => p.type === 'hour')?.value || '00';
  const mm = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${hh === '24' ? '00' : hh}:${mm}`;
}

function formatLongDate(isoDate?: string): string {
  if (!isoDate) return '—';
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoDate;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function formatIstTimestamp(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const datePart = d.toLocaleDateString('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart}, ${timePart} IST`;
}

function fmtMins(mins?: number | null): string {
  const m = Math.max(0, Math.round(mins || 0));
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h > 0 ? `${h}h ${String(r).padStart(2, '0')}m` : `${r}m`;
}

function hmToMins(hm?: string | null): number | null {
  if (!hm) return null;
  const m = String(hm).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function extractBreaksFromRec(rec?: AttendanceRecord | null): RegularizationBreakEntry[] {
  if (!rec || !Array.isArray(rec.punches)) return [];
  const out: RegularizationBreakEntry[] = [];
  let start: string | null = null;
  for (const p of rec.punches) {
    if (p.action === 'break') start = isoToIstHmLocal(p.timestamp);
    else if (p.action === 'break_end' && start) {
      const end = isoToIstHmLocal(p.timestamp);
      if (end) out.push({ start, end });
      start = null;
    }
  }
  return out;
}

function calcBreaksMins(breaks?: RegularizationBreakEntry[]): number {
  if (!Array.isArray(breaks)) return 0;
  return breaks.reduce((sum, b) => {
    const s = hmToMins(b.start);
    const e = hmToMins(b.end);
    return s !== null && e !== null && e > s ? sum + (e - s) : sum;
  }, 0);
}

function formatBreaksText(breaks?: RegularizationBreakEntry[], fallbackMins?: number): string {
  if (Array.isArray(breaks) && breaks.length > 0) {
    const valid = breaks.filter((b) => b.start && b.end);
    if (valid.length > 0) {
      return `breaks ${valid.map((b) => `${hmTo12h(b.start)}–${hmTo12h(b.end)}`).join(', ')}`;
    }
  }
  if ((fallbackMins || 0) > 0) return `break ${fallbackMins}m`;
  return '';
}

function calcWorkedMins(inHm?: string | null, outHm?: string | null, breakMins = 0): number | null {
  const s = hmToMins(inHm);
  const e = hmToMins(outHm);
  if (s === null || e === null || e <= s) return null;
  return Math.max(0, e - s - breakMins);
}

function statusLabelForRec(rec?: AttendanceRecord | null): string {
  if (!rec) return 'Absent · Not marked IN';
  if (rec.isHoliday) return `Holiday${rec.holidayName ? ` · ${rec.holidayName}` : ''}`;
  if (rec.isSunday && rec.status === 'not_marked') return 'Sunday · Auto Full Day';
  if (rec.dayStatus === 'full_day') return 'Full Day';
  if (rec.dayStatus === 'half_day') return 'Half Day';
  if (rec.dayStatus === 'short_day') return 'Short Day';
  if (rec.dayStatus === 'in_progress') return 'Working';
  if (rec.status === 'not_marked') return 'Absent · Not marked IN';
  return 'Absent';
}

const STATUS_BADGE: Record<HrRequestRecord['status'], string> = {
  pending: 'bg-[#fdf4df] text-[#9b6b12]',
  approved: 'bg-[#e4f3ea] text-[#177045]',
  rejected: 'bg-[#fbeaea] text-[#b43c3c]',
};

export function HrRequestFormPage({ type }: { type: HrRequestType }) {
  const { user } = useAuth();
  const [requests, setRequests] = useState<HrRequestRecord[]>([]);
  const [attendanceHistory, setAttendanceHistory] = useState<AttendanceRecord[]>([]);
  const [showRegModal, setShowRegModal] = useState(false);
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [subType, setSubType] = useState<string>(type === 'leave' ? 'Casual Leave' : REGULARIZATION_REASONS[0]);
  const [requestedIn, setRequestedIn] = useState('');
  const [requestedOut, setRequestedOut] = useState('');
  const [requestedStatus, setRequestedStatus] = useState('');
  const [breakRows, setBreakRows] = useState<RegularizationBreakEntry[]>([{ start: '', end: '' }]);
  const [hours, setHours] = useState(4);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [modalErr, setModalErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [res, att] = await Promise.all([
        api.hrRequests.me(),
        type === 'regularization' ? api.attendanceMe().catch(() => null) : Promise.resolve(null),
      ]);
      setRequests(res.requests.filter((r) => r.type === type));
      if (att) {
        const list = Array.isArray(att.history) ? [...att.history] : [];
        if (att.today && !list.some((x) => x.date === att.today.date)) list.push(att.today);
        setAttendanceHistory(list);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load requests.');
    }
  }, [type]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!showRegModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowRegModal(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showRegModal]);

  const recordedForSelectedDate = useMemo(
    () => attendanceHistory.find((a) => a.date === date) || null,
    [attendanceHistory, date]
  );

  const recordedBreaks = useMemo(() => extractBreaksFromRec(recordedForSelectedDate), [recordedForSelectedDate]);
  const validBreakRows = useMemo(
    () =>
      breakRows.filter((b) => {
        const s = hmToMins(b.start);
        const e = hmToMins(b.end);
        return s !== null && e !== null && e > s;
      }),
    [breakRows]
  );
  const proposedBreakMins = useMemo(() => calcBreaksMins(validBreakRows), [validBreakRows]);
  const proposedWorkedMins = useMemo(
    () => calcWorkedMins(requestedIn, requestedOut, proposedBreakMins),
    [requestedIn, requestedOut, proposedBreakMins]
  );

  const openNewRegModal = () => {
    setModalErr('');
    setErr('');
    setMsg('');
    const todayIso = new Date().toISOString().slice(0, 10);
    setDate(todayIso);
    setSubType(REGULARIZATION_REASONS[0]);
    const rec = attendanceHistory.find((a) => a.date === todayIso) || null;
    setRequestedIn(isoToIstHmLocal(rec?.inTime) || '');
    setRequestedOut(isoToIstHmLocal(rec?.outTime) || '');
    setRequestedStatus('');
    const exBreaks = extractBreaksFromRec(rec);
    setBreakRows(exBreaks.length > 0 ? exBreaks : [{ start: '', end: '' }]);
    setReason('');
    setShowRegModal(true);
  };

  const title =
    type === 'regularization'
      ? 'Attendance Regularization'
      : type === 'leave'
        ? 'Leave Applications'
        : 'Comp-Off Requests';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setModalErr('');
    setMsg('');
    if (type === 'regularization') {
      if (!requestedIn && subType !== 'Incorrect attendance status' && subType !== 'Incorrect or missing break') {
        setModalErr('Please enter the proposed IN time.');
        return;
      }
      if (reason.trim().length < 3) {
        setModalErr('Please enter a brief reason (minimum 3 characters).');
        return;
      }
    }
    setBusy(true);
    try {
      await api.hrRequests.create({
        type,
        date,
        endDate: type === 'leave' ? endDate : undefined,
        subType: type !== 'comp_off' ? subType : undefined,
        requestedIn: type === 'regularization' && requestedIn ? requestedIn : undefined,
        requestedOut: type === 'regularization' && requestedOut ? requestedOut : undefined,
        requestedBreaks: type === 'regularization' && validBreakRows.length > 0 ? validBreakRows : undefined,
        requestedBreakMinutes:
          type === 'regularization' && validBreakRows.length > 0 ? proposedBreakMins : undefined,
        requestedStatus:
          type === 'regularization' && subType === 'Incorrect attendance status' && requestedStatus
            ? requestedStatus
            : undefined,
        hours: type === 'comp_off' ? Number(hours) : undefined,
        reason: reason.trim(),
      });
      setReason('');
      setBreakRows([{ start: '', end: '' }]);
      setShowRegModal(false);
      setMsg(
        type === 'regularization'
          ? 'Regularization request submitted. It will be applied only after approval.'
          : `${title} submitted and sent to HR & Attendance Approvals.`
      );
      broadcastTaskSync();
      await load();
    } catch (e) {
      const text = e instanceof Error ? e.message : 'Submission failed.';
      if (type === 'regularization') setModalErr(text);
      else setErr(text);
    } finally {
      setBusy(false);
    }
  };

  if (type === 'regularization') {
    const isEscalatedUser =
      user?.role === 'hr_manager' || user?.role === 'sr_pm' || user?.role === 'jr_pm';

    return (
      <div className="space-y-4">
        {/* Top info notice banner matching screenshot */}
        <div className="rounded-xl border border-[#dce3e9] bg-[#f4f7fa] px-4 py-3 text-[12px] leading-relaxed text-[#475569] dark:border-[#2a3b4c] dark:bg-[#13202c] dark:text-[#cbd5e1]">
          Use a regularization when attendance was forgotten or recorded wrongly. It goes directly to{' '}
          <strong className="font-bold text-[#16232e] dark:text-white">
            {isEscalatedUser ? 'Admin' : 'HR'}
          </strong>{' '}
          for review — no reporting-manager step. Submitting changes nothing — the correction is applied only after final
          approval, with the original record kept in the audit history. Nobody approves their own request.
        </div>

        {err && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
            <AlertCircle className="h-4 w-4" />
            {err}
          </div>
        )}
        {msg && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4" />
            {msg}
          </div>
        )}

        {/* Request a regularization card with New request... button */}
        <div className="card-surface flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <h2 className="text-[15px] font-bold text-[#16232e] dark:text-white">Request a regularization</h2>
            <p className="mt-0.5 text-[12px] text-[#738391] dark:text-[#94a3b8]">
              Goes straight to <strong>{isEscalatedUser ? 'Admin' : 'HR'}</strong> for review. Dates within the last 60 days; older corrections: contact HR.
            </p>
          </div>
          <button
            type="button"
            onClick={openNewRegModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f4c5c] px-4 py-2 text-[12.5px] font-bold text-white shadow-sm transition hover:bg-[#0b3b48] dark:bg-[#1e6073] dark:hover:bg-[#27778f]"
          >
            New request...
          </button>
        </div>

        {/* My regularization requests rich cards */}
        <div className="card-surface p-5">
          <div className="mb-4 border-b-2 border-[#0f4c5c] pb-2 inline-block text-[14.5px] font-bold text-[#16232e] dark:border-[#4fa3ba] dark:text-white">
            My regularization requests
          </div>

          {requests.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#dce3e9] p-10 text-center text-xs text-[#738391] dark:border-[#2a3b4c]">
              No regularization requests submitted yet. Click <strong>New request...</strong> above to request a correction.
            </div>
          ) : (
            <div className="space-y-4">
              {requests.map((r) => {
                const snap = r.recordedSnapshot;
                const reqBreakStr = formatBreaksText(r.requestedBreaks, r.requestedBreakMinutes);
                const reqWorked = calcWorkedMins(
                  r.requestedIn,
                  r.requestedOut,
                  r.requestedBreakMinutes ?? calcBreaksMins(r.requestedBreaks)
                );
                const snapBreakStr = formatBreaksText(snap?.breaks, snap?.breakMinutes);
                const isHistoryOpen = Boolean(expandedHistoryIds[r.id]);
                const needsAdmin =
                  Boolean(r.requiresAdminApproval) ||
                  r.role === 'hr_manager' ||
                  r.role === 'sr_pm' ||
                  r.role === 'jr_pm' ||
                  r.departmentSlug === 'hr';
                const reviewLabel = needsAdmin ? 'Admin review' : 'HR review';

                return (
                  <div
                    key={r.id}
                    className="rounded-2xl border border-[#e3e9ee] bg-white p-5 dark:border-[#2a3b4c] dark:bg-[#14222f]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-[14px] font-bold text-[#16232e] dark:text-white">
                          {formatLongDate(r.date)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#738391] dark:text-[#94a3b8]">
                          {r.subType || 'Regularization'} · submitted {formatIstTimestamp(r.createdAt)}
                        </div>
                      </div>
                      <span
                        className={`inline-flex rounded-full px-3 py-1 text-[11px] font-bold ${
                          r.status === 'approved'
                            ? 'bg-[#e4f3ea] text-[#177045] dark:bg-emerald-500/20 dark:text-emerald-300'
                            : r.status === 'rejected'
                              ? 'bg-[#fbeaea] text-[#b43c3c] dark:bg-rose-500/20 dark:text-rose-300'
                              : 'bg-[#fdf4df] text-[#9b6b12] dark:bg-amber-500/20 dark:text-amber-300'
                        }`}
                      >
                        {r.status === 'approved'
                          ? 'Approved'
                          : r.status === 'rejected'
                            ? 'Rejected'
                            : needsAdmin
                              ? 'Pending Admin Approval'
                              : 'Pending HR Review'}
                      </span>
                    </div>

                    <div className="mt-4 grid gap-4 text-[12.5px] md:grid-cols-2">
                      <div className="space-y-3">
                        <div>
                          <div className="text-[10.5px] font-semibold text-[#738391] dark:text-[#94a3b8]">Employee</div>
                          <div className="mt-0.5 font-medium text-[#16232e] dark:text-[#f1f5f9]">{r.displayName}</div>
                        </div>
                        <div>
                          <div className="text-[10.5px] font-semibold text-[#738391] dark:text-[#94a3b8]">Request</div>
                          <div className="mt-0.5 font-medium text-[#16232e] dark:text-[#f1f5f9]">
                            {r.subType || 'Attendance correction'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10.5px] font-semibold text-[#738391] dark:text-[#94a3b8]">
                            Requested correction
                          </div>
                          <div className="mt-0.5 font-bold text-[#16232e] dark:text-white">
                            IN {hmTo12h(r.requestedIn)} · OUT {hmTo12h(r.requestedOut)}
                            {reqBreakStr ? ` · ${reqBreakStr}` : ''}
                          </div>
                          {reqWorked !== null && (
                            <div className="text-[11px] text-[#738391] dark:text-[#94a3b8]">
                              would be {fmtMins(reqWorked)} worked
                            </div>
                          )}
                          {r.requestedStatus && (
                            <div className="text-[11px] text-[#4e6c87] dark:text-[#93c5fd]">
                              Requested status: {r.requestedStatus.replace(/_/g, ' ')}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="space-y-3">
                        <div>
                          <div className="text-[10.5px] font-semibold text-[#738391] dark:text-[#94a3b8]">Date</div>
                          <div className="mt-0.5 font-medium text-[#16232e] dark:text-[#f1f5f9]">
                            {formatLongDate(r.date)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10.5px] font-semibold text-[#738391] dark:text-[#94a3b8]">
                            Recorded (at submission)
                          </div>
                          <div className="mt-0.5 font-medium text-[#16232e] dark:text-[#f1f5f9]">
                            {snap
                              ? `IN ${hmTo12h(snap.inTime)} · OUT ${hmTo12h(snap.outTime)}${snapBreakStr ? ` · ${snapBreakStr}` : ''}`
                              : '—'}
                          </div>
                          {snap && (
                            <div className="text-[11px] text-[#738391] dark:text-[#94a3b8]">
                              {snap.statusLabel || 'Recorded'}
                              {(snap.loggedMinutes || 0) > 0 ? ` · worked ${fmtMins(snap.loggedMinutes)}` : ''}
                            </div>
                          )}
                        </div>
                        <div>
                          <div className="text-[10.5px] font-semibold text-[#738391] dark:text-[#94a3b8]">Reason</div>
                          <div className="mt-0.5 whitespace-pre-wrap text-[#16232e] dark:text-[#e2e8f0]">{r.reason}</div>
                        </div>
                      </div>
                    </div>

                    {/* Review Status Banner */}
                    {r.status !== 'pending' && (
                      <div
                        className={`mt-4 rounded-xl border px-3.5 py-2.5 text-[11.5px] ${
                          r.status === 'approved'
                            ? 'border-[#b9e2c9] bg-[#eef8f2] text-[#175b39] dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-emerald-200'
                            : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                              r.status === 'approved'
                                ? 'bg-white text-[#177045] dark:bg-emerald-900/60 dark:text-emerald-200'
                                : 'bg-white text-rose-700 dark:bg-rose-900/60 dark:text-rose-200'
                            }`}
                          >
                            {reviewLabel}
                          </span>
                          <span className="font-semibold">
                            {r.status === 'approved' ? 'Approved' : 'Rejected'} by {r.reviewedByName || 'Reviewer'}
                            {r.reviewedAt ? ` · ${formatIstTimestamp(r.reviewedAt)}` : ''}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] opacity-90">
                          {r.status === 'approved'
                            ? 'Correction applied to the attendance record (audit entry kept; original times unchanged).'
                            : `Reason: ${r.reviewNote || 'No reason provided.'}`}
                        </div>
                      </div>
                    )}

                    {/* Expandable History Accordion */}
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedHistoryIds((prev) => ({ ...prev, [r.id]: !prev[r.id] }))
                      }
                      className="mt-3 inline-flex items-center gap-1 text-[11.5px] font-bold text-[#0f4c5c] hover:underline dark:text-[#67c1d6]"
                    >
                      {isHistoryOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      History
                    </button>
                    {isHistoryOpen && (
                      <div className="mt-2 space-y-1.5 rounded-xl border border-[#e3e9ee] bg-[#f8fafc] p-3 text-[11px] dark:border-[#2a3b4c] dark:bg-[#101a24]">
                        {(r.history && r.history.length > 0
                          ? r.history
                          : [
                              {
                                action: 'Submitted',
                                actorName: r.displayName,
                                note: r.subType || null,
                                timestamp: r.createdAt,
                              },
                              ...(r.reviewedAt
                                ? [
                                    {
                                      action: r.status === 'approved' ? 'Approved' : 'Rejected',
                                      actorName: r.reviewedByName || 'Reviewer',
                                      note: r.reviewNote || null,
                                      timestamp: r.reviewedAt,
                                    },
                                  ]
                                : []),
                            ]
                        ).map((h, idx) => (
                          <div key={idx} className="flex flex-wrap items-center justify-between gap-2 text-[#475569] dark:text-[#cbd5e1]">
                            <span>
                              <strong className="text-[#16232e] dark:text-white">{h.action}</strong> by {h.actorName}
                              {h.note ? ` — ${h.note}` : ''}
                            </span>
                            <span className="text-[10.5px] text-[#738391]">{formatIstTimestamp(h.timestamp)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Request Attendance Regularization Modal */}
        {showRegModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/55 p-4"
            onClick={() => setShowRegModal(false)}
          >
            <form
              onSubmit={submit}
              onClick={(e) => e.stopPropagation()}
              className="card-surface max-h-[92vh] w-full max-w-[540px] space-y-4 overflow-y-auto p-6"
            >
              <div className="flex items-center justify-between border-b border-[#edf1f4] pb-3 dark:border-[#2a3b4c]">
                <h3 className="text-[15px] font-bold text-[#16232e] dark:text-white">
                  Request Attendance Regularization
                </h3>
                <button
                  type="button"
                  onClick={() => setShowRegModal(false)}
                  aria-label="Close"
                  className="rounded-lg p-1 text-[#738391] hover:bg-[#f1f5f9] dark:hover:bg-[#233240]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {modalErr && (
                <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{modalErr}</span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11.5px] font-semibold text-[#334155] dark:text-[#cbd5e1]">
                    Attendance date <span className="text-rose-500">*</span>
                  </label>
                  <DateInputDMY
                    required
                    value={date}
                    max={new Date().toISOString().slice(0, 10)}
                    onChange={(iso) => {
                      setDate(iso);
                      const rec = attendanceHistory.find((a) => a.date === iso) || null;
                      setRequestedIn(isoToIstHmLocal(rec?.inTime) || '');
                      setRequestedOut(isoToIstHmLocal(rec?.outTime) || '');
                      const bks = extractBreaksFromRec(rec);
                      setBreakRows(bks.length > 0 ? bks : [{ start: '', end: '' }]);
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-semibold text-[#334155] dark:text-[#cbd5e1]">
                    What needs correcting? <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={subType}
                    onChange={(e) => setSubType(e.target.value)}
                    className="field-input text-xs"
                  >
                    {REGULARIZATION_REASONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Recorded attendance preview box */}
              <div className="rounded-xl border border-[#e3e9ee] bg-[#f4f7fa] px-4 py-3 text-[12px] dark:border-[#2a3b4c] dark:bg-[#13202c]">
                <div className="font-bold text-[#16232e] dark:text-white">
                  Recorded attendance — {formatLongDate(date)}
                </div>
                <div className="mt-1 text-[#334155] dark:text-[#cbd5e1]">
                  IN {hmTo12h(isoToIstHmLocal(recordedForSelectedDate?.inTime))} · OUT{' '}
                  {hmTo12h(isoToIstHmLocal(recordedForSelectedDate?.outTime))}
                  {recordedBreaks.length > 0
                    ? ` · ${formatBreaksText(recordedBreaks)}`
                    : ''}
                </div>
                <div className="mt-0.5 text-[11px] text-[#738391] dark:text-[#94a3b8]">
                  Status: {statusLabelForRec(recordedForSelectedDate)}
                  {(recordedForSelectedDate?.loggedMinutes || 0) > 0
                    ? ` · worked ${fmtMins(recordedForSelectedDate?.loggedMinutes)}`
                    : ''}
                </div>
              </div>

              {/* Proposed Correction (IST) */}
              <div>
                <div className="mb-2 text-[12px] font-bold text-[#16232e] dark:text-white">
                  Proposed Correction (IST)
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11.5px] font-semibold text-[#334155] dark:text-[#cbd5e1]">
                      IN {subType !== 'Incorrect attendance status' && subType !== 'Incorrect or missing break' && <span className="text-rose-500">*</span>}
                    </label>
                    <input
                      type="time"
                      value={requestedIn}
                      onChange={(e) => setRequestedIn(e.target.value)}
                      className="field-input text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11.5px] font-semibold text-[#334155] dark:text-[#cbd5e1]">
                      OUT
                    </label>
                    <input
                      type="time"
                      value={requestedOut}
                      onChange={(e) => setRequestedOut(e.target.value)}
                      className="field-input text-xs"
                    />
                  </div>
                </div>
                {subType === 'Incorrect attendance status' && (
                  <div className="mt-3">
                    <label className="mb-1 block text-[11.5px] font-semibold text-[#334155] dark:text-[#cbd5e1]">
                      Requested Status
                    </label>
                    <select
                      value={requestedStatus}
                      onChange={(e) => setRequestedStatus(e.target.value)}
                      className="field-input text-xs"
                    >
                      <option value="">-- Select status --</option>
                      <option value="full_day">Full Day</option>
                      <option value="half_day">Half Day</option>
                      <option value="short_day">Short Day</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Breaks section with multiple dynamic rows */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[12px] font-bold text-[#16232e] dark:text-white">Breaks</span>
                  {proposedWorkedMins !== null && (
                    <span className="text-[11px] font-semibold text-[#0f4c5c] dark:text-[#67c1d6]">
                      Total break: {fmtMins(proposedBreakMins)} · would be {fmtMins(proposedWorkedMins)} worked
                    </span>
                  )}
                </div>
                <div className="space-y-2">
                  {breakRows.map((row, idx) => (
                    <div
                      key={idx}
                      className="flex items-end gap-2 rounded-xl border border-[#e3e9ee] bg-[#fafbfc] p-2.5 dark:border-[#2a3b4c] dark:bg-[#13202c]"
                    >
                      <span className="mb-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#e8edf1] text-[10.5px] font-bold text-[#475569] dark:bg-[#233240] dark:text-[#cbd5e1]">
                        {idx + 1}
                      </span>
                      <div className="flex-1">
                        <label className="mb-1 block text-[10.5px] font-semibold text-[#556776] dark:text-[#94a3b8]">
                          Break start
                        </label>
                        <input
                          type="time"
                          value={row.start}
                          onChange={(e) =>
                            setBreakRows((prev) =>
                              prev.map((b, i) => (i === idx ? { ...b, start: e.target.value } : b))
                            )
                          }
                          className="field-input py-1.5 text-xs"
                        />
                      </div>
                      <div className="flex-1">
                        <label className="mb-1 block text-[10.5px] font-semibold text-[#556776] dark:text-[#94a3b8]">
                          Break end
                        </label>
                        <input
                          type="time"
                          value={row.end}
                          onChange={(e) =>
                            setBreakRows((prev) =>
                              prev.map((b, i) => (i === idx ? { ...b, end: e.target.value } : b))
                            )
                          }
                          className="field-input py-1.5 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setBreakRows((prev) =>
                            prev.length <= 1 ? [{ start: '', end: '' }] : prev.filter((_, i) => i !== idx)
                          )
                        }
                        title="Remove break"
                        className="mb-1 rounded-lg border border-[#dce3e9] bg-white p-2 text-[#64748b] hover:bg-rose-50 hover:text-rose-600 dark:border-[#334a5e] dark:bg-[#1b2936] dark:text-[#cbd5e1] dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setBreakRows((prev) => [...prev, { start: '', end: '' }])}
                  className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-bold text-[#0f4c5c] hover:underline dark:text-[#67c1d6]"
                >
                  <Plus className="h-3.5 w-3.5" /> Add a Break
                </button>
              </div>

              {/* Reason */}
              <div>
                <label className="mb-1 block text-[11.5px] font-semibold text-[#334155] dark:text-[#cbd5e1]">
                  Reason <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="What happened? (shown to HR)"
                  className="field-input text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-[#edf1f4] pt-3 dark:border-[#2a3b4c]">
                <button type="button" onClick={() => setShowRegModal(false)} className="btn-secondary">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[#0f4c5c] px-5 py-2 text-xs font-bold text-white hover:bg-[#0b3b48] disabled:opacity-50 dark:bg-[#1e6073] dark:hover:bg-[#27778f]"
                >
                  {busy ? 'Submitting…' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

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
              {type === 'leave' ? 'Start Date' : 'Worked Date'}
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
                          IN {hmTo12h(r.requestedIn)} · OUT {hmTo12h(r.requestedOut)}
                          {formatBreaksText(r.requestedBreaks, r.requestedBreakMinutes)
                            ? ` · ${formatBreaksText(r.requestedBreaks, r.requestedBreakMinutes)}`
                            : ''}
                          {(() => {
                            const wm = calcWorkedMins(
                              r.requestedIn,
                              r.requestedOut,
                              r.requestedBreakMinutes ?? calcBreaksMins(r.requestedBreaks)
                            );
                            return wm !== null ? ` (${fmtMins(wm)})` : '';
                          })()}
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
