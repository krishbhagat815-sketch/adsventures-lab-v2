import {
  ALL_MODULES,
  AppModule,
  ModulePermissionMap,
  PermissionLevel,
  ROLE_META,
  Role,
  UserProfile,
} from '../../shared/types.js';
import { resolveUserDepartmentSlug } from './departments.js';

export function emptyPermissions(): ModulePermissionMap {
  return ALL_MODULES.reduce((acc, m) => {
    acc[m.key] = 0;
    return acc;
  }, {} as ModulePermissionMap);
}

export function defaultPermissionsForRole(role: Role): ModulePermissionMap {
  const p = emptyPermissions();
  switch (role) {
    case 'admin':
      ALL_MODULES.forEach((m) => (p[m.key] = 7));
      break;
    case 'sr_dmm':
      p.content_strategy = 7;
      p.scripts = 6;
      p.tasks = 4;
      p.shoots = 1;
      p.creative_assets = 5;
      p.qa_review = 5;
      p.client_approval = 1;
      p.publishing = 6;
      p.reports = 7;
      p.access_management = 7;
      p.hr_module = 0;
      break;
    case 'jr_dmm':
      p.content_strategy = 1;
      p.scripts = 3;
      p.tasks = 1;
      p.shoots = 0;
      p.creative_assets = 5;
      p.qa_review = 1;
      p.client_approval = 1;
      p.publishing = 2; // Can publish ONLY when backend workflow lock is unlocked
      p.reports = 2;
      p.access_management = 0;
      p.hr_module = 0;
      break;
    case 'sr_pm':
      p.content_strategy = 1;
      p.scripts = 5;
      p.tasks = 7;
      p.shoots = 7;
      p.creative_assets = 6;
      p.qa_review = 6;
      p.client_approval = 6;
      p.publishing = 1;
      p.reports = 5;
      p.access_management = 7;
      p.hr_module = 0; // Hard HR firewall
      break;
    case 'jr_pm':
      p.content_strategy = 1;
      p.scripts = 5;
      p.tasks = 3; // Conditional assign: toggled by Sr. PM via jrPmCanAssignProduction / level >= 4
      p.shoots = 3;
      p.creative_assets = 5;
      p.qa_review = 6; // 1st-level QA review
      p.client_approval = 1;
      p.publishing = 1;
      p.reports = 1;
      p.access_management = 0;
      p.hr_module = 0;
      break;
    case 'sr_gd':
    case 'sr_ve':
      p.content_strategy = 0;
      p.scripts = 1;
      p.tasks = 4; // Assigns to own Jr.
      p.shoots = role === 'sr_ve' ? 1 : 0;
      p.creative_assets = 3;
      p.qa_review = 5;
      p.client_approval = 0;
      p.publishing = 0;
      p.reports = 1;
      p.access_management = 4; // Controls own Jr. permissions up to own ceiling
      p.hr_module = 0;
      break;
    case 'jr_gd':
    case 'jr_ve':
      p.scripts = 1;
      p.tasks = 1;
      p.shoots = role === 'jr_ve' ? 1 : 0;
      p.creative_assets = 3;
      p.qa_review = 0;
      p.hr_module = 0;
      break;
    case 'sr_vg':
      p.scripts = 1;
      p.tasks = 4; // Assigns to Jr. VG
      p.shoots = 3;
      p.creative_assets = 2;
      p.qa_review = 5;
      p.access_management = 4;
      p.hr_module = 0;
      break;
    case 'jr_vg':
      p.scripts = 1;
      p.tasks = 1;
      p.shoots = 2;
      p.creative_assets = 1;
      p.hr_module = 0;
      break;
    case 'hr_manager':
      p.tasks = 2;
      p.reports = 5;
      p.hr_module = 7; // Independent HR access
      break;
    case 'client':
      p.client_approval = 6;
      p.creative_assets = 1;
      p.reports = 1;
      p.hr_module = 0;
      break;
  }
  return p;
}

export function isDirectSeniorOf(actorRole: Role, targetRole: Role): boolean {
  if (actorRole === 'admin') return targetRole !== 'admin';
  return ROLE_META[actorRole].juniorRole === targetRole;
}

export function canManagePermissionsOf(actor: UserProfile, target: UserProfile): boolean {
  if (actor.uid === target.uid) return false;
  if (actor.role === 'admin') return true;
  if (target.role === 'hr_manager' || actor.role === 'hr_manager') return false;
  if (actor.permissions.access_management < 4) return false;
  return isDirectSeniorOf(actor.role, target.role);
}

/**
 * Hard Security Ceiling Rule (Diagram 3):
 * Senior Managers must NEVER grant permissions beyond their own authorized level.
 */
export function validatePermissionUpdate(
  actor: UserProfile,
  target: UserProfile,
  proposed: Partial<ModulePermissionMap>
): { ok: boolean; error?: string } {
  if (!canManagePermissionsOf(actor, target)) {
    return { ok: false, error: `${ROLE_META[actor.role].short} is not authorized to manage ${ROLE_META[target.role].short}'s permissions.` };
  }

  for (const [mod, rawLevel] of Object.entries(proposed)) {
    const moduleKey = mod as AppModule;
    if (!ALL_MODULES.some((m) => m.key === moduleKey)) {
      return { ok: false, error: `Unknown module: ${mod}` };
    }
    const level = Number(rawLevel);
    if (!Number.isInteger(level) || level < 0 || level > 7) {
      return { ok: false, error: `Invalid permission level for ${mod}: ${rawLevel}` };
    }
    if (actor.role !== 'admin') {
      if (moduleKey === 'hr_module' && level > 0) {
        return { ok: false, error: 'Non-Admin roles can never grant HR module access.' };
      }
      const actorCeiling = actor.permissions[moduleKey] ?? 0;
      if (level > actorCeiling) {
        return {
          ok: false,
          error: `Security Ceiling Violation: cannot grant level ${level} on "${moduleKey}" (your own level is ${actorCeiling}).`,
        };
      }
    }
  }
  return { ok: true };
}

