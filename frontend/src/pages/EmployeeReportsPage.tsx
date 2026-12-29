import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { subscribeTaskSync } from '../components/liveSync';
import { MonthPicker } from '../components/MonthPicker';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import {
  ROLE_META,
  type EmployeeReportPeriod,
  type EmployeeReportResponse,
  type EmployeeReportRow,
  type TaskStatus,
} from '../types';

function fmtDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusLabel(status: TaskStatus): { label: string; cls: string } {
  switch (status) {
    case 'approved':
      return { label: 'Approved', cls: 'bg-[#e4f3ea] text-[#157547]' };
    case 'completed':
      return { label: 'Completed', cls: 'bg-[#e4f3ea] text-[#157547]' };
    case 'completed_pending_review':
      return { label: 'Pending Review', cls: 'bg-[#e8f0fe] text-[#1967d2]' };
    case 'under_review':
      return { label: 'Under Review', cls: 'bg-[#e8f0fe] text-[#1967d2]' };
    case 'revision_required':
      return { label: 'Revision Required', cls: 'bg-[#fbeaea] text-[#a93b3b]' };
    case 'accepted':
      return { label: 'Accepted', cls: 'bg-[#e6f7f5] text-[#0f766e]' };
    case 'in_progress':
      return { label: 'In Progress', cls: 'bg-[#fdf4d8] text-[#946200]' };
    case 'rejected':
      return { label: 'Rejected', cls: 'bg-[#fbeaea] text-[#a93b3b]' };
    default:
      return { label: 'Pending', cls: 'bg-[#eff3f6] text-[#4c5e6d]' };
  }
}

