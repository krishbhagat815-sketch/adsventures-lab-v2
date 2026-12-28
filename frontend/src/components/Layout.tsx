import {
  Activity,
  Archive,
  BarChart3,
  Bell,
  Building2,
  Calendar,
  CalendarCheck,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  FolderKanban,
  GitBranch,
  Home,
  KeyRound,
  Layers,
  Menu,
  MessageSquare,
  PlusCircle,
  ShieldCheck,
  User,
  Users,
  Video,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { ROLE_META, type AttendanceRecord } from '../types';

export type PageKey =
  | 'dashboard'
  | 'tasks'
  | 'workflow'
  | 'start_project'
  | 'content_schedule'
  | 'shoots'
  | 'calendar'
  | 'team_chat'
  | 'clients'
  | 'client_history'
  | 'team'
  | 'departments'
  | 'access'
  | 'publishing'
  | 'attendance_overview'
  | 'activity'
  | 'hr'
  | 'profile'
  | 'my_attendance';

const PAGE_TITLES: Record<PageKey, string> = {
  dashboard: 'Dashboard',
  tasks: 'Tasks',
  workflow: 'Project Progress',
  start_project: 'Start New Project',
  content_schedule: 'Content Schedule',
  shoots: 'Shoots',
  calendar: 'Calendar',
  team_chat: 'Team Chat',
  clients: 'Clients',
  client_history: 'Client History',
  team: 'Team',
  departments: 'Departments',
  access: 'Access Control',
  publishing: 'Reports',
  attendance_overview: 'Attendance Overview',
  activity: 'Activity',
  hr: 'HR & Attendance',
  profile: 'Profile',
  my_attendance: 'My Attendance',
};

export function Layout({
  activePage,
  onNavigate,
  onHeaderAddTask,
  children,
}: {
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  onHeaderAddTask?: () => void;
  children: React.ReactNode;
}) {
  const { user, demoUsers, isDemoMode, switchDemoUser, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [hrOpen, setHrOpen] = useState(true);
  const [notifOpen, setNotifOpen] = useState(false);
  const [attendance, setAttendance] = useState<AttendanceRecord | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [punching, setPunching] = useState(false);

  const loadAttendance = useCallback(async () => {
    try {
      const res = await api.attendanceMe();
      setAttendance(res.today);
    } catch {
      setAttendance(null);
    }
  }, []);

  useEffect(() => {
    if (user) loadAttendance();
  }, [user, activePage, loadAttendance]);

  const handleBannerPunchIn = async () => {
    setPunching(true);
    try {
      const res = await api.attendancePunch('in');
      setAttendance(res.today);
      setBannerDismissed(true);
    } finally {
      setPunching(false);
    }
  };

  if (!user) return null;

  const go = (page: PageKey) => {
    onNavigate(page);
    setMobileOpen(false);
  };

  const navBtn = (key: PageKey, label: string, Icon: React.ComponentType<{ className?: string }>, indent = false) => {
    const active = activePage === key;
    return (
      <button
        key={key}
        type="button"
        title={collapsed ? label : undefined}
        onClick={() => go(key)}
        className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13px] font-medium transition ${
          indent ? 'pl-5 text-[12.5px]' : ''
        } ${
          active
            ? 'bg-[#364b5d] text-white border border-[#566e83]/80 shadow-inner'
            : 'border border-transparent text-[#c2d0db] hover:bg-[#2d4050] hover:text-white'
        }`}
      >
        <Icon className={`h-[15px] w-[15px] shrink-0 ${active ? 'text-white' : 'text-[#9cb0c0]'}`} />
        {!collapsed && <span className="truncate">{label}</span>}
      </button>
    );
  };

  const sectionLabel = (label: string) =>
    !collapsed ? (
      <div className="mb-1 mt-4 px-2.5 text-[10.5px] font-semibold tracking-wide text-[#8fa4b5]">
        {label}
      </div>
    ) : (
      <div className="my-2 border-t border-[#324657]" />
    );

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#253644] text-[#d6e0e8]">
      {/* Brand Header matching screenshot */}
      <div className="relative flex items-center justify-between px-4 pb-3 pt-4">
        <div className={collapsed ? 'mx-auto text-center' : ''}>
          {collapsed ? (
            <img
              src="/brand/favicon-32.png"
              alt="AdsVentures Lab"
              className="h-7 w-7 rounded-md object-contain"
            />
          ) : (
            <>
              <img
                src="/brand/adsventureslab-white.png"
                alt="AdsVentures Lab"
                className="h-9 w-auto object-contain"
              />
              <div className="mt-1.5 text-[10px] font-medium text-[#9cb0c0]">
                Project &amp; Client Management
              </div>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden h-6 w-6 items-center justify-center rounded-full border border-[#3c5264] bg-[#2e4152] text-[#c2d0db] hover:bg-[#3a5267] hover:text-white lg:flex"
        >
          {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          className="rounded-lg p-1 text-[#9cb0c0] hover:bg-[#324657] lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation matching exact 10 screenshots */}
      <nav className="flex-1 overflow-y-auto px-2.5 pb-3" aria-label="Primary navigation">
        {sectionLabel('Workspace')}
        <div className="space-y-0.5">
          {navBtn('dashboard', 'Dashboard', Home)}
          {navBtn('tasks', 'Tasks', CheckSquare)}

          <button
            type="button"
            onClick={() => setProjectsOpen((o) => !o)}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-[7px] text-[13px] font-medium text-[#c2d0db] transition hover:bg-[#2d4050] hover:text-white"
          >
            <span className="flex items-center gap-2.5 truncate">
              <FolderKanban className="h-[15px] w-[15px] shrink-0 text-[#9cb0c0]" />
              {!collapsed && <span className="truncate">Projects</span>}
            </span>
            {!collapsed &&
              (projectsOpen ? (
                <ChevronDown className="h-3.5 w-3.5 text-[#9cb0c0]" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-[#9cb0c0]" />
              ))}
          </button>

          {projectsOpen && !collapsed && (
            <div className="ml-4 space-y-0.5 border-l border-[#374b5d] pl-1.5">
              {navBtn('workflow', 'Project Progress', GitBranch)}
              {navBtn('start_project', 'Start New Project', PlusCircle)}
            </div>
          )}

          {navBtn('content_schedule', 'Content Schedule', Layers)}
          {navBtn('shoots', 'Shoots', Video)}
          {navBtn('calendar', 'Calendar', Calendar)}
          {navBtn('team_chat', 'Team Chat', MessageSquare)}
        </div>

        {sectionLabel('Management')}
        <div className="space-y-0.5">
          {navBtn('clients', 'Clients', Building2)}
          {navBtn('client_history', 'Client History', Archive)}
          {navBtn('team', 'Team', Users)}
          {navBtn('departments', 'Departments', Layers)}
          {navBtn('access', 'Access Control', KeyRound)}
          {navBtn('publishing', 'Reports', BarChart3)}
          {navBtn('attendance_overview', 'Attendance Overview', CalendarCheck)}
          {navBtn('activity', 'Activity', Activity)}
        </div>

        {sectionLabel('HR & Attendance')}
        <button
          type="button"
          onClick={() => setHrOpen((o) => !o)}
          className="flex w-full items-center justify-between rounded-lg px-2.5 py-[7px] text-[13px] font-medium text-[#c2d0db] transition hover:bg-[#2d4050] hover:text-white"
        >
          <span className="flex items-center gap-2.5 truncate">
            <ShieldCheck className="h-[15px] w-[15px] shrink-0 text-[#9cb0c0]" />
            {!collapsed && <span className="truncate">HR &amp; Firewall</span>}
          </span>
          {!collapsed &&
            (hrOpen ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#9cb0c0]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[#9cb0c0]" />
            ))}
        </button>
        {hrOpen && (
          <div className="mt-0.5 space-y-0.5">
            {navBtn('hr', 'Approvals', CheckSquare, !collapsed)}
          </div>
        )}

        {sectionLabel('Personal')}
        <div className="space-y-0.5">
          {navBtn('profile', 'Profile', User)}
          {navBtn('my_attendance', 'My Attendance', Clock)}
        </div>
      </nav>

      {/* Bottom Status + User Info */}
      <div className="border-t border-[#324657] px-3.5 py-3">
        {!collapsed && (
          <>
            <div className="flex items-center gap-2 text-[11px] font-medium text-[#a9bccb]">
              <span className="h-2 w-2 rounded-full bg-[#38b87c]" />
              <span>Live — connected</span>
            </div>
            <div className="mt-1.5 text-[10px] text-[#7f95a7]">App build 2026-10-30.23</div>
          </>
        )}
        <div className="mt-3">
          {!collapsed && (
            <>
              <div className="truncate text-[12.5px] font-bold text-white">{user.displayName}</div>
              <span className="mt-1 inline-flex rounded-full bg-[#3d5264] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#e6eef4]">
                {ROLE_META[user.role].label}
              </span>
            </>
          )}
          <button
            type="button"
            onClick={logout}
            className="mt-2.5 flex w-full items-center justify-center rounded-lg border border-[#3e5466] py-1.5 text-[12px] font-semibold text-[#d6e0e8] transition hover:bg-[#314556] hover:text-white"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f3f6f8]">
      <aside className={`hidden shrink-0 transition-all duration-200 lg:block ${collapsed ? 'w-[68px]' : 'w-[228px]'}`}>
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-[#16232e]/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-[236px]">{sidebarContent}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-[54px] items-center justify-between gap-3 border-b border-[#e3e9ee] bg-white px-4 lg:px-7">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-[#dce3e9] p-1.5 text-[#334656] lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="text-[17px] font-bold tracking-tight text-[#16232e]">
              {PAGE_TITLES[activePage]}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            {isDemoMode && demoUsers.length > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="hidden rounded-full bg-[#fef3e2] px-2.5 py-0.5 text-[10.5px] font-bold text-[#9a5b13] sm:inline-flex">
                  Demo Role
                </span>
                <select
                  aria-label="Switch active role in demo mode"
                  value={user.uid}
                  onChange={(e) => switchDemoUser(e.target.value)}
                  className="rounded-full border border-[#dce3e9] bg-[#f7f9fb] px-3 py-1 text-[11.5px] font-semibold text-[#1f3140] focus:border-[#4e6c87] focus:outline-none"
                >
                  {demoUsers.map((du) => (
                    <option key={du.uid} value={du.uid}>
                      {ROLE_META[du.role].short} — {du.displayName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activePage === 'tasks' && onHeaderAddTask && (
              <button
                type="button"
                onClick={onHeaderAddTask}
                className="btn-secondary py-1.5 text-[11.5px]"
              >
                + Add Task
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => setNotifOpen((o) => !o)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2e8ee] bg-white text-[#4b5e6e] transition hover:bg-[#f4f7f9]"
              >
                <Bell className="h-4 w-4" />
              </button>
              {notifOpen && (
                <div className="card-surface absolute right-0 top-10 z-30 w-64 p-3 text-xs">
                  <div className="font-bold text-[#16232e]">Notifications</div>
                  <p className="mt-1 text-[#6b7b89]">
                    Workflow approvals, revisions, and security logs appear in Activity.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setNotifOpen(false);
                      go('activity');
                    }}
                    className="mt-2 font-semibold text-[#4e6c87] hover:underline"
                  >
                    Open Activity →
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1480px] flex-1 space-y-4 p-4 lg:px-7 lg:py-4">
          {/* Global Attendance Reminder Banner (exact match to all 10 screenshots) */}
          {!bannerDismissed && (!attendance || attendance.status === 'not_marked') && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e3e9ee] bg-white px-4 py-2 shadow-sm">
              <div className="flex items-center gap-2.5 text-[12.5px] text-[#4c5e6d]">
                <span className="h-2 w-2 shrink-0 rounded-full bg-[#b8c4ce]" />
                <span>
                  <strong className="font-bold text-[#16232e]">You have not marked IN today.</strong> Logging in does not
                  mark attendance. Press IN when you start work — task timers need it.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={punching}
                  onClick={handleBannerPunchIn}
                  className="rounded-full bg-[#157547] px-3.5 py-1 text-[11.5px] font-bold text-white transition hover:bg-[#0f5d38] disabled:opacity-50"
                >
                  IN
                </button>
                <button
                  type="button"
                  onClick={() => setBannerDismissed(true)}
                  className="text-[12px] font-semibold text-[#3f5263] hover:text-[#16232e]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {children}
        </main>
      </div>
    </div>
  );
}