export function hasModuleAccess(user: UserProfile, moduleKey: AppModule, minLevel: PermissionLevel): boolean {
  if (!user.active) return false;
  if (user.role === 'admin') return true;
  if (moduleKey === 'hr_module' && user.role !== 'hr_manager') return false;
  return (user.permissions[moduleKey] ?? 0) >= minLevel;
}

/**
 * Task Assignment Authority (Diagram 4):
 * - Admin: anyone
 * - HR Manager: HR only
 * - Sr. PM: ALL employees across every department EXCEPT HR
 * - Jr. PM: Sr./Jr. Creative roles ONLY when authorized by Sr. PM
 * - Every Sr. role (Sr. DMM, Sr. GD, Sr. VE, Sr. VG): their own Jr. role
 */
export function canAssignTaskTo(actor: UserProfile, target: UserProfile): { ok: boolean; reason?: string } {
  if (!actor.active) return { ok: false, reason: 'Inactive user cannot assign tasks.' };
  if (actor.role === 'admin') return { ok: true };

  // Hard Rule: Non-Admin employees can NEVER assign tasks to Admin
  if (target.role === 'admin') {
    return {
      ok: false,
      reason: 'BLOCKED: Employees cannot assign tasks to Admin.',
    };
  }

  // Hard Rule: Non-Admin employees cannot assign tasks to themselves
  // (HR Manager retains internal HR self-project checklist tracking only)
  if (target.uid === actor.uid && actor.role !== 'hr_manager') {
    return {
      ok: false,
      reason: 'BLOCKED: Employees cannot assign tasks to themselves.',
    };
  }

  // Hard HR Firewall (Diagram 4 & Diagram 6)
  if (target.department === 'hr' || target.role === 'hr_manager' || target.departmentSlug === 'hr') {
    if (actor.role === 'hr_manager') return { ok: true };
    return {
      ok: false,
      reason: 'BLOCKED (HR Firewall): Cannot assign tasks to HR employees or access HR operations.',
    };
  }
  if (actor.role === 'hr_manager') {
    return { ok: false, reason: 'HR Manager can only assign tasks within HR Department.' };
  }

  // Hard Rule: ONLY Sr. PM or Admin can assign tasks TO Jr. PM
  if (target.role === 'jr_pm' && actor.role !== 'sr_pm') {
    return {
      ok: false,
      reason: 'Only Sr. Project Manager or Admin can assign tasks to Jr. Project Manager.',
    };
  }

  // Sr. PM & DMM (Sr. DMM / Jr. DMM) can assign to ALL non-HR employees across all departments (except Jr. PM, guarded above)
  if (actor.role === 'sr_pm' || actor.role === 'sr_dmm' || actor.role === 'jr_dmm') {
    return { ok: true };
  }

  // Jr. PM conditional delegation by Sr. PM / Admin (can cover ALL non-HR departments when authorized)
  if (actor.role === 'jr_pm') {
    const allowedDepts = actor.jrPmAssignableDepartments;
    if (Array.isArray(allowedDepts)) {
      if (allowedDepts.length === 0) {
        return {
          ok: false,
          reason: 'Jr. PM is NOT currently authorized to assign tasks to any department (Follow-up only).',
        };
      }
      const targetSlug = resolveUserDepartmentSlug(target);
      if (targetSlug && targetSlug !== 'hr' && allowedDepts.includes(targetSlug)) {
        return { ok: true };
      }
      return {
        ok: false,
        reason: `Jr. PM is NOT authorized to assign tasks to "${targetSlug || target.role}".`,
      };
    }

    if (actor.jrPmCanAssignProduction || actor.permissions.tasks >= 4) {
      return { ok: true };
    }
    return {
      ok: false,
      reason: 'Jr. PM is NOT currently authorized by Sr. PM to assign tasks (Follow-up only).',
    };
  }

  // Strict Department Rule: Everyone except Project Manager & Admin can ONLY assign within their own department!
  const actorDeptSlug = resolveUserDepartmentSlug(actor);
  const targetDeptSlug = resolveUserDepartmentSlug(target);
  if (actorDeptSlug !== targetDeptSlug) {
    return {
      ok: false,
      reason: `You can only assign tasks within your own department (${actorDeptSlug.replace(/_/g, ' ')}). Only Project Manager or Admin can assign cross-department tasks.`,
    };
  }

  // Direct Senior -> Junior inside same department (Sr. DMM -> Jr. DMM, Sr. GD -> Jr. GD, Sr. VE -> Jr. VE, Sr. VG -> Jr. VG)
  if (ROLE_META[actor.role].juniorRole === target.role) {
    if (actor.permissions.tasks >= 4) return { ok: true };
    return { ok: false, reason: 'Task assignment permission revoked for your account.' };
  }

  return {
    ok: false,
    reason: `${ROLE_META[actor.role].short} cannot assign tasks to ${ROLE_META[target.role].short}.`,
  };
}