function deptLabel(slug: string): string {
  return slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function csvEscape(value: string | number): string {
  const s = String(value ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

export function EmployeeReportsPage({ selfOnly = false }: { selfOnly?: boolean }) {
  const { user } = useAuth();
  const [period, setPeriod] = useState<EmployeeReportPeriod>('daily');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [deptFilter, setDeptFilter] = useState('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<EmployeeReportResponse | null>(null);
  const [expandedUid, setExpandedUid] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const res = await api.employeeReports({
        period,
        date,
        departmentSlug: deptFilter || undefined,
        uid: selfOnly && user ? user.uid : undefined,
      });
      setData(res);
      if (selfOnly && user) setExpandedUid(user.uid);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Unable to load task report.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [period, date, deptFilter, selfOnly, user?.uid]);

  useEffect(() => {
    load();
    const unsub = subscribeTaskSync(() => {
      void load(true);
    });
    return () => {
      unsub();
    };
  }, [load]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    (data?.records || []).forEach((r) => set.add(r.departmentSlug));
    return Array.from(set).sort();
  }, [data]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data?.records || [];
    return (data?.records || []).filter(
      (r) =>
        r.displayName.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.departmentSlug.toLowerCase().includes(q) ||
        r.completedTaskList.some((t) => t.title.toLowerCase().includes(q)) ||
        (r.pendingTaskList || []).some((t) => t.title.toLowerCase().includes(q))
    );
  }, [data, search]);

  const flatLog = useMemo(() => {
    const rows: {
      key: string;
      employee: string;
      role: EmployeeReportRow['role'];
      departmentSlug: string;
      taskTitle: string;
      kind: 'completed' | 'pending';
      status: TaskStatus;
      timestamp: string;
      dueDate?: string;
    }[] = [];

    for (const r of filteredRecords) {
      for (const t of r.completedTaskList) {
        rows.push({
          key: `c_${r.uid}_${t.id}`,
          employee: r.displayName,
          role: r.role,
          departmentSlug: r.departmentSlug,
          taskTitle: t.title,
          kind: 'completed',
          status: t.status,
          timestamp: t.completedAt || t.updatedAt,
          dueDate: t.dueDate,
        });
      }
      for (const t of r.pendingTaskList || []) {
        rows.push({
          key: `p_${r.uid}_${t.id}`,
          employee: r.displayName,
          role: r.role,
          departmentSlug: r.departmentSlug,
          taskTitle: t.title,
          kind: 'pending',
          status: t.status,
          timestamp: t.updatedAt || t.createdAt || '',
          dueDate: t.dueDate,
        });
      }
    }

    rows.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return rows;
  }, [filteredRecords]);

  const totalPendingFiltered = useMemo(
    () => filteredRecords.reduce((s, r) => s + (r.tasksPending ?? (r.pendingTaskList?.length || 0)), 0),
    [filteredRecords]
  );

  const exportCsv = () => {
    if (!data) return;
    const headers = [
      'Employee',
      'Role',
      'Department',
      'Task Title',
      'State',
      'Status',
      'Date & Time',
      'Due Date',
    ];
    const rows = flatLog.map((row) => [
      row.employee,
      ROLE_META[row.role].short,
      deptLabel(row.departmentSlug),
      row.taskTitle,
      row.kind === 'completed' ? 'Completed' : 'Pending',
      statusLabel(row.status).label,
      fmtDateTime(row.timestamp),
      row.dueDate || '',
    ]);
    const csv = [headers, ...rows].map((row) => row.map(csvEscape).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `adsventures-task-report-${data.period}-${data.startDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportSingleEmployeeCsv = (r: EmployeeReportRow) => {
    if (!data) return;
    const pending = r.pendingTaskList || [];
    const lines: (string | number)[][] = [
      ['AdsVentures Lab — Task Completion & Pending Report'],
      ['Employee', r.displayName],
      ['Role', ROLE_META[r.role].label],
      ['Department', deptLabel(r.departmentSlug)],
      ['Period', `${data.period.toUpperCase()} (${data.startDate} to ${data.endDate})`],
      ['Completed Tasks', r.tasksCompleted, 'Pending Tasks', r.tasksPending ?? pending.length],
      [],
      ['Completed Tasks'],
      ['Task Title', 'Status', 'Priority', 'Completed Date & Time'],
      ...r.completedTaskList.map((t) => [
        t.title,
        statusLabel(t.status).label,
        t.priority,
        fmtDateTime(t.completedAt || t.updatedAt),
      ]),
      [],
      ['Pending Tasks'],
      ['Task Title', 'Status', 'Priority', 'Due Date', 'Last Updated Date & Time'],
      ...pending.map((t) => [
        t.title,
        statusLabel(t.status).label,
        t.priority,
        t.dueDate || '',
        fmtDateTime(t.updatedAt || t.createdAt),
      ]),
    ];
    const csv = lines.map((row) => row.map(csvEscape).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = r.displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.download = `task-report-${safeName}-${data.period}-${data.startDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Header & Filters */}
      <div className="card-surface space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-bold text-[#16232e]">
                {selfOnly || data?.scope === 'self'
                  ? 'My Task Completion & Pending Report'
                  : 'Working & Task Report'}
              </h2>
              {data && (
                <span className="rounded-full bg-[#eef3f6] px-2.5 py-0.5 text-[10.5px] font-bold text-[#3b5973]">
                  {data.scope === 'self' ? 'Personal View' : 'All Employees'}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[#738391]">
              {data
                ? `Completed & pending tasks with exact date/time (${data.period.toUpperCase()}: ${data.startDate}${data.startDate !== data.endDate ? ` → ${data.endDate}` : ''})`
                : 'See who completed which task with date/time and how many tasks are pending.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button type="button" onClick={exportCsv} disabled={!data || flatLog.length === 0} className="btn-primary py-1.5 text-xs disabled:opacity-50">
              <Download className="h-3.5 w-3.5" /> Download CSV
            </button>
            <button type="button" onClick={() => window.print()} disabled={!data} className="btn-secondary py-1.5 text-xs disabled:opacity-50">
              Print / Save PDF
            </button>
            <button type="button" onClick={() => load()} className="btn-secondary py-1.5 text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#edf1f4] pt-3">
          <div className="inline-flex rounded-xl border border-[#dce3e9] bg-[#f4f7f9] p-0.5">
            {(['daily', 'weekly', 'monthly'] as EmployeeReportPeriod[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold capitalize transition ${
                  period === p ? 'bg-[#1b2936] text-white shadow-sm' : 'text-[#4c5e6d] hover:text-[#16232e]'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          {period === 'monthly' ? (
            <div className="w-[180px]">
              <MonthPicker
                value={date.slice(0, 7)}
                ariaLabel="Report month"
                allowClear={false}
                align="right"
                onChange={(ym) => {
                  if (ym) setDate(`${ym}-01`);
                }}
                className="w-full rounded-xl border border-[#dce3e9] bg-white px-3 py-1.5 text-xs font-semibold text-[#16232e]"
              />
            </div>
          ) : (
            <input
              type="date"
              aria-label="Report date"
              value={date}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value);
              }}
              className="rounded-xl border border-[#dce3e9] bg-white px-3 py-1.5 text-xs font-semibold text-[#16232e]"
            />
          )}

          {!selfOnly && departments.length > 1 && (
            <select
              aria-label="Filter department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="rounded-xl border border-[#dce3e9] bg-white px-3 py-1.5 text-xs font-semibold text-[#16232e]"
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>{deptLabel(d)}</option>
              ))}
            </select>
          )}

          <div className="relative flex-1 min-w-[180px] max-w-[280px]">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#8ea3b5]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee or task..."
              className="w-full rounded-xl border border-[#dce3e9] bg-white py-1.5 pl-8 pr-3 text-xs text-[#16232e]"
            />
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-[#738391]">Loading task report…</div>
      ) : data && (
        <>
          {/* 3 Focused KPI Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="card-surface p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#738391]">
                <Users className="h-3.5 w-3.5" /> Employees
              </div>
              <div className="mt-1 text-2xl font-bold text-[#16232e]">{filteredRecords.length}</div>
            </div>
            <div className="card-surface p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#157547]">
                <CheckCircle2 className="h-3.5 w-3.5" /> Completed Tasks
              </div>
              <div className="mt-1 text-2xl font-bold text-[#157547]">{data.summary.totalTasksCompleted}</div>
            </div>
            <div className="card-surface p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#946200]">
                <Clock className="h-3.5 w-3.5" /> Pending Tasks
              </div>
              <div className="mt-1 text-2xl font-bold text-[#946200]">{totalPendingFiltered}</div>
            </div>
          </div>

          {/* Employee-wise Completed & Pending Summary Table */}
          <div className="card-surface overflow-hidden">
            <div className="border-b border-[#e8edf1] bg-[#fafbfc] px-5 py-3">
              <h3 className="text-[13px] font-bold text-[#16232e]">Employee-wise Task Summary</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="border-b border-[#e8edf1] bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
                  <tr>
                    <th className="px-5 py-3">Employee</th>
                    <th className="px-3 py-3">Department</th>
                    <th className="px-3 py-3">Completed</th>
                    <th className="px-3 py-3">Pending</th>
                    <th className="px-3 py-3">Last Completed (Date / Time)</th>
                    <th className="px-5 py-3 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#edf1f4]">
                  {filteredRecords.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-xs text-[#738391]">
                        No records found for this selection.
                      </td>
                    </tr>
                  ) : (
                    filteredRecords.map((r) => {
                      const open = expandedUid === r.uid;
                      const pendingList = r.pendingTaskList || [];
                      const pendingCount = r.tasksPending ?? pendingList.length;
                      const lastCompleted = r.completedTaskList[0];
                      return (
                        <React.Fragment key={r.uid}>
                          <tr className="hover:bg-[#f8fafb]">
                            <td className="px-5 py-3">
                              <div className="font-semibold text-[#16232e]">{r.displayName}</div>
                              <div className="mt-1"><RoleBadge role={r.role} /></div>
                            </td>
                            <td className="px-3 py-3 text-xs text-[#4c5e6d]">{deptLabel(r.departmentSlug)}</td>
                            <td className="px-3 py-3">
                              <span className="inline-flex items-center rounded-full bg-[#e4f3ea] px-2.5 py-0.5 text-xs font-bold text-[#157547]">
                                {r.tasksCompleted}
                              </span>
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center rounded-full bg-[#fdf4d8] px-2.5 py-0.5 text-xs font-bold text-[#946200]">
                                  {pendingCount}
                                </span>
                                {r.tasksOverdue > 0 && (
                                  <span className="rounded-full bg-[#fbeaea] px-2 py-0.5 text-[10px] font-bold text-[#a93b3b]">
                                    {r.tasksOverdue} overdue
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-3 text-xs text-[#334656]">
                              {lastCompleted ? (
                                <div>
                                  <div className="font-semibold text-[#16232e]">{lastCompleted.title}</div>
                                  <div className="text-[11px] text-[#738391]">
                                    {fmtDateTime(lastCompleted.completedAt || lastCompleted.updatedAt)}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-[#8ea3b5]">—</span>
                              )}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => setExpandedUid(open ? null : r.uid)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#dce3e9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#334656] hover:bg-[#f4f7f9]"
                              >
                                {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                                {open ? 'Hide' : 'Details'}
                              </button>
                            </td>
                          </tr>

                          {open && (
                            <tr className="bg-[#f8fafc]">
                              <td colSpan={6} className="px-5 py-4">
                                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
                                  <span className="text-xs font-bold text-[#334656]">
                                    {r.displayName} — Completed &amp; Pending Tasks
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => exportSingleEmployeeCsv(r)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#dce3e9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#16232e] hover:bg-[#eef3f6]"
                                  >
                                    <Download className="h-3 w-3" /> Download CSV
                                  </button>
                                </div>

                                <div className="grid gap-4 lg:grid-cols-2">
                                  {/* Completed Tasks */}
                                  <div className="rounded-xl border border-[#e3eaf0] bg-white p-4">
                                    <div className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-[#157547]">
                                      Completed Tasks ({r.completedTaskList.length})
                                    </div>
                                    {r.completedTaskList.length === 0 ? (
                                      <p className="text-xs text-[#738391]">No tasks completed in this period.</p>
                                    ) : (
                                      <ul className="space-y-2 text-xs">
                                        {r.completedTaskList.map((t) => {
                                          const st = statusLabel(t.status);
                                          return (
                                            <li key={t.id} className="flex flex-wrap items-start justify-between gap-2 border-b border-[#f1f4f7] pb-2 last:border-0 last:pb-0">
                                              <div className="min-w-0">
                                                <div className="font-semibold text-[#16232e]">{t.title}</div>
                                                <div className="mt-0.5 text-[11px] text-[#738391]">
                                                  Completed: <strong>{fmtDateTime(t.completedAt || t.updatedAt)}</strong>
                                                </div>
                                              </div>
                                              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${st.cls}`}>
                                                {st.label}
                                              </span>
                                            </li>
                                          );
                                        })}
                                      </ul>
                                    )}
                                  </div>

                                  {/* Pending Tasks */}
                                  <div className="rounded-xl border border-[#e3eaf0] bg-white p-4">
                                    <div className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-[#946200]">
                                      Pending Tasks ({pendingList.length})
                                    </div>
                                    {pendingList.length === 0 ? (
                                      <p className="text-xs text-[#738391]">No pending tasks.</p>
                                    ) : (
                                      <ul className="space-y-2 text-xs">
                                        {pendingList.map((t) => {
                                          const st = statusLabel(t.status);
                                          return (
                                            <li key={t.id} className="flex flex-wrap items-start justify-between gap-2 border-b border-[#f1f4f7] pb-2 last:border-0 last:pb-0">
                                              <div className="min-w-0">
                                                <div className="font-semibold text-[#16232e]">{t.title}</div>
                                                <div className="mt-0.5 text-[11px] text-[#738391]">
                                                  Updated: <strong>{fmtDateTime(t.updatedAt || t.createdAt)}</strong>
                                                  {t.dueDate ? ` · Due: ${t.dueDate}` : ''}
                                                </div>
                                              </div>
                                              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${st.cls}`}>
                                                {st.label}
                                              </span>
                                            </li>
                                          );
                                        })}
                                      </ul>
                                    )}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Direct Chronological Task Log (Who completed which task & when / What's pending) */}
          <div className="card-surface overflow-hidden">
            <div className="border-b border-[#e8edf1] bg-[#fafbfc] px-5 py-3">
              <h3 className="text-[13px] font-bold text-[#16232e]">
                Task Timeline — Completed &amp; Pending (Date / Time)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="border-b border-[#e8edf1] bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
                  <tr>
                    <th className="px-5 py-2.5">Employee</th>
                    <th className="px-3 py-2.5">Task</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Date / Time</th>
                    <th className="px-5 py-2.5">Due Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#edf1f4]">
                  {flatLog.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-xs text-[#738391]">
                        No completed or pending tasks for this selection.
                      </td>
                    </tr>
                  ) : (
                    flatLog.map((row) => {
                      const st = statusLabel(row.status);
                      return (
                        <tr key={row.key} className="hover:bg-[#f8fafb]">
                          <td className="px-5 py-2.5">
                            <span className="font-semibold text-[#16232e]">{row.employee}</span>
                            <span className="ml-2 text-[10.5px] text-[#738391]">({ROLE_META[row.role].short})</span>
                          </td>
                          <td className="px-3 py-2.5 font-medium text-[#16232e]">{row.taskTitle}</td>
                          <td className="px-3 py-2.5">
                            <span className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-bold ${st.cls}`}>
                              {st.label}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-xs text-[#334656]">
                            <span className="font-semibold">{row.kind === 'completed' ? 'Done: ' : 'Updated: '}</span>
                            {fmtDateTime(row.timestamp)}
                          </td>
                          <td className="px-5 py-2.5 text-xs text-[#738391]">{row.dueDate || '—'}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
