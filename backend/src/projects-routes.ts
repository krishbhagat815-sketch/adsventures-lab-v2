import { Router } from 'express';
import { z } from 'zod';
import {
  DELAY_REASON_OPTIONS,
  MANUAL_COMPLETION_REASON_OPTIONS,
  NotificationRecord,
  NotificationType,
  ProjectComputedStats,
  ProjectDelayRecord,
  ProjectManualCompletionAudit,
  ProductionSheetRow,
  ProjectRecord,
  ProjectReelCalendarEvent,
  ProjectReelItem,
  ProjectsDashboardCounts,
  ProjectStatus,
  ProjectSummaryView,
  REEL_PRODUCTION_STAGES,
  ReelStage,
  ROLE_META,
  Role,
  UserProfile,
  isReelFloorPlanNamed,
  todayIstDateKey,
} from '../../shared/types.js';
import { store } from './store.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function addDaysToKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffDaysKeys(fromKey: string, toKey: string): number {
  const [fy, fm, fd] = fromKey.split('-').map(Number);
  const [ty, tm, td] = toKey.split('-').map(Number);
  return Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000
  );
}

/**
 * Standard 15-day production cycle:
 * Start Date: 1 Jan -> Production Duration: 15 days -> Production Deadline: 15 Jan -> First Publishing Date: 16 Jan.
 */
export function computeProjectDates(startDate: string, durationDays = 15): {
  productionDurationDays: number;
  productionDeadline: string;
  firstPublishingDate: string;
} {
  const safeDuration = Math.max(1, Math.min(365, Math.round(durationDays)));
  const productionDeadline = addDaysToKey(startDate, safeDuration - 1);
  const firstPublishingDate = addDaysToKey(productionDeadline, 1);
  return {
    productionDurationDays: safeDuration,
    productionDeadline,
    firstPublishingDate,
  };
}

function isProductionReadyOrBeyond(stage: ReelStage): boolean {
  return ['approved', 'ready_for_publishing', 'uploaded', 'completed'].includes(stage);
}

function isReelDone(reel: ProjectReelItem): boolean {
  return reel.uploadStatus === 'Completed' && reel.stage === 'completed';
}

/**
 * Strict sequential workflow status mapper:
 * Order: 1) Scripting / Sub Content -> 2) Shooting -> 3) Editing / Designer -> 4) Review / Approval -> 5) Upload / Publishing.
 * - All stages BEFORE the active/completed step are automatically marked Completed / Approved.
 * - All stages AFTER the active step stay strictly Pending (never In Progress or Completed after an incomplete stage).
 */
function statusFieldsForStage(stage: ReelStage): Partial<ProjectReelItem> {
  switch (stage) {
    case 'script_pending':
      return {
        scriptStatus: 'Pending',
        shootingStatus: 'Pending',
        editingStatus: 'Pending',
        reviewStatus: 'Pending',
        finalApprovalStatus: 'Pending',
        uploadStatus: 'Pending',
      };
    case 'script_in_progress':
      return {
        scriptStatus: 'In Progress',
        shootingStatus: 'Pending',
        editingStatus: 'Pending',
        reviewStatus: 'Pending',
        finalApprovalStatus: 'Pending',
        uploadStatus: 'Pending',
      };
    case 'script_completed':
    case 'shooting_pending':
      return {
        scriptStatus: 'Completed',
        shootingStatus: 'Pending',
        editingStatus: 'Pending',
        reviewStatus: 'Pending',
        finalApprovalStatus: 'Pending',
        uploadStatus: 'Pending',
      };
    case 'shooting_completed':
      return {
        scriptStatus: 'Completed',
        shootingStatus: 'Completed',
        editingStatus: 'Pending',
        reviewStatus: 'Pending',
        finalApprovalStatus: 'Pending',
        uploadStatus: 'Pending',
      };
    case 'editing_in_progress':
      return {
        scriptStatus: 'Completed',
        shootingStatus: 'Completed',
        editingStatus: 'In Progress',
        reviewStatus: 'Pending',
        finalApprovalStatus: 'Pending',
        uploadStatus: 'Pending',
      };
    case 'editing_completed':
      return {
        scriptStatus: 'Completed',
        shootingStatus: 'Completed',
        editingStatus: 'Completed',
        reviewStatus: 'Pending',
        finalApprovalStatus: 'Pending',
        uploadStatus: 'Pending',
      };
    case 'review_pending':
      return {
        scriptStatus: 'Completed',
        shootingStatus: 'Completed',
        editingStatus: 'Completed',
        reviewStatus: 'Pending',
        finalApprovalStatus: 'Pending',
        uploadStatus: 'Pending',
      };
    case 'revision_required':
      return {
        scriptStatus: 'Completed',
        shootingStatus: 'Completed',
        editingStatus: 'Completed',
        reviewStatus: 'Revision Required',
        finalApprovalStatus: 'Pending',
        uploadStatus: 'Pending',
      };
    case 'approved':
      return {
        scriptStatus: 'Completed',
        shootingStatus: 'Completed',
        editingStatus: 'Completed',
        reviewStatus: 'Approved',
        finalApprovalStatus: 'Approved',
        uploadStatus: 'Pending',
      };
    case 'ready_for_publishing':
      return {
        scriptStatus: 'Completed',
        shootingStatus: 'Completed',
        editingStatus: 'Completed',
        reviewStatus: 'Approved',
        finalApprovalStatus: 'Approved',
        uploadStatus: 'Ready',
      };
    case 'uploaded':
    case 'completed':
      return {
        scriptStatus: 'Completed',
        shootingStatus: 'Completed',
        editingStatus: 'Completed',
        reviewStatus: 'Approved',
        finalApprovalStatus: 'Approved',
        uploadStatus: 'Completed',
      };
    case 'delayed':
    default:
      return {};
  }
}

export function computeProjectStats(
  project: ProjectRecord,
  reels: ProjectReelItem[],
  todayStr: string
): ProjectComputedStats {
  const totalProductionDays = Math.max(1, project.productionDurationDays || 15);
  const elapsed = diffDaysKeys(project.startDate, todayStr) + 1;
  const daysCompleted = Math.max(0, Math.min(totalProductionDays, elapsed));
  const remainingDays = Math.max(0, diffDaysKeys(todayStr, project.productionDeadline));

  const totalReels = Math.max(project.totalReels, reels.length);
  const completedReels = reels.filter(isReelDone).length;
  const productionReadyReels = reels.filter((r) => isProductionReadyOrBeyond(r.stage)).length;
  const delayedReels = reels.filter(
    (r) =>
      r.stage === 'delayed' ||
      (!isReelDone(r) && (r.expectedCompletionDate || r.deadline) < todayStr)
  ).length;
  const pendingReels = Math.max(0, totalReels - completedReels);

  const productionProgressPct =
    totalReels > 0 ? Math.round((productionReadyReels / totalReels) * 100) : 0;
  const uploadProgressPct =
    totalReels > 0 ? Math.round((completedReels / totalReels) * 100) : 0;

  const isClosed = project.status === 'completed' || project.status === 'manually_completed';
  const isOverdue = !isClosed && todayStr > project.productionDeadline && productionReadyReels < totalReels;

  return {
    totalProductionDays,
    daysCompleted,
    remainingDays,
    totalReels,
    completedReels,
    productionReadyReels,
    pendingReels,
    delayedReels,
    productionProgressPct,
    uploadProgressPct,
    isOverdue,
  };
}

