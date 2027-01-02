export type Role =
  | 'admin'
  | 'sr_dmm'
  | 'jr_dmm'
  | 'sr_pm'
  | 'jr_pm'
  | 'sr_gd'
  | 'jr_gd'
  | 'sr_ve'
  | 'jr_ve'
  | 'sr_vg'
  | 'jr_vg'
  | 'hr_manager'
  | 'client';

export type Department =
  | 'executive'
  | 'digital_marketing'
  | 'project_management'
  | 'creative_production'
  | 'hr'
  | 'client';

export type AppModule =
  | 'content_strategy'
  | 'scripts'
  | 'tasks'
  | 'shoots'
  | 'creative_assets'
  | 'qa_review'
  | 'client_approval'
  | 'publishing'
  | 'reports'
  | 'access_management'
  | 'hr_module';

export const PERMISSION_LEVELS = [
  { level: 0, key: 'no_access', label: 'No Access' },
  { level: 1, key: 'view_only', label: 'View Only' },
  { level: 2, key: 'create', label: 'Create' },
  { level: 3, key: 'edit', label: 'Edit' },
  { level: 4, key: 'assign_tasks', label: 'Assign Tasks' },
  { level: 5, key: 'review', label: 'Review' },
  { level: 6, key: 'approve', label: 'Approve' },
  { level: 7, key: 'full_access', label: 'Full Access' },
] as const;

export type PermissionLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type ModulePermissionMap = Record<AppModule, PermissionLevel>;

export const ALL_MODULES: { key: AppModule; label: string; description: string }[] = [
  { key: 'content_strategy', label: 'Content Strategy', description: 'Monthly content plans & growth direction' },
  { key: 'scripts', label: 'Scripts & Sub-Content', description: 'Reel scripts, captions, hooks & hashtags' },
  { key: 'tasks', label: 'Task Management', description: 'View, create, update & assign tasks' },
  { key: 'shoots', label: 'Shoots & Raw Footage', description: 'Shoot schedules & raw video uploads' },
  { key: 'creative_assets', label: 'Creative Assets', description: 'Poster, carousel, thumbnail & video drafts' },
  { key: 'qa_review', label: 'Internal QA Review', description: '1st-level & 2nd-level creative approvals' },
  { key: 'client_approval', label: 'Client Approval', description: 'Send to client & manage client decisions' },
  { key: 'publishing', label: 'Social Publishing', description: 'Locked publish gate & publishing log' },
  { key: 'reports', label: 'Analytics & Reports', description: 'Performance reports & Recharts dashboards' },
  { key: 'access_management', label: 'Access Management', description: 'Grant/restrict junior permissions (up to own ceiling)' },
  { key: 'hr_module', label: 'HR Module (Isolated)', description: 'Confidential HR records, payroll & policies' },
];

export const ROLE_META: Record<
  Role,
  { label: string; short: string; department: Department; departmentLabel: string; isSenior: boolean; juniorRole?: Role; seniorRole?: Role }
> = {
  admin: { label: 'Admin / Super Admin', short: 'Admin', department: 'executive', departmentLabel: 'Executive', isSenior: true },
  sr_dmm: { label: 'Sr. Digital Marketing Manager', short: 'Sr. DMM', department: 'digital_marketing', departmentLabel: 'Digital Marketing', isSenior: true, juniorRole: 'jr_dmm' },
  jr_dmm: { label: 'Jr. Digital Marketing Manager', short: 'Jr. DMM', department: 'digital_marketing', departmentLabel: 'Digital Marketing', isSenior: false, seniorRole: 'sr_dmm' },
  sr_pm: { label: 'Sr. Project Manager', short: 'Sr. PM', department: 'project_management', departmentLabel: 'Project Management', isSenior: true, juniorRole: 'jr_pm' },
  jr_pm: { label: 'Jr. Project Manager', short: 'Jr. PM', department: 'project_management', departmentLabel: 'Project Management', isSenior: false, seniorRole: 'sr_pm' },
  sr_gd: { label: 'Sr. Graphic Designer', short: 'Sr. GD', department: 'creative_production', departmentLabel: 'Creative Production', isSenior: true, juniorRole: 'jr_gd' },
  jr_gd: { label: 'Jr. Graphic Designer', short: 'Jr. GD', department: 'creative_production', departmentLabel: 'Creative Production', isSenior: false, seniorRole: 'sr_gd' },
  sr_ve: { label: 'Sr. Video Editor', short: 'Sr. VE', department: 'creative_production', departmentLabel: 'Creative Production', isSenior: true, juniorRole: 'jr_ve' },
  jr_ve: { label: 'Jr. Video Editor', short: 'Jr. VE', department: 'creative_production', departmentLabel: 'Creative Production', isSenior: false, seniorRole: 'sr_ve' },
  sr_vg: { label: 'Sr. Videographer', short: 'Sr. VG', department: 'creative_production', departmentLabel: 'Creative Production', isSenior: true, juniorRole: 'jr_vg' },
  jr_vg: { label: 'Jr. Videographer', short: 'Jr. VG', department: 'creative_production', departmentLabel: 'Creative Production', isSenior: false, seniorRole: 'sr_vg' },
  hr_manager: { label: 'HR Manager', short: 'HR', department: 'hr', departmentLabel: 'HR (Independent)', isSenior: true },
  client: { label: 'Client (External)', short: 'Client', department: 'client', departmentLabel: 'Client Portal', isSenior: false },
};

export type PortalType = 'admin' | 'user';

export interface DepartmentMenuItem {
  key: string;
  label: string;
  section: 'overview' | 'tasks' | 'projects' | 'uploads' | 'revisions' | 'approved' | 'raw_footage' | 'progress' | 'notifications' | 'profile';
}

export interface DepartmentRecord {
  slug: string;
  code: string;
  name: string;
  description: string;
  active: boolean;
  isSystem?: boolean;
  menuItems: DepartmentMenuItem[];
  createdAt: string;
  updatedAt: string;
}

export interface DepartmentHistoryEntry {
  fromSlug: string;
  toSlug: string;
  changedAt: string;
  changedByUid: string;
}

