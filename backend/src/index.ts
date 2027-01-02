import cors from 'cors';
import crypto from 'crypto';
import express from 'express';
import { z } from 'zod';
import {
  ALL_MODULES,
  AssetVersion,
  AttendanceAction,
  AttendanceRecord,
  calcAttendanceBreakMinutes,
  calcAttendanceDayStatus,
  calcAttendanceLoggedMinutes,
  evaluateEmployeeMonthLateRules,
  getIstDateTimeParts,
  LateArrivalMonthSummary,
  todayIstDateKey,
  ChatGroup,
  ChatMessage,
  ClientRecord,
  CompanyHolidayRecord,
  CustomRoleRecord,
  Department,
  DepartmentMenuItem,
  DepartmentRecord,
  EmployeeLeaveMonthSummary,
  EmployeeMonthlyRecordResponse,
  EmployeeReportPeriod,
  EmployeeReportResponse,
  EmployeeReportRow,
  HrRequestRecord,
  RecordedAttendanceSnapshot,
  RegularizationBreakEntry,
  ModulePermissionMap,
  NoticePeriodInfo,
  NotificationRecord,
  NotificationType,
  PayrollSlipRecord,
  PersonalCalendarNote,
  ProjectReelItem,
  ROLE_META,
  Role,
  TaskHistoryEntry,
  TaskItem,
  TaskStatus,
  TaskSyncResponse,
  UserActivityEvent,
  UserProfile,
  WorkflowItem,
  isFloorPlanTask,
  isReelFloorPlanNamed,
  isSundayDateKey,
} from '../../shared/types.js';
import { ADMIN_PORTAL_URL, authAdmin, CORS_ORIGIN, DEMO_MODE, PORT, USER_PORTAL_URL } from './config.js';
import {
  canUserAccessDepartment,
  defaultMenuItemsForDepartment,
  departmentSlugToBaseDept,
  resolveAuthorizedDepartments,
  resolveUserDepartmentSlug,
  slugifyDepartment,
} from './departments.js';
import { getActiveMailProviderName, isMailConfigured, sendPasswordRecoveryEmail } from './mailer.js';
import {
  getVapidPublicKey,
  isWebPushConfigured,
  makePushSubscriptionId,
  sendWebPushToUser,
  sendWebPushToUsers,
} from './push.js';
import { requireAdminPortal, requireAuth, requireUserPortal } from './middleware.js';
import { closeMongo, initMongo } from './mongo.js';
import { hashPassword, sanitizeUser, verifyPassword } from './password.js';
import {
  canAccessAdminPortal,
  canAccessUserPortal,
  issuePortalToken,
  resolvePortalAccess,
  revokePortalToken,
} from './portal-auth.js';
import {
  canAssignTaskTo,
  canManagePermissionsOf,
  defaultPermissionsForRole,
  hasModuleAccess,
  validatePermissionUpdate,
} from './rbac.js';
import { createProjectsRouter } from './projects-routes.js';
import { store } from './store.js';
import { applyWorkflowAction, WORKFLOW_STAGE_LABELS, WorkflowActionType } from './workflow.js';

export const app = express();
const allowedOrigins = CORS_ORIGIN === '*'
  ? null
  : CORS_ORIGIN.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || !allowedOrigins) return cb(null, true);
      const normalized = origin.replace(/\/+$/, '');
      if (allowedOrigins.includes(normalized)) return cb(null, true);
      return cb(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
  })
);
function isHrTeamMember(u: UserProfile): boolean {
  return u.role === 'hr_manager' || u.department === 'hr' || u.departmentSlug === 'hr';
}

app.use(express.json({ limit: '4mb' }));

// Public health check
app.get('/api/health', (_req, res) => {
  const mode = store.getMode();
  res.json({
    ok: true,
    service: 'adsventures-lab-v2-api',
    mode,
    database: mode === 'mongodb' ? store.getMongoDbName() : mode === 'firestore' ? 'firestore' : 'in-memory',
    demoMode: DEMO_MODE,
  });
});

// Public demo user roster (only exposed when DEMO_MODE=true for portal login testing)
app.get('/api/demo/users', async (_req, res) => {
  if (!DEMO_MODE) {
    res.status(403).json({ error: 'Demo mode is disabled.' });
    return;
  }
  const users = await store.listUsers();
  res.json({
    users: users.map((u) => ({
      uid: u.uid,
      displayName: u.displayName,
      email: u.email,
      role: u.role,
      department: u.department,
      departmentSlug: resolveUserDepartmentSlug(u),
      designation: u.designation,
      portalAccess: resolvePortalAccess(u),
    })),
  });
});

// Helper: Read today's attendance status on login WITHOUT auto-marking IN (attendance IN must be manual).
async function getTodayAttendanceSnapshot(user: UserProfile): Promise<AttendanceRecord> {
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  const existing = await store.getAttendance(user.uid, today);
  if (existing) return enrichAttendance(existing);
  return {
    id: `${user.uid}_${today}`,
    uid: user.uid,
    displayName: user.displayName,
    role: user.role,
    department: user.department,
    date: today,
    status: 'not_marked',
    inTime: null,
    outTime: null,
    loggedMinutes: 0,
    punches: [],
    updatedAt: now,
  };
}

// Helper: Resolve login user via Firebase ID token (prod) OR strictly verified Email + Password (DEMO_MODE)
async function authenticatePortalCredentials(body: {
  idToken?: string;
  email?: string;
  password?: string;
}): Promise<{ ok: true; user: UserProfile } | { ok: false; status: number; error: string }> {
  if (body.idToken && authAdmin) {
    try {
      const decoded = await authAdmin.verifyIdToken(body.idToken);
      const user = await store.getUser(decoded.uid);
      if (!user || !user.active) return { ok: false, status: 403, error: 'Account inactive or profile not found.' };
      return { ok: true, user };
    } catch {
      return { ok: false, status: 401, error: 'Invalid Firebase ID token.' };
    }
  }

  if (DEMO_MODE) {
    if (!body.email || !body.password) {
      return { ok: false, status: 401, error: 'Email and password are required to sign in.' };
    }
    const users = await store.listUsers();
    const user = users.find((u) => u.email.toLowerCase() === body.email!.trim().toLowerCase());
    if (!user || !verifyPassword(body.password, user.passwordHash)) {
      return { ok: false, status: 401, error: 'Invalid email or password.' };
    }
    if (!user.active) return { ok: false, status: 403, error: 'Account is deactivated.' };
    return { ok: true, user };
  }

  return { ok: false, status: 401, error: 'Valid Firebase authentication token is required.' };
}