function enrichProjectSummary(
  project: ProjectRecord,
  reels: ProjectReelItem[],
  userMap: Map<string, UserProfile>,
  todayStr: string
): ProjectSummaryView {
  const stats = computeProjectStats(project, reels, todayStr);
  const isClosed = project.status === 'completed' || project.status === 'manually_completed';
  const effectiveStatus: ProjectStatus =
    !isClosed && (stats.isOverdue || stats.delayedReels > 0) ? 'delayed' : project.status;
  return {
    ...project,
    status: effectiveStatus,
    stats,
    assignedSrPmName: project.assignedSrPmUid ? userMap.get(project.assignedSrPmUid)?.displayName || null : null,
    assignedJrPmName: project.assignedJrPmUid ? userMap.get(project.assignedJrPmUid)?.displayName || null : null,
    assignedDmmName: project.assignedDmmUid ? userMap.get(project.assignedDmmUid)?.displayName || null : null,
    assignedVeName: project.assignedVeUid ? userMap.get(project.assignedVeUid)?.displayName || null : null,
    assignedGdName: project.assignedGdUid ? userMap.get(project.assignedGdUid)?.displayName || null : null,
    assignedVgName: project.assignedVgUid ? userMap.get(project.assignedVgUid)?.displayName || null : null,
  };
}

export function canCreateOrManageProjects(actor: UserProfile): boolean {
  return actor.role === 'admin' || actor.role === 'sr_pm';
}

export function canCreateProject(actor: UserProfile): boolean {
  return actor.role === 'admin' || actor.role === 'sr_pm' || actor.role === 'jr_pm';
}

export function isUserAssignedToProject(actor: UserProfile, project: ProjectRecord): boolean {
  return [
    project.assignedSrPmUid,
    project.assignedJrPmUid,
    project.assignedDmmUid,
    project.assignedVeUid,
    project.assignedGdUid,
    project.assignedVgUid,
    project.createdByUid,
  ].includes(actor.uid);
}

export function canViewProject(
  actor: UserProfile,
  project: ProjectRecord,
  projectReels: ProjectReelItem[],
  hasTaskInProject: boolean
): boolean {
  if (actor.role === 'client') return false;
  if (actor.role === 'hr_manager' || actor.department === 'hr' || actor.departmentSlug === 'hr') return false;
  if (actor.role === 'admin' || actor.role === 'sr_pm' || actor.role === 'jr_pm') return true;
  if (isUserAssignedToProject(actor, project)) return true;
  if (projectReels.some((r) => r.assignedEmployeeUid === actor.uid)) return true;
  return hasTaskInProject;
}

function canUpdateReelStage(actor: UserProfile, reel: ProjectReelItem, nextStage: ReelStage): boolean {
  if (actor.role === 'admin' || actor.role === 'sr_pm' || actor.role === 'jr_pm') return true;
  if (actor.role === 'sr_dmm' || actor.role === 'jr_dmm') {
    return ['script_pending', 'script_in_progress', 'script_completed', 'uploaded', 'completed', 'delayed'].includes(nextStage);
  }
  if (actor.role === 'sr_vg' || actor.role === 'jr_vg') {
    return ['shooting_pending', 'shooting_completed', 'delayed'].includes(nextStage);
  }
  if (actor.role === 'sr_ve' || actor.role === 'jr_ve' || actor.role === 'sr_gd' || actor.role === 'jr_gd') {
    return ['editing_in_progress', 'editing_completed', 'review_pending', 'delayed'].includes(nextStage);
  }
  return reel.assignedEmployeeUid === actor.uid && nextStage === 'delayed';
}

function canMarkUploadDone(actor: UserProfile): boolean {
  return (
    actor.role === 'admin' ||
    actor.role === 'sr_dmm' ||
    actor.role === 'jr_dmm' ||
    actor.role === 'sr_pm' ||
    actor.role === 'jr_pm'
  );
}

async function createProjNotif(input: {
  recipientUid: string;
  type: NotificationType;
  title: string;
  message: string;
  projectId: string;
  projectName: string;
  reelNumber?: number | null;
  dedupeKey?: string;
}): Promise<void> {
  if (input.dedupeKey) {
    const existing = await store.listNotificationsForUser(input.recipientUid);
    if (existing.some((n) => n.dedupeKey === input.dedupeKey)) return;
  }
  const n: NotificationRecord = {
    id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    recipientUid: input.recipientUid,
    type: input.type,
    title: input.title,
    message: input.message,
    projectId: input.projectId,
    projectName: input.projectName,
    reelNumber: input.reelNumber ?? null,
    dedupeKey: input.dedupeKey ?? null,
    read: false,
    readAt: null,
    createdAt: new Date().toISOString(),
  };
  await store.saveNotification(n);
}

async function getManagerRecipients(project: ProjectRecord, users: UserProfile[]): Promise<string[]> {
  const ids = new Set<string>();
  for (const u of users) {
    if (!u.active) continue;
    if (u.role === 'admin' || u.role === 'sr_pm' || u.role === 'jr_pm') ids.add(u.uid);
  }
  if (project.assignedSrPmUid) ids.add(project.assignedSrPmUid);
  if (project.assignedJrPmUid) ids.add(project.assignedJrPmUid);
  return Array.from(ids);
}

