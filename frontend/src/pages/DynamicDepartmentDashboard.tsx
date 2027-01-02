import {
  Bell,
  Calendar,
  CalendarCheck,
  CalendarPlus,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  FileBarChart2,
  FileVideo,
  FolderKanban,
  Home,
  KeyRound,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api, type DepartmentWorkspaceResponse } from '../api';
import { CreativeMemberWorkspace } from '../components/CreativeMemberWorkspace';
import { broadcastTaskSync } from '../components/liveSync';
import {
  ApprovalsPendingBadge,
  AssignTaskUnreadBadge,
  ChatUnreadBadge,
  DeptTasksUnreadBadge,
  NotificationBell,
  NotificationsPanel,
  NotificationUnreadBadge,
  ProjectsUnreadBadge,
  dismissApprovalsBadge,
  markSectionNotificationsRead,
  setActiveBadgeSection,
} from '../components/NotificationBell';
import { RefreshPageButton } from '../components/RefreshPageButton';
import { RoleBadge } from '../components/RoleBadge';
import { ThemeToggleButton } from '../components/ThemeToggle';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { ALL_MODULES, PERMISSION_LEVELS, ROLE_META, type DepartmentMenuItem, type TaskStatus } from '../types';
import { AccessControlPage } from './AccessControlPage';
import { AdminEmployeesPage } from './AdminEmployeesDeptsPage';
import { AttendancePage } from './AttendancePage';
import { DashboardPage } from './DashboardPage';
import { EmployeeReportsPage } from './EmployeeReportsPage';
import { EnhancedProfilePage } from './EnhancedProfilePage';
import { PayrollPage } from './PayrollPage';
import { HrApprovalsPage, HrRequestFormPage } from './PersonalHrSection';
import { ProjectsPage } from './ProjectsPage';
import { StartProjectWizardPage } from './StartProjectWizardPage';
import { TasksPage } from './TasksPage';
import { TeamChatPage } from './TeamChatPage';
import { CalendarPage } from './WorkspaceViewsPage';
import type { PageKey } from '../components/Layout';

function iconForSection(section: DepartmentMenuItem['section']) {
  switch (section) {
    case 'overview': return Home;
    case 'tasks': return CheckCircle2;
    case 'projects': return FolderKanban;
    case 'uploads': return Upload;
    case 'raw_footage': return FileVideo;
    case 'revisions': return RefreshCw;
    case 'approved': return CheckCircle2;
    case 'progress': return Clock;
    case 'notifications': return Bell;
    case 'profile': return User;
    default: return FolderKanban;
  }
}