// =========================================================================
// SEPARATE PORTAL AUTHENTICATION ENDPOINTS (Admin Portal vs User Portal)
// =========================================================================
app.post('/api/auth/admin/login', async (req, res) => {
  const schema = z.object({
    idToken: z.string().optional(),
    email: z.string().email().optional(),
    password: z.string().min(1).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email and password.' });
    return;
  }
  const authResult = await authenticatePortalCredentials(parsed.data);
  if (!authResult.ok) {
    res.status(authResult.status).json({ error: authResult.error });
    return;
  }
  const { user } = authResult;

  // STRICT ADMIN PORTAL VALIDATION: block employees, juniors, Sr. PM, HR, and clients
  if (!canAccessAdminPortal(user)) {
    await store.addAudit({
      category: 'security',
      actorUid: user.uid,
      actorRole: user.role,
      message: `ADMIN LOGIN BLOCKED (403): ${user.displayName} (${ROLE_META[user.role].short}) attempted Admin Portal sign-in.`,
    });
    res.status(403).json({
      error: `Access denied: ${ROLE_META[user.role].label} accounts cannot sign in to the Admin Portal.`,
    });
    return;
  }

  const TEN_HOURS_MS = 10 * 60 * 60 * 1000;
  const session = issuePortalToken(user, 'admin', TEN_HOURS_MS);
  const attendance = await getTodayAttendanceSnapshot(user);

  await store.addAudit({
    category: 'security',
    actorUid: user.uid,
    actorRole: user.role,
    message: `ADMIN LOGIN OK: ${user.displayName} signed in (attendance IN is manual).`,
  });

  res.json({
    portal: 'admin',
    token: session.token,
    expiresAt: session.expiresAt,
    attendance,
    user: sanitizeUser({ ...user, portalAccess: resolvePortalAccess(user) }),
  });
});

app.post('/api/auth/user/login', async (req, res) => {
  const schema = z.object({
    idToken: z.string().optional(),
    email: z.string().email().optional(),
    password: z.string().min(1).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email and password.' });
    return;
  }
  const authResult = await authenticatePortalCredentials(parsed.data);
  if (!authResult.ok) {
    res.status(authResult.status).json({ error: authResult.error });
    return;
  }
  const { user } = authResult;

  // STRICT USER PORTAL VALIDATION: block Admin-only accounts unless explicitly granted 'user'
  if (!canAccessUserPortal(user)) {
    await store.addAudit({
      category: 'security',
      actorUid: user.uid,
      actorRole: user.role,
      message: `USER LOGIN BLOCKED (403): Admin-only account ${user.displayName} attempted User Portal sign-in.`,
    });
    res.status(403).json({
      error: 'Access denied: Admin-only accounts cannot access the User Portal unless separately authorised.',
    });
    return;
  }

  const TEN_HOURS_MS = 10 * 60 * 60 * 1000;
  const session = issuePortalToken(user, 'user', TEN_HOURS_MS);
  const deptSlug = resolveUserDepartmentSlug(user);
  const departmentRecord = await store.getDepartment(deptSlug);
  const redirectPath = `/user/dept/${deptSlug}`;
  const attendance = await getTodayAttendanceSnapshot(user);

  await store.addAudit({
    category: 'security',
    actorUid: user.uid,
    actorRole: user.role,
    message: `USER LOGIN OK: ${user.displayName} (${ROLE_META[user.role].short}) signed in (attendance IN is manual) & redirected to ${redirectPath}.`,
  });

  res.json({
    portal: 'user',
    token: session.token,
    expiresAt: session.expiresAt,
    departmentSlug: deptSlug,
    redirectPath,
    departmentRecord,
    authorizedDepartments: resolveAuthorizedDepartments(user),
    attendance,
    user: sanitizeUser({
      ...user,
      departmentSlug: deptSlug,
      allowedDepartments: resolveAuthorizedDepartments(user),
      portalAccess: resolvePortalAccess(user),
    }),
  });
});

app.post('/api/auth/logout', (req, res) => {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    revokePortalToken(authHeader.slice(7).trim());
  }
  res.json({ ok: true });
});

// =========================================================================
// FORGOT PASSWORD (Real Email Recovery Link — NEVER shown on screen!)
// - Only emails present in DB receive a recovery email.
// - Raw token is sent ONLY via email; DB stores only its SHA-256 hash.
// - Clicking the email link opens /user/reset-password or /admin/reset-password.
// =========================================================================
const RECOVERY_TTL_MINUTES = 15;
const hashResetToken = (rawToken: string) =>
  crypto.createHash('sha256').update(rawToken).digest('hex');

app.post('/api/auth/forgot-password', async (req, res) => {
  const schema = z.object({
    email: z.string().email(),
    portal: z.enum(['admin', 'user']).default('user'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const portal = parsed.data.portal;
  const users = await store.listUsers();
  const user = users.find((u) => u.email.toLowerCase() === normalizedEmail);

  if (!user) {
    res.status(404).json({
      exists: false,
      error:
        portal === 'admin'
          ? 'No Admin account found with this email address.'
          : 'No account found with this email address.',
    });
    return;
  }

  if (portal === 'admin' && !canAccessAdminPortal(user)) {
    res.status(403).json({
      exists: true,
      error: 'This email is not authorized for the Admin Portal. Use User Portal recovery instead.',
    });
    return;
  }
  if (portal === 'user' && !canAccessUserPortal(user)) {
    res.status(403).json({
      exists: true,
      error: 'This Admin-only account must recover its password via the Admin Portal.',
    });
    return;
  }

  if (!isMailConfigured()) {
    const provider = getActiveMailProviderName();
    res.status(503).json({
      exists: true,
      error: `Email service (${provider}) is not configured yet. Set MAIL_PROVIDER and credentials in backend/.env (smtp, resend, brevo, or ethereal for local testing).`,
    });
    return;
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashResetToken(rawToken);
  const baseUrl = portal === 'admin' ? ADMIN_PORTAL_URL : USER_PORTAL_URL;
  const resetUrl = `${baseUrl}/${portal}/reset-password?token=${rawToken}`;

  await store.savePasswordReset({
    tokenHash,
    uid: user.uid,
    email: normalizedEmail,
    portal,
    expiresAt: Date.now() + RECOVERY_TTL_MINUTES * 60 * 1000,
    used: false,
    createdAt: new Date().toISOString(),
  });

  try {
    await sendPasswordRecoveryEmail({
      to: normalizedEmail,
      displayName: user.displayName,
      resetUrl,
      portal,
      expiresInMinutes: RECOVERY_TTL_MINUTES,
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    console.error('Failed to send recovery email:', rawMsg);
    const provider = getActiveMailProviderName();
    let safeReason = `Email delivery failed (${provider}).`;
    if (/SMTP port blocked|timed out|ETIMEDOUT|ECONNREFUSED/i.test(rawMsg)) {
      safeReason = 'SMTP port is blocked on Render Free Tier. Set MAIL_PROVIDER=brevo and BREVO_API_KEY in Render Environment.';
    } else if (/401|unauthorized|unrecognised IP|IP address/i.test(rawMsg)) {
      safeReason = 'Brevo rejected the API key or IP (check BREVO_API_KEY starts with xkeysib- and disable IP blocking in Brevo Security → Authorized IPs).';
    } else if (/sender|400/i.test(rawMsg)) {
      safeReason = 'Brevo rejected MAIL_FROM sender. Verify MAIL_FROM email in Brevo → Senders.';
    }
    res.status(502).json({
      exists: true,
      error: safeReason,
    });
    return;
  }

  await store.addAudit({
    category: 'security',
    actorUid: user.uid,
    actorRole: user.role,
    message: `PASSWORD RECOVERY EMAIL sent to ${normalizedEmail} (${portal} portal).`,
  });

  // Security: NEVER return the recovery token, link, or code in the HTTP response!
  res.json({
    ok: true,
    exists: true,
    email: normalizedEmail,
    expiresInMinutes: RECOVERY_TTL_MINUTES,
    message: `Password recovery link has been sent to ${normalizedEmail}. Open your email inbox and click the link to change your password.`,
  });
});

app.get('/api/auth/reset-password/verify', async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  if (!token || token.length < 32) {
    res.status(400).json({ valid: false, error: 'Invalid recovery link.' });
    return;
  }
  const rec = await store.getPasswordReset(hashResetToken(token));
  if (!rec) {
    res.status(400).json({ valid: false, error: 'Invalid or unknown recovery link.' });
    return;
  }
  if (rec.used) {
    res.status(400).json({ valid: false, error: 'This recovery link has already been used.' });
    return;
  }
  if (Date.now() > rec.expiresAt) {
    res.status(400).json({ valid: false, error: 'This recovery link has expired. Please request a new one.' });
    return;
  }
  res.json({ valid: true, email: rec.email, portal: rec.portal });
});

app.post('/api/auth/reset-password', async (req, res) => {
  const schema = z.object({
    token: z.string().min(32, 'Invalid recovery link.'),
    newPassword: z.string().min(6, 'Password must be at least 6 characters.').max(120),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request.' });
    return;
  }

  const tokenHash = hashResetToken(parsed.data.token.trim());
  const rec = await store.getPasswordReset(tokenHash);
  if (!rec) {
    res.status(400).json({ error: 'Invalid or unknown recovery link.' });
    return;
  }
  if (rec.used) {
    res.status(400).json({ error: 'This recovery link has already been used.' });
    return;
  }
  if (Date.now() > rec.expiresAt) {
    res.status(400).json({ error: 'This recovery link has expired. Please request a new one.' });
    return;
  }

  const user = await store.getUser(rec.uid);
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }

  await store.updateUser(user.uid, {
    passwordHash: hashPassword(parsed.data.newPassword),
  });
  await store.markPasswordResetUsed(tokenHash);

  await store.addAudit({
    category: 'security',
    actorUid: user.uid,
    actorRole: user.role,
    message: `PASSWORD RESET OK: ${user.displayName} changed password via email recovery link (${rec.portal}).`,
  });

  res.json({
    ok: true,
    portal: rec.portal,
    message: 'Password updated successfully! You can now log in with your new password.',
  });
});

// =========================================================================
// STRICT ADMIN PORTAL API (/api/admin/* — requires Admin Portal token + role)
// =========================================================================
const adminRouter = express.Router();
adminRouter.use(requireAdminPortal);

adminRouter.get('/me', (req, res) => {
  res.json({ portal: 'admin', user: req.user, meta: ROLE_META[req.user!.role] });
});

// STRICT ADMIN-ONLY: Only Admin can update their own Name, Email & Password.
adminRouter.put('/me/profile', async (req, res) => {
  const actor = req.user!;
  if (actor.role !== 'admin') {
    res.status(403).json({ error: 'Only Admin can change account name, email, or password here.' });
    return;
  }
  const schema = z.object({
    displayName: z.string().min(2).max(120).optional(),
    email: z.string().email().max(160).optional(),
    currentPassword: z.string().min(1).max(128).optional(),
    newPassword: z.string().min(6).max(128).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input. Name (min 2), valid email, and password (min 6 chars) required.' });
    return;
  }
  const current = await store.getUser(actor.uid);
  if (!current) {
    res.status(404).json({ error: 'Admin account not found.' });
    return;
  }
  const patch: Partial<UserProfile> = {};
  if (parsed.data.displayName !== undefined) {
    patch.displayName = parsed.data.displayName.trim();
  }
  if (parsed.data.email !== undefined) {
    const nextEmail = parsed.data.email.trim().toLowerCase();
    if (nextEmail !== current.email.toLowerCase()) {
      const allUsers = await store.listUsers();
      if (allUsers.some((u) => u.uid !== current.uid && u.email.toLowerCase() === nextEmail)) {
        res.status(409).json({ error: 'That email address is already in use by another account.' });
        return;
      }
      patch.email = nextEmail;
    }
  }
  if (parsed.data.newPassword) {
    if (!parsed.data.currentPassword) {
      res.status(400).json({ error: 'Please enter your current password to set a new password.' });
      return;
    }
    if (!current.passwordHash || !verifyPassword(parsed.data.currentPassword, current.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    patch.passwordHash = hashPassword(parsed.data.newPassword);
  }
  if (Object.keys(patch).length === 0) {
    res.json({ ok: true, user: sanitizeUser(current) });
    return;
  }
  const updated = await store.updateUser(current.uid, patch);
  await store.addAudit({
    category: 'security',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: actor.uid,
    message: `Admin updated own account (${Object.keys(patch).map((k) => (k === 'passwordHash' ? 'password' : k)).join(', ')}).`,
  });
  res.json({ ok: true, user: sanitizeUser(updated!) });
});

adminRouter.get('/dashboard', async (_req, res) => {
  const [users, tasks, workflows, clients, audits, settings] = await Promise.all([
    store.listUsers(),
    store.listTasks(),
    store.listWorkflows(),
    store.listClients(),
    store.listAudit(),
    store.getSettings(),
  ]);
  res.json({
    portal: 'admin',
    summary: {
      totalEmployees: users.filter((u) => u.role !== 'client').length,
      totalClients: clients.filter((c) => c.status === 'Active').length,
      totalProjects: workflows.length,
      openTasks: tasks.filter((t) => t.status !== 'completed').length,
      pendingApprovals: workflows.filter((w) => w.stage === 'client_review' || w.stage === 'first_review' || w.stage === 'second_review').length,
    },
    settings,
    recentAudits: audits.slice(0, 15),
  });
});

adminRouter.get('/departments', async (_req, res) => {
  const [depts, users, tasks] = await Promise.all([
    store.listDepartments(),
    store.listUsers(),
    store.listTasks(),
  ]);
  const enriched = depts.map((d) => {
    const members = users.filter((u) => resolveUserDepartmentSlug(u) === d.slug);
    const memberIds = new Set(members.map((m) => m.uid));
    const deptTasks = tasks.filter((t) => memberIds.has(t.assigneeUid));
    return {
      ...d,
      members: members.length,
      tasks: deptTasks.length,
      open: deptTasks.filter((t) => t.status !== 'completed').length,
    };
  });
  res.json({ departments: enriched });
});

adminRouter.post('/departments', async (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(80),
    code: z.string().min(1).max(6).optional(),
    description: z.string().max(300).default(''),
    customMenus: z.array(z.string().min(2).max(50)).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid department payload.' });
    return;
  }
  const slug = slugifyDepartment(parsed.data.name);
  const existing = await store.getDepartment(slug);
  if (existing) {
    res.status(409).json({ error: `Department "${parsed.data.name}" already exists.` });
    return;
  }
  const ts = new Date().toISOString();
  const sections: DepartmentMenuItem['section'][] = ['tasks', 'projects', 'uploads', 'revisions', 'approved'];
  const menuItems: DepartmentMenuItem[] = [
    { key: 'dashboard', label: 'Dashboard', section: 'overview' },
    ...(parsed.data.customMenus && parsed.data.customMenus.length > 0
      ? parsed.data.customMenus.map((label, i) => ({
          key: slugifyDepartment(label),
          label: label.trim(),
          section: sections[i % sections.length],
        }))
      : [
          { key: 'tasks', label: `${parsed.data.name} Tasks`, section: 'tasks' as const },
          { key: 'projects', label: 'Assigned Projects', section: 'projects' as const },
          { key: 'uploads', label: 'Submissions', section: 'uploads' as const },
          { key: 'revisions', label: 'Review & Revisions', section: 'revisions' as const },
        ]),
    { key: 'notifications', label: 'Notifications', section: 'notifications' },
    { key: 'profile', label: 'My Profile', section: 'profile' },
  ];
  const dept: DepartmentRecord = {
    slug,
    code: (parsed.data.code || parsed.data.name.slice(0, 3)).toUpperCase(),
    name: parsed.data.name.trim(),
    description: parsed.data.description.trim(),
    active: true,
    isSystem: false,
    menuItems,
    createdAt: ts,
    updatedAt: ts,
  };
  await store.saveDepartment(dept);
  await store.addAudit({
    category: 'permission',
    actorUid: req.user!.uid,
    actorRole: req.user!.role,
    message: `Admin created dynamic department "${dept.name}" (${dept.slug}).`,
  });
  res.status(201).json({ department: dept });
});

adminRouter.delete('/departments/:slug', async (req, res) => {
  const slug = req.params.slug;
  const existing = await store.getDepartment(slug);
  if (!existing) {
    res.status(404).json({ error: `Department "${slug}" not found.` });
    return;
  }

  // Full Admin Access: Never block Admin from deleting a department!
  // Safely reassign any assigned employees to a fallback department & preserve history.
  const allDepts = await store.listDepartments();
  const remaining = allDepts.filter((d) => d.slug !== slug);
  const fallbackSlug =
    remaining.find((d) => d.slug === 'project_management')?.slug ||
    remaining[0]?.slug ||
    'general';

  const users = await store.listUsers();
  let reassignedCount = 0;
  for (const u of users) {
    const primary = resolveUserDepartmentSlug(u);
    const allowed = resolveAuthorizedDepartments(u);
    const needsPrimaryMove = primary === slug;
    const needsAllowedStrip = allowed.includes(slug);
    if (!needsPrimaryMove && !needsAllowedStrip) continue;

    const nextPrimary = needsPrimaryMove ? fallbackSlug : primary;
    const nextAllowed = Array.from(
      new Set([nextPrimary, ...allowed.filter((s) => s !== slug)])
    );
    const history = [...(u.previousDepartmentHistory || [])];
    if (needsPrimaryMove) {
      history.unshift({
        fromSlug: slug,
        toSlug: nextPrimary,
        changedAt: new Date().toISOString(),
        changedByUid: req.user!.uid,
      });
      reassignedCount += 1;
    }
    await store.updateUser(u.uid, {
      departmentSlug: nextPrimary,
      department: departmentSlugToBaseDept(nextPrimary),
      allowedDepartments: nextAllowed,
      previousDepartmentHistory: history,
    });
  }

  await store.deleteDepartment(slug);
  await store.addAudit({
    category: 'security',
    actorUid: req.user!.uid,
    actorRole: req.user!.role,
    message: `Admin force-deleted department "${existing.name}" (${slug}). Reassigned ${reassignedCount} employee(s) to "${fallbackSlug}".`,
  });
  res.json({ ok: true, deletedSlug: slug, reassignedCount, fallbackSlug });
});

adminRouter.get('/employees', async (_req, res) => {
  const users = await store.listUsers();
  res.json({
    employees: users.map((u) =>
      sanitizeUser({
        ...u,
        departmentSlug: resolveUserDepartmentSlug(u),
        allowedDepartments: resolveAuthorizedDepartments(u),
        portalAccess: resolvePortalAccess(u),
      })
    ),
  });
});

adminRouter.post('/employees', async (req, res) => {
  const schema = z.object({
    displayName: z.string().min(2).max(120),
    email: z.string().email(),
    password: z.string().min(6).max(120).optional(),
    departmentSlug: z.string().min(2).max(80),
    designation: z.string().min(2).max(120).optional(),
    employeeCode: z.string().max(60).optional(),
    dateOfJoining: z.string().max(40).optional(),
    dateOfBirth: z.string().max(40).optional(),
    contactNumber: z.string().max(40).optional(),
    emergencyContactNumber: z.string().max(40).optional(),
    address: z.string().max(600).optional(),
    bankName: z.string().max(100).optional(),
    bankAccountNumber: z.string().max(60).optional(),
    ifscCode: z.string().max(30).optional(),
    isProbation: z.boolean().optional(),
    salaryStructure: z
      .object({
        basicSalary: z.number().finite().min(0).default(0),
        hra: z.number().finite().min(0).default(0),
        medicalAllowance: z.number().finite().min(0).default(0),
        cityCompensatoryAllowance: z.number().finite().min(0).default(0),
        tiffinAllowance: z.number().finite().min(0).default(0),
        assistantAllowance: z.number().finite().min(0).default(0),
        dearnessAllowance: z.number().finite().min(0).default(0),
        specialBonus: z.number().finite().min(0).default(0),
        pf: z.number().finite().min(0).default(0),
        professionalTax: z.number().finite().min(0).default(0),
        tds: z.number().finite().min(0).default(0),
        esic: z.number().finite().min(0).default(0),
        securityDeposit: z.number().finite().min(0).default(0),
        autoSecurityDeposit: z.boolean().optional(),
      })
      .optional(),
    role: z.enum([
      'admin', 'sr_dmm', 'jr_dmm', 'sr_pm', 'jr_pm', 'sr_gd', 'jr_gd', 'sr_ve', 'jr_ve', 'sr_vg', 'jr_vg', 'hr_manager', 'client',
    ]),
    customRoleId: z.string().max(80).nullable().optional(),
    customRoleLabel: z.string().max(80).nullable().optional(),
    seniorUid: z.string().nullable().optional(),
    allowedDepartments: z.array(z.string()).optional(),
    active: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid employee data.', details: parsed.error.flatten() });
    return;
  }
  const existingUsers = await store.listUsers();
  if (existingUsers.some((u) => u.email.toLowerCase() === parsed.data.email.toLowerCase())) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }
  const dept = await store.getDepartment(parsed.data.departmentSlug);
  if (!dept && parsed.data.role !== 'client') {
    res.status(400).json({ error: `Department "${parsed.data.departmentSlug}" does not exist.` });
    return;
  }

  const ts = new Date().toISOString();
  const role = parsed.data.role as Role;
  const uid = `u_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
  const allowed = Array.from(new Set([parsed.data.departmentSlug, ...(parsed.data.allowedDepartments || [])]));
  const newUser: UserProfile = {
    uid,
    displayName: parsed.data.displayName.trim(),
    email: parsed.data.email.trim().toLowerCase(),
    passwordHash: hashPassword(parsed.data.password || 'User@123'),
    role,
    department: departmentSlugToBaseDept(parsed.data.departmentSlug),
    departmentSlug: parsed.data.departmentSlug,
    designation: parsed.data.designation?.trim() || ROLE_META[role].label,
    employeeCode: parsed.data.employeeCode?.trim() || undefined,
    dateOfJoining: parsed.data.dateOfJoining?.trim() || ts.slice(0, 10),
    dateOfBirth: parsed.data.dateOfBirth?.trim() || undefined,
    contactNumber: parsed.data.contactNumber?.trim() || undefined,
    emergencyContactNumber: parsed.data.emergencyContactNumber?.trim() || undefined,
    address: parsed.data.address?.trim() || undefined,
    bankName: parsed.data.bankName?.trim() || undefined,
    bankAccountNumber: parsed.data.bankAccountNumber?.trim() || undefined,
    ifscCode: parsed.data.ifscCode?.trim().toUpperCase() || undefined,
    isProbation: Boolean(parsed.data.isProbation),
    salaryStructure: parsed.data.salaryStructure,
    customRoleId: parsed.data.customRoleId ?? null,
    customRoleLabel: parsed.data.customRoleLabel?.trim() || null,
    allowedDepartments:
      role !== 'admin' && role !== 'hr_manager' && parsed.data.departmentSlug !== 'hr'
        ? allowed.filter((s) => s !== 'hr')
        : allowed,
    previousDepartmentHistory: [],
    active: parsed.data.active,
    chatEnabled: role === 'hr_manager' || role === 'admin',
    portalAccess: role === 'admin' ? ['admin'] : ['user'],
    isAdminAuthorized: role === 'admin',
    seniorUid: parsed.data.seniorUid ?? null,
    jrPmCanAssignProduction: role === 'jr_pm',
    permissions: defaultPermissionsForRole(role),
    createdAt: ts,
    updatedAt: ts,
  };
  await store.createUser(newUser);
  await store.addAudit({
    category: 'permission',
    actorUid: req.user!.uid,
    actorRole: req.user!.role,
    targetUid: newUser.uid,
    message: `Admin created employee "${newUser.displayName}" → ${newUser.departmentSlug} (${ROLE_META[newUser.role].short}).`,
  });
  res.status(201).json({ employee: sanitizeUser(newUser) });
});

adminRouter.put('/employees/:uid', async (req, res) => {
  const target = await store.getUser(req.params.uid);
  if (!target) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  const schema = z.object({
    displayName: z.string().min(2).max(120).optional(),
    email: z.string().email().optional(),
    departmentSlug: z.string().min(2).max(80).optional(),
    designation: z.string().min(2).max(120).optional(),
    employeeCode: z.string().max(60).optional(),
    dateOfJoining: z.string().max(40).optional(),
    dateOfBirth: z.string().max(40).optional(),
    contactNumber: z.string().max(40).optional(),
    emergencyContactNumber: z.string().max(40).optional(),
    address: z.string().max(600).optional(),
    bankName: z.string().max(100).optional(),
    bankAccountNumber: z.string().max(60).optional(),
    ifscCode: z.string().max(30).optional(),
    isProbation: z.boolean().optional(),
    salaryStructure: z
      .object({
        basicSalary: z.number().finite().min(0).default(0),
        hra: z.number().finite().min(0).default(0),
        medicalAllowance: z.number().finite().min(0).default(0),
        cityCompensatoryAllowance: z.number().finite().min(0).default(0),
        tiffinAllowance: z.number().finite().min(0).default(0),
        assistantAllowance: z.number().finite().min(0).default(0),
        dearnessAllowance: z.number().finite().min(0).default(0),
        specialBonus: z.number().finite().min(0).default(0),
        pf: z.number().finite().min(0).default(0),
        professionalTax: z.number().finite().min(0).default(0),
        tds: z.number().finite().min(0).default(0),
        esic: z.number().finite().min(0).default(0),
        securityDeposit: z.number().finite().min(0).default(0),
        autoSecurityDeposit: z.boolean().optional(),
      })
      .optional(),
    role: z.enum([
      'admin', 'sr_dmm', 'jr_dmm', 'sr_pm', 'jr_pm', 'sr_gd', 'jr_gd', 'sr_ve', 'jr_ve', 'sr_vg', 'jr_vg', 'hr_manager', 'client',
    ]).optional(),
    customRoleId: z.string().max(80).nullable().optional(),
    customRoleLabel: z.string().max(80).nullable().optional(),
    seniorUid: z.string().nullable().optional(),
    allowedDepartments: z.array(z.string()).optional(),
    active: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid employee update payload.' });
    return;
  }

  const prevSlug = resolveUserDepartmentSlug(target);
  const nextSlug = parsed.data.departmentSlug || prevSlug;
  const history = [...(target.previousDepartmentHistory || [])];
  const deptChanged = nextSlug !== prevSlug;

  if (deptChanged) {
    const targetDept = await store.getDepartment(nextSlug);
    if (!targetDept && parsed.data.role !== 'client') {
      res.status(400).json({ error: `Department "${nextSlug}" does not exist.` });
      return;
    }
    history.unshift({
      fromSlug: prevSlug,
      toSlug: nextSlug,
      changedAt: new Date().toISOString(),
      changedByUid: req.user!.uid,
    });
  }

  const nextRole = (parsed.data.role as Role) || target.role;
  // When Admin changes department, strip old department access UNLESS explicitly provided in allowedDepartments!
  let nextAllowed = parsed.data.allowedDepartments
    ? Array.from(new Set([nextSlug, ...parsed.data.allowedDepartments]))
    : deptChanged
      ? [nextSlug]
      : resolveAuthorizedDepartments(target);
  if (nextRole !== 'admin' && nextRole !== 'hr_manager' && nextSlug !== 'hr') {
    nextAllowed = nextAllowed.filter((s) => s !== 'hr');
  }

  const patch: Partial<UserProfile> = {
    displayName: parsed.data.displayName?.trim() || target.displayName,
    role: nextRole,
    departmentSlug: nextSlug,
    department: departmentSlugToBaseDept(nextSlug),
    designation: parsed.data.designation?.trim() || target.designation,
    employeeCode: parsed.data.employeeCode !== undefined ? parsed.data.employeeCode.trim() : target.employeeCode,
    dateOfJoining: parsed.data.dateOfJoining !== undefined ? parsed.data.dateOfJoining.trim() : target.dateOfJoining,
    dateOfBirth: parsed.data.dateOfBirth !== undefined ? parsed.data.dateOfBirth.trim() : target.dateOfBirth,
    contactNumber: parsed.data.contactNumber !== undefined ? parsed.data.contactNumber.trim() : target.contactNumber,
    emergencyContactNumber:
      parsed.data.emergencyContactNumber !== undefined
        ? parsed.data.emergencyContactNumber.trim()
        : target.emergencyContactNumber,
    address: parsed.data.address !== undefined ? parsed.data.address.trim() : target.address,
    bankName: parsed.data.bankName !== undefined ? parsed.data.bankName.trim() : target.bankName,
    bankAccountNumber:
      parsed.data.bankAccountNumber !== undefined ? parsed.data.bankAccountNumber.trim() : target.bankAccountNumber,
    ifscCode: parsed.data.ifscCode !== undefined ? parsed.data.ifscCode.trim().toUpperCase() : target.ifscCode,
    isProbation: parsed.data.isProbation !== undefined ? parsed.data.isProbation : target.isProbation,
    salaryStructure: parsed.data.salaryStructure !== undefined ? parsed.data.salaryStructure : target.salaryStructure,
    customRoleId: parsed.data.customRoleId !== undefined ? parsed.data.customRoleId : target.customRoleId,
    customRoleLabel:
      parsed.data.customRoleLabel !== undefined ? (parsed.data.customRoleLabel?.trim() || null) : target.customRoleLabel,
    allowedDepartments: nextAllowed,
    previousDepartmentHistory: history,
    seniorUid: parsed.data.seniorUid !== undefined ? parsed.data.seniorUid : target.seniorUid,
    active: parsed.data.active !== undefined ? parsed.data.active : target.active,
  };
  if (parsed.data.email !== undefined) {
    const nextEmail = parsed.data.email.trim().toLowerCase();
    if (nextEmail !== target.email.toLowerCase()) {
      if (req.user!.role !== 'admin') {
        res.status(403).json({ error: 'Only Admin can change an employee\'s email address.' });
        return;
      }
      const allUsers = await store.listUsers();
      if (allUsers.some((u) => u.uid !== target.uid && u.email.toLowerCase() === nextEmail)) {
        res.status(409).json({ error: 'Another account already uses this email address.' });
        return;
      }
      patch.email = nextEmail;
    }
  }
  if (parsed.data.role && parsed.data.role !== target.role) {
    patch.permissions = defaultPermissionsForRole(nextRole);
  }

  const updated = await store.updateUser(target.uid, patch);
  await store.addAudit({
    category: 'security',
    actorUid: req.user!.uid,
    actorRole: req.user!.role,
    targetUid: target.uid,
    message: deptChanged
      ? `DEPARTMENT REASSIGNED: ${target.displayName} moved ${prevSlug} → ${nextSlug} (old dept access revoked; history preserved).`
      : `Admin updated employee "${target.displayName}".`,
  });
  res.json({ employee: sanitizeUser(updated!) });
});

adminRouter.delete('/employees/:uid', async (req, res) => {
  const targetUid = req.params.uid;
  if (targetUid === req.user!.uid) {
    res.status(400).json({ error: 'You cannot delete your own active Admin account.' });
    return;
  }
  const target = await store.getUser(targetUid);
  if (!target) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  await store.deleteUser(targetUid);
  await store.addAudit({
    category: 'security',
    actorUid: req.user!.uid,
    actorRole: req.user!.role,
    targetUid,
    message: `Admin deleted employee "${target.displayName}" (${target.email}). Historical records preserved.`,
  });
  res.json({ ok: true, deletedUid: targetUid });
});

function computeNoticeEndDate(startDate: string, days: number): string {
  const [y, m, d] = startDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

const noticePeriodSchema = z.object({
  days: z.number().int().min(1).max(365),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  reason: z.string().max(300).optional(),
});

async function applyEmployeeNoticePeriod(
  actor: UserProfile,
  targetUid: string,
  body: unknown,
  res: express.Response
) {
  const target = await store.getUser(targetUid);
  if (!target) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  if (target.role === 'admin' && actor.role !== 'admin') {
    res.status(403).json({ error: 'Only Admin can manage notice period for Admin accounts.' });
    return;
  }
  const parsed = noticePeriodSchema.safeParse(body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please select a valid notice period between 1 and 365 days.' });
    return;
  }
  const now = new Date().toISOString();
  const startDate = parsed.data.startDate || now.slice(0, 10);
  const endDate = computeNoticeEndDate(startDate, parsed.data.days);
  const noticePeriod: NoticePeriodInfo = {
    active: true,
    days: parsed.data.days,
    startDate,
    endDate,
    reason: parsed.data.reason?.trim() || undefined,
    setByUid: actor.uid,
    setByName: actor.displayName,
    updatedAt: now,
  };
  const updated = await store.updateUser(target.uid, { noticePeriod });
  await store.addAudit({
    category: 'security',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: target.uid,
    message: `NOTICE PERIOD SET: ${target.displayName} → ${noticePeriod.days} day(s) (${startDate} to ${endDate}).`,
  });
  if (target.uid !== actor.uid) {
    await createNotificationSafe({
      recipientUid: target.uid,
      type: 'deadline_approaching',
      title: `Notice Period Updated — ${noticePeriod.days} Days`,
      message: `${actor.displayName} set your notice period to ${noticePeriod.days} day(s) (${startDate} to ${endDate})${noticePeriod.reason ? `. Note: ${noticePeriod.reason}` : '.'}`,
      taskId: null,
      taskTitle: `Notice Period (${noticePeriod.days} days)`,
      departmentSlug: resolveUserDepartmentSlug(target),
      assignedByUid: actor.uid,
      assignedByName: actor.displayName,
      taskStatus: null,
      dedupeKey: `notice_period:${target.uid}:${now}`,
    });
  }
  res.json({ ok: true, employee: sanitizeUser(updated!), noticePeriod });
}

async function clearEmployeeNoticePeriod(
  actor: UserProfile,
  targetUid: string,
  res: express.Response
) {
  const target = await store.getUser(targetUid);
  if (!target) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  if (target.role === 'admin' && actor.role !== 'admin') {
    res.status(403).json({ error: 'Only Admin can remove notice period for Admin accounts.' });
    return;
  }
  const now = new Date().toISOString();
  const updated = await store.updateUser(target.uid, { noticePeriod: null });
  await store.addAudit({
    category: 'security',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: target.uid,
    message: `NOTICE PERIOD REMOVED: ${target.displayName} (by ${actor.displayName}).`,
  });
  if (target.uid !== actor.uid) {
    await createNotificationSafe({
      recipientUid: target.uid,
      type: 'task_approved',
      title: 'Notice Period Removed',
      message: `${actor.displayName} has removed your active notice period.`,
      taskId: null,
      taskTitle: 'Notice Period Removed',
      departmentSlug: resolveUserDepartmentSlug(target),
      assignedByUid: actor.uid,
      assignedByName: actor.displayName,
      taskStatus: null,
      dedupeKey: `notice_period_clear:${target.uid}:${now}`,
    });
  }
  res.json({ ok: true, employee: sanitizeUser(updated!) });
}

adminRouter.put('/employees/:uid/notice-period', async (req, res) => {
  await applyEmployeeNoticePeriod(req.user!, String(req.params.uid), req.body, res);
});

adminRouter.delete('/employees/:uid/notice-period', async (req, res) => {
  await clearEmployeeNoticePeriod(req.user!, String(req.params.uid), res);
});

adminRouter.put('/employees/:uid/portal-access', async (req, res) => {
  const target = await store.getUser(req.params.uid);
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const schema = z.object({
    portalAccess: z.array(z.enum(['admin', 'user'])).min(1),
    isAdminAuthorized: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid portal access payload.' });
    return;
  }
  const updated = await store.updateUser(target.uid, {
    portalAccess: Array.from(new Set(parsed.data.portalAccess)),
    isAdminAuthorized: parsed.data.isAdminAuthorized ?? (target.role === 'admin' || parsed.data.portalAccess.includes('admin')),
  });
  await store.addAudit({
    category: 'permission',
    actorUid: req.user!.uid,
    actorRole: req.user!.role,
    targetUid: target.uid,
    message: `Updated portal access for ${target.displayName} → [${parsed.data.portalAccess.join(', ')}]`,
  });
  res.json({ user: updated });
});

adminRouter.get('/clients', async (_req, res) => {
  res.json({ clients: await store.listClients() });
});

adminRouter.get('/projects', async (_req, res) => {
  res.json({ projects: await store.listWorkflows() });
});

adminRouter.get('/tasks', async (_req, res) => {
  res.json({ tasks: await store.listTasks() });
});

adminRouter.get('/settings', async (_req, res) => {
  res.json({ settings: await store.getSettings() });
});

adminRouter.put('/settings', async (req, res) => {
  const schema = z.object({
    agencyName: z.string().min(2).max(100).optional(),
    sessionTtlHours: z.number().int().min(1).max(1).optional(),
    strictPortalSeparation: z.boolean().optional(),
    enforceHrFirewall: z.boolean().optional(),
    requireClientApprovalBeforePublish: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid settings payload.' });
    return;
  }
  const current = await store.getSettings();
  const next = {
    ...current,
    ...parsed.data,
    updatedAt: new Date().toISOString(),
    updatedByUid: req.user!.uid,
  };
  await store.saveSettings(next);
  await store.addAudit({
    category: 'security',
    actorUid: req.user!.uid,
    actorRole: req.user!.role,
    message: 'Admin updated global system & security settings.',
  });
  res.json({ settings: next });
});

adminRouter.get('/audit', async (_req, res) => {
  res.json({ logs: await store.listAudit() });
});

app.use('/api/admin', adminRouter);

// =========================================================================
// STRICT USER PORTAL API (/api/user/* — requires User Portal token)
// =========================================================================
const userRouter = express.Router();
userRouter.use(requireUserPortal);

userRouter.get('/me', async (req, res) => {
  const actor = req.user!;
  const deptSlug = resolveUserDepartmentSlug(actor);
  const departmentRecord = await store.getDepartment(deptSlug);
  const authorized = resolveAuthorizedDepartments(actor);
  res.json({
    portal: 'user',
    user: sanitizeUser({ ...actor, departmentSlug: deptSlug, allowedDepartments: authorized }),
    meta: ROLE_META[actor.role],
    departmentSlug: deptSlug,
    redirectPath: `/user/dept/${deptSlug}`,
    departmentRecord,
    authorizedDepartments: authorized,
  });
});

// STRICT DYNAMIC DEPARTMENT WORKSPACE ENDPOINT
// Never trusts frontend department param — validates live DB assignment on every request!
userRouter.get('/dept/:slug', async (req, res) => {
  const actor = req.user!;
  const slug = req.params.slug;

  if (!canUserAccessDepartment(actor, slug)) {
    const ownSlug = resolveUserDepartmentSlug(actor);
    await store.addAudit({
      category: 'security',
      actorUid: actor.uid,
      actorRole: actor.role,
      message: `CROSS-DEPT BLOCKED (403): ${actor.displayName} (${ownSlug}) tried to access /user/dept/${slug}.`,
    });
    res.status(403).json({
      error: `Access denied: You are assigned to "${ownSlug}" and cannot access "${slug}".`,
      ownDepartmentSlug: ownSlug,
      redirectPath: `/user/dept/${ownSlug}`,
    });
    return;
  }

  const [dept, allUsers, allTasks, allWorkflows, attendance] = await Promise.all([
    store.getDepartment(slug),
    store.listUsers(),
    store.listTasks(),
    slug === 'hr' ? Promise.resolve([]) : store.listWorkflows(),
    store.getAttendance(actor.uid, todayDateKey()),
  ]);

  if (!dept) {
    res.status(404).json({ error: `Department "${slug}" not found.` });
    return;
  }

  const members = allUsers.filter(
    (u) => resolveUserDepartmentSlug(u) === slug && (actor.role === 'admin' || u.role !== 'admin')
  );
  const memberIds = new Set(members.map((m) => m.uid));
  const tasks = allTasks.filter((t) =>
    slug === 'hr'
      ? t.department === 'hr'
      : t.department !== 'hr' && (memberIds.has(t.assigneeUid) || t.assigneeUid === actor.uid || t.assignedByUid === actor.uid)
  );
  const projects = slug === 'hr' ? [] : allWorkflows;
  const uploads = projects.flatMap((p) => p.assets.map((a) => ({ ...a, projectTitle: p.title, clientName: p.clientName })));
  const revisions = projects.filter((p) => p.revisionCount > 0 || p.stage === 'first_review' || p.stage === 'second_review' || p.stage === 'creative_production');
  const approved = projects.filter((p) => p.internalApproved || p.clientApproved || p.stage === 'published' || p.stage === 'reported');
  const rawFootage = uploads.filter((a) => a.kind === 'raw_footage');
  const todayStr = todayDateKey();

  res.json({
    department: dept,
    ownDepartmentSlug: resolveUserDepartmentSlug(actor),
    authorizedDepartments: resolveAuthorizedDepartments(actor),
    attendanceStatus: attendance?.status || 'not_marked',
    stats: {
      tasksOpen: tasks.filter((t) => t.status !== 'completed').length,
      tasksCompleted: tasks.filter((t) => t.status === 'completed').length,
      overdue: tasks.filter((t) => t.status !== 'completed' && t.dueDate < todayStr).length,
      projectsCount: projects.length,
      uploadsCount: uploads.length,
      revisionsCount: revisions.length,
      approvedCount: approved.length,
      rawFootageCount: rawFootage.length,
    },
    members: members.map((m) => ({
      uid: m.uid,
      displayName: m.displayName,
      role: m.role,
      designation: m.designation,
      active: m.active,
    })),
    tasks,
    projects,
    uploads,
    revisions,
    approved,
    rawFootage,
  });
});

userRouter.get('/dashboard', async (req, res) => {
  const actor = req.user!;
  const [allTasks, allWorkflows, attendance] = await Promise.all([
    store.listTasks(),
    actor.role === 'hr_manager' ? Promise.resolve([]) : store.listWorkflows(),
    store.getAttendance(actor.uid, todayDateKey()),
  ]);

  const myTasks = allTasks.filter((t) =>
    actor.role === 'hr_manager'
      ? t.department === 'hr'
      : t.department !== 'hr' && (t.assigneeUid === actor.uid || t.assignedByUid === actor.uid || actor.role === 'sr_pm' || actor.role === 'jr_pm')
  );
  const myProjects = actor.role === 'client'
    ? allWorkflows.filter((w) => w.clientUid === actor.uid)
    : allWorkflows;

  const todayStr = todayDateKey();
  res.json({
    portal: 'user',
    stats: {
      assignedTasks: myTasks.filter((t) => t.status !== 'completed').length,
      completedTasks: myTasks.filter((t) => t.status === 'completed').length,
      overdueTasks: myTasks.filter((t) => t.status !== 'completed' && t.dueDate < todayStr).length,
      activeProjects: myProjects.filter((w) => w.stage !== 'reported').length,
      pendingReviews: myProjects.filter((w) => w.currentOwnerRole === actor.role).length,
    },
    attendanceStatus: attendance?.status || 'not_marked',
    upcomingTasks: myTasks.filter((t) => t.status !== 'completed').slice(0, 6),
    recentProjects: myProjects.slice(0, 4),
  });
});

userRouter.get('/my-tasks', async (req, res) => {
  const actor = req.user!;
  const all = await store.listTasks();
  const tasks = actor.role === 'client'
    ? []
    : actor.role === 'hr_manager'
      ? all.filter((t) => t.department === 'hr')
      : all.filter((t) => t.department !== 'hr' && (t.assigneeUid === actor.uid || t.assignedByUid === actor.uid || actor.role === 'sr_pm' || actor.role === 'jr_pm'));
  res.json({ tasks });
});

userRouter.patch('/my-tasks/:id/status', async (req, res) => {
  const actor = req.user!;
  const task = await store.getTask(req.params.id);
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.department === 'hr' && actor.role !== 'hr_manager') {
    res.status(403).json({ error: 'HR Firewall: Unauthorized.' });
    return;
  }
  if (task.assigneeUid !== actor.uid && task.assignedByUid !== actor.uid && actor.role !== 'sr_pm') {
    res.status(403).json({ error: 'You can only update your own assigned tasks.' });
    return;
  }
  const schema = z.object({
    status: z.enum(['new', 'assigned', 'in_progress', 'under_review', 'revision_required', 'approved', 'completed']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  task.status = parsed.data.status;
  task.updatedAt = new Date().toISOString();
  await store.saveTask(task);
  res.json({ task });
});

userRouter.get('/my-projects', async (req, res) => {
  const actor = req.user!;
  if (actor.role === 'hr_manager') {
    res.json({ projects: [] });
    return;
  }
  const all = await store.listWorkflows();
  const projects = actor.role === 'client' ? all.filter((w) => w.clientUid === actor.uid) : all;
  res.json({ projects });
});

userRouter.get('/my-department', async (req, res) => {
  const actor = req.user!;
  const [users, allTasks] = await Promise.all([store.listUsers(), store.listTasks()]);
  const peers = actor.role === 'client'
    ? []
    : users
        .filter((u) => u.department === actor.department)
        .map((u) => ({ uid: u.uid, displayName: u.displayName, role: u.role, active: u.active }));
  const deptTasks = actor.role === 'client'
    ? []
    : allTasks.filter((t) => t.department === actor.department);
  res.json({
    department: actor.department,
    departmentLabel: ROLE_META[actor.role].departmentLabel,
    members: peers,
    openTasksCount: deptTasks.filter((t) => t.status !== 'completed').length,
    completedTasksCount: deptTasks.filter((t) => t.status === 'completed').length,
  });
});

userRouter.get('/profile', (req, res) => {
  res.json({ user: req.user, meta: ROLE_META[req.user!.role] });
});

userRouter.get('/activity', async (req, res) => {
  const actor = req.user!;
  const [allTasks, allAudits, attendanceHistory] = await Promise.all([
    store.listTasks(),
    store.listAudit(),
    store.listAttendanceForUser(actor.uid),
  ]);

  const myTasks = allTasks.filter((t) => {
    if (t.department === 'hr' && !isHrTeamMember(actor) && actor.role !== 'admin') return false;
    return t.assigneeUid === actor.uid || t.completedByUid === actor.uid || t.assignedByUid === actor.uid;
  });

  const events: UserActivityEvent[] = [];
  const seenKeys = new Set<string>();

  for (const t of myTasks) {
    for (const h of t.history || []) {
      const actLower = h.action.toLowerCase();
      const kind: UserActivityEvent['kind'] =
        actLower.includes('timer')
          ? 'timer'
          : actLower.includes('review') || actLower.includes('submitted') || actLower.includes('approved') || actLower.includes('rejected') || actLower.includes('changes')
            ? 'review'
            : actLower.includes('status') || actLower.includes('in progress')
              ? 'status'
              : 'task';
      const msg = h.comment ? `${h.action} — ${h.comment}` : h.action;
      const key = `${h.timestamp.slice(0, 19)}:${msg}`;
      seenKeys.add(key);
      events.push({
        id: h.id,
        kind,
        message: msg,
        actorName: h.actorName,
        taskId: t.id,
        taskTitle: t.title,
        timestamp: h.timestamp,
      });
    }
  }

  for (const a of allAudits) {
    if (a.actorUid !== actor.uid && a.targetUid !== actor.uid) continue;
    if (a.category === 'security') continue;
    const key = `${a.timestamp.slice(0, 19)}:${a.message}`;
    if (seenKeys.has(key)) continue;
    const lower = a.message.toLowerCase();
    const kind: UserActivityEvent['kind'] =
      lower.includes('timer')
        ? 'timer'
        : lower.includes('review') || lower.includes('approved') || lower.includes('changes') || lower.includes('rejected')
          ? 'review'
          : 'task';
    events.push({
      id: a.id,
      kind,
      message: a.message,
      actorName: actor.displayName,
      timestamp: a.timestamp,
    });
  }

  for (const rec of attendanceHistory.slice(0, 14)) {
    for (let idx = 0; idx < (rec.punches || []).length; idx++) {
      const p = rec.punches[idx];
      const label =
        p.action === 'in'
          ? 'Marked attendance IN.'
          : p.action === 'break'
            ? 'Started attendance break.'
            : p.action === 'break_end'
              ? 'Ended attendance break.'
              : 'Marked attendance OUT.';
      events.push({
        id: `att_${rec.id}_${idx}`,
        kind: 'attendance',
        message: label,
        actorName: rec.displayName,
        timestamp: p.timestamp,
      });
    }
  }

  events.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  res.json({ events: events.slice(0, 200) });
});

userRouter.get('/notifications', async (req, res) => {
  const actor = req.user!;
  const [tasks, workflows] = await Promise.all([
    store.listTasks(),
    actor.role === 'hr_manager' ? Promise.resolve([]) : store.listWorkflows(),
  ]);
  const notes: { id: string; kind: 'task' | 'approval' | 'system'; title: string; message: string; timestamp: string }[] = [];
  for (const t of tasks) {
    if (t.assigneeUid === actor.uid && t.status !== 'completed') {
      notes.push({
        id: `nt_${t.id}`,
        kind: 'task',
        title: `Assigned: ${t.title}`,
        message: `Due ${t.dueDate} · Status: ${t.status.replace(/_/g, ' ')}`,
        timestamp: t.updatedAt,
      });
    }
  }
  for (const w of workflows) {
    if (w.currentOwnerRole === actor.role && w.stage !== 'reported') {
      notes.push({
        id: `nw_${w.id}`,
        kind: 'approval',
        title: `Action needed: ${w.title}`,
        message: `Stage: ${WORKFLOW_STAGE_LABELS[w.stage]} · Client: ${w.clientName}`,
        timestamp: w.updatedAt,
      });
    }
  }
  res.json({ notifications: notes });
});

app.use('/api/user', userRouter);

// Live in-memory Online/Offline presence tracker (zero DB bloat, updates on every active API call!)
const ONLINE_WINDOW_MS = 20_000;
const userPresence = new Map<string, { lastSeenMs: number; online: boolean }>();

function markUserOnline(uid?: string | null) {
  if (!uid) return;
  userPresence.set(uid, { lastSeenMs: Date.now(), online: true });
}

function markUserOffline(uid?: string | null) {
  if (!uid) return;
  const prev = userPresence.get(uid);
  userPresence.set(uid, { lastSeenMs: prev?.lastSeenMs || Date.now(), online: false });
}

function getUserPresence(uid: string): { online: boolean; lastSeenAt: string | null } {
  const entry = userPresence.get(uid);
  if (!entry) return { online: false, lastSeenAt: null };
  const isOnline = entry.online && Date.now() - entry.lastSeenMs <= ONLINE_WINDOW_MS;
  return {
    online: isOnline,
    lastSeenAt: new Date(entry.lastSeenMs).toISOString(),
  };
}

// Authenticated shared operational routes (valid bearer token required; NO silent admin fallback)
app.use('/api', requireAuth);
app.use('/api', (req, _res, next) => {
  if (req.user?.uid && req.path !== '/chat/offline') {
    markUserOnline(req.user.uid);
  }
  next();
});

// Complete Project Management & 15-Day Production Tracking System
app.use('/api/projects', createProjectsRouter());

// Current user + directory
app.get('/api/auth/me', (req, res) => {
  res.json({ user: req.user, meta: ROLE_META[req.user!.role] });
});

app.get('/api/users', async (req, res) => {
  const actor = req.user!;
  const all = await store.listUsers();
  if (actor.role === 'client') {
    res.json({ users: all.filter((u) => u.uid === actor.uid) });
    return;
  }
  // Admin account must NEVER be visible to non-Admin users — only Admin sees themselves!
  res.json({ users: actor.role === 'admin' ? all : all.filter((u) => u.role !== 'admin') });
});

// Manager-Controlled 8-Level Access Permissions (Diagram 3)
app.put('/api/permissions/:targetUid', async (req, res) => {
  const actor = req.user!;
  const target = await store.getUser(req.params.targetUid);
  if (!target) {
    res.status(404).json({ error: 'Target user not found.' });
    return;
  }

  const schema = z.object({
    permissions: z.record(z.number().int().min(0).max(7)).optional().default({}),
    jrPmCanAssignProduction: z.boolean().optional(),
    jrPmAssignableDepartments: z.array(z.string()).optional(),
    allowedSidebarKeys: z.array(z.string()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid permissions payload.', details: parsed.error.flatten() });
    return;
  }

  const check = validatePermissionUpdate(actor, target, parsed.data.permissions as Partial<ModulePermissionMap>);
  if (!check.ok) {
    await store.addAudit({
      category: 'security',
      actorUid: actor.uid,
      actorRole: actor.role,
      targetUid: target.uid,
      message: `BLOCKED permission change on ${ROLE_META[target.role].short}: ${check.error}`,
    });
    res.status(403).json({ error: check.error });
    return;
  }

  const nextPerms: ModulePermissionMap = { ...target.permissions };
  for (const [k, v] of Object.entries(parsed.data.permissions)) {
    nextPerms[k as keyof ModulePermissionMap] = v as ModulePermissionMap[keyof ModulePermissionMap];
  }

  const patch: Partial<typeof target> = { permissions: nextPerms };
  if (target.role === 'jr_pm') {
    if (Array.isArray(parsed.data.jrPmAssignableDepartments)) {
      if (!canManagePermissionsOf(actor, target)) {
        res.status(403).json({ error: 'Only Sr. PM or Admin can configure Jr. PM department task assignment.' });
        return;
      }
      // HR is ALWAYS excluded from Jr. PM task assignment!
      const cleaned = Array.from(new Set(parsed.data.jrPmAssignableDepartments.filter((s) => s !== 'hr')));
      patch.jrPmAssignableDepartments = cleaned;
      patch.jrPmCanAssignProduction = cleaned.length > 0;
      if (cleaned.length > 0 && nextPerms.tasks < 4) nextPerms.tasks = 4;
    } else if (typeof parsed.data.jrPmCanAssignProduction === 'boolean') {
      if (!canManagePermissionsOf(actor, target)) {
        res.status(403).json({ error: 'Only Sr. PM or Admin can toggle Jr. PM task assignment.' });
        return;
      }
      patch.jrPmCanAssignProduction = parsed.data.jrPmCanAssignProduction;
      if (parsed.data.jrPmCanAssignProduction && nextPerms.tasks < 4) nextPerms.tasks = 4;
    }
  }

  if (Array.isArray(parsed.data.allowedSidebarKeys)) {
    const cleanedKeys = Array.from(
      new Set(
        parsed.data.allowedSidebarKeys
          .map((k) => k.trim())
          .filter(Boolean)
          .filter((k) => {
            if (actor.role !== 'admin' && k.startsWith('admin_')) {
              return false;
            }
            if (target.role !== 'hr_manager' && actor.role !== 'admin') {
              return k !== 'hr_employees' && k !== 'hr_attendance_sheet';
            }
            return true;
          })
      )
    );
    patch.allowedSidebarKeys = cleanedKeys;
  }

  const updated = await store.updateUser(target.uid, patch);
  await store.addAudit({
    category: 'permission',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: target.uid,
    message: `Updated permissions for ${target.displayName} (${ROLE_META[target.role].short}).`,
  });
  res.json({ user: sanitizeUser(updated!) });
});

// Tasks (Diagram 4 — Sr. PM all non-HR, Jr. PM conditional, every Sr. -> Jr., HR isolated)
app.get('/api/tasks', async (req, res) => {
  const actor = req.user!;
  if (actor.role === 'client') {
    res.json({ tasks: [] });
    return;
  }
  const all = await store.listTasks();
  if (actor.role === 'admin') {
    res.json({ tasks: all });
    return;
  }
  if (actor.role === 'hr_manager') {
    res.json({ tasks: all.filter((t) => t.department === 'hr') });
    return;
  }
  if (isHrTeamMember(actor)) {
    res.json({
      tasks: all.filter(
        (t) => t.department === 'hr' && (t.assigneeUid === actor.uid || t.assignedByUid === actor.uid)
      ),
    });
    return;
  }
  // All non-HR roles strictly excluded from HR tasks
  res.json({ tasks: all.filter((t) => t.department !== 'hr') });
});

// Single-source-of-truth automatic task synchronisation buckets (zero duplicate records!)
app.get('/api/tasks/sync', async (req, res) => {
  const actor = req.user!;
  if (actor.role === 'client') {
    const empty: TaskSyncResponse = {
      uid: actor.uid,
      role: actor.role,
      isManagerView: false,
      employee: { myAssigned: [], myPending: [], submitted: [], revisionRequired: [], completed: [] },
      manager: { assignedByMe: [], pendingReviews: [], approved: [], revisionRequests: [], rejected: [] },
      syncedAt: new Date().toISOString(),
    };
    res.json(empty);
    return;
  }

  const allRaw = await store.listTasks();
  const visible =
    actor.role === 'admin'
      ? allRaw
      : actor.role === 'hr_manager'
        ? allRaw.filter((t) => t.department === 'hr')
        : isHrTeamMember(actor)
          ? allRaw.filter(
              (t) => t.department === 'hr' && (t.assigneeUid === actor.uid || t.assignedByUid === actor.uid)
            )
          : allRaw.filter((t) => t.department !== 'hr');

  const sortRecent = (list: TaskItem[]) =>
    list.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  // Employee buckets — strictly tasks assigned TO this exact user
  const myTasks = visible.filter((t) => t.assigneeUid === actor.uid);
  const employee = {
    myAssigned: sortRecent(myTasks.filter((t) => t.status !== 'rejected')),
    myPending: sortRecent(
      myTasks.filter((t) => ['new', 'assigned', 'accepted', 'in_progress', 'revision_required'].includes(t.status))
    ),
    submitted: sortRecent(
      myTasks.filter((t) => ['completed_pending_review', 'under_review'].includes(t.status))
    ),
    revisionRequired: sortRecent(myTasks.filter((t) => t.status === 'revision_required')),
    completed: sortRecent(myTasks.filter((t) => ['approved', 'completed'].includes(t.status))),
  };

  // Manager / PM buckets:
  // - Admin sees all tasks
  // - BOTH Sr. PM & Jr. PM see ALL submitted (completed_pending_review / under_review) non-HR tasks!
  // - Other seniors see tasks they assigned
  const isPmRole = actor.role === 'sr_pm' || actor.role === 'jr_pm';
  const mgrTasks = actor.role === 'admin' ? visible : visible.filter((t) => t.assignedByUid === actor.uid);
  const reviewedOrAssigned =
    actor.role === 'admin'
      ? visible
      : isPmRole
        ? visible.filter((t) => t.assignedByUid === actor.uid || t.reviewedByUid === actor.uid)
        : mgrTasks;
  const pendingReviewSource = actor.role === 'admin' || isPmRole ? visible : mgrTasks;
  const manager = {
    assignedByMe: sortRecent(mgrTasks),
    pendingReviews: sortRecent(
      pendingReviewSource.filter((t) => ['completed_pending_review', 'under_review'].includes(t.status))
    ),
    approved: sortRecent(reviewedOrAssigned.filter((t) => ['approved', 'completed'].includes(t.status))),
    revisionRequests: sortRecent(reviewedOrAssigned.filter((t) => t.status === 'revision_required')),
    rejected: sortRecent(reviewedOrAssigned.filter((t) => t.status === 'rejected')),
  };

  const isManagerView =
    actor.role === 'admin' ||
    actor.role === 'sr_pm' ||
    actor.role === 'jr_pm' ||
    ROLE_META[actor.role].isSenior ||
    manager.assignedByMe.length > 0;

  const payload: TaskSyncResponse = {
    uid: actor.uid,
    role: actor.role,
    isManagerView,
    employee,
    manager,
    syncedAt: new Date().toISOString(),
  };
  res.json(payload);
});

// Helper: Create deduped, persisted Notification (never duplicates on rapid clicks!)
async function createNotificationSafe(input: {
  recipientUid: string;
  type: NotificationType;
  title: string;
  message: string;
  taskId?: string | null;
  taskTitle?: string | null;
  departmentSlug?: string | null;
  assignedByUid?: string | null;
  assignedByName?: string | null;
  completedByUid?: string | null;
  completedByName?: string | null;
  taskStatus?: TaskStatus | null;
  dedupeKey?: string | null;
}): Promise<NotificationRecord> {
  if (input.dedupeKey) {
    const existing = await store.findNotificationByDedupeKey(input.recipientUid, input.dedupeKey);
    if (existing) return existing;
  }
  const rec: NotificationRecord = {
    id: `ntf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    recipientUid: input.recipientUid,
    type: input.type,
    title: input.title,
    message: input.message,
    taskId: input.taskId ?? null,
    taskTitle: input.taskTitle ?? null,
    departmentSlug: input.departmentSlug ?? null,
    assignedByUid: input.assignedByUid ?? null,
    assignedByName: input.assignedByName ?? null,
    completedByUid: input.completedByUid ?? null,
    completedByName: input.completedByName ?? null,
    taskStatus: input.taskStatus ?? null,
    dedupeKey: input.dedupeKey ?? null,
    read: false,
    readAt: null,
    createdAt: new Date().toISOString(),
  };
  await store.saveNotification(rec);
  // Fire-and-forget real background OS Web Push notification (even when browser tab is closed!)
  void sendWebPushToUser(input.recipientUid, {
    title: rec.title,
    body: rec.message,
    url: '/',
    tag: rec.id,
  });
  return rec;
}

function appendTaskHistory(
  task: TaskItem,
  actor: UserProfile,
  action: string,
  status: TaskStatus,
  comment?: string
) {
  const entry: TaskHistoryEntry = {
    id: `th_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    action,
    actorUid: actor.uid,
    actorName: actor.displayName,
    actorRole: actor.role,
    status,
    comment,
    timestamp: new Date().toISOString(),
  };
  task.history = [...(task.history || []), entry];
}

app.get('/api/notifications', async (req, res) => {
  const actor = req.user!;
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  // Auto-generate approaching deadline notifications for the user's own open tasks (deduped daily)
  if (actor.role !== 'client') {
    const allTasks = await store.listTasks();
    const myDueSoon = allTasks.filter(
      (t) =>
        t.assigneeUid === actor.uid &&
        ['new', 'assigned', 'accepted', 'in_progress', 'revision_required'].includes(t.status) &&
        (t.dueDate === today || t.dueDate === tomorrow)
    );
    for (const t of myDueSoon) {
      await createNotificationSafe({
        recipientUid: actor.uid,
        type: 'deadline_approaching',
        title: 'Deadline Approaching',
        message: `Task "${t.title}" is due ${t.dueDate === today ? 'today' : 'tomorrow'} (${t.dueDate}).`,
        taskId: t.id,
        taskTitle: t.title,
        departmentSlug: t.assigneeDepartmentSlug || t.department,
        assignedByUid: t.assignedByUid,
        assignedByName: t.assignedByName,
        taskStatus: t.status,
        dedupeKey: `deadline:${t.id}:${today}`,
      });
    }
  }

  const scopeAll = req.query.scope === 'all' && actor.role === 'admin';
  const notifications = scopeAll
    ? await store.listAllNotifications()
    : await store.listNotificationsForUser(actor.uid);
  const unreadCount = notifications.filter((n) => !n.read).length;
  res.json({ notifications, unreadCount });
});

app.patch('/api/notifications/:id/read', async (req, res) => {
  const actor = req.user!;
  const id = String(req.params.id);
  const existing = await store.getNotification(id);
  if (!existing) {
    res.status(404).json({ error: 'Notification not found.' });
    return;
  }
  if (existing.recipientUid !== actor.uid && actor.role !== 'admin') {
    res.status(403).json({ error: 'You cannot modify another user\'s notification.' });
    return;
  }
  if (!existing.read) {
    existing.read = true;
    existing.readAt = new Date().toISOString();
    await store.saveNotification(existing);
  }
  res.json({ notification: existing });
});

app.post('/api/notifications/read-all', async (req, res) => {
  const actor = req.user!;
  const updated = await store.markAllNotificationsRead(actor.uid);
  res.json({ ok: true, updated });
});

app.post('/api/tasks', async (req, res) => {
  const actor = req.user!;
  const schema = z.object({
    title: z.string().min(2).max(160),
    description: z.string().max(5000).default(''),
    assigneeUid: z.string().min(1),
    priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    dueDate: z.string().min(4),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
    workflowId: z.string().nullable().optional(),
    projectId: z.string().nullable().optional(),
    reelId: z.string().nullable().optional(),
    reelNumber: z.number().int().min(1).max(200).nullable().optional(),
    reelIds: z.array(z.string().min(1)).max(100).optional(),
    reelNumbers: z.array(z.number().int().min(1).max(200)).max(100).optional(),
    source: z.enum(['calendar', 'assign_new_task', 'tasks_page']).nullable().optional(),
    taskCategory: z.string().max(80).nullable().optional(),
    referenceFiles: z.array(z.string().max(500)).max(20).optional(),
    additionalInstructions: z.string().max(2000).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid task data.', details: parsed.error.flatten() });
    return;
  }
  if (parsed.data.startDate && parsed.data.dueDate < parsed.data.startDate) {
    res.status(400).json({ error: 'Deadline Date cannot be earlier than Start Date.' });
    return;
  }

  const target = await store.getUser(parsed.data.assigneeUid);
  if (!target) {
    res.status(404).json({ error: 'Assignee not found.' });
    return;
  }

  const authz = canAssignTaskTo(actor, target);
  if (!authz.ok) {
    await store.addAudit({
      category: 'security',
      actorUid: actor.uid,
      actorRole: actor.role,
      targetUid: target.uid,
      message: `BLOCKED task assignment to ${ROLE_META[target.role].short}: ${authz.reason}`,
    });
    res.status(403).json({ error: authz.reason });
    return;
  }

  const linkedProject = parsed.data.projectId ? await store.getProject(parsed.data.projectId) : null;
  if (parsed.data.projectId && !linkedProject) {
    res.status(404).json({ error: 'Selected project not found.' });
    return;
  }
  const uniqueReelIds = Array.from(
    new Set([...(parsed.data.reelIds ?? []), ...(parsed.data.reelId ? [parsed.data.reelId] : [])])
  );
  const resolvedReels: ProjectReelItem[] = [];
  if (linkedProject && uniqueReelIds.length > 0) {
    for (const rid of uniqueReelIds) {
      const r = await store.getProjectReel(rid);
      if (r && r.projectId === linkedProject.id) resolvedReels.push(r);
    }
    resolvedReels.sort((a, b) => a.reelNumber - b.reelNumber);
  }
  const linkedReel = resolvedReels[0] || (linkedProject && parsed.data.reelId ? await store.getProjectReel(parsed.data.reelId) : null);
  const finalReelIds = resolvedReels.length > 0 ? resolvedReels.map((r) => r.id) : uniqueReelIds;
  const finalReelNumbers =
    resolvedReels.length > 0
      ? resolvedReels.map((r) => r.reelNumber)
      : Array.from(new Set([...(parsed.data.reelNumbers ?? []), ...(parsed.data.reelNumber ? [parsed.data.reelNumber] : [])])).sort((a, b) => a - b);

  // Strict Duplicate Process Lock:
  // Once a process category (e.g. Floor Plan, Scripting, Shooting, Editing, Graphic Design, Review / QA, Publishing / Upload)
  // is already assigned/submitted/completed (not rejected) for a project (or specific reel/post), block creating it again!
  const normCat = (parsed.data.taskCategory || '').trim().toLowerCase();
  const isLockedProcessCat =
    linkedProject &&
    normCat !== '' &&
    normCat !== 'extra task' &&
    normCat !== 'hr task';
  if (isLockedProcessCat && linkedProject) {
    const projectTasks = (await store.listTasks()).filter(
      (t) =>
        t.projectId === linkedProject.id &&
        t.status !== 'rejected' &&
        (t.taskCategory || '').trim().toLowerCase() === normCat
    );
    if (projectTasks.length > 0) {
      if (normCat === 'floor plan') {
        const existing = projectTasks[0];
        const statusWord =
          existing.status === 'completed' || existing.status === 'approved' || existing.status === 'completed_pending_review'
            ? 'already submitted'
            : 'already assigned';
        res.status(409).json({
          error: `Floor Plan is ${statusWord} for project "${linkedProject.name}". You cannot create it again.`,
        });
        return;
      }

      if (finalReelIds.length > 0 || finalReelNumbers.length > 0) {
        const takenIds = new Set<string>();
        const takenNums = new Set<number>();
        for (const t of projectTasks) {
          for (const rid of t.reelIds ?? []) takenIds.add(rid);
          if (t.reelId) takenIds.add(t.reelId);
          for (const num of t.reelNumbers ?? []) takenNums.add(num);
          if (typeof t.reelNumber === 'number') takenNums.add(t.reelNumber);
        }
        const dupNums = new Set<number>();
        for (const r of resolvedReels) {
          if (takenIds.has(r.id) || takenNums.has(r.reelNumber)) dupNums.add(r.reelNumber);
        }
        if (dupNums.size === 0) {
          for (const num of finalReelNumbers) {
            if (takenNums.has(num)) dupNums.add(num);
          }
        }
        if (dupNums.size > 0) {
          const list = Array.from(dupNums)
            .sort((a, b) => a - b)
            .map((n) => `#${String(n).padStart(2, '0')}`)
            .join(', ');
          res.status(409).json({
            error: `"${parsed.data.taskCategory}" is already assigned/submitted for ${list} in "${linkedProject.name}".`,
          });
          return;
        }
      } else {
        const hasProjectWide = projectTasks.some(
          (t) => (!t.reelIds || t.reelIds.length === 0) && !t.reelId && !t.reelNumber
        );
        if (hasProjectWide) {
          res.status(409).json({
            error: `"${parsed.data.taskCategory}" is already assigned/submitted for project "${linkedProject.name}".`,
          });
          return;
        }
      }
    }
  }

  const now = new Date().toISOString();
  const targetDeptSlug = resolveUserDepartmentSlug(target);
  const task: TaskItem = {
    id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: parsed.data.title,
    description: parsed.data.description,
    department: target.department as Department,
    assignedByUid: actor.uid,
    assignedByName: actor.displayName,
    assignedByRole: actor.role,
    assigneeUid: target.uid,
    assigneeName: target.displayName,
    assigneeDepartmentSlug: targetDeptSlug,
    assigneeRole: target.role,
    priority: parsed.data.priority,
    status: 'assigned',
    startDate: parsed.data.startDate ?? null,
    dueDate: parsed.data.dueDate,
    startTime: parsed.data.startTime ?? null,
    endTime: parsed.data.endTime ?? null,
    color: parsed.data.color ?? null,
    workflowId: parsed.data.workflowId ?? null,
    projectId: linkedProject?.id ?? null,
    projectName: linkedProject?.name ?? null,
    reelId: linkedReel?.id ?? parsed.data.reelId ?? null,
    reelNumber: linkedReel?.reelNumber ?? parsed.data.reelNumber ?? null,
    reelIds: finalReelIds,
    reelNumbers: finalReelNumbers,
    source: parsed.data.source ?? null,
    taskCategory: parsed.data.taskCategory ?? null,
    referenceFiles: parsed.data.referenceFiles ?? [],
    additionalInstructions: parsed.data.additionalInstructions ?? null,
    attachments: [],
    revisionCount: 0,
    submissionCount: 0,
    history: [
      {
        id: `th_${Date.now()}`,
        action: `Assigned to ${target.displayName} (${ROLE_META[target.role].short})`,
        actorUid: actor.uid,
        actorName: actor.displayName,
        actorRole: actor.role,
        status: 'assigned',
        timestamp: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  await store.saveTask(task);

  if (linkedProject) {
    await store.addProjectActivity({
      projectId: linkedProject.id,
      category: 'task',
      action: `Task assigned: "${task.title}"`,
      details: `To: ${target.displayName} (${ROLE_META[target.role].short}) · Due: ${task.dueDate}${task.reelNumber ? ` · Reel ${String(task.reelNumber).padStart(2, '0')}` : ''}`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      taskId: task.id,
      reelId: task.reelId ?? null,
      reelNumber: task.reelNumber ?? null,
    });
  }

  // Automatic real notification to the assigned employee
  if (target.uid !== actor.uid) {
    await createNotificationSafe({
      recipientUid: target.uid,
      type: 'task_assigned',
      title: 'New Task Assigned',
      message: `${actor.displayName} (${ROLE_META[actor.role].short}) assigned you a new task: "${task.title}" (Due: ${task.dueDate}).`,
      taskId: task.id,
      taskTitle: task.title,
      departmentSlug: targetDeptSlug,
      assignedByUid: actor.uid,
      assignedByName: actor.displayName,
      taskStatus: 'assigned',
      dedupeKey: `task_assigned:${task.id}:${target.uid}`,
    });
  }

  await store.addAudit({
    category: 'task',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: target.uid,
    message: `Assigned task "${task.title}" to ${target.displayName} (${ROLE_META[target.role].short}).`,
  });
  res.status(201).json({ task });
});

function formatLoggedDurationShort(totalSeconds: number): string {
  const mins = Math.floor(Math.max(0, totalSeconds) / 60);
  if (mins <= 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function stopRunningTimerOnTask(task: TaskItem, nowIso: string): number {
  if (!task.timerRunning || !task.timerStartedAt) {
    task.timerRunning = false;
    task.timerStartedAt = null;
    return 0;
  }
  const startedMs = new Date(task.timerStartedAt).getTime();
  const nowMs = new Date(nowIso).getTime();
  const deltaSec = !Number.isNaN(startedMs) && nowMs > startedMs ? Math.floor((nowMs - startedMs) / 1000) : 0;
  task.loggedSeconds = (task.loggedSeconds || 0) + deltaSec;
  task.timerRunning = false;
  task.timerStartedAt = null;
  return deltaSec;
}

async function pauseAllRunningTimersForUser(
  actor: UserProfile,
  reason: 'break' | 'switch' | 'out',
  nowIso: string,
  excludeTaskId?: string
): Promise<void> {
  const tasks = await store.listTasks();
  for (const t of tasks) {
    if (t.id === excludeTaskId) continue;
    if (t.assigneeUid !== actor.uid || !t.timerRunning) continue;
    stopRunningTimerOnTask(t, nowIso);
    const totalLabel = formatLoggedDurationShort(t.loggedSeconds || 0);
    const actionMsg =
      reason === 'out'
        ? `Timer stopped by ${actor.displayName}. Logged ${totalLabel}.`
        : `Timer paused for a break by ${actor.displayName}. Logged ${totalLabel}.`;
    t.updatedAt = nowIso;
    appendTaskHistory(t, actor, actionMsg, t.status);
    await store.saveTask(t);
  }
}

// Assignee clicks ACCEPT TASK -> status becomes 'accepted' + notifies original assigner!
app.post('/api/tasks/:id/accept', async (req, res) => {
  const actor = req.user!;
  const taskId = String(req.params.id);
  const task = await store.getTask(taskId);
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.department === 'hr' && !isHrTeamMember(actor) && actor.role !== 'admin') {
    res.status(403).json({ error: 'HR Firewall: Unauthorized.' });
    return;
  }
  if (task.assigneeUid !== actor.uid) {
    res.status(403).json({ error: 'Only the assigned employee can accept this task.' });
    return;
  }
  if (task.status === 'accepted' || task.status === 'in_progress') {
    res.json({ ok: true, duplicate: true, task, message: 'Task is already accepted.' });
    return;
  }
  if (['completed_pending_review', 'approved', 'completed', 'rejected'].includes(task.status)) {
    res.status(400).json({ error: 'This task can no longer be accepted.' });
    return;
  }

  const now = new Date().toISOString();
  task.status = 'accepted';
  task.acceptedAt = now;
  if (!task.readAt) {
    task.readByUid = actor.uid;
    task.readByName = actor.displayName;
    task.readAt = now;
  }
  task.updatedAt = now;
  appendTaskHistory(task, actor, 'Accepted Task', 'accepted');
  await store.saveTask(task);

  if (task.assignedByUid && task.assignedByUid !== actor.uid) {
    await createNotificationSafe({
      recipientUid: task.assignedByUid,
      type: 'task_accepted',
      title: 'Task Accepted',
      message: `${actor.displayName} (${ROLE_META[actor.role].short}) has accepted your task "${task.title}".`,
      taskId: task.id,
      taskTitle: task.title,
      departmentSlug: task.assigneeDepartmentSlug || task.department,
      assignedByUid: task.assignedByUid,
      assignedByName: task.assignedByName,
      taskStatus: 'accepted',
      dedupeKey: `task_accepted:${task.id}:${task.assignedByUid}`,
    });
  }

  await store.addAudit({
    category: 'task',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: task.assignedByUid,
    message: `${actor.displayName} accepted task "${task.title}" (notified ${task.assignedByName || ROLE_META[task.assignedByRole].short}).`,
  });

  res.json({
    ok: true,
    duplicate: false,
    task,
    message: `Task accepted! ${task.assignedByName || 'The assigner'} has been notified.`,
  });
});

// Start Work = sets status to 'in_progress' + starts task timer in one step (requires Attendance IN)
app.post('/api/tasks/:id/start-work', async (req, res) => {
  const actor = req.user!;
  const taskId = String(req.params.id);
  const task = await store.getTask(taskId);
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.department === 'hr' && !isHrTeamMember(actor) && actor.role !== 'admin') {
    res.status(403).json({ error: 'HR Firewall: Unauthorized.' });
    return;
  }
  if (task.assigneeUid !== actor.uid && actor.role !== 'admin') {
    res.status(403).json({ error: 'Only the assigned employee can start work on this task.' });
    return;
  }
  if (['completed_pending_review', 'approved', 'completed', 'rejected'].includes(task.status)) {
    res.status(400).json({ error: 'This task cannot be started in its current status.' });
    return;
  }

  if (actor.role !== 'admin') {
    const att = await store.getAttendance(actor.uid, todayDateKey());
    if (!att || att.status !== 'in') {
      res.status(400).json({
        error: 'Press IN on Attendance before starting work — task timers need it.',
      });
      return;
    }
  }

  const now = new Date().toISOString();
  if (task.timerRunning && task.timerStartedAt) {
    res.json({ ok: true, duplicate: true, task, message: 'Timer is already running on this task.' });
    return;
  }

  await pauseAllRunningTimersForUser(actor, 'switch', now, task.id);

  const wasResumed = task.status === 'in_progress' || (task.loggedSeconds || 0) > 0;
  task.status = 'in_progress';
  if (!task.acceptedAt) task.acceptedAt = now;
  if (!task.readAt) {
    task.readByUid = actor.uid;
    task.readByName = actor.displayName;
    task.readAt = now;
  }
  task.timerRunning = true;
  task.timerStartedAt = now;
  task.updatedAt = now;

  const actionText = wasResumed
    ? `Status changed to "In Progress". Timer resumed by ${actor.displayName}.`
    : `Status changed to "In Progress". Timer started by ${actor.displayName}.`;
  appendTaskHistory(task, actor, actionText, 'in_progress');
  await store.saveTask(task);

  await store.addAudit({
    category: 'task',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: task.assignedByUid,
    message: `${actionText} (${task.title})`,
  });

  res.json({ ok: true, duplicate: false, task, message: 'Work started and task timer is running.' });
});

// Pause / Stop task timer
app.post('/api/tasks/:id/pause-timer', async (req, res) => {
  const actor = req.user!;
  const taskId = String(req.params.id);
  const task = await store.getTask(taskId);
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.department === 'hr' && !isHrTeamMember(actor) && actor.role !== 'admin') {
    res.status(403).json({ error: 'HR Firewall: Unauthorized.' });
    return;
  }
  if (task.assigneeUid !== actor.uid && actor.role !== 'admin') {
    res.status(403).json({ error: 'Only the assigned employee can pause this task timer.' });
    return;
  }
  if (!task.timerRunning) {
    res.json({ ok: true, duplicate: true, task, message: 'Timer is already paused.' });
    return;
  }

  const now = new Date().toISOString();
  stopRunningTimerOnTask(task, now);
  const totalLabel = formatLoggedDurationShort(task.loggedSeconds || 0);
  const actionText = `Timer paused for a break by ${actor.displayName}. Logged ${totalLabel}.`;
  task.updatedAt = now;
  appendTaskHistory(task, actor, actionText, task.status);
  await store.saveTask(task);

  await store.addAudit({
    category: 'task',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: task.assignedByUid,
    message: `${actionText} (${task.title})`,
  });

  res.json({ ok: true, duplicate: false, task, message: `Timer paused. Total logged: ${totalLabel}.` });
});

// Forward / Reassign an assigned task to another employee (available to every department for tasks they received/assigned)
app.post('/api/tasks/:id/reassign', async (req, res) => {
  const actor = req.user!;
  const taskId = String(req.params.id);
  const task = await store.getTask(taskId);
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.department === 'hr' && !isHrTeamMember(actor) && actor.role !== 'admin') {
    res.status(403).json({ error: 'HR Firewall: Unauthorized.' });
    return;
  }

  const canForward =
    task.assigneeUid === actor.uid ||
    task.assignedByUid === actor.uid ||
    actor.role === 'admin' ||
    (task.department !== 'hr' && (actor.role === 'sr_pm' || actor.role === 'jr_pm'));
  if (!canForward) {
    res.status(403).json({
      error: 'Only the current assignee, original assigner, Sr. PM, or Admin can forward this task.',
    });
    return;
  }

  if (['approved', 'completed', 'rejected'].includes(task.status)) {
    res.status(400).json({ error: 'Approved, completed, or rejected tasks cannot be forwarded.' });
    return;
  }

  const schema = z.object({
    assigneeUid: z.string().min(1, 'Please select an employee to forward this task to.'),
    note: z.string().max(600).optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid forward request.' });
    return;
  }

  const target = await store.getUser(parsed.data.assigneeUid);
  if (!target || !target.active || target.role === 'client') {
    res.status(404).json({ error: 'Selected employee was not found or is inactive.' });
    return;
  }
  if (target.uid === task.assigneeUid) {
    res.status(400).json({ error: 'This task is already assigned to that employee.' });
    return;
  }

  // Hard Rule: Employees cannot forward tasks to themselves or to Admin
  if (actor.role !== 'admin') {
    if (target.uid === actor.uid) {
      res.status(403).json({ error: 'BLOCKED: Employees cannot forward tasks to themselves.' });
      return;
    }
    if (target.role === 'admin') {
      res.status(403).json({ error: 'BLOCKED: Employees cannot forward tasks to Admin.' });
      return;
    }
  }

  // Hard HR Firewall
  if (target.department === 'hr' || target.role === 'hr_manager' || target.departmentSlug === 'hr') {
    if (!isHrTeamMember(actor) && actor.role !== 'admin') {
      res.status(403).json({ error: 'BLOCKED (HR Firewall): Cannot forward tasks to HR employees.' });
      return;
    }
  } else if (actor.role === 'hr_manager' || isHrTeamMember(actor)) {
    res.status(403).json({ error: 'HR team can only forward tasks within HR Department.' });
    return;
  }

  // Preserve Jr. PM protection rule
  if (target.role === 'jr_pm' && actor.role !== 'sr_pm' && actor.role !== 'admin') {
    res.status(403).json({ error: 'Only Sr. Project Manager or Admin can forward tasks to Jr. Project Manager.' });
    return;
  }

  const prevAssigneeName = task.assigneeName || ROLE_META[task.assigneeRole].short;
  const note = parsed.data.note?.trim() || undefined;
  const now = new Date().toISOString();
  const targetDeptSlug = resolveUserDepartmentSlug(target);

  task.department = target.department as Department;
  task.assigneeUid = target.uid;
  task.assigneeName = target.displayName;
  task.assigneeDepartmentSlug = targetDeptSlug;
  task.assigneeRole = target.role;
  task.forwardedByUid = actor.uid;
  task.forwardedByName = actor.displayName;
  task.forwardedAt = now;
  task.readByUid = null;
  task.readByName = null;
  task.readAt = null;
  task.status = 'assigned';
  task.acceptedAt = null;
  task.returnReason = null;
  task.updatedAt = now;

  appendTaskHistory(
    task,
    actor,
    `Forwarded from ${prevAssigneeName} to ${target.displayName} (${ROLE_META[target.role].short})`,
    'assigned',
    note
  );
  await store.saveTask(task);

  // Notify the new assignee
  if (target.uid !== actor.uid) {
    await createNotificationSafe({
      recipientUid: target.uid,
      type: 'task_assigned',
      title: 'Task Forwarded to You',
      message: `${actor.displayName} (${ROLE_META[actor.role].short}) forwarded "${task.title}" to you (Due: ${task.dueDate}).${note ? ` Note: ${note}` : ''}`,
      taskId: task.id,
      taskTitle: task.title,
      departmentSlug: targetDeptSlug,
      assignedByUid: task.assignedByUid,
      assignedByName: task.assignedByName,
      taskStatus: 'assigned',
      dedupeKey: `task_forwarded:${task.id}:${target.uid}:${now}`,
    });
  }

  // Also inform the original assigner if someone else forwarded their task
  if (task.assignedByUid && task.assignedByUid !== actor.uid && task.assignedByUid !== target.uid) {
    await createNotificationSafe({
      recipientUid: task.assignedByUid,
      type: 'task_assigned',
      title: 'Task Forwarded',
      message: `${actor.displayName} forwarded "${task.title}" to ${target.displayName} (${ROLE_META[target.role].short}).`,
      taskId: task.id,
      taskTitle: task.title,
      departmentSlug: targetDeptSlug,
      assignedByUid: task.assignedByUid,
      assignedByName: task.assignedByName,
      taskStatus: 'assigned',
      dedupeKey: `task_forwarded_orig:${task.id}:${task.assignedByUid}:${now}`,
    });
  }

  await store.addAudit({
    category: 'task',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: target.uid,
    message: `${actor.displayName} forwarded task "${task.title}" from ${prevAssigneeName} to ${target.displayName} (${ROLE_META[target.role].short}).`,
  });

  res.json({
    ok: true,
    task,
    message: `Task forwarded to ${target.displayName} (${ROLE_META[target.role].short}). They have been notified.`,
  });
});

// Assignee returns an assigned task back for review with a reason/note -> 'under_review' + notifies assigner (& PMs for non-HR)!
app.post('/api/tasks/:id/return-for-review', async (req, res) => {
  const actor = req.user!;
  const taskId = String(req.params.id);
  const task = await store.getTask(taskId);
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.department === 'hr' && !isHrTeamMember(actor) && actor.role !== 'admin') {
    res.status(403).json({ error: 'HR Firewall: Unauthorized.' });
    return;
  }
  if (task.assigneeUid !== actor.uid) {
    res.status(403).json({ error: 'Only the assigned employee can return this task for review.' });
    return;
  }

  const schema = z.object({
    reason: z.string().trim().min(2, 'Please enter a reason or note for review (at least 2 characters).').max(600).optional(),
    comment: z.string().trim().min(2, 'Please enter a reason or note for review (at least 2 characters).').max(600).optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please enter a valid reason for review.' });
    return;
  }
  const reason = (parsed.data.reason || parsed.data.comment || '').trim();
  if (reason.length < 2) {
    res.status(400).json({ error: 'Please enter a reason or note before returning this task for review.' });
    return;
  }

  if (task.status === 'under_review') {
    res.json({
      ok: true,
      duplicate: true,
      task,
      message: 'This task is already returned for review.',
    });
    return;
  }
  if (['approved', 'completed', 'rejected'].includes(task.status)) {
    res.status(400).json({ error: 'Approved, completed, or rejected tasks cannot be returned for review.' });
    return;
  }

  const now = new Date().toISOString();
  const nextSubmission = (task.submissionCount || 0) + 1;
  task.status = 'under_review';
  task.returnReason = reason;
  task.reviewComment = reason;
  task.submissionCount = nextSubmission;
  task.updatedAt = now;
  appendTaskHistory(task, actor, 'Returned Task for Review', 'under_review', reason);
  await store.saveTask(task);

  const assigner = await store.getUser(task.assignedByUid);
  const assignerName = task.assignedByName || assigner?.displayName || ROLE_META[task.assignedByRole].label;
  const deptSlug = task.assigneeDepartmentSlug || resolveUserDepartmentSlug(actor);

  const allUsers = await store.listUsers();
  const recipientSet = new Map<string, UserProfile>();
  if (assigner && assigner.active && assigner.uid !== actor.uid) {
    recipientSet.set(assigner.uid, assigner);
  }
  if (task.department !== 'hr') {
    for (const u of allUsers) {
      if (u.active && (u.role === 'sr_pm' || u.role === 'jr_pm') && u.uid !== actor.uid) {
        recipientSet.set(u.uid, u);
      }
    }
  }

  for (const recipient of recipientSet.values()) {
    await createNotificationSafe({
      recipientUid: recipient.uid,
      type: 'task_returned_for_review',
      title: 'Task Returned for Review',
      message: `${actor.displayName} (${ROLE_META[actor.role].short}) returned "${task.title}" for review: ${reason}`,
      taskId: task.id,
      taskTitle: task.title,
      departmentSlug: deptSlug,
      assignedByUid: task.assignedByUid,
      assignedByName: assignerName,
      completedByUid: actor.uid,
      completedByName: actor.displayName,
      taskStatus: 'under_review',
      dedupeKey: `task_returned:${task.id}:sub${nextSubmission}:${recipient.uid}`,
    });
  }

  const notifiedNames = Array.from(recipientSet.values()).map((u) => u.displayName).join(', ') || assignerName;
  await store.addAudit({
    category: 'task',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: task.assignedByUid,
    message: `${actor.displayName} returned task "${task.title}" for review (notified ${notifiedNames}). Reason: ${reason}`,
  });

  res.json({
    ok: true,
    duplicate: false,
    task,
    message: 'Task returned for review. The assigner has been notified.',
  });
});

// Employee MARK AS COMPLETE -> Completed - Pending Review + auto-notify EXACT assigning Project Manager!
app.post('/api/tasks/:id/complete', async (req, res) => {
  const actor = req.user!;
  const taskId = String(req.params.id);
  const task = await store.getTask(taskId);
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.department === 'hr' && !isHrTeamMember(actor) && actor.role !== 'admin') {
    res.status(403).json({ error: 'HR Firewall: Unauthorized.' });
    return;
  }
  if (task.assigneeUid !== actor.uid && actor.role !== 'admin') {
    res.status(403).json({ error: 'Only the assigned employee (or Admin) can mark this task as complete.' });
    return;
  }

  // Prevent duplicate notifications when button is clicked multiple times
  if (task.status === 'completed_pending_review') {
    res.json({
      ok: true,
      duplicate: true,
      task,
      message: 'This task is already submitted and awaiting Project Manager review.',
    });
    return;
  }
  if (task.status === 'approved' || task.status === 'completed') {
    res.status(400).json({ error: 'This task is already approved/completed.' });
    return;
  }

  const now = new Date().toISOString();
  const note = typeof req.body?.comment === 'string' ? req.body.comment.trim() : undefined;

  // Floor Plan Task Gate: EVERY reel/post in the linked project MUST have a name before submitting!
  if (isFloorPlanTask(task) && task.projectId) {
    const project = await store.getProject(task.projectId);
    if (project) {
      const reels = (await store.listProjectReels(task.projectId)).sort((a, b) => a.reelNumber - b.reelNumber);
      const reelMap = new Map(reels.map((r) => [r.id, r]));

      // Apply any inline Floor Plan entries passed in the submit payload first
      if (Array.isArray(req.body?.floorPlanEntries)) {
        for (const raw of req.body.floorPlanEntries) {
          if (!raw || typeof raw.reelId !== 'string' || typeof raw.title !== 'string') continue;
          const reel = reelMap.get(raw.reelId);
          if (!reel) continue;
          const nextType: 'reel' | 'post' = raw.contentType === 'post' ? 'post' : raw.contentType === 'reel' ? 'reel' : (reel.contentType || 'reel');
          const trimmed = raw.title.trim().slice(0, 160);
          const numStr = String(reel.reelNumber).padStart(2, '0');
          const nextTitle = trimmed || `${nextType === 'post' ? 'Post' : 'Reel'} ${numStr}`;
          const nextNamed = trimmed.length > 0;
          const rawDate = typeof raw.scheduledUploadDate === 'string' ? raw.scheduledUploadDate.trim() : '';
          const nextUploadDate =
            raw.scheduledUploadDate !== undefined
              ? (/^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null)
              : (reel.scheduledUploadDate ?? null);
          if (
            nextTitle !== reel.title ||
            nextType !== (reel.contentType || 'reel') ||
            nextNamed !== Boolean(reel.floorPlanNamed) ||
            nextUploadDate !== (reel.scheduledUploadDate ?? null)
          ) {
            const updatedReel = {
              ...reel,
              title: nextTitle,
              contentType: nextType,
              floorPlanNamed: nextNamed,
              scheduledUploadDate: nextUploadDate,
              updatedAt: now,
              history: [
                ...(reel.history || []),
                {
                  id: `rh_${Date.now()}_${reel.reelNumber}`,
                  action: nextNamed
                    ? `Floor Plan submitted: ${nextType === 'post' ? 'Post' : 'Reel'} ${numStr} named "${nextTitle}"${nextUploadDate ? ` (Upload: ${nextUploadDate})` : ''}`
                    : `Floor Plan entry left blank for ${nextType === 'post' ? 'Post' : 'Reel'} ${numStr}`,
                  stage: reel.stage,
                  actorUid: actor.uid,
                  actorName: actor.displayName,
                  actorRole: actor.role,
                  timestamp: now,
                },
              ],
            };
            await store.saveProjectReel(updatedReel);
            reelMap.set(reel.id, updatedReel);
          }
        }
      }

      const finalReels = Array.from(reelMap.values()).sort((a, b) => a.reelNumber - b.reelNumber);
      const missing = finalReels.filter((r) => !isReelFloorPlanNamed(r));
      if (missing.length > 0) {
        const list = missing
          .map((r) => `${r.contentType === 'post' ? 'Post' : 'Reel'} ${String(r.reelNumber).padStart(2, '0')}`)
          .join(', ');
        res.status(400).json({
          error: `Please enter names for all ${finalReels.length} reels/posts before submitting Floor Plan. Remaining (${missing.length}): ${list}.`,
          missingReelNumbers: missing.map((r) => r.reelNumber),
        });
        return;
      }

      await store.addProjectActivity({
        projectId: project.id,
        category: 'reel',
        action: `Floor Plan submitted with all ${finalReels.length} reel/post names`,
        details: `Submitted by ${actor.displayName}`,
        actorUid: actor.uid,
        actorName: actor.displayName,
        actorRole: actor.role,
        taskId: task.id,
      });
    }
  }

  const nextSubmission = (task.submissionCount || 0) + 1;

  const hadRunningTimer = Boolean(task.timerRunning);
  if (hadRunningTimer) {
    stopRunningTimerOnTask(task, now);
  }
  const totalLabel = formatLoggedDurationShort(task.loggedSeconds || 0);

  task.status = 'completed_pending_review';
  task.completedByUid = actor.uid;
  task.completedByName = actor.displayName;
  task.completedAt = now;
  task.submissionCount = nextSubmission;
  task.updatedAt = now;
  if (hadRunningTimer) {
    appendTaskHistory(
      task,
      actor,
      `Timer ended by ${actor.displayName}. Logged ${totalLabel}. Status changed to "Submitted for Review".`,
      'completed_pending_review',
      note
    );
  }
  appendTaskHistory(task, actor, 'Submitted for PM review.', 'completed_pending_review', !hadRunningTimer ? note : undefined);

  await store.saveTask(task);

  if (task.projectId) {
    await store.addProjectActivity({
      projectId: task.projectId,
      category: 'task',
      action: `Task submitted for review: "${task.title}"`,
      details: note || `Submitted by ${actor.displayName}`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      taskId: task.id,
      reelId: task.reelId ?? null,
      reelNumber: task.reelNumber ?? null,
    });
  }

  // Notify BOTH Sr. PM and Jr. PM (plus the original assigning manager if different) — HR firewall preserved!
  const assigner = await store.getUser(task.assignedByUid);
  const assignerName = task.assignedByName || assigner?.displayName || ROLE_META[task.assignedByRole].label;
  const deptSlug = task.assigneeDepartmentSlug || resolveUserDepartmentSlug(actor);

  const allUsers = await store.listUsers();
  const recipientSet = new Map<string, UserProfile>();
  if (task.department !== 'hr') {
    for (const u of allUsers) {
      if (u.active && (u.role === 'sr_pm' || u.role === 'jr_pm') && u.uid !== actor.uid) {
        recipientSet.set(u.uid, u);
      }
    }
  }
  if (assigner && assigner.active && assigner.uid !== actor.uid) {
    recipientSet.set(assigner.uid, assigner);
  }

  for (const recipient of recipientSet.values()) {
    await createNotificationSafe({
      recipientUid: recipient.uid,
      type: 'task_completed_pending_review',
      title: 'Task Completion Notification',
      message: `${ROLE_META[actor.role].label} ${actor.displayName} has completed and submitted "${task.title}".`,
      taskId: task.id,
      taskTitle: task.title,
      departmentSlug: deptSlug,
      assignedByUid: task.assignedByUid,
      assignedByName: assignerName,
      completedByUid: actor.uid,
      completedByName: actor.displayName,
      taskStatus: 'completed_pending_review',
      dedupeKey: `task_completed:${task.id}:sub${nextSubmission}:${recipient.uid}`,
    });
  }

  const notifiedNames = Array.from(recipientSet.values()).map((u) => u.displayName).join(', ') || assignerName;
  await store.addAudit({
    category: 'task',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: task.assignedByUid,
    message: `${actor.displayName} marked task "${task.title}" as Completed - Pending Review (notified ${notifiedNames}).`,
  });

  res.json({
    ok: true,
    duplicate: false,
    task,
    message: 'Your task has been submitted successfully. Sr. PM & Jr. PM have been notified.',
  });
});

// Project Manager Review: Approve / Request Changes / Reject + auto-notify Employee!
app.post('/api/tasks/:id/review', async (req, res) => {
  const actor = req.user!;
  const taskId = String(req.params.id);
  const task = await store.getTask(taskId);
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.department === 'hr' && !isHrTeamMember(actor) && actor.role !== 'admin') {
    res.status(403).json({ error: 'HR Firewall: Unauthorized.' });
    return;
  }
  // Original assigning PM, Sr. PM, Jr. PM (for non-HR tasks), or Admin can review submitted work
  const isPmReviewer =
    task.department !== 'hr' && (actor.role === 'sr_pm' || actor.role === 'jr_pm');
  if (task.assignedByUid !== actor.uid && actor.role !== 'admin' && !isPmReviewer) {
    res.status(403).json({
      error: 'Only the assigning manager, Sr. PM, Jr. PM, or Admin can review, approve, or reject this task.',
    });
    return;
  }

  const schema = z.object({
    decision: z.enum(['approve', 'request_changes', 'reject']),
    comment: z.string().max(600).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid review payload.' });
    return;
  }

  const comment = parsed.data.comment?.trim() || '';
  if ((parsed.data.decision === 'request_changes' || parsed.data.decision === 'reject') && !comment) {
    res.status(400).json({
      error:
        parsed.data.decision === 'request_changes'
          ? 'Please enter revision comments when requesting changes.'
          : 'Please enter a rejection reason when rejecting a task.',
    });
    return;
  }

  const now = new Date().toISOString();
  task.reviewedByUid = actor.uid;
  task.reviewedByName = actor.displayName;
  task.reviewedAt = now;
  task.returnReason = null;
  task.updatedAt = now;

  let notifType: NotificationType = 'task_approved';
  let notifTitle = 'Task Approved';
  let notifMsg = '';

  if (parsed.data.decision === 'approve') {
    task.status = 'approved';
    task.reviewComment = comment || null;
    task.rejectionReason = null;
    appendTaskHistory(task, actor, 'Approved Task', 'approved', comment || undefined);
    notifType = 'task_approved';
    notifTitle = 'Task Approved';
    notifMsg = `Your task "${task.title}" has been approved by ${actor.displayName}.${comment ? ` Note: ${comment}` : ''}`;
  } else if (parsed.data.decision === 'request_changes') {
    task.status = 'revision_required';
    task.revisionCount = (task.revisionCount || 0) + 1;
    task.reviewComment = comment;
    appendTaskHistory(task, actor, 'Requested Changes (Revision Required)', 'revision_required', comment);
    notifType = 'task_revision_required';
    notifTitle = 'Changes Requested on Task';
    notifMsg = `${actor.displayName} requested changes on "${task.title}": ${comment}`;
  } else {
    task.status = 'rejected';
    task.rejectionReason = comment;
    appendTaskHistory(task, actor, 'Rejected Task', 'rejected', comment);
    notifType = 'task_rejected';
    notifTitle = 'Task Rejected';
    notifMsg = `${actor.displayName} rejected "${task.title}": ${comment}`;
  }

  await store.saveTask(task);

  // Auto-sync Project Reels & Activity Log when a project-linked task is APPROVED!
  if (parsed.data.decision === 'approve' && task.projectId) {
    try {
      const proj = await store.getProject(task.projectId);
      if (proj) {
        const normCat = (task.taskCategory || '').trim().toLowerCase();
        const linkedIds = new Set<string>([
          ...(task.reelIds || []),
          ...(task.reelId ? [task.reelId] : []),
        ]);
        const linkedNums = new Set<number>([
          ...(task.reelNumbers || []),
          ...(typeof task.reelNumber === 'number' ? [task.reelNumber] : []),
        ]);
        const allReels = await store.listProjectReels(proj.id);
        const targetReels =
          linkedIds.size > 0 || linkedNums.size > 0
            ? allReels.filter((r) => linkedIds.has(r.id) || linkedNums.has(r.reelNumber))
            : [];

        const stageRank = (s: string) => {
          const order = [
            'script_pending', 'script_in_progress', 'script_completed',
            'shooting_pending', 'shooting_completed',
            'editing_in_progress', 'editing_completed',
            'review_pending', 'revision_required', 'approved',
            'ready_for_publishing', 'uploaded', 'completed',
          ];
          return order.indexOf(s);
        };

        for (const r of targetReels) {
          let nextStage = r.stage;
          const patch: Partial<ProjectReelItem> = {};
          // Strict sequential auto-completion: approving a later step automatically completes ALL previous steps!
          if (normCat === 'scripting') {
            patch.scriptStatus = 'Completed';
            if (stageRank(r.stage) < stageRank('script_completed')) nextStage = 'script_completed';
          } else if (normCat === 'shooting') {
            patch.scriptStatus = 'Completed';
            patch.shootingStatus = 'Completed';
            if (stageRank(r.stage) < stageRank('shooting_completed')) nextStage = 'shooting_completed';
          } else if (normCat === 'editing' || normCat === 'graphic design') {
            patch.scriptStatus = 'Completed';
            patch.shootingStatus = 'Completed';
            patch.editingStatus = 'Completed';
            if (stageRank(r.stage) < stageRank('editing_completed')) nextStage = 'editing_completed';
          } else if (normCat === 'review / qa') {
            patch.scriptStatus = 'Completed';
            patch.shootingStatus = 'Completed';
            patch.editingStatus = 'Completed';
            patch.reviewStatus = 'Approved';
            patch.finalApprovalStatus = 'Approved';
            if (stageRank(r.stage) < stageRank('approved')) nextStage = 'approved';
          } else if (normCat === 'publishing / upload') {
            patch.scriptStatus = 'Completed';
            patch.shootingStatus = 'Completed';
            patch.editingStatus = 'Completed';
            patch.reviewStatus = 'Approved';
            patch.finalApprovalStatus = 'Approved';
            patch.uploadStatus = 'Completed';
            patch.uploadedAt = r.uploadedAt || now;
            patch.uploadedByUid = r.uploadedByUid || task.assigneeUid;
            patch.uploadedByName = r.uploadedByName || task.assigneeName;
            nextStage = 'completed';
          }
          await store.saveProjectReel({
            ...r,
            ...patch,
            stage: nextStage,
            updatedAt: now,
          });
        }

        // Check if publishing approval completed all reels in the project -> auto-complete!
        if (normCat === 'publishing / upload' && allReels.length > 0) {
          const refreshedReels = await store.listProjectReels(proj.id);
          const allDone = refreshedReels.every(
            (r) => r.uploadStatus === 'Completed' && r.stage === 'completed'
          );
          if (allDone && proj.status !== 'completed' && proj.status !== 'manually_completed') {
            await store.saveProject({
              ...proj,
              status: 'completed',
              completionType: 'automatic',
              completedAt: now,
              updatedAt: now,
            });
          } else if (!allDone && proj.status !== 'completed' && proj.status !== 'manually_completed') {
            await store.saveProject({ ...proj, updatedAt: now });
          }
        } else {
          await store.saveProject({ ...proj, updatedAt: now });
        }

        await store.addProjectActivity({
          projectId: proj.id,
          category: 'task',
          action: `${task.taskCategory || task.title} Approved`,
          details: `${actor.displayName} approved "${task.taskCategory || task.title}"${targetReels.length > 0 ? ` (${targetReels.map((r) => `${r.contentType === 'post' ? 'P' : 'R'}${String(r.reelNumber).padStart(2, '0')}`).join(', ')})` : ''}.`,
          actorUid: actor.uid,
          actorName: actor.displayName,
          actorRole: actor.role,
          taskId: task.id,
        });
      }
    } catch {
      // Non-blocking: task approval itself already succeeded
    }
  }

  if (task.assigneeUid && task.assigneeUid !== actor.uid) {
    await createNotificationSafe({
      recipientUid: task.assigneeUid,
      type: notifType,
      title: notifTitle,
      message: notifMsg,
      taskId: task.id,
      taskTitle: task.title,
      departmentSlug: task.assigneeDepartmentSlug || task.department,
      assignedByUid: task.assignedByUid,
      assignedByName: task.assignedByName,
      completedByUid: task.completedByUid,
      completedByName: task.completedByName,
      taskStatus: task.status,
      dedupeKey: `task_review:${task.id}:${parsed.data.decision}:${now}`,
    });
  }

  await store.addAudit({
    category: 'task',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: task.assigneeUid,
    message: `${actor.displayName} ${parsed.data.decision.replace('_', ' ')} task "${task.title}".`,
  });

  res.json({ ok: true, task });
});

// Mark task as Read / Seen by the recipient (assignee).
app.post('/api/tasks/:id/read', async (req, res) => {
  const actor = req.user!;
  const taskId = String(req.params.id);
  const task = await store.getTask(taskId);
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.department === 'hr' && !isHrTeamMember(actor) && actor.role !== 'admin') {
    res.status(403).json({ error: 'HR Firewall: Unauthorized.' });
    return;
  }
  // Only the recipient (assignee) marks the task as read by them
  if (task.assigneeUid === actor.uid && !task.readAt) {
    const now = new Date().toISOString();
    task.readByUid = actor.uid;
    task.readByName = actor.displayName;
    task.readAt = now;
    task.updatedAt = now;
    await store.saveTask(task);
  }
  res.json({ ok: true, task });
});

app.patch('/api/tasks/:id/status', async (req, res) => {
  const actor = req.user!;
  const task = await store.getTask(String(req.params.id));
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.department === 'hr' && !isHrTeamMember(actor) && actor.role !== 'admin') {
    res.status(403).json({ error: 'HR Firewall: Unauthorized.' });
    return;
  }
  const schema = z.object({
    status: z.enum([
      'new',
      'assigned',
      'accepted',
      'in_progress',
      'completed_pending_review',
      'under_review',
      'revision_required',
      'approved',
      'rejected',
      'completed',
    ]),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  task.status = parsed.data.status;
  task.updatedAt = new Date().toISOString();
  appendTaskHistory(task, actor, `Status updated to ${parsed.data.status.replace(/_/g, ' ')}`, parsed.data.status);
  await store.saveTask(task);
  res.json({ task });
});

// Reschedule task dueDate (drag-and-drop on calendar) and/or update custom calendar colour.
app.patch('/api/tasks/:id/reschedule', async (req, res) => {
  const actor = req.user!;
  const task = await store.getTask(String(req.params.id));
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.department === 'hr' && !isHrTeamMember(actor) && actor.role !== 'admin') {
    res.status(403).json({ error: 'HR Firewall: Unauthorized.' });
    return;
  }
  const canMove =
    actor.role === 'admin' ||
    actor.role === 'sr_pm' ||
    actor.role === 'hr_manager' ||
    task.assigneeUid === actor.uid ||
    task.assignedByUid === actor.uid ||
    canUserAccessDepartment(actor, task.assigneeDepartmentSlug || '');
  if (!canMove) {
    res.status(403).json({ error: 'You are not allowed to reschedule this task.' });
    return;
  }
  const schema = z.object({
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid date, time, or colour value.' });
    return;
  }
  const nextStart = parsed.data.startDate !== undefined ? parsed.data.startDate : task.startDate ?? null;
  const nextDue = parsed.data.dueDate !== undefined ? parsed.data.dueDate : task.dueDate;
  if (nextStart && nextDue < nextStart) {
    res.status(400).json({ error: 'Deadline Date cannot be earlier than Start Date.' });
    return;
  }
  const prevStart = task.startDate ?? null;
  const prevDate = task.dueDate;
  const prevTime = task.startTime ?? null;
  const prevEndTime = task.endTime ?? null;
  if (parsed.data.startDate !== undefined) task.startDate = parsed.data.startDate;
  if (parsed.data.dueDate !== undefined) task.dueDate = parsed.data.dueDate;
  if (parsed.data.startTime !== undefined) task.startTime = parsed.data.startTime;
  if (parsed.data.endTime !== undefined) task.endTime = parsed.data.endTime;
  if (parsed.data.color !== undefined) task.color = parsed.data.color;
  task.updatedAt = new Date().toISOString();
  if (
    (parsed.data.dueDate && parsed.data.dueDate !== prevDate) ||
    (parsed.data.startDate !== undefined && parsed.data.startDate !== prevStart) ||
    (parsed.data.startTime !== undefined && parsed.data.startTime !== prevTime) ||
    (parsed.data.endTime !== undefined && parsed.data.endTime !== prevEndTime)
  ) {
    const rangeLabel = task.startDate ? `${task.startDate} → ${task.dueDate}` : task.dueDate;
    const timeSuffix = task.startTime ? ` @ ${task.startTime}${task.endTime ? `–${task.endTime}` : ''}` : '';
    appendTaskHistory(task, actor, `Rescheduled on calendar: ${rangeLabel}${timeSuffix}`, task.status);
  }
  await store.saveTask(task);
  res.json({ ok: true, task });
});

// =========================================================================
// PRIVATE PERSONAL CALENDAR NOTES (Strictly isolated per owner; NEVER shown in Department Tasks!)
// =========================================================================
app.get('/api/calendar/notes', async (req, res) => {
  const actor = req.user!;
  const notes = await store.listPersonalNotesForUser(actor.uid);
  res.json({ notes });
});

app.post('/api/calendar/notes', async (req, res) => {
  const actor = req.user!;
  const schema = z.object({
    title: z.string().trim().min(1, 'Title is required.').max(160),
    content: z.string().max(6000).default(''),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid personal note data.' });
    return;
  }
  if (parsed.data.startDate && parsed.data.date < parsed.data.startDate) {
    res.status(400).json({ error: 'Deadline Date cannot be earlier than Start Date.' });
    return;
  }
  const now = new Date().toISOString();
  const note: PersonalCalendarNote = {
    id: `pn_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    ownerUid: actor.uid,
    title: parsed.data.title,
    content: parsed.data.content,
    startDate: parsed.data.startDate ?? null,
    date: parsed.data.date,
    startTime: parsed.data.startTime ?? null,
    endTime: parsed.data.endTime ?? null,
    color: parsed.data.color ?? '#0f766e',
    createdAt: now,
    updatedAt: now,
  };
  await store.savePersonalNote(note);
  res.status(201).json({ note });
});

app.patch('/api/calendar/notes/:id', async (req, res) => {
  const actor = req.user!;
  const note = await store.getPersonalNote(String(req.params.id));
  if (!note) {
    res.status(404).json({ error: 'Personal note not found.' });
    return;
  }
  if (note.ownerUid !== actor.uid) {
    res.status(403).json({ error: 'Private note: Only the owner can edit it.' });
    return;
  }
  const schema = z.object({
    title: z.string().trim().min(1).max(160).optional(),
    content: z.string().max(6000).optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid personal note update.' });
    return;
  }
  const nextStart = parsed.data.startDate !== undefined ? parsed.data.startDate : note.startDate ?? null;
  const nextDate = parsed.data.date !== undefined ? parsed.data.date : note.date;
  if (nextStart && nextDate < nextStart) {
    res.status(400).json({ error: 'Deadline Date cannot be earlier than Start Date.' });
    return;
  }
  if (parsed.data.title !== undefined) note.title = parsed.data.title;
  if (parsed.data.content !== undefined) note.content = parsed.data.content;
  if (parsed.data.startDate !== undefined) note.startDate = parsed.data.startDate;
  if (parsed.data.date !== undefined) note.date = parsed.data.date;
  if (parsed.data.startTime !== undefined) note.startTime = parsed.data.startTime;
  if (parsed.data.endTime !== undefined) note.endTime = parsed.data.endTime;
  if (parsed.data.color !== undefined) note.color = parsed.data.color;
  note.updatedAt = new Date().toISOString();
  await store.savePersonalNote(note);
  res.json({ ok: true, note });
});

app.delete('/api/calendar/notes/:id', async (req, res) => {
  const actor = req.user!;
  const noteId = String(req.params.id);
  const note = await store.getPersonalNote(noteId);
  if (!note) {
    res.status(404).json({ error: 'Personal note not found.' });
    return;
  }
  if (note.ownerUid !== actor.uid) {
    res.status(403).json({ error: 'Private note: Only the owner can delete it.' });
    return;
  }
  await store.deletePersonalNote(noteId);
  res.json({ ok: true, deletedId: noteId });
});

// Opt-in Calendar Sharing & Sync between employees (read-only for viewers; owner retains full control)
app.get('/api/calendar/sharing', async (req, res) => {
  const actor = req.user!;
  const allUsers = await store.listUsers();
  const current = allUsers.find((u) => u.uid === actor.uid);
  const sharedWithUids = Array.isArray(current?.sharedCalendarWithUids)
    ? current!.sharedCalendarWithUids.filter((uid) => uid !== actor.uid)
    : [];
  const availableMembers = allUsers
    .filter((u) => {
      if (!u.active || u.uid === actor.uid || u.role === 'client') return false;
      // Keep Admin strictly hidden from non-Admin listings
      if (actor.role !== 'admin' && u.role === 'admin') return false;
      return true;
    })
    .map((u) => ({
      uid: u.uid,
      displayName: u.displayName,
      role: u.role,
      departmentSlug: resolveUserDepartmentSlug(u),
    }));
  const sharedWithMe = allUsers
    .filter(
      (u) =>
        u.active &&
        u.uid !== actor.uid &&
        Array.isArray(u.sharedCalendarWithUids) &&
        u.sharedCalendarWithUids.includes(actor.uid)
    )
    .map((u) => ({
      uid: u.uid,
      displayName: u.displayName,
      role: u.role,
      departmentSlug: resolveUserDepartmentSlug(u),
    }));
  res.json({ sharedWithUids, sharedWithMe, availableMembers });
});

app.put('/api/calendar/sharing', async (req, res) => {
  const actor = req.user!;
  const schema = z.object({
    sharedWithUids: z.array(z.string().min(1)).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid calendar sharing list.' });
    return;
  }
  const allUsers = await store.listUsers();
  const allowedIds = new Set(
    allUsers
      .filter((u) => u.active && u.uid !== actor.uid && u.role !== 'client' && (actor.role === 'admin' || u.role !== 'admin'))
      .map((u) => u.uid)
  );
  const cleaned = Array.from(new Set(parsed.data.sharedWithUids.filter((uid) => allowedIds.has(uid))));
  await store.updateUser(actor.uid, { sharedCalendarWithUids: cleaned });
  res.json({ ok: true, sharedWithUids: cleaned });
});

app.get('/api/calendar/shared-notes', async (req, res) => {
  const actor = req.user!;
  const allUsers = await store.listUsers();
  const sharers = allUsers.filter(
    (u) =>
      u.active &&
      u.uid !== actor.uid &&
      Array.isArray(u.sharedCalendarWithUids) &&
      u.sharedCalendarWithUids.includes(actor.uid)
  );
  const ownerFilter = typeof req.query.ownerUid === 'string' && req.query.ownerUid.trim() ? req.query.ownerUid.trim() : null;
  const targetSharers = ownerFilter ? sharers.filter((u) => u.uid === ownerFilter) : sharers;
  const noteBatches = await Promise.all(
    targetSharers.map(async (owner) => {
      const notes = await store.listPersonalNotesForUser(owner.uid);
      return notes.map((n) => ({
        ...n,
        ownerName: owner.displayName,
        ownerRole: owner.role,
      }));
    })
  );
  res.json({ sharedNotes: noteBatches.flat() });
});

// Self-service profile preferences (photo, dark/light theme, built-in/custom ringtone)
app.put('/api/me/preferences', async (req, res) => {
  const actor = req.user!;
  const schema = z.object({
    avatarUrl: z.string().max(450000).nullable().optional(),
    themePreference: z.enum(['light', 'dark']).optional(),
    ringtoneId: z.string().max(60).optional(),
    customRingtoneName: z.string().max(120).nullable().optional(),
    customRingtoneDataUrl: z.string().max(2400000).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid preferences payload or file too large.' });
    return;
  }
  if (
    parsed.data.avatarUrl &&
    !/^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(parsed.data.avatarUrl)
  ) {
    res.status(400).json({ error: 'Profile photo must be a PNG, JPG, WebP, or GIF image.' });
    return;
  }
  if (
    parsed.data.customRingtoneDataUrl &&
    !/^data:audio\/(mpeg|mp3|wav|x-wav|ogg|mp4|x-m4a|aac|webm);base64,/.test(parsed.data.customRingtoneDataUrl)
  ) {
    res.status(400).json({ error: 'Ringtone must be an MP3, WAV, OGG, M4A, or AAC audio file.' });
    return;
  }
  const patch: Partial<UserProfile> = {};
  if (parsed.data.avatarUrl !== undefined) patch.avatarUrl = parsed.data.avatarUrl;
  if (parsed.data.themePreference !== undefined) patch.themePreference = parsed.data.themePreference;
  if (parsed.data.ringtoneId !== undefined) patch.ringtoneId = parsed.data.ringtoneId;
  if (parsed.data.customRingtoneName !== undefined) patch.customRingtoneName = parsed.data.customRingtoneName;
  if (parsed.data.customRingtoneDataUrl !== undefined) patch.customRingtoneDataUrl = parsed.data.customRingtoneDataUrl;

  const updated = await store.updateUser(actor.uid, patch);
  res.json({ ok: true, user: sanitizeUser(updated!) });
});

// Delete Task — Admin can delete ANY task; non-Admin users can delete ONLY tasks they personally assigned.
// Removes the task from BOTH the assigner's and the assignee's pages (+ cleans linked notifications).
app.delete('/api/tasks/:id', async (req, res) => {
  const actor = req.user!;
  const taskId = String(req.params.id);
  const task = await store.getTask(taskId);
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.department === 'hr' && !isHrTeamMember(actor) && actor.role !== 'admin') {
    res.status(403).json({ error: 'HR Firewall: Unauthorized.' });
    return;
  }
  if (actor.role !== 'admin' && task.assignedByUid !== actor.uid) {
    res.status(403).json({
      error: 'Only Admin or the person who assigned this task can delete it.',
    });
    return;
  }
  const deleted = await store.deleteTask(taskId);
  if (!deleted) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  await store.addAudit({
    category: 'task',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: task.assigneeUid,
    message: `${actor.displayName} deleted task "${task.title}" (removed for assignee ${ROLE_META[task.assigneeRole].short} too).`,
  });
  res.json({ ok: true, deletedId: taskId });
});

// Delete Workflow / Production Progress / Content / Shoot — Admin, Sr. PM, and Jr. PM only.
app.delete('/api/workflows/:id', async (req, res) => {
  const actor = req.user!;
  if (!['admin', 'sr_pm', 'jr_pm'].includes(actor.role)) {
    res.status(403).json({ error: 'Only Admin, Sr. PM, or Jr. PM can delete production/workflow items.' });
    return;
  }
  const wfId = String(req.params.id);
  const wf = await store.getWorkflow(wfId);
  if (!wf) {
    res.status(404).json({ error: 'Workflow item not found.' });
    return;
  }
  const deleted = await store.deleteWorkflow(wfId);
  if (!deleted) {
    res.status(404).json({ error: 'Workflow item not found.' });
    return;
  }
  await store.addAudit({
    category: 'workflow',
    actorUid: actor.uid,
    actorRole: actor.role,
    message: `${ROLE_META[actor.role].short} ${actor.displayName} deleted production workflow "${wf.clientName}: ${wf.title}".`,
  });
  res.json({ ok: true, deletedId: wfId });
});

// Workflows (Diagram 5 exact pipeline)
app.get('/api/workflows', async (req, res) => {
  const actor = req.user!;
  if (actor.role === 'hr_manager') {
    res.status(403).json({ error: 'HR workspace is independent from client content workflows.' });
    return;
  }
  const all = await store.listWorkflows();
  if (actor.role === 'client') {
    res.json({ workflows: all.filter((w) => w.clientUid === actor.uid) });
    return;
  }
  res.json({ workflows: all });
});

app.post('/api/workflows', async (req, res) => {
  const actor = req.user!;
  if (!hasModuleAccess(actor, 'content_strategy', 2) && actor.role !== 'sr_pm' && actor.role !== 'admin') {
    res.status(403).json({ error: 'Only Sr. DMM, Sr. PM, or Admin can start a new content workflow.' });
    return;
  }
  const schema = z.object({
    title: z.string().min(2).max(160),
    description: z.string().max(5000).optional().default(''),
    clientName: z.string().min(2).max(120).default('Lumina Skincare'),
    contentType: z.enum(['Reel', 'Poster', 'Carousel', 'Promo Video']).default('Reel'),
    platform: z.enum(['Instagram', 'Facebook', 'YouTube']).default('Instagram'),
    strategyNotes: z.string().max(6000).default(''),
    dueDate: z.string().min(4),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid workflow payload.' });
    return;
  }

  const now = new Date().toISOString();
  const wf: WorkflowItem = {
    id: `wf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    title: parsed.data.title,
    clientName: parsed.data.clientName,
    clientUid: 'u_client',
    contentType: parsed.data.contentType,
    platform: parsed.data.platform,
    stage: 'strategy',
    currentOwnerRole: 'sr_dmm',
    revisionCount: 0,
    internalApproved: false,
    clientApproved: false,
    pmPostClientAssigned: false,
    dmmPostClientAssigned: false,
    description: parsed.data.description,
    strategyNotes: parsed.data.strategyNotes,
    assets: [],
    history: [
      {
        id: `evt_${Date.now()}`,
        stage: 'strategy',
        action: 'Workflow initiated at Content Strategy (Sr. DMM)',
        actorUid: actor.uid,
        actorRole: actor.role,
        timestamp: now,
      },
    ],
    dueDate: parsed.data.dueDate,
    createdAt: now,
    updatedAt: now,
  };
  await store.saveWorkflow(wf);
  await store.addAudit({
    category: 'workflow',
    actorUid: actor.uid,
    actorRole: actor.role,
    message: `Created content workflow "${wf.title}".`,
  });
  res.status(201).json({ workflow: wf });
});

// Reschedule workflow/content/shoot dueDate (drag-and-drop on calendar) and/or update custom calendar colour.
app.patch('/api/workflows/:id/reschedule', async (req, res) => {
  const actor = req.user!;
  if (actor.role === 'client' || actor.role === 'hr_manager') {
    res.status(403).json({ error: 'You are not allowed to reschedule content workflow items.' });
    return;
  }
  const wf = await store.getWorkflow(String(req.params.id));
  if (!wf) {
    res.status(404).json({ error: 'Workflow item not found.' });
    return;
  }
  const schema = z.object({
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid date, time, or colour value.' });
    return;
  }
  const prevDate = wf.dueDate;
  const prevTime = wf.startTime ?? null;
  const prevEndTime = wf.endTime ?? null;
  if (parsed.data.dueDate !== undefined) wf.dueDate = parsed.data.dueDate;
  if (parsed.data.startTime !== undefined) wf.startTime = parsed.data.startTime;
  if (parsed.data.endTime !== undefined) wf.endTime = parsed.data.endTime;
  if (parsed.data.color !== undefined) wf.color = parsed.data.color;
  const now = new Date().toISOString();
  wf.updatedAt = now;
  if (
    (parsed.data.dueDate && parsed.data.dueDate !== prevDate) ||
    (parsed.data.startTime !== undefined && parsed.data.startTime !== prevTime) ||
    (parsed.data.endTime !== undefined && parsed.data.endTime !== prevEndTime)
  ) {
    wf.history.push({
      id: `we_${crypto.randomBytes(4).toString('hex')}`,
      stage: wf.stage,
      action: `Rescheduled on calendar: ${wf.dueDate}${wf.startTime ? ` @ ${wf.startTime}${wf.endTime ? `–${wf.endTime}` : ''}` : ''}`,
      actorUid: actor.uid,
      actorRole: actor.role,
      timestamp: now,
    });
  }
  await store.saveWorkflow(wf);
  res.json({ ok: true, workflow: wf });
});

app.post('/api/workflows/:id/action', async (req, res) => {
  const actor = req.user!;
  const wf = await store.getWorkflow(req.params.id);
  if (!wf) {
    res.status(404).json({ error: 'Workflow item not found.' });
    return;
  }

  let verifiedAssignee: UserProfile | null = null;
  if (
    req.body.assigneeUid &&
    (req.body.action === 'dmm_assign_to_jr_dmm' ||
      req.body.action === 'assign_strategy_to_jr_dmm' ||
      req.body.action === 'pm_assign_to_sr_dmm')
  ) {
    const candidate = await store.getUser(String(req.body.assigneeUid));
    if (!candidate || !candidate.active) {
      res.status(400).json({ error: 'Selected junior employee was not found or is inactive.' });
      return;
    }
    if (candidate.role === 'hr_manager' || candidate.role === 'client' || candidate.role === 'admin') {
      res.status(403).json({ error: 'Cannot assign content workflow tasks to HR, Client, or Admin accounts.' });
      return;
    }
    if (candidate.role === 'jr_pm' && actor.role !== 'sr_pm' && actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Sr. Project Manager or Admin can assign tasks to Jr. Project Manager.' });
      return;
    }
    if (actor.role !== 'admin' && actor.role !== 'sr_pm' && actor.role !== 'jr_pm') {
      const actorDept = resolveUserDepartmentSlug(actor);
      const targetDept = resolveUserDepartmentSlug(candidate);
      if (actorDept !== targetDept) {
        res.status(403).json({
          error: `You can only assign tasks within your own department (${actorDept.replace(/_/g, ' ')}). Only Project Manager or Admin can assign cross-department tasks.`,
        });
        return;
      }
    }
    verifiedAssignee = candidate;
  }

  const result = applyWorkflowAction(wf, actor, {
    action: req.body.action as WorkflowActionType,
    comment: req.body.comment,
    scriptText: req.body.scriptText,
    assigneeUid: verifiedAssignee?.uid ?? null,
    assigneeName: verifiedAssignee?.displayName ?? null,
    assigneeRole: verifiedAssignee?.role ?? null,
    creativeLead: req.body.creativeLead,
    creativeJunior: req.body.creativeJunior,
    publishedUrl: req.body.publishedUrl,
    metrics: req.body.metrics,
  });
  if (!result.ok || !result.item) {
    res.status(403).json({ error: result.error || 'Action denied.' });
    return;
  }
  await store.saveWorkflow(result.item);
  await store.addAudit({
    category: 'workflow',
    actorUid: actor.uid,
    actorRole: actor.role,
    message: `${result.item.title}: ${req.body.action} → ${WORKFLOW_STAGE_LABELS[result.item.stage]}${verifiedAssignee ? ` (assigned to ${verifiedAssignee.displayName})` : ''}`,
    targetUid: verifiedAssignee?.uid,
  });

  // Notify new workflow owner when handed off — and BOTH Sr. PM & Jr. PM on direct submit/self-approve!
  const isDirectPmSubmit =
    req.body.action === 'employee_submit_to_pm' || req.body.action === 'employee_self_approve';
  const handedOff = result.item.currentOwnerRole !== wf.currentOwnerRole || Boolean(verifiedAssignee) || isDirectPmSubmit;
  if (handedOff && result.item.stage !== 'reported') {
    const allUsers = await store.listUsers();
    const targetUsers = verifiedAssignee
      ? [verifiedAssignee].filter((u) => u.uid !== actor.uid)
      : isDirectPmSubmit
        ? allUsers.filter(
            (u) => u.active && u.uid !== actor.uid && (u.role === 'sr_pm' || u.role === 'jr_pm')
          )
        : allUsers.filter(
            (u) => u.active && u.uid !== actor.uid && u.role === result.item!.currentOwnerRole
          );
    const lastEvtId = result.item.history[result.item.history.length - 1]?.id || String(Date.now());
    for (const recipient of targetUsers) {
      await createNotificationSafe({
        recipientUid: recipient.uid,
        type: isDirectPmSubmit ? 'task_completed_pending_review' : 'task_assigned',
        title: `Workflow Action: ${result.item.title}`,
        message: `${actor.displayName} (${ROLE_META[actor.role].short}) sent "${result.item.title}" to ${recipient.displayName} (${WORKFLOW_STAGE_LABELS[result.item.stage]}).`,
        departmentSlug: resolveUserDepartmentSlug(recipient),
        assignedByUid: actor.uid,
        assignedByName: actor.displayName,
        completedByUid: actor.uid,
        completedByName: actor.displayName,
        dedupeKey: `wf_${result.item.id}_${lastEvtId}_${recipient.uid}`,
      });
    }
  }

  res.json({ workflow: result.item });
});

app.post('/api/workflows/:id/assets', async (req, res) => {
  const actor = req.user!;
  const wf = await store.getWorkflow(req.params.id);
  if (!wf) {
    res.status(404).json({ error: 'Workflow item not found.' });
    return;
  }
  const schema = z.object({
    kind: z.enum(['raw_footage', 'video_draft', 'poster_draft', 'script_doc', 'final_asset']),
    fileName: z.string().min(1).max(200),
    url: z.string().min(1).max(2000),
    note: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid asset metadata.' });
    return;
  }
  const version = wf.assets.filter((a) => a.kind === parsed.data.kind).length + 1;
  const asset: AssetVersion = {
    id: `ast_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    version,
    kind: parsed.data.kind,
    fileName: parsed.data.fileName,
    url: parsed.data.url,
    uploadedByUid: actor.uid,
    uploadedByRole: actor.role,
    note: parsed.data.note,
    createdAt: new Date().toISOString(),
  };
  wf.assets.push(asset);
  wf.updatedAt = new Date().toISOString();
  await store.saveWorkflow(wf);
  res.status(201).json({ workflow: wf, asset });
});

// Analytics for Recharts
app.get('/api/analytics', async (req, res) => {
  const actor = req.user!;
  const [users, tasks, workflows, audits] = await Promise.all([
    store.listUsers(),
    store.listTasks(),
    store.listWorkflows(),
    store.listAudit(),
  ]);

  const visibleTasks =
    actor.role === 'admin'
      ? tasks
      : actor.role === 'hr_manager'
        ? tasks.filter((t) => t.department === 'hr')
        : tasks.filter((t) => t.department !== 'hr');

  const stageCountsMap = new Map<string, number>();
  for (const w of workflows) {
    const label = WORKFLOW_STAGE_LABELS[w.stage].replace(/^\d+\.\s*/, '');
    stageCountsMap.set(label, (stageCountsMap.get(label) || 0) + 1);
  }
  const workflowByStage = Array.from(stageCountsMap.entries()).map(([name, count]) => ({ name, count }));

  const deptCountsMap = new Map<string, number>();
  for (const t of visibleTasks) {
    deptCountsMap.set(t.department, (deptCountsMap.get(t.department) || 0) + 1);
  }
  const tasksByDepartment = Array.from(deptCountsMap.entries()).map(([department, count]) => ({
    department: department.replace(/_/g, ' '),
    count,
  }));

  const statusMap = new Map<string, number>();
  for (const t of visibleTasks) {
    statusMap.set(t.status, (statusMap.get(t.status) || 0) + 1);
  }
  const tasksByStatus = Array.from(statusMap.entries()).map(([name, value]) => ({
    name: name.replace(/_/g, ' '),
    value,
  }));

  const published = workflows.filter((w) => w.stage === 'published' || w.stage === 'reported');
  const totalReach = published.reduce((s, w) => s + (w.metrics?.reach || 0), 0);
  const totalLeads = published.reduce((s, w) => s + (w.metrics?.leads || 0), 0);
  const totalConversions = published.reduce((s, w) => s + (w.metrics?.conversions || 0), 0);

  res.json({
    kpis: {
      totalEmployees: users.filter((u) => u.role !== 'client').length,
      activeTasks: visibleTasks.filter((t) => t.status !== 'completed').length,
      activeWorkflows: workflows.filter((w) => w.stage !== 'reported').length,
      awaitingClient: workflows.filter((w) => w.stage === 'client_review').length,
      publishedCount: published.length,
      totalReach,
      totalLeads,
      totalConversions,
    },
    workflowByStage,
    tasksByDepartment,
    tasksByStatus,
    recentAudits: actor.role === 'client' ? [] : audits.slice(0, 12),
    modules: ALL_MODULES,
  });
});

// Daily / Weekly / Monthly Employee Work & Attendance Reports
function computeReportDateRange(
  period: EmployeeReportPeriod,
  anchorDate: string
): { startDate: string; endDate: string } {
  const [y, m, d] = anchorDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (period === 'daily') {
    return { startDate: anchorDate, endDate: anchorDate };
  }
  if (period === 'weekly') {
    const dow = dt.getUTCDay() || 7; // Monday=1 .. Sunday=7
    const monday = new Date(dt);
    monday.setUTCDate(dt.getUTCDate() - (dow - 1));
    const sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);
    return {
      startDate: monday.toISOString().slice(0, 10),
      endDate: sunday.toISOString().slice(0, 10),
    };
  }
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));
  return {
    startDate: first.toISOString().slice(0, 10),
    endDate: last.toISOString().slice(0, 10),
  };
}

function isoDatePart(iso?: string | null): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

app.get('/api/reports/employees', async (req, res) => {
  const actor = req.user!;
  if (actor.role === 'client') {
    res.status(403).json({ error: 'Clients cannot access internal employee reports.' });
    return;
  }

  const periodRaw = typeof req.query.period === 'string' ? req.query.period : 'daily';
  const period: EmployeeReportPeriod =
    periodRaw === 'weekly' || periodRaw === 'monthly' ? periodRaw : 'daily';
  const anchorDate =
    typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : todayDateKey();
  const filterDept = typeof req.query.departmentSlug === 'string' ? req.query.departmentSlug.trim() : '';
  const filterUid = typeof req.query.uid === 'string' ? req.query.uid.trim() : '';

  const { startDate, endDate } = computeReportDateRange(period, anchorDate);
  const inRange = (dateStr: string) => Boolean(dateStr) && dateStr >= startDate && dateStr <= endDate;

  const [allUsers, allTasks, allWorkflows, allAttendance, allHrRequests] = await Promise.all([
    store.listUsers(),
    store.listTasks(),
    store.listWorkflows(),
    store.listAllAttendance(),
    store.listHrRequests(),
  ]);

  const internalUsers = allUsers.filter(
    (u) => u.role !== 'client' && (actor.role === 'admin' || u.role !== 'admin')
  );

  let scope: 'all' | 'team' | 'self' = 'self';
  let visibleUsers: UserProfile[];

  if (actor.role === 'admin' || actor.role === 'hr_manager') {
    scope = 'all';
    visibleUsers = internalUsers;
  } else if (actor.role === 'sr_pm' || actor.role === 'jr_pm') {
    scope = 'all';
    // Strict HR firewall: Project Managers see all non-HR employees' working & task reports
    visibleUsers = internalUsers.filter((u) => resolveUserDepartmentSlug(u) !== 'hr');
  } else {
    scope = 'self';
    // All other employees see ONLY their own working & task report
    visibleUsers = internalUsers.filter((u) => u.uid === actor.uid);
  }

  if (filterDept) {
    visibleUsers = visibleUsers.filter((u) => resolveUserDepartmentSlug(u) === filterDept);
  }
  if (filterUid) {
    visibleUsers = visibleUsers.filter((u) => u.uid === filterUid);
  }

  const today = todayDateKey();

  const records: EmployeeReportRow[] = visibleUsers.map((emp) => {
    const empAtt = allAttendance
      .filter((a) => a.uid === emp.uid && inRange(a.date))
      .map((a) => enrichAttendance(a))
      .sort((a, b) => b.date.localeCompare(a.date));

    const daysMarked = empAtt.filter((a) => a.status !== 'not_marked' || a.loggedMinutes > 0).length;
    const fullDays = empAtt.filter((a) => a.dayStatus === 'full_day').length;
    const halfDays = empAtt.filter((a) => a.dayStatus === 'half_day').length;
    const shortDays = empAtt.filter((a) => a.dayStatus === 'short_day').length;
    const inProgressDays = empAtt.filter((a) => a.dayStatus === 'in_progress').length;
    const totalLoggedMinutes = empAtt.reduce((s, a) => s + (a.loggedMinutes || 0), 0);
    const totalBreakMinutes = empAtt.reduce((s, a) => s + (a.breakMinutes || 0), 0);

    const empTasks = allTasks.filter((t) => t.assigneeUid === emp.uid);
    const completedTaskList = empTasks
      .filter(
        (t) =>
          (t.status === 'completed' || t.status === 'approved') &&
          inRange(isoDatePart(t.completedAt || t.updatedAt))
      )
      .sort((a, b) => (b.completedAt || b.updatedAt).localeCompare(a.completedAt || a.updatedAt))
      .map((t) => ({
        id: t.id,
        title: t.title,
        priority: t.priority,
        status: t.status,
        dueDate: t.dueDate,
        createdAt: t.createdAt,
        completedAt: t.completedAt || t.updatedAt,
        updatedAt: t.updatedAt,
      }));
    const pendingTaskList = empTasks
      .filter((t) => !['completed', 'approved', 'rejected'].includes(t.status))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.updatedAt.localeCompare(a.updatedAt))
      .map((t) => ({
        id: t.id,
        title: t.title,
        priority: t.priority,
        status: t.status,
        dueDate: t.dueDate,
        createdAt: t.createdAt,
        completedAt: t.completedAt || null,
        updatedAt: t.updatedAt,
      }));
    const tasksInProgress = empTasks.filter((t) =>
      ['in_progress', 'under_review', 'revision_required'].includes(t.status)
    ).length;
    const tasksAssignedInPeriod = empTasks.filter((t) => inRange(isoDatePart(t.createdAt))).length;
    const tasksOverdue = pendingTaskList.filter((t) => (t.dueDate || '') < today).length;

    const workflowActionList: EmployeeReportRow['workflowActionList'] = [];
    for (const wf of allWorkflows) {
      for (const evt of wf.history) {
        if (evt.actorUid === emp.uid && inRange(isoDatePart(evt.timestamp))) {
          workflowActionList.push({
            workflowId: wf.id,
            workflowTitle: wf.title,
            action: evt.action,
            decision: evt.decision,
            timestamp: evt.timestamp,
          });
        }
      }
    }
    workflowActionList.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

    // Approved leave requests overlapping [startDate, endDate]
    const approvedLeaves = allHrRequests.filter((r) => {
      if (r.uid !== emp.uid || r.type !== 'leave' || r.status !== 'approved') return false;
      const rStart = r.date;
      const rEnd = r.endDate || r.date;
      return rStart <= endDate && rEnd >= startDate;
    }).length;

    return {
      uid: emp.uid,
      displayName: emp.displayName,
      email: emp.email,
      role: emp.role,
      departmentSlug: resolveUserDepartmentSlug(emp),
      daysMarked,
      fullDays,
      halfDays,
      shortDays,
      inProgressDays,
      approvedLeaves,
      totalLoggedMinutes,
      totalBreakMinutes,
      tasksCompleted: completedTaskList.length,
      tasksPending: pendingTaskList.length,
      tasksInProgress,
      tasksAssignedInPeriod,
      tasksOverdue,
      workflowActions: workflowActionList.length,
      completedTaskList,
      pendingTaskList,
      workflowActionList: workflowActionList.slice(0, 30),
      attendanceDays: empAtt.map((a) => ({
        date: a.date,
        status: a.status,
        dayStatus: a.dayStatus || 'absent',
        loggedMinutes: a.loggedMinutes || 0,
        breakMinutes: a.breakMinutes || 0,
        inTime: a.inTime,
        outTime: a.outTime,
      })),
    };
  });

  records.sort(
    (a, b) =>
      b.tasksCompleted - a.tasksCompleted ||
      b.workflowActions - a.workflowActions ||
      b.totalLoggedMinutes - a.totalLoggedMinutes
  );

  const response: EmployeeReportResponse = {
    period,
    anchorDate,
    startDate,
    endDate,
    scope,
    summary: {
      totalEmployees: records.length,
      totalFullDays: records.reduce((s, r) => s + r.fullDays, 0),
      totalHalfDays: records.reduce((s, r) => s + r.halfDays, 0),
      totalShortDays: records.reduce((s, r) => s + r.shortDays, 0),
      totalLoggedMinutes: records.reduce((s, r) => s + r.totalLoggedMinutes, 0),
      totalTasksCompleted: records.reduce((s, r) => s + r.tasksCompleted, 0),
      totalTasksPending: records.reduce((s, r) => s + (r.tasksPending ?? 0), 0),
      totalWorkflowActions: records.reduce((s, r) => s + r.workflowActions, 0),
    },
    records,
  };

  res.json(response);
});

// Attendance Endpoints (matching live AdsVentures Lab IN / BREAK / BREAK END / OUT bar)
// All attendance dates & late-arrival rules strictly use IST (Asia/Kolkata).
const todayDateKey = () => todayIstDateKey();

function enrichAttendance(rec: AttendanceRecord): AttendanceRecord {
  const nowMs = Date.now();
  const today = todayDateKey();
  const isToday = rec.date === today;
  const breakMinutes = calcAttendanceBreakMinutes(rec.punches, nowMs, isToday);
  const loggedMinutes = calcAttendanceLoggedMinutes({
    inTime: rec.inTime,
    outTime: rec.outTime,
    punches: rec.punches,
    date: rec.date,
    status: rec.status,
    editedByName: rec.editedByName,
    manualLoggedOverride: rec.manualLoggedOverride,
    loggedMinutes: rec.loggedMinutes,
    nowMs,
    todayKey: today,
  });
  const dayStatus = calcAttendanceDayStatus(loggedMinutes, rec.status);
  return {
    ...rec,
    breakMinutes,
    loggedMinutes,
    dayStatus,
  };
}

function enrichRecordsWithLateRules(
  records: AttendanceRecord[],
  targetMonth: string
): {
  enrichedByDate: Map<string, AttendanceRecord>;
  summary: LateArrivalMonthSummary;
} {
  const baseEnriched = records.map((r) => enrichAttendance(r));
  return evaluateEmployeeMonthLateRules(baseEnriched, targetMonth);
}

function buildHolidayMap(holidays: CompanyHolidayRecord[]): Map<string, CompanyHolidayRecord> {
  const map = new Map<string, CompanyHolidayRecord>();
  for (const h of holidays) {
    if (h?.date) map.set(h.date, h);
  }
  return map;
}

/**
 * Company Rule:
 * - Every Sunday is a paid Full Day off (NO IN/OUT needed).
 *   If an employee DOES mark IN on a Sunday, it counts as Overtime!
 * - Every HR/Admin-declared Holiday is also an automatic paid Full Day off (NO IN/OUT needed).
 */
function applySundayAndHolidayRule(
  rec: AttendanceRecord,
  holidayMap: Map<string, CompanyHolidayRecord>
): AttendanceRecord {
  const isSun = isSundayDateKey(rec.date);
  const hol = holidayMap.get(rec.date) || null;
  if (!isSun && !hol) return rec;
  const didPunchIn =
    rec.status !== 'not_marked' ||
    Boolean(rec.inTime) ||
    (rec.loggedMinutes || 0) > 0 ||
    (rec.punches && rec.punches.length > 0);
  return {
    ...rec,
    dayStatus: 'full_day',
    isSunday: isSun,
    isHoliday: Boolean(hol),
    holidayName: hol?.name || null,
    isSundayOvertime: isSun && didPunchIn,
    overtimeMinutes: isSun && didPunchIn ? Math.max(0, rec.loggedMinutes || 0) : 0,
    isLate: false,
    arrivalStatus: 'none',
  };
}

app.get('/api/attendance/me', async (req, res) => {
  const actor = req.user!;
  const today = todayDateKey();
  const currentMonth = today.slice(0, 7);
  const [todayRec, history, allHolidays] = await Promise.all([
    store.getAttendance(actor.uid, today),
    store.listAttendanceForUser(actor.uid),
    store.listHolidays(),
  ]);
  const holidayMap = buildHolidayMap(allHolidays);

  const months = Array.from(new Set([currentMonth, ...history.map((h) => h.date.slice(0, 7))]));
  const lateByDate = new Map<string, AttendanceRecord>();
  let currentLateSummary: LateArrivalMonthSummary = evaluateEmployeeMonthLateRules([], currentMonth).summary;
  for (const m of months) {
    const evalRes = enrichRecordsWithLateRules(history, m);
    if (m === currentMonth) currentLateSummary = evalRes.summary;
    evalRes.enrichedByDate.forEach((val, key) => lateByDate.set(key, val));
  }

  const currentBase: AttendanceRecord = enrichAttendance(
    todayRec || {
      id: `${actor.uid}_${today}`,
      uid: actor.uid,
      displayName: actor.displayName,
      role: actor.role,
      department: actor.department,
      date: today,
      status: 'not_marked',
      inTime: null,
      outTime: null,
      breakMinutes: 0,
      loggedMinutes: 0,
      dayStatus: 'absent',
      punches: [],
      updatedAt: new Date().toISOString(),
    }
  );
  const current = applySundayAndHolidayRule(lateByDate.get(today) || currentBase, holidayMap);
  const enrichedHistory = history
    .map((h) => applySundayAndHolidayRule(lateByDate.get(h.date) || enrichAttendance(h), holidayMap))
    .sort((a, b) => b.date.localeCompare(a.date));

  res.json({ today: current, history: enrichedHistory, lateSummary: currentLateSummary, holidays: allHolidays });
});

app.post('/api/attendance/punch', async (req, res) => {
  const actor = req.user!;
  const schema = z.object({ action: z.enum(['in', 'break', 'break_end', 'out']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid attendance action.' });
    return;
  }
  const action = parsed.data.action as AttendanceAction;
  const today = todayDateKey();
  const currentMonth = today.slice(0, 7);
  const now = new Date().toISOString();
  const [existing, userHistory] = await Promise.all([
    store.getAttendance(actor.uid, today),
    store.listAttendanceForUser(actor.uid),
  ]);
  const rec: AttendanceRecord = existing || {
    id: `${actor.uid}_${today}`,
    uid: actor.uid,
    displayName: actor.displayName,
    role: actor.role,
    department: actor.department,
    date: today,
    status: 'not_marked',
    inTime: null,
    outTime: null,
    breakMinutes: 0,
    loggedMinutes: 0,
    dayStatus: 'absent',
    punches: [],
    updatedAt: now,
  };

  if (action === 'in') {
    rec.status = 'in';
    // Keep the FIRST IN timestamp of the day (prevents duplicate late-grace consumption)
    if (!rec.inTime) rec.inTime = now;
    rec.outTime = null;
  } else if (action === 'break') {
    if (rec.status !== 'in') {
      res.status(400).json({ error: 'Press IN before starting a break.' });
      return;
    }
    rec.status = 'on_break';
    await pauseAllRunningTimersForUser(actor, 'break', now);
  } else if (action === 'break_end') {
    if (rec.status !== 'on_break') {
      res.status(400).json({ error: 'No active break to end.' });
      return;
    }
    rec.status = 'in';
  } else if (action === 'out') {
    if (rec.status === 'not_marked') {
      res.status(400).json({ error: 'Mark IN before marking OUT.' });
      return;
    }
    rec.status = 'out';
    rec.outTime = now;
    await pauseAllRunningTimersForUser(actor, 'out', now);
  }

  rec.manualLoggedOverride = false;
  rec.punches.push({ action, timestamp: now });
  rec.updatedAt = now;

  // Apply backend IST late-arrival & monthly 3-day grace rule before saving
  const merged = userHistory.filter((h) => h.date !== today).concat(rec);
  const { enrichedByDate, summary: lateSummary } = enrichRecordsWithLateRules(merged, currentMonth);
  const enriched = enrichedByDate.get(today) || enrichAttendance(rec);
  await store.saveAttendance(enriched);
  res.json({ today: enriched, lateSummary });
});

function canViewAttendanceSheet(actor: UserProfile): boolean {
  return (
    actor.role === 'admin' ||
    actor.role === 'hr_manager' ||
    actor.role === 'sr_pm' ||
    actor.role === 'jr_pm'
  );
}

app.get('/api/attendance/overview', async (req, res) => {
  const actor = req.user!;
  if (!canViewAttendanceSheet(actor)) {
    res.status(403).json({
      error: 'STRICT HR FIREWALL (403): Attendance Sheet is restricted to HR Manager, Project Managers (read-only), and Admin.',
    });
    return;
  }
  const isPmReadOnly = actor.role === 'sr_pm' || actor.role === 'jr_pm';
  const date =
    typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : todayDateKey();

  const targetYm = date.slice(0, 7);
  const [users, allHrRequests, allAttendance, allHolidays] = await Promise.all([
    store.listUsers(),
    store.listHrRequests(),
    store.listAllAttendance(),
    store.listHolidays(),
  ]);
  const holidayMap = buildHolidayMap(allHolidays);

  const leaveSummaries: Record<string, EmployeeLeaveMonthSummary> = {};
  const lateSummaries: Record<string, LateArrivalMonthSummary> = {};
  const sheet: AttendanceRecord[] = [];

  for (const u of users) {
    if (u.role === 'client') continue;
    if (actor.role !== 'admin' && u.role === 'admin') continue;
    if (isPmReadOnly && isHrTeamMember(u)) continue;
    const empAll = allAttendance.filter((a) => a.uid === u.uid);
    const { enrichedByDate, summary: lateSum } = enrichRecordsWithLateRules(empAll, targetYm);
    lateSummaries[u.uid] = lateSum;
    const leaveSum = computeEmployeeLeaveMonth(u, targetYm, allHrRequests, allAttendance, allHolidays).summary;
    leaveSummaries[u.uid] = { ...leaveSum, lateSummary: lateSum };

    const rec = enrichedByDate.get(date);
    if (rec) {
      sheet.push(applySundayAndHolidayRule(rec, holidayMap));
    } else {
      sheet.push(
        applySundayAndHolidayRule(
          enrichAttendance({
            id: `${u.uid}_${date}`,
            uid: u.uid,
            displayName: u.displayName,
            role: u.role,
            department: u.department,
            date,
            status: 'not_marked',
            inTime: null,
            outTime: null,
            breakMinutes: 0,
            loggedMinutes: 0,
            dayStatus: 'absent',
            punches: [],
            note: null,
            editedByName: null,
            updatedAt: new Date().toISOString(),
          }),
          holidayMap
        )
      );
    }
  }

  res.json({ date, month: targetYm, records: sheet, leaveSummaries, lateSummaries, holiday: holidayMap.get(date) || null, holidays: allHolidays });
});

// =========================================================================
// PAID LEAVE ACCRUAL & CARRY-FORWARD ENGINE (Financial Year: 1 April – 31 March)
// Company Rule:
//   - Regular employees earn +1 Paid Leave every month.
//   - Probation employees earn 0 Paid Leave per month (all leaves are unpaid).
//   - Unused Paid Leave carries forward ONLY within 1 April – 31 March.
//   - On 1 April every year, carried-forward total resets to 0 and starts fresh from +1.
// =========================================================================
function daysInMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

function addMonthsYm(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function listMonthsInclusive(startYm: string, endYm: string): string[] {
  const out: string[] = [];
  if (!/^\d{4}-\d{2}$/.test(startYm) || !/^\d{4}-\d{2}$/.test(endYm) || startYm > endYm) {
    return [endYm];
  }
  let cur = startYm;
  let guard = 0;
  while (cur <= endYm && guard < 36) {
    out.push(cur);
    cur = addMonthsYm(cur, 1);
    guard += 1;
  }
  if (out[out.length - 1] !== endYm) out.push(endYm);
  return out;
}

function approvedLeaveMapForMonth(
  uid: string,
  ym: string,
  allHrRequests: HrRequestRecord[]
): Map<string, string> {
  const map = new Map<string, string>();
  for (const r of allHrRequests) {
    if (r.uid !== uid || r.type !== 'leave' || r.status !== 'approved') continue;
    const startStr = r.date;
    const endStr = r.endDate && r.endDate >= r.date ? r.endDate : r.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startStr) || !/^\d{4}-\d{2}-\d{2}$/.test(endStr)) continue;
    const cur = new Date(`${startStr}T00:00:00`);
    const end = new Date(`${endStr}T00:00:00`);
    let guard = 0;
    while (cur <= end && guard < 120) {
      const key = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
      if (key.startsWith(`${ym}-`)) {
        map.set(key, r.subType || 'Leave');
      }
      cur.setDate(cur.getDate() + 1);
      guard += 1;
    }
  }
  return map;
}

function computeEmployeeLeaveMonth(
  emp: UserProfile,
  targetMonth: string,
  allHrRequests: HrRequestRecord[],
  allAttendance: AttendanceRecord[],
  allHolidays: CompanyHolidayRecord[] = []
): {
  summary: EmployeeLeaveMonthSummary;
  monthHistory: EmployeeMonthlyRecordResponse['monthHistory'];
  approvedDayMap: Map<string, string>;
} {
  const joinIso = (emp.dateOfJoining || emp.createdAt || `${targetMonth}-01`).slice(0, 10);
  const joinYm = joinIso.slice(0, 7);
  const [ty, tm] = targetMonth.split('-').map(Number);
  const fyStartYear = tm >= 4 ? ty : ty - 1;
  const fyStartYm = `${fyStartYear}-04`;
  let startYm = /^\d{4}-\d{2}$/.test(joinYm) && joinYm > fyStartYm ? joinYm : fyStartYm;
  if (startYm > targetMonth) startYm = targetMonth;

  const isProbation = Boolean(emp.isProbation);
  const months = listMonthsInclusive(startYm, targetMonth);
  let carryIn = 0;
  const monthHistory: EmployeeMonthlyRecordResponse['monthHistory'] = [];
  let targetApprovedMap = new Map<string, string>();

  let targetManualOverride = false;

  for (const m of months) {
    // Annual Financial Year Reset (1 April – 31 March):
    // Carry-forward total resets to 0 every 1 April, then starts fresh from +1.
    if (m.endsWith('-04')) {
      carryIn = 0;
    }
    const earned = isProbation ? 0 : 1;
    const available = carryIn + earned;
    const dayMap = approvedLeaveMapForMonth(emp.uid, m, allHrRequests);
    if (m === targetMonth) targetApprovedMap = dayMap;
    const leavesTaken = dayMap.size;
    const paidUsed = Math.min(available, leavesTaken);
    const unpaid = Math.max(0, leavesTaken - paidUsed);
    const rawOverride = emp.manualPaidLeaveOverrides?.[m];
    const hasOverride = typeof rawOverride === 'number' && Number.isFinite(rawOverride) && rawOverride >= 0;
    const closingBalance = hasOverride ? Math.max(0, rawOverride) : Math.max(0, available - paidUsed);
    if (m === targetMonth) targetManualOverride = hasOverride;
    monthHistory.push({
      month: m,
      carryIn,
      earned,
      leavesTaken,
      paidUsed,
      unpaid,
      closingBalance,
    });
    carryIn = closingBalance;
  }

  const last = monthHistory[monthHistory.length - 1] || {
    month: targetMonth,
    carryIn: 0,
    earned: isProbation ? 0 : 1,
    leavesTaken: 0,
    paidUsed: 0,
    unpaid: 0,
    closingBalance: isProbation ? 0 : 1,
  };

  const totalWorkingDays = daysInMonth(targetMonth);
  const holidayMap = buildHolidayMap(allHolidays);
  const empMonthByDate = new Map<string, AttendanceRecord>();
  for (const a of allAttendance) {
    if (a.uid === emp.uid && a.date.startsWith(`${targetMonth}-`)) {
      empMonthByDate.set(a.date, applySundayAndHolidayRule(enrichAttendance(a), holidayMap));
    }
  }

  let fullDays = 0;
  let halfDays = 0;
  let shortDays = 0;
  let attendedWorkingDays = 0;
  let sundayCount = 0;
  let holidayCount = 0;
  let sundayOvertimeDays = 0;
  let overtimeMinutes = 0;

  for (let d = 1; d <= totalWorkingDays; d += 1) {
    const dateKey = `${targetMonth}-${String(d).padStart(2, '0')}`;
    const isSun = isSundayDateKey(dateKey);
    const isHol = holidayMap.has(dateKey);
    const rec = empMonthByDate.get(dateKey);

    if (isSun || isHol) {
      // Only auto-credit Full Day on/after employee's joining date
      if (dateKey >= joinIso) {
        fullDays += 1;
        attendedWorkingDays += 1;
        if (isSun) sundayCount += 1;
        if (isHol && !isSun) holidayCount += 1;
      }
      // Sunday punch-IN counts as Overtime!
      if (isSun && rec?.isSundayOvertime) {
        sundayOvertimeDays += 1;
        overtimeMinutes += rec.overtimeMinutes || rec.loggedMinutes || 0;
      }
      continue;
    }

    if (!rec) continue;
    if (rec.dayStatus === 'full_day' || rec.dayStatus === 'in_progress') {
      fullDays += 1;
      attendedWorkingDays += 1;
    } else if (rec.dayStatus === 'half_day') {
      halfDays += 1;
      attendedWorkingDays += 0.5;
    } else if (rec.dayStatus === 'short_day') {
      shortDays += 1;
    }
  }

  const summary: EmployeeLeaveMonthSummary = {
    uid: emp.uid,
    displayName: emp.displayName,
    email: emp.email,
    role: emp.role,
    designation: emp.designation,
    departmentSlug: resolveUserDepartmentSlug(emp),
    dateOfJoining: joinIso,
    isProbation,
    month: targetMonth,
    totalWorkingDays,
    attendedWorkingDays,
    fullDays,
    halfDays,
    shortDays,
    carryForwardIn: last.carryIn,
    earnedThisMonth: last.earned,
    availablePaidLeave: last.carryIn + last.earned,
    leavesTakenThisMonth: last.leavesTaken,
    paidLeaveUsed: last.paidUsed,
    unpaidLeaveDays: last.unpaid,
    paidLeaveRemaining: last.closingBalance,
    manualPaidLeaveOverride: targetManualOverride,
    sundayCount,
    holidayCount,
    sundayOvertimeDays,
    overtimeMinutes,
  };

  return { summary, monthHistory, approvedDayMap: targetApprovedMap };
}

// HR / Admin: manually add, edit, or reset Paid Leave Left balance for an employee & month
app.put('/api/attendance/employee/:uid/paid-leave', async (req, res) => {
  const actor = req.user!;
  if (!isHrApprover(actor)) {
    res.status(403).json({ error: 'Only HR Department or Admin can edit Paid Leave Left balance.' });
    return;
  }
  const targetUid = String(req.params.uid);
  const target = await store.getUser(targetUid);
  if (!target) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  if (target.role === 'admin' && actor.role !== 'admin') {
    res.status(403).json({ error: 'HR Firewall: Unauthorized.' });
    return;
  }

  const schema = z.object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    paidLeaveLeft: z.number().finite().min(0).max(365).nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid month (YYYY-MM) and Paid Leave Left value (0–365 or null to reset).' });
    return;
  }

  const nextOverrides: Record<string, number> = { ...(target.manualPaidLeaveOverrides || {}) };
  if (parsed.data.paidLeaveLeft === null) {
    delete nextOverrides[parsed.data.month];
  } else {
    nextOverrides[parsed.data.month] = Math.round(parsed.data.paidLeaveLeft * 10) / 10;
  }

  const updated = await store.updateUser(target.uid, { manualPaidLeaveOverrides: nextOverrides });
  const [allHrRequests, allAttendance, allHolidays] = await Promise.all([
    store.listHrRequests(),
    store.listAllAttendance(),
    store.listHolidays(),
  ]);
  const computed = computeEmployeeLeaveMonth(updated || { ...target, manualPaidLeaveOverrides: nextOverrides }, parsed.data.month, allHrRequests, allAttendance, allHolidays);

  await store.addAudit({
    category: 'permission',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: target.uid,
    message:
      parsed.data.paidLeaveLeft === null
        ? `${actor.displayName} reset Paid Leave Left for ${target.displayName} (${parsed.data.month}) back to auto calculation (${computed.summary.paidLeaveRemaining}).`
        : `${actor.displayName} manually set Paid Leave Left for ${target.displayName} (${parsed.data.month}) to ${nextOverrides[parsed.data.month]}.`,
  });

  res.json({
    ok: true,
    summary: computed.summary,
    monthHistory: computed.monthHistory,
  });
});

// Monthly employee-wise attendance & paid leave carry-forward sheet (HR / Admin edit, Sr./Jr. PM read-only)
app.get('/api/attendance/monthly', async (req, res) => {
  const actor = req.user!;
  if (!canViewAttendanceSheet(actor)) {
    res.status(403).json({ error: 'Only HR Department, Project Managers (read-only), or Admin can view the monthly attendance & leave balance sheet.' });
    return;
  }
  const isPmReadOnly = actor.role === 'sr_pm' || actor.role === 'jr_pm';
  const month =
    typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : todayDateKey().slice(0, 7);

  const [users, allHrRequests, allAttendance, allHolidays] = await Promise.all([
    store.listUsers(),
    store.listHrRequests(),
    store.listAllAttendance(),
    store.listHolidays(),
  ]);

  const summaries = users
    .filter((u) => {
      if (u.role === 'client') return false;
      if (actor.role !== 'admin' && u.role === 'admin') return false;
      if (isPmReadOnly && isHrTeamMember(u)) return false;
      return true;
    })
    .map((u) => {
      const leaveSum = computeEmployeeLeaveMonth(u, month, allHrRequests, allAttendance, allHolidays).summary;
      const empAll = allAttendance.filter((a) => a.uid === u.uid);
      const { summary: lateSummary } = enrichRecordsWithLateRules(empAll, month);
      return { ...leaveSum, lateSummary };
    });

  res.json({ month, summaries, holidays: allHolidays });
});

// Lightweight single-employee monthly summary (auto-fetched by Payroll Slip Generator!)
app.get('/api/attendance/summary', async (req, res) => {
  const actor = req.user!;
  const uid = typeof req.query.uid === 'string' ? req.query.uid : actor.uid;
  const month =
    typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : todayDateKey().slice(0, 7);

  if (uid !== actor.uid && !isHrApprover(actor)) {
    res.status(403).json({ error: 'Unauthorized to view another employee\'s attendance summary.' });
    return;
  }
  const target = await store.getUser(uid);
  if (!target) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  const [allHrRequests, allAttendance, allHolidays] = await Promise.all([
    store.listHrRequests(),
    store.listAllAttendance(),
    store.listHolidays(),
  ]);
  const computed = computeEmployeeLeaveMonth(target, month, allHrRequests, allAttendance, allHolidays);
  res.json({ summary: computed.summary, monthHistory: computed.monthHistory });
});

// Full employee-wise monthly day-by-day record (HR / Admin OR employee viewing self)
app.get('/api/attendance/employee/:uid', async (req, res) => {
  const actor = req.user!;
  const uid = String(req.params.uid);
  const month =
    typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : todayDateKey().slice(0, 7);

  if (uid !== actor.uid && !canViewAttendanceSheet(actor)) {
    res.status(403).json({ error: 'Unauthorized to view another employee\'s attendance record.' });
    return;
  }
  const target = await store.getUser(uid);
  if (!target) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  if (actor.role !== 'admin' && target.role === 'admin') {
    res.status(403).json({ error: 'Unauthorized.' });
    return;
  }
  if ((actor.role === 'sr_pm' || actor.role === 'jr_pm') && isHrTeamMember(target)) {
    res.status(403).json({ error: 'STRICT HR FIREWALL (403): Project Managers cannot view HR employee records.' });
    return;
  }

  const [allHrRequests, allAttendance, allHolidays] = await Promise.all([
    store.listHrRequests(),
    store.listAllAttendance(),
    store.listHolidays(),
  ]);
  const holidayMap = buildHolidayMap(allHolidays);
  const { summary, monthHistory, approvedDayMap } = computeEmployeeLeaveMonth(
    target,
    month,
    allHrRequests,
    allAttendance,
    allHolidays
  );
  const empAll = allAttendance.filter((a) => a.uid === uid);
  const { enrichedByDate: byDate, summary: lateSummary } = enrichRecordsWithLateRules(empAll, month);
  summary.lateSummary = lateSummary;

  const totalDays = daysInMonth(month);
  const days: EmployeeMonthlyRecordResponse['days'] = [];
  for (let d = 1; d <= totalDays; d += 1) {
    const dateKey = `${month}-${String(d).padStart(2, '0')}`;
    const existing = byDate.get(dateKey);
    const leaveType = approvedDayMap.get(dateKey) || null;
    const base: AttendanceRecord = applySundayAndHolidayRule(
      existing || enrichAttendance({
        id: `${uid}_${dateKey}`,
        uid,
        displayName: target.displayName,
        role: target.role,
        department: target.department,
        date: dateKey,
        status: 'not_marked',
        inTime: null,
        outTime: null,
        breakMinutes: 0,
        loggedMinutes: 0,
        dayStatus: 'absent',
        punches: [],
        note: null,
        editedByName: null,
        updatedAt: new Date().toISOString(),
      }),
      holidayMap
    );
    days.push({ ...base, isOnApprovedLeave: Boolean(leaveType), leaveType });
  }

  const payload: EmployeeMonthlyRecordResponse = { summary, days, monthHistory };
  res.json(payload);
});

// HR / Admin toggles Probation status (0 paid leave/mo) & optional Date of Joining
app.put('/api/attendance/probation/:uid', async (req, res) => {
  const actor = req.user!;
  if (!isHrApprover(actor)) {
    res.status(403).json({ error: 'Only HR Department or Admin can update employee probation status.' });
    return;
  }
  const target = await store.getUser(String(req.params.uid));
  if (!target) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  if (target.role === 'admin' && actor.role !== 'admin') {
    res.status(403).json({ error: 'Only Admin can modify Admin account settings.' });
    return;
  }
  const schema = z.object({
    isProbation: z.boolean(),
    dateOfJoining: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid probation update payload.' });
    return;
  }
  const patch: Partial<UserProfile> = { isProbation: parsed.data.isProbation };
  if (parsed.data.dateOfJoining) patch.dateOfJoining = parsed.data.dateOfJoining;
  const updated = await store.updateUser(target.uid, patch);
  await store.addAudit({
    category: 'security',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: target.uid,
    message: `Set probation=${parsed.data.isProbation} for ${target.displayName}.`,
  });
  res.json({ user: updated ? sanitizeUser(updated) : null });
});

app.put('/api/attendance/:uid/:date', async (req, res) => {
  const actor = req.user!;
  if (actor.role !== 'admin' && actor.role !== 'hr_manager') {
    await store.addAudit({
      category: 'security',
      actorUid: actor.uid,
      actorRole: actor.role,
      message: `ATTENDANCE EDIT BLOCKED (403): ${actor.displayName} attempted to edit attendance.`,
    });
    res.status(403).json({
      error: 'Only HR Manager or Admin can edit employee attendance records.',
    });
    return;
  }
  const uid = String(req.params.uid);
  const date = String(req.params.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    res.status(400).json({ error: 'Invalid date format (expected YYYY-MM-DD).' });
    return;
  }
  const target = await store.getUser(uid);
  if (!target) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  const schema = z.object({
    status: z.enum(['not_marked', 'in', 'on_break', 'out']),
    inTime: z.string().nullable().optional(),
    outTime: z.string().nullable().optional(),
    loggedMinutes: z.number().int().min(0).max(1440).optional(),
    autoCalc: z.boolean().optional(),
    note: z.string().max(400).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid attendance edit payload.' });
    return;
  }

  const existing = await store.getAttendance(uid, date);
  const now = new Date().toISOString();
  const next: AttendanceRecord = existing || {
    id: `${uid}_${date}`,
    uid,
    displayName: target.displayName,
    role: target.role,
    department: target.department,
    date,
    status: parsed.data.status,
    inTime: null,
    outTime: null,
    breakMinutes: 0,
    loggedMinutes: 0,
    dayStatus: 'absent',
    punches: [],
    updatedAt: now,
  };

  next.status = parsed.data.status;
  if (parsed.data.inTime !== undefined) next.inTime = parsed.data.inTime;
  if (parsed.data.outTime !== undefined) next.outTime = parsed.data.outTime;

  // Guard: OUT time only applies when Status is 'out'. Never compute Full Day/Half Day from OUT while still IN/On Break/Not Marked!
  if (next.status === 'not_marked') {
    if (parsed.data.autoCalc !== false) {
      next.inTime = null;
      next.outTime = null;
      next.loggedMinutes = 0;
      next.manualLoggedOverride = false;
    }
  } else if (next.status === 'in' || next.status === 'on_break') {
    next.outTime = null;
  }

  if (next.status === 'out' && next.inTime && next.outTime) {
    const inMs = new Date(next.inTime).getTime();
    const outMs = new Date(next.outTime).getTime();
    if (Number.isNaN(inMs) || Number.isNaN(outMs)) {
      res.status(400).json({ error: 'Invalid IN or OUT timestamp.' });
      return;
    }
    if (outMs < inMs) {
      res.status(400).json({ error: 'OUT time cannot be earlier than IN time.' });
      return;
    }
  }

  // Automatic vs manual logged-time mode:
  // If autoCalc is explicitly true OR loggedMinutes is omitted -> auto-calculate!
  if (next.status === 'out' && (parsed.data.autoCalc === true || (parsed.data.loggedMinutes === undefined && next.inTime && next.outTime))) {
    next.manualLoggedOverride = false;
  } else if (parsed.data.loggedMinutes !== undefined && next.status !== 'not_marked') {
    next.loggedMinutes = parsed.data.loggedMinutes;
    next.manualLoggedOverride = true;
  } else if (parsed.data.autoCalc === true) {
    next.manualLoggedOverride = false;
  }

  if (parsed.data.note !== undefined) next.note = parsed.data.note;
  next.editedByName = actor.displayName;
  next.updatedAt = now;

  const enriched = enrichAttendance(next);
  await store.saveAttendance(enriched);
  await store.addAudit({
    category: 'security',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: uid,
    message: `${actor.displayName} edited attendance for ${target.displayName} (${date}) → ${enriched.status.toUpperCase()} · ${enriched.loggedMinutes}m (${enriched.dayStatus}).`,
  });
  res.json({ record: enriched });
});

// Clients & Client History Endpoints
app.get('/api/clients', async (req, res) => {
  if (req.user!.role === 'hr_manager') {
    res.status(403).json({ error: 'HR workspace is isolated from client records.' });
    return;
  }
  const clients = await store.listClients();
  res.json({ clients });
});

const clientPhoneSchema = z
  .string()
  .max(40)
  .refine(
    (val) => {
      const t = val.trim();
      if (!t) return true;
      // Optional country code (+1 to +9999) followed by space and EXACTLY 10 digits (or plain 10 digits)
      const normalized = t.replace(/[\s-]+/g, ' ').trim();
      return /^(?:\+\d{1,4}\s+)?\d{10}$/.test(normalized.replace(/(?<=\d)\s+(?=\d)/g, (m, offset, str) => {
        // Keep space right after country code, strip spaces inside the 10-digit subscriber number
        return str.slice(0, offset).includes('+') && !str.slice(0, offset).includes(' ') ? ' ' : '';
      }));
    },
    { message: 'Phone number must be exactly 10 digits after the country code.' }
  );

app.post('/api/clients', async (req, res) => {
  if (!['admin', 'sr_pm', 'sr_dmm'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Only Admin, Sr. PM, or Sr. DMM can add clients.' });
    return;
  }
  const schema = z.object({
    name: z.string().min(2).max(120),
    city: z.string().max(80).default('Surat'),
    pointOfContact: z.string().max(120).default('Primary Contact'),
    phone: clientPhoneSchema.optional().default(''),
    email: z.string().max(140).optional().default(''),
    industry: z.string().max(100).optional().default(''),
    website: z.string().max(240).optional().default(''),
    socialHandle: z.string().max(120).optional().default(''),
    address: z.string().max(300).optional().default(''),
    monthlyPackage: z.string().max(80).optional().default(''),
    notes: z.string().max(1000).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || 'Invalid client payload.';
    res.status(400).json({ error: firstIssue });
    return;
  }
  const client: ClientRecord = {
    id: `c_${Date.now()}`,
    name: parsed.data.name.trim(),
    city: parsed.data.city.trim(),
    pointOfContact: parsed.data.pointOfContact.trim(),
    phone: parsed.data.phone.trim(),
    email: parsed.data.email.trim(),
    industry: parsed.data.industry.trim(),
    website: parsed.data.website.trim(),
    socialHandle: parsed.data.socialHandle.trim(),
    address: parsed.data.address.trim(),
    monthlyPackage: parsed.data.monthlyPackage.trim(),
    notes: parsed.data.notes.trim(),
    status: 'Active',
    cycleCount: 0,
    taskCount: 0,
    createdAt: new Date().toISOString(),
  };
  await store.saveClient(client);
  await store.addAudit({
    category: 'task',
    actorUid: req.user!.uid,
    actorRole: req.user!.role,
    message: `Added client "${client.name}" (${client.city}).`,
  });
  res.status(201).json({ client });
});

app.put('/api/clients/:id', async (req, res) => {
  if (!['admin', 'sr_pm', 'sr_dmm'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Only Admin, Sr. PM, or Sr. DMM can edit clients.' });
    return;
  }
  const id = String(req.params.id);
  const all = await store.listClients();
  const target = all.find((c) => c.id === id);
  if (!target) {
    res.status(404).json({ error: 'Client not found.' });
    return;
  }
  const schema = z.object({
    name: z.string().min(2).max(120).optional(),
    city: z.string().max(80).optional(),
    pointOfContact: z.string().max(120).optional(),
    phone: clientPhoneSchema.optional(),
    email: z.string().max(140).optional(),
    industry: z.string().max(100).optional(),
    website: z.string().max(240).optional(),
    socialHandle: z.string().max(120).optional(),
    address: z.string().max(300).optional(),
    monthlyPackage: z.string().max(80).optional(),
    notes: z.string().max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || 'Invalid client update payload.';
    res.status(400).json({ error: firstIssue });
    return;
  }
  if (parsed.data.name !== undefined) target.name = parsed.data.name.trim();
  if (parsed.data.city !== undefined) target.city = parsed.data.city.trim();
  if (parsed.data.pointOfContact !== undefined) target.pointOfContact = parsed.data.pointOfContact.trim();
  if (parsed.data.phone !== undefined) target.phone = parsed.data.phone.trim();
  if (parsed.data.email !== undefined) target.email = parsed.data.email.trim();
  if (parsed.data.industry !== undefined) target.industry = parsed.data.industry.trim();
  if (parsed.data.website !== undefined) target.website = parsed.data.website.trim();
  if (parsed.data.socialHandle !== undefined) target.socialHandle = parsed.data.socialHandle.trim();
  if (parsed.data.address !== undefined) target.address = parsed.data.address.trim();
  if (parsed.data.monthlyPackage !== undefined) target.monthlyPackage = parsed.data.monthlyPackage.trim();
  if (parsed.data.notes !== undefined) target.notes = parsed.data.notes.trim();
  await store.saveClient(target);
  await store.addAudit({
    category: 'task',
    actorUid: req.user!.uid,
    actorRole: req.user!.role,
    message: `Updated client "${target.name}".`,
  });
  res.json({ client: target });
});

app.post('/api/clients/:id/restore', async (req, res) => {
  if (!['admin', 'sr_pm'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Only Admin or Sr. PM can restore archived clients.' });
    return;
  }
  const all = await store.listClients();
  const target = all.find((c) => c.id === String(req.params.id));
  if (!target) {
    res.status(404).json({ error: 'Client not found.' });
    return;
  }
  target.status = 'Active';
  target.archivedAt = null;
  target.archivedBy = null;
  target.archiveReason = null;
  await store.saveClient(target);
  res.json({ client: target });
});

app.delete('/api/clients/:id', async (req, res) => {
  const actor = req.user!;
  if (actor.role !== 'admin') {
    await store.addAudit({
      category: 'security',
      actorUid: actor.uid,
      actorRole: actor.role,
      message: `CLIENT DELETE BLOCKED (403): ${actor.displayName} attempted to remove client ${req.params.id}.`,
    });
    res.status(403).json({ error: 'Only Admin can remove clients.' });
    return;
  }
  const id = String(req.params.id);
  const all = await store.listClients();
  const target = all.find((c) => c.id === id);
  if (!target) {
    res.status(404).json({ error: 'Client not found.' });
    return;
  }
  await store.deleteClient(id);
  await store.addAudit({
    category: 'security',
    actorUid: actor.uid,
    actorRole: actor.role,
    message: `Admin removed client "${target.name}" (${id}).`,
  });
  res.json({ ok: true, deletedId: id });
});

// Team Chat Endpoints — HR-Controlled Access!
// Users can ONLY view/send messages after HR Manager (or Admin) adds them to Team Chat.
function isChatEnabled(user: UserProfile): boolean {
  return user.role === 'hr_manager' || user.role === 'admin' || user.chatEnabled === true;
}

function canManageChatMembers(user: UserProfile): boolean {
  return user.role === 'hr_manager' || user.role === 'admin';
}

app.get('/api/chat', async (req, res) => {
  const actor = req.user!;
  const allUsers = await store.listUsers();
  const canManage = canManageChatMembers(actor);
  const enabled = isChatEnabled(actor);
  // Admin stays strictly hidden across the rest of the app, but IS visible inside Team Chat
  // so HR & HR-enabled employees can message Admin directly.
  const chatEnabledUsers = allUsers.filter((u) => u.active && isChatEnabled(u));
  const enabledMemberUids = chatEnabledUsers.map((u) => u.uid);
  const enabledMembers = chatEnabledUsers.map((u) => {
    const presence = getUserPresence(u.uid);
    return {
      uid: u.uid,
      displayName: u.displayName,
      role: u.role,
      designation: u.designation,
      avatarUrl: u.avatarUrl || null,
      online: presence.online,
      lastSeenAt: presence.lastSeenAt,
    };
  });

  if (!enabled) {
    res.json({
      chatEnabled: false,
      canManageChat: canManage,
      enabledMemberUids: [],
      enabledMembers: [],
      groups: [],
      messages: [],
    });
    return;
  }

  const threadId = typeof req.query.threadId === 'string' ? req.query.threadId : undefined;
  const [allGroups, allMessages] = await Promise.all([
    store.listChatGroups(),
    store.listChatMessages(threadId),
  ]);
  const groups = allGroups.filter((g) => g.memberUids.includes(actor.uid));
  const allowedGroupIds = new Set(groups.map((g) => g.id));
  const messages = allMessages.filter((m) => {
    if (Array.isArray(m.deletedForUids) && m.deletedForUids.includes(actor.uid)) return false;
    if (m.threadId.startsWith('dm_')) {
      return m.threadId.slice(3).split('__').includes(actor.uid);
    }
    return allowedGroupIds.has(m.threadId);
  });

  // Mark incoming messages as delivered for this recipient (enables double grey tick!)
  const nowDelivered = new Date().toISOString();
  const toPersistDelivered: ChatMessage[] = [];
  for (const m of messages) {
    if (m.senderUid === actor.uid) continue;
    const delivered = Array.isArray(m.deliveredToUids) ? m.deliveredToUids : [];
    if (!delivered.includes(actor.uid)) {
      m.deliveredToUids = [...delivered, actor.uid];
      if (!m.deliveredAt) m.deliveredAt = nowDelivered;
      toPersistDelivered.push(m);
    }
  }
  if (toPersistDelivered.length > 0) {
    await Promise.all(toPersistDelivered.map((m) => store.saveChatMessage(m)));
  }

  res.json({
    chatEnabled: true,
    canManageChat: canManage,
    enabledMemberUids,
    enabledMembers,
    groups,
    messages,
  });
});

app.put('/api/chat/members/:uid', async (req, res) => {
  const actor = req.user!;
  if (!canManageChatMembers(actor)) {
    await store.addAudit({
      category: 'security',
      actorUid: actor.uid,
      actorRole: actor.role,
      message: `CHAT MANAGE BLOCKED (403): ${actor.displayName} tried to modify Team Chat members (HR/Admin only).`,
    });
    res.status(403).json({ error: 'Only HR Manager or Admin can add or remove employees from Team Chat.' });
    return;
  }
  const target = await store.getUser(req.params.uid);
  if (!target) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  const schema = z.object({ chatEnabled: z.boolean() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid chatEnabled boolean.' });
    return;
  }
  const updated = await store.setChatEnabled(target.uid, parsed.data.chatEnabled);
  await store.addAudit({
    category: 'permission',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: target.uid,
    message: `${parsed.data.chatEnabled ? 'ADDED' : 'REMOVED'} ${target.displayName} ${parsed.data.chatEnabled ? 'to' : 'from'} Team Chat.`,
  });
  res.json({ user: updated });
});

app.post('/api/chat/groups', async (req, res) => {
  const actor = req.user!;
  if (!isChatEnabled(actor)) {
    res.status(403).json({ error: 'You are not added to Team Chat yet. Contact HR Manager.' });
    return;
  }
  const schema = z.object({ name: z.string().min(2).max(80), memberUids: z.array(z.string()).default([]) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid group data.' });
    return;
  }
  const allUsers = await store.listUsers();
  const validIds = new Set(allUsers.filter((u) => isChatEnabled(u)).map((u) => u.uid));
  const filteredMembers = parsed.data.memberUids.filter((id) => validIds.has(id));
  const group: ChatGroup = {
    id: `grp_${Date.now()}`,
    name: parsed.data.name.trim(),
    memberUids: Array.from(new Set([actor.uid, ...filteredMembers])),
    createdByUid: actor.uid,
    createdAt: new Date().toISOString(),
  };
  await store.saveChatGroup(group);
  res.status(201).json({ group });
});

async function canAccessChatThread(actor: UserProfile, threadId: string): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (threadId.startsWith('dm_')) {
    const pair = threadId.slice(3).split('__');
    if (pair.length !== 2 || !pair.includes(actor.uid)) {
      return { ok: false, status: 403, error: 'You cannot access another pair\'s private conversation.' };
    }
    const otherUid = pair.find((id) => id !== actor.uid);
    if (otherUid) {
      const other = await store.getUser(otherUid);
      if (!other || !isChatEnabled(other)) {
        return { ok: false, status: 403, error: 'This colleague has not been added to Team Chat by HR yet.' };
      }
    }
    return { ok: true };
  }
  const allGroups = await store.listChatGroups();
  const grp = allGroups.find((g) => g.id === threadId);
  if (!grp || !grp.memberUids.includes(actor.uid)) {
    return { ok: false, status: 403, error: 'You are not a member of this chat group.' };
  }
  return { ok: true };
}

// =========================================================================
// BACKGROUND WEB PUSH NOTIFICATIONS (Works even when browser tab is closed!)
// =========================================================================
app.get('/api/push/config', (_req, res) => {
  res.json({
    enabled: isWebPushConfigured(),
    publicKey: getVapidPublicKey(),
  });
});

app.post('/api/push/subscribe', async (req, res) => {
  const actor = req.user!;
  const schema = z.object({
    endpoint: z.string().url().min(10).max(2000),
    keys: z.object({
      p256dh: z.string().min(10).max(500),
      auth: z.string().min(6).max(500),
    }),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid push subscription payload.' });
    return;
  }
  const now = new Date().toISOString();
  const sub = {
    id: makePushSubscriptionId(parsed.data.endpoint),
    uid: actor.uid,
    endpoint: parsed.data.endpoint,
    keys: parsed.data.keys,
    userAgent: String(req.headers['user-agent'] || '').slice(0, 240) || null,
    createdAt: now,
    updatedAt: now,
  };
  await store.savePushSubscription(sub);
  res.status(201).json({ ok: true, id: sub.id, enabled: isWebPushConfigured() });
});

app.post('/api/push/unsubscribe', async (req, res) => {
  const schema = z.object({ endpoint: z.string().min(1).max(2000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'endpoint is required.' });
    return;
  }
  await store.deletePushSubscription(parsed.data.endpoint);
  res.json({ ok: true });
});

app.post('/api/push/test', async (req, res) => {
  const actor = req.user!;
  if (!isWebPushConfigured()) {
    res.status(400).json({
      error: 'VAPID keys are not configured on the server yet (add VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY on Render).',
    });
    return;
  }
  const result = await sendWebPushToUser(actor.uid, {
    title: 'AdsVentures Lab',
    body: `Desktop / Mobile push alerts are active for ${actor.displayName}!`,
    url: '/',
    tag: `avl-test-${Date.now()}`,
  });
  res.json({ ok: result.sent > 0, ...result });
});

async function notifyChatRecipientsViaPush(sender: UserProfile, msg: ChatMessage): Promise<void> {
  if (!isWebPushConfigured()) return;
  let recipientUids: string[] = [];
  if (msg.threadId.startsWith('dm_')) {
    recipientUids = msg.threadId.slice(3).split('__').filter((id) => id !== sender.uid);
  } else {
    const groups = await store.listChatGroups();
    const grp = groups.find((g) => g.id === msg.threadId);
    if (grp) recipientUids = grp.memberUids.filter((id) => id !== sender.uid);
  }
  if (recipientUids.length === 0) return;
  const snippet = msg.text.length > 120 ? `${msg.text.slice(0, 120)}…` : msg.text;
  await sendWebPushToUsers(recipientUids, {
    title: `${sender.displayName} (Team Chat)`,
    body: snippet,
    url: '/',
    tag: `chat-${msg.threadId}`,
  });
}

app.post('/api/chat/messages', async (req, res) => {
  const actor = req.user!;
  if (!isChatEnabled(actor)) {
    await store.addAudit({
      category: 'security',
      actorUid: actor.uid,
      actorRole: actor.role,
      message: `CHAT BLOCKED (403): ${actor.displayName} attempted to send a message without HR Team Chat access.`,
    });
    res.status(403).json({ error: 'Team Chat access is locked. Please ask HR Manager to add you first.' });
    return;
  }
  const replySchema = z
    .object({
      id: z.string().min(1),
      senderUid: z.string().min(1),
      senderName: z.string().min(1).max(120),
      text: z.string().max(2000),
      fromGroupName: z.string().max(120).nullable().optional(),
    })
    .nullable()
    .optional();
  const schema = z.object({
    threadId: z.string().min(1),
    text: z.string().min(1).max(2000),
    replyTo: replySchema,
    forwarded: z.boolean().optional(),
    broadcast: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Message text is required.' });
    return;
  }

  const access = await canAccessChatThread(actor, parsed.data.threadId);
  if (!access.ok) {
    res.status(access.status).json({ error: access.error });
    return;
  }

  const message: ChatMessage = {
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    threadId: parsed.data.threadId,
    senderUid: actor.uid,
    senderName: actor.displayName,
    senderRole: actor.role,
    text: parsed.data.text.trim(),
    timestamp: new Date().toISOString(),
    deliveredToUids: [],
    deliveredAt: null,
    readByUids: [],
    readAt: null,
    replyTo: parsed.data.replyTo || null,
    forwarded: parsed.data.forwarded === true,
    broadcast: parsed.data.broadcast === true,
    reactions: {},
    starredByUids: [],
    deletedForUids: [],
    deletedForEveryone: false,
  };
  await store.saveChatMessage(message);
  void notifyChatRecipientsViaPush(actor, message);
  res.status(201).json({ message });
});

app.post('/api/chat/messages/:id/react', async (req, res) => {
  const actor = req.user!;
  if (!isChatEnabled(actor)) {
    res.status(403).json({ error: 'Team Chat access is locked.' });
    return;
  }
  const schema = z.object({ emoji: z.string().min(1).max(16) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Emoji is required.' });
    return;
  }
  const msg = await store.getChatMessage(req.params.id);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  const access = await canAccessChatThread(actor, msg.threadId);
  if (!access.ok) {
    res.status(access.status).json({ error: access.error });
    return;
  }
  if (msg.deletedForEveryone) {
    res.status(400).json({ error: 'Cannot react to a deleted message.' });
    return;
  }
  const emoji = parsed.data.emoji.trim();
  const reactions: Record<string, string[]> = { ...(msg.reactions || {}) };
  const current = Array.isArray(reactions[emoji]) ? [...reactions[emoji]] : [];
  if (current.includes(actor.uid)) {
    const next = current.filter((u) => u !== actor.uid);
    if (next.length > 0) reactions[emoji] = next;
    else delete reactions[emoji];
  } else {
    reactions[emoji] = [...current, actor.uid];
  }
  const updated: ChatMessage = { ...msg, reactions };
  await store.saveChatMessage(updated);
  res.json({ message: updated });
});

app.post('/api/chat/messages/:id/pin', async (req, res) => {
  const actor = req.user!;
  if (!isChatEnabled(actor)) {
    res.status(403).json({ error: 'Team Chat access is locked.' });
    return;
  }
  const msg = await store.getChatMessage(req.params.id);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  const access = await canAccessChatThread(actor, msg.threadId);
  if (!access.ok) {
    res.status(access.status).json({ error: access.error });
    return;
  }
  if (msg.deletedForEveryone) {
    res.status(400).json({ error: 'Cannot pin a deleted message.' });
    return;
  }
  const isPinned = Boolean(msg.pinnedAt);
  const updated: ChatMessage = isPinned
    ? { ...msg, pinnedAt: null, pinnedByUid: null, pinnedByName: null }
    : { ...msg, pinnedAt: new Date().toISOString(), pinnedByUid: actor.uid, pinnedByName: actor.displayName };
  await store.saveChatMessage(updated);
  res.json({ message: updated, pinned: !isPinned });
});

app.post('/api/chat/messages/:id/star', async (req, res) => {
  const actor = req.user!;
  if (!isChatEnabled(actor)) {
    res.status(403).json({ error: 'Team Chat access is locked.' });
    return;
  }
  const msg = await store.getChatMessage(req.params.id);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  const access = await canAccessChatThread(actor, msg.threadId);
  if (!access.ok) {
    res.status(access.status).json({ error: access.error });
    return;
  }
  const starred = Array.isArray(msg.starredByUids) ? [...msg.starredByUids] : [];
  const exists = starred.includes(actor.uid);
  const nextStarred = exists ? starred.filter((u) => u !== actor.uid) : [...starred, actor.uid];
  const updated: ChatMessage = { ...msg, starredByUids: nextStarred };
  await store.saveChatMessage(updated);
  res.json({ message: updated, starred: !exists });
});

app.post('/api/chat/messages/:id/forward', async (req, res) => {
  const actor = req.user!;
  if (!isChatEnabled(actor)) {
    res.status(403).json({ error: 'Team Chat access is locked.' });
    return;
  }
  const schema = z.object({ targetThreadIds: z.array(z.string().min(1)).min(1).max(30) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select at least one chat to forward to.' });
    return;
  }
  const source = await store.getChatMessage(req.params.id);
  if (!source || source.deletedForEveryone) {
    res.status(404).json({ error: 'Message not found or already deleted.' });
    return;
  }
  const srcAccess = await canAccessChatThread(actor, source.threadId);
  if (!srcAccess.ok) {
    res.status(srcAccess.status).json({ error: srcAccess.error });
    return;
  }
  const uniqueTargets = Array.from(new Set(parsed.data.targetThreadIds));
  const created: ChatMessage[] = [];
  for (const targetThreadId of uniqueTargets) {
    const access = await canAccessChatThread(actor, targetThreadId);
    if (!access.ok) continue;
    const msg: ChatMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      threadId: targetThreadId,
      senderUid: actor.uid,
      senderName: actor.displayName,
      senderRole: actor.role,
      text: source.text,
      timestamp: new Date().toISOString(),
      deliveredToUids: [],
      deliveredAt: null,
      readByUids: [],
      readAt: null,
      forwarded: true,
      reactions: {},
      starredByUids: [],
      deletedForUids: [],
      deletedForEveryone: false,
    };
    await store.saveChatMessage(msg);
    void notifyChatRecipientsViaPush(actor, msg);
    created.push(msg);
  }
  if (created.length === 0) {
    res.status(403).json({ error: 'No authorized chats selected.' });
    return;
  }
  res.status(201).json({ messages: created, count: created.length });
});

app.post('/api/chat/broadcast', async (req, res) => {
  const actor = req.user!;
  if (!isChatEnabled(actor)) {
    res.status(403).json({ error: 'Team Chat access is locked.' });
    return;
  }
  const schema = z.object({
    recipientUids: z.array(z.string().min(1)).min(1).max(100),
    text: z.string().min(1).max(2000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select recipients and enter a message.' });
    return;
  }
  const uniqueRecipients = Array.from(new Set(parsed.data.recipientUids.filter((u) => u !== actor.uid)));
  const created: ChatMessage[] = [];
  for (const recipientUid of uniqueRecipients) {
    const recipient = await store.getUser(recipientUid);
    if (!recipient || !recipient.active || !isChatEnabled(recipient)) continue;
    const threadId = `dm_${[actor.uid, recipientUid].sort().join('__')}`;
    const msg: ChatMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      threadId,
      senderUid: actor.uid,
      senderName: actor.displayName,
      senderRole: actor.role,
      text: parsed.data.text.trim(),
      timestamp: new Date().toISOString(),
      deliveredToUids: [],
      deliveredAt: null,
      readByUids: [],
      readAt: null,
      broadcast: true,
      reactions: {},
      starredByUids: [],
      deletedForUids: [],
      deletedForEveryone: false,
    };
    await store.saveChatMessage(msg);
    void notifyChatRecipientsViaPush(actor, msg);
    created.push(msg);
  }
  if (created.length === 0) {
    res.status(400).json({ error: 'No chat-enabled recipients selected.' });
    return;
  }
  res.status(201).json({ messages: created, count: created.length });
});

app.post('/api/chat/messages/:id/report', async (req, res) => {
  const actor = req.user!;
  if (!isChatEnabled(actor)) {
    res.status(403).json({ error: 'Team Chat access is locked.' });
    return;
  }
  const schema = z.object({ reason: z.string().trim().min(3, 'Please provide a reason (at least 3 characters).').max(500) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Report reason is required (minimum 3 characters).' });
    return;
  }
  const msg = await store.getChatMessage(req.params.id);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  const access = await canAccessChatThread(actor, msg.threadId);
  if (!access.ok) {
    res.status(access.status).json({ error: access.error });
    return;
  }
  const reportEntry = {
    reportedByUid: actor.uid,
    reportedByName: actor.displayName,
    reason: parsed.data.reason,
    createdAt: new Date().toISOString(),
  };
  const updated: ChatMessage = {
    ...msg,
    reports: [...(Array.isArray(msg.reports) ? msg.reports : []), reportEntry],
  };
  await store.saveChatMessage(updated);
  await store.addAudit({
    category: 'security',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: msg.senderUid,
    message: `CHAT MESSAGE REPORTED by ${actor.displayName} (from ${msg.senderName}): "${parsed.data.reason}"`,
  });
  const allUsers = await store.listUsers();
  const admins = allUsers.filter((u) => u.active && u.role === 'admin' && u.uid !== actor.uid);
  const snippet = msg.text.length > 90 ? `${msg.text.slice(0, 90)}…` : msg.text;
  await Promise.all(
    admins.map((adm) =>
      createNotificationSafe({
        recipientUid: adm.uid,
        type: 'task_rejected',
        title: `Chat Message Reported by ${actor.displayName}`,
        message: `Sender: ${msg.senderName} · Reason: ${parsed.data.reason} · Message: "${snippet}"`,
        dedupeKey: `chat_report_${msg.id}_${actor.uid}_${Date.now()}`,
      })
    )
  );
  res.json({ ok: true, message: updated });
});

app.delete('/api/chat/messages/:id', async (req, res) => {
  const actor = req.user!;
  if (!isChatEnabled(actor)) {
    res.status(403).json({ error: 'Team Chat access is locked.' });
    return;
  }
  const scope = req.query.scope === 'everyone' ? 'everyone' : 'me';
  const msg = await store.getChatMessage(req.params.id);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  const access = await canAccessChatThread(actor, msg.threadId);
  if (!access.ok) {
    res.status(access.status).json({ error: access.error });
    return;
  }
  if (scope === 'everyone') {
    if (msg.senderUid !== actor.uid && actor.role !== 'admin') {
      res.status(403).json({ error: 'Only the sender or Admin can delete a message for everyone.' });
      return;
    }
    const updated: ChatMessage = {
      ...msg,
      text: '',
      deletedForEveryone: true,
      deletedAt: new Date().toISOString(),
      deletedByName: actor.displayName,
      reactions: {},
      pinnedAt: null,
      pinnedByUid: null,
      pinnedByName: null,
      replyTo: null,
    };
    await store.saveChatMessage(updated);
    res.json({ ok: true, scope: 'everyone', message: updated });
    return;
  }
  const deletedFor = Array.isArray(msg.deletedForUids) ? [...msg.deletedForUids] : [];
  if (!deletedFor.includes(actor.uid)) deletedFor.push(actor.uid);
  const updated: ChatMessage = { ...msg, deletedForUids: deletedFor };
  await store.saveChatMessage(updated);
  res.json({ ok: true, scope: 'me', deletedId: msg.id });
});

app.post('/api/chat/offline', (req, res) => {
  const actor = req.user!;
  markUserOffline(actor.uid);
  res.json({ ok: true });
});

app.post('/api/chat/read', async (req, res) => {
  const actor = req.user!;
  if (!isChatEnabled(actor)) {
    res.status(403).json({ error: 'Team Chat access is locked.' });
    return;
  }
  const schema = z.object({ threadId: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'threadId is required.' });
    return;
  }
  const threadId = parsed.data.threadId;
  if (threadId.startsWith('dm_')) {
    const pair = threadId.slice(3).split('__');
    if (!pair.includes(actor.uid)) {
      res.status(403).json({ error: 'Unauthorized conversation.' });
      return;
    }
  } else {
    const allGroups = await store.listChatGroups();
    const grp = allGroups.find((g) => g.id === threadId);
    if (!grp || !grp.memberUids.includes(actor.uid)) {
      res.status(403).json({ error: 'You are not a member of this group.' });
      return;
    }
  }

  const threadMessages = await store.listChatMessages(threadId);
  const now = new Date().toISOString();
  const toUpdate: ChatMessage[] = [];
  for (const m of threadMessages) {
    if (m.senderUid === actor.uid) continue;
    const delivered = Array.isArray(m.deliveredToUids) ? m.deliveredToUids : [];
    const readBy = Array.isArray(m.readByUids) ? m.readByUids : [];
    let changed = false;
    if (!delivered.includes(actor.uid)) {
      m.deliveredToUids = [...delivered, actor.uid];
      if (!m.deliveredAt) m.deliveredAt = now;
      changed = true;
    }
    if (!readBy.includes(actor.uid)) {
      m.readByUids = [...readBy, actor.uid];
      if (!m.readAt) m.readAt = now;
      changed = true;
    }
    if (changed) toUpdate.push(m);
  }
  if (toUpdate.length > 0) {
    await Promise.all(toUpdate.map((m) => store.saveChatMessage(m)));
  }
  res.json({ ok: true, updatedCount: toUpdate.length });
});

// =========================================================================
// PERSONAL HR REQUESTS (Regularization, Leave, Comp-Off) & APPROVALS
// Available by default in every department sidebar!
// Strict HR Firewall: Employees see ONLY their own requests; only HR/Admin approve.
// =========================================================================
function isHrApprover(actor: UserProfile): boolean {
  return (
    actor.role === 'admin' ||
    actor.role === 'hr_manager' ||
    actor.department === 'hr' ||
    resolveUserDepartmentSlug(actor) === 'hr'
  );
}

app.get('/api/hr-requests/me', async (req, res) => {
  const actor = req.user!;
  const all = await store.listHrRequests();
  res.json({ requests: all.filter((r) => r.uid === actor.uid) });
});

function parseHmToMins(hm?: string | null): number | null {
  if (!hm) return null;
  const m = String(hm).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  if (h < 0 || h > 23 || mm < 0 || mm > 59) return null;
  return h * 60 + mm;
}

function isoToIstHm(iso?: string | null): string | null {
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

function extractBreaksFromPunches(punches?: { action: string; timestamp: string }[]): RegularizationBreakEntry[] {
  if (!Array.isArray(punches) || punches.length === 0) return [];
  const out: RegularizationBreakEntry[] = [];
  let pendingStart: string | null = null;
  for (const p of punches) {
    if (p.action === 'break') {
      pendingStart = isoToIstHm(p.timestamp);
    } else if (p.action === 'break_end' && pendingStart) {
      const end = isoToIstHm(p.timestamp);
      if (end) out.push({ start: pendingStart, end });
      pendingStart = null;
    }
  }
  return out;
}

function computeBreakListMinutes(breaks?: RegularizationBreakEntry[]): number {
  if (!Array.isArray(breaks) || breaks.length === 0) return 0;
  let total = 0;
  for (const b of breaks) {
    const s = parseHmToMins(b.start);
    const e = parseHmToMins(b.end);
    if (s !== null && e !== null && e > s) {
      total += e - s;
    }
  }
  return Math.min(480, total);
}

app.post('/api/hr-requests', async (req, res) => {
  const actor = req.user!;
  const breakSchema = z.object({
    start: z.string().regex(/^\d{2}:\d{2}$/),
    end: z.string().regex(/^\d{2}:\d{2}$/),
  });
  const schema = z.object({
    type: z.enum(['regularization', 'leave', 'comp_off']),
    date: z.string().min(4),
    endDate: z.string().optional(),
    subType: z.string().max(60).optional(),
    requestedIn: z.string().max(20).optional(),
    requestedOut: z.string().max(20).optional(),
    requestedBreakMinutes: z.number().int().min(0).max(480).optional(),
    requestedBreaks: z.array(breakSchema).max(10).optional(),
    requestedStatus: z.string().max(40).optional(),
    hours: z.number().min(0.5).max(24).optional(),
    reason: z.string().min(3).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required request fields.' });
    return;
  }
  const now = new Date().toISOString();

  let requestedBreakMinutes = parsed.data.requestedBreakMinutes;
  const cleanBreaks =
    parsed.data.type === 'regularization' && Array.isArray(parsed.data.requestedBreaks)
      ? parsed.data.requestedBreaks.filter((b) => {
          const s = parseHmToMins(b.start);
          const e = parseHmToMins(b.end);
          return s !== null && e !== null && e > s;
        })
      : undefined;
  if (parsed.data.type === 'regularization' && cleanBreaks && cleanBreaks.length > 0) {
    requestedBreakMinutes = computeBreakListMinutes(cleanBreaks);
  }

  let recordedSnapshot: RecordedAttendanceSnapshot | null = null;
  if (parsed.data.type === 'regularization') {
    const existingAtt = await store.getAttendance(actor.uid, parsed.data.date);
    if (existingAtt) {
      const ds = existingAtt.dayStatus;
      const statusLabel =
        ds === 'full_day'
          ? 'Full Day'
          : ds === 'half_day'
            ? 'Half Day'
            : ds === 'short_day'
              ? 'Short Day'
              : ds === 'in_progress'
                ? 'Working'
                : existingAtt.status === 'not_marked'
                  ? 'Absent · Not marked IN'
                  : 'Absent';
      recordedSnapshot = {
        inTime: isoToIstHm(existingAtt.inTime),
        outTime: isoToIstHm(existingAtt.outTime),
        breaks: extractBreaksFromPunches(existingAtt.punches),
        breakMinutes: existingAtt.breakMinutes || 0,
        loggedMinutes: existingAtt.loggedMinutes || 0,
        statusLabel,
      };
    } else {
      recordedSnapshot = {
        inTime: null,
        outTime: null,
        breaks: [],
        breakMinutes: 0,
        loggedMinutes: 0,
        statusLabel: 'Absent · Not marked IN',
      };
    }
  }

  const record: HrRequestRecord = {
    id: `hrr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    type: parsed.data.type,
    uid: actor.uid,
    displayName: actor.displayName,
    role: actor.role,
    departmentSlug: resolveUserDepartmentSlug(actor),
    status: 'pending',
    date: parsed.data.date,
    endDate: parsed.data.endDate,
    subType: parsed.data.subType,
    requestedIn: parsed.data.requestedIn,
    requestedOut: parsed.data.requestedOut,
    requestedBreakMinutes,
    requestedBreaks: cleanBreaks,
    requestedStatus: parsed.data.requestedStatus || null,
    recordedSnapshot,
    history: [
      {
        action: 'Submitted',
        actorName: actor.displayName,
        note: parsed.data.subType || null,
        timestamp: now,
      },
    ],
    hours: parsed.data.hours,
    reason: parsed.data.reason.trim(),
    createdAt: now,
    updatedAt: now,
  };
  await store.saveHrRequest(record);

  // Automatically notify HR Manager, HR Department staff, and Admin so new Leave/Regularization/Comp-Off requests show up live
  const label =
    record.type === 'leave'
      ? `Leave Application (${record.subType || 'Leave'})`
      : record.type === 'regularization'
        ? 'Attendance Regularization'
        : 'Comp-Off Request';
  const dateRange =
    record.endDate && record.endDate !== record.date ? `${record.date} → ${record.endDate}` : record.date;
  const isEscalatedToAdmin = requiresAdminHrApproval(record);
  const allUsers = await store.listUsers();
  for (const recipient of allUsers) {
    if (!recipient.active || recipient.uid === actor.uid) continue;
    if (isEscalatedToAdmin) {
      if (recipient.role !== 'admin') continue;
    } else if (!isHrApprover(recipient)) {
      continue;
    }
    await createNotificationSafe({
      recipientUid: recipient.uid,
      type: 'task_completed_pending_review',
      title: isEscalatedToAdmin ? `New ${label} (Admin Approval)` : `New ${label}`,
      message: `${actor.displayName} submitted a ${label} for ${dateRange}: "${record.reason}".${isEscalatedToAdmin ? ' Requires Admin approval.' : ' Open HR & Attendance → Approvals to review.'}`,
      taskId: null,
      taskTitle: label,
      departmentSlug: record.departmentSlug,
      assignedByUid: actor.uid,
      assignedByName: actor.displayName,
      taskStatus: 'under_review',
      dedupeKey: `hr_req_new:${record.id}:${recipient.uid}`,
    });
  }

  await store.addAudit({
    category: 'task',
    actorUid: actor.uid,
    actorRole: actor.role,
    message: `Submitted ${record.type.replace(/_/g, ' ')} request (${record.date}).`,
  });
  res.status(201).json({ request: record });
});

function requiresAdminHrApproval(rec: { role: Role; departmentSlug?: string | null }): boolean {
  return (
    rec.role === 'hr_manager' ||
    rec.role === 'sr_pm' ||
    rec.role === 'jr_pm' ||
    rec.departmentSlug === 'hr'
  );
}

app.get('/api/hr-requests/approvals', async (req, res) => {
  const actor = req.user!;
  const all = await store.listHrRequests();
  const isAdmin = actor.role === 'admin';
  const canApproveAll = isHrApprover(actor);
  const annotated = all.map((r) => ({
    ...r,
    requiresAdminApproval: requiresAdminHrApproval(r),
  }));
  const visible = isAdmin
    ? annotated
    : canApproveAll
      ? annotated.filter((r) => !r.requiresAdminApproval || r.uid === actor.uid)
      : annotated.filter((r) => r.uid === actor.uid);
  res.json({
    canApprove: canApproveAll,
    requests: visible,
  });
});

app.patch('/api/hr-requests/:id/decision', async (req, res) => {
  const actor = req.user!;
  if (!isHrApprover(actor)) {
    await store.addAudit({
      category: 'security',
      actorUid: actor.uid,
      actorRole: actor.role,
      message: `HR APPROVAL BLOCKED (403): ${actor.displayName} attempted to approve/reject HR request ${req.params.id}.`,
    });
    res.status(403).json({
      error: 'Only HR Manager or Admin can approve or reject Regularization, Leave, and Comp-Off requests.',
    });
    return;
  }
  const existing = await store.getHrRequest(String(req.params.id));
  if (!existing) {
    res.status(404).json({ error: 'HR request not found.' });
    return;
  }
  if (actor.role !== 'admin' && existing.uid === actor.uid) {
    await store.addAudit({
      category: 'security',
      actorUid: actor.uid,
      actorRole: actor.role,
      targetUid: existing.uid,
      message: `SELF-APPROVAL BLOCKED (403): ${actor.displayName} attempted to approve/reject their own ${existing.type} request.`,
    });
    res.status(403).json({
      error: 'You cannot approve or reject your own request. It has been sent to Admin for approval.',
    });
    return;
  }
  if (actor.role !== 'admin' && requiresAdminHrApproval(existing)) {
    await store.addAudit({
      category: 'security',
      actorUid: actor.uid,
      actorRole: actor.role,
      targetUid: existing.uid,
      message: `ADMIN APPROVAL REQUIRED (403): ${actor.displayName} attempted to decide ${existing.displayName}'s (${existing.role}) ${existing.type} request.`,
    });
    res.status(403).json({
      error: 'Project Manager and HR requests can only be approved or rejected by Admin.',
    });
    return;
  }
  const schema = z.object({
    status: z.enum(['approved', 'rejected']),
    reviewNote: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid decision payload.' });
    return;
  }
  const cleanNote = parsed.data.reviewNote?.trim() || '';
  if (parsed.data.status === 'rejected' && cleanNote.length < 2) {
    res.status(400).json({ error: 'Rejection reason is compulsory and cannot be empty.' });
    return;
  }
  existing.status = parsed.data.status;
  existing.reviewNote = cleanNote || null;
  existing.reviewedByUid = actor.uid;
  existing.reviewedByName = actor.displayName;
  existing.reviewedAt = new Date().toISOString();
  existing.updatedAt = existing.reviewedAt;
  existing.history = [
    ...(Array.isArray(existing.history) ? existing.history : []),
    {
      action: parsed.data.status === 'approved' ? 'Approved' : 'Rejected',
      actorName: actor.displayName,
      note: cleanNote || null,
      timestamp: existing.reviewedAt,
    },
  ];
  await store.saveHrRequest(existing);

  // Safely apply approved Regularization correction to attendance while preserving recordedSnapshot & history
  if (
    existing.type === 'regularization' &&
    existing.status === 'approved' &&
    (existing.requestedIn || existing.requestedOut || existing.requestedStatus)
  ) {
    const targetUser = await store.getUser(existing.uid);
    const prevAtt = await store.getAttendance(existing.uid, existing.date);
    const breakMins = existing.requestedBreakMinutes ?? prevAtt?.breakMinutes ?? 0;
    const inHm = existing.requestedIn || isoToIstHm(prevAtt?.inTime);
    const outHm = existing.requestedOut || isoToIstHm(prevAtt?.outTime);
    const inIso = inHm && /^\d{2}:\d{2}$/.test(inHm) ? new Date(`${existing.date}T${inHm}:00+05:30`).toISOString() : prevAtt?.inTime ?? null;
    const outIso = outHm && /^\d{2}:\d{2}$/.test(outHm) ? new Date(`${existing.date}T${outHm}:00+05:30`).toISOString() : prevAtt?.outTime ?? null;
    const inM = parseHmToMins(inHm);
    const outM = parseHmToMins(outHm);
    const loggedMinutes =
      inM !== null && outM !== null && outM > inM
        ? Math.max(0, outM - inM - breakMins)
        : prevAtt?.loggedMinutes || 0;
    const dayStatus: AttendanceRecord['dayStatus'] =
      existing.requestedStatus === 'full_day' ||
      existing.requestedStatus === 'half_day' ||
      existing.requestedStatus === 'short_day' ||
      existing.requestedStatus === 'absent'
        ? existing.requestedStatus
        : loggedMinutes >= 480
          ? 'full_day'
          : loggedMinutes >= 240
            ? 'half_day'
            : loggedMinutes > 0
              ? 'short_day'
              : prevAtt?.dayStatus;
    if (prevAtt || targetUser) {
      const updatedAtt: AttendanceRecord = {
        id: `${existing.uid}_${existing.date}`,
        uid: existing.uid,
        displayName: prevAtt?.displayName || targetUser?.displayName || existing.displayName,
        role: prevAtt?.role || targetUser?.role || existing.role,
        department: prevAtt?.department || targetUser?.department || 'creative_production',
        date: existing.date,
        status: outIso ? 'out' : inIso ? 'in' : prevAtt?.status || 'not_marked',
        inTime: inIso,
        outTime: outIso,
        breakMinutes: breakMins,
        loggedMinutes,
        dayStatus,
        manualLoggedOverride: true,
        punches: prevAtt?.punches || [],
        updatedAt: existing.reviewedAt,
      };
      await store.saveAttendance(updatedAtt);
    }
  }

  // Notify the employee who submitted the request
  if (existing.uid && existing.uid !== actor.uid) {
    const label =
      existing.type === 'leave'
        ? 'Leave Application'
        : existing.type === 'regularization'
          ? 'Attendance Regularization'
          : 'Comp-Off Request';
    const dateRange =
      existing.endDate && existing.endDate !== existing.date ? `${existing.date} → ${existing.endDate}` : existing.date;
    await createNotificationSafe({
      recipientUid: existing.uid,
      type: existing.status === 'approved' ? 'task_approved' : 'task_rejected',
      title: `${label} ${existing.status === 'approved' ? 'Approved' : 'Rejected'}`,
      message: `Your ${label} (${dateRange}) was ${existing.status} by ${actor.displayName}.${existing.reviewNote ? ` ${existing.status === 'rejected' ? 'Reason' : 'Note'}: ${existing.reviewNote}` : ''}`,
      taskId: null,
      taskTitle: label,
      departmentSlug: existing.departmentSlug,
      assignedByUid: actor.uid,
      assignedByName: actor.displayName,
      taskStatus: existing.status === 'approved' ? 'approved' : 'rejected',
      dedupeKey: `hr_req_dec:${existing.id}:${existing.status}`,
    });
  }

  await store.addAudit({
    category: 'security',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: existing.uid,
    message: `${existing.status.toUpperCase()} ${existing.type.replace(/_/g, ' ')} request for ${existing.displayName}.${existing.reviewNote ? ` Reason: ${existing.reviewNote}` : ''}`,
  });
  res.json({ request: existing });
});

// =========================================================================
// COMPANY HOLIDAYS (HR & Admin declare -> auto Full Day for all employees + Calendar)
// =========================================================================
app.get('/api/holidays', async (_req, res) => {
  const holidays = await store.listHolidays();
  res.json({ holidays });
});

app.post('/api/holidays', async (req, res) => {
  const actor = req.user!;
  if (!isHrApprover(actor)) {
    res.status(403).json({ error: 'Only HR Manager or Admin can declare company holidays.' });
    return;
  }
  const schema = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid date (YYYY-MM-DD) is required.'),
    name: z.string().trim().min(2, 'Holiday name is required.').max(100),
    description: z.string().trim().max(300).optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid holiday data.' });
    return;
  }
  const now = new Date().toISOString();
  const holiday: CompanyHolidayRecord = {
    id: `hol_${parsed.data.date}`,
    date: parsed.data.date,
    name: parsed.data.name,
    description: parsed.data.description || null,
    color: parsed.data.color || '#be123c',
    declaredByUid: actor.uid,
    declaredByName: actor.displayName,
    createdAt: now,
  };
  await store.saveHoliday(holiday);
  await store.addAudit({
    category: 'permission',
    actorUid: actor.uid,
    actorRole: actor.role,
    message: `${actor.displayName} declared company holiday "${holiday.name}" on ${holiday.date} (auto Full Day for all employees).`,
  });
  const allUsers = await store.listUsers();
  for (const u of allUsers) {
    if (!u.active || u.role === 'client' || u.uid === actor.uid) continue;
    await createNotificationSafe({
      recipientUid: u.uid,
      type: 'project_created',
      title: `Holiday Declared: ${holiday.name}`,
      message: `${actor.displayName} declared "${holiday.name}" on ${holiday.date} as a company holiday (automatically counts as Full Day).`,
      taskId: null,
      taskTitle: holiday.name,
      departmentSlug: resolveUserDepartmentSlug(u),
      assignedByUid: actor.uid,
      assignedByName: actor.displayName,
      taskStatus: 'approved',
      dedupeKey: `holiday:${holiday.date}:${u.uid}`,
    });
  }
  res.status(201).json({ holiday });
});

app.patch('/api/holidays/:id', async (req, res) => {
  const actor = req.user!;
  if (!isHrApprover(actor)) {
    res.status(403).json({ error: 'Only HR Manager or Admin can edit company holidays.' });
    return;
  }
  const oldId = String(req.params.id);
  const allHolidays = await store.listHolidays();
  const existing = allHolidays.find((h) => h.id === oldId);
  if (!existing) {
    res.status(404).json({ error: 'Holiday not found.' });
    return;
  }
  const schema = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid date (YYYY-MM-DD) is required.').optional(),
    name: z.string().trim().min(2, 'Holiday name is required.').max(100).optional(),
    description: z.string().trim().max(300).nullable().optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid holiday update.' });
    return;
  }
  const nextDate = parsed.data.date ?? existing.date;
  const nextId = `hol_${nextDate}`;
  const updated: CompanyHolidayRecord = {
    ...existing,
    id: nextId,
    date: nextDate,
    name: parsed.data.name ?? existing.name,
    description: parsed.data.description !== undefined ? (parsed.data.description || null) : existing.description,
    color: parsed.data.color !== undefined ? (parsed.data.color || '#be123c') : (existing.color || '#be123c'),
  };
  if (nextId !== oldId) {
    await store.deleteHoliday(oldId);
  }
  await store.saveHoliday(updated);
  await store.addAudit({
    category: 'permission',
    actorUid: actor.uid,
    actorRole: actor.role,
    message: `${actor.displayName} updated company holiday "${updated.name}" (${updated.date}).`,
  });
  res.json({ ok: true, holiday: updated, previousId: oldId });
});

app.delete('/api/holidays/:id', async (req, res) => {
  const actor = req.user!;
  if (!isHrApprover(actor)) {
    res.status(403).json({ error: 'Only HR Manager or Admin can remove company holidays.' });
    return;
  }
  const id = String(req.params.id);
  const removed = await store.deleteHoliday(id);
  if (!removed) {
    res.status(404).json({ error: 'Holiday not found.' });
    return;
  }
  await store.addAudit({
    category: 'permission',
    actorUid: actor.uid,
    actorRole: actor.role,
    message: `${actor.displayName} removed company holiday ${id}.`,
  });
  res.json({ ok: true, deletedId: id });
});

// =========================================================================
// PAYROLL & SALARY SLIPS (Official AdsVentures Lab Letterhead)
// Strict Privacy: HR/Admin manage & send slips; employees see ONLY their own sent slips.
// =========================================================================
app.get('/api/payroll/employees', async (req, res) => {
  const actor = req.user!;
  if (!isHrApprover(actor)) {
    res.status(403).json({ error: 'Only HR Department or Admin can access payroll employees.' });
    return;
  }
  const allUsers = await store.listUsers();
  const list = allUsers
    .filter((u) => u.active && u.role !== 'client' && (actor.role === 'admin' || u.role !== 'admin'))
    .map((u) => sanitizeUser({ ...u, departmentSlug: resolveUserDepartmentSlug(u) }));
  res.json({ employees: list });
});

app.get('/api/payroll/me', async (req, res) => {
  const actor = req.user!;
  const all = await store.listPayrollSlips();
  res.json({
    slips: all.filter((s) => s.employeeUid === actor.uid && s.sentToEmployee),
  });
});

app.get('/api/payroll', async (req, res) => {
  const actor = req.user!;
  if (!isHrApprover(actor)) {
    res.status(403).json({ error: 'Only HR Department or Admin can list all payroll slips.' });
    return;
  }
  const all = await store.listPayrollSlips();
  res.json({ slips: all });
});

app.get('/api/payroll/:id', async (req, res) => {
  const actor = req.user!;
  const slip = await store.getPayrollSlip(String(req.params.id));
  if (!slip) {
    res.status(404).json({ error: 'Payroll slip not found.' });
    return;
  }
  const isOwnerSent = slip.employeeUid === actor.uid && slip.sentToEmployee;
  if (!isHrApprover(actor) && !isOwnerSent) {
    res.status(403).json({ error: 'Unauthorized to view this payroll slip.' });
    return;
  }
  res.json({ slip });
});

app.post('/api/payroll', async (req, res) => {
  const actor = req.user!;
  if (!isHrApprover(actor)) {
    res.status(403).json({ error: 'Only HR Department or Admin can create or edit payroll slips.' });
    return;
  }
  const num = z.number().finite().min(0).default(0);
  const schema = z.object({
    id: z.string().optional(),
    month: z.string().regex(/^\d{4}-\d{2}$/, 'Month must be YYYY-MM'),
    employeeUid: z.string().min(1),
    employeeCode: z.string().max(60).optional().default(''),
    designation: z.string().max(120).optional().default(''),
    dateOfJoining: z.string().max(40).optional().default(''),
    bankAccountNumber: z.string().max(60).optional().default(''),
    bankName: z.string().max(100).optional().default(''),
    ifscCode: z.string().max(30).optional().default(''),
    totalWorkingDays: z.number().finite().min(0).max(31).default(30),
    attendedWorkingDays: z.number().finite().min(0).max(31).default(30),
    casualLeavePaid: num,
    totalLeaveDays: num,
    unpaidLeaveDays: num,
    basicSalary: num,
    hra: num,
    medicalAllowance: num,
    cityCompensatoryAllowance: num,
    tiffinAllowance: num,
    assistantAllowance: num,
    dearnessAllowance: num,
    specialBonus: num,
    pf: num,
    professionalTax: num,
    tds: num,
    esic: num,
    securityDeposit: num,
    leaveDeduction: num.optional(),
    paymentDate: z.string().max(40).optional().default(''),
    paymentMethod: z.enum(['BANK TRANSFER', 'UPI', 'CASH', 'CHEQUE']).default('BANK TRANSFER'),
    paymentStatus: z.enum(['PENDING', 'PAID']).default('PENDING'),
    sendNow: z.boolean().optional().default(false),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payroll slip payload.' });
    return;
  }
  const d = parsed.data;
  if (d.sendNow) {
    const missing: string[] = [];
    if (!d.employeeCode.trim()) missing.push('Employee Code');
    if (!d.designation.trim()) missing.push('Designation');
    if (!d.dateOfJoining.trim()) missing.push('Date of Joining');
    if (!d.bankName.trim()) missing.push('Bank Name');
    if (!d.bankAccountNumber.trim()) missing.push('Bank Account No.');
    if (!d.ifscCode.trim()) missing.push('IFSC Code');
    if (!d.totalWorkingDays || d.totalWorkingDays <= 0) missing.push('Working Days (> 0)');
    if (!d.basicSalary || d.basicSalary <= 0) missing.push('Basic Salary (> 0)');
    if (!d.paymentDate.trim()) missing.push('Payment Date');
    if (missing.length > 0) {
      res.status(400).json({ error: `All compulsory fields are required before sending: ${missing.join(', ')}.` });
      return;
    }
  }
  const employee = await store.getUser(d.employeeUid);
  if (!employee) {
    res.status(404).json({ error: 'Selected employee not found.' });
    return;
  }

  const perDaySalary = d.totalWorkingDays > 0 ? Math.round(d.basicSalary / d.totalWorkingDays) : 0;
  const leaveDeduction =
    typeof d.leaveDeduction === 'number'
      ? Math.max(0, Math.round(d.leaveDeduction))
      : Math.round(d.unpaidLeaveDays * perDaySalary);

  const grossEarnings = Math.round(
    d.basicSalary +
      d.hra +
      d.medicalAllowance +
      d.cityCompensatoryAllowance +
      d.tiffinAllowance +
      d.assistantAllowance +
      d.dearnessAllowance +
      d.specialBonus
  );
  const totalDeductions = Math.round(
    d.pf + d.professionalTax + d.tds + d.esic + d.securityDeposit + leaveDeduction
  );
  const netSalary = Math.round(grossEarnings - totalDeductions);

  const now = new Date().toISOString();
  const existing = d.id ? await store.getPayrollSlip(d.id) : null;
  const sentToEmployee = Boolean(existing?.sentToEmployee || d.sendNow);

  const slip: PayrollSlipRecord = {
    id: existing?.id || `pay_${d.month.replace('-', '')}_${employee.uid}_${Date.now().toString(36)}`,
    month: d.month,
    employeeUid: employee.uid,
    employeeName: employee.displayName,
    employeeCode: d.employeeCode.trim() || `AVL/EMP/${employee.uid.slice(-4).toUpperCase()}`,
    designation: d.designation.trim() || employee.designation || ROLE_META[employee.role].label,
    departmentSlug: resolveUserDepartmentSlug(employee),
    dateOfJoining: d.dateOfJoining.trim() || employee.createdAt.slice(0, 10),
    email: employee.email,
    bankAccountNumber: d.bankAccountNumber.trim(),
    bankName: d.bankName.trim(),
    ifscCode: d.ifscCode.trim().toUpperCase(),
    totalWorkingDays: d.totalWorkingDays,
    attendedWorkingDays: d.attendedWorkingDays,
    casualLeavePaid: d.casualLeavePaid,
    totalLeaveDays: d.totalLeaveDays,
    unpaidLeaveDays: d.unpaidLeaveDays,
    perDaySalary,
    basicSalary: d.basicSalary,
    hra: d.hra,
    medicalAllowance: d.medicalAllowance,
    cityCompensatoryAllowance: d.cityCompensatoryAllowance,
    tiffinAllowance: d.tiffinAllowance,
    assistantAllowance: d.assistantAllowance,
    dearnessAllowance: d.dearnessAllowance,
    specialBonus: d.specialBonus,
    pf: d.pf,
    professionalTax: d.professionalTax,
    tds: d.tds,
    esic: d.esic,
    securityDeposit: d.securityDeposit,
    leaveDeduction,
    grossEarnings,
    totalDeductions,
    netSalary,
    paymentDate: d.paymentDate.trim(),
    paymentMethod: d.paymentMethod,
    paymentStatus: d.paymentStatus,
    sentToEmployee,
    sentAt: d.sendNow ? now : existing?.sentAt || null,
    generatedByUid: existing?.generatedByUid || actor.uid,
    generatedByName: existing?.generatedByName || actor.displayName,
    generatedAt: existing?.generatedAt || now,
    updatedAt: now,
  };

  await store.savePayrollSlip(slip);

  if (d.sendNow && employee.uid !== actor.uid) {
    const [y, m] = slip.month.split('-').map(Number);
    const monthText = new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    await createNotificationSafe({
      recipientUid: employee.uid,
      type: 'task_approved',
      title: `Salary Slip — ${monthText}`,
      message: `Your official AdsVentures Lab salary slip for ${monthText} (Net: Rs.${slip.netSalary.toLocaleString('en-IN')}.00/-) has been sent by ${actor.displayName}. Open Personal → My Salary Slips to view & download.`,
      taskId: null,
      taskTitle: `Salary Slip (${monthText})`,
      departmentSlug: slip.departmentSlug,
      assignedByUid: actor.uid,
      assignedByName: actor.displayName,
      taskStatus: 'approved',
      dedupeKey: `payroll_sent:${slip.id}:${now}`,
    });
  }

  await store.addAudit({
    category: 'task',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: employee.uid,
    message: `${d.sendNow ? 'Sent' : 'Saved'} payroll slip for ${employee.displayName} (${slip.month}, Net Rs.${slip.netSalary}).`,
  });

  res.status(existing ? 200 : 201).json({ slip });
});

app.post('/api/payroll/:id/send', async (req, res) => {
  const actor = req.user!;
  if (!isHrApprover(actor)) {
    res.status(403).json({ error: 'Only HR Department or Admin can send payroll slips.' });
    return;
  }
  const slip = await store.getPayrollSlip(String(req.params.id));
  if (!slip) {
    res.status(404).json({ error: 'Payroll slip not found.' });
    return;
  }
  const missing: string[] = [];
  if (!slip.employeeCode.trim()) missing.push('Employee Code');
  if (!slip.designation.trim()) missing.push('Designation');
  if (!slip.dateOfJoining.trim()) missing.push('Date of Joining');
  if (!slip.bankName.trim()) missing.push('Bank Name');
  if (!slip.bankAccountNumber.trim()) missing.push('Bank Account No.');
  if (!slip.ifscCode.trim()) missing.push('IFSC Code');
  if (!slip.totalWorkingDays || slip.totalWorkingDays <= 0) missing.push('Working Days (> 0)');
  if (!slip.basicSalary || slip.basicSalary <= 0) missing.push('Basic Salary (> 0)');
  if (!slip.paymentDate.trim()) missing.push('Payment Date');
  if (missing.length > 0) {
    res.status(400).json({ error: `Please fill all compulsory fields before sending: ${missing.join(', ')}.` });
    return;
  }
  const now = new Date().toISOString();
  slip.sentToEmployee = true;
  slip.sentAt = now;
  slip.updatedAt = now;
  await store.savePayrollSlip(slip);

  const [y, m] = slip.month.split('-').map(Number);
  const monthText = new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  if (slip.employeeUid !== actor.uid) {
    await createNotificationSafe({
      recipientUid: slip.employeeUid,
      type: 'task_approved',
      title: `Salary Slip — ${monthText}`,
      message: `Your official AdsVentures Lab salary slip for ${monthText} (Net: Rs.${slip.netSalary.toLocaleString('en-IN')}.00/-) has been sent by ${actor.displayName}. Open Personal → My Salary Slips to view & download.`,
      taskId: null,
      taskTitle: `Salary Slip (${monthText})`,
      departmentSlug: slip.departmentSlug,
      assignedByUid: actor.uid,
      assignedByName: actor.displayName,
      taskStatus: 'approved',
      dedupeKey: `payroll_sent:${slip.id}:${now}`,
    });
  }

  res.json({ ok: true, slip, message: `Salary slip sent to ${slip.employeeName}.` });
});

app.delete('/api/payroll/:id', async (req, res) => {
  const actor = req.user!;
  if (!isHrApprover(actor)) {
    res.status(403).json({ error: 'Only HR Department or Admin can delete payroll slips.' });
    return;
  }
  const deleted = await store.deletePayrollSlip(String(req.params.id));
  if (!deleted) {
    res.status(404).json({ error: 'Payroll slip not found.' });
    return;
  }
  res.json({ ok: true, deletedId: String(req.params.id) });
});

// Independent HR Firewall Endpoint (Diagram 6)
// HR Employee Management API (strictly HR Manager & Admin ONLY; HR cannot create/modify/delete Admin!)
function requireHrOrAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const actor = req.user!;
  if (actor.role !== 'admin' && actor.role !== 'hr_manager') {
    store.addAudit({
      category: 'security',
      actorUid: actor.uid,
      actorRole: actor.role,
      message: `HR FIREWALL BLOCKED (403): ${ROLE_META[actor.role].short} attempted HR Employee Management (${req.path}).`,
    });
    res.status(403).json({ error: 'STRICT HR FIREWALL (403): Only HR Manager and Admin can manage employees here.' });
    return;
  }
  next();
}

// =========================================================================
// DYNAMIC CUSTOM ROLES (100% additive — never deletes the 13 system roles!)
// Admin manages any department; HR Manager manages HR custom roles only.
// =========================================================================
app.get('/api/roles/custom', async (req, res) => {
  const actor = req.user!;
  const all = await store.listCustomRoles();
  if (actor.role === 'admin') {
    res.json({ roles: all });
    return;
  }
  if (actor.role === 'hr_manager' || isHrTeamMember(actor)) {
    res.json({ roles: all.filter((r) => r.departmentSlug === 'hr') });
    return;
  }
  res.json({ roles: all.filter((r) => r.departmentSlug !== 'hr') });
});

app.post('/api/roles/custom', requireHrOrAdmin, async (req, res) => {
  const actor = req.user!;
  const schema = z.object({
    label: z.string().min(2).max(60),
    short: z.string().min(1).max(16).optional(),
    baseRole: z.enum([
      'sr_dmm', 'jr_dmm', 'sr_pm', 'jr_pm', 'sr_gd', 'jr_gd', 'sr_ve', 'jr_ve', 'sr_vg', 'jr_vg', 'hr_manager', 'client',
    ]),
    departmentSlug: z.string().min(2).max(80),
    isSenior: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid custom role data. Label (min 2 chars), baseRole & department are required.' });
    return;
  }
  const cleanLabel = parsed.data.label.trim();
  const deptSlug = actor.role === 'hr_manager' ? 'hr' : parsed.data.departmentSlug.trim();
  if (actor.role === 'hr_manager' && parsed.data.departmentSlug !== 'hr') {
    res.status(403).json({ error: 'HR Manager can only create custom roles inside HR Department.' });
    return;
  }
  const slug = slugifyDepartment(cleanLabel);
  if (!slug) {
    res.status(400).json({ error: 'Role name must contain letters or numbers.' });
    return;
  }
  const existing = await store.listCustomRoles();
  if (existing.some((r) => r.slug === slug && r.departmentSlug === deptSlug)) {
    res.status(409).json({ error: `A custom role named "${cleanLabel}" already exists in this department.` });
    return;
  }
  const now = new Date().toISOString();
  const autoShort =
    parsed.data.short?.trim() ||
    cleanLabel
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0].toUpperCase())
      .join('')
      .slice(0, 6);
  const record: CustomRoleRecord = {
    id: `crole_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    slug,
    label: cleanLabel,
    short: autoShort,
    baseRole: parsed.data.baseRole as Role,
    departmentSlug: deptSlug,
    isSenior: Boolean(parsed.data.isSenior ?? ROLE_META[parsed.data.baseRole as Role].isSenior),
    createdByUid: actor.uid,
    createdAt: now,
    updatedAt: now,
  };
  await store.saveCustomRole(record);
  await store.addAudit({
    category: 'permission',
    actorUid: actor.uid,
    actorRole: actor.role,
    message: `CUSTOM ROLE CREATED: "${record.label}" (${record.short}) → base ${record.baseRole}, dept ${record.departmentSlug}.`,
  });
  res.status(201).json({ role: record });
});

app.delete('/api/roles/custom/:id', requireHrOrAdmin, async (req, res) => {
  const actor = req.user!;
  const id = String(req.params.id);
  const existing = await store.getCustomRole(id);
  if (!existing) {
    res.status(404).json({ error: 'Custom role not found (built-in system roles cannot be deleted).' });
    return;
  }
  if (actor.role === 'hr_manager' && existing.departmentSlug !== 'hr') {
    res.status(403).json({ error: 'HR Manager can only delete HR custom roles.' });
    return;
  }
  await store.deleteCustomRole(id);
  await store.addAudit({
    category: 'permission',
    actorUid: actor.uid,
    actorRole: actor.role,
    message: `CUSTOM ROLE REMOVED: "${existing.label}" (existing employees & history preserved).`,
  });
  res.json({ ok: true, deletedId: id });
});

app.get('/api/hr/departments', requireHrOrAdmin, async (_req, res) => {
  const [depts, users, tasks] = await Promise.all([
    store.listDepartments(),
    store.listUsers(),
    store.listTasks(),
  ]);
  res.json({
    departments: depts.map((d) => {
      const members = users.filter((u) => resolveUserDepartmentSlug(u) === d.slug);
      const ids = new Set(members.map((m) => m.uid));
      const deptTasks = tasks.filter((t) => ids.has(t.assigneeUid));
      return {
        ...d,
        members: members.length,
        tasks: deptTasks.length,
        open: deptTasks.filter((t) => t.status !== 'completed').length,
      };
    }),
  });
});

app.get('/api/hr/employees', requireHrOrAdmin, async (req, res) => {
  const actor = req.user!;
  const users = await store.listUsers();
  const visible = actor.role === 'admin' ? users : users.filter((u) => u.role !== 'admin');
  res.json({
    employees: visible.map((u) =>
      sanitizeUser({
        ...u,
        departmentSlug: resolveUserDepartmentSlug(u),
        allowedDepartments: resolveAuthorizedDepartments(u),
        portalAccess: resolvePortalAccess(u),
      })
    ),
  });
});

app.post('/api/hr/employees', requireHrOrAdmin, async (req, res) => {
  const actor = req.user!;
  const schema = z.object({
    displayName: z.string().min(2).max(120),
    email: z.string().email(),
    password: z.string().min(6).max(120).optional(),
    departmentSlug: z.string().min(2).max(80),
    designation: z.string().min(2).max(120).optional(),
    employeeCode: z.string().max(60).optional(),
    dateOfJoining: z.string().max(40).optional(),
    dateOfBirth: z.string().max(40).optional(),
    contactNumber: z.string().max(40).optional(),
    emergencyContactNumber: z.string().max(40).optional(),
    address: z.string().max(600).optional(),
    bankName: z.string().max(100).optional(),
    bankAccountNumber: z.string().max(60).optional(),
    ifscCode: z.string().max(30).optional(),
    isProbation: z.boolean().optional(),
    salaryStructure: z
      .object({
        basicSalary: z.number().finite().min(0).default(0),
        hra: z.number().finite().min(0).default(0),
        medicalAllowance: z.number().finite().min(0).default(0),
        cityCompensatoryAllowance: z.number().finite().min(0).default(0),
        tiffinAllowance: z.number().finite().min(0).default(0),
        assistantAllowance: z.number().finite().min(0).default(0),
        dearnessAllowance: z.number().finite().min(0).default(0),
        specialBonus: z.number().finite().min(0).default(0),
        pf: z.number().finite().min(0).default(0),
        professionalTax: z.number().finite().min(0).default(0),
        tds: z.number().finite().min(0).default(0),
        esic: z.number().finite().min(0).default(0),
        securityDeposit: z.number().finite().min(0).default(0),
        autoSecurityDeposit: z.boolean().optional(),
      })
      .optional(),
    role: z.enum([
      'admin', 'sr_dmm', 'jr_dmm', 'sr_pm', 'jr_pm', 'sr_gd', 'jr_gd', 'sr_ve', 'jr_ve', 'sr_vg', 'jr_vg', 'hr_manager', 'client',
    ]),
    customRoleId: z.string().max(80).nullable().optional(),
    customRoleLabel: z.string().max(80).nullable().optional(),
    seniorUid: z.string().nullable().optional(),
    allowedDepartments: z.array(z.string()).optional(),
    active: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid employee data.' });
    return;
  }
  if (parsed.data.role === 'admin' && actor.role !== 'admin') {
    res.status(403).json({ error: 'Only Admin can create Admin accounts.' });
    return;
  }
  const existingUsers = await store.listUsers();
  if (existingUsers.some((u) => u.email.toLowerCase() === parsed.data.email.toLowerCase())) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }
  const ts = new Date().toISOString();
  const role = parsed.data.role as Role;
  const uid = `u_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
  const allowed = Array.from(new Set([parsed.data.departmentSlug, ...(parsed.data.allowedDepartments || [])]));
  const newUser: UserProfile = {
    uid,
    displayName: parsed.data.displayName.trim(),
    email: parsed.data.email.trim().toLowerCase(),
    passwordHash: hashPassword(parsed.data.password || 'User@123'),
    role,
    department: departmentSlugToBaseDept(parsed.data.departmentSlug),
    departmentSlug: parsed.data.departmentSlug,
    designation: parsed.data.designation?.trim() || ROLE_META[role].label,
    employeeCode: parsed.data.employeeCode?.trim() || undefined,
    dateOfJoining: parsed.data.dateOfJoining?.trim() || ts.slice(0, 10),
    dateOfBirth: parsed.data.dateOfBirth?.trim() || undefined,
    contactNumber: parsed.data.contactNumber?.trim() || undefined,
    emergencyContactNumber: parsed.data.emergencyContactNumber?.trim() || undefined,
    address: parsed.data.address?.trim() || undefined,
    bankName: parsed.data.bankName?.trim() || undefined,
    bankAccountNumber: parsed.data.bankAccountNumber?.trim() || undefined,
    ifscCode: parsed.data.ifscCode?.trim().toUpperCase() || undefined,
    isProbation: Boolean(parsed.data.isProbation),
    salaryStructure: parsed.data.salaryStructure,
    customRoleId: parsed.data.customRoleId ?? null,
    customRoleLabel: parsed.data.customRoleLabel?.trim() || null,
    allowedDepartments:
      role !== 'admin' && role !== 'hr_manager' && parsed.data.departmentSlug !== 'hr'
        ? allowed.filter((s) => s !== 'hr')
        : allowed,
    previousDepartmentHistory: [],
    active: parsed.data.active,
    chatEnabled: role === 'hr_manager' || role === 'admin',
    portalAccess: role === 'admin' ? ['admin'] : ['user'],
    isAdminAuthorized: role === 'admin',
    seniorUid: parsed.data.seniorUid ?? null,
    jrPmCanAssignProduction: role === 'jr_pm',
    permissions: defaultPermissionsForRole(role),
    createdAt: ts,
    updatedAt: ts,
  };
  await store.createUser(newUser);
  await store.addAudit({
    category: 'permission',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: newUser.uid,
    message: `HR created employee "${newUser.displayName}" → ${newUser.departmentSlug} (${ROLE_META[role].short}).`,
  });
  res.status(201).json({ employee: sanitizeUser(newUser) });
});

app.put('/api/hr/employees/:uid', requireHrOrAdmin, async (req, res) => {
  const actor = req.user!;
  const target = await store.getUser(String(req.params.uid));
  if (!target) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  if ((target.role === 'admin' || req.body.role === 'admin') && actor.role !== 'admin') {
    res.status(403).json({ error: 'Only Admin can modify or assign Admin accounts.' });
    return;
  }
  if (
    typeof req.body?.email === 'string' &&
    req.body.email.trim().toLowerCase() !== target.email.toLowerCase() &&
    actor.role !== 'admin'
  ) {
    res.status(403).json({ error: 'Only Admin can change an employee\'s email address.' });
    return;
  }
  const schema = z.object({
    displayName: z.string().min(2).max(120).optional(),
    departmentSlug: z.string().min(2).max(80).optional(),
    designation: z.string().min(2).max(120).optional(),
    employeeCode: z.string().max(60).optional(),
    dateOfJoining: z.string().max(40).optional(),
    dateOfBirth: z.string().max(40).optional(),
    contactNumber: z.string().max(40).optional(),
    emergencyContactNumber: z.string().max(40).optional(),
    address: z.string().max(600).optional(),
    bankName: z.string().max(100).optional(),
    bankAccountNumber: z.string().max(60).optional(),
    ifscCode: z.string().max(30).optional(),
    isProbation: z.boolean().optional(),
    salaryStructure: z
      .object({
        basicSalary: z.number().finite().min(0).default(0),
        hra: z.number().finite().min(0).default(0),
        medicalAllowance: z.number().finite().min(0).default(0),
        cityCompensatoryAllowance: z.number().finite().min(0).default(0),
        tiffinAllowance: z.number().finite().min(0).default(0),
        assistantAllowance: z.number().finite().min(0).default(0),
        dearnessAllowance: z.number().finite().min(0).default(0),
        specialBonus: z.number().finite().min(0).default(0),
        pf: z.number().finite().min(0).default(0),
        professionalTax: z.number().finite().min(0).default(0),
        tds: z.number().finite().min(0).default(0),
        esic: z.number().finite().min(0).default(0),
        securityDeposit: z.number().finite().min(0).default(0),
        autoSecurityDeposit: z.boolean().optional(),
      })
      .optional(),
    role: z.enum([
      'admin', 'sr_dmm', 'jr_dmm', 'sr_pm', 'jr_pm', 'sr_gd', 'jr_gd', 'sr_ve', 'jr_ve', 'sr_vg', 'jr_vg', 'hr_manager', 'client',
    ]).optional(),
    customRoleId: z.string().max(80).nullable().optional(),
    customRoleLabel: z.string().max(80).nullable().optional(),
    seniorUid: z.string().nullable().optional(),
    allowedDepartments: z.array(z.string()).optional(),
    active: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid employee update payload.' });
    return;
  }
  const prevSlug = resolveUserDepartmentSlug(target);
  const nextSlug = parsed.data.departmentSlug || prevSlug;
  const history = [...(target.previousDepartmentHistory || [])];
  const deptChanged = nextSlug !== prevSlug;
  if (deptChanged) {
    history.unshift({ fromSlug: prevSlug, toSlug: nextSlug, changedAt: new Date().toISOString(), changedByUid: actor.uid });
  }
  const nextRole = (parsed.data.role as Role) || target.role;
  let nextAllowed = parsed.data.allowedDepartments
    ? Array.from(new Set([nextSlug, ...parsed.data.allowedDepartments]))
    : deptChanged
      ? [nextSlug]
      : resolveAuthorizedDepartments(target);
  if (nextRole !== 'admin' && nextRole !== 'hr_manager' && nextSlug !== 'hr') {
    nextAllowed = nextAllowed.filter((s) => s !== 'hr');
  }
  const updated = await store.updateUser(target.uid, {
    displayName: parsed.data.displayName?.trim() || target.displayName,
    role: nextRole,
    departmentSlug: nextSlug,
    department: departmentSlugToBaseDept(nextSlug),
    designation: parsed.data.designation?.trim() || target.designation,
    employeeCode: parsed.data.employeeCode !== undefined ? parsed.data.employeeCode.trim() : target.employeeCode,
    dateOfJoining: parsed.data.dateOfJoining !== undefined ? parsed.data.dateOfJoining.trim() : target.dateOfJoining,
    dateOfBirth: parsed.data.dateOfBirth !== undefined ? parsed.data.dateOfBirth.trim() : target.dateOfBirth,
    contactNumber: parsed.data.contactNumber !== undefined ? parsed.data.contactNumber.trim() : target.contactNumber,
    emergencyContactNumber:
      parsed.data.emergencyContactNumber !== undefined
        ? parsed.data.emergencyContactNumber.trim()
        : target.emergencyContactNumber,
    address: parsed.data.address !== undefined ? parsed.data.address.trim() : target.address,
    bankName: parsed.data.bankName !== undefined ? parsed.data.bankName.trim() : target.bankName,
    bankAccountNumber:
      parsed.data.bankAccountNumber !== undefined ? parsed.data.bankAccountNumber.trim() : target.bankAccountNumber,
    ifscCode: parsed.data.ifscCode !== undefined ? parsed.data.ifscCode.trim().toUpperCase() : target.ifscCode,
    isProbation: parsed.data.isProbation !== undefined ? parsed.data.isProbation : target.isProbation,
    salaryStructure: parsed.data.salaryStructure !== undefined ? parsed.data.salaryStructure : target.salaryStructure,
    customRoleId: parsed.data.customRoleId !== undefined ? parsed.data.customRoleId : target.customRoleId,
    customRoleLabel:
      parsed.data.customRoleLabel !== undefined ? (parsed.data.customRoleLabel?.trim() || null) : target.customRoleLabel,
    allowedDepartments: nextAllowed,
    previousDepartmentHistory: history,
    seniorUid: parsed.data.seniorUid !== undefined ? parsed.data.seniorUid : target.seniorUid,
    active: parsed.data.active !== undefined ? parsed.data.active : target.active,
    ...(parsed.data.role && parsed.data.role !== target.role ? { permissions: defaultPermissionsForRole(nextRole) } : {}),
  });
  await store.addAudit({
    category: 'permission',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: target.uid,
    message: deptChanged
      ? `HR reassigned ${target.displayName}: ${prevSlug} → ${nextSlug}.`
      : `HR updated employee "${target.displayName}".`,
  });
  res.json({ employee: sanitizeUser(updated!) });
});

app.delete('/api/hr/employees/:uid', requireHrOrAdmin, async (req, res) => {
  const actor = req.user!;
  const uid = String(req.params.uid);
  if (uid === actor.uid) {
    res.status(400).json({ error: 'You cannot delete your own active account.' });
    return;
  }
  const target = await store.getUser(uid);
  if (!target) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  if (target.role === 'admin' && actor.role !== 'admin') {
    res.status(403).json({ error: 'Only Admin can delete Admin accounts.' });
    return;
  }
  await store.deleteUser(target.uid);
  await store.addAudit({
    category: 'security',
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid: target.uid,
    message: `HR deleted employee "${target.displayName}" (${target.email}).`,
  });
  res.json({ ok: true, deletedUid: target.uid });
});

app.put('/api/hr/employees/:uid/notice-period', requireHrOrAdmin, async (req, res) => {
  await applyEmployeeNoticePeriod(req.user!, String(req.params.uid), req.body, res);
});

app.delete('/api/hr/employees/:uid/notice-period', requireHrOrAdmin, async (req, res) => {
  await clearEmployeeNoticePeriod(req.user!, String(req.params.uid), res);
});

app.get('/api/hr/overview', async (req, res) => {
  const actor = req.user!;
  if (actor.role !== 'admin' && actor.role !== 'hr_manager') {
    await store.addAudit({
      category: 'security',
      actorUid: actor.uid,
      actorRole: actor.role,
      message: `FIREWALL BLOCKED: ${ROLE_META[actor.role].short} attempted to access confidential HR module.`,
    });
    res.status(403).json({
      error: 'STRICT HR FIREWALL (403): Only HR Manager and Admin / Super Admin can access confidential HR data.',
    });
    return;
  }
  const users = await store.listUsers();
  res.json({
    pillars: [
      { id: 1, group: 'Employee Lifecycle', title: 'Recruitment', status: 'Active' },
      { id: 2, group: 'Employee Lifecycle', title: 'Employee Onboarding', status: 'Active' },
      { id: 3, group: 'Attendance, Leave & Payroll', title: 'Attendance Tracking', status: 'Active' },
      { id: 4, group: 'Attendance, Leave & Payroll', title: 'Leave Management', status: 'Active' },
      { id: 5, group: 'Attendance, Leave & Payroll', title: 'Salary & Payroll (Locked)', status: 'Confidential' },
      { id: 6, group: 'Employee Lifecycle', title: 'Employee Records (Confidential)', status: 'Confidential' },
      { id: 7, group: 'Culture, Training & Policies', title: 'Performance Management', status: 'Active' },
      { id: 8, group: 'Culture, Training & Policies', title: 'Employee Engagement', status: 'Active' },
      { id: 9, group: 'Culture, Training & Policies', title: 'Conflict Management (Private)', status: 'Confidential' },
      { id: 10, group: 'Culture, Training & Policies', title: 'Training & Development', status: 'Active' },
      { id: 11, group: 'Culture, Training & Policies', title: 'Company Policies', status: 'Active' },
      { id: 12, group: 'Employee Lifecycle', title: 'Exit Management', status: 'Confidential' },
    ],
    headcount: users.filter((u) => u.role !== 'client').length,
  });
});

// Guard listen so tests can import { app } cleanly without port conflicts
const isMainModule = process.argv[1]?.endsWith('index.js') || process.argv[1]?.endsWith('index.ts');
if (isMainModule) {
  (async () => {
    const mongoConnected = await initMongo();
    if (mongoConnected) {
      await store.seedMongoIfEmpty();
    }
    const server = app.listen(PORT, () => {
      const mode = store.getMode();
      const dbLabel = mode === 'mongodb' ? `mongodb:${store.getMongoDbName()}` : mode;
      console.log(`AdsVentures Lab V2 API listening on http://localhost:${PORT} (mode: ${dbLabel})`);
    });
    const shutdown = async () => {
      await closeMongo();
      server.close(() => process.exit(0));
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  })();
}