export function createProjectsRouter(): Router {
  const router = Router();

  // Lightweight project list for Assign New Task dropdown (non-HR internal users)
  router.get('/options', async (req, res) => {
    const actor = req.user!;
    if (actor.role === 'client' || actor.role === 'hr_manager') {
      res.json({ projects: [] });
      return;
    }
    const [allProjects, allReels, allTasks] = await Promise.all([
      store.listProjects(),
      store.listProjectReels(),
      store.listTasks(),
    ]);
    const myTaskProjectIds = new Set(
      allTasks.filter((t) => t.assigneeUid === actor.uid && t.projectId).map((t) => t.projectId!)
    );
    const reelsByProj = new Map<string, ProjectReelItem[]>();
    for (const r of allReels) {
      const list = reelsByProj.get(r.projectId) || [];
      list.push(r);
      reelsByProj.set(r.projectId, list);
    }
    const visible = allProjects
      .filter((p) => p.status !== 'completed' && p.status !== 'manually_completed')
      .filter((p) => canViewProject(actor, p, reelsByProj.get(p.id) || [], myTaskProjectIds.has(p.id)))
      .map((p) => ({
        id: p.id,
        name: p.name,
        clientName: p.clientName,
        startDate: p.startDate,
        productionDeadline: p.productionDeadline,
        firstPublishingDate: p.firstPublishingDate,
        totalReels: p.totalReels,
        status: p.status,
        reels: (reelsByProj.get(p.id) || []).map((r) => ({
          id: r.id,
          reelNumber: r.reelNumber,
          title: r.title,
          contentType: r.contentType === 'post' ? 'post' : 'reel',
          stage: r.stage,
          deadline: r.deadline,
        })),
      }));
    res.json({ projects: visible });
  });

  // Scheduled Reel/Post Upload Dates from Floor Plan -> Calendar auto-sync
  router.get('/calendar-events', async (req, res) => {
    const actor = req.user!;
    if (actor.role === 'client' || actor.role === 'hr_manager' || actor.department === 'hr' || actor.departmentSlug === 'hr') {
      res.json({ events: [] as ProjectReelCalendarEvent[] });
      return;
    }
    const [allProjects, allReels, allTasks] = await Promise.all([
      store.listProjects(),
      store.listProjectReels(),
      store.listTasks(),
    ]);
    const myTaskProjectIds = new Set(
      allTasks.filter((t) => t.assigneeUid === actor.uid && t.projectId).map((t) => t.projectId!)
    );
    const reelsByProj = new Map<string, ProjectReelItem[]>();
    for (const r of allReels) {
      const list = reelsByProj.get(r.projectId) || [];
      list.push(r);
      reelsByProj.set(r.projectId, list);
    }

    const isPmOrAdmin = actor.role === 'admin' || actor.role === 'sr_pm' || actor.role === 'jr_pm';
    const events: ProjectReelCalendarEvent[] = [];
    for (const p of allProjects) {
      const pReels = reelsByProj.get(p.id) || [];
      if (!isPmOrAdmin && !canViewProject(actor, p, pReels, myTaskProjectIds.has(p.id))) continue;
      for (const r of pReels) {
        const uploadedDate =
          r.scheduledUploadDate && DATE_RE.test(r.scheduledUploadDate)
            ? r.scheduledUploadDate
            : r.uploadedAt && DATE_RE.test(r.uploadedAt.slice(0, 10))
              ? r.uploadedAt.slice(0, 10)
              : null;
        if (!uploadedDate) continue;
        events.push({
          id: `reel_up_${r.id}`,
          projectId: p.id,
          projectName: p.name,
          clientName: p.clientName,
          reelId: r.id,
          reelNumber: r.reelNumber,
          contentType: r.contentType === 'post' ? 'post' : 'reel',
          title: r.title,
          uploadDate: uploadedDate,
          stage: r.stage,
          assignedEmployeeRole: r.assignedEmployeeRole ?? null,
          assignedEmployeeName: r.assignedEmployeeName ?? null,
          done: isReelDone(r),
        });
      }
    }
    events.sort((a, b) => a.uploadDate.localeCompare(b.uploadDate) || a.reelNumber - b.reelNumber);
    res.json({ events });
  });

  // List Projects + Dashboard Summary Cards + Automatic Deadline Reminders
  router.get('/', async (req, res) => {
    const actor = req.user!;
    if (actor.role === 'client' || actor.role === 'hr_manager') {
      res.status(403).json({ error: 'Projects module is restricted to authorized operations teams.' });
      return;
    }
    const todayStr = todayIstDateKey();
    const [allProjects, allReels, allTasks, allUsers] = await Promise.all([
      store.listProjects(),
      store.listProjectReels(),
      store.listTasks(),
      store.listUsers(),
    ]);
    const userMap = new Map(allUsers.map((u) => [u.uid, u]));
    const myTaskProjectIds = new Set(
      allTasks.filter((t) => t.assigneeUid === actor.uid && t.projectId).map((t) => t.projectId!)
    );
    const reelsByProj = new Map<string, ProjectReelItem[]>();
    for (const r of allReels) {
      const list = reelsByProj.get(r.projectId) || [];
      list.push(r);
      reelsByProj.set(r.projectId, list);
    }

    const visibleProjects = allProjects
      .filter((p) => canViewProject(actor, p, reelsByProj.get(p.id) || [], myTaskProjectIds.has(p.id)))
      .map((p) => enrichProjectSummary(p, reelsByProj.get(p.id) || [], userMap, todayStr));

    // Automatic daily deadline reminders to Admin, Sr. PM & Jr. PM for projects due in <= 2 days or overdue
    for (const p of visibleProjects) {
      if (p.status === 'completed' || p.status === 'manually_completed') continue;
      if (p.stats.remainingDays <= 2 && p.stats.productionReadyReels < p.stats.totalReels) {
        const managers = await getManagerRecipients(p, allUsers);
        const label = p.stats.isOverdue
          ? `OVERDUE (${p.productionDeadline})`
          : p.stats.remainingDays === 0
            ? 'Due TODAY'
            : `Due in ${p.stats.remainingDays} day(s)`;
        for (const uid of managers) {
          await createProjNotif({
            recipientUid: uid,
            type: 'deadline_approaching',
            title: `Production Deadline Alert — ${p.name}`,
            message: `${p.name} (${p.id}) is ${label}. ${p.stats.productionReadyReels}/${p.stats.totalReels} reels production-ready.`,
            projectId: p.id,
            projectName: p.name,
            dedupeKey: `proj_deadline:${p.id}:${uid}:${todayStr}`,
          });
        }
      }
    }

    const counts: ProjectsDashboardCounts = {
      totalProjects: visibleProjects.length,
      activeProjects: visibleProjects.filter((p) => !['completed', 'manually_completed'].includes(p.status)).length,
      inProduction: visibleProjects.filter((p) => ['planning', 'active', 'in_production'].includes(p.status)).length,
      productionReady: visibleProjects.filter((p) => p.status === 'production_ready').length,
      publishing: visibleProjects.filter((p) => p.status === 'publishing').length,
      completed: visibleProjects.filter((p) => p.status === 'completed').length,
      manuallyCompleted: visibleProjects.filter((p) => p.status === 'manually_completed').length,
      delayedProjects: visibleProjects.filter((p) => p.status === 'delayed' || p.stats.isOverdue || p.stats.delayedReels > 0).length,
    };

    res.json({ projects: visibleProjects, counts, today: todayStr });
  });

  // Create New Project (Admin, Sr. PM & Jr. PM)
  router.post('/', async (req, res) => {
    const actor = req.user!;
    if (!canCreateProject(actor)) {
      res.status(403).json({ error: 'Only Admin, Sr. Project Manager, or Jr. Project Manager can create new projects.' });
      return;
    }

    const schema = z.object({
      name: z.string().trim().min(2, 'Project Name is required.').max(140),
      clientName: z.string().trim().min(1, 'Client Name is required.').max(120),
      description: z.string().trim().max(4000).default(''),
      startDate: z.string().regex(DATE_RE, 'Valid Project Start Date (YYYY-MM-DD) is required.'),
      productionDurationDays: z.number().int().min(1).max(365).default(15),
      totalReels: z.number().int().min(0).max(100).optional(),
      reelCount: z.number().int().min(0).max(100).optional(),
      postCount: z.number().int().min(0).max(100).default(0),
      assignedSrPmUid: z.string().nullable().optional(),
      assignedJrPmUid: z.string().nullable().optional(),
      assignedDmmUid: z.string().nullable().optional(),
      assignedVeUid: z.string().nullable().optional(),
      assignedGdUid: z.string().nullable().optional(),
      assignedVgUid: z.string().nullable().optional(),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
      status: z
        .enum(['planning', 'active', 'in_production', 'production_ready', 'publishing', 'delayed'])
        .default('active'),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid project data.' });
      return;
    }

    const finalPostCount = parsed.data.postCount ?? 0;
    const finalReelCount =
      parsed.data.reelCount !== undefined
        ? parsed.data.reelCount
        : parsed.data.totalReels !== undefined
          ? parsed.data.totalReels
          : 0;
    const totalDeliverables = finalReelCount + finalPostCount;
    if (totalDeliverables < 1 || totalDeliverables > 100) {
      res.status(400).json({ error: 'Total Reels + Posts must be between 1 and 100.' });
      return;
    }

    const allProjects = await store.listProjects();
    const year = parsed.data.startDate.slice(0, 4);
    const seq = String(allProjects.length + 1).padStart(3, '0');
    const randSuffix = Math.random().toString(36).slice(2, 4).toUpperCase();
    const projectId = `AVL-PRJ-${year}-${seq}-${randSuffix}`;

    const dates = computeProjectDates(parsed.data.startDate, parsed.data.productionDurationDays);
    const now = new Date().toISOString();
    const project: ProjectRecord = {
      id: projectId,
      name: parsed.data.name,
      clientName: parsed.data.clientName,
      description: parsed.data.description,
      startDate: parsed.data.startDate,
      productionDurationDays: dates.productionDurationDays,
      productionDeadline: dates.productionDeadline,
      firstPublishingDate: dates.firstPublishingDate,
      totalReels: totalDeliverables,
      reelCount: finalReelCount,
      postCount: finalPostCount,
      assignedSrPmUid: parsed.data.assignedSrPmUid || (actor.role === 'sr_pm' ? actor.uid : null),
      assignedJrPmUid: parsed.data.assignedJrPmUid || (actor.role === 'jr_pm' ? actor.uid : null),
      assignedDmmUid: parsed.data.assignedDmmUid || null,
      assignedVeUid: parsed.data.assignedVeUid || null,
      assignedGdUid: parsed.data.assignedGdUid || null,
      assignedVgUid: parsed.data.assignedVgUid || null,
      priority: parsed.data.priority,
      status: parsed.data.status,
      completionType: null,
      completedAt: null,
      manualCompletionAudit: null,
      createdByUid: actor.uid,
      createdByName: actor.displayName,
      createdAt: now,
      updatedAt: now,
    };

    await store.saveProject(project);

    const allUsers = await store.listUsers();
    const userMap = new Map(allUsers.map((u) => [u.uid, u]));
    const defaultEditorUid = project.assignedVeUid || project.assignedGdUid || null;
    const defaultEditor = defaultEditorUid ? userMap.get(defaultEditorUid) : undefined;

    // Automatically create N reel production tracking entries (evenly distributed within the 15-day production window)
    const createdReels: ProjectReelItem[] = [];
    for (let i = 1; i <= project.totalReels; i += 1) {
      const offsetDays = Math.min(
        project.productionDurationDays - 1,
        Math.floor(((i - 1) / Math.max(1, project.totalReels)) * project.productionDurationDays)
      );
      const reelDeadlineOffset = Math.min(
        project.productionDurationDays - 1,
        Math.max(offsetDays, Math.ceil((i / Math.max(1, project.totalReels)) * project.productionDurationDays) - 1)
      );
      const reelStart = addDaysToKey(project.startDate, offsetDays);
      const reelDeadline = addDaysToKey(project.startDate, reelDeadlineOffset);
      const reelNumStr = String(i).padStart(2, '0');
      const isPost = i > finalReelCount;
      const itemLabel = isPost
        ? `Post ${String(i - finalReelCount).padStart(2, '0')}`
        : `Reel ${reelNumStr}`;
      const reel: ProjectReelItem = {
        id: `${project.id}_R${reelNumStr}`,
        projectId: project.id,
        reelNumber: i,
        title: itemLabel,
        contentType: isPost ? 'post' : 'reel',
        stage: 'script_pending',
        scriptStatus: 'Pending',
        shootingStatus: 'Pending',
        editingStatus: 'Pending',
        reviewStatus: 'Pending',
        finalApprovalStatus: 'Pending',
        uploadStatus: 'Pending',
        assignedEmployeeUid: defaultEditor?.uid || null,
        assignedEmployeeName: defaultEditor?.displayName || null,
        assignedEmployeeRole: (defaultEditor?.role as Role) || null,
        startDate: reelStart,
        deadline: reelDeadline,
        expectedCompletionDate: null,
        uploadedAt: null,
        uploadedByUid: null,
        uploadedByName: null,
        delayHistory: [],
        history: [
          {
            id: `rh_${Date.now()}_${i}`,
            action: `${itemLabel} tracker initialized`,
            stage: 'script_pending',
            actorUid: actor.uid,
            actorName: actor.displayName,
            actorRole: actor.role,
            timestamp: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      await store.saveProjectReel(reel);
      createdReels.push(reel);
    }

    const breakdownLabel =
      finalPostCount > 0 ? `${finalReelCount} reels + ${finalPostCount} posts` : `${project.totalReels} reels`;
    await store.addProjectActivity({
      projectId: project.id,
      category: 'project',
      action: `Project created (${breakdownLabel}, ${project.productionDurationDays}-day cycle)`,
      details: `Start: ${project.startDate} · Deadline: ${project.productionDeadline} · 1st Publishing: ${project.firstPublishingDate}`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
    });

    // Notify all assigned team members + Admin/PMs
    const recipients = new Set<string>(await getManagerRecipients(project, allUsers));
    for (const uid of [
      project.assignedSrPmUid,
      project.assignedJrPmUid,
      project.assignedDmmUid,
      project.assignedVeUid,
      project.assignedGdUid,
      project.assignedVgUid,
    ]) {
      if (uid) recipients.add(uid);
    }
    recipients.delete(actor.uid);
    for (const uid of recipients) {
      await createProjNotif({
        recipientUid: uid,
        type: 'project_created',
        title: `New Project: ${project.name}`,
        message: `${actor.displayName} created "${project.name}" (${project.id}) for ${project.clientName}. ${project.totalReels} reels due by ${project.productionDeadline}.`,
        projectId: project.id,
        projectName: project.name,
        dedupeKey: `proj_created:${project.id}:${uid}`,
      });
    }

    res.status(201).json({
      project: enrichProjectSummary(project, createdReels, userMap, todayIstDateKey()),
      reels: createdReels,
    });
  });

  // Get Single Project Full Details Bundle (10 tabs)
  router.get('/:id', async (req, res) => {
    const actor = req.user!;
    const projectId = String(req.params.id);
    const project = await store.getProject(projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const [reels, allTasks, allUsers, activities, myNotifs] = await Promise.all([
      store.listProjectReels(projectId),
      store.listTasks(),
      store.listUsers(),
      store.listProjectActivities(projectId),
      actor.role === 'admin' ? store.listAllNotifications() : store.listNotificationsForUser(actor.uid),
    ]);

    const projectTasks = allTasks.filter((t) => t.projectId === projectId);
    const hasTask = projectTasks.some((t) => t.assigneeUid === actor.uid);
    if (!canViewProject(actor, project, reels, hasTask)) {
      res.status(403).json({ error: 'You are not authorized to view this project.' });
      return;
    }

    const userMap = new Map(allUsers.map((u) => [u.uid, u]));
    const summary = enrichProjectSummary(project, reels, userMap, todayIstDateKey());

    const teamMap = new Map<string, { uid: string; displayName: string; email: string; role: Role; designation?: string; departmentSlug?: string; assignmentLabel: string; avatarUrl?: string | null }>();
    const addTeam = (uid: string | null | undefined, label: string) => {
      if (!uid) return;
      const u = userMap.get(uid);
      if (!u) return;
      if (actor.role !== 'admin' && u.role === 'admin') return;
      const existing = teamMap.get(uid);
      if (existing) {
        if (!existing.assignmentLabel.includes(label)) existing.assignmentLabel += `, ${label}`;
      } else {
        teamMap.set(uid, {
          uid: u.uid,
          displayName: u.displayName,
          email: u.email,
          role: u.role,
          designation: u.designation,
          departmentSlug: u.departmentSlug,
          assignmentLabel: label,
          avatarUrl: u.avatarUrl || null,
        });
      }
    };
    addTeam(project.assignedSrPmUid, 'Sr. PM');
    addTeam(project.assignedJrPmUid, 'Jr. PM');
    addTeam(project.assignedDmmUid, 'Digital Marketing');
    addTeam(project.assignedVeUid, 'Video Editor');
    addTeam(project.assignedGdUid, 'Graphic Designer');
    addTeam(project.assignedVgUid, 'Videographer');
    for (const t of projectTasks) addTeam(t.assigneeUid, 'Task Assignee');

    const delays: ProjectDelayRecord[] = [];
    for (const r of reels) {
      for (const d of r.delayHistory || []) delays.push(d);
    }
    delays.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const projectNotifs = myNotifs.filter((n) => n.projectId === projectId);

    res.json({
      project: summary,
      teamMembers: Array.from(teamMap.values()),
      tasks: projectTasks,
      reels,
      delays,
      notifications: projectNotifs,
      activities,
    });
  });

  // Edit Project Details (Admin, Sr. PM, or Jr. PM for own/assigned project; preserves existing reels/history)
  router.patch('/:id', async (req, res) => {
    const actor = req.user!;
    const project = await store.getProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const canEdit =
      canCreateOrManageProjects(actor) ||
      (actor.role === 'jr_pm' && (project.createdByUid === actor.uid || project.assignedJrPmUid === actor.uid));
    if (!canEdit) {
      res.status(403).json({ error: 'Only Admin, Sr. PM, or the assigned Jr. PM can edit this project.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(2).max(140).optional(),
      clientName: z.string().trim().min(1).max(120).optional(),
      description: z.string().trim().max(4000).optional(),
      startDate: z.string().regex(DATE_RE).optional(),
      productionDurationDays: z.number().int().min(1).max(365).optional(),
      totalReels: z.number().int().min(1).max(100).optional(),
      assignedSrPmUid: z.string().nullable().optional(),
      assignedJrPmUid: z.string().nullable().optional(),
      assignedDmmUid: z.string().nullable().optional(),
      assignedVeUid: z.string().nullable().optional(),
      assignedGdUid: z.string().nullable().optional(),
      assignedVgUid: z.string().nullable().optional(),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
      status: z.enum(['planning', 'active', 'in_production', 'production_ready', 'publishing', 'delayed']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid project update.' });
      return;
    }
    const nextStart = parsed.data.startDate || project.startDate;
    const nextDur = parsed.data.productionDurationDays || project.productionDurationDays;
    const dates = computeProjectDates(nextStart, nextDur);
    const now = new Date().toISOString();

    const deadlineChanged = dates.productionDeadline !== project.productionDeadline;
    const updated: ProjectRecord = {
      ...project,
      ...parsed.data,
      startDate: nextStart,
      productionDurationDays: dates.productionDurationDays,
      productionDeadline: dates.productionDeadline,
      firstPublishingDate: dates.firstPublishingDate,
      updatedAt: now,
    };
    await store.saveProject(updated);

    // If totalReels increased, append new reels cleanly (NEVER delete existing reels!)
    const existingReels = await store.listProjectReels(project.id);
    if (updated.totalReels > existingReels.length) {
      for (let i = existingReels.length + 1; i <= updated.totalReels; i += 1) {
        const reelNumStr = String(i).padStart(2, '0');
        const newReel: ProjectReelItem = {
          id: `${project.id}_R${reelNumStr}`,
          projectId: project.id,
          reelNumber: i,
          title: `Reel ${reelNumStr}`,
          stage: 'script_pending',
          scriptStatus: 'Pending',
          shootingStatus: 'Pending',
          editingStatus: 'Pending',
          reviewStatus: 'Pending',
          finalApprovalStatus: 'Pending',
          uploadStatus: 'Pending',
          assignedEmployeeUid: updated.assignedVeUid || updated.assignedGdUid || null,
          assignedEmployeeName: null,
          assignedEmployeeRole: null,
          startDate: updated.startDate,
          deadline: updated.productionDeadline,
          delayHistory: [],
          history: [
            {
              id: `rh_${Date.now()}_${i}`,
              action: `Reel ${reelNumStr} added to project tracker`,
              stage: 'script_pending',
              actorUid: actor.uid,
              actorName: actor.displayName,
              actorRole: actor.role,
              timestamp: now,
            },
          ],
          createdAt: now,
          updatedAt: now,
        };
        await store.saveProjectReel(newReel);
        existingReels.push(newReel);
      }
    }

    await store.addProjectActivity({
      projectId: project.id,
      category: 'project',
      action: deadlineChanged ? 'Project updated & deadline changed' : 'Project details updated',
      details: deadlineChanged
        ? `Deadline changed: ${project.productionDeadline} -> ${updated.productionDeadline}`
        : `Updated by ${actor.displayName}`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
    });

    const allUsers = await store.listUsers();
    const userMap = new Map(allUsers.map((u) => [u.uid, u]));
    res.json({ project: enrichProjectSummary(updated, existingReels, userMap, todayIstDateKey()) });
  });

  // Update Reel Production Entry (stage, title, assigned employee, dates) — Role-enforced!
  router.patch('/:id/reels/:reelId', async (req, res) => {
    const actor = req.user!;
    const project = await store.getProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const reel = await store.getProjectReel(String(req.params.reelId));
    if (!reel || reel.projectId !== project.id) {
      res.status(404).json({ error: 'Reel not found in this project.' });
      return;
    }

    const stageKeys = REEL_PRODUCTION_STAGES.map((s) => s.key) as [ReelStage, ...ReelStage[]];
    const schema = z.object({
      title: z.string().trim().min(1).max(160).optional(),
      contentType: z.enum(['reel', 'post']).optional(),
      stage: z.enum(stageKeys).optional(),
      assignedEmployeeUid: z.string().nullable().optional(),
      startDate: z.string().regex(DATE_RE).optional(),
      deadline: z.string().regex(DATE_RE).optional(),
      scheduledUploadDate: z.string().regex(DATE_RE).or(z.literal('')).nullable().optional(),
      note: z.string().max(600).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reel update.' });
      return;
    }

    if (parsed.data.stage && !canUpdateReelStage(actor, reel, parsed.data.stage)) {
      res.status(403).json({
        error: `${ROLE_META[actor.role].short} is not permitted to set stage "${parsed.data.stage.replace(/_/g, ' ')}".`,
      });
      return;
    }
    if ((parsed.data.assignedEmployeeUid !== undefined || parsed.data.deadline !== undefined) && !canCreateOrManageProjects(actor)) {
      res.status(403).json({ error: 'Only Admin or Sr. PM can reassign reels or change reel deadlines.' });
      return;
    }

    const now = new Date().toISOString();
    const allUsers = await store.listUsers();
    const userMap = new Map(allUsers.map((u) => [u.uid, u]));
    const prevStage = reel.stage;

    const updatedReel: ProjectReelItem = {
      ...reel,
      title: parsed.data.title ?? reel.title,
      contentType: parsed.data.contentType ?? reel.contentType,
      floorPlanNamed:
        parsed.data.title !== undefined
          ? parsed.data.title.trim().length > 0 && !/^(reel|post)\s*0*\d+$/i.test(parsed.data.title.trim())
          : reel.floorPlanNamed,
      startDate: parsed.data.startDate ?? reel.startDate,
      deadline: parsed.data.deadline ?? reel.deadline,
      scheduledUploadDate:
        parsed.data.scheduledUploadDate !== undefined
          ? (parsed.data.scheduledUploadDate?.trim() || null)
          : reel.scheduledUploadDate,
      updatedAt: now,
    };

    if (parsed.data.assignedEmployeeUid !== undefined) {
      const emp = parsed.data.assignedEmployeeUid ? userMap.get(parsed.data.assignedEmployeeUid) : undefined;
      updatedReel.assignedEmployeeUid = emp?.uid || null;
      updatedReel.assignedEmployeeName = emp?.displayName || null;
      updatedReel.assignedEmployeeRole = (emp?.role as Role) || null;
    }

    if (parsed.data.stage) {
      Object.assign(updatedReel, statusFieldsForStage(parsed.data.stage));
      updatedReel.stage = parsed.data.stage;
      // Resolve active delay when reel completes!
      if (isProductionReadyOrBeyond(parsed.data.stage) && updatedReel.delayHistory.some((d) => d.status === 'active')) {
        updatedReel.delayHistory = updatedReel.delayHistory.map((d) =>
          d.status === 'active' ? { ...d, status: 'resolved', resolvedAt: now } : d
        );
        const managers = await getManagerRecipients(project, allUsers);
        for (const uid of managers) {
          await createProjNotif({
            recipientUid: uid,
            type: 'reel_completed',
            title: `Delayed Reel Resolved — ${project.name}`,
            message: `Reel ${String(reel.reelNumber).padStart(2, '0')} (${updatedReel.title}) moved to "${parsed.data.stage.replace(/_/g, ' ')}" by ${actor.displayName}.`,
            projectId: project.id,
            projectName: project.name,
            reelNumber: reel.reelNumber,
          });
        }
      }
      const stageLabel = REEL_PRODUCTION_STAGES.find((s) => s.key === parsed.data.stage)?.label || parsed.data.stage;
      updatedReel.history = [
        ...(reel.history || []),
        {
          id: `rh_${Date.now()}`,
          action: `Stage updated: ${prevStage.replace(/_/g, ' ')} -> ${stageLabel}`,
          stage: parsed.data.stage,
          actorUid: actor.uid,
          actorName: actor.displayName,
          actorRole: actor.role,
          note: parsed.data.note || null,
          timestamp: now,
        },
      ];
    }

    await store.saveProjectReel(updatedReel);

    await store.addProjectActivity({
      projectId: project.id,
      category: 'reel',
      action: parsed.data.stage
        ? `Reel ${String(reel.reelNumber).padStart(2, '0')} stage -> ${parsed.data.stage.replace(/_/g, ' ')}`
        : `Reel ${String(reel.reelNumber).padStart(2, '0')} updated`,
      details: parsed.data.note || updatedReel.title,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      reelId: reel.id,
      reelNumber: reel.reelNumber,
    });

    // Auto-update project status when all reels reach Production Ready (without auto-closing before DMM Done!)
    const allReels = await store.listProjectReels(project.id);
    if (project.status !== 'completed' && project.status !== 'manually_completed') {
      const allProdReady = allReels.length >= project.totalReels && allReels.every((r) => isProductionReadyOrBeyond(r.stage));
      if (allProdReady && project.status !== 'production_ready' && project.status !== 'publishing') {
        const nextProj = { ...project, status: 'production_ready' as ProjectStatus, updatedAt: now };
        await store.saveProject(nextProj);
        const managers = await getManagerRecipients(nextProj, allUsers);
        if (nextProj.assignedDmmUid) managers.push(nextProj.assignedDmmUid);
        for (const uid of Array.from(new Set(managers))) {
          await createProjNotif({
            recipientUid: uid,
            type: 'project_production_ready',
            title: `Project Production Ready — ${project.name}`,
            message: `All ${project.totalReels} reels for "${project.name}" are ready! First publishing date: ${project.firstPublishingDate}.`,
            projectId: project.id,
            projectName: project.name,
            dedupeKey: `proj_ready:${project.id}:${uid}`,
          });
        }
        await store.addProjectActivity({
          projectId: project.id,
          category: 'project',
          action: 'All reels production-ready',
          details: `Project moved to Production Ready. 1st publishing scheduled for ${project.firstPublishingDate}.`,
          actorUid: actor.uid,
          actorName: actor.displayName,
          actorRole: actor.role,
        });
      }
    }

    res.json({ reel: updatedReel });
  });

  // Report Delay (Mandatory Expected Completion Date & Mandatory Reason!)
  router.post('/:id/reels/:reelId/report-delay', async (req, res) => {
    const actor = req.user!;
    const project = await store.getProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const reel = await store.getProjectReel(String(req.params.reelId));
    if (!reel || reel.projectId !== project.id) {
      res.status(404).json({ error: 'Reel not found in this project.' });
      return;
    }

    const expectedCompletionDate = typeof req.body?.expectedCompletionDate === 'string' ? req.body.expectedCompletionDate.trim() : '';
    const reasonCategory = typeof req.body?.reasonCategory === 'string' ? req.body.reasonCategory.trim() : '';
    const reasonDetail = typeof req.body?.reasonDetail === 'string' ? req.body.reasonDetail.trim() : '';

    if (!DATE_RE.test(expectedCompletionDate)) {
      res.status(400).json({ error: 'Expected New Completion Date is mandatory (YYYY-MM-DD).' });
      return;
    }
    if (!reasonCategory) {
      res.status(400).json({ error: 'Delay Reason is mandatory and cannot be empty or blank.' });
      return;
    }
    if (reasonCategory === 'Other' && reasonDetail.length < 3) {
      res.status(400).json({ error: 'Please provide a detailed explanation when selecting "Other" delay reason.' });
      return;
    }
    const validPreset = (DELAY_REASON_OPTIONS as readonly string[]).includes(reasonCategory);
    const combinedReason = reasonCategory === 'Other' ? `Other: ${reasonDetail}` : validPreset && reasonDetail ? `${reasonCategory} — ${reasonDetail}` : reasonCategory;

    const now = new Date().toISOString();
    const delayEntry: ProjectDelayRecord = {
      id: `dly_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      projectId: project.id,
      projectName: project.name,
      reelId: reel.id,
      reelNumber: reel.reelNumber,
      reportedByUid: actor.uid,
      reportedByName: actor.displayName,
      reportedByRole: actor.role,
      originalDeadline: reel.deadline,
      expectedCompletionDate,
      reasonCategory,
      reasonDetail: reasonDetail || null,
      combinedReason,
      status: 'active',
      resolvedAt: null,
      createdAt: now,
    };

    const updatedReel: ProjectReelItem = {
      ...reel,
      stage: 'delayed',
      expectedCompletionDate,
      delayHistory: [delayEntry, ...(reel.delayHistory || [])],
      history: [
        ...(reel.history || []),
        {
          id: `rh_${Date.now()}`,
          action: `DELAY REPORTED — New expected date: ${expectedCompletionDate}`,
          stage: 'delayed',
          actorUid: actor.uid,
          actorName: actor.displayName,
          actorRole: actor.role,
          note: combinedReason,
          timestamp: now,
        },
      ],
      updatedAt: now,
    };
    await store.saveProjectReel(updatedReel);

    if (project.status !== 'completed' && project.status !== 'manually_completed') {
      await store.saveProject({ ...project, status: 'delayed', updatedAt: now });
    }

    const reelNumStr = String(reel.reelNumber).padStart(2, '0');
    const allUsers = await store.listUsers();
    const recipients = new Set<string>(await getManagerRecipients(project, allUsers));
    if (reel.assignedEmployeeUid) recipients.add(reel.assignedEmployeeUid);

    const alertMsg =
      `Project: ${project.name} | Reel: Reel ${reelNumStr} | Assigned To: ${reel.assignedEmployeeName || ROLE_META[actor.role].short} | ` +
      `Original Deadline: ${reel.deadline} | Expected Completion: ${expectedCompletionDate} | Reason: ${combinedReason} | Status: Delayed.`;

    for (const uid of recipients) {
      await createProjNotif({
        recipientUid: uid,
        type: 'reel_delay_alert',
        title: `REEL DELAY ALERT — Reel ${reelNumStr}`,
        message: alertMsg,
        projectId: project.id,
        projectName: project.name,
        reelNumber: reel.reelNumber,
      });
    }

    await store.addProjectActivity({
      projectId: project.id,
      category: 'delay',
      action: `Reel ${reelNumStr} delay reported`,
      details: `Orig: ${reel.deadline} · Revised: ${expectedCompletionDate} · Reason: ${combinedReason}`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      reelId: reel.id,
      reelNumber: reel.reelNumber,
    });

    res.status(201).json({ reel: updatedReel, delay: delayEntry });
  });

  // DMM Upload Done Button -> Automatic Project Completion ONLY when ALL required reels are Done!
  router.post('/:id/reels/:reelId/upload-done', async (req, res) => {
    const actor = req.user!;
    if (!canMarkUploadDone(actor)) {
      res.status(403).json({ error: 'Only Digital Marketing Manager, Project Manager, or Admin can mark reel upload Done.' });
      return;
    }
    const project = await store.getProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const reel = await store.getProjectReel(String(req.params.reelId));
    if (!reel || reel.projectId !== project.id) {
      res.status(404).json({ error: 'Reel not found in this project.' });
      return;
    }
    if (isReelDone(reel)) {
      res.json({ ok: true, duplicate: true, reel, project, autoCompleted: false });
      return;
    }

    const now = new Date().toISOString();
    const updatedReel: ProjectReelItem = {
      ...reel,
      stage: 'completed',
      scriptStatus: 'Completed',
      shootingStatus: 'Completed',
      editingStatus: 'Completed',
      reviewStatus: 'Approved',
      finalApprovalStatus: 'Approved',
      uploadStatus: 'Completed',
      uploadedAt: now,
      uploadedByUid: actor.uid,
      uploadedByName: actor.displayName,
      delayHistory: (reel.delayHistory || []).map((d) =>
        d.status === 'active' ? { ...d, status: 'resolved', resolvedAt: now } : d
      ),
      history: [
        ...(reel.history || []),
        {
          id: `rh_${Date.now()}`,
          action: `Upload marked DONE by ${actor.displayName}`,
          stage: 'completed',
          actorUid: actor.uid,
          actorName: actor.displayName,
          actorRole: actor.role,
          timestamp: now,
        },
      ],
      updatedAt: now,
    };
    await store.saveProjectReel(updatedReel);

    const reelNumStr = String(reel.reelNumber).padStart(2, '0');
    const allReels = await store.listProjectReels(project.id);
    const doneCount = allReels.filter(isReelDone).length;
    const totalReq = project.totalReels;
    const allDone = doneCount >= totalReq;

    const allUsers = await store.listUsers();
    const managers = await getManagerRecipients(project, allUsers);

    await store.addProjectActivity({
      projectId: project.id,
      category: 'upload',
      action: `Reel ${reelNumStr} uploaded & marked Done (${doneCount}/${totalReq})`,
      details: `Marked Done by ${actor.displayName}`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      reelId: reel.id,
      reelNumber: reel.reelNumber,
    });

    for (const uid of managers) {
      await createProjNotif({
        recipientUid: uid,
        type: 'reel_uploaded_done',
        title: `Reel ${reelNumStr} Uploaded — ${project.name}`,
        message: `${actor.displayName} marked Reel ${reelNumStr} (${reel.title}) as DONE (${doneCount}/${totalReq} uploaded).`,
        projectId: project.id,
        projectName: project.name,
        reelNumber: reel.reelNumber,
        dedupeKey: `reel_done:${reel.id}:${uid}`,
      });
    }

    let nextProject = project;
    let autoCompleted = false;
    if (allDone && project.status !== 'completed' && project.status !== 'manually_completed') {
      autoCompleted = true;
      nextProject = {
        ...project,
        status: 'completed',
        completionType: 'automatic',
        completedAt: now,
        updatedAt: now,
      };
      await store.saveProject(nextProject);
      await store.addProjectActivity({
        projectId: project.id,
        category: 'completion',
        action: `Project AUTOMATICALLY COMPLETED (${doneCount}/${totalReq} reels uploaded)`,
        details: 'All required reels uploaded and marked Done by DMM.',
        actorUid: actor.uid,
        actorName: actor.displayName,
        actorRole: actor.role,
      });
      for (const uid of managers) {
        await createProjNotif({
          recipientUid: uid,
          type: 'project_completed_auto',
          title: `Project Completed — ${project.name}`,
          message: `All ${totalReq}/${totalReq} reels uploaded & marked Done. "${project.name}" (${project.id}) is now Automatically Completed!`,
          projectId: project.id,
          projectName: project.name,
          dedupeKey: `proj_auto_done:${project.id}:${uid}`,
        });
      }
    } else if (!allDone && project.status !== 'completed' && project.status !== 'manually_completed') {
      nextProject = {
        ...project,
        status: 'publishing',
        updatedAt: now,
      };
      await store.saveProject(nextProject);
    }

    const userMap = new Map(allUsers.map((u) => [u.uid, u]));
    res.json({
      ok: true,
      autoCompleted,
      reel: updatedReel,
      project: enrichProjectSummary(nextProject, allReels, userMap, todayIstDateKey()),
    });
  });

  // Manual Project Completion (Admin & Sr. PM ONLY — Mandatory Reason + Confirmation!)
  router.post('/:id/manual-complete', async (req, res) => {
    const actor = req.user!;
    if (!canCreateOrManageProjects(actor)) {
      res.status(403).json({ error: 'Only Admin or authorized Sr. Project Manager can manually complete a project.' });
      return;
    }
    const project = await store.getProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (project.status === 'completed' || project.status === 'manually_completed') {
      res.status(400).json({ error: 'This project is already completed.' });
      return;
    }

    const reasonCategory = typeof req.body?.reasonCategory === 'string' ? req.body.reasonCategory.trim() : '';
    const reasonDetail = typeof req.body?.reasonDetail === 'string' ? req.body.reasonDetail.trim() : '';
    const confirmed = req.body?.confirmed === true;

    if (!reasonCategory) {
      res.status(400).json({ error: 'Completion Reason is mandatory and cannot be empty.' });
      return;
    }
    if (reasonCategory === 'Other' && reasonDetail.length < 3) {
      res.status(400).json({ error: 'A detailed explanation is mandatory when selecting "Other".' });
      return;
    }
    if (!confirmed) {
      res.status(400).json({ error: 'Please check the confirmation checkbox to manually complete this project.' });
      return;
    }

    const validPreset = (MANUAL_COMPLETION_REASON_OPTIONS as readonly string[]).includes(reasonCategory);
    const combinedReason = reasonCategory === 'Other' ? `Other: ${reasonDetail}` : validPreset && reasonDetail ? `${reasonCategory} — ${reasonDetail}` : reasonCategory;

    const reels = await store.listProjectReels(project.id);
    const completedReels = reels.filter(isReelDone).length;
    const pendingReels = Math.max(0, project.totalReels - completedReels);
    const now = new Date().toISOString();

    const audit: ProjectManualCompletionAudit = {
      projectId: project.id,
      projectName: project.name,
      completedByUid: actor.uid,
      completedByName: actor.displayName,
      completedByDesignation: actor.designation || ROLE_META[actor.role].label,
      completedAt: now,
      reasonCategory,
      reasonDetail: reasonDetail || null,
      combinedReason,
      totalRequiredReels: project.totalReels,
      completedReels,
      pendingReels,
      previousStatus: project.status,
      newStatus: 'manually_completed',
    };

    const nextProject: ProjectRecord = {
      ...project,
      status: 'manually_completed',
      completionType: 'manual',
      completedAt: now,
      manualCompletionAudit: audit,
      updatedAt: now,
    };
    await store.saveProject(nextProject);

    await store.addProjectActivity({
      projectId: project.id,
      category: 'completion',
      action: `Project MANUALLY COMPLETED (${completedReels}/${project.totalReels} reels done, ${pendingReels} pending preserved)`,
      details: `Reason: ${combinedReason}`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
    });

    const allUsers = await store.listUsers();
    const managers = await getManagerRecipients(nextProject, allUsers);
    for (const uid of managers) {
      await createProjNotif({
        recipientUid: uid,
        type: 'project_completed_manual',
        title: `Project Manually Completed — ${project.name}`,
        message: `${actor.displayName} manually closed "${project.name}" (${completedReels}/${project.totalReels} reels completed, ${pendingReels} pending). Reason: ${combinedReason}.`,
        projectId: project.id,
        projectName: project.name,
        dedupeKey: `proj_manual_done:${project.id}:${uid}`,
      });
    }

    const userMap = new Map(allUsers.map((u) => [u.uid, u]));
    res.json({
      ok: true,
      project: enrichProjectSummary(nextProject, reels, userMap, todayIstDateKey()),
      audit,
    });
  });

  // Save Floor Plan draft (Reel & Post names) — allowed for DMM, PMs, Admin, or Floor Plan task assignee
  router.patch('/:id/floor-plan', async (req, res) => {
    const actor = req.user!;
    if (actor.role === 'client' || actor.role === 'hr_manager' || actor.department === 'hr' || actor.departmentSlug === 'hr') {
      res.status(403).json({ error: 'Unauthorized to edit Floor Plan.' });
      return;
    }
    const project = await store.getProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const allTasks = await store.listTasks();
    const isFloorPlanAssignee = allTasks.some(
      (t) =>
        t.projectId === project.id &&
        t.assigneeUid === actor.uid &&
        String(t.taskCategory || '').trim().toLowerCase() === 'floor plan'
    );
    const allowed =
      ['admin', 'sr_pm', 'jr_pm', 'sr_dmm', 'jr_dmm'].includes(actor.role) ||
      isFloorPlanAssignee ||
      project.assignedDmmUid === actor.uid;
    if (!allowed) {
      res.status(403).json({ error: 'Only the assigned DMM, Floor Plan task assignee, PM, or Admin can edit Floor Plan names.' });
      return;
    }

    const schema = z.object({
      entries: z
        .array(
          z.object({
            reelId: z.string().min(1),
            title: z.string().max(160),
            contentType: z.enum(['reel', 'post']).optional(),
            scheduledUploadDate: z.string().regex(DATE_RE).or(z.literal('')).nullable().optional(),
          })
        )
        .min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid Floor Plan entries.' });
      return;
    }

    const reels = await store.listProjectReels(project.id);
    const reelMap = new Map(reels.map((r) => [r.id, r]));
    const now = new Date().toISOString();
    let changed = 0;

    for (const entry of parsed.data.entries) {
      const reel = reelMap.get(entry.reelId);
      if (!reel) continue;
      const nextType: 'reel' | 'post' = entry.contentType || reel.contentType || 'reel';
      const trimmed = entry.title.trim();
      const numStr = String(reel.reelNumber).padStart(2, '0');
      const nextTitle = trimmed || `${nextType === 'post' ? 'Post' : 'Reel'} ${numStr}`;
      const nextNamed = trimmed.length > 0;
      const nextUploadDate =
        entry.scheduledUploadDate !== undefined
          ? (entry.scheduledUploadDate?.trim() || null)
          : (reel.scheduledUploadDate ?? null);

      if (
        nextTitle !== reel.title ||
        nextType !== (reel.contentType || 'reel') ||
        nextNamed !== Boolean(reel.floorPlanNamed) ||
        nextUploadDate !== (reel.scheduledUploadDate ?? null)
      ) {
        const updated: ProjectReelItem = {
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
                ? `Floor Plan updated: ${nextType === 'post' ? 'Post' : 'Reel'} ${numStr} named "${nextTitle}"${nextUploadDate ? ` (Upload: ${nextUploadDate})` : ''}`
                : `Floor Plan draft updated for ${nextType === 'post' ? 'Post' : 'Reel'} ${numStr}${nextUploadDate ? ` (Upload: ${nextUploadDate})` : ''}`,
              stage: reel.stage,
              actorUid: actor.uid,
              actorName: actor.displayName,
              actorRole: actor.role,
              timestamp: now,
            },
          ],
        };
        await store.saveProjectReel(updated);
        reelMap.set(reel.id, updated);
        changed++;
      }
    }

    const finalReels = Array.from(reelMap.values()).sort((a, b) => a.reelNumber - b.reelNumber);
    const namedCount = finalReels.filter(isReelFloorPlanNamed).length;

    if (changed > 0) {
      await store.addProjectActivity({
        projectId: project.id,
        category: 'reel',
        action: `Floor Plan updated (${namedCount}/${finalReels.length} named)`,
        details: `Saved by ${actor.displayName}`,
        actorUid: actor.uid,
        actorName: actor.displayName,
        actorRole: actor.role,
      });
    }

    res.json({
      ok: true,
      reels: finalReels,
      namedCount,
      totalReels: finalReels.length,
      allNamed: finalReels.length > 0 && namedCount === finalReels.length,
    });
  });

  // Delete Project (Admin, Sr. PM, or creator/assigned Jr. PM) — removes project & its reel tracker entries cleanly
  router.delete('/:id', async (req, res) => {
    const actor = req.user!;
    const projectId = String(req.params.id);
    const project = await store.getProject(projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const allowed =
      actor.role === 'admin' ||
      actor.role === 'sr_pm' ||
      (actor.role === 'jr_pm' && (project.createdByUid === actor.uid || project.assignedJrPmUid === actor.uid));
    if (!allowed) {
      res.status(403).json({ error: 'Only Admin, Sr. PM, or the assigned/creator Jr. PM can delete this project.' });
      return;
    }
    await store.deleteProject(projectId);
    await store.addAudit({
      category: 'workflow',
      actorUid: actor.uid,
      actorRole: actor.role,
      message: `${actor.displayName} deleted project "${project.name}" (${projectId}).`,
    });
    res.json({ ok: true, deletedId: projectId });
  });

  // Save Production View Spreadsheet rows & PROJECT / POSTING cycle labels
  router.put('/:id/production-sheet', async (req, res) => {
    const actor = req.user!;
    const projectId = String(req.params.id);
    const project = await store.getProject(projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const canEdit =
      actor.role === 'admin' ||
      actor.role === 'sr_pm' ||
      actor.role === 'jr_pm' ||
      actor.role === 'sr_dmm' ||
      project.assignedDmmUid === actor.uid ||
      project.assignedSrPmUid === actor.uid ||
      project.assignedJrPmUid === actor.uid;
    if (!canEdit) {
      res.status(403).json({ error: 'You do not have permission to edit the production sheet.' });
      return;
    }
    const rowSchema = z.object({
      id: z.string().min(1).max(80),
      meetingDate: z.string().max(20).optional(),
      projectMonth: z.string().max(20).optional(),
      projectDateRange: z.string().max(80).optional(),
      startedOnTime: z.enum(['', 'Yes', 'No']).optional(),
      ifNoDate: z.string().max(20).optional(),
      contentFloorPlan: z.enum(['', 'Yes', 'No']).optional(),
      shooting: z.enum(['', 'Yes', 'No']).optional(),
      pendingShoot: z.string().max(200).optional(),
      reelsWorkProgress: z.string().max(500).optional(),
      graphicsWorkProgress: z.string().max(500).optional(),
      delayStatus: z.enum(['', 'On Track', 'Delay']).optional(),
      expectedCompletionDate: z.string().max(20).optional(),
      reasonForDelay: z.string().max(500).optional(),
      note: z.string().max(1000).optional(),
    });
    const schema = z.object({
      productionCycleLabel: z.string().max(60).optional(),
      postingCycleLabel: z.string().max(60).optional(),
      rows: z.array(rowSchema).max(120),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid production sheet data.' });
      return;
    }
    const now = new Date().toISOString();
    const cleanedRows: ProductionSheetRow[] = parsed.data.rows.map((r) => ({
      ...r,
      updatedAt: now,
      updatedByName: actor.displayName,
    }));
    const updated: ProjectRecord = {
      ...project,
      productionCycleLabel: parsed.data.productionCycleLabel ?? project.productionCycleLabel,
      postingCycleLabel: parsed.data.postingCycleLabel ?? project.postingCycleLabel,
      productionSheetRows: cleanedRows,
      updatedAt: now,
    };
    await store.saveProject(updated);
    await store.addAudit({
      category: 'workflow',
      actorUid: actor.uid,
      actorRole: actor.role,
      message: `${actor.displayName} updated Production View sheet for "${project.name}" (${cleanedRows.length} rows).`,
    });
    res.json({ ok: true, project: updated });
  });

  return router;
}