export function DynamicDepartmentDashboard({
  slug,
  onNavigate,
}: {
  slug: string;
  onNavigate: (path: string) => void;
}) {
  const { portalUser, logoutPortal } = useAuth();
  const [ws, setWs] = useState<DepartmentWorkspaceResponse | null>(null);
  const [activeKey, setActiveKey] = useState<string>('dashboard');
  const [blockedInfo, setBlockedInfo] = useState<{ error: string; redirectPath?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [hrExpanded, setHrExpanded] = useState(true);
  const [projectsExpanded, setProjectsExpanded] = useState(true);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [punchingBanner, setPunchingBanner] = useState(false);
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [selectedProjectIdForTask, setSelectedProjectIdForTask] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setBlockedInfo(null);
    try {
      const data = await api.userPortal.deptWorkspace(slug);
      setWs(data);
      setActiveKey(data.department.menuItems[0]?.key || 'dashboard');
    } catch (err) {
      setWs(null);
      setBlockedInfo({
        error: err instanceof Error ? err.message : 'Unauthorized department access (403).',
        redirectPath: portalUser?.departmentSlug ? `/user/dept/${portalUser.departmentSlug}` : '/user/login',
      });
    } finally {
      setLoading(false);
    }
  }, [slug, portalUser?.departmentSlug]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (activeKey === 'projects_tracker') setActiveBadgeSection('projects');
    else if (activeKey === 'projects_new') setActiveBadgeSection('assign_task');
    else if (activeKey === 'hr_approvals') setActiveBadgeSection('approvals');
    else if (activeKey === 'tasks' || activeKey.startsWith('tasks')) setActiveBadgeSection('dept_tasks');
    else setActiveBadgeSection(null);
  }, [activeKey]);

  const handleStatusUpdate = async (taskId: string, status: TaskStatus) => {
    const res = await api.userPortal.updateMyTaskStatus(taskId, status);
    setWs((prev) =>
      prev ? { ...prev, tasks: prev.tasks.map((t) => (t.id === taskId ? res.task : t)) } : prev
    );
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f7f9]">
        <div className="card-surface px-8 py-6 text-center">
          <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-[#dce3e9] border-t-[#4e6c87]" />
          <p className="mt-3 text-xs font-semibold text-[#4c5e6d]">Loading authorized department workspace…</p>
        </div>
      </div>
    );
  }

  // STRICT CROSS-DEPARTMENT URL BLOCK SCREEN
  if (blockedInfo || !ws) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f7f9] p-4">
        <div className="card-surface max-w-lg border-rose-200 bg-rose-50/70 p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#c95959] text-white">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <div className="mt-3 inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-3 py-1 text-[11px] font-bold text-[#a93b3b]">
            <Lock className="h-3 w-3" /> HTTP 403 — Unauthorized Department
          </div>
          <h2 className="mt-3 text-lg font-extrabold text-[#16232e]">Department Access Restricted</h2>
          <p className="mt-2 text-xs text-[#6d3434]">{blockedInfo?.error}</p>
          <div className="mt-5 flex justify-center gap-2">
            {blockedInfo?.redirectPath && (
              <button
                type="button"
                onClick={() => onNavigate(blockedInfo.redirectPath!)}
                className="btn-primary"
              >
                Go to My Department
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                await logoutPortal('user');
                onNavigate('/user/login');
              }}
              className="btn-secondary"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const deptSlugLower = (ws.department.slug || '').toLowerCase();
  const isCreativeRole = Boolean(
    portalUser && ['sr_ve', 'jr_ve', 'sr_gd', 'jr_gd'].includes(portalUser.role)
  );
  const isCreativeDept =
    deptSlugLower === 'video_editing' ||
    deptSlugLower === 'graphic_design' ||
    deptSlugLower === 'video_editor' ||
    deptSlugLower === 'graphic_designer' ||
    deptSlugLower === 'video_editors' ||
    deptSlugLower === 'graphic_designers' ||
    deptSlugLower === 'editing' ||
    deptSlugLower === 'editors';
  if (isCreativeDept || isCreativeRole) {
    return (
      <CreativeMemberWorkspace
        ws={ws}
        onNavigate={onNavigate}
        onRefreshWorkspace={loadWorkspace}
      />
    );
  }

  const activeMenu = ws.department.menuItems.find((m) => m.key === activeKey);

  const defaultNavTitle =
    activeKey === 'projects_new'
      ? 'Assign New Task'
        : activeKey === 'dept_calendar'
          ? 'Calendar'
          : activeKey === 'dept_chat'
            ? 'Team Chat'
            : activeKey === 'dept_access'
              ? 'Access Control'
              : activeKey === 'hr_employees'
                ? 'Employees'
                : activeKey === 'hr_attendance_sheet'
                  ? 'Attendance Sheet'
                  : activeKey === 'hr_payroll'
                    ? 'Payroll & Salary Slips'
                    : activeKey === 'hr_approvals'
          ? 'Approvals'
          : activeKey === 'personal_profile'
            ? 'Profile'
            : activeKey === 'personal_attendance'
              ? 'My Attendance'
              : activeKey === 'personal_regularization'
                ? 'Regularization'
                : activeKey === 'personal_leave'
                  ? 'Leave'
                  : activeKey === 'personal_comp_off'
                    ? 'Comp-Off'
                    : activeKey === 'personal_payroll'
                      ? 'My Salary Slips'
                      : activeMenu?.label || 'Dashboard';

  // Exact dark slate-blue sidebar styling with orange left accent bar matching user screenshot
  const sideBtnCls = (active: boolean) =>
    `flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-medium transition ${
      active
        ? 'border border-[#566e83]/80 border-l-[3px] border-l-[#e07b39] bg-[#364b5d] font-semibold text-white'
        : 'border border-transparent text-[#c2d0db] hover:bg-[#2d4050] hover:text-white'
    }`;

  const sidebar = (
    <div style={{ background: 'var(--avl-sidebar-bg, #253644)' }} className="flex h-full flex-col text-[#d6e0e8] transition-all">
      <div className="flex items-center justify-between border-b border-[#324657] px-4 py-4">
        <div className="min-w-0">
          <img
            src="/brand/adsventureslab-white.png"
            alt="AdsVentures Lab"
            className="h-9 w-auto object-contain"
          />
          <div className="mt-1 text-[10px] font-medium text-[#9cb0c0]">Project &amp; Client Management</div>
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold text-white">
            <span className="h-1.5 w-1.5 rounded-full bg-[#e07b39]" />
            <span className="truncate">{ws.department.name}</span>
          </div>
        </div>
        <button type="button" onClick={() => setMobileOpen(false)} className="rounded p-1 text-[#9cb0c0] lg:hidden">
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Dynamic DB-driven department menu + default HR & Attendance + Personal sections */}
      {(() => {
        const allowedSet =
          portalUser && Array.isArray(portalUser.allowedSidebarKeys)
            ? new Set(portalUser.allowedSidebarKeys)
            : null;
        const canSee = (key: string) => (allowedSet ? allowedSet.has(key) : true);
        const canSeeDeptItem = (item: { key: string; section: string }) => {
          if (!allowedSet) return true;
          if (item.section === 'overview') return allowedSet.has('dashboard');
          return allowedSet.has(item.section) || allowedSet.has(item.key);
        };
        const visibleDeptTaskItems = ws.department.menuItems.filter(
          (item) => item.section === 'tasks' && canSeeDeptItem(item)
        );
        const visibleDeptItems = ws.department.menuItems.filter(
          (item) =>
            item.section !== 'profile' &&
            item.section !== 'projects' &&
            item.section !== 'revisions' &&
            item.section !== 'tasks' &&
            canSeeDeptItem(item)
        );
        const isHrStaff =
          portalUser?.role === 'hr_manager' ||
          portalUser?.department === 'hr' ||
          portalUser?.departmentSlug === 'hr';
        const showProjectsGroup =
          !isHrStaff || visibleDeptTaskItems.length > 0 || canSee('projects_new');
        const isPmManager = Boolean(portalUser && ['sr_pm', 'jr_pm'].includes(portalUser.role));
        const showHrGroup =
          canSee('hr_approvals') ||
          (isHrStaff && (canSee('hr_employees') || canSee('hr_attendance_sheet') || canSee('hr_payroll'))) ||
          (isPmManager && (canSee('hr_attendance_sheet') || canSee('hr_reports'))) ||
          Boolean(portalUser && portalUser.role === 'hr_manager' && canSee('hr_reports'));
        const personalItems = [
          { key: 'personal_profile', label: 'Profile', Icon: User },
          { key: 'personal_attendance', label: 'My Attendance', Icon: Clock },
          { key: 'personal_regularization', label: 'Regularization', Icon: Edit3 },
          { key: 'personal_leave', label: 'Leave', Icon: CalendarCheck },
          { key: 'personal_comp_off', label: 'Comp-Off', Icon: CalendarPlus },
          { key: 'personal_payroll', label: 'My Salary Slips', Icon: Wallet },
          { key: 'personal_report', label: 'Working & Task Report', Icon: FileBarChart2 },
        ].filter((i) => canSee(i.key));

        return (
      <nav className="flex-1 overflow-y-auto px-2.5 py-3" aria-label={`${ws.department.name} navigation`}>
        {visibleDeptItems.length > 0 && (
          <>
            <div className="mb-1 px-2.5 text-[10.5px] font-semibold tracking-wide text-[#8fa4b5]">
              {ws.department.name}
            </div>
            <div className="space-y-0.5">
              {visibleDeptItems.map((item) => {
                const Icon = iconForSection(item.section);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActiveKey(item.key);
                      setMobileOpen(false);
                    }}
                    className={sideBtnCls(item.key === activeKey)}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
                    <span className="truncate">{item.label}</span>
                    {item.section === 'notifications' && <NotificationUnreadBadge />}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* Collapsible Projects group */}
        {showProjectsGroup && (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => setProjectsExpanded((v) => !v)}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-[12.5px] font-medium text-[#c2d0db] transition hover:bg-[#2d4050] hover:text-white"
            >
              <span className="flex items-center gap-2.5">
                <FolderKanban className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
                <span>Projects</span>
              </span>
              {projectsExpanded ? <ChevronDown className="h-3.5 w-3.5 text-[#9cb0c0]" /> : <ChevronRight className="h-3.5 w-3.5 text-[#9cb0c0]" />}
            </button>
            {projectsExpanded && (
              <div className="ml-4 mt-0.5 space-y-0.5 border-l border-[#3a4f62] pl-2">
                {!isHrStaff && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveKey('projects_tracker');
                      setMobileOpen(false);
                      void markSectionNotificationsRead('projects');
                    }}
                    className={sideBtnCls(activeKey === 'projects_tracker')}
                  >
                    <FolderKanban className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
                    <span>All Projects</span>
                    <ProjectsUnreadBadge />
                  </button>
                )}
                {canSee('projects_new') && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveKey('projects_new');
                      setMobileOpen(false);
                      void markSectionNotificationsRead('assign_task');
                    }}
                    className={sideBtnCls(activeKey === 'projects_new')}
                  >
                    <PlusCircle className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
                    <span>Assign New Task</span>
                    <AssignTaskUnreadBadge />
                  </button>
                )}
                {visibleDeptTaskItems.map((item) => {
                  const Icon = iconForSection(item.section);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setActiveKey(item.key);
                        setMobileOpen(false);
                        if (item.section === 'tasks') void markSectionNotificationsRead('dept_tasks');
                      }}
                      className={sideBtnCls(item.key === activeKey)}
                    >
                      <Icon className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
                      <span className="truncate">{item.label}</span>
                      {item.section === 'tasks' && <DeptTasksUnreadBadge />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Calendar, Team Chat & Access Control */}
        <div className="mt-0.5 space-y-0.5">
          {canSee('dept_calendar') && (
            <button
              type="button"
              onClick={() => {
                setActiveKey('dept_calendar');
                setMobileOpen(false);
              }}
              className={sideBtnCls(activeKey === 'dept_calendar')}
            >
              <Calendar className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
              <span>Calendar</span>
            </button>
          )}
          {canSee('dept_chat') && (
            <button
              type="button"
              onClick={() => {
                setActiveKey('dept_chat');
                setMobileOpen(false);
              }}
              className={sideBtnCls(activeKey === 'dept_chat')}
            >
              <MessageSquare className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
              <span>Team Chat</span>
              <ChatUnreadBadge />
            </button>
          )}

          {/* Senior-only Access Control for their paired Junior */}
          {portalUser && ROLE_META[portalUser.role].juniorRole && (
            <button
              type="button"
              onClick={() => {
                setActiveKey('dept_access');
                setMobileOpen(false);
              }}
              className={sideBtnCls(activeKey === 'dept_access')}
            >
              <KeyRound className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
              <span>Access Control</span>
            </button>
          )}
        </div>

        {/* HR & Attendance */}
        {showHrGroup && (
          <div className="mt-4 border-t border-[#324657] pt-3">
            <button
              type="button"
              onClick={() => setHrExpanded((v) => !v)}
              className="mb-1 flex w-full items-center justify-between px-2.5 text-[10.5px] font-semibold tracking-wide text-[#9cb0c0] hover:text-white"
            >
              <span>HR &amp; Attendance</span>
              {hrExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>
            {hrExpanded && (
              <div className="space-y-0.5">
                {canSee('hr_approvals') && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveKey('hr_approvals');
                      setMobileOpen(false);
                      dismissApprovalsBadge();
                    }}
                    className={sideBtnCls(activeKey === 'hr_approvals')}
                  >
                    <CheckSquare className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
                    <span>Approvals</span>
                    <ApprovalsPendingBadge />
                  </button>
                )}
                {(portalUser?.role === 'hr_manager' ||
                  portalUser?.department === 'hr' ||
                  portalUser?.departmentSlug === 'hr') && (
                  <>
                    {canSee('hr_employees') && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveKey('hr_employees');
                          setMobileOpen(false);
                        }}
                        className={sideBtnCls(activeKey === 'hr_employees')}
                      >
                        <Users className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
                        <span>Employees</span>
                      </button>
                    )}
                    {canSee('hr_attendance_sheet') && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveKey('hr_attendance_sheet');
                          setMobileOpen(false);
                        }}
                        className={sideBtnCls(activeKey === 'hr_attendance_sheet')}
                      >
                        <CalendarCheck className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
                        <span>Attendance Sheet</span>
                      </button>
                    )}
                    {canSee('hr_payroll') && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveKey('hr_payroll');
                          setMobileOpen(false);
                        }}
                        className={sideBtnCls(activeKey === 'hr_payroll')}
                      >
                        <Wallet className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
                        <span>Payroll &amp; Slips</span>
                      </button>
                    )}
                  </>
                )}
                {isPmManager && !isHrStaff && canSee('hr_attendance_sheet') && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveKey('hr_attendance_sheet');
                      setMobileOpen(false);
                    }}
                    className={sideBtnCls(activeKey === 'hr_attendance_sheet')}
                  >
                    <CalendarCheck className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
                    <span>Attendance Sheet</span>
                  </button>
                )}
                {portalUser && ['hr_manager', 'sr_pm', 'jr_pm'].includes(portalUser.role) && canSee('hr_reports') && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveKey('hr_reports');
                      setMobileOpen(false);
                    }}
                    className={sideBtnCls(activeKey === 'hr_reports')}
                  >
                    <FileBarChart2 className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
                    <span>Working &amp; Task Report</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Personal */}
        {personalItems.length > 0 && (
          <div className="mt-4 border-t border-[#324657] pt-3">
            <div className="mb-1 px-2.5 text-[10.5px] font-semibold tracking-wide text-[#8fa4b5]">
              Personal
            </div>
            <div className="space-y-0.5">
              {personalItems.map(({ key, label, Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setActiveKey(key);
                    setMobileOpen(false);
                  }}
                  className={sideBtnCls(activeKey === key)}
                >
                  <Icon className="h-4 w-4 shrink-0 text-[#9cb0c0]" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </nav>
        );
      })()}

      <div className="border-t border-[#324657] px-3.5 py-3">
        <div className="flex items-center gap-2 text-[10.5px] font-medium text-[#a9bccb]">
          <span className="h-2 w-2 rounded-full bg-[#38b87c]" />
          <span>Live — connected</span>
        </div>
        <button
          type="button"
          onClick={() => {
            setActiveKey('personal_profile');
            setMobileOpen(false);
          }}
          className="mt-2 flex w-full items-center gap-2.5 rounded-lg p-1 text-left transition hover:bg-[#314556]"
          title="Open Profile, Photo & Ringtone Settings"
        >
          <UserAvatar name={portalUser?.displayName || 'User'} avatarUrl={portalUser?.avatarUrl} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12.5px] font-bold text-white">{portalUser?.displayName}</div>
            {portalUser && (
              <div className="mt-0.5">
                <RoleBadge role={portalUser.role} />
              </div>
            )}
          </div>
        </button>
        <button
          type="button"
          onClick={async () => {
            await logoutPortal('user');
            onNavigate('/user/login');
          }}
          className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#3e5466] py-1.5 text-[12px] font-semibold text-[#d6e0e8] hover:bg-[#314556]"
        >
          <LogOut className="h-3.5 w-3.5" /> Sign out
        </button>
      </div>
    </div>
  );

  const renderSection = () => {
    if (activeKey === 'dept_calendar') return <CalendarPage />;
    if (activeKey === 'dept_chat') return <TeamChatPage />;
    if (activeKey === 'dept_access') return <AccessControlPage />;
    if (activeKey === 'projects_tracker') {
      return (
        <ProjectsPage
          onAssignTaskForProject={(projId) => {
            setSelectedProjectIdForTask(projId);
            setActiveKey('projects_new');
          }}
        />
      );
    }
    if (activeKey === 'projects_new') {
      const isHr =
        portalUser?.role === 'hr_manager' ||
        portalUser?.department === 'hr' ||
        portalUser?.departmentSlug === 'hr';
      const goTasks = () => {
        const tasksMenu = ws.department.menuItems.find((i) => i.section === 'tasks');
        if (tasksMenu) setActiveKey(tasksMenu.key);
      };
      return (
        <StartProjectWizardPage
          initialProjectId={selectedProjectIdForTask}
          onNavigate={goTasks}
          hrMode={isHr}
        />
      );
    }
    if (activeKey === 'hr_approvals') return <HrApprovalsPage />;
    if (activeKey === 'hr_employees') return <AdminEmployeesPage mode="hr" />;
    if (activeKey === 'hr_attendance_sheet') return <AttendancePage mode="overview" />;
    if (activeKey === 'hr_payroll') return <PayrollPage mode="manage" />;
    if (activeKey === 'hr_reports') return <EmployeeReportsPage />;
    if (activeKey === 'personal_attendance') return <AttendancePage mode="personal" />;
    if (activeKey === 'personal_payroll') return <PayrollPage mode="personal" />;
    if (activeKey === 'personal_report') return <EmployeeReportsPage selfOnly />;
    if (activeKey === 'personal_regularization') return <HrRequestFormPage type="regularization" />;
    if (activeKey === 'personal_leave') return <HrRequestFormPage type="leave" />;
    if (activeKey === 'personal_comp_off') return <HrRequestFormPage type="comp_off" />;
    if (activeKey === 'personal_profile') {
      return <EnhancedProfilePage departmentName={ws.department.name} />;
    }

    switch (activeMenu?.section) {
      case 'tasks':
        return (
          <TasksPage
            showCreateModal={taskModalOpen}
            onCloseCreateModal={() => setTaskModalOpen(false)}
          />
        );

      case 'projects':
      case 'progress': {
        const canDeleteWf = Boolean(portalUser && ['admin', 'sr_pm', 'jr_pm'].includes(portalUser.role));
        return (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {ws.projects.length === 0 ? (
              <div className="card-surface col-span-full p-8 text-center text-xs text-[#738391]">No active projects in this department.</div>
            ) : (
              ws.projects.map((p) => (
                <div key={p.id} className="card-surface flex flex-col justify-between p-5">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#4e6c87]">{p.contentType} · {p.platform}</span>
                      <RoleBadge role={p.currentOwnerRole} />
                    </div>
                    <h3 className="mt-2 text-sm font-bold text-[#16232e]">{p.title}</h3>
                    <p className="mt-0.5 text-xs text-[#738391]">{p.clientName} · Due {p.dueDate}</p>
                    <div className="mt-3 rounded-lg bg-[#f4f7f9] px-3 py-1.5 text-[11px] font-semibold capitalize text-[#455c70]">
                      {p.stage.replace(/_/g, ' ')}
                    </div>
                  </div>
                  {canDeleteWf && (
                    <div className="mt-3 flex justify-end border-t border-[#edf1f4] pt-2.5">
                      <button
                        type="button"
                        onClick={async () => {
                          if (
                            !window.confirm(
                              `Delete "${p.clientName}: ${p.title}"?\n\nThis will permanently remove this Production Progress item.`
                            )
                          ) {
                            return;
                          }
                          try {
                            await api.deleteWorkflow(p.id);
                            setWs((prev) =>
                              prev
                                ? { ...prev, projects: prev.projects.filter((item) => item.id !== p.id) }
                                : prev
                            );
                            broadcastTaskSync();
                          } catch (err) {
                            window.alert(err instanceof Error ? err.message : 'Unable to delete item.');
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100"
                      >
                        <Trash2 className="h-3 w-3" /> Delete
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        );
      }

      case 'uploads':
      case 'raw_footage': {
        const list = activeMenu.section === 'raw_footage' ? ws.rawFootage : ws.uploads;
        return (
          <div className="card-surface overflow-hidden">
            <div className="border-b border-[#e8edf1] px-5 py-3.5 text-[14px] font-bold text-[#16232e]">
              {activeMenu.label} ({list.length})
            </div>
            {list.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#738391]">No files uploaded yet.</div>
            ) : (
              <div className="divide-y divide-[#edf1f4]">
                {list.map((a) => (
                  <div key={a.id} className="flex items-center justify-between px-5 py-3 text-xs">
                    <div>
                      <div className="font-semibold text-[#16232e]">v{a.version} · {a.fileName}</div>
                      <div className="text-[11px] text-[#738391]">{a.clientName} — {a.projectTitle}</div>
                    </div>
                    <span className="rounded-full bg-[#eef3f7] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#334e66]">
                      {a.kind.replace(/_/g, ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      }

      case 'revisions':
      case 'approved': {
        const list = activeMenu.section === 'revisions' ? ws.revisions : ws.approved;
        return (
          <div className="card-surface overflow-hidden">
            <div className="border-b border-[#e8edf1] px-5 py-3.5 text-[14px] font-bold text-[#16232e]">
              {activeMenu.label} ({list.length})
            </div>
            {list.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#738391]">No items in this queue.</div>
            ) : (
              <div className="divide-y divide-[#edf1f4]">
                {list.map((p) => (
                  <div key={p.id} className="flex items-center justify-between px-5 py-3 text-xs">
                    <div>
                      <div className="font-semibold text-[#16232e]">{p.title}</div>
                      <div className="text-[11px] text-[#738391]">{p.clientName} · Revisions: {p.revisionCount}</div>
                    </div>
                    <span className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${activeMenu.section === 'approved' ? 'bg-[#e4f3ea] text-[#177045]' : 'bg-[#fdf4df] text-[#9b6b12]'}`}>
                      {p.stage.replace(/_/g, ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      }

      case 'profile':
        return <EnhancedProfilePage departmentName={ws.department.name} />;

      case 'notifications':
        return (
          <NotificationsPanel
            onOpenTask={() => {
              const tasksMenu = ws.department.menuItems.find((i) => i.section === 'tasks');
              if (tasksMenu) setActiveKey(tasksMenu.key);
            }}
          />
        );

      case 'overview':
      default: {
        const handleDashNav = (p: PageKey) => {
          if (p === 'tasks') {
            const m = ws.department.menuItems.find((i) => i.section === 'tasks');
            if (m) setActiveKey(m.key);
          } else if (p === 'workflow') {
            const m = ws.department.menuItems.find((i) => i.section === 'tasks');
            if (m) setActiveKey(m.key);
          } else if (p === 'start_project') {
            setActiveKey('projects_new');
          } else if (p === 'content_schedule') {
            const m = ws.department.menuItems.find((i) => i.section === 'projects' || i.section === 'progress');
            if (m) setActiveKey(m.key);
          } else if (p === 'my_attendance') {
            setActiveKey('personal_attendance');
          } else if (p === 'publishing') {
            const m = ws.department.menuItems.find((i) => i.section === 'approved');
            if (m) setActiveKey(m.key);
          }
        };
        return <DashboardPage onNavigate={handleDashNav} />;
      }
    }
  };

  return (
    <div className="flex min-h-screen bg-[#f4f7f9]">
      <aside className="hidden w-[236px] shrink-0 lg:block">
        <div className="sticky top-0 h-screen">{sidebar}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-[#16232e]/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-[236px]">{sidebar}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-[54px] items-center justify-between gap-3 border-b border-[#e3e9ee] bg-white px-4 lg:px-7">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setMobileOpen(true)} className="rounded-lg border border-[#dce3e9] p-1.5 lg:hidden">
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="text-[17px] font-bold tracking-tight text-[#16232e]">
              {activeMenu?.section === 'overview'
                ? 'Dashboard'
                : activeMenu?.section === 'tasks'
                  ? 'Tasks'
                  : defaultNavTitle}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {activeMenu?.section === 'tasks' && (
              <button
                type="button"
                onClick={() => setTaskModalOpen(true)}
                className="btn-secondary py-1.5 text-[11.5px]"
              >
                + Add Task
              </button>
            )}
            <RefreshPageButton />
            <ThemeToggleButton portal="user" />
            <NotificationBell
              onOpenTask={() => {
                const tasksMenu = ws.department.menuItems.find((i) => i.section === 'tasks');
                if (tasksMenu) setActiveKey(tasksMenu.key);
              }}
            />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1480px] flex-1 space-y-4 p-4 lg:px-7 lg:py-4">
          {/* Global Attendance Reminder Banner matching reference screenshots */}
          {!bannerDismissed && ws.attendanceStatus === 'not_marked' && (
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
                  disabled={punchingBanner}
                  onClick={async () => {
                    setPunchingBanner(true);
                    try {
                      await api.attendancePunch('in');
                      setWs((prev) => (prev ? { ...prev, attendanceStatus: 'in' } : prev));
                      setBannerDismissed(true);
                    } finally {
                      setPunchingBanner(false);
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

          {renderSection()}
        </main>
      </div>
    </div>
  );
}
