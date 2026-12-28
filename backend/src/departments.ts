import type { Department, DepartmentMenuItem, DepartmentRecord, Role, UserProfile } from '../../shared/types.js';

export function slugifyDepartment(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'custom_dept';
}

export function roleToDefaultDepartmentSlug(role: Role): string {
  switch (role) {
    case 'sr_gd':
    case 'jr_gd':
      return 'graphic_design';
    case 'sr_ve':
    case 'jr_ve':
      return 'video_editing';
    case 'sr_vg':
    case 'jr_vg':
      return 'videography';
    case 'sr_dmm':
    case 'jr_dmm':
      return 'social_media_marketing';
    case 'sr_pm':
    case 'jr_pm':
      return 'project_management';
    case 'hr_manager':
      return 'hr';
    case 'client':
      return 'client_portal';
    case 'admin':
    default:
      return 'project_management';
  }
}

export function departmentSlugToBaseDept(slug: string): Department {
  switch (slug) {
    case 'graphic_design':
    case 'video_editing':
    case 'videography':
      return 'creative_production';
    case 'social_media_marketing':
    case 'digital_marketing':
    case 'seo':
    case 'content_writing':
      return 'digital_marketing';
    case 'project_management':
      return 'project_management';
    case 'hr':
      return 'hr';
    case 'client_portal':
      return 'client';
    default:
      return 'project_management';
  }
}

export function resolveUserDepartmentSlug(user: UserProfile): string {
  return user.departmentSlug || roleToDefaultDepartmentSlug(user.role);
}

export function resolveAuthorizedDepartments(user: UserProfile): string[] {
  const primary = resolveUserDepartmentSlug(user);
  const extras = Array.isArray(user.allowedDepartments) ? user.allowedDepartments : [];
  const merged = Array.from(new Set([primary, ...extras]));
  // Strict HR firewall: non-HR / non-Admin roles can never gain HR department access
  if (user.role !== 'admin' && user.role !== 'hr_manager') {
    return merged.filter((s) => s !== 'hr');
  }
  return merged;
}

export function canUserAccessDepartment(user: UserProfile, slug: string): boolean {
  if (!user.active) return false;
  if (user.role === 'admin') return true;
  if (slug === 'hr' && user.role !== 'hr_manager') return false;
  const allowed = resolveAuthorizedDepartments(user);
  return allowed.includes(slug);
}

