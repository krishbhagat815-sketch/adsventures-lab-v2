import { Bell, Building2, CheckCircle2, Clock, FolderKanban, ShieldCheck } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api, type UserDashboardResponse, type UserDepartmentResponse, type UserNotification } from '../api';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import { ALL_MODULES, PERMISSION_LEVELS, ROLE_META, type AttendanceAction, type AttendanceRecord, type TaskItem, type TaskStatus, type WorkflowItem } from '../types';

export function UserDashboardPage({ onNavigate }: { onNavigate: (p: string) => void }) {
  const { portalUser } = useAuth();
  const [data, setData] = useState<UserDashboardResponse | null>(null);
  const [attendance, setAttendance] = useState<AttendanceRecord | null>(null);
  const [punching, setPunching] = useState(false);

  const load = useCallback(async () => {
    const [d, a] = await Promise.all([api.userPortal.dashboard(), api.attendanceMe().catch(() => null)]);
    setData(d);
    if (a) setAttendance(a.today);
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const punch = async (action: AttendanceAction) => {
    setPunching(true);
    try {
      const res = await api.attendancePunch(action);
      setAttendance(res.today);
    } finally {
      setPunching(false);
    }
  };

  if (!portalUser || !data) return <div className="card-surface p-8 text-center text-xs text-[#738391]">Loading workspace…</div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-bold tracking-tight text-[#16232e]">Welcome, {portalUser.displayName}</h2>
          <p className="text-xs text-[#738391]">{ROLE_META[portalUser.role].label} · {ROLE_META[portalUser.role].departmentLabel}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" disabled={punching || attendance?.status === 'in'} onClick={() => punch('in')} className="rounded-full bg-[#157547] px-4 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#0f5d38] disabled:cursor-not-allowed disabled:border disabled:border-[#b9e2c9] disabled:bg-[#e6f4ec] disabled:text-[#157547] disabled:shadow-none">IN</button>
          <button type="button" disabled={punching || attendance?.status !== 'in'} onClick={() => punch('break')} className="rounded-full bg-[#c25e1a] px-3.5 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#a64e13] disabled:cursor-not-allowed disabled:border disabled:border-[#f0cbb2] disabled:bg-[#fdf1e8] disabled:text-[#a05a2c] disabled:shadow-none">BREAK</button>
          <button type="button" disabled={punching || attendance?.status !== 'on_break'} onClick={() => punch('break_end')} className="rounded-full bg-[#1d63dc] px-3.5 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#1750b5] disabled:cursor-not-allowed disabled:border disabled:border-[#c8dcfb] disabled:bg-[#edf4ff] disabled:text-[#1d4ed8] disabled:shadow-none">BREAK END</button>
          <button type="button" disabled={punching || !attendance || attendance.status === 'not_marked' || attendance.status === 'out'} onClick={() => punch('out')} className="rounded-full bg-[#b91c1c] px-4 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#991b1b] disabled:cursor-not-allowed disabled:border disabled:border-[#f5c7c7] disabled:bg-[#fdf2f2] disabled:text-[#b91c1c] disabled:shadow-none">OUT</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          { label: 'Assigned Tasks', value: data.stats.assignedTasks, tone: 'text-[#16232e]' },
          { label: 'Completed', value: data.stats.completedTasks, tone: 'text-[#157547]' },
          { label: 'Overdue', value: data.stats.overdueTasks, tone: 'text-[#b43c3c]' },
          { label: 'Active Projects', value: data.stats.activeProjects, tone: 'text-[#4e6c87]' },
          { label: 'My Reviews', value: data.stats.pendingReviews, tone: 'text-[#9b6b12]' },
        ].map((k) => (
          <div key={k.label} className="card-surface p-4">
            <div className={`text-2xl font-bold ${k.tone}`}>{k.value}</div>
            <div className="mt-1 text-[11px] font-medium text-[#738391]">{k.label}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card-surface p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-[14px] font-bold text-[#16232e]">Upcoming Tasks</h3>
            <button type="button" onClick={() => onNavigate('/user/my-tasks')} className="text-xs font-semibold text-[#4e6c87] hover:underline">View all →</button>
          </div>
          <div className="mt-3 space-y-2">
            {data.upcomingTasks.length === 0 ? (
              <div className="rounded-xl bg-[#fafbfc] p-5 text-center text-xs text-[#738391]">All caught up!</div>
            ) : (
              data.upcomingTasks.map((t) => (
                <div key={t.id} className="flex items-center justify-between rounded-xl border border-[#e8edf1] px-3.5 py-2.5 text-xs">
                  <div>
                    <div className="font-semibold text-[#16232e]">{t.title}</div>
                    <div className="text-[11px] text-[#738391]">Due {t.dueDate}</div>
                  </div>
                  <span className="rounded-full bg-[#edf2f6] px-2.5 py-0.5 text-[10.5px] font-semibold capitalize text-[#455c70]">
                    {t.status.replace(/_/g, ' ')}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="card-surface p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-[14px] font-bold text-[#16232e]">My Projects</h3>
            <button type="button" onClick={() => onNavigate('/user/my-projects')} className="text-xs font-semibold text-[#4e6c87] hover:underline">Open projects →</button>
          </div>
          <div className="mt-3 space-y-2">
            {data.recentProjects.length === 0 ? (
              <div className="rounded-xl bg-[#fafbfc] p-5 text-center text-xs text-[#738391]">No projects assigned to your workspace.</div>
            ) : (
              data.recentProjects.map((w) => (
                <div key={w.id} className="rounded-xl border border-[#e8edf1] px-3.5 py-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#16232e]">{w.title}</span>
                    <RoleBadge role={w.currentOwnerRole} />
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#738391]">{w.clientName} · {w.stage.replace(/_/g, ' ')}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function UserMyTasksPage() {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api.userPortal.myTasks().then((r) => setTasks(r.tasks)).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const updateStatus = async (id: string, status: TaskStatus) => {
    setError('');
    try {
      const res = await api.userPortal.updateMyTaskStatus(id, status);
      setTasks((prev) => prev.map((t) => (t.id === id ? res.task : t)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Update failed.');
    }
  };

  return (
    <div className="card-surface overflow-hidden">
      <div className="border-b border-[#e8edf1] px-5 py-3.5 text-[14px] font-bold text-[#16232e]">
        My Assigned Tasks ({tasks.length})
      </div>
      {error && <div className="bg-rose-50 px-5 py-2 text-xs font-semibold text-rose-700">{error}</div>}
      {tasks.length === 0 ? (
        <div className="p-8 text-center text-xs text-[#738391]">No tasks assigned to you right now.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead className="bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
              <tr>
                <th className="px-5 py-3">Task</th>
                <th className="px-3 py-3">Priority</th>
                <th className="px-3 py-3">Due</th>
                <th className="px-5 py-3">Update Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf1f4]">
              {tasks.map((t) => (
                <tr key={t.id}>
                  <td className="px-5 py-3">
                    <div className="font-semibold text-[#16232e]">{t.title}</div>
                    <div className="text-[11px] text-[#738391]">{t.description}</div>
                  </td>
                  <td className="px-3 py-3 uppercase text-[11px] font-bold text-[#4e6c87]">{t.priority}</td>
                  <td className="px-3 py-3 text-xs">{t.dueDate}</td>
                  <td className="px-5 py-3">
                    <select
                      aria-label={`Update status for ${t.title}`}
                      value={t.status}
                      onChange={(e) => updateStatus(t.id, e.target.value as TaskStatus)}
                      className="rounded-lg border border-[#dce3e9] bg-white px-2.5 py-1 text-xs font-semibold"
                    >
                      <option value="assigned">Assigned</option>
                      <option value="in_progress">In Progress</option>
                      <option value="under_review">Under Review</option>
                      <option value="completed">Completed</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function UserMyProjectsPage() {
  const [projects, setProjects] = useState<WorkflowItem[]>([]);
  useEffect(() => {
    api.userPortal.myProjects().then((r) => setProjects(r.projects)).catch(() => {});
  }, []);

  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {projects.length === 0 ? (
        <div className="card-surface col-span-full p-8 text-center text-xs text-[#738391]">No projects available for your role.</div>
      ) : (
        projects.map((w) => (
          <div key={w.id} className="card-surface p-5">
            <div className="flex items-center justify-between">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#edf2f6] text-[#4e6c87]">
                <FolderKanban className="h-4 w-4" />
              </span>
              <RoleBadge role={w.currentOwnerRole} />
            </div>
            <h3 className="mt-3 text-sm font-bold text-[#16232e]">{w.title}</h3>
            <p className="mt-0.5 text-xs text-[#738391]">{w.clientName} · {w.contentType} · {w.platform}</p>
            <div className="mt-3 flex items-center justify-between border-t border-[#edf1f4] pt-2.5 text-[11px] text-[#556776]">
              <span className="capitalize font-semibold">{w.stage.replace(/_/g, ' ')}</span>
              <span>Due {w.dueDate}</span>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export function UserMyDepartmentPage() {
  const [dept, setDept] = useState<UserDepartmentResponse | null>(null);
  useEffect(() => {
    api.userPortal.myDepartment().then(setDept).catch(() => {});
  }, []);

  if (!dept) return <div className="card-surface p-8 text-center text-xs text-[#738391]">Loading department…</div>;

  return (
    <div className="space-y-4">
      <div className="card-surface flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#edf2f6] text-[#4e6c87]">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#16232e]">{dept.departmentLabel}</h2>
            <p className="text-xs text-[#738391]">Department-scoped team directory &amp; workload</p>
          </div>
        </div>
        <div className="flex gap-3 text-center text-xs">
          <div className="rounded-xl bg-[#f4f7f9] px-4 py-2"><div className="font-bold text-[#16232e]">{dept.openTasksCount}</div><div className="text-[#738391]">Open</div></div>
          <div className="rounded-xl bg-[#e4f3ea] px-4 py-2"><div className="font-bold text-[#157547]">{dept.completedTasksCount}</div><div className="text-[#157547]">Done</div></div>
        </div>
      </div>

      <div className="card-surface divide-y divide-[#edf1f4]">
        {dept.members.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#738391]">External / solo workspace.</div>
        ) : (
          dept.members.map((m) => (
            <div key={m.uid} className="flex items-center justify-between px-5 py-3 text-xs">
              <span className="font-semibold text-[#16232e]">{m.displayName}</span>
              <RoleBadge role={m.role} />
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function UserProfilePage() {
  const { portalUser } = useAuth();
  if (!portalUser) return null;

  return (
    <div className="space-y-4">
      <div className="card-surface flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#4e6c87] text-white">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#16232e]">{portalUser.displayName}</h2>
            <p className="text-xs text-[#738391]">{portalUser.email} · {ROLE_META[portalUser.role].departmentLabel}</p>
          </div>
        </div>
        <RoleBadge role={portalUser.role} />
      </div>

      <div className="card-surface overflow-hidden">
        <div className="border-b border-[#e8edf1] px-5 py-3.5 text-[13.5px] font-bold text-[#16232e]">
          My Authorized Modules (Read-Only)
        </div>
        <div className="divide-y divide-[#edf1f4]">
          {ALL_MODULES.map((m) => {
            const lvl = portalUser.permissions[m.key];
            return (
              <div key={m.key} className="flex items-center justify-between px-5 py-2.5 text-xs">
                <span className="font-medium text-[#16232e]">{m.label}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${lvl === 0 ? 'bg-[#f1f4f7] text-[#7c8c99]' : 'bg-[#e4f3ea] text-[#177045]'}`}>
                  L{lvl} · {PERMISSION_LEVELS[lvl].label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function UserNotificationsPage() {
  const [notes, setNotes] = useState<UserNotification[]>([]);
  useEffect(() => {
    api.userPortal.notifications().then((r) => setNotes(r.notifications)).catch(() => {});
  }, []);

  return (
    <div className="card-surface overflow-hidden">
      <div className="border-b border-[#e8edf1] px-5 py-3.5 flex items-center gap-2 text-[14px] font-bold text-[#16232e]">
        <Bell className="h-4 w-4 text-[#4e6c87]" /> Notifications ({notes.length})
      </div>
      {notes.length === 0 ? (
        <div className="p-8 text-center text-xs text-[#738391]">
          <CheckCircle2 className="mx-auto mb-2 h-7 w-7 text-[#157547]" />
          No pending notifications.
        </div>
      ) : (
        <div className="divide-y divide-[#edf1f4]">
          {notes.map((n) => (
            <div key={n.id} className="flex items-start justify-between gap-3 px-5 py-3.5 text-xs">
              <div className="flex items-start gap-2.5">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#4e6c87]" />
                <div>
                  <div className="font-semibold text-[#16232e]">{n.title}</div>
                  <div className="mt-0.5 text-[#738391]">{n.message}</div>
                </div>
              </div>
              <span className="shrink-0 text-[10.5px] text-[#8393a1]">{new Date(n.timestamp).toLocaleDateString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
