import { AlertCircle, Calculator, CalendarDays, CheckCircle2, Clock, Eye, Lock, Pencil, RefreshCw, ShieldAlert, User, Users, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { MonthPicker } from '../components/MonthPicker';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import {
  calcAttendanceDayStatus,
  DAY_STATUS_META,
  FULL_DAY_MINUTES,
  HALF_DAY_MINUTES,
  type AttendanceAction,
  type AttendanceDayStatus,
  type AttendanceRecord,
  type AttendanceStatus,
  type EmployeeLeaveMonthSummary,
  type EmployeeMonthlyRecordResponse,
  isSundayDateKey,
} from '../types';

function fmtTime(iso?: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function isoToTimeInput(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function timeInputToIso(dateStr: string, hhmm: string): string | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const d = new Date(`${dateStr}T${hhmm}:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function fmtMins(m: number) {
  const safe = Math.max(0, Math.round(m || 0));
  const h = Math.floor(safe / 60);
  const rem = safe % 60;
  return h > 0 ? `${h}h ${rem}m` : `${rem}m`;
}

function getDayStatus(rec: AttendanceRecord): AttendanceDayStatus {
  return rec.dayStatus ?? calcAttendanceDayStatus(rec.loggedMinutes || 0, rec.status);
}

const STATUS_BADGE: Record<AttendanceStatus, { label: string; cls: string }> = {
  in: { label: 'Marked IN', cls: 'bg-[#e4f3ea] text-[#157547]' },
  on_break: { label: 'On Break', cls: 'bg-[#fdf1e8] text-[#a05a2c]' },
  out: { label: 'Marked OUT', cls: 'bg-[#e8f0f6] text-[#3b5973]' },
  not_marked: { label: 'Not Marked', cls: 'bg-[#f1f4f7] text-[#6d7f8e]' },
};

export function AttendancePage({ mode }: { mode: 'personal' | 'overview' }) {
  const { user } = useAuth();
  const [today, setToday] = useState<AttendanceRecord | null>(null);
  const [history, setHistory] = useState<AttendanceRecord[]>([]);
  const [sheetDate, setSheetDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [sheetView, setSheetView] = useState<'daily' | 'monthly' | 'employee'>('daily');
  const [sheetMonth, setSheetMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [overview, setOverview] = useState<{
    date: string;
    month?: string;
    records: AttendanceRecord[];
    leaveSummaries?: Record<string, EmployeeLeaveMonthSummary>;
  } | null>(null);
  const [monthlySummaries, setMonthlySummaries] = useState<EmployeeLeaveMonthSummary[]>([]);
  const [selectedEmpUid, setSelectedEmpUid] = useState('');
  const [empRecord, setEmpRecord] = useState<EmployeeMonthlyRecordResponse | null>(null);
  const [empLoading, setEmpLoading] = useState(false);
  const [probationBusyUid, setProbationBusyUid] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [punching, setPunching] = useState(false);

  // Edit modal state (HR & Admin ONLY)
  const [editing, setEditing] = useState<AttendanceRecord | null>(null);
  const [editStatus, setEditStatus] = useState<AttendanceStatus>('in');
  const [editIn, setEditIn] = useState('');
  const [editOut, setEditOut] = useState('');
  const [editMins, setEditMins] = useState(0);
  const [autoCalc, setAutoCalc] = useState(true);
  const [editNote, setEditNote] = useState('');
  const [saving, setSaving] = useState(false);

  // Manual Paid Leave Left modal state (HR & Admin ONLY)
  const [kpiModalKey, setKpiModalKey] = useState<'total' | 'fullDay' | 'halfDay' | 'absent' | 'in' | 'onBreak' | 'out' | null>(null);
  const [editingPaidLeave, setEditingPaidLeave] = useState<{
    uid: string;
    displayName: string;
    month: string;
    currentVal: number;
    isManual: boolean;
  } | null>(null);
  const [paidLeaveInput, setPaidLeaveInput] = useState('0');
  const [savingPaidLeave, setSavingPaidLeave] = useState(false);

  const openPaidLeaveEdit = (ls: EmployeeLeaveMonthSummary) => {
    setEditingPaidLeave({
      uid: ls.uid,
      displayName: ls.displayName,
      month: ls.month,
      currentVal: ls.paidLeaveRemaining,
      isManual: Boolean(ls.manualPaidLeaveOverride),
    });
    setPaidLeaveInput(String(ls.paidLeaveRemaining));
    setError('');
  };

  const handleSavePaidLeave = async (paidLeaveLeft: number | null) => {
    if (!editingPaidLeave) return;
    setSavingPaidLeave(true);
    setError('');
    setMsg('');
    try {
      const res = await api.updateEmployeePaidLeave(
        editingPaidLeave.uid,
        editingPaidLeave.month,
        paidLeaveLeft
      );
      setMsg(
        paidLeaveLeft === null
          ? `Reset Paid Leave Left for ${editingPaidLeave.displayName} (${editingPaidLeave.month}) back to auto (${res.summary.paidLeaveRemaining}).`
          : `Updated Paid Leave Left for ${editingPaidLeave.displayName} (${editingPaidLeave.month}) to ${res.summary.paidLeaveRemaining}.`
      );
      setEditingPaidLeave(null);
      await load(true);
      if (sheetView === 'employee' && selectedEmpUid === editingPaidLeave.uid) {
        await loadEmpRecord(editingPaidLeave.uid, sheetMonth);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update Paid Leave Left.');
    } finally {
      setSavingPaidLeave(false);
    }
  };

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      if (mode === 'personal') {
        const res = await api.attendanceMe();
        setToday(res.today);
        setHistory(res.history);
      } else {
        const [res, mRes] = await Promise.all([
          api.attendanceOverview(sheetDate),
          api.attendanceMonthly(sheetMonth),
        ]);
        setOverview(res);
        setMonthlySummaries(mRes.summaries);
        if (!selectedEmpUid && mRes.summaries.length > 0) {
          setSelectedEmpUid(mRes.summaries[0].uid);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load attendance.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [mode, sheetDate, sheetMonth, selectedEmpUid, user?.uid]);

  const loadEmpRecord = useCallback(async (uid: string, month: string) => {
    if (!uid) return;
    setEmpLoading(true);
    try {
      const data = await api.attendanceEmployeeRecord(uid, month);
      setEmpRecord(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load employee record.');
    } finally {
      setEmpLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'overview' && sheetView === 'employee' && selectedEmpUid) {
      void loadEmpRecord(selectedEmpUid, sheetMonth);
    }
  }, [mode, sheetView, selectedEmpUid, sheetMonth, loadEmpRecord]);

  const handleToggleProbation = async (emp: EmployeeLeaveMonthSummary) => {
    setProbationBusyUid(emp.uid);
    setError('');
    setMsg('');
    try {
      const nextProb = !emp.isProbation;
      await api.updateEmployeeProbation(emp.uid, nextProb);
      setMsg(
        nextProb
          ? `${emp.displayName} marked on PROBATION (0 paid leave/month).`
          : `${emp.displayName} confirmed as REGULAR (+1 paid leave/month with carry-forward).`
      );
      await load(true);
      if (selectedEmpUid === emp.uid && sheetView === 'employee') {
        await loadEmpRecord(emp.uid, sheetMonth);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update probation status.');
    } finally {
      setProbationBusyUid(null);
    }
  };

  useEffect(() => {
    load();
  }, [load]);

  // Auto-refresh Attendance Sheet every 10s; personal view every 30s so logged time & Day Type stay live
  useEffect(() => {
    const intervalMs = mode === 'overview' ? 10000 : 30000;
    const id = setInterval(() => {
      if (!editing) load(true);
    }, intervalMs);
    return () => clearInterval(id);
  }, [mode, editing, load]);

  const handlePunch = async (action: AttendanceAction) => {
    setPunching(true);
    setError('');
    try {
      await api.attendancePunch(action);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Punch failed.');
    } finally {
      setPunching(false);
    }
  };

  const openEdit = (rec: AttendanceRecord) => {
    setEditing(rec);
    setEditStatus(rec.status);
    setEditIn(rec.status === 'not_marked' ? '' : isoToTimeInput(rec.inTime));
    setEditOut(rec.status === 'out' ? isoToTimeInput(rec.outTime) : '');
    setEditMins(rec.loggedMinutes || 0);
    setAutoCalc(!rec.manualLoggedOverride);
    setEditNote(rec.note || '');
    setError('');
    setMsg('');
  };

  const handleStatusChange = (nextStatus: AttendanceStatus) => {
    setEditStatus(nextStatus);
    if (nextStatus === 'not_marked') {
      setEditIn('');
      setEditOut('');
      setEditMins(0);
    } else if (nextStatus === 'in' || nextStatus === 'on_break') {
      setEditOut('');
      if (editing && !editing.manualLoggedOverride) {
        setEditMins(editing.loggedMinutes || 0);
      }
    }
  };

  // Live auto-calculated logged minutes & day status preview inside the Edit modal
  // Strictly calculates from IN / OUT ONLY when Status is "Marked OUT"!
  const editPreview = useMemo(() => {
    if (!editing) return { mins: 0, dayStatus: 'absent' as AttendanceDayStatus, invalidRange: false, breakMins: 0 };
    const breakMins = editing.breakMinutes || 0;
    if (editStatus === 'not_marked') {
      return { mins: 0, dayStatus: 'absent' as AttendanceDayStatus, invalidRange: false, breakMins };
    }
    if (autoCalc && editStatus === 'out' && editIn && editOut) {
      const inIso = timeInputToIso(editing.date, editIn);
      const outIso = timeInputToIso(editing.date, editOut);
      if (inIso && outIso) {
        const inMs = new Date(inIso).getTime();
        const outMs = new Date(outIso).getTime();
        if (outMs < inMs) {
          return { mins: 0, dayStatus: 'absent' as AttendanceDayStatus, invalidRange: true, breakMins };
        }
        const gross = Math.round((outMs - inMs) / 60000);
        const net = Math.max(0, gross - breakMins);
        return { mins: net, dayStatus: calcAttendanceDayStatus(net, editStatus), invalidRange: false, breakMins };
      }
    }
    const mins = Math.max(0, Number(editMins) || 0);
    return { mins, dayStatus: calcAttendanceDayStatus(mins, editStatus), invalidRange: false, breakMins };
  }, [editing, autoCalc, editIn, editOut, editMins, editStatus]);

  // Keep editMins input synced automatically ONLY when Status is Marked OUT and both IN & OUT are set
  useEffect(() => {
    if (!editing || !autoCalc || editStatus !== 'out') return;
    if (editIn && editOut && !editPreview.invalidRange) {
      setEditMins(editPreview.mins);
    }
  }, [editing, autoCalc, editStatus, editIn, editOut, editPreview.mins, editPreview.invalidRange]);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (editStatus === 'out' && editPreview.invalidRange) {
      setError('OUT time cannot be earlier than IN time.');
      return;
    }
    setSaving(true);
    setError('');
    setMsg('');
    try {
      const inIso = editStatus !== 'not_marked' && editIn ? timeInputToIso(editing.date, editIn) : null;
      const outIso = editStatus === 'out' && editOut ? timeInputToIso(editing.date, editOut) : null;
      const payload = editStatus === 'not_marked'
        ? {
            status: editStatus,
            inTime: null,
            outTime: null,
            loggedMinutes: 0,
            autoCalc: true,
            note: editNote.trim() || null,
          }
        : autoCalc && editStatus === 'out' && inIso && outIso
          ? {
              status: editStatus,
              inTime: inIso,
              outTime: outIso,
              autoCalc: true,
              note: editNote.trim() || null,
            }
          : {
              status: editStatus,
              inTime: inIso,
              outTime: null,
              loggedMinutes: Math.max(0, Number(editMins) || 0),
              autoCalc: autoCalc,
              note: editNote.trim() || null,
            };
      const res = await api.updateAttendance(editing.uid, editing.date, payload);
      const savedDay = DAY_STATUS_META[getDayStatus(res.record)].label;
      setMsg(`Updated ${editing.displayName} (${editing.date}) → ${fmtMins(res.record.loggedMinutes)} · ${savedDay}.`);
      setEditing(null);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update attendance.');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!kpiModalKey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setKpiModalKey(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kpiModalKey]);

  const summary = useMemo(() => {
    const recs = overview?.records || [];
    return {
      total: recs.length,
      in: recs.filter((r) => r.status === 'in').length,
      onBreak: recs.filter((r) => r.status === 'on_break').length,
      out: recs.filter((r) => r.status === 'out').length,
      fullDay: recs.filter((r) => getDayStatus(r) === 'full_day').length,
      halfDay: recs.filter((r) => getDayStatus(r) === 'half_day').length,
      absent: recs.filter((r) => ['absent', 'short_day'].includes(getDayStatus(r))).length,
    };
  }, [overview]);

  if (loading) return <div className="card-surface p-8 text-center text-sm text-[#738391]">Loading attendance…</div>;

  const canEditAttendance = user?.role === 'admin' || user?.role === 'hr_manager';

  if (mode === 'overview') {
    if (error && !overview) {
      return (
        <div className="card-surface mx-auto max-w-2xl border-rose-200 bg-rose-50/70 p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#c95959] text-white">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <div className="mt-3 inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-3 py-1 text-[11px] font-bold text-[#a93b3b]">
            <Lock className="h-3 w-3" /> HTTP 403 — Restricted to HR &amp; Admin
          </div>
          <h2 className="mt-3 text-lg font-bold text-[#16232e]">Employee Attendance Sheet</h2>
          <p className="mt-1.5 text-sm text-[#6d3434]">{error}</p>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-bold text-[#16232e]">Employee Attendance Sheet</h2>
              {!canEditAttendance && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#d2e3fc] bg-[#eef4ff] px-2.5 py-0.5 text-[10.5px] font-bold text-[#1967d2]">
                  <Eye className="h-3 w-3" /> View Only (Read-Only)
                </span>
              )}
            </div>
            <p className="text-xs text-[#738391]">
              Auto-syncs every 10s. Logged Time, Full Day &amp; Half Day calculate automatically from IN / BREAK / OUT.
            </p>
            <div className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-lg border border-[#e3eaf0] bg-[#f7f9fb] px-2.5 py-1 text-[11px] font-semibold text-[#4e6c87]">
              <Calculator className="h-3.5 w-3.5" />
              <span>Full Day: &ge; {FULL_DAY_MINUTES / 60}h</span>
              <span>·</span>
              <span>Half Day: {HALF_DAY_MINUTES / 60}h – &lt; {FULL_DAY_MINUTES / 60}h</span>
              <span>·</span>
              <span>Short / Absent: &lt; {HALF_DAY_MINUTES / 60}h</span>
              <span>·</span>
              <span className="text-[#157547]">Paid Leave: +1/month (Apr–Mar FY Reset) · Probation: 0</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {sheetView === 'daily' ? (
              <input
                type="date"
                aria-label="Attendance date"
                value={sheetDate}
                onChange={(e) => {
                  setSheetDate(e.target.value);
                  if (e.target.value) setSheetMonth(e.target.value.slice(0, 7));
                }}
                className="rounded-xl border border-[#dce3e9] bg-white px-3 py-1.5 text-xs font-semibold text-[#16232e]"
              />
            ) : (
              <div className="w-[178px]">
                <MonthPicker
                  value={sheetMonth}
                  allowClear={false}
                  align="right"
                  ariaLabel="Attendance month"
                  onChange={(ym) => {
                    if (ym) setSheetMonth(ym);
                  }}
                  className="w-full rounded-xl border border-[#dce3e9] bg-white px-3 py-1.5 text-xs font-semibold text-[#16232e]"
                />
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                void load();
                if (sheetView === 'employee' && selectedEmpUid) void loadEmpRecord(selectedEmpUid, sheetMonth);
              }}
              className="btn-secondary py-1.5 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
        </div>

        {/* View Mode Switcher: Daily Sheet | Monthly & Leave Balance | Employee-wise Record */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { key: 'daily', label: 'Daily Sheet', Icon: Clock },
              { key: 'monthly', label: 'Monthly & Paid Leave Balance', Icon: CalendarDays },
              { key: 'employee', label: 'Employee-wise Record', Icon: User },
            ] as const
          ).map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setSheetView(key)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                sheetView === key
                  ? 'border-[#1b2936] bg-[#1b2936] text-white shadow-sm'
                  : 'border-[#dce3e9] bg-white text-[#4c5e6d] hover:bg-[#f4f7f9]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>

        {/* Summary KPI Chips — Click any card to view employee details */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {([
            { key: 'total', label: 'Total', value: summary.total, cls: 'text-[#16232e]', labelCls: 'text-[#738391]', icon: <Users className="h-3.5 w-3.5" /> },
            { key: 'fullDay', label: 'Full Day', value: summary.fullDay, cls: 'text-[#157547]', labelCls: 'text-[#157547]' },
            { key: 'halfDay', label: 'Half Day', value: summary.halfDay, cls: 'text-[#946200]', labelCls: 'text-[#946200]' },
            { key: 'absent', label: 'Short / Absent', value: summary.absent, cls: 'text-[#a93b3b]', labelCls: 'text-[#a93b3b]' },
            { key: 'in', label: 'Marked IN', value: summary.in, cls: 'text-[#157547]', labelCls: 'text-[#157547]' },
            { key: 'onBreak', label: 'On Break', value: summary.onBreak, cls: 'text-[#a05a2c]', labelCls: 'text-[#a05a2c]' },
            { key: 'out', label: 'Marked OUT', value: summary.out, cls: 'text-[#3b5973]', labelCls: 'text-[#3b5973]' },
          ] as const).map((card) => (
            <button
              key={card.key}
              type="button"
              onClick={() => setKpiModalKey(card.key)}
              title={`Click to view ${card.label} employees`}
              className={`card-surface cursor-pointer p-3.5 text-left transition hover:border-[#4e6c87] hover:shadow-sm ${
                kpiModalKey === card.key ? 'ring-2 ring-[#4e6c87]/40 border-[#4e6c87]' : ''
              }`}
            >
              <div className={`flex items-center gap-1.5 text-[11px] font-semibold ${card.labelCls}`}>
                {'icon' in card ? card.icon : null}
                {card.label}
              </div>
              <div className={`mt-1 text-xl font-bold ${card.cls}`}>{card.value}</div>
            </button>
          ))}
        </div>

        {error && (
          <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {msg && (
          <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{msg}</span>
          </div>
        )}

        {sheetView === 'daily' && (isSundayDateKey(sheetDate) || overview?.records?.[0]?.isHoliday) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/80 px-4 py-2.5 text-xs font-semibold text-rose-900">
            <span>
              {overview?.records?.[0]?.isHoliday
                ? `Company Holiday: ${overview.records[0].holidayName || 'Holiday'} — Automatically counted as Full Day for all employees (no IN/OUT needed).`
                : 'Sunday (Weekly Off) — Automatically counted as Full Day for all employees (no IN/OUT needed).'}
              {isSundayDateKey(sheetDate) && ' Any employee who punches IN today is counted as Overtime.'}
            </span>
          </div>
        )}

        {sheetView === 'daily' && (
        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-[#e8edf1] bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
                <tr>
                  <th className="px-5 py-3">Employee</th>
                  <th className="px-3 py-3">Punch Status</th>
                  <th className="px-3 py-3">IN Time</th>
                  <th className="px-3 py-3">OUT Time</th>
                  <th className="px-3 py-3">Logged Time</th>
                  <th className="px-3 py-3">Day Type (Auto)</th>
                  <th className="px-3 py-3">Paid Leave Left</th>
                  <th className="px-3 py-3">Extra / Unpaid</th>
                  <th className="px-3 py-3">Note / Edited By</th>
                  <th className="px-5 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf1f4]">
                {(overview?.records || []).map((r) => {
                  const st = STATUS_BADGE[r.status] || STATUS_BADGE.not_marked;
                  const dayMeta = DAY_STATUS_META[getDayStatus(r)];
                  const ls = overview?.leaveSummaries?.[r.uid];
                  return (
                    <tr key={r.id} className="hover:bg-[#f8fafb]">
                      <td className="px-5 py-3">
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#16232e]">
                          <span>{r.displayName}</span>
                          {ls?.isProbation && (
                            <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-800">
                              Probation
                            </span>
                          )}
                        </div>
                        <div className="mt-1"><RoleBadge role={r.role} /></div>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${st.cls}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-xs font-medium text-[#2c3f4e]">{fmtTime(r.inTime)}</td>
                      <td className="px-3 py-3 text-xs font-medium text-[#2c3f4e]">{fmtTime(r.outTime)}</td>
                      <td className="px-3 py-3">
                        <div className="text-xs font-bold text-[#16232e]">{fmtMins(r.loggedMinutes)}</div>
                        {(r.breakMinutes || 0) > 0 && (
                          <div className="text-[10.5px] text-[#738391]">Break: {fmtMins(r.breakMinutes || 0)}</div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${dayMeta.cls}`}>
                            {dayMeta.label}
                          </span>
                          {r.isSunday && (
                            <span className="inline-flex rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                              Sunday (Auto)
                            </span>
                          )}
                          {r.isHoliday && (
                            <span className="inline-flex rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                              Holiday: {r.holidayName || 'Off'}
                            </span>
                          )}
                          {r.isSundayOvertime && (
                            <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                              Overtime{r.overtimeMinutes ? ` (${fmtMins(r.overtimeMinutes)})` : ''}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        {ls ? (
                          <div className="inline-flex items-center gap-1.5">
                            {ls.isProbation && !ls.manualPaidLeaveOverride ? (
                              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold text-amber-800">0 (Probation)</span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700">
                                {ls.paidLeaveRemaining} left
                              </span>
                            )}
                            {canEditAttendance && (
                              <button
                                type="button"
                                title="Manually add or edit Paid Leave Left"
                                onClick={() => openPaidLeaveEdit(ls)}
                                className="rounded-md border border-[#dce3e9] bg-white p-1 text-[#4e6c87] transition hover:bg-[#f4f7f9] hover:text-[#16232e]"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        ) : '—'}
                      </td>
                      <td className="px-3 py-3">
                        {ls ? (
                          ls.unpaidLeaveDays > 0 ? (
                            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                              {ls.unpaidLeaveDays} unpaid
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#738391]">0</span>
                          )
                        ) : '—'}
                      </td>
                      <td className="px-3 py-3 text-[11px] text-[#738391]">
                        {r.note && <div className="text-[#2c3f4e]">{r.note}</div>}
                        {r.editedByName ? `Edited by ${r.editedByName}` : r.punches.length > 0 ? `${r.punches.length} punch(es)` : '—'}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-1.5">
                          {canEditAttendance && (
                            <button
                              type="button"
                              onClick={() => openEdit(r)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#dce3e9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#334656] hover:bg-[#f4f7f9]"
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </button>
                          )}
                          <button
                            type="button"
                            title="View Employee Monthly Record"
                            onClick={() => {
                              setSelectedEmpUid(r.uid);
                              setSheetMonth(sheetDate.slice(0, 7));
                              setSheetView('employee');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#d2e3fc] bg-[#eef4ff] px-2 py-1 text-[11px] font-semibold text-[#1967d2] hover:bg-[#dbeafe]"
                          >
                            <Eye className="h-3 w-3" /> Record
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        )}

        {/* Monthly & Paid Leave Balance Sheet */}
        {sheetView === 'monthly' && (
          <div className="card-surface overflow-hidden">
            <div className="border-b border-[#e8edf1] bg-[#fafbfc] px-5 py-3.5">
              <h3 className="text-[14px] font-bold text-[#16232e]">
                Monthly Attendance &amp; Paid Leave Balance — {sheetMonth}
              </h3>
              <p className="text-[11px] text-[#738391]">
                Regular employees get <strong>+1 Paid Leave/month</strong> (unused leaves carry forward). Toggle <strong>Probation</strong> to set 0 Paid Leave/month.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="border-b border-[#e8edf1] bg-[#fafbfc] text-[10.5px] font-semibold text-[#6d7f8e]">
                  <tr>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-2.5 py-3 text-center">Probation</th>
                    <th className="px-2.5 py-3 text-center">Total Days</th>
                    <th className="px-2.5 py-3 text-center">Attended</th>
                    <th className="px-2.5 py-3 text-center">Sun / Hol</th>
                    <th className="px-2.5 py-3 text-center">Sunday OT</th>
                    <th className="px-2.5 py-3 text-center">Carry In</th>
                    <th className="px-2.5 py-3 text-center">Earned</th>
                    <th className="px-2.5 py-3 text-center">Total Leave</th>
                    <th className="px-2.5 py-3 text-center">Paid Used</th>
                    <th className="px-2.5 py-3 text-center">Paid Left</th>
                    <th className="px-2.5 py-3 text-center">Unpaid (Extra)</th>
                    <th className="px-4 py-3 text-right">Record</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#edf1f4]">
                  {monthlySummaries.map((s) => (
                    <tr key={s.uid} className="hover:bg-[#f8fafb]">
                      <td className="px-4 py-3">
                        <div className="font-bold text-[#16232e]">{s.displayName}</div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <RoleBadge role={s.role} />
                          <span className="text-[10.5px] text-[#738391]">Joined {s.dateOfJoining}</span>
                        </div>
                      </td>
                      <td className="px-2.5 py-3 text-center">
                        {canEditAttendance ? (
                          <button
                            type="button"
                            disabled={probationBusyUid === s.uid}
                            onClick={() => handleToggleProbation(s)}
                            className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold transition disabled:opacity-50 ${
                              s.isProbation
                                ? 'border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-200'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                          >
                            {s.isProbation ? 'Probation (0)' : 'Regular (+1)'}
                          </button>
                        ) : (
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${
                              s.isProbation
                                ? 'border-amber-300 bg-amber-100 text-amber-800'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {s.isProbation ? 'Probation (0)' : 'Regular (+1)'}
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-3 text-center font-medium text-[#334656]">{s.totalWorkingDays}</td>
                      <td className="px-2.5 py-3 text-center font-bold text-[#16232e]">{s.attendedWorkingDays}</td>
                      <td className="px-2.5 py-3 text-center text-[11px] font-semibold text-indigo-700">
                        {s.sundayCount ?? 0}S{(s.holidayCount ?? 0) > 0 ? ` + ${s.holidayCount}H` : ''}
                      </td>
                      <td className="px-2.5 py-3 text-center">
                        {(s.sundayOvertimeDays ?? 0) > 0 ? (
                          <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-bold text-amber-900">
                            {s.sundayOvertimeDays}d ({fmtMins(s.overtimeMinutes || 0)})
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#8c9aa6]">—</span>
                        )}
                      </td>
                      <td className="px-2.5 py-3 text-center text-[#3b5973] font-semibold">{s.carryForwardIn}</td>
                      <td className="px-2.5 py-3 text-center text-[#157547] font-semibold">+{s.earnedThisMonth}</td>
                      <td className="px-2.5 py-3 text-center font-bold text-[#16232e]">{s.leavesTakenThisMonth}</td>
                      <td className="px-2.5 py-3 text-center text-[#1967d2] font-bold">{s.paidLeaveUsed}</td>
                      <td className="px-2.5 py-3 text-center">
                        <div className="inline-flex items-center gap-1">
                          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${s.paidLeaveRemaining > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                            {s.paidLeaveRemaining}
                          </span>
                          {canEditAttendance && (
                            <button
                              type="button"
                              title="Manually add or edit Paid Leave Left"
                              onClick={() => openPaidLeaveEdit(s)}
                              className="rounded-md border border-[#dce3e9] bg-white p-1 text-[#4e6c87] transition hover:bg-[#f4f7f9] hover:text-[#16232e]"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 py-3 text-center">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${s.unpaidLeaveDays > 0 ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-500'}`}>
                          {s.unpaidLeaveDays}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedEmpUid(s.uid);
                            setSheetView('employee');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#d2e3fc] bg-[#eef4ff] px-2.5 py-1 text-[11px] font-bold text-[#1967d2] hover:bg-[#dbeafe]"
                        >
                          <Eye className="h-3 w-3" /> View Record
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Employee-wise Monthly Record View */}
        {sheetView === 'employee' && (
          <div className="space-y-4">
            <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-bold uppercase text-[#556776]">Employee:</label>
                <select
                  value={selectedEmpUid}
                  onChange={(e) => setSelectedEmpUid(e.target.value)}
                  className="field-input max-w-xs text-xs font-semibold"
                >
                  {monthlySummaries.map((s) => (
                    <option key={s.uid} value={s.uid}>
                      {s.displayName} {s.isProbation ? '(Probation)' : ''}
                    </option>
                  ))}
                </select>
                {empRecord && (
                  <button
                    type="button"
                    disabled={probationBusyUid === empRecord.summary.uid}
                    onClick={() => handleToggleProbation(empRecord.summary)}
                    className={`rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                      empRecord.summary.isProbation
                        ? 'border-amber-300 bg-amber-100 text-amber-800'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {empRecord.summary.isProbation ? 'Probation: ON (0 Paid Leave)' : 'Regular: +1 Paid Leave / month'}
                  </button>
                )}
              </div>
              {empRecord && (
                <div className="text-[11.5px] font-semibold text-[#5e707f]">
                  Joined: <strong className="text-[#16232e]">{empRecord.summary.dateOfJoining}</strong>
                </div>
              )}
            </div>

            {empLoading || !empRecord ? (
              <div className="card-surface p-8 text-center text-xs text-[#738391]">Loading employee record…</div>
            ) : (
              <>
                {/* Employee Leave KPI Cards */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <div className="card-surface p-3.5"><div className="text-[10.5px] font-semibold text-[#738391]">Attended / Days</div><div className="mt-1 text-lg font-extrabold text-[#16232e]">{empRecord.summary.attendedWorkingDays} / {empRecord.summary.totalWorkingDays}</div></div>
                  <div className="card-surface p-3.5"><div className="text-[10.5px] font-semibold text-[#3b5973]">Carry Forward In</div><div className="mt-1 text-lg font-extrabold text-[#3b5973]">{empRecord.summary.carryForwardIn}</div></div>
                  <div className="card-surface p-3.5"><div className="text-[10.5px] font-semibold text-[#157547]">Earned This Month</div><div className="mt-1 text-lg font-extrabold text-[#157547]">+{empRecord.summary.earnedThisMonth}</div></div>
                  <div className="card-surface p-3.5"><div className="text-[10.5px] font-semibold text-[#556776]">Leaves Taken</div><div className="mt-1 text-lg font-extrabold text-[#16232e]">{empRecord.summary.leavesTakenThisMonth}</div></div>
                  <div className="card-surface p-3.5">
                    <div className="flex items-center justify-between gap-1">
                      <div className="text-[10.5px] font-semibold text-[#157547]">
                        Paid Leave Left
                      </div>
                      {canEditAttendance && (
                        <button
                          type="button"
                          onClick={() => openPaidLeaveEdit(empRecord.summary)}
                          className="inline-flex items-center gap-0.5 rounded border border-[#dce3e9] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#334656] hover:bg-[#f4f7f9]"
                        >
                          <Pencil className="h-2.5 w-2.5" /> Edit
                        </button>
                      )}
                    </div>
                    <div className="mt-1 text-lg font-extrabold text-[#157547]">{empRecord.summary.paidLeaveRemaining}</div>
                  </div>
                  <div className="card-surface p-3.5"><div className="text-[10.5px] font-semibold text-[#b43c3c]">Unpaid (Extra)</div><div className="mt-1 text-lg font-extrabold text-[#b43c3c]">{empRecord.summary.unpaidLeaveDays}</div></div>
                </div>

                {/* Month-by-Month Carry-Forward Ledger */}
                {empRecord.monthHistory.length > 0 && (
                  <div className="card-surface overflow-hidden">
                    <div className="border-b border-[#e8edf1] bg-[#fafbfc] px-5 py-2.5 text-xs font-bold text-[#16232e]">
                      Paid Leave Carry-Forward History
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[11.5px]">
                        <thead className="bg-[#fafbfc] text-[10.5px] font-semibold text-[#6d7f8e]">
                          <tr>
                            <th className="px-4 py-2">Month</th>
                            <th className="px-3 py-2 text-center">Carry In</th>
                            <th className="px-3 py-2 text-center">Earned</th>
                            <th className="px-3 py-2 text-center">Leaves Taken</th>
                            <th className="px-3 py-2 text-center">Paid Used</th>
                            <th className="px-3 py-2 text-center">Unpaid</th>
                            <th className="px-4 py-2 text-center">Closing Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#edf1f4]">
                          {empRecord.monthHistory.slice(-6).reverse().map((mh) => (
                            <tr key={mh.month}>
                              <td className="px-4 py-2 font-bold text-[#16232e]">{mh.month}</td>
                              <td className="px-3 py-2 text-center">{mh.carryIn}</td>
                              <td className="px-3 py-2 text-center text-[#157547] font-semibold">+{mh.earned}</td>
                              <td className="px-3 py-2 text-center font-semibold">{mh.leavesTaken}</td>
                              <td className="px-3 py-2 text-center text-[#1967d2] font-semibold">{mh.paidUsed}</td>
                              <td className="px-3 py-2 text-center text-[#b43c3c] font-semibold">{mh.unpaid}</td>
                              <td className="px-4 py-2 text-center font-extrabold text-[#157547]">{mh.closingBalance}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Day-by-Day Attendance Table */}
                <div className="card-surface overflow-hidden">
                  <div className="border-b border-[#e8edf1] bg-[#fafbfc] px-5 py-2.5 text-xs font-bold text-[#16232e]">
                    Daily Record — {empRecord.summary.displayName} ({sheetMonth})
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[12px]">
                      <thead className="bg-[#fafbfc] text-[10.5px] font-semibold text-[#6d7f8e]">
                        <tr>
                          <th className="px-4 py-2.5">Date</th>
                          <th className="px-3 py-2.5">Status</th>
                          <th className="px-3 py-2.5">IN Time</th>
                          <th className="px-3 py-2.5">OUT Time</th>
                          <th className="px-3 py-2.5">Logged Time</th>
                          <th className="px-3 py-2.5">Day Type / Leave</th>
                          <th className="px-4 py-2.5 text-right">Edit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#edf1f4]">
                        {empRecord.days.map((d) => {
                          const st = STATUS_BADGE[d.status] || STATUS_BADGE.not_marked;
                          const dm = DAY_STATUS_META[getDayStatus(d)];
                          return (
                            <tr key={d.date} className={d.isOnApprovedLeave ? 'bg-amber-50/50' : 'hover:bg-[#f8fafb]'}>
                              <td className="px-4 py-2 font-semibold text-[#16232e]">{d.date}</td>
                              <td className="px-3 py-2"><span className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${st.cls}`}>{st.label}</span></td>
                              <td className="px-3 py-2 text-xs">{fmtTime(d.inTime)}</td>
                              <td className="px-3 py-2 text-xs">{fmtTime(d.outTime)}</td>
                              <td className="px-3 py-2 font-bold">{fmtMins(d.loggedMinutes)}</td>
                              <td className="px-3 py-2">
                                <div className="flex flex-wrap items-center gap-1">
                                  {d.isOnApprovedLeave ? (
                                    <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-bold text-amber-800">
                                      Approved Leave ({d.leaveType || 'Leave'})
                                    </span>
                                  ) : (
                                    <span className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${dm.cls}`}>{dm.label}</span>
                                  )}
                                  {d.isSunday && (
                                    <span className="inline-flex rounded-full bg-indigo-50 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-700">
                                      Sun Auto
                                    </span>
                                  )}
                                  {d.isHoliday && (
                                    <span className="inline-flex rounded-full bg-rose-50 px-1.5 py-0.5 text-[9.5px] font-bold text-rose-700">
                                      {d.holidayName || 'Holiday'}
                                    </span>
                                  )}
                                  {d.isSundayOvertime && (
                                    <span className="inline-flex rounded-full bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-900">
                                      OT ({fmtMins(d.overtimeMinutes || d.loggedMinutes || 0)})
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => openEdit(d)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#dce3e9] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#334656] hover:bg-[#f4f7f9]"
                                >
                                  <Pencil className="h-3 w-3" /> Edit
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* HR / Admin Edit Attendance Modal */}
        {editing && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4">
            <form onSubmit={handleSaveEdit} className="card-surface w-full max-w-md space-y-3 p-5">
              <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
                <div>
                  <h3 className="text-sm font-bold text-[#16232e]">Edit Attendance</h3>
                  <p className="text-[11px] text-[#738391]">{editing.displayName} · {editing.date}</p>
                </div>
                <button type="button" onClick={() => setEditing(null)} className="rounded p-1 text-[#738391] hover:bg-[#f1f5f9]">
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Status</label>
                <select value={editStatus} onChange={(e) => handleStatusChange(e.target.value as AttendanceStatus)} className="field-input text-xs">
                  <option value="not_marked">Not Marked</option>
                  <option value="in">Marked IN</option>
                  <option value="on_break">On Break</option>
                  <option value="out">Marked OUT</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">IN Time</label>
                  <input
                    type="time"
                    disabled={editStatus === 'not_marked'}
                    value={editIn}
                    onChange={(e) => setEditIn(e.target.value)}
                    className="field-input text-xs disabled:bg-[#f1f4f7] disabled:text-[#8a99a8]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">OUT Time</label>
                  <input
                    type="time"
                    disabled={editStatus !== 'out'}
                    value={editOut}
                    onChange={(e) => setEditOut(e.target.value)}
                    className="field-input text-xs disabled:bg-[#f1f4f7] disabled:text-[#8a99a8]"
                  />
                  {editStatus !== 'out' && (
                    <p className="mt-1 text-[10.5px] text-[#738391]">
                      Set Status to <strong>Marked OUT</strong> to enter OUT time.
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#e3eaf0] bg-[#f7f9fb] p-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#2c3f4e]">
                    <input
                      type="checkbox"
                      checked={autoCalc}
                      onChange={(e) => setAutoCalc(e.target.checked)}
                      className="rounded border-[#cbd5e1]"
                    />
                    Auto-calculate from IN / OUT
                  </label>
                  <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${DAY_STATUS_META[editPreview.dayStatus].cls}`}>
                    {DAY_STATUS_META[editPreview.dayStatus].label}
                  </span>
                </div>
                {editPreview.invalidRange ? (
                  <p className="mt-1.5 text-[11px] font-semibold text-rose-700">OUT time cannot be earlier than IN time.</p>
                ) : editStatus === 'out' && autoCalc && (!editIn || !editOut) ? (
                  <p className="mt-1.5 text-[11px] text-[#556776]">Enter both IN &amp; OUT times to auto-calculate Logged Time.</p>
                ) : editStatus === 'in' || editStatus === 'on_break' ? (
                  <p className="mt-1.5 text-[11px] text-[#556776]">
                    Employee is still <strong>{editStatus === 'in' ? 'Marked IN' : 'On Break'}</strong> — OUT time calculation is locked until Status is <strong>Marked OUT</strong>.
                  </p>
                ) : (
                  <p className="mt-1.5 text-[11px] text-[#556776]">
                    Calculated: <strong className="text-[#16232e]">{fmtMins(editPreview.mins)}</strong>
                    {editPreview.breakMins > 0 && ` (after ${fmtMins(editPreview.breakMins)} break)`}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">
                  Logged Minutes {autoCalc && <span className="font-normal text-[#738391]">(auto-updated)</span>}
                </label>
                <input
                  type="number"
                  min={0}
                  max={1440}
                  placeholder="0"
                  value={editMins === 0 ? '' : editMins}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/^0+(?=\d)/, '');
                    setAutoCalc(false);
                    setEditMins(clean === '' ? 0 : Math.max(0, Number(clean) || 0));
                  }}
                  className="field-input text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">HR / Admin Correction Note</label>
                <input value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder="e.g., Corrected missed OUT punch" className="field-input text-xs" />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditing(null)} className="btn-secondary">Cancel</button>
                <button type="submit" disabled={saving || editPreview.invalidRange} className="btn-primary">{saving ? 'Saving…' : 'Save Attendance'}</button>
              </div>
            </form>
          </div>
        )}

        {/* Manual Paid Leave Left Edit Modal (HR & Admin ONLY) */}
        {editingPaidLeave && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4" onClick={() => setEditingPaidLeave(null)}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const val = Number(paidLeaveInput);
                if (!Number.isFinite(val) || val < 0 || val > 365) {
                  setError('Please enter a valid Paid Leave Left number between 0 and 365.');
                  return;
                }
                void handleSavePaidLeave(val);
              }}
              className="card-surface w-full max-w-sm space-y-4 p-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-[#edf1f4] pb-3">
                <div>
                  <h3 className="text-[14.5px] font-bold text-[#16232e]">Edit Paid Leave Left</h3>
                  <p className="text-xs text-[#738391]">{editingPaidLeave.displayName} · {editingPaidLeave.month}</p>
                </div>
                <button type="button" onClick={() => setEditingPaidLeave(null)} className="rounded p-1 text-[#738391] hover:bg-[#f1f5f9]">
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#556776]">
                  Paid Leave Left Balance {editingPaidLeave.isManual ? '(Currently Manual)' : '(Currently Auto)'}
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPaidLeaveInput((v) => String(Math.max(0, Math.round(((Number(v) || 0) - 1) * 10) / 10)))}
                    className="rounded-lg border border-[#dce3e9] bg-white px-3 py-2 text-xs font-bold text-[#334656] hover:bg-[#f4f7f9]"
                  >
                    -1
                  </button>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    step="0.5"
                    required
                    value={paidLeaveInput}
                    onChange={(e) => setPaidLeaveInput(e.target.value)}
                    className="field-input text-center text-sm font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => setPaidLeaveInput((v) => String(Math.min(365, Math.round(((Number(v) || 0) + 1) * 10) / 10)))}
                    className="rounded-lg border border-[#dce3e9] bg-white px-3 py-2 text-xs font-bold text-[#334656] hover:bg-[#f4f7f9]"
                  >
                    +1
                  </button>
                </div>
                <p className="text-[11px] leading-relaxed text-[#738391]">
                  Is value ko Payroll aur agle mahine ke carry-forward mein automatically sync kiya jayega (1 April FY reset tak).
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {editingPaidLeave.isManual ? (
                  <button
                    type="button"
                    disabled={savingPaidLeave}
                    onClick={() => void handleSavePaidLeave(null)}
                    className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                  >
                    Reset to Auto
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setEditingPaidLeave(null)} className="btn-secondary">Cancel</button>
                  <button type="submit" disabled={savingPaidLeave} className="btn-primary">
                    {savingPaidLeave ? 'Saving…' : 'Save Balance'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* KPI Card Details Modal */}
        {kpiModalKey && (() => {
          const allRecs = overview?.records || [];
          const metaMap: Record<NonNullable<typeof kpiModalKey>, { title: string; list: AttendanceRecord[] }> = {
            total: { title: 'All Employees', list: allRecs },
            fullDay: { title: 'Full Day Employees', list: allRecs.filter((r) => getDayStatus(r) === 'full_day') },
            halfDay: { title: 'Half Day Employees', list: allRecs.filter((r) => getDayStatus(r) === 'half_day') },
            absent: { title: 'Short / Absent Employees', list: allRecs.filter((r) => ['absent', 'short_day'].includes(getDayStatus(r))) },
            in: { title: 'Marked IN Employees', list: allRecs.filter((r) => r.status === 'in') },
            onBreak: { title: 'On Break Employees', list: allRecs.filter((r) => r.status === 'on_break') },
            out: { title: 'Marked OUT Employees', list: allRecs.filter((r) => r.status === 'out') },
          };
          const active = metaMap[kpiModalKey];
          return (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4"
              onClick={() => setKpiModalKey(null)}
            >
              <div
                className="card-surface flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between border-b border-[#edf1f4] px-5 py-4">
                  <div>
                    <h3 className="text-[15px] font-bold text-[#16232e]">
                      {active.title}{' '}
                      <span className="ml-1.5 rounded-full bg-[#eef2f6] px-2 py-0.5 text-xs font-bold text-[#334656]">
                        {active.list.length}
                      </span>
                    </h3>
                    <p className="mt-0.5 text-[11.5px] text-[#738391]">
                      Date: <strong>{overview?.date || sheetDate}</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setKpiModalKey(null)}
                    aria-label="Close"
                    className="rounded-lg p-1.5 text-[#738391] hover:bg-[#f1f5f9]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto">
                  {active.list.length === 0 ? (
                    <div className="p-10 text-center text-xs text-[#738391]">
                      No employees in this category for {overview?.date || sheetDate}.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-[#f7f9fb] text-[10.5px] font-bold uppercase tracking-wider text-[#6a7b89]">
                        <tr>
                          <th className="px-4 py-2.5">Employee</th>
                          <th className="px-3 py-2.5">Status</th>
                          <th className="px-3 py-2.5">Day Type</th>
                          <th className="px-3 py-2.5">IN / OUT</th>
                          <th className="px-3 py-2.5">Logged</th>
                          <th className="px-3 py-2.5">Paid Leave</th>
                          <th className="px-4 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#edf1f4]">
                        {active.list.map((r) => {
                          const sMeta = STATUS_BADGE[r.status] || STATUS_BADGE.not_marked;
                          const dMeta = DAY_STATUS_META[getDayStatus(r)];
                          const ls = overview?.leaveSummaries?.[r.uid];
                          return (
                            <tr key={r.uid} className="hover:bg-[#f8fafc]">
                              <td className="px-4 py-3">
                                <div className="font-bold text-[#16232e]">{r.displayName}</div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                  <RoleBadge role={r.role} />
                                  {r.note && (
                                    <span className="truncate text-[10.5px] text-[#738391] max-w-[160px]" title={r.note}>
                                      · {r.note}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-3">
                                <span className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${sMeta.cls}`}>
                                  {sMeta.label}
                                </span>
                              </td>
                              <td className="px-3 py-3">
                                <span className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${dMeta.cls}`}>
                                  {dMeta.label}
                                </span>
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap text-[#334656]">
                                <div>IN: <strong>{fmtTime(r.inTime)}</strong></div>
                                <div>OUT: <strong>{fmtTime(r.outTime)}</strong></div>
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                <div className="font-bold text-[#16232e]">{fmtMins(r.loggedMinutes || 0)}</div>
                                {(r.breakMinutes || 0) > 0 && (
                                  <div className="text-[10px] text-[#738391]">Break: {fmtMins(r.breakMinutes || 0)}</div>
                                )}
                              </td>
                              <td className="px-3 py-3 font-semibold text-[#157547]">
                                {ls ? `${ls.paidLeaveRemaining}` : '—'}
                              </td>
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedEmpUid(r.uid);
                                      setSheetView('employee');
                                      setKpiModalKey(null);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#dce3e9] bg-white px-2.5 py-1 text-[10.5px] font-bold text-[#334656] hover:bg-[#f4f7f9]"
                                  >
                                    <Eye className="h-3 w-3" /> Record
                                  </button>
                                  {canEditAttendance && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setKpiModalKey(null);
                                        openEdit(r);
                                      }}
                                      className="inline-flex items-center gap-1 rounded-lg border border-[#dce3e9] bg-white px-2.5 py-1 text-[10.5px] font-bold text-[#1967d2] hover:bg-[#f4f8ff]"
                                    >
                                      <Pencil className="h-3 w-3" /> Edit
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    );
  }

  const todayDayMeta = today ? DAY_STATUS_META[getDayStatus(today)] : DAY_STATUS_META.absent;

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="card-surface flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#eef3f6] text-[#4e6c87]">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-bold text-[#16232e]">Today&apos;s Attendance ({today?.date})</h2>
              <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${todayDayMeta.cls}`}>
                {todayDayMeta.label}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#738391]">
              Status: <strong className="uppercase text-[#16232e]">{today?.status.replace(/_/g, ' ')}</strong> · Logged:{' '}
              <strong className="text-[#16232e]">{fmtMins(today?.loggedMinutes || 0)}</strong>
              {(today?.breakMinutes || 0) > 0 && (
                <> · Break: <strong className="text-[#16232e]">{fmtMins(today?.breakMinutes || 0)}</strong></>
              )}
              <span className="ml-2 text-[11px]">(Full Day &ge; 8h · Half Day &ge; 4h)</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={punching || today?.status === 'in'}
            onClick={() => handlePunch('in')}
            className="rounded-full bg-[#157547] px-5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#0f5d38] disabled:cursor-not-allowed disabled:border disabled:border-[#b9e2c9] disabled:bg-[#e6f4ec] disabled:text-[#157547] disabled:shadow-none"
          >
            IN
          </button>
          <button
            type="button"
            disabled={punching || today?.status !== 'in'}
            onClick={() => handlePunch('break')}
            className="rounded-full bg-[#c25e1a] px-4 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#a64e13] disabled:cursor-not-allowed disabled:border disabled:border-[#f0cbb2] disabled:bg-[#fdf1e8] disabled:text-[#a05a2c] disabled:shadow-none"
          >
            BREAK
          </button>
          <button
            type="button"
            disabled={punching || today?.status !== 'on_break'}
            onClick={() => handlePunch('break_end')}
            className="rounded-full bg-[#1d63dc] px-4 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#1750b5] disabled:cursor-not-allowed disabled:border disabled:border-[#c8dcfb] disabled:bg-[#edf4ff] disabled:text-[#1d4ed8] disabled:shadow-none"
          >
            BREAK END
          </button>
          <button
            type="button"
            disabled={punching || !today || today.status === 'not_marked' || today.status === 'out'}
            onClick={() => handlePunch('out')}
            className="rounded-full bg-[#b91c1c] px-5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#991b1b] disabled:cursor-not-allowed disabled:border disabled:border-[#f5c7c7] disabled:bg-[#fdf2f2] disabled:text-[#b91c1c] disabled:shadow-none"
          >
            OUT
          </button>
        </div>
      </div>

      <div className="card-surface overflow-hidden">
        <div className="border-b border-[#e8edf1] px-5 py-3.5 text-[13.5px] font-bold text-[#16232e]">
          Punch Log History
        </div>
        {history.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#738391]">No attendance records yet. Press IN to start today&apos;s timer.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f7f9fb] text-[11px] font-bold uppercase tracking-wider text-[#6a7b89]">
                <tr>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-4 py-3">IN</th>
                  <th className="px-4 py-3">OUT</th>
                  <th className="px-4 py-3">Punches</th>
                  <th className="px-4 py-3">Logged</th>
                  <th className="px-5 py-3">Day Type (Auto)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf1f4]">
                {history.map((h) => {
                  const dayMeta = DAY_STATUS_META[getDayStatus(h)];
                  return (
                    <tr key={h.id}>
                      <td className="px-5 py-3 text-xs font-semibold text-[#16232e]">{h.date}</td>
                      <td className="px-4 py-3 text-xs">{fmtTime(h.inTime)}</td>
                      <td className="px-4 py-3 text-xs">{fmtTime(h.outTime)}</td>
                      <td className="px-4 py-3 text-xs text-[#5d6f7f]">
                        {h.punches.map((p) => `${p.action.toUpperCase()} (${fmtTime(p.timestamp)})`).join(' · ')}
                        {h.editedByName && <span className="ml-2 font-semibold text-[#4e6c87]">· Edited by {h.editedByName}</span>}
                      </td>
                      <td className="px-4 py-3 text-xs font-bold text-[#16232e]">
                        {fmtMins(h.loggedMinutes)}
                        {(h.breakMinutes || 0) > 0 && (
                          <div className="text-[10.5px] font-normal text-[#738391]">Break: {fmtMins(h.breakMinutes || 0)}</div>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${dayMeta.cls}`}>
                          {dayMeta.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