export function defaultMenuItemsForDepartment(slug: string): DepartmentMenuItem[] {
  switch (slug) {
    case 'graphic_design':
      return [
        { key: 'dashboard', label: 'Dashboard', section: 'overview' },
        { key: 'design_tasks', label: 'My Design Tasks', section: 'tasks' },
        { key: 'assigned_projects', label: 'Assigned Projects', section: 'projects' },
        { key: 'creative_uploads', label: 'Creative Uploads', section: 'uploads' },
        { key: 'revisions', label: 'Review & Revisions', section: 'revisions' },
        { key: 'approved_designs', label: 'Approved Designs', section: 'approved' },
        { key: 'notifications', label: 'Notifications', section: 'notifications' },
        { key: 'profile', label: 'My Profile', section: 'profile' },
      ];
    case 'video_editing':
      return [
        { key: 'dashboard', label: 'Dashboard', section: 'overview' },
        { key: 'video_tasks', label: 'My Video Tasks', section: 'tasks' },
        { key: 'raw_footage', label: 'Raw Footage', section: 'raw_footage' },
        { key: 'editing_progress', label: 'Editing Progress', section: 'progress' },
        { key: 'video_uploads', label: 'Video Uploads', section: 'uploads' },
        { key: 'revisions', label: 'Review & Revisions', section: 'revisions' },
        { key: 'final_approval', label: 'Final Approval', section: 'approved' },
        { key: 'notifications', label: 'Notifications', section: 'notifications' },
        { key: 'profile', label: 'My Profile', section: 'profile' },
      ];
    case 'social_media_marketing':
      return [
        { key: 'dashboard', label: 'Dashboard', section: 'overview' },
        { key: 'smm_tasks', label: 'Social Media Tasks', section: 'tasks' },
        { key: 'content_projects', label: 'Content Plans & Cycles', section: 'projects' },
        { key: 'uploads', label: 'Publishing Queue', section: 'uploads' },
        { key: 'revisions', label: 'Content Review', section: 'revisions' },
        { key: 'approved', label: 'Approved Posts', section: 'approved' },
        { key: 'notifications', label: 'Notifications', section: 'notifications' },
        { key: 'profile', label: 'My Profile', section: 'profile' },
      ];
    case 'digital_marketing':
      return [
        { key: 'dashboard', label: 'Dashboard', section: 'overview' },
        { key: 'dm_tasks', label: 'Campaign Tasks', section: 'tasks' },
        { key: 'dm_projects', label: 'Growth Projects', section: 'projects' },
        { key: 'revisions', label: 'Funnel Reviews', section: 'revisions' },
        { key: 'approved', label: 'Approved Creatives', section: 'approved' },
        { key: 'notifications', label: 'Notifications', section: 'notifications' },
        { key: 'profile', label: 'My Profile', section: 'profile' },
      ];
    case 'seo':
      return [
        { key: 'dashboard', label: 'Dashboard', section: 'overview' },
        { key: 'seo_tasks', label: 'SEO Audit Tasks', section: 'tasks' },
        { key: 'seo_projects', label: 'Client Websites', section: 'projects' },
        { key: 'progress', label: 'Ranking Progress', section: 'progress' },
        { key: 'uploads', label: 'Audit Reports', section: 'uploads' },
        { key: 'notifications', label: 'Notifications', section: 'notifications' },
        { key: 'profile', label: 'My Profile', section: 'profile' },
      ];
    case 'content_writing':
      return [
        { key: 'dashboard', label: 'Dashboard', section: 'overview' },
        { key: 'writing_tasks', label: 'Writing Queue', section: 'tasks' },
        { key: 'writing_projects', label: 'Scripts & Campaigns', section: 'projects' },
        { key: 'uploads', label: 'Draft Submissions', section: 'uploads' },
        { key: 'revisions', label: 'Editorial Revisions', section: 'revisions' },
        { key: 'approved', label: 'Approved Copy', section: 'approved' },
        { key: 'notifications', label: 'Notifications', section: 'notifications' },
        { key: 'profile', label: 'My Profile', section: 'profile' },
      ];
    case 'videography':
      return [
        { key: 'dashboard', label: 'Dashboard', section: 'overview' },
        { key: 'shoot_tasks', label: 'Shoot Schedule', section: 'tasks' },
        { key: 'raw_footage', label: 'Raw Footage Uploads', section: 'raw_footage' },
        { key: 'projects', label: 'Production Cycles', section: 'projects' },
        { key: 'notifications', label: 'Notifications', section: 'notifications' },
        { key: 'profile', label: 'My Profile', section: 'profile' },
      ];
    case 'hr':
      return [
        { key: 'dashboard', label: 'HR Dashboard', section: 'overview' },
        { key: 'hr_tasks', label: 'HR Tasks', section: 'tasks' },
        { key: 'notifications', label: 'Notifications', section: 'notifications' },
        { key: 'profile', label: 'My Profile', section: 'profile' },
      ];
    case 'project_management':
    default:
      return [
        { key: 'dashboard', label: 'Dashboard', section: 'overview' },
        { key: 'tasks', label: 'Department Tasks', section: 'tasks' },
        { key: 'projects', label: 'Active Projects', section: 'projects' },
        { key: 'revisions', label: 'Reviews & Approvals', section: 'revisions' },
        { key: 'progress', label: 'Production Progress', section: 'progress' },
        { key: 'notifications', label: 'Notifications', section: 'notifications' },
        { key: 'profile', label: 'My Profile', section: 'profile' },
      ];
  }
}

export function seedDepartments(): DepartmentRecord[] {
  const ts = new Date().toISOString();
  const defs: { slug: string; code: string; name: string; description: string; isSystem?: boolean }[] = [
    { slug: 'social_media_marketing', code: 'SMM', name: 'Social Media Marketing', description: 'Content calendars, reels, captions, scheduling & community growth', isSystem: true },
    { slug: 'graphic_design', code: 'GD', name: 'Graphic Design', description: 'Posters, carousels, thumbnails & visual brand systems', isSystem: true },
    { slug: 'video_editing', code: 'VE', name: 'Video Editing', description: 'Reels, promo cuts, grading, subtitles & sound design', isSystem: true },
    { slug: 'digital_marketing', code: 'DM', name: 'Digital Marketing', description: 'Performance ads, funnels, analytics & growth strategy', isSystem: true },
    { slug: 'seo', code: 'SEO', name: 'SEO', description: 'Keyword research, on-page audits, backlinks & search rankings', isSystem: true },
    { slug: 'content_writing', code: 'CW', name: 'Content Writing', description: 'Reel scripts, ad copy, blogs & brand messaging', isSystem: true },
    { slug: 'videography', code: 'VG', name: 'Videography', description: 'Shoot execution, camera, lighting & raw footage transfer', isSystem: true },
    { slug: 'project_management', code: 'PM', name: 'Project Management', description: 'Production planning, task assignment & multi-level QA', isSystem: true },
    { slug: 'hr', code: 'HR', name: 'Human Resource', description: 'Independent HR firewall — records, attendance, leave & payroll', isSystem: true },
  ];

  return defs.map((d) => ({
    ...d,
    active: true,
    menuItems: defaultMenuItemsForDepartment(d.slug),
    createdAt: ts,
    updatedAt: ts,
  }));
}
