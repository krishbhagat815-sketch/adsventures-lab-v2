import type {
  AssetVersion,
  AttendanceAction,
  AttendanceRecord,
  AuditLog,
  CalendarSharingInfo,
  ChatGroup,
  ChatMessage,
  ChatMessageReply,
  ClientRecord,
  CompanyHolidayRecord,
  CustomRoleRecord,
  Department,
  DepartmentRecord,
  EmployeeLeaveMonthSummary,
  EmployeeMonthlyRecordResponse,
  EmployeeReportPeriod,
  EmployeeReportResponse,
  HrRequestRecord,
  HrRequestStatus,
  HrRequestType,
  LateArrivalMonthSummary,
  ModulePermissionMap,
  NotificationRecord,
  PayrollSlipRecord,
  PersonalCalendarNote,
  PortalType,
  ProductionSheetRow,
  ProjectRecord,
  RegularizationBreakEntry,
  ProjectDetailsBundle,
  ProjectManualCompletionAudit,
  ProjectDelayRecord,
  ProjectReelCalendarEvent,
  ProjectReelItem,
  ProjectsDashboardCounts,
  ProjectStatus,
  ProjectSummaryView,
  ReelStage,
  Role,
  SharedCalendarNote,
  SystemSettings,
  TaskItem,
  TaskPriority,
  TaskStatus,
  TaskSyncResponse,
  UserActivityEvent,
  UserProfile,
  WorkflowItem,
} from '../../shared/types';
import { auth, isFirebaseConfigured } from './firebase';

const API_BASE = import.meta.env.VITE_API_URL || '';

// Separate session token storage keys per portal (never reused across portals!)
const TOKEN_KEYS: Record<PortalType, string> = {
  admin: 'avl_admin_token',
  user: 'avl_user_token',
};

export function getPortalToken(portal: PortalType): string | null {
  return localStorage.getItem(TOKEN_KEYS[portal]);
}

export function setPortalToken(portal: PortalType, token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEYS[portal], token);
  else localStorage.removeItem(TOKEN_KEYS[portal]);
}

function activePortalFromLocation(): PortalType {
  return window.location.pathname.startsWith('/admin') ? 'admin' : 'user';
}

async function authHeaders(portalOverride?: PortalType): Promise<Record<string, string>> {
  const portal = portalOverride || activePortalFromLocation();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getPortalToken(portal);
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else if (isFirebaseConfigured && auth?.currentUser) {
    headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
  }
  return headers;
}