export interface CustomRoleRecord {
  id: string;
  slug: string;
  label: string;
  short: string;
  baseRole: Role;
  departmentSlug: string;
  isSenior: boolean;
  createdByUid?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NoticePeriodInfo {
  active: boolean;
  days: number;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD (calculated from startDate + days)
  reason?: string;
  setByUid?: string;
  setByName?: string;
  updatedAt?: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: Role;
  department: Department;
  /** Dynamic DB department slug (e.g. graphic_design, video_editing, seo, content_writing). */
  departmentSlug?: string;
  /** Human-readable job title / designation assigned by Admin. */
  designation?: string;
  /** Multi-department authorization (used for Sr. PM / cross-dept managers). */
  allowedDepartments?: string[];
  /** Audit history preserved whenever Admin reassigns an employee's department. */
  previousDepartmentHistory?: DepartmentHistoryEntry[];
  active: boolean;
  /** Salted scrypt password hash for local backend auth (never returned to clients). */
  passwordHash?: string;
  /** Team Chat access: employees can chat ONLY after HR (or Admin) adds them. */
  chatEnabled?: boolean;
  /** Optional explicit portal access list. If omitted: admin -> ['admin'], all others -> ['user']. */
  portalAccess?: PortalType[];
  /** Explicit server-only flag allowing a non-admin account into the Admin Portal. */
  isAdminAuthorized?: boolean;
  seniorUid?: string | null;
  jrPmCanAssignProduction?: boolean;
  /** Department-wise task assignment permissions granted to Jr. PM by Sr. PM / Admin. */
  jrPmAssignableDepartments?: string[];
  /** Explicit sidebar menu keys granted to this employee (null/undefined = all default items visible). */
  allowedSidebarKeys?: string[] | null;
  /** HR Policy: employees on probation earn 0 paid leave per month (non-probation earn +1/month with carry-forward). */
  isProbation?: boolean;
  /** Optional HR/Admin manual override map for Paid Leave Left, keyed by YYYY-MM. */
  manualPaidLeaveOverrides?: Record<string, number>;
  /** Optional explicit joining date (YYYY-MM-DD) used for paid leave accrual & payroll slips. */
  dateOfJoining?: string;
  /** Optional personal & emergency contact details. */
  dateOfBirth?: string;
  contactNumber?: string;
  emergencyContactNumber?: string;
  address?: string;
  /** Saved employee payroll/bank details auto-fetched inside Payroll & Salary Slips. */
  employeeCode?: string;
  bankName?: string;
  bankAccountNumber?: string;
  ifscCode?: string;
  /** Saved monthly salary structure auto-fetched inside Payroll & Salary Slips. */
  salaryStructure?: {
    basicSalary: number;
    hra: number;
    medicalAllowance: number;
    cityCompensatoryAllowance: number;
    tiffinAllowance: number;
    assistantAllowance: number;
    dearnessAllowance: number;
    specialBonus: number;
    pf: number;
    professionalTax: number;
    tds: number;
    esic: number;
    securityDeposit: number;
    /** When true (default), securityDeposit auto-calculates as 10% of basicSalary. */
    autoSecurityDeposit?: boolean;
  };
  /** Optional HR-assigned notice period details. */
  noticePeriod?: NoticePeriodInfo | null;
  /** Optional profile photo (compressed JPEG/PNG/WebP data URL). */
  avatarUrl?: string | null;
  /** Preferred display mode: light or dark. */
  themePreference?: 'light' | 'dark';
  /** Selected notification ringtone ID ('classic_chime'..'zen_gong' or 'custom'). */
  ringtoneId?: string;
  /** Custom uploaded ringtone metadata & data URL. */
  customRingtoneName?: string | null;
  /** Optional list of employee UIDs who can view this user's shared calendar notes (read-only). */
  sharedCalendarWithUids?: string[];
  customRingtoneDataUrl?: string | null;
  /** Optional Admin/HR-created custom role metadata (preserves underlying security `role`). */
  customRoleId?: string | null;
  customRoleLabel?: string | null;
  permissions: ModulePermissionMap;
  createdAt: string;
  updatedAt: string;
}

export interface SidebarAccessItem {
  key: string;
  label: string;
  group: 'Main / Department' | 'Projects & Workspace' | 'HR & Attendance' | 'Personal' | 'Admin Portal Pages';
  hrOnly?: boolean;
  adminOnly?: boolean;
}

export const SIDEBAR_ACCESS_ITEMS: SidebarAccessItem[] = [
  { key: 'dashboard', label: 'Dashboard', group: 'Main / Department' },
  { key: 'tasks', label: 'Tasks', group: 'Main / Department' },
  { key: 'uploads', label: 'Uploads / Submissions', group: 'Main / Department' },
  { key: 'approved', label: 'Approved Work', group: 'Main / Department' },
  { key: 'notifications', label: 'Notifications', group: 'Main / Department' },
  { key: 'projects_new', label: 'Assign New Task', group: 'Projects & Workspace' },
  { key: 'dept_calendar', label: 'Calendar', group: 'Projects & Workspace' },
  { key: 'dept_chat', label: 'Team Chat', group: 'Projects & Workspace' },
  { key: 'hr_approvals', label: 'Approvals (HR & Attendance)', group: 'HR & Attendance' },
  { key: 'hr_reports', label: 'Working & Task Report (Team)', group: 'HR & Attendance' },
  { key: 'hr_employees', label: 'HR Employees', group: 'HR & Attendance', hrOnly: true },
  { key: 'hr_attendance_sheet', label: 'HR Attendance Sheet', group: 'HR & Attendance', hrOnly: true },
  { key: 'hr_payroll', label: 'Payroll & Salary Slips', group: 'HR & Attendance', hrOnly: true },
  { key: 'personal_profile', label: 'Profile', group: 'Personal' },
  { key: 'personal_attendance', label: 'My Attendance', group: 'Personal' },
  { key: 'personal_regularization', label: 'Regularization', group: 'Personal' },
  { key: 'personal_leave', label: 'Leave', group: 'Personal' },
  { key: 'personal_comp_off', label: 'Comp-Off', group: 'Personal' },
  { key: 'personal_payroll', label: 'My Salary Slips', group: 'Personal' },
  { key: 'personal_report', label: 'Working & Task Report (My)', group: 'Personal' },
  // Admin Portal Pages (strictly Admin-grantable to delegated employees)
  { key: 'admin_dashboard', label: 'Admin Dashboard', group: 'Admin Portal Pages', adminOnly: true },
  { key: 'admin_departments', label: 'Departments', group: 'Admin Portal Pages', adminOnly: true },
  { key: 'admin_employees', label: 'Employees', group: 'Admin Portal Pages', adminOnly: true },
  { key: 'admin_clients', label: 'Clients', group: 'Admin Portal Pages', adminOnly: true },
  { key: 'admin_projects_new', label: 'Assign New Task', group: 'Admin Portal Pages', adminOnly: true },
  { key: 'admin_calendar', label: 'Calendar', group: 'Admin Portal Pages', adminOnly: true },
  { key: 'admin_chat', label: 'Team Chat', group: 'Admin Portal Pages', adminOnly: true },
  { key: 'admin_tasks', label: 'Tasks', group: 'Admin Portal Pages', adminOnly: true },
  { key: 'admin_attendance', label: 'Attendance Sheet', group: 'Admin Portal Pages', adminOnly: true },
  { key: 'admin_payroll', label: 'Payroll & Slips', group: 'Admin Portal Pages', adminOnly: true },
  { key: 'admin_reports', label: 'Employee Reports', group: 'Admin Portal Pages', adminOnly: true },
  { key: 'admin_access', label: 'Access Control', group: 'Admin Portal Pages', adminOnly: true },
  { key: 'admin_settings', label: 'Settings', group: 'Admin Portal Pages', adminOnly: true },
];

export interface EmployeeLeaveMonthSummary {
  uid: string;
  displayName: string;
  email: string;
  role: Role;
  designation?: string;
  departmentSlug: string;
  dateOfJoining: string;
  isProbation: boolean;
  month: string; // YYYY-MM
  totalWorkingDays: number;
  attendedWorkingDays: number;
  fullDays: number;
  halfDays: number;
  shortDays: number;
  carryForwardIn: number;
  earnedThisMonth: number;
  availablePaidLeave: number;
  leavesTakenThisMonth: number;
  paidLeaveUsed: number;
  unpaidLeaveDays: number;
  paidLeaveRemaining: number;
  /** True when HR/Admin manually edited Paid Leave Left for this month. */
  manualPaidLeaveOverride?: boolean;
  /** Number of Sundays auto-credited as Full Day in this month. */
  sundayCount?: number;
  /** Number of HR-declared Holidays auto-credited as Full Day in this month. */
  holidayCount?: number;
  /** Number of Sundays on which the employee marked IN (counted as Overtime). */
  sundayOvertimeDays?: number;
  /** Total Overtime minutes worked on Sundays in this month. */
  overtimeMinutes?: number;
  lateSummary?: LateArrivalMonthSummary;
}

export interface CompanyHolidayRecord {
  id: string; // e.g., hol_2027-01-26
  date: string; // YYYY-MM-DD
  name: string;
  description?: string | null;
  /** Optional custom hex colour for Calendar display (default '#be123c'). */
  color?: string | null;
  declaredByUid: string;
  declaredByName: string;
  createdAt: string;
}

/** Pure timezone-safe check: returns true if YYYY-MM-DD falls on a Sunday. */
export function isSundayDateKey(dateKey: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
}

export type ArrivalStatus = 'none' | 'on_time' | 'grace_late' | 'after_cutoff';

export interface LateArrivalMonthSummary {
  month: string; // YYYY-MM (IST)
  officeStartTime: '09:30';
  graceCutoffTime: '09:50';
  graceLimit: number; // 3
  lateArrivalCount: number; // total arrivals after 9:30 AM IST
  graceDaysUsed: number; // 0..3 (ONLY 9:31–9:50 AM arrivals)
  graceDaysRemaining: number; // 3 - graceDaysUsed (0..3)
  halfDaysDueToLate: number; // 4th+ grace-window arrivals + all >= 9:51 AM arrivals
  afterCutoffCount: number; // arrivals >= 9:51 AM IST
  resetDate: string; // 1st day of next calendar month (YYYY-MM-01)
}

export interface EmployeeMonthlyRecordResponse {
  summary: EmployeeLeaveMonthSummary;
  days: (AttendanceRecord & { isOnApprovedLeave: boolean; leaveType?: string | null })[];
  monthHistory: {
    month: string;
    carryIn: number;
    earned: number;
    leavesTaken: number;
    paidUsed: number;
    unpaid: number;
    closingBalance: number;
  }[];
}

export interface PayrollSlipRecord {
  id: string;
  month: string; // YYYY-MM
  employeeUid: string;
  employeeName: string;
  employeeCode: string;
  designation: string;
  departmentSlug: string;
  dateOfJoining: string;
  email: string;
  bankAccountNumber: string;
  bankName: string;
  ifscCode: string;
  // Attendance & Leave Summary
  totalWorkingDays: number;
  attendedWorkingDays: number;
  casualLeavePaid: number;
  totalLeaveDays: number;
  unpaidLeaveDays: number;
  perDaySalary: number;
  // Earnings (Rs.)
  basicSalary: number;
  hra: number;
  medicalAllowance: number;
  cityCompensatoryAllowance: number;
  tiffinAllowance: number;
  assistantAllowance: number;
  dearnessAllowance: number;
  specialBonus: number;
  // Deductions (Rs.)
  pf: number;
  professionalTax: number;
  tds: number;
  esic: number;
  securityDeposit: number;
  leaveDeduction: number;
  // Totals
  grossEarnings: number;
  totalDeductions: number;
  netSalary: number;
  // Payment Info
  paymentDate: string; // ISO date or '' (shows "Not Paid Yet")
  paymentMethod: 'BANK TRANSFER' | 'UPI' | 'CASH' | 'CHEQUE';
  paymentStatus: 'PENDING' | 'PAID';
  // Delivery metadata
  sentToEmployee: boolean;
  sentAt?: string | null;
  generatedByUid: string;
  generatedByName: string;
  generatedAt: string;
  updatedAt: string;
}

export interface SystemSettings {
  agencyName: string;
  sessionTtlHours: number;
  strictPortalSeparation: boolean;
  enforceHrFirewall: boolean;
  requireClientApprovalBeforePublish: boolean;
  updatedAt: string;
  updatedByUid: string;
}

export type TaskStatus =
  | 'new'
  | 'assigned'
  | 'accepted'
  | 'in_progress'
  | 'completed_pending_review'
  | 'under_review'
  | 'revision_required'
  | 'approved'
  | 'rejected'
  | 'completed';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface TaskHistoryEntry {
  id: string;
  action: string;
  actorUid: string;
  actorName: string;
  actorRole: Role;
  status: TaskStatus;
  comment?: string;
  timestamp: string;
}

export interface TaskItem {
  id: string;
  title: string;
  description: string;
  department: Department;
  assignedByUid: string;
  assignedByName?: string;
  assignedByRole: Role;
  assigneeUid: string;
  assigneeName?: string;
  assigneeDepartmentSlug?: string;
  assigneeRole: Role;
  priority: TaskPriority;
  status: TaskStatus;
  /** Optional start date (YYYY-MM-DD) for multi-day calendar tasks. */
  startDate?: string | null;
  dueDate: string;
  /** Optional scheduled time in 24h HH:MM format (e.g. '10:00'). */
  startTime?: string | null;
  /** Optional 24h HH:MM end time (e.g. '11:30'). */
  endTime?: string | null;
  /** Optional custom calendar display hex colour (e.g. '#e11d48'). */
  color?: string | null;
  workflowId?: string | null;
  /** Optional permanent link to a Project Management record & Reel tracker item. */
  projectId?: string | null;
  projectName?: string | null;
  reelId?: string | null;
  reelNumber?: number | null;
  /** Multiple selected reels/posts when a task covers more than one item. */
  reelIds?: string[];
  reelNumbers?: number[];
  /** Where the task was created — only 'calendar' tasks appear on the Calendar grid. */
  source?: 'calendar' | 'assign_new_task' | 'tasks_page' | null;
  taskCategory?: string | null;
  referenceFiles?: string[];
  additionalInstructions?: string | null;
  latestDelayReason?: string | null;
  expectedCompletionDate?: string | null;
  attachments: AssetVersion[];
  readByUid?: string | null;
  readByName?: string | null;
  readAt?: string | null;
  acceptedAt?: string | null;
  forwardedByUid?: string | null;
  forwardedByName?: string | null;
  forwardedAt?: string | null;
  completedByUid?: string | null;
  completedByName?: string | null;
  completedAt?: string | null;
  reviewedByUid?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  reviewComment?: string | null;
  returnReason?: string | null;
  rejectionReason?: string | null;
  revisionCount?: number;
  submissionCount?: number;
  timerRunning?: boolean;
  timerStartedAt?: string | null;
  loggedSeconds?: number;
  history?: TaskHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface UserActivityEvent {
  id: string;
  kind: 'timer' | 'review' | 'status' | 'task' | 'attendance';
  message: string;
  actorName: string;
  taskId?: string | null;
  taskTitle?: string | null;
  timestamp: string;
}

export type NotificationType =
  | 'task_assigned'
  | 'task_accepted'
  | 'task_completed_pending_review'
  | 'task_returned_for_review'
  | 'task_approved'
  | 'task_revision_required'
  | 'task_rejected'
  | 'deadline_approaching'
  | 'project_created'
  | 'project_assigned'
  | 'reel_delay_alert'
  | 'reel_completed'
  | 'project_production_ready'
  | 'reel_uploaded_done'
  | 'project_completed_auto'
  | 'project_completed_manual';

export interface NotificationRecord {
  id: string;
  recipientUid: string;
  type: NotificationType;
  title: string;
  message: string;
  taskId?: string | null;
  taskTitle?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  reelNumber?: number | null;
  departmentSlug?: string | null;
  assignedByUid?: string | null;
  assignedByName?: string | null;
  completedByUid?: string | null;
  completedByName?: string | null;
  taskStatus?: TaskStatus | null;
  dedupeKey?: string | null;
  read: boolean;
  readAt?: string | null;
  createdAt: string;
}

export interface TaskSyncResponse {
  uid: string;
  role: Role;
  isManagerView: boolean;
  employee: {
    myAssigned: TaskItem[];
    myPending: TaskItem[];
    submitted: TaskItem[];
    revisionRequired: TaskItem[];
    completed: TaskItem[];
  };
  manager: {
    assignedByMe: TaskItem[];
    pendingReviews: TaskItem[];
    approved: TaskItem[];
    revisionRequests: TaskItem[];
    rejected: TaskItem[];
  };
  syncedAt: string;
}

// Diagram 5 exact workflow stages
export type WorkflowStage =
  | 'strategy'                  // Sr. DMM creates strategy & assigns to Jr. DMM
  | 'scripting'                 // Jr. DMM prepares scripts & sub-content
  | 'pm_requirements'           // Sr. PM reviews production requirements
  | 'production_coord'          // Jr. PM coordinates production
  | 'shooting'                  // Sr. / Jr. Videographer shoots & uploads raw footage
  | 'raw_footage_review'        // Sr. PM checks raw footage & assigns to Sr. VE / Sr. GD
  | 'creative_production'       // Sr. VE / Sr. GD creates content (can assign Jr.)
  | 'first_review'              // Jr. PM 1st-Level Review
  | 'second_review'             // Sr. PM 2nd-Level Review
  | 'client_review'             // Client Portal Preview & Decision
  | 'post_client_pm_handoff'    // After Client YES -> Sr. PM assigns task to Sr. DMM
  | 'post_client_dmm_handoff'   // Sr. DMM final check & assigns task to Jr. DMM
  | 'ready_to_publish'          // Jr. DMM publishes (hard-locked gate)
  | 'published'                 // Publishing Log updated
  | 'reported';                 // Performance Report generated (END)

export interface AssetVersion {
  id: string;
  version: number;
  kind: 'raw_footage' | 'video_draft' | 'poster_draft' | 'script_doc' | 'final_asset';
  fileName: string;
  url: string;
  uploadedByUid: string;
  uploadedByRole: Role;
  note?: string;
  createdAt: string;
}

export interface WorkflowEvent {
  id: string;
  stage: WorkflowStage;
  action: string;
  actorUid: string;
  actorRole: Role;
  decision?: 'YES' | 'NO';
  comment?: string;
  timestamp: string;
}

export interface WorkflowItem {
  id: string;
  title: string;
  clientName: string;
  clientUid: string;
  contentType: 'Reel' | 'Poster' | 'Carousel' | 'Promo Video';
  platform: 'Instagram' | 'Facebook' | 'YouTube';
  stage: WorkflowStage;
  currentOwnerRole: Role;
  revisionCount: number;
  internalApproved: boolean;
  clientApproved: boolean;
  pmPostClientAssigned: boolean;
  dmmPostClientAssigned: boolean;
  rawFootageBy?: string;
  assignedJuniorUid?: string | null;
  assignedJuniorName?: string | null;
  assignedCreativeLead?: 'sr_ve' | 'sr_gd';
  assignedCreativeJunior?: 'jr_ve' | 'jr_gd' | null;
  description?: string;
  strategyNotes?: string;
  scriptText?: string;
  clientFeedback?: string;
  publishedUrl?: string;
  metrics?: { reach: number; likes: number; leads: number; conversions: number };
  assets: AssetVersion[];
  history: WorkflowEvent[];
  dueDate: string;
  /** Optional scheduled time in 24h HH:MM format (e.g. '14:00'). */
  startTime?: string | null;
  /** Optional end time in 24h HH:MM format (e.g. '15:30'). */
  endTime?: string | null;
  color?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  category: 'permission' | 'task' | 'workflow' | 'security';
  actorUid: string;
  actorRole: Role;
  message: string;
  targetUid?: string;
  timestamp: string;
}

export type AttendanceAction = 'in' | 'break' | 'break_end' | 'out';
export type AttendanceStatus = 'not_marked' | 'in' | 'on_break' | 'out';
export type AttendanceDayStatus = 'full_day' | 'half_day' | 'short_day' | 'in_progress' | 'absent';

export const FULL_DAY_MINUTES = 480; // 8 hours
export const HALF_DAY_MINUTES = 240; // 4 hours

export const DAY_STATUS_META: Record<AttendanceDayStatus, { label: string; short: string; cls: string }> = {
  full_day: { label: 'Full Day', short: 'Full Day', cls: 'bg-[#e4f3ea] text-[#157547]' },
  half_day: { label: 'Half Day', short: 'Half Day', cls: 'bg-[#fdf4d8] text-[#946200]' },
  short_day: { label: 'Short / Absent', short: 'Short', cls: 'bg-[#fbeaea] text-[#a93b3b]' },
  in_progress: { label: 'Working (< 4h)', short: 'Working', cls: 'bg-[#e6f0fb] text-[#285a8c]' },
  absent: { label: 'Absent', short: 'Absent', cls: 'bg-[#f1f4f7] text-[#6d7f8e]' },
};

export interface AttendancePunch {
  action: AttendanceAction;
  timestamp: string;
}

export interface AttendanceRecord {
  id: string; // `${uid}_${date}`
  uid: string;
  displayName: string;
  role: Role;
  department: Department;
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  inTime?: string | null;
  outTime?: string | null;
  breakMinutes?: number;
  loggedMinutes: number;
  dayStatus?: AttendanceDayStatus;
  manualLoggedOverride?: boolean;
  isSunday?: boolean;
  isHoliday?: boolean;
  holidayName?: string | null;
  isSundayOvertime?: boolean;
  overtimeMinutes?: number;
  arrivalStatus?: ArrivalStatus;
  isLate?: boolean;
  inTimeIst?: string | null; // e.g. "09:31 AM IST"
  graceDayUsed?: boolean;
  graceDayNumber?: number | null; // 1, 2, or 3 when grace was consumed
  lateHalfDay?: boolean;
  lateReason?: string | null;
  punches: AttendancePunch[];
  note?: string | null;
  editedByName?: string | null;
  updatedAt: string;
}

export function calcAttendanceBreakMinutes(
  punches: AttendancePunch[] = [],
  nowMs: number = Date.now(),
  isToday: boolean = true
): number {
  let breakMs = 0;
  let breakStart: number | null = null;
  const sorted = [...punches].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  for (const p of sorted) {
    const t = new Date(p.timestamp).getTime();
    if (Number.isNaN(t)) continue;
    if (p.action === 'break') {
      if (breakStart === null) breakStart = t;
    } else if (p.action === 'break_end' || p.action === 'out') {
      if (breakStart !== null && t > breakStart) {
        breakMs += t - breakStart;
      }
      breakStart = null;
    }
  }
  if (breakStart !== null && isToday) {
    breakMs += Math.max(0, nowMs - breakStart);
  }
  return Math.floor(breakMs / 60000);
}

export function calcAttendanceLoggedMinutes(params: {
  inTime?: string | null;
  outTime?: string | null;
  punches?: AttendancePunch[];
  date?: string;
  status?: AttendanceStatus;
  editedByName?: string | null;
  manualLoggedOverride?: boolean;
  loggedMinutes?: number;
  nowMs?: number;
  todayKey?: string;
}): number {
  if (params.manualLoggedOverride && typeof params.loggedMinutes === 'number') {
    return Math.max(0, Math.round(params.loggedMinutes));
  }
  const nowMs = params.nowMs ?? Date.now();
  const todayKey = params.todayKey ?? new Date(nowMs).toISOString().slice(0, 10);
  const isToday = !params.date || params.date === todayKey;
  const punches = params.punches || [];

  // Not marked -> never compute logged hours from stale timestamps
  if (params.status === 'not_marked') {
    return 0;
  }

  // When HR/Admin explicitly set IN & OUT times AND status is Marked OUT (no manual override),
  // calculate directly from IN -> OUT minus breaks. NEVER use OUT time while still IN / On Break!
  if (params.status === 'out' && params.editedByName && params.inTime && params.outTime) {
    const inMs = new Date(params.inTime).getTime();
    const outMs = new Date(params.outTime).getTime();
    if (!Number.isNaN(inMs) && !Number.isNaN(outMs) && outMs >= inMs) {
      const grossMins = Math.round((outMs - inMs) / 60000);
      const breakMins = calcAttendanceBreakMinutes(punches, nowMs, false);
      return Math.max(0, grossMins - breakMins);
    }
  }

  // Standard punch-pair calculation (respects IN, BREAK, BREAK END, OUT)
  if (punches.length > 0) {
    let totalMs = 0;
    let activeStart: number | null = null;
    const sorted = [...punches].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    for (const p of sorted) {
      const t = new Date(p.timestamp).getTime();
      if (Number.isNaN(t)) continue;
      if (p.action === 'in' || p.action === 'break_end') {
        if (activeStart === null) activeStart = t;
      } else if (p.action === 'break' || p.action === 'out') {
        if (activeStart !== null && t > activeStart) {
          totalMs += t - activeStart;
          activeStart = null;
        }
      }
    }
    if (activeStart !== null && isToday && params.status !== 'out') {
      totalMs += Math.max(0, nowMs - activeStart);
    }
    return Math.floor(totalMs / 60000);
  }

  // Fallback when only IN / OUT timestamps exist (no punch log) and status is Marked OUT
  if (params.status === 'out' && params.inTime && params.outTime) {
    const inMs = new Date(params.inTime).getTime();
    const outMs = new Date(params.outTime).getTime();
    if (!Number.isNaN(inMs) && !Number.isNaN(outMs) && outMs >= inMs) {
      return Math.round((outMs - inMs) / 60000);
    }
  }
  if (params.inTime && isToday && params.status === 'in') {
    const inMs = new Date(params.inTime).getTime();
    if (!Number.isNaN(inMs)) {
      return Math.max(0, Math.floor((nowMs - inMs) / 60000));
    }
  }
  return 0;
}

export function calcAttendanceDayStatus(loggedMinutes: number, status: AttendanceStatus): AttendanceDayStatus {
  if (status === 'not_marked' && loggedMinutes <= 0) return 'absent';
  if (loggedMinutes >= FULL_DAY_MINUTES) return 'full_day';
  if (loggedMinutes >= HALF_DAY_MINUTES) return 'half_day';
  if (status === 'in' || status === 'on_break') return 'in_progress';
  if (loggedMinutes > 0) return 'short_day';
  return 'absent';
}

// =========================================================================
// IST (Asia/Kolkata) LATE ARRIVAL & MONTHLY 3-DAY GRACE RULES
//   - Office start time: 9:30 AM IST (<= 9:30 AM -> Full Day, no grace used)
//   - Grace window: 9:31 AM – 9:50 AM IST (1st..3rd -> Full Day; 4th+ -> Half Day)
//   - Strict cutoff: >= 9:51 AM IST -> Immediate Half Day, NO grace consumed
//   - Auto-resets on the 1st of every calendar month at 12:00 AM IST
// =========================================================================
export const OFFICE_START_MINUTES = 9 * 60 + 30; // 570 (09:30 AM IST)
export const GRACE_CUTOFF_MINUTES = 9 * 60 + 50; // 590 (09:50 AM IST)
export const MONTHLY_GRACE_LIMIT = 3;

const istFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

export function getIstDateTimeParts(input: string | Date = new Date()): {
  dateKey: string;
  monthKey: string;
  hour: number;
  minute: number;
  minutesOfDay: number;
  label12: string;
} {
  const dt = typeof input === 'string' ? new Date(input) : input;
  const safe = Number.isNaN(dt.getTime()) ? new Date() : dt;
  const parts = istFormatter.formatToParts(safe);
  const pick = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const y = pick('year');
  const m = pick('month');
  const d = pick('day');
  let hour = Number(pick('hour'));
  if (hour === 24) hour = 0;
  const minute = Number(pick('minute'));
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
  return {
    dateKey: `${y}-${m}-${d}`,
    monthKey: `${y}-${m}`,
    hour,
    minute,
    minutesOfDay: hour * 60 + minute,
    label12: `${String(h12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${ampm} IST`,
  };
}

export function todayIstDateKey(): string {
  return getIstDateTimeParts(new Date()).dateKey;
}

export function nextMonthStartKey(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return `${ym}-01`;
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  return `${nextY}-${String(nextM).padStart(2, '0')}-01`;
}

export function evaluateEmployeeMonthLateRules(
  records: AttendanceRecord[],
  month: string
): {
  enrichedByDate: Map<string, AttendanceRecord>;
  summary: LateArrivalMonthSummary;
} {
  // Deduplicate by date (one record per employee per date) & sort chronologically
  const uniqueByDate = new Map<string, AttendanceRecord>();
  for (const r of records) {
    if (!r.date.startsWith(`${month}-`)) continue;
    uniqueByDate.set(r.date, r);
  }
  const sorted = Array.from(uniqueByDate.values()).sort((a, b) => a.date.localeCompare(b.date));

  let graceDaysUsed = 0;
  let lateArrivalCount = 0;
  let halfDaysDueToLate = 0;
  let afterCutoffCount = 0;
  const enrichedByDate = new Map<string, AttendanceRecord>();

  for (const rec of sorted) {
    if (!rec.inTime || rec.status === 'not_marked') {
      enrichedByDate.set(rec.date, {
        ...rec,
        arrivalStatus: 'none',
        isLate: false,
        inTimeIst: null,
        graceDayUsed: false,
        graceDayNumber: null,
        lateHalfDay: false,
        lateReason: null,
      });
      continue;
    }

    // Preserve explicit HR/Admin manual corrections cleanly
    if (rec.editedByName) {
      const istParts = getIstDateTimeParts(rec.inTime);
      enrichedByDate.set(rec.date, {
        ...rec,
        inTimeIst: istParts.label12,
        arrivalStatus: rec.arrivalStatus ?? 'none',
        isLate: rec.isLate ?? false,
        graceDayUsed: rec.graceDayUsed ?? false,
        graceDayNumber: rec.graceDayNumber ?? null,
        lateHalfDay: rec.lateHalfDay ?? false,
      });
      continue;
    }

    const ist = getIstDateTimeParts(rec.inTime);
    const mins = ist.minutesOfDay;
    let arrivalStatus: ArrivalStatus = 'on_time';
    let isLate = false;
    let graceDayUsed = false;
    let graceDayNumber: number | null = null;
    let lateHalfDay = false;
    let lateReason: string | null = null;
    let dayStatus: AttendanceDayStatus = rec.dayStatus ?? calcAttendanceDayStatus(rec.loggedMinutes, rec.status);

    if (mins <= OFFICE_START_MINUTES) {
      arrivalStatus = 'on_time';
      isLate = false;
      lateReason = 'On time (≤ 9:30 AM IST)';
      if (rec.status === 'in' || rec.status === 'on_break') {
        dayStatus = 'full_day';
      }
    } else if (mins <= GRACE_CUTOFF_MINUTES) {
      // Grace window: 9:31 AM – 9:50 AM IST
      isLate = true;
      lateArrivalCount += 1;
      arrivalStatus = 'grace_late';
      if (graceDaysUsed < MONTHLY_GRACE_LIMIT) {
        graceDaysUsed += 1;
        graceDayUsed = true;
        graceDayNumber = graceDaysUsed;
        lateHalfDay = false;
        lateReason = `Late arrival — Grace Day ${graceDaysUsed}/${MONTHLY_GRACE_LIMIT} (Full Day)`;
        if (rec.status === 'in' || rec.status === 'on_break') {
          dayStatus = 'full_day';
        }
      } else {
        graceDayUsed = false;
        graceDayNumber = null;
        lateHalfDay = true;
        halfDaysDueToLate += 1;
        lateReason = 'Late arrival — Monthly 3/3 grace exhausted (Auto Half Day)';
        dayStatus = dayStatus === 'short_day' ? 'short_day' : 'half_day';
      }
    } else {
      // Strict rule: >= 9:51 AM IST -> Immediate Half Day, NO grace consumed!
      isLate = true;
      lateArrivalCount += 1;
      afterCutoffCount += 1;
      arrivalStatus = 'after_cutoff';
      graceDayUsed = false;
      graceDayNumber = null;
      lateHalfDay = true;
      halfDaysDueToLate += 1;
      lateReason = 'Late after 9:50 AM IST — Auto Half Day (No grace used)';
      dayStatus = dayStatus === 'short_day' ? 'short_day' : 'half_day';
    }

    enrichedByDate.set(rec.date, {
      ...rec,
      dayStatus,
      inTimeIst: ist.label12,
      arrivalStatus,
      isLate,
      graceDayUsed,
      graceDayNumber,
      lateHalfDay,
      lateReason,
    });
  }

  return {
    enrichedByDate,
    summary: {
      month,
      officeStartTime: '09:30',
      graceCutoffTime: '09:50',
      graceLimit: MONTHLY_GRACE_LIMIT,
      lateArrivalCount,
      graceDaysUsed,
      graceDaysRemaining: Math.max(0, MONTHLY_GRACE_LIMIT - graceDaysUsed),
      halfDaysDueToLate,
      afterCutoffCount,
      resetDate: nextMonthStartKey(month),
    },
  };
}

export interface ClientRecord {
  id: string;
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
  status: 'Active' | 'Archived';
  archivedAt?: string | null;
  archivedBy?: string | null;
  archiveReason?: string | null;
  previousStatus?: string | null;
  cycleCount: number;
  taskCount: number;
  createdAt: string;
}

export interface ChatMessageReply {
  id: string;
  senderUid: string;
  senderName: string;
  text: string;
  fromGroupName?: string | null;
}

export interface ChatMessageReport {
  reportedByUid: string;
  reportedByName: string;
  reason: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  threadId: string;
  senderUid: string;
  senderName: string;
  senderRole: Role;
  text: string;
  timestamp: string;
  /** UIDs of recipients whose client has received this message (double grey tick). */
  deliveredToUids?: string[];
  deliveredAt?: string | null;
  /** UIDs of recipients who have opened/read this thread (double blue tick). */
  readByUids?: string[];
  readAt?: string | null;
  /** Quoted message when replying (or replying privately from a group). */
  replyTo?: ChatMessageReply | null;
  /** True when forwarded from another conversation. */
  forwarded?: boolean;
  /** True when sent via Broadcast. */
  broadcast?: boolean;
  /** Emoji -> array of user UIDs who reacted. */
  reactions?: Record<string, string[]>;
  /** Pinned state inside the thread. */
  pinnedAt?: string | null;
  pinnedByUid?: string | null;
  pinnedByName?: string | null;
  /** Per-user starred message list. */
  starredByUids?: string[];
  /** Per-user "Delete for me" list. */
  deletedForUids?: string[];
  /** True when deleted for everyone by sender or Admin. */
  deletedForEveryone?: boolean;
  deletedAt?: string | null;
  deletedByName?: string | null;
  /** Moderation reports submitted by users (Admin notified). */
  reports?: ChatMessageReport[];
}

export interface ChatGroup {
  id: string;
  name: string;
  memberUids: string[];
  createdByUid: string;
  createdAt: string;
}

export type HrRequestType = 'regularization' | 'leave' | 'comp_off';
export type HrRequestStatus = 'pending' | 'approved' | 'rejected';

export interface RegularizationBreakEntry {
  start: string; // "HH:MM" (24h IST)
  end: string;   // "HH:MM" (24h IST)
}

export interface RecordedAttendanceSnapshot {
  inTime?: string | null;
  outTime?: string | null;
  breaks?: RegularizationBreakEntry[];
  breakMinutes?: number;
  loggedMinutes?: number;
  statusLabel?: string;
}

export interface RegularizationHistoryEntry {
  action: string;
  actorName: string;
  note?: string | null;
  timestamp: string;
}

export interface HrRequestRecord {
  id: string;
  type: HrRequestType;
  uid: string;
  displayName: string;
  role: Role;
  departmentSlug: string;
  status: HrRequestStatus;
  date: string; // Primary date / start date / worked date
  endDate?: string; // Leave end date
  subType?: string; // e.g., Sick Leave, Casual Leave, Paid Leave, Forgot to mark OUT
  requestedIn?: string; // Regularization IN time (HH:MM 24h IST)
  requestedOut?: string; // Regularization OUT time (HH:MM 24h IST)
  requestedBreakMinutes?: number; // Regularization Break duration (minutes)
  requestedBreaks?: RegularizationBreakEntry[]; // Detailed break intervals (HH:MM - HH:MM)
  requestedStatus?: string | null; // Optional requested attendance status
  recordedSnapshot?: RecordedAttendanceSnapshot | null; // Snapshot captured at submission time
  history?: RegularizationHistoryEntry[]; // Chronological audit trail
  hours?: number; // Comp-off hours
  reason: string;
  reviewedByUid?: string | null;
  reviewedByName?: string | null;
  reviewNote?: string | null;
  reviewedAt?: string | null;
  /** True when this request (from HR or Project Manager) can only be approved/rejected by Admin. */
  requiresAdminApproval?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type EmployeeReportPeriod = 'daily' | 'weekly' | 'monthly';

export interface EmployeeReportTaskSummary {
  id: string;
  title: string;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate?: string;
  createdAt?: string;
  completedAt?: string | null;
  updatedAt: string;
}

export interface EmployeeReportWorkflowAction {
  workflowId: string;
  workflowTitle: string;
  action: string;
  decision?: 'YES' | 'NO';
  timestamp: string;
}

export interface EmployeeReportDaySummary {
  date: string;
  status: AttendanceStatus;
  dayStatus: AttendanceDayStatus;
  loggedMinutes: number;
  breakMinutes: number;
  inTime?: string | null;
  outTime?: string | null;
}

export interface EmployeeReportRow {
  uid: string;
  displayName: string;
  email: string;
  role: Role;
  departmentSlug: string;
  daysMarked: number;
  fullDays: number;
  halfDays: number;
  shortDays: number;
  inProgressDays: number;
  approvedLeaves: number;
  totalLoggedMinutes: number;
  totalBreakMinutes: number;
  tasksCompleted: number;
  tasksPending?: number;
  tasksInProgress: number;
  tasksAssignedInPeriod: number;
  tasksOverdue: number;
  workflowActions: number;
  completedTaskList: EmployeeReportTaskSummary[];
  pendingTaskList?: EmployeeReportTaskSummary[];
  workflowActionList: EmployeeReportWorkflowAction[];
  attendanceDays: EmployeeReportDaySummary[];
}

export interface EmployeeReportResponse {
  period: EmployeeReportPeriod;
  anchorDate: string;
  startDate: string;
  endDate: string;
  scope: 'all' | 'team' | 'self';
  summary: {
    totalEmployees: number;
    totalFullDays: number;
    totalHalfDays: number;
    totalShortDays: number;
    totalLoggedMinutes: number;
    totalTasksCompleted: number;
    totalTasksPending?: number;
    totalWorkflowActions: number;
  };
  records: EmployeeReportRow[];
}

export interface PersonalCalendarNote {
  id: string;
  ownerUid: string;
  title: string;
  content: string;
  startDate?: string | null;
  date: string; // YYYY-MM-DD (Deadline / main date)
  /** Optional scheduled time in 24h HH:MM format (e.g. '11:30'). */
  startTime?: string | null;
  /** Optional end time in 24h HH:MM format (e.g. '12:30'). */
  endTime?: string | null;
  color?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SharedCalendarNote extends PersonalCalendarNote {
  ownerName: string;
  ownerRole: Role;
}

export type ProjectStatus =
  | 'planning'
  | 'active'
  | 'in_production'
  | 'production_ready'
  | 'publishing'
  | 'delayed'
  | 'completed'
  | 'manually_completed';

export type ProjectCompletionType = 'automatic' | 'manual' | null;

export const REEL_PRODUCTION_STAGES = [
  { key: 'script_pending', label: 'Script Pending' },
  { key: 'script_in_progress', label: 'Script In Progress' },
  { key: 'script_completed', label: 'Script Completed' },
  { key: 'shooting_pending', label: 'Shooting Pending' },
  { key: 'shooting_completed', label: 'Shooting Completed' },
  { key: 'editing_in_progress', label: 'Editing In Progress' },
  { key: 'editing_completed', label: 'Editing Completed' },
  { key: 'review_pending', label: 'Review Pending' },
  { key: 'revision_required', label: 'Revision Required' },
  { key: 'approved', label: 'Approved' },
  { key: 'ready_for_publishing', label: 'Ready for Publishing' },
  { key: 'uploaded', label: 'Uploaded' },
  { key: 'completed', label: 'Completed' },
  { key: 'delayed', label: 'Delayed' },
] as const;

export type ReelStage = (typeof REEL_PRODUCTION_STAGES)[number]['key'];

export const DELAY_REASON_OPTIONS = [
  'Client content not received',
  'Script approval pending',
  'Shooting delayed',
  'Editing taking additional time',
  'Client feedback pending',
  'Technical problem',
  'Employee/resource unavailable',
  'Other',
] as const;

export const MANUAL_COMPLETION_REASON_OPTIONS = [
  'Client cancelled the remaining reels',
  'Client approved partial delivery',
  'Remaining reels are no longer required',
  'Project scope changed',
  'Admin approved early closure',
  'Other',
] as const;

export interface ProjectDelayRecord {
  id: string;
  projectId: string;
  projectName: string;
  reelId: string;
  reelNumber: number;
  reportedByUid: string;
  reportedByName: string;
  reportedByRole: Role;
  originalDeadline: string;
  expectedCompletionDate: string;
  reasonCategory: string;
  reasonDetail?: string | null;
  combinedReason: string;
  status: 'active' | 'resolved';
  resolvedAt?: string | null;
  createdAt: string;
}

export interface ProjectReelHistoryEntry {
  id: string;
  action: string;
  stage: ReelStage;
  actorUid: string;
  actorName: string;
  actorRole: Role;
  note?: string | null;
  timestamp: string;
}

export interface ProjectReelItem {
  id: string;
  projectId: string;
  reelNumber: number;
  title: string;
  /** Content type chosen during Floor Plan naming (default 'reel'). */
  contentType?: 'reel' | 'post';
  /** True once a custom title has been explicitly saved in the Floor Plan editor. */
  floorPlanNamed?: boolean;
  /** Scheduled uploading date (YYYY-MM-DD) chosen in Floor Plan — auto-shown on Calendar. */
  scheduledUploadDate?: string | null;
  stage: ReelStage;
  scriptStatus: 'Pending' | 'In Progress' | 'Completed';
  shootingStatus: 'Pending' | 'In Progress' | 'Completed';
  editingStatus: 'Pending' | 'In Progress' | 'Completed';
  reviewStatus: 'Pending' | 'Revision Required' | 'Approved';
  finalApprovalStatus: 'Pending' | 'Approved';
  uploadStatus: 'Pending' | 'Ready' | 'Uploaded' | 'Completed';
  assignedEmployeeUid?: string | null;
  assignedEmployeeName?: string | null;
  assignedEmployeeRole?: Role | null;
  startDate: string;
  deadline: string;
  expectedCompletionDate?: string | null;
  uploadedAt?: string | null;
  uploadedByUid?: string | null;
  uploadedByName?: string | null;
  delayHistory: ProjectDelayRecord[];
  history: ProjectReelHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectReelCalendarEvent {
  id: string;
  projectId: string;
  projectName: string;
  clientName: string;
  reelId: string;
  reelNumber: number;
  contentType: 'reel' | 'post';
  title: string;
  uploadDate: string; // YYYY-MM-DD
  stage: ReelStage;
  assignedEmployeeRole: Role | null;
  assignedEmployeeName: string | null;
  done: boolean;
}

export function isFloorPlanTask(task: Pick<TaskItem, 'taskCategory' | 'projectId'> | null | undefined): boolean {
  if (!task || !task.projectId) return false;
  return String(task.taskCategory || '').trim().toLowerCase() === 'floor plan';
}

export function isReelFloorPlanNamed(
  reel: Pick<ProjectReelItem, 'title' | 'floorPlanNamed'> | null | undefined
): boolean {
  if (!reel) return false;
  const t = String(reel.title || '').trim();
  if (!t) return false;
  if (reel.floorPlanNamed === true) return true;
  return !/^(reel|post)\s*0*\d+$/i.test(t);
}

export interface ProjectManualCompletionAudit {
  projectId: string;
  projectName: string;
  completedByUid: string;
  completedByName: string;
  completedByDesignation: string;
  completedAt: string;
  reasonCategory: string;
  reasonDetail?: string | null;
  combinedReason: string;
  totalRequiredReels: number;
  completedReels: number;
  pendingReels: number;
  previousStatus: ProjectStatus;
  newStatus: 'manually_completed';
}

export interface ProjectActivityLog {
  id: string;
  projectId: string;
  category: 'project' | 'task' | 'reel' | 'delay' | 'upload' | 'completion';
  action: string;
  details?: string | null;
  actorUid: string;
  actorName: string;
  actorRole: Role;
  reelId?: string | null;
  reelNumber?: number | null;
  taskId?: string | null;
  timestamp: string;
}

export interface ProductionSheetRow {
  id: string;
  meetingDate?: string; // YYYY-MM-DD
  projectMonth?: string; // e.g. 'Nov', 'Dec', 'Jan'
  projectDateRange?: string; // e.g. '1 nov to 14 nov'
  startedOnTime?: '' | 'Yes' | 'No';
  ifNoDate?: string; // YYYY-MM-DD
  contentFloorPlan?: '' | 'Yes' | 'No';
  shooting?: '' | 'Yes' | 'No';
  pendingShoot?: string;
  reelsWorkProgress?: string; // Blank = auto-computed live from project reels
  graphicsWorkProgress?: string; // Blank = auto-computed live from project posts
  delayStatus?: '' | 'On Track' | 'Delay';
  expectedCompletionDate?: string; // YYYY-MM-DD
  reasonForDelay?: string;
  note?: string;
  updatedAt?: string;
  updatedByName?: string;
}

export interface ProjectRecord {
  id: string; // e.g., AVL-PRJ-2027-001
  name: string;
  clientName: string;
  description: string;
  startDate: string; // YYYY-MM-DD
  productionDurationDays: number; // default 15
  productionDeadline: string; // auto startDate + (duration - 1) days
  firstPublishingDate: string; // auto productionDeadline + 1 day
  totalReels: number;
  /** Breakdown of totalReels (deliverables): reels vs posts. Optional for legacy projects. */
  reelCount?: number;
  postCount?: number;
  /** Optional Production View spreadsheet tracker rows & cycle labels. */
  productionCycleLabel?: string;
  postingCycleLabel?: string;
  productionSheetRows?: ProductionSheetRow[];
  assignedSrPmUid?: string | null;
  assignedJrPmUid?: string | null;
  assignedDmmUid?: string | null;
  assignedVeUid?: string | null;
  assignedGdUid?: string | null;
  assignedVgUid?: string | null;
  priority: TaskPriority;
  status: ProjectStatus;
  completionType?: ProjectCompletionType;
  completedAt?: string | null;
  manualCompletionAudit?: ProjectManualCompletionAudit | null;
  createdByUid: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectComputedStats {
  totalProductionDays: number;
  daysCompleted: number;
  remainingDays: number;
  totalReels: number;
  completedReels: number;
  productionReadyReels: number;
  pendingReels: number;
  delayedReels: number;
  productionProgressPct: number;
  uploadProgressPct: number;
  isOverdue: boolean;
}

export interface ProjectSummaryView extends ProjectRecord {
  stats: ProjectComputedStats;
  assignedSrPmName?: string | null;
  assignedJrPmName?: string | null;
  assignedDmmName?: string | null;
  assignedVeName?: string | null;
  assignedGdName?: string | null;
  assignedVgName?: string | null;
}

export interface ProjectsDashboardCounts {
  totalProjects: number;
  activeProjects: number;
  inProduction: number;
  productionReady: number;
  publishing: number;
  completed: number;
  manuallyCompleted: number;
  delayedProjects: number;
}

export interface ProjectDetailsBundle {
  project: ProjectSummaryView;
  teamMembers: {
    uid: string;
    displayName: string;
    email: string;
    role: Role;
    designation?: string;
    departmentSlug?: string;
    assignmentLabel: string;
    avatarUrl?: string | null;
  }[];
  tasks: TaskItem[];
  reels: ProjectReelItem[];
  delays: ProjectDelayRecord[];
  notifications: NotificationRecord[];
  activities: ProjectActivityLog[];
}

export interface CalendarSharingInfo {
  sharedWithUids: string[];
  sharedWithMe: {
    uid: string;
    displayName: string;
    role: Role;
    departmentSlug: string;
  }[];
  availableMembers: {
    uid: string;
    displayName: string;
    role: Role;
    departmentSlug: string;
  }[];
}

export interface PushSubscriptionRecord {
  id: string; // sha256(endpoint).slice(0, 24)
  uid: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string | null;
  createdAt: string;
  updatedAt: string;
}
