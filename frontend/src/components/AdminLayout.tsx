import {
  Building2,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  FileBarChart2,
  FolderKanban,
  Home,
  KeyRound,
  Layers,
  LogOut,
  Menu,
  MessageSquare,
  PlusCircle,
  Settings,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import {
  ApprovalsPendingBadge,
  AssignTaskUnreadBadge,
  ChatUnreadBadge,
  DeptTasksUnreadBadge,
  NotificationBell,
  ProjectsUnreadBadge,
  dismissApprovalsBadge,
  markSectionNotificationsRead,
  setActiveBadgeSection,
} from './NotificationBell';
import { RefreshPageButton } from './RefreshPageButton';
import { ThemeToggleButton } from './ThemeToggle';
import { UserAvatar } from './UserAvatar';
import { useAuth } from '../context/AuthContext';
import type { AttendanceRecord } from '../types';

export const ADMIN_NAV: { path: string; accessKey: string; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { path: '/admin/dashboard', accessKey: 'admin_dashboard', label: 'Dashboard', icon: Home },
  { path: '/admin/departments', accessKey: 'admin_departments', label: 'Departments', icon: Layers },
  { path: '/admin/employees', accessKey: 'admin_employees', label: 'Employees', icon: Users },
  { path: '/admin/clients', accessKey: 'admin_clients', label: 'Clients', icon: Building2 },
  { path: '/admin/projects/new', accessKey: 'admin_projects_new', label: 'Assign New Task', icon: PlusCircle },
  { path: '/admin/calendar', accessKey: 'admin_calendar', label: 'Calendar', icon: Calendar },
  { path: '/admin/chat', accessKey: 'admin_chat', label: 'Team Chat', icon: MessageSquare },
  { path: '/admin/tasks', accessKey: 'admin_tasks', label: 'Tasks', icon: CheckSquare },
  { path: '/admin/attendance', accessKey: 'admin_attendance', label: 'Attendance Sheet', icon: CalendarCheck },
  { path: '/admin/approvals', accessKey: 'admin_approvals', label: 'Admin Approval', icon: CheckCircle2 },
  { path: '/admin/payroll', accessKey: 'admin_payroll', label: 'Payroll & Slips', icon: Wallet },
  { path: '/admin/reports', accessKey: 'admin_reports', label: 'Employee Reports', icon: FileBarChart2 },
  { path: '/admin/access', accessKey: 'admin_access', label: 'Access Control', icon: KeyRound },
  { path: '/admin/settings', accessKey: 'admin_settings', label: 'Settings', icon: Settings },
];

export function AdminLayout({
  pathname,
  onNavigate,
  onAddTask,
  children,
}: {
  pathname: string;
  onNavigate: (path: string) => void;
  onAddTask?: () => void;
  children: React.ReactNode;
}) {
  const { adminUser, logoutPortal } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(true);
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
    if (adminUser) loadAttendance();
  }, [adminUser, pathname, loadAttendance]);

  useEffect(() => {
    if (pathname === '/admin/projects') setActiveBadgeSection('projects');
    else if (pathname === '/admin/projects/new') setActiveBadgeSection('assign_task');
    else if (pathname === '/admin/approvals') setActiveBadgeSection('approvals');
    else if (pathname === '/admin/projects/department-tasks' || pathname === '/admin/tasks') {
      setActiveBadgeSection('dept_tasks');
    } else {
      setActiveBadgeSection(null);
    }
  }, [pathname]);

  if (!adminUser) return null;

  const explicitAdminKeys =
    adminUser.role !== 'admin' && Array.isArray(adminUser.allowedSidebarKeys)
      ? adminUser.allowedSidebarKeys.filter((k) => k.startsWith('admin_'))
      : null;
  const canSeeAdminKey = (key: string) =>
    adminUser.role === 'admin' ||
    explicitAdminKeys === null ||
    explicitAdminKeys.length === 0 ||
    explicitAdminKeys.includes(key);
  const visibleAdminNav = ADMIN_NAV.filter((n) => canSeeAdminKey(n.accessKey));
  const showProjectsGroup = canSeeAdminKey('admin_projects_new') || canSeeAdminKey('admin_tasks');
  const projectsAfterPath = visibleAdminNav.some((n) => n.path === '/admin/clients')
    ? '/admin/clients'
    : visibleAdminNav.find((n) => !n.path.startsWith('/admin/projects'))?.path || null;

  const activeItem =
    pathname === '/admin/projects'
      ? { path: pathname, accessKey: 'admin_projects_new', label: 'Projects', icon: FolderKanban }
      : pathname === '/admin/projects/department-tasks'
        ? { path: pathname, accessKey: 'admin_tasks', label: 'Department Tasks', icon: CheckSquare }
        : pathname === '/admin/projects/production-progress'
          ? { path: pathname, accessKey: 'admin_projects_new', label: 'Production Progress', icon: FolderKanban }
          : ADMIN_NAV.find((n) => n.path === pathname) || visibleAdminNav[0] || ADMIN_NAV[0];

  const sidebar = (
    <div style={{ background: 'var(--avl-sidebar-bg, #1b2936)' }} className="flex h-full flex-col text-[#d6e0e8] transition-all">
      <div className="flex items-center justify-between border-b border-[#2c3f50] px-4 py-4">
        <div>
          <img
            src="/brand/adsventureslab-white.png"
            alt="AdsVentures Lab"
            className="h-9 w-auto object-contain"
          />
          <div className="mt-1.5 text-[10px] font-medium text-[#9cb0c0]">Project &amp; Client Management</div>
          <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[#e07b39]/20 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-[#f3a878]">
            <ShieldCheck className="h-3 w-3" /> Admin Portal
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1 text-[#9cb0c0] lg:hidden"
          aria-label="Close menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 px-2.5 py-4" aria-label="Admin navigation">
        {visibleAdminNav.filter((n) => !n.path.startsWith('/admin/projects')).map((item) => {
          const Icon = item.icon;
          const active = pathname === item.path;
          return (
            <React.Fragment key={item.path}>
              <button
                type="button"
                onClick={() => {
                  onNavigate(item.path);
                  setMobileOpen(false);
                  if (item.path === '/admin/approvals') dismissApprovalsBadge();
                  if (item.path === '/admin/tasks') void markSectionNotificationsRead('dept_tasks');
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  active
                    ? 'border border-[#566e83]/80 border-l-[3px] border-l-[#e07b39] bg-[#314658] text-white'
                    : 'border border-transparent text-[#c2d0db] hover:bg-[#263848] hover:text-white'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#f3a878]' : 'text-[#8ea3b5]'}`} />
                <span className="truncate">{item.label}</span>
                {item.path === '/admin/chat' && <ChatUnreadBadge />}
                {item.path === '/admin/approvals' && <ApprovalsPendingBadge />}
                {item.path === '/admin/tasks' && <DeptTasksUnreadBadge />}
              </button>

              {item.path === projectsAfterPath && showProjectsGroup && (
                <div className="pt-0.5">
                  <button
                    type="button"
                    onClick={() => setProjectsOpen((o) => !o)}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium text-[#c2d0db] transition hover:bg-[#263848] hover:text-white"
                  >
                    <span className="flex items-center gap-2.5">
                      <FolderKanban className="h-4 w-4 shrink-0 text-[#8ea3b5]" />
                      <span>Projects</span>
                    </span>
                    {projectsOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 text-[#8ea3b5]" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-[#8ea3b5]" />
                    )}
                  </button>

                  {projectsOpen && (
                    <div className="ml-4 mt-0.5 space-y-0.5 border-l border-[#374b5d] pl-2">
                      <button
                        type="button"
                        onClick={() => {
                          onNavigate('/admin/projects');
                          setMobileOpen(false);
                          void markSectionNotificationsRead('projects');
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] font-medium transition ${
                          pathname === '/admin/projects'
                            ? 'border border-[#566e83]/80 border-l-[3px] border-l-[#e07b39] bg-[#314658] text-white'
                            : 'border border-transparent text-[#c2d0db] hover:bg-[#263848] hover:text-white'
                        }`}
                      >
                        <FolderKanban className="h-4 w-4 shrink-0 text-[#8ea3b5]" />
                        <span>All Projects</span>
                        <ProjectsUnreadBadge />
                      </button>
                      {canSeeAdminKey('admin_projects_new') && (
                        <button
                          type="button"
                          onClick={() => {
                            onNavigate('/admin/projects/new');
                            setMobileOpen(false);
                            void markSectionNotificationsRead('assign_task');
                          }}
                          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] font-medium transition ${
                            pathname === '/admin/projects/new'
                              ? 'border border-[#566e83]/80 border-l-[3px] border-l-[#e07b39] bg-[#314658] text-white'
                              : 'border border-transparent text-[#c2d0db] hover:bg-[#263848] hover:text-white'
                          }`}
                        >
                          <PlusCircle className="h-4 w-4 shrink-0 text-[#8ea3b5]" />
                          <span>Assign New Task</span>
                          <AssignTaskUnreadBadge />
                        </button>
                      )}
                      {(canSeeAdminKey('admin_tasks') || canSeeAdminKey('admin_projects_new')) && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              onNavigate('/admin/projects/department-tasks');
                              setMobileOpen(false);
                              void markSectionNotificationsRead('dept_tasks');
                            }}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] font-medium transition ${
                              pathname === '/admin/projects/department-tasks'
                                ? 'border border-[#566e83]/80 border-l-[3px] border-l-[#e07b39] bg-[#314658] text-white'
                                : 'border border-transparent text-[#c2d0db] hover:bg-[#263848] hover:text-white'
                            }`}
                          >
                            <CheckSquare className="h-4 w-4 shrink-0 text-[#8ea3b5]" />
                            <span>Department Tasks</span>
                            <DeptTasksUnreadBadge />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onNavigate('/admin/projects/production-progress');
                              setMobileOpen(false);
                            }}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] font-medium transition ${
                              pathname === '/admin/projects/production-progress'
                                ? 'border border-[#566e83]/80 border-l-[3px] border-l-[#e07b39] bg-[#314658] text-white'
                                : 'border border-transparent text-[#c2d0db] hover:bg-[#263848] hover:text-white'
                            }`}
                          >
                            <FolderKanban className="h-4 w-4 shrink-0 text-[#8ea3b5]" />
                            <span>Production Progress</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </React.Fragment>
          );
        })}
      </nav>

      <div className="border-t border-[#2c3f50] px-3.5 py-3">
        <div className="flex items-center gap-2 text-[10.5px] font-medium text-[#9eb2c2]">
          <span className="h-2 w-2 rounded-full bg-[#38b87c]" />
          <span>Admin Session Active</span>
        </div>
        <div className="mt-2 flex items-center gap-2.5">
          <UserAvatar name={adminUser.displayName} avatarUrl={adminUser.avatarUrl} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12.5px] font-bold text-white">{adminUser.displayName}</div>
            <div className="truncate text-[10.5px] text-[#8ea3b5]">{adminUser.email}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={async () => {
            await logoutPortal('admin');
            onNavigate('/admin/login');
          }}
          className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#3e5466] py-1.5 text-[12px] font-semibold text-[#d6e0e8] hover:bg-[#2a3d4e]"
        >
          <LogOut className="h-3.5 w-3.5" /> Sign out Admin
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f3f6f8]">
      <aside className="hidden w-[228px] shrink-0 lg:block">
        <div className="sticky top-0 h-screen">{sidebar}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-[#16232e]/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-[236px]">{sidebar}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-[54px] items-center justify-between gap-3 border-b border-[#e3e9ee] bg-white px-4 lg:px-7">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-[#dce3e9] p-1.5 text-[#334656] lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="text-[17px] font-bold tracking-tight text-[#16232e]">
              {activeItem.label}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            {pathname === '/admin/tasks' && onAddTask && (
              <button type="button" onClick={onAddTask} className="btn-secondary py-1.5 text-[11.5px]">
                + Add Task
              </button>
            )}
            <RefreshPageButton />
            <ThemeToggleButton portal="admin" />
            <NotificationBell onOpenTask={() => onNavigate('/admin/tasks')} />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1480px] flex-1 space-y-4 p-4 lg:px-7 lg:py-4">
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
                  onClick={async () => {
                    setPunching(true);
                    try {
                      const res = await api.attendancePunch('in');
                      setAttendance(res.today);
                      setBannerDismissed(true);
                    } finally {
                      setPunching(false);
                    }
                  }}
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