async function request<T>(path: string, init: RequestInit = {}, portal?: PortalType): Promise<T> {
  const headers = await authHeaders(portal);
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export interface AnalyticsResponse {
  kpis: {
    totalEmployees: number;
    activeTasks: number;
    activeWorkflows: number;
    awaitingClient: number;
    publishedCount: number;
    totalReach: number;
    totalLeads: number;
    totalConversions: number;
  };
  workflowByStage: { name: string; count: number }[];
  tasksByDepartment: { department: string; count: number }[];
  tasksByStatus: { name: string; value: number }[];
  recentAudits: AuditLog[];
}

export interface HrOverviewResponse {
  pillars: { id: number; group: string; title: string; status: string }[];
  headcount: number;
}

export interface DemoAccount {
  uid: string;
  displayName: string;
  email: string;
  role: Role;
  department: Department;
  departmentSlug?: string;
  designation?: string;
  portalAccess: PortalType[];
}

export interface DynamicDepartmentSummary extends DepartmentRecord {
  members: number;
  tasks: number;
  open: number;
}

export interface DepartmentWorkspaceResponse {
  department: DepartmentRecord;
  ownDepartmentSlug: string;
  authorizedDepartments: string[];
  attendanceStatus: AttendanceRecord['status'];
  stats: {
    tasksOpen: number;
    tasksCompleted: number;
    overdue: number;
    projectsCount: number;
    uploadsCount: number;
    revisionsCount: number;
    approvedCount: number;
    rawFootageCount: number;
  };
  members: { uid: string; displayName: string; role: Role; designation?: string; active: boolean }[];
  tasks: TaskItem[];
  projects: WorkflowItem[];
  uploads: (AssetVersion & { projectTitle: string; clientName: string })[];
  revisions: WorkflowItem[];
  approved: WorkflowItem[];
  rawFootage: (AssetVersion & { projectTitle: string; clientName: string })[];
}

export interface UserDashboardResponse {
  portal: 'user';
  stats: {
    assignedTasks: number;
    completedTasks: number;
    overdueTasks: number;
    activeProjects: number;
    pendingReviews: number;
  };
  attendanceStatus: AttendanceRecord['status'];
  upcomingTasks: TaskItem[];
  recentProjects: WorkflowItem[];
}

export interface UserDepartmentResponse {
  department: Department;
  departmentLabel: string;
  members: { uid: string; displayName: string; role: Role; active: boolean }[];
  openTasksCount: number;
  completedTasksCount: number;
}

export interface UserNotification {
  id: string;
  kind: 'task' | 'approval' | 'system';
  title: string;
  message: string;
  timestamp: string;
}

export const api = {
  health: () => fetch(`${API_BASE}/api/health`).then((r) => r.json()),
  demoUsers: () => fetch(`${API_BASE}/api/demo/users`).then((r) => r.json()) as Promise<{ users: DemoAccount[] }>,

  // Portal-specific auth endpoints
  adminLogin: (body: { idToken?: string; email?: string; password?: string }) =>
    fetch(`${API_BASE}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(async (r) => {
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `Admin login denied (${r.status})`);
      return data as { portal: 'admin'; token: string; expiresAt: string; attendance: AttendanceRecord; user: UserProfile };
    }),

  userLogin: (body: { idToken?: string; email?: string; password?: string }) =>
    fetch(`${API_BASE}/api/auth/user/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(async (r) => {
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `User login denied (${r.status})`);
      return data as {
        portal: 'user';
        token: string;
        expiresAt: string;
        departmentSlug: string;
        redirectPath: string;
        departmentRecord: DepartmentRecord | null;
        authorizedDepartments: string[];
        attendance: AttendanceRecord;
        user: UserProfile;
      };
    }),

  logout: (portal: PortalType) => {
    const token = getPortalToken(portal);
    return fetch(`${API_BASE}/api/auth/logout`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }).catch(() => {});
  },

  forgotPassword: async (email: string, portal: PortalType) => {
    const res = await fetch(`${API_BASE}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, portal }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data } as {
      ok: boolean;
      status: number;
      data: {
        ok?: boolean;
        exists?: boolean;
        email?: string;
        expiresInMinutes?: number;
        message?: string;
        error?: string;
      };
    };
  },

  verifyResetToken: async (token: string) => {
    const res = await fetch(`${API_BASE}/api/auth/reset-password/verify?token=${encodeURIComponent(token)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Invalid or expired recovery link.');
    return data as { valid: boolean; email: string; portal: PortalType };
  },

  resetPassword: async (body: { token: string; newPassword: string }) => {
    const res = await fetch(`${API_BASE}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not reset password.');
    return data as { ok: boolean; portal: PortalType; message: string };
  },

  // Strict Admin Portal APIs
  admin: {
    me: () => request<{ portal: 'admin'; user: UserProfile }>('/api/admin/me', {}, 'admin'),
    updateOwnProfile: (body: {
      displayName?: string;
      email?: string;
      currentPassword?: string;
      newPassword?: string;
    }) =>
      request<{ ok: boolean; user: UserProfile }>(
        '/api/admin/me/profile',
        { method: 'PUT', body: JSON.stringify(body) },
        'admin'
      ),
    dashboard: () =>
      request<{
        portal: 'admin';
        summary: {
          totalEmployees: number;
          totalClients: number;
          totalProjects: number;
          openTasks: number;
          pendingApprovals: number;
        };
        settings: SystemSettings;
        recentAudits: AuditLog[];
      }>('/api/admin/dashboard', {}, 'admin'),
    settings: () => request<{ settings: SystemSettings }>('/api/admin/settings', {}, 'admin'),
    updateSettings: (body: Partial<SystemSettings>) =>
      request<{ settings: SystemSettings }>('/api/admin/settings', { method: 'PUT', body: JSON.stringify(body) }, 'admin'),
    employees: () => request<{ employees: UserProfile[] }>('/api/admin/employees', {}, 'admin'),
    createEmployee: (body: {
      displayName: string;
      email: string;
      password?: string;
      departmentSlug: string;
      designation?: string;
      employeeCode?: string;
      dateOfJoining?: string;
      dateOfBirth?: string;
      contactNumber?: string;
      emergencyContactNumber?: string;
      address?: string;
      bankName?: string;
      bankAccountNumber?: string;
      ifscCode?: string;
      isProbation?: boolean;
      salaryStructure?: UserProfile['salaryStructure'];
      role: Role;
      customRoleId?: string | null;
      customRoleLabel?: string | null;
      seniorUid?: string | null;
      allowedDepartments?: string[];
      active?: boolean;
    }) =>
      request<{ employee: UserProfile }>('/api/admin/employees', { method: 'POST', body: JSON.stringify(body) }, 'admin'),
    updateEmployee: (
      uid: string,
      body: {
        displayName?: string;
        email?: string;
        departmentSlug?: string;
        designation?: string;
        employeeCode?: string;
        dateOfJoining?: string;
        dateOfBirth?: string;
        contactNumber?: string;
        emergencyContactNumber?: string;
        address?: string;
        bankName?: string;
        bankAccountNumber?: string;
        ifscCode?: string;
        isProbation?: boolean;
        salaryStructure?: UserProfile['salaryStructure'];
        role?: Role;
        customRoleId?: string | null;
        customRoleLabel?: string | null;
        seniorUid?: string | null;
        allowedDepartments?: string[];
        active?: boolean;
      }
    ) =>
      request<{ employee: UserProfile }>(`/api/admin/employees/${uid}`, { method: 'PUT', body: JSON.stringify(body) }, 'admin'),
    departments: () => request<{ departments: DynamicDepartmentSummary[] }>('/api/admin/departments', {}, 'admin'),
    createDepartment: (body: { name: string; code?: string; description?: string; customMenus?: string[] }) =>
      request<{ department: DepartmentRecord }>('/api/admin/departments', { method: 'POST', body: JSON.stringify(body) }, 'admin'),
    deleteDepartment: (slug: string) =>
      request<{ ok: boolean; deletedSlug: string; reassignedCount?: number; fallbackSlug?: string }>(`/api/admin/departments/${encodeURIComponent(slug)}`, { method: 'DELETE' }, 'admin'),
    deleteEmployee: (uid: string) =>
      request<{ ok: boolean; deletedUid: string }>(`/api/admin/employees/${encodeURIComponent(uid)}`, { method: 'DELETE' }, 'admin'),
    setNoticePeriod: (uid: string, body: { days: number; startDate?: string; reason?: string }) =>
      request<{ ok: boolean; employee: UserProfile }>(
        `/api/admin/employees/${encodeURIComponent(uid)}/notice-period`,
        { method: 'PUT', body: JSON.stringify(body) },
        'admin'
      ),
    clearNoticePeriod: (uid: string) =>
      request<{ ok: boolean; employee: UserProfile }>(
        `/api/admin/employees/${encodeURIComponent(uid)}/notice-period`,
        { method: 'DELETE' },
        'admin'
      ),
    updatePortalAccess: (uid: string, portalAccess: PortalType[], isAdminAuthorized?: boolean) =>
      request<{ user: UserProfile }>(
        `/api/admin/employees/${uid}/portal-access`,
        { method: 'PUT', body: JSON.stringify({ portalAccess, isAdminAuthorized }) },
        'admin'
      ),
    audit: () => request<{ logs: AuditLog[] }>('/api/admin/audit', {}, 'admin'),
  },

  // Strict User Portal APIs
  userPortal: {
    me: () =>
      request<{
        portal: 'user';
        user: UserProfile;
        departmentSlug: string;
        redirectPath: string;
        departmentRecord: DepartmentRecord | null;
        authorizedDepartments: string[];
      }>('/api/user/me', {}, 'user'),
    deptWorkspace: (slug: string) => request<DepartmentWorkspaceResponse>(`/api/user/dept/${encodeURIComponent(slug)}`, {}, 'user'),
    dashboard: () => request<UserDashboardResponse>('/api/user/dashboard', {}, 'user'),
    myTasks: () => request<{ tasks: TaskItem[] }>('/api/user/my-tasks', {}, 'user'),
    updateMyTaskStatus: (id: string, status: TaskStatus) =>
      request<{ task: TaskItem }>(`/api/user/my-tasks/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }, 'user'),
    myProjects: () => request<{ projects: WorkflowItem[] }>('/api/user/my-projects', {}, 'user'),
    myDepartment: () => request<UserDepartmentResponse>('/api/user/my-department', {}, 'user'),
    notifications: () => request<{ notifications: UserNotification[] }>('/api/user/notifications', {}, 'user'),
    activity: () => request<{ events: UserActivityEvent[] }>('/api/user/activity', {}, 'user'),
  },

  // Shared domain endpoints (require valid portal bearer token; never fallback to admin)
  me: (portal?: PortalType) => request<{ user: UserProfile }>('/api/auth/me', {}, portal),
  users: (portal?: PortalType) => request<{ users: UserProfile[] }>('/api/users', {}, portal),
  updatePermissions: (
    targetUid: string,
    permissions: Partial<ModulePermissionMap>,
    jrPmCanAssignProduction?: boolean,
    jrPmAssignableDepartments?: string[],
    allowedSidebarKeys?: string[]
  ) =>
    request<{ user: UserProfile }>(`/api/permissions/${targetUid}`, {
      method: 'PUT',
      body: JSON.stringify({
        permissions,
        jrPmCanAssignProduction,
        jrPmAssignableDepartments,
        allowedSidebarKeys,
      }),
    }),
  tasks: () => request<{ tasks: TaskItem[] }>('/api/tasks'),
  tasksSync: () => request<TaskSyncResponse>('/api/tasks/sync'),
  createTask: (body: {
    title: string;
    description: string;
    assigneeUid: string;
    priority: TaskPriority;
    startDate?: string | null;
    dueDate: string;
    startTime?: string | null;
    endTime?: string | null;
    color?: string | null;
    workflowId?: string | null;
    projectId?: string | null;
    reelId?: string | null;
    reelNumber?: number | null;
    reelIds?: string[];
    reelNumbers?: number[];
    source?: 'calendar' | 'assign_new_task' | 'tasks_page' | null;
    taskCategory?: string | null;
    referenceFiles?: string[];
    additionalInstructions?: string | null;
  }) =>
    request<{ task: TaskItem }>('/api/tasks', { method: 'POST', body: JSON.stringify(body) }),
  rescheduleTask: (id: string, body: { startDate?: string | null; dueDate?: string; startTime?: string | null; endTime?: string | null; color?: string | null }) =>
    request<{ ok: boolean; task: TaskItem }>(`/api/tasks/${encodeURIComponent(id)}/reschedule`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  personalNotes: {
    list: () => request<{ notes: PersonalCalendarNote[] }>('/api/calendar/notes'),
    create: (body: { title: string; content: string; startDate?: string | null; date: string; startTime?: string | null; endTime?: string | null; color?: string | null }) =>
      request<{ note: PersonalCalendarNote }>('/api/calendar/notes', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    update: (
      id: string,
      body: { title?: string; content?: string; startDate?: string | null; date?: string; startTime?: string | null; endTime?: string | null; color?: string | null }
    ) =>
      request<{ ok: boolean; note: PersonalCalendarNote }>(`/api/calendar/notes/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<{ ok: boolean; deletedId: string }>(`/api/calendar/notes/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
  },
  calendarSharing: {
    get: () => request<CalendarSharingInfo>('/api/calendar/sharing'),
    update: (sharedWithUids: string[]) =>
      request<{ ok: boolean; sharedWithUids: string[] }>('/api/calendar/sharing', {
        method: 'PUT',
        body: JSON.stringify({ sharedWithUids }),
      }),
    sharedNotes: () => request<{ sharedNotes: SharedCalendarNote[] }>('/api/calendar/shared-notes'),
  },
  updateMyPreferences: (
    body: {
      avatarUrl?: string | null;
      themePreference?: 'light' | 'dark';
      ringtoneId?: string;
      customRingtoneName?: string | null;
      customRingtoneDataUrl?: string | null;
    },
    portal?: PortalType
  ) =>
    request<{ ok: boolean; user: UserProfile }>(
      '/api/me/preferences',
      { method: 'PUT', body: JSON.stringify(body) },
      portal
    ),
  updateTaskStatus: (id: string, status: TaskStatus) =>
    request<{ task: TaskItem }>(`/api/tasks/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  completeTask: (
    id: string,
    comment?: string,
    floorPlanEntries?: { reelId: string; title: string; contentType: 'reel' | 'post'; scheduledUploadDate?: string | null }[]
  ) =>
    request<{ ok: boolean; duplicate: boolean; task: TaskItem; message: string }>(
      `/api/tasks/${encodeURIComponent(id)}/complete`,
      { method: 'POST', body: JSON.stringify({ comment, floorPlanEntries }) }
    ),
  acceptTask: (id: string) =>
    request<{ ok: boolean; duplicate: boolean; task: TaskItem; message: string }>(
      `/api/tasks/${encodeURIComponent(id)}/accept`,
      { method: 'POST' }
    ),
  startTaskWork: (id: string) =>
    request<{ ok: boolean; duplicate: boolean; task: TaskItem; message: string }>(
      `/api/tasks/${encodeURIComponent(id)}/start-work`,
      { method: 'POST' }
    ),
  pauseTaskTimer: (id: string) =>
    request<{ ok: boolean; duplicate: boolean; task: TaskItem; message: string }>(
      `/api/tasks/${encodeURIComponent(id)}/pause-timer`,
      { method: 'POST' }
    ),
  markTaskRead: (id: string) =>
    request<{ ok: boolean; task: TaskItem }>(
      `/api/tasks/${encodeURIComponent(id)}/read`,
      { method: 'POST' }
    ),
  reassignTask: (id: string, assigneeUid: string, note?: string) =>
    request<{ ok: boolean; task: TaskItem; message: string }>(
      `/api/tasks/${encodeURIComponent(id)}/reassign`,
      { method: 'POST', body: JSON.stringify({ assigneeUid, note }) }
    ),
  returnTaskForReview: (id: string, reason: string) =>
    request<{ ok: boolean; duplicate: boolean; task: TaskItem; message: string }>(
      `/api/tasks/${encodeURIComponent(id)}/return-for-review`,
      { method: 'POST', body: JSON.stringify({ reason }) }
    ),
  reviewTask: (id: string, decision: 'approve' | 'request_changes' | 'reject', comment?: string) =>
    request<{ ok: boolean; task: TaskItem }>(
      `/api/tasks/${encodeURIComponent(id)}/review`,
      { method: 'POST', body: JSON.stringify({ decision, comment }) }
    ),
  deleteTask: (id: string) =>
    request<{ ok: boolean; deletedId: string }>(
      `/api/tasks/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
  notifications: {
    list: (scope?: 'all') =>
      request<{ notifications: NotificationRecord[]; unreadCount: number }>(
        scope === 'all' ? '/api/notifications?scope=all' : '/api/notifications'
      ),
    markRead: (id: string) =>
      request<{ notification: NotificationRecord }>(`/api/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
      }),
    markAllRead: () =>
      request<{ ok: boolean; updated: number }>('/api/notifications/read-all', { method: 'POST' }),
  },
  workflows: () => request<{ workflows: WorkflowItem[] }>('/api/workflows'),
  rescheduleWorkflow: (id: string, body: { dueDate?: string; startTime?: string | null; endTime?: string | null; color?: string | null }) =>
    request<{ ok: boolean; workflow: WorkflowItem }>(`/api/workflows/${encodeURIComponent(id)}/reschedule`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteWorkflow: (id: string) =>
    request<{ ok: boolean; deletedId: string }>(`/api/workflows/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  createWorkflow: (body: { title: string; description?: string; clientName: string; contentType: WorkflowItem['contentType']; platform: WorkflowItem['platform']; strategyNotes: string; dueDate: string }) =>
    request<{ workflow: WorkflowItem }>('/api/workflows', { method: 'POST', body: JSON.stringify(body) }),
  workflowAction: (id: string, body: Record<string, unknown>) =>
    request<{ workflow: WorkflowItem }>(`/api/workflows/${id}/action`, { method: 'POST', body: JSON.stringify(body) }),
  addAsset: (id: string, body: { kind: AssetVersion['kind']; fileName: string; url: string; note?: string }) =>
    request<{ workflow: WorkflowItem; asset: AssetVersion }>(`/api/workflows/${id}/assets`, { method: 'POST', body: JSON.stringify(body) }),
  analytics: () => request<AnalyticsResponse>('/api/analytics'),
  employeeReports: (params: { period: EmployeeReportPeriod; date: string; departmentSlug?: string; uid?: string }) => {
    const qs = new URLSearchParams({ period: params.period, date: params.date });
    if (params.departmentSlug) qs.set('departmentSlug', params.departmentSlug);
    if (params.uid) qs.set('uid', params.uid);
    return request<EmployeeReportResponse>(`/api/reports/employees?${qs.toString()}`);
  },
  hrOverview: () => request<HrOverviewResponse>('/api/hr/overview'),
  hr: {
    departments: () => request<{ departments: DynamicDepartmentSummary[] }>('/api/hr/departments'),
    employees: () => request<{ employees: UserProfile[] }>('/api/hr/employees'),
    createEmployee: (body: {
      displayName: string;
      email: string;
      password?: string;
      departmentSlug: string;
      designation?: string;
      employeeCode?: string;
      dateOfJoining?: string;
      dateOfBirth?: string;
      contactNumber?: string;
      emergencyContactNumber?: string;
      address?: string;
      bankName?: string;
      bankAccountNumber?: string;
      ifscCode?: string;
      isProbation?: boolean;
      salaryStructure?: UserProfile['salaryStructure'];
      role: Role;
      customRoleId?: string | null;
      customRoleLabel?: string | null;
      seniorUid?: string | null;
      allowedDepartments?: string[];
      active?: boolean;
    }) => request<{ employee: UserProfile }>('/api/hr/employees', { method: 'POST', body: JSON.stringify(body) }),
    updateEmployee: (
      uid: string,
      body: {
        displayName?: string;
        departmentSlug?: string;
        designation?: string;
        employeeCode?: string;
        dateOfJoining?: string;
        dateOfBirth?: string;
        contactNumber?: string;
        emergencyContactNumber?: string;
        address?: string;
        bankName?: string;
        bankAccountNumber?: string;
        ifscCode?: string;
        isProbation?: boolean;
        salaryStructure?: UserProfile['salaryStructure'];
        role?: Role;
        customRoleId?: string | null;
        customRoleLabel?: string | null;
        seniorUid?: string | null;
        allowedDepartments?: string[];
        active?: boolean;
      }
    ) => request<{ employee: UserProfile }>(`/api/hr/employees/${uid}`, { method: 'PUT', body: JSON.stringify(body) }),
    deleteEmployee: (uid: string) =>
      request<{ ok: boolean; deletedUid: string }>(`/api/hr/employees/${encodeURIComponent(uid)}`, { method: 'DELETE' }),
    setNoticePeriod: (uid: string, body: { days: number; startDate?: string; reason?: string }) =>
      request<{ ok: boolean; employee: UserProfile }>(
        `/api/hr/employees/${encodeURIComponent(uid)}/notice-period`,
        { method: 'PUT', body: JSON.stringify(body) }
      ),
    clearNoticePeriod: (uid: string) =>
      request<{ ok: boolean; employee: UserProfile }>(
        `/api/hr/employees/${encodeURIComponent(uid)}/notice-period`,
        { method: 'DELETE' }
      ),
  },
  attendanceMe: () =>
    request<{ today: AttendanceRecord; history: AttendanceRecord[]; lateSummary?: LateArrivalMonthSummary }>(
      '/api/attendance/me'
    ),
  attendancePunch: (action: AttendanceAction) =>
    request<{ today: AttendanceRecord; lateSummary?: LateArrivalMonthSummary }>('/api/attendance/punch', {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),
  attendanceOverview: (date?: string) =>
    request<{
      date: string;
      month?: string;
      records: AttendanceRecord[];
      leaveSummaries?: Record<string, EmployeeLeaveMonthSummary>;
      lateSummaries?: Record<string, LateArrivalMonthSummary>;
    }>(
      date ? `/api/attendance/overview?date=${encodeURIComponent(date)}` : '/api/attendance/overview'
    ),
  attendanceMonthly: (month: string) =>
    request<{ month: string; summaries: EmployeeLeaveMonthSummary[] }>(
      `/api/attendance/monthly?month=${encodeURIComponent(month)}`
    ),
  attendanceSummary: (uid: string, month: string) =>
    request<{ summary: EmployeeLeaveMonthSummary; monthHistory: EmployeeMonthlyRecordResponse['monthHistory'] }>(
      `/api/attendance/summary?uid=${encodeURIComponent(uid)}&month=${encodeURIComponent(month)}`
    ),
  attendanceEmployeeRecord: (uid: string, month: string) =>
    request<EmployeeMonthlyRecordResponse>(
      `/api/attendance/employee/${encodeURIComponent(uid)}?month=${encodeURIComponent(month)}`
    ),
  updateEmployeeProbation: (uid: string, isProbation: boolean, dateOfJoining?: string) =>
    request<{ user: UserProfile }>(`/api/attendance/probation/${encodeURIComponent(uid)}`, {
      method: 'PUT',
      body: JSON.stringify({ isProbation, dateOfJoining }),
    }),
  updateEmployeePaidLeave: (uid: string, month: string, paidLeaveLeft: number | null) =>
    request<{
      ok: boolean;
      summary: EmployeeLeaveMonthSummary;
      monthHistory: EmployeeMonthlyRecordResponse['monthHistory'];
    }>(`/api/attendance/employee/${encodeURIComponent(uid)}/paid-leave`, {
      method: 'PUT',
      body: JSON.stringify({ month, paidLeaveLeft }),
    }),
  updateAttendance: (
    uid: string,
    date: string,
    body: {
      status: AttendanceRecord['status'];
      inTime?: string | null;
      outTime?: string | null;
      loggedMinutes?: number;
      autoCalc?: boolean;
      note?: string | null;
    }
  ) =>
    request<{ record: AttendanceRecord }>(`/api/attendance/${encodeURIComponent(uid)}/${encodeURIComponent(date)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  clients: () => request<{ clients: ClientRecord[] }>('/api/clients'),
  createClient: (body: {
    name: string;
    city: string;
    pointOfContact: string;
    phone?: string;
    email?: string;
    industry?: string;
    website?: string;
    socialHandle?: string;
    address?: string;
    monthlyPackage?: string;
    notes?: string;
  }) => request<{ client: ClientRecord }>('/api/clients', { method: 'POST', body: JSON.stringify(body) }),
  updateClient: (
    id: string,
    body: {
      name?: string;
      city?: string;
      pointOfContact?: string;
      phone?: string;
      email?: string;
      industry?: string;
      website?: string;
      socialHandle?: string;
      address?: string;
      monthlyPackage?: string;
      notes?: string;
    }
  ) => request<{ client: ClientRecord }>(`/api/clients/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(body) }),
  restoreClient: (id: string) =>
    request<{ client: ClientRecord }>(`/api/clients/${id}/restore`, { method: 'POST' }),
  deleteClient: (id: string) =>
    request<{ ok: boolean; deletedId: string }>(`/api/clients/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  chat: (threadId?: string) =>
    request<{
      chatEnabled: boolean;
      canManageChat: boolean;
      enabledMemberUids: string[];
      enabledMembers?: {
        uid: string;
        displayName: string;
        role: Role;
        designation?: string;
        avatarUrl?: string | null;
        online?: boolean;
        lastSeenAt?: string | null;
      }[];
      groups: ChatGroup[];
      messages: ChatMessage[];
    }>(threadId ? `/api/chat?threadId=${encodeURIComponent(threadId)}` : '/api/chat'),
  chatOffline: () =>
    request<{ ok: boolean }>('/api/chat/offline', { method: 'POST' }),
  setChatMember: (uid: string, chatEnabled: boolean) =>
    request<{ user: UserProfile }>(`/api/chat/members/${uid}`, {
      method: 'PUT',
      body: JSON.stringify({ chatEnabled }),
    }),
  createChatGroup: (body: { name: string; memberUids: string[] }) =>
    request<{ group: ChatGroup }>('/api/chat/groups', { method: 'POST', body: JSON.stringify(body) }),
  sendChatMessage: (body: {
    threadId: string;
    text: string;
    replyTo?: ChatMessageReply | null;
    forwarded?: boolean;
    broadcast?: boolean;
  }) =>
    request<{ message: ChatMessage }>('/api/chat/messages', { method: 'POST', body: JSON.stringify(body) }),
  reactChatMessage: (id: string, emoji: string) =>
    request<{ message: ChatMessage }>(`/api/chat/messages/${encodeURIComponent(id)}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }),
  pinChatMessage: (id: string) =>
    request<{ message: ChatMessage; pinned: boolean }>(`/api/chat/messages/${encodeURIComponent(id)}/pin`, {
      method: 'POST',
    }),
  starChatMessage: (id: string) =>
    request<{ message: ChatMessage; starred: boolean }>(`/api/chat/messages/${encodeURIComponent(id)}/star`, {
      method: 'POST',
    }),
  forwardChatMessage: (id: string, targetThreadIds: string[]) =>
    request<{ messages: ChatMessage[]; count: number }>(`/api/chat/messages/${encodeURIComponent(id)}/forward`, {
      method: 'POST',
      body: JSON.stringify({ targetThreadIds }),
    }),
  sendChatBroadcast: (body: { recipientUids: string[]; text: string }) =>
    request<{ messages: ChatMessage[]; count: number }>('/api/chat/broadcast', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  reportChatMessage: (id: string, reason: string) =>
    request<{ ok: boolean; message: ChatMessage }>(`/api/chat/messages/${encodeURIComponent(id)}/report`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  deleteChatMessage: (id: string, scope: 'me' | 'everyone') =>
    request<{ ok: boolean; scope: 'me' | 'everyone'; message?: ChatMessage; deletedId?: string }>(
      `/api/chat/messages/${encodeURIComponent(id)}?scope=${scope}`,
      { method: 'DELETE' }
    ),
  markChatRead: (threadId: string) =>
    request<{ ok: boolean; updatedCount: number }>('/api/chat/read', {
      method: 'POST',
      body: JSON.stringify({ threadId }),
    }),
  hrRequests: {
    me: () => request<{ requests: HrRequestRecord[] }>('/api/hr-requests/me'),
    create: (body: {
      type: HrRequestType;
      date: string;
      endDate?: string;
      subType?: string;
      requestedIn?: string;
      requestedOut?: string;
      requestedBreakMinutes?: number;
      requestedBreaks?: RegularizationBreakEntry[];
      requestedStatus?: string;
      hours?: number;
      reason: string;
    }) => request<{ request: HrRequestRecord }>('/api/hr-requests', { method: 'POST', body: JSON.stringify(body) }),
    approvals: () => request<{ canApprove: boolean; requests: HrRequestRecord[] }>('/api/hr-requests/approvals'),
    decide: (id: string, status: Exclude<HrRequestStatus, 'pending'>, reviewNote?: string) =>
      request<{ request: HrRequestRecord }>(`/api/hr-requests/${id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reviewNote }),
      }),
  },
  customRoles: {
    list: (portal?: PortalType) =>
      request<{ roles: CustomRoleRecord[] }>('/api/roles/custom', {}, portal),
    create: (
      body: { label: string; short?: string; baseRole: Role; departmentSlug: string; isSenior?: boolean },
      portal?: PortalType
    ) =>
      request<{ role: CustomRoleRecord }>(
        '/api/roles/custom',
        { method: 'POST', body: JSON.stringify(body) },
        portal
      ),
    remove: (id: string, portal?: PortalType) =>
      request<{ ok: boolean; deletedId: string }>(
        `/api/roles/custom/${encodeURIComponent(id)}`,
        { method: 'DELETE' },
        portal
      ),
  },
  payroll: {
    employees: () => request<{ employees: UserProfile[] }>('/api/payroll/employees'),
    list: () => request<{ slips: PayrollSlipRecord[] }>('/api/payroll'),
    me: () => request<{ slips: PayrollSlipRecord[] }>('/api/payroll/me'),
    save: (body: Partial<PayrollSlipRecord> & { month: string; employeeUid: string; sendNow?: boolean }) =>
      request<{ slip: PayrollSlipRecord }>('/api/payroll', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    send: (id: string) =>
      request<{ ok: boolean; slip: PayrollSlipRecord; message: string }>(
        `/api/payroll/${encodeURIComponent(id)}/send`,
        { method: 'POST' }
      ),
    remove: (id: string) =>
      request<{ ok: boolean; deletedId: string }>(`/api/payroll/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
  },
  projects: {
    options: () =>
      request<{
        projects: {
          id: string;
          name: string;
          clientName: string;
          startDate: string;
          productionDeadline: string;
          firstPublishingDate: string;
          totalReels: number;
          status: ProjectStatus;
          reels: { id: string; reelNumber: number; title: string; contentType?: 'reel' | 'post'; stage: ReelStage; deadline: string }[];
        }[];
      }>('/api/projects/options'),
    list: () =>
      request<{ projects: ProjectSummaryView[]; counts: ProjectsDashboardCounts; today: string }>('/api/projects'),
    calendarEvents: () =>
      request<{ events: ProjectReelCalendarEvent[] }>('/api/projects/calendar-events'),
    get: (id: string) =>
      request<ProjectDetailsBundle>(`/api/projects/${encodeURIComponent(id)}`),
    create: (body: {
      name: string;
      clientName: string;
      description: string;
      startDate: string;
      productionDurationDays: number;
      totalReels: number;
      reelCount?: number;
      postCount?: number;
      assignedSrPmUid?: string | null;
      assignedJrPmUid?: string | null;
      assignedDmmUid?: string | null;
      assignedVeUid?: string | null;
      assignedGdUid?: string | null;
      assignedVgUid?: string | null;
      priority: TaskPriority;
      status: ProjectStatus;
    }) =>
      request<{ project: ProjectSummaryView; reels: ProjectReelItem[] }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    update: (
      id: string,
      body: Partial<{
        name: string;
        clientName: string;
        description: string;
        startDate: string;
        productionDurationDays: number;
        totalReels: number;
        reelCount?: number;
        postCount?: number;
        assignedSrPmUid: string | null;
        assignedJrPmUid: string | null;
        assignedDmmUid: string | null;
        assignedVeUid: string | null;
        assignedGdUid: string | null;
        assignedVgUid: string | null;
        priority: TaskPriority;
        status: ProjectStatus;
      }>
    ) =>
      request<{ project: ProjectSummaryView }>(`/api/projects/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    updateReel: (
      projectId: string,
      reelId: string,
      body: Partial<{
        title: string;
        contentType: 'reel' | 'post';
        stage: ReelStage;
        assignedEmployeeUid: string | null;
        startDate: string;
        deadline: string;
        scheduledUploadDate: string | null;
        note: string;
      }>
    ) =>
      request<{ reel: ProjectReelItem }>(
        `/api/projects/${encodeURIComponent(projectId)}/reels/${encodeURIComponent(reelId)}`,
        { method: 'PATCH', body: JSON.stringify(body) }
      ),
    saveFloorPlan: (
      projectId: string,
      entries: { reelId: string; title: string; contentType: 'reel' | 'post'; scheduledUploadDate?: string | null }[]
    ) =>
      request<{
        ok: boolean;
        reels: ProjectReelItem[];
        namedCount: number;
        totalReels: number;
        allNamed: boolean;
      }>(`/api/projects/${encodeURIComponent(projectId)}/floor-plan`, {
        method: 'PATCH',
        body: JSON.stringify({ entries }),
      }),
    reportDelay: (
      projectId: string,
      reelId: string,
      body: { expectedCompletionDate: string; reasonCategory: string; reasonDetail?: string }
    ) =>
      request<{ reel: ProjectReelItem; delay: ProjectDelayRecord }>(
        `/api/projects/${encodeURIComponent(projectId)}/reels/${encodeURIComponent(reelId)}/report-delay`,
        { method: 'POST', body: JSON.stringify(body) }
      ),
    uploadDone: (projectId: string, reelId: string) =>
      request<{ ok: boolean; duplicate?: boolean; autoCompleted: boolean; reel: ProjectReelItem; project: ProjectSummaryView }>(
        `/api/projects/${encodeURIComponent(projectId)}/reels/${encodeURIComponent(reelId)}/upload-done`,
        { method: 'POST' }
      ),
    manualComplete: (
      projectId: string,
      body: { reasonCategory: string; reasonDetail?: string; confirmed: boolean }
    ) =>
      request<{ ok: boolean; project: ProjectSummaryView; audit: ProjectManualCompletionAudit }>(
        `/api/projects/${encodeURIComponent(projectId)}/manual-complete`,
        { method: 'POST', body: JSON.stringify(body) }
      ),
    remove: (projectId: string) =>
      request<{ ok: boolean; deletedId: string }>(`/api/projects/${encodeURIComponent(projectId)}`, {
        method: 'DELETE',
      }),
    saveProductionSheet: (
      projectId: string,
      body: {
        productionCycleLabel?: string;
        postingCycleLabel?: string;
        rows: ProductionSheetRow[];
      }
    ) =>
      request<{ ok: boolean; project: ProjectRecord }>(
        `/api/projects/${encodeURIComponent(projectId)}/production-sheet`,
        { method: 'PUT', body: JSON.stringify(body) }
      ),
  },
  holidays: {
    list: () => request<{ holidays: CompanyHolidayRecord[] }>('/api/holidays'),
    create: (body: { date: string; name: string; description?: string; color?: string | null }) =>
      request<{ holiday: CompanyHolidayRecord }>('/api/holidays', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    update: (id: string, body: { date?: string; name?: string; description?: string | null; color?: string | null }) =>
      request<{ ok: boolean; holiday: CompanyHolidayRecord; previousId: string }>(
        `/api/holidays/${encodeURIComponent(id)}`,
        { method: 'PATCH', body: JSON.stringify(body) }
      ),
    remove: (id: string) =>
      request<{ ok: boolean; deletedId: string }>(`/api/holidays/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
  },
  push: {
    config: () => request<{ enabled: boolean; publicKey: string | null }>('/api/push/config'),
    subscribe: (body: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
      request<{ ok: boolean; id: string; enabled: boolean }>('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    unsubscribe: (endpoint: string) =>
      request<{ ok: boolean }>('/api/push/unsubscribe', {
        method: 'POST',
        body: JSON.stringify({ endpoint }),
      }),
    test: () =>
      request<{ ok: boolean; sent: number; failed: number }>('/api/push/test', {
        method: 'POST',
      }),
  },
};
