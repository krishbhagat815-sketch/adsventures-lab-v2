import {
  AttendanceRecord,
  AuditLog,
  ChatGroup,
  ChatMessage,
  ClientRecord,
  CompanyHolidayRecord,
  CustomRoleRecord,
  DepartmentRecord,
  HrRequestRecord,
  NotificationRecord,
  PayrollSlipRecord,
  PersonalCalendarNote,
  ProjectActivityLog,
  ProjectRecord,
  ProjectReelItem,
  PushSubscriptionRecord,
  ROLE_META,
  SystemSettings,
  TaskItem,
  UserProfile,
  WorkflowItem,
} from '../../shared/types.js';
import { db, useFirestore } from './config.js';
import { roleToDefaultDepartmentSlug, seedDepartments } from './departments.js';
import { getMongoDb, getMongoDbName, isMongoReady } from './mongo.js';
import { hashPassword } from './password.js';
import { defaultPermissionsForRole } from './rbac.js';

const nowIso = () => new Date().toISOString();

function seedUsers(): UserProfile[] {
  const ts = nowIso();
  const mk = (
    uid: string,
    email: string,
    displayName: string,
    role: UserProfile['role'],
    seniorUid: string | null = null,
    jrPmCanAssignProduction = false,
    extra: Partial<UserProfile> = {}
  ): UserProfile => {
    const slug = extra.departmentSlug || roleToDefaultDepartmentSlug(role);
    const defaultAllowed =
      role === 'sr_pm'
        ? [
            'project_management',
            'social_media_marketing',
            'graphic_design',
            'video_editing',
            'videography',
            'digital_marketing',
            'seo',
            'content_writing',
          ]
        : [slug];
    return {
      uid,
      email,
      displayName,
      role,
      department: ROLE_META[role].department,
      departmentSlug: slug,
      designation: extra.designation || ROLE_META[role].label,
      allowedDepartments: extra.allowedDepartments || defaultAllowed,
      previousDepartmentHistory: [],
      active: true,
      passwordHash: hashPassword(role === 'admin' ? 'Admin@123' : 'User@123'),
      chatEnabled: role === 'hr_manager' || role === 'admin',
      portalAccess: role === 'admin' ? ['admin'] : ['user'],
      isAdminAuthorized: role === 'admin',
      seniorUid,
      jrPmCanAssignProduction,
      permissions: defaultPermissionsForRole(role),
      createdAt: ts,
      updatedAt: ts,
      ...extra,
    };
  };

  return [
    mk('u_admin', 'admin@adsventureslab.local', 'Admin / Super Admin', 'admin'),
    mk('u_sr_dmm', 'sr.dmm@adsventureslab.local', 'Sr. DMM Lead', 'sr_dmm', 'u_admin', false, {
      departmentSlug: 'social_media_marketing',
      designation: 'Digital Marketing Manager',
      allowedDepartments: ['social_media_marketing', 'digital_marketing'],
    }),
    mk('u_jr_dmm', 'jr.dmm@adsventureslab.local', 'Jr. DMM Specialist', 'jr_dmm', 'u_sr_dmm', false, {
      departmentSlug: 'social_media_marketing',
      designation: 'Jr. Digital Marketing Executive',
    }),
    mk('u_sr_pm', 'sr.pm@adsventureslab.local', 'Sr. Project Manager', 'sr_pm', 'u_admin', false, {
      departmentSlug: 'project_management',
      designation: 'Sr. Project Manager',
    }),
    mk('u_jr_pm', 'jr.pm@adsventureslab.local', 'Jr. Project Manager', 'jr_pm', 'u_sr_pm', true, {
      departmentSlug: 'project_management',
      designation: 'Jr. Project Manager',
    }),
    mk('u_sr_gd', 'sr.gd@adsventureslab.local', 'Sr. Graphic Designer', 'sr_gd', 'u_sr_pm', false, {
      departmentSlug: 'graphic_design',
      designation: 'Lead Graphic Designer',
    }),
    mk('u_jr_gd', 'jr.gd@adsventureslab.local', 'Jr. Graphic Designer', 'jr_gd', 'u_sr_gd', false, {
      departmentSlug: 'graphic_design',
      designation: 'Graphic Designer',
    }),
    mk('u_sr_ve', 'sr.ve@adsventureslab.local', 'Sr. Video Editor', 'sr_ve', 'u_sr_pm', false, {
      departmentSlug: 'video_editing',
      designation: 'Lead Video Editor',
    }),
    mk('u_jr_ve', 'jr.ve@adsventureslab.local', 'Jr. Video Editor', 'jr_ve', 'u_sr_ve', false, {
      departmentSlug: 'video_editing',
      designation: 'Video Editor',
    }),
    mk('u_sr_vg', 'sr.vg@adsventureslab.local', 'Sr. Videographer', 'sr_vg', 'u_sr_pm', false, {
      departmentSlug: 'videography',
      designation: 'Lead Videographer',
    }),
    mk('u_jr_vg', 'jr.vg@adsventureslab.local', 'Jr. Videographer', 'jr_vg', 'u_sr_vg', false, {
      departmentSlug: 'videography',
      designation: 'Videographer',
    }),
    mk('u_seo_1', 'seo@adsventureslab.local', 'SEO Executive', 'jr_dmm', 'u_sr_dmm', false, {
      departmentSlug: 'seo',
      designation: 'SEO Executive',
    }),
    mk('u_cw_1', 'writer@adsventureslab.local', 'Content Writer', 'jr_dmm', 'u_sr_dmm', false, {
      departmentSlug: 'content_writing',
      designation: 'Content Writer',
    }),
    mk('u_dm_1', 'marketer@adsventureslab.local', 'Digital Marketer', 'jr_dmm', 'u_sr_dmm', false, {
      departmentSlug: 'digital_marketing',
      designation: 'Performance Marketer',
    }),
    mk('u_hr', 'hr@adsventureslab.local', 'HR Manager', 'hr_manager', 'u_admin', false, {
      departmentSlug: 'hr',
      designation: 'HR Manager',
    }),
    mk('u_client', 'client@lumina.example', 'Lumina Skincare (Client)', 'client', 'u_sr_pm', false, {
      departmentSlug: 'client_portal',
      designation: 'Client Reviewer',
    }),
  ];
}

function seedTasks(): TaskItem[] {
  const ts = nowIso();
  return [
    {
      id: 't_4',
      title: 'Q1 Onboarding Policy Review (HR Only)',
      description: 'Confidential HR policy refresh — strictly hidden from PM/DM/Creative.',
      department: 'hr',
      assignedByUid: 'u_hr',
      assignedByRole: 'hr_manager',
      assigneeUid: 'u_hr',
      assigneeRole: 'hr_manager',
      priority: 'low',
      status: 'in_progress',
      dueDate: '2027-01-05',
      attachments: [],
      createdAt: ts,
      updatedAt: ts,
    },
  ];
}

function seedWorkflows(): WorkflowItem[] {
  return [];
}

// Memory backing store (always used when DEMO_MODE or Firestore isn't configured yet)
export interface PasswordResetRecord {
  tokenHash: string;
  uid: string;
  email: string;
  portal: 'admin' | 'user';
  expiresAt: number;
  used: boolean;
  createdAt: string;
}

class LocalStore {
  users: UserProfile[] = seedUsers();
  tasks: TaskItem[] = seedTasks();
  workflows: WorkflowItem[] = seedWorkflows();
  auditLogs: AuditLog[] = [
    {
      id: 'log_1',
      category: 'security',
      actorUid: 'u_admin',
      actorRole: 'admin',
      message: 'Initialized AdsVentures Lab V2 with strict HR firewall & 8-level ceiling rules.',
      timestamp: nowIso(),
    },
  ];
  attendance: AttendanceRecord[] = [];
  personalNotes: PersonalCalendarNote[] = [];
  projects: ProjectRecord[] = [];
  projectReels: ProjectReelItem[] = [];
  projectActivities: ProjectActivityLog[] = [];
  holidays: CompanyHolidayRecord[] = [];
  clients: ClientRecord[] = [
    {
      id: 'c_lumina',
      name: 'Lumina Skincare',
      city: 'Surat',
      pointOfContact: 'Brand Lead',
      status: 'Active',
      cycleCount: 2,
      taskCount: 3,
      createdAt: nowIso(),
    },
    {
      id: 'c_archived_1',
      name: 'Archive Demo Brand A',
      city: 'Surat',
      pointOfContact: 'Client Desk',
      status: 'Archived',
      archivedAt: '2026-12-05T10:00:00.000Z',
      archivedBy: 'Sr. Project Manager',
      archiveReason: 'Contract ended',
      previousStatus: 'Active',
      cycleCount: 1,
      taskCount: 4,
      createdAt: nowIso(),
    },
  ];
  chatGroups: ChatGroup[] = [
    {
      id: 'grp_production',
      name: 'Production Sync',
      memberUids: ['u_sr_pm', 'u_jr_pm', 'u_sr_ve', 'u_sr_gd', 'u_sr_vg'],
      createdByUid: 'u_sr_pm',
      createdAt: nowIso(),
    },
  ];
  chatMessages: ChatMessage[] = [
    {
      id: 'msg_seed_1',
      threadId: 'dm_u_sr_dmm__u_sr_pm',
      senderUid: 'u_sr_dmm',
      senderName: 'Sr. DMM Lead',
      senderRole: 'sr_dmm',
      text: 'Content floor plan ready for review.',
      timestamp: nowIso(),
    },
  ];
  settings: SystemSettings = {
    agencyName: 'AdsVentures Lab',
    sessionTtlHours: 1,
    strictPortalSeparation: true,
    enforceHrFirewall: true,
    requireClientApprovalBeforePublish: true,
    updatedAt: nowIso(),
    updatedByUid: 'u_admin',
  };
  departments: DepartmentRecord[] = seedDepartments();
  hrRequests: HrRequestRecord[] = [];
  payrollSlips: PayrollSlipRecord[] = [];
  customRoles: CustomRoleRecord[] = [];
  passwordResets: PasswordResetRecord[] = [];
  notifications: NotificationRecord[] = [];
  pushSubscriptions: PushSubscriptionRecord[] = [];
}

const mem = new LocalStore();

// Helper: strip MongoDB internal _id before returning typed domain objects
function stripId<T>(doc: Record<string, unknown> | null): T | null {
  if (!doc) return null;
  const { _id: _ignored, ...rest } = doc;
  return rest as T;
}

function stripIds<T>(docs: Record<string, unknown>[]): T[] {
  return docs.map((d) => stripId<T>(d)!);
}

async function seedCollectionIfEmpty<T extends object>(
  name: string,
  items: T[],
  keyFn: (item: T) => string
): Promise<void> {
  const mdb = getMongoDb();
  if (!mdb || items.length === 0) return;
  const col = mdb.collection(name);
  const count = await col.countDocuments();
  if (count > 0) return;
  const docs = items.map((item) => ({ ...item, _id: keyFn(item) as unknown }));
  await col.insertMany(docs as any[]);
}

function normalizeDeptDisplay(d: DepartmentRecord): DepartmentRecord {
  if (d.slug === 'social_media_marketing' && /social media/i.test(d.name)) {
    return {
      ...d,
      name: 'Digital Marketing',
      code: d.code === 'SMM' ? 'DM' : d.code,
      menuItems: d.menuItems.map((m) =>
        m.key === 'smm_tasks' ? { ...m, label: 'Digital Marketing Tasks' } : m
      ),
    };
  }
  return d;
}

export const store = {
  isFirestore: () => useFirestore && db !== null,
  isMongo: () => !useFirestore && isMongoReady(),
  getMode: (): 'firestore' | 'mongodb' | 'demo-local' =>
    useFirestore && db !== null ? 'firestore' : isMongoReady() ? 'mongodb' : 'demo-local',
  getMongoDbName: () => getMongoDbName(),

  /**
   * Non-destructive initial seed for an empty temporary MongoDB database.
   * Never drops, truncates, or overwrites any collection that already contains documents.
   */
  async seedMongoIfEmpty(): Promise<void> {
    const mdb = getMongoDb();
    if (!mdb) return;
    await Promise.all([
      seedCollectionIfEmpty('users', mem.users, (u) => u.uid),
      seedCollectionIfEmpty('departments', mem.departments, (d) => d.slug),
      seedCollectionIfEmpty('tasks', mem.tasks, (t) => t.id),
      seedCollectionIfEmpty('workflows', mem.workflows, (w) => w.id),
      seedCollectionIfEmpty('attendance', mem.attendance, (a) => a.id),
      seedCollectionIfEmpty('clients', mem.clients, (c) => c.id),
      seedCollectionIfEmpty('chatGroups', mem.chatGroups, (g) => g.id),
      seedCollectionIfEmpty('chatMessages', mem.chatMessages, (m) => m.id),
      seedCollectionIfEmpty('auditLogs', mem.auditLogs, (l) => l.id),
      seedCollectionIfEmpty('hrRequests', mem.hrRequests, (r) => r.id),
      (async () => {
        const col = mdb.collection('settings');
        const existing = await col.findOne({ _id: 'global' as any });
        if (!existing) {
          await col.insertOne({ ...mem.settings, _id: 'global' as any });
        }
      })(),
    ]);
  },

  async listUsers(): Promise<UserProfile[]> {
    if (useFirestore && db) {
      const snap = await db.collection('users').get();
      if (!snap.empty) return snap.docs.map((d) => d.data() as UserProfile);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('users').find({}).toArray();
      return stripIds<UserProfile>(docs as any);
    }
    return mem.users;
  },

  async getUser(uid: string): Promise<UserProfile | null> {
    if (useFirestore && db) {
      const doc = await db.collection('users').doc(uid).get();
      if (doc.exists) return doc.data() as UserProfile;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('users').findOne({ _id: uid as any });
      return stripId<UserProfile>(doc as any);
    }
    return mem.users.find((u) => u.uid === uid) || null;
  },

  async updateUser(uid: string, patch: Partial<UserProfile>): Promise<UserProfile | null> {
    const existing = await this.getUser(uid);
    if (!existing) return null;
    const updated: UserProfile = { ...existing, ...patch, updatedAt: nowIso() };
    if (useFirestore && db) {
      await db.collection('users').doc(uid).set(updated, { merge: true });
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('users').replaceOne(
        { _id: uid as any },
        { ...updated, _id: uid as any },
        { upsert: true }
      );
    } else {
      mem.users = mem.users.map((u) => (u.uid === uid ? updated : u));
    }
    return updated;
  },

  /** Atomic toggle for HR Team Chat access — never resets or overwrites other user fields. */
  async setChatEnabled(uid: string, chatEnabled: boolean): Promise<UserProfile | null> {
    const ts = nowIso();
    if (useFirestore && db) {
      await db.collection('users').doc(uid).set({ chatEnabled, updatedAt: ts }, { merge: true });
      return this.getUser(uid);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      await mdb.collection('users').updateOne(
        { _id: uid as any },
        { $set: { chatEnabled, updatedAt: ts } }
      );
      return this.getUser(uid);
    }
    const existing = mem.users.find((u) => u.uid === uid);
    if (!existing) return null;
    existing.chatEnabled = chatEnabled;
    existing.updatedAt = ts;
    return existing;
  },

  async listTasks(): Promise<TaskItem[]> {
    if (useFirestore && db) {
      const snap = await db.collection('tasks').orderBy('createdAt', 'desc').get();
      return snap.docs.map((d) => d.data() as TaskItem);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('tasks').find({}).sort({ createdAt: -1 }).toArray();
      return stripIds<TaskItem>(docs as any);
    }
    return mem.tasks;
  },

  async saveTask(task: TaskItem): Promise<TaskItem> {
    if (useFirestore && db) {
      await db.collection('tasks').doc(task.id).set(task);
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('tasks').replaceOne(
        { _id: task.id as any },
        { ...task, _id: task.id as any },
        { upsert: true }
      );
    } else {
      const idx = mem.tasks.findIndex((t) => t.id === task.id);
      if (idx >= 0) mem.tasks[idx] = task;
      else mem.tasks.unshift(task);
    }
    return task;
  },

  async getTask(id: string): Promise<TaskItem | null> {
    if (useFirestore && db) {
      const doc = await db.collection('tasks').doc(id).get();
      return doc.exists ? (doc.data() as TaskItem) : null;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('tasks').findOne({ _id: id as any });
      return stripId<TaskItem>(doc as any);
    }
    return mem.tasks.find((t) => t.id === id) || null;
  },

  async deleteTask(id: string): Promise<boolean> {
    if (useFirestore && db) {
      const ref = db.collection('tasks').doc(id);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.delete();
      const notifSnap = await db.collection('notifications').where('taskId', '==', id).get();
      if (!notifSnap.empty) {
        const batch = db.batch();
        notifSnap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      return true;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const res = await mdb.collection('tasks').deleteOne({ _id: id as any });
      await mdb.collection('notifications').deleteMany({ taskId: id });
      return res.deletedCount > 0;
    }
    const before = mem.tasks.length;
    mem.tasks = mem.tasks.filter((t) => t.id !== id);
    mem.notifications = mem.notifications.filter((n) => n.taskId !== id);
    return mem.tasks.length < before;
  },

  async listWorkflows(): Promise<WorkflowItem[]> {
    if (useFirestore && db) {
      const snap = await db.collection('workflows').orderBy('updatedAt', 'desc').get();
      return snap.docs.map((d) => d.data() as WorkflowItem);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('workflows').find({}).sort({ updatedAt: -1 }).toArray();
      return stripIds<WorkflowItem>(docs as any);
    }
    return mem.workflows;
  },

  async getWorkflow(id: string): Promise<WorkflowItem | null> {
    if (useFirestore && db) {
      const doc = await db.collection('workflows').doc(id).get();
      return doc.exists ? (doc.data() as WorkflowItem) : null;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('workflows').findOne({ _id: id as any });
      return stripId<WorkflowItem>(doc as any);
    }
    return mem.workflows.find((w) => w.id === id) || null;
  },

  async saveWorkflow(wf: WorkflowItem): Promise<WorkflowItem> {
    if (useFirestore && db) {
      await db.collection('workflows').doc(wf.id).set(wf);
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('workflows').replaceOne(
        { _id: wf.id as any },
        { ...wf, _id: wf.id as any },
        { upsert: true }
      );
    } else {
      const idx = mem.workflows.findIndex((w) => w.id === wf.id);
      if (idx >= 0) mem.workflows[idx] = wf;
      else mem.workflows.unshift(wf);
    }
    return wf;
  },

  async deleteWorkflow(id: string): Promise<boolean> {
    if (useFirestore && db) {
      const ref = db.collection('workflows').doc(id);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.delete();
      return true;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const res = await mdb.collection('workflows').deleteOne({ _id: id as any });
      return res.deletedCount > 0;
    }
    const before = mem.workflows.length;
    mem.workflows = mem.workflows.filter((w) => w.id !== id);
    return mem.workflows.length < before;
  },

  async addAudit(entry: Omit<AuditLog, 'id' | 'timestamp'>): Promise<void> {
    const log: AuditLog = {
      ...entry,
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowIso(),
    };
    if (useFirestore && db) {
      await db.collection('auditLogs').doc(log.id).set(log);
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('auditLogs').insertOne({ ...log, _id: log.id as any });
    } else {
      mem.auditLogs.unshift(log);
      if (mem.auditLogs.length > 200) mem.auditLogs.pop();
    }
  },

  async listAudit(): Promise<AuditLog[]> {
    if (useFirestore && db) {
      const snap = await db.collection('auditLogs').orderBy('timestamp', 'desc').limit(100).get();
      return snap.docs.map((d) => d.data() as AuditLog);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('auditLogs').find({}).sort({ timestamp: -1 }).limit(100).toArray();
      return stripIds<AuditLog>(docs as any);
    }
    return mem.auditLogs;
  },

  async getAttendance(uid: string, date: string): Promise<AttendanceRecord | null> {
    const id = `${uid}_${date}`;
    if (useFirestore && db) {
      const doc = await db.collection('attendance').doc(id).get();
      return doc.exists ? (doc.data() as AttendanceRecord) : null;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('attendance').findOne({ _id: id as any });
      return stripId<AttendanceRecord>(doc as any);
    }
    return mem.attendance.find((r) => r.id === id) || null;
  },

  async saveAttendance(record: AttendanceRecord): Promise<AttendanceRecord> {
    if (useFirestore && db) {
      await db.collection('attendance').doc(record.id).set(record);
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('attendance').replaceOne(
        { _id: record.id as any },
        { ...record, _id: record.id as any },
        { upsert: true }
      );
    } else {
      const idx = mem.attendance.findIndex((r) => r.id === record.id);
      if (idx >= 0) mem.attendance[idx] = record;
      else mem.attendance.unshift(record);
    }
    return record;
  },

  async listAttendanceForUser(uid: string): Promise<AttendanceRecord[]> {
    if (useFirestore && db) {
      const snap = await db.collection('attendance').where('uid', '==', uid).get();
      return snap.docs.map((d) => d.data() as AttendanceRecord);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('attendance').find({ uid }).sort({ date: -1 }).toArray();
      return stripIds<AttendanceRecord>(docs as any);
    }
    return mem.attendance.filter((r) => r.uid === uid).sort((a, b) => b.date.localeCompare(a.date));
  },

  async listAllAttendance(date?: string): Promise<AttendanceRecord[]> {
    if (useFirestore && db) {
      const col = db.collection('attendance');
      const snap = date ? await col.where('date', '==', date).get() : await col.get();
      return snap.docs.map((d) => d.data() as AttendanceRecord);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const query = date ? { date } : {};
      const docs = await mdb.collection('attendance').find(query).sort({ updatedAt: -1 }).toArray();
      return stripIds<AttendanceRecord>(docs as any);
    }
    const items = date ? mem.attendance.filter((r) => r.date === date) : mem.attendance;
    return items.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async listClients(): Promise<ClientRecord[]> {
    if (useFirestore && db) {
      const snap = await db.collection('clients').get();
      if (!snap.empty) return snap.docs.map((d) => d.data() as ClientRecord);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('clients').find({}).sort({ createdAt: -1 }).toArray();
      return stripIds<ClientRecord>(docs as any);
    }
    return mem.clients;
  },

  async saveClient(c: ClientRecord): Promise<ClientRecord> {
    if (useFirestore && db) {
      await db.collection('clients').doc(c.id).set(c);
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('clients').replaceOne(
        { _id: c.id as any },
        { ...c, _id: c.id as any },
        { upsert: true }
      );
    } else {
      const idx = mem.clients.findIndex((x) => x.id === c.id);
      if (idx >= 0) mem.clients[idx] = c;
      else mem.clients.unshift(c);
    }
    return c;
  },

  async deleteClient(id: string): Promise<boolean> {
    if (useFirestore && db) {
      const ref = db.collection('clients').doc(id);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.delete();
      return true;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const result = await mdb.collection('clients').deleteOne({ _id: id as any });
      return result.deletedCount > 0;
    }
    const idx = mem.clients.findIndex((x) => x.id === id);
    if (idx < 0) return false;
    mem.clients.splice(idx, 1);
    return true;
  },

  async listChatGroups(): Promise<ChatGroup[]> {
    if (useFirestore && db) {
      const snap = await db.collection('chatGroups').get();
      if (!snap.empty) return snap.docs.map((d) => d.data() as ChatGroup);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('chatGroups').find({}).toArray();
      return stripIds<ChatGroup>(docs as any);
    }
    return mem.chatGroups;
  },

  async saveChatGroup(g: ChatGroup): Promise<ChatGroup> {
    if (useFirestore && db) {
      await db.collection('chatGroups').doc(g.id).set(g);
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('chatGroups').replaceOne(
        { _id: g.id as any },
        { ...g, _id: g.id as any },
        { upsert: true }
      );
    } else {
      mem.chatGroups.unshift(g);
    }
    return g;
  },

  async listChatMessages(threadId?: string): Promise<ChatMessage[]> {
    if (useFirestore && db) {
      const col = db.collection('chatMessages');
      const snap = threadId ? await col.where('threadId', '==', threadId).get() : await col.get();
      return snap.docs.map((d) => d.data() as ChatMessage).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const query = threadId ? { threadId } : {};
      const docs = await mdb.collection('chatMessages').find(query).sort({ timestamp: 1 }).toArray();
      return stripIds<ChatMessage>(docs as any);
    }
    const items = threadId ? mem.chatMessages.filter((m) => m.threadId === threadId) : mem.chatMessages;
    return items.slice().sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  },

  async getChatMessage(id: string): Promise<ChatMessage | null> {
    if (useFirestore && db) {
      const doc = await db.collection('chatMessages').doc(id).get();
      return doc.exists ? (doc.data() as ChatMessage) : null;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('chatMessages').findOne({ _id: id as any });
      return doc ? stripId<ChatMessage>(doc as any) : null;
    }
    return mem.chatMessages.find((m) => m.id === id) || null;
  },

  async saveChatMessage(m: ChatMessage): Promise<ChatMessage> {
    if (useFirestore && db) {
      await db.collection('chatMessages').doc(m.id).set(m);
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('chatMessages').replaceOne(
        { _id: m.id as any },
        { ...m, _id: m.id as any },
        { upsert: true }
      );
    } else {
      const idx = mem.chatMessages.findIndex((x) => x.id === m.id);
      if (idx >= 0) mem.chatMessages[idx] = m;
      else mem.chatMessages.push(m);
    }
    return m;
  },

  async getSettings(): Promise<SystemSettings> {
    if (useFirestore && db) {
      const doc = await db.collection('settings').doc('global').get();
      if (doc.exists) return doc.data() as SystemSettings;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('settings').findOne({ _id: 'global' as any });
      if (doc) return stripId<SystemSettings>(doc as any)!;
    }
    return mem.settings;
  },

  async saveSettings(next: SystemSettings): Promise<SystemSettings> {
    if (useFirestore && db) {
      await db.collection('settings').doc('global').set(next, { merge: true });
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('settings').replaceOne(
        { _id: 'global' as any },
        { ...next, _id: 'global' as any },
        { upsert: true }
      );
    } else {
      mem.settings = next;
    }
    return next;
  },

  async createUser(user: UserProfile): Promise<UserProfile> {
    if (useFirestore && db) {
      await db.collection('users').doc(user.uid).set(user);
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('users').replaceOne(
        { _id: user.uid as any },
        { ...user, _id: user.uid as any },
        { upsert: true }
      );
    } else {
      mem.users.push(user);
    }
    return user;
  },

  async listDepartments(): Promise<DepartmentRecord[]> {
    if (useFirestore && db) {
      const snap = await db.collection('departments').get();
      if (!snap.empty) return snap.docs.map((d) => normalizeDeptDisplay(d.data() as DepartmentRecord));
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('departments').find({}).toArray();
      return stripIds<DepartmentRecord>(docs as any).map(normalizeDeptDisplay);
    }
    return mem.departments.map(normalizeDeptDisplay);
  },

  async getDepartment(slug: string): Promise<DepartmentRecord | null> {
    if (useFirestore && db) {
      const doc = await db.collection('departments').doc(slug).get();
      if (doc.exists) return normalizeDeptDisplay(doc.data() as DepartmentRecord);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('departments').findOne({ _id: slug as any });
      const found = stripId<DepartmentRecord>(doc as any);
      return found ? normalizeDeptDisplay(found) : null;
    }
    const found = mem.departments.find((d) => d.slug === slug) || null;
    return found ? normalizeDeptDisplay(found) : null;
  },

  async saveDepartment(dept: DepartmentRecord): Promise<DepartmentRecord> {
    if (useFirestore && db) {
      await db.collection('departments').doc(dept.slug).set(dept, { merge: true });
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('departments').replaceOne(
        { _id: dept.slug as any },
        { ...dept, _id: dept.slug as any },
        { upsert: true }
      );
    } else {
      const idx = mem.departments.findIndex((d) => d.slug === dept.slug);
      if (idx >= 0) mem.departments[idx] = dept;
      else mem.departments.push(dept);
    }
    return dept;
  },

  async deleteDepartment(slug: string): Promise<boolean> {
    if (useFirestore && db) {
      await db.collection('departments').doc(slug).delete();
      return true;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const result = await mdb.collection('departments').deleteOne({ _id: slug as any });
      return result.deletedCount > 0;
    }
    const before = mem.departments.length;
    mem.departments = mem.departments.filter((d) => d.slug !== slug);
    return mem.departments.length < before;
  },

  async deleteUser(uid: string): Promise<boolean> {
    if (useFirestore && db) {
      await db.collection('users').doc(uid).delete();
      return true;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const result = await mdb.collection('users').deleteOne({ _id: uid as any });
      return result.deletedCount > 0;
    }
    const before = mem.users.length;
    mem.users = mem.users.filter((u) => u.uid !== uid);
    return mem.users.length < before;
  },

  async listHrRequests(): Promise<HrRequestRecord[]> {
    if (useFirestore && db) {
      const snap = await db.collection('hrRequests').orderBy('createdAt', 'desc').get();
      return snap.docs.map((d) => d.data() as HrRequestRecord);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('hrRequests').find({}).sort({ createdAt: -1 }).toArray();
      return stripIds<HrRequestRecord>(docs as any);
    }
    return mem.hrRequests.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async getHrRequest(id: string): Promise<HrRequestRecord | null> {
    if (useFirestore && db) {
      const doc = await db.collection('hrRequests').doc(id).get();
      return doc.exists ? (doc.data() as HrRequestRecord) : null;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('hrRequests').findOne({ _id: id as any });
      return stripId<HrRequestRecord>(doc as any);
    }
    return mem.hrRequests.find((r) => r.id === id) || null;
  },

  async saveHrRequest(reqRec: HrRequestRecord): Promise<HrRequestRecord> {
    if (useFirestore && db) {
      await db.collection('hrRequests').doc(reqRec.id).set(reqRec, { merge: true });
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('hrRequests').replaceOne(
        { _id: reqRec.id as any },
        { ...reqRec, _id: reqRec.id as any },
        { upsert: true }
      );
    } else {
      const idx = mem.hrRequests.findIndex((r) => r.id === reqRec.id);
      if (idx >= 0) mem.hrRequests[idx] = reqRec;
      else mem.hrRequests.unshift(reqRec);
    }
    return reqRec;
  },

  async savePasswordReset(rec: PasswordResetRecord): Promise<PasswordResetRecord> {
    if (useFirestore && db) {
      await db.collection('passwordResets').doc(rec.tokenHash).set(rec);
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('passwordResets').replaceOne(
        { _id: rec.tokenHash as any },
        { ...rec, _id: rec.tokenHash as any },
        { upsert: true }
      );
    } else {
      const idx = mem.passwordResets.findIndex((r) => r.tokenHash === rec.tokenHash);
      if (idx >= 0) mem.passwordResets[idx] = rec;
      else mem.passwordResets.unshift(rec);
    }
    return rec;
  },

  async getPasswordReset(tokenHash: string): Promise<PasswordResetRecord | null> {
    if (useFirestore && db) {
      const doc = await db.collection('passwordResets').doc(tokenHash).get();
      return doc.exists ? (doc.data() as PasswordResetRecord) : null;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('passwordResets').findOne({ _id: tokenHash as any });
      return stripId<PasswordResetRecord>(doc as any);
    }
    return mem.passwordResets.find((r) => r.tokenHash === tokenHash) || null;
  },

  async markPasswordResetUsed(tokenHash: string): Promise<void> {
    const existing = await this.getPasswordReset(tokenHash);
    if (!existing) return;
    const updated: PasswordResetRecord = { ...existing, used: true };
    await this.savePasswordReset(updated);
  },

  async listNotificationsForUser(uid: string): Promise<NotificationRecord[]> {
    if (useFirestore && db) {
      const snap = await db.collection('notifications').where('recipientUid', '==', uid).get();
      return snap.docs
        .map((d) => d.data() as NotificationRecord)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb
        .collection('notifications')
        .find({ recipientUid: uid })
        .sort({ createdAt: -1 })
        .limit(100)
        .toArray();
      return stripIds<NotificationRecord>(docs as any);
    }
    return mem.notifications
      .filter((n) => n.recipientUid === uid)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async listAllNotifications(): Promise<NotificationRecord[]> {
    if (useFirestore && db) {
      const snap = await db.collection('notifications').orderBy('createdAt', 'desc').limit(150).get();
      return snap.docs.map((d) => d.data() as NotificationRecord);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb
        .collection('notifications')
        .find({})
        .sort({ createdAt: -1 })
        .limit(150)
        .toArray();
      return stripIds<NotificationRecord>(docs as any);
    }
    return mem.notifications.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 150);
  },

  async getNotification(id: string): Promise<NotificationRecord | null> {
    if (useFirestore && db) {
      const doc = await db.collection('notifications').doc(id).get();
      return doc.exists ? (doc.data() as NotificationRecord) : null;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('notifications').findOne({ _id: id as any });
      return stripId<NotificationRecord>(doc as any);
    }
    return mem.notifications.find((n) => n.id === id) || null;
  },

  async findNotificationByDedupeKey(recipientUid: string, dedupeKey: string): Promise<NotificationRecord | null> {
    if (!dedupeKey) return null;
    if (useFirestore && db) {
      const snap = await db
        .collection('notifications')
        .where('recipientUid', '==', recipientUid)
        .where('dedupeKey', '==', dedupeKey)
        .limit(1)
        .get();
      return snap.empty ? null : (snap.docs[0].data() as NotificationRecord);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('notifications').findOne({ recipientUid, dedupeKey });
      return stripId<NotificationRecord>(doc as any);
    }
    return mem.notifications.find((n) => n.recipientUid === recipientUid && n.dedupeKey === dedupeKey) || null;
  },

  async saveNotification(rec: NotificationRecord): Promise<NotificationRecord> {
    if (useFirestore && db) {
      await db.collection('notifications').doc(rec.id).set(rec, { merge: true });
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('notifications').replaceOne(
        { _id: rec.id as any },
        { ...rec, _id: rec.id as any },
        { upsert: true }
      );
    } else {
      const idx = mem.notifications.findIndex((n) => n.id === rec.id);
      if (idx >= 0) mem.notifications[idx] = rec;
      else mem.notifications.unshift(rec);
      if (mem.notifications.length > 300) mem.notifications.pop();
    }
    return rec;
  },

  async markAllNotificationsRead(uid: string): Promise<number> {
    const now = nowIso();
    if (useFirestore && db) {
      const snap = await db.collection('notifications').where('recipientUid', '==', uid).where('read', '==', false).get();
      const batch = db.batch();
      snap.docs.forEach((d) => batch.update(d.ref, { read: true, readAt: now }));
      await batch.commit();
      return snap.size;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const res = await mdb
        .collection('notifications')
        .updateMany({ recipientUid: uid, read: false }, { $set: { read: true, readAt: now } });
      return res.modifiedCount;
    }
    let count = 0;
    mem.notifications = mem.notifications.map((n) => {
      if (n.recipientUid === uid && !n.read) {
        count += 1;
        return { ...n, read: true, readAt: now };
      }
      return n;
    });
    return count;
  },

  async listPayrollSlips(): Promise<PayrollSlipRecord[]> {
    if (useFirestore && db) {
      const snap = await db.collection('payrollSlips').orderBy('updatedAt', 'desc').get();
      return snap.docs.map((d) => d.data() as PayrollSlipRecord);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('payrollSlips').find({}).sort({ updatedAt: -1 }).toArray();
      return stripIds<PayrollSlipRecord>(docs as any);
    }
    return mem.payrollSlips.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async getPayrollSlip(id: string): Promise<PayrollSlipRecord | null> {
    if (useFirestore && db) {
      const doc = await db.collection('payrollSlips').doc(id).get();
      return doc.exists ? (doc.data() as PayrollSlipRecord) : null;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('payrollSlips').findOne({ _id: id as any });
      return stripId<PayrollSlipRecord>(doc as any);
    }
    return mem.payrollSlips.find((p) => p.id === id) || null;
  },

  async savePayrollSlip(rec: PayrollSlipRecord): Promise<PayrollSlipRecord> {
    if (useFirestore && db) {
      await db.collection('payrollSlips').doc(rec.id).set(rec, { merge: true });
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('payrollSlips').replaceOne(
        { _id: rec.id as any },
        { ...rec, _id: rec.id as any },
        { upsert: true }
      );
    } else {
      const idx = mem.payrollSlips.findIndex((p) => p.id === rec.id);
      if (idx >= 0) mem.payrollSlips[idx] = rec;
      else mem.payrollSlips.unshift(rec);
    }
    return rec;
  },

  async deletePayrollSlip(id: string): Promise<boolean> {
    if (useFirestore && db) {
      await db.collection('payrollSlips').doc(id).delete();
      return true;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const res = await mdb.collection('payrollSlips').deleteOne({ _id: id as any });
      return res.deletedCount > 0;
    }
    const before = mem.payrollSlips.length;
    mem.payrollSlips = mem.payrollSlips.filter((p) => p.id !== id);
    return mem.payrollSlips.length < before;
  },

  async listCustomRoles(): Promise<CustomRoleRecord[]> {
    if (useFirestore && db) {
      const snap = await db.collection('customRoles').orderBy('createdAt', 'desc').get();
      return snap.docs.map((d) => d.data() as CustomRoleRecord);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('customRoles').find({}).sort({ createdAt: -1 }).toArray();
      return stripIds<CustomRoleRecord>(docs as any);
    }
    return mem.customRoles.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async getCustomRole(id: string): Promise<CustomRoleRecord | null> {
    if (useFirestore && db) {
      const doc = await db.collection('customRoles').doc(id).get();
      return doc.exists ? (doc.data() as CustomRoleRecord) : null;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('customRoles').findOne({ _id: id as any });
      return stripId<CustomRoleRecord>(doc as any);
    }
    return mem.customRoles.find((r) => r.id === id) || null;
  },

  async saveCustomRole(rec: CustomRoleRecord): Promise<CustomRoleRecord> {
    if (useFirestore && db) {
      await db.collection('customRoles').doc(rec.id).set(rec, { merge: true });
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('customRoles').replaceOne(
        { _id: rec.id as any },
        { ...rec, _id: rec.id as any },
        { upsert: true }
      );
    } else {
      const idx = mem.customRoles.findIndex((r) => r.id === rec.id);
      if (idx >= 0) mem.customRoles[idx] = rec;
      else mem.customRoles.unshift(rec);
    }
    return rec;
  },

  async deleteCustomRole(id: string): Promise<boolean> {
    if (useFirestore && db) {
      await db.collection('customRoles').doc(id).delete();
      return true;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const res = await mdb.collection('customRoles').deleteOne({ _id: id as any });
      return res.deletedCount > 0;
    }
    const before = mem.customRoles.length;
    mem.customRoles = mem.customRoles.filter((r) => r.id !== id);
    return mem.customRoles.length < before;
  },

  async listPersonalNotesForUser(ownerUid: string): Promise<PersonalCalendarNote[]> {
    if (useFirestore && db) {
      const snap = await db.collection('personalNotes').where('ownerUid', '==', ownerUid).get();
      return snap.docs.map((d) => d.data() as PersonalCalendarNote).sort((a, b) => a.date.localeCompare(b.date));
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('personalNotes').find({ ownerUid }).sort({ date: 1 }).toArray();
      return stripIds<PersonalCalendarNote>(docs as any);
    }
    return mem.personalNotes.filter((n) => n.ownerUid === ownerUid).sort((a, b) => a.date.localeCompare(b.date));
  },

  async getPersonalNote(id: string): Promise<PersonalCalendarNote | null> {
    if (useFirestore && db) {
      const doc = await db.collection('personalNotes').doc(id).get();
      return doc.exists ? (doc.data() as PersonalCalendarNote) : null;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('personalNotes').findOne({ _id: id as any });
      return stripId<PersonalCalendarNote>(doc as any);
    }
    return mem.personalNotes.find((n) => n.id === id) || null;
  },

  async savePersonalNote(note: PersonalCalendarNote): Promise<PersonalCalendarNote> {
    if (useFirestore && db) {
      await db.collection('personalNotes').doc(note.id).set(note, { merge: true });
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('personalNotes').replaceOne(
        { _id: note.id as any },
        { ...note, _id: note.id as any },
        { upsert: true }
      );
    } else {
      const idx = mem.personalNotes.findIndex((n) => n.id === note.id);
      if (idx >= 0) mem.personalNotes[idx] = note;
      else mem.personalNotes.unshift(note);
    }
    return note;
  },

  async deletePersonalNote(id: string): Promise<boolean> {
    if (useFirestore && db) {
      const ref = db.collection('personalNotes').doc(id);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.delete();
      return true;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const res = await mdb.collection('personalNotes').deleteOne({ _id: id as any });
      return res.deletedCount > 0;
    }
    const before = mem.personalNotes.length;
    mem.personalNotes = mem.personalNotes.filter((n) => n.id !== id);
    return mem.personalNotes.length < before;
  },

  // ==================== PROJECTS, REELS & ACTIVITY LOGS ====================
  async listProjects(): Promise<ProjectRecord[]> {
    if (useFirestore && db) {
      const snap = await db.collection('projects').orderBy('createdAt', 'desc').get();
      return snap.docs.map((d) => d.data() as ProjectRecord);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('projects').find({}).sort({ createdAt: -1 }).toArray();
      return stripIds<ProjectRecord>(docs as any);
    }
    return mem.projects.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async getProject(id: string): Promise<ProjectRecord | null> {
    if (useFirestore && db) {
      const doc = await db.collection('projects').doc(id).get();
      return doc.exists ? (doc.data() as ProjectRecord) : null;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('projects').findOne({ _id: id as any });
      return stripId<ProjectRecord>(doc as any);
    }
    return mem.projects.find((p) => p.id === id) || null;
  },

  async saveProject(project: ProjectRecord): Promise<ProjectRecord> {
    if (useFirestore && db) {
      await db.collection('projects').doc(project.id).set(project, { merge: true });
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('projects').replaceOne(
        { _id: project.id as any },
        { ...project, _id: project.id as any },
        { upsert: true }
      );
    } else {
      const idx = mem.projects.findIndex((p) => p.id === project.id);
      if (idx >= 0) mem.projects[idx] = project;
      else mem.projects.unshift(project);
    }
    return project;
  },

  async deleteProject(id: string): Promise<boolean> {
    if (useFirestore && db) {
      await db.collection('projects').doc(id).delete();
      const reelsSnap = await db.collection('projectReels').where('projectId', '==', id).get();
      await Promise.all(reelsSnap.docs.map((d) => d.ref.delete()));
      return true;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const res = await mdb.collection('projects').deleteOne({ _id: id as any });
      await mdb.collection('projectReels').deleteMany({ projectId: id });
      return res.deletedCount > 0;
    }
    const before = mem.projects.length;
    mem.projects = mem.projects.filter((p) => p.id !== id);
    mem.projectReels = mem.projectReels.filter((r) => r.projectId !== id);
    return mem.projects.length < before;
  },

  async listProjectReels(projectId?: string): Promise<ProjectReelItem[]> {
    if (useFirestore && db) {
      const col = db.collection('projectReels');
      const snap = projectId ? await col.where('projectId', '==', projectId).get() : await col.get();
      return snap.docs.map((d) => d.data() as ProjectReelItem).sort((a, b) => a.reelNumber - b.reelNumber);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const q = projectId ? { projectId } : {};
      const docs = await mdb.collection('projectReels').find(q).sort({ reelNumber: 1 }).toArray();
      return stripIds<ProjectReelItem>(docs as any);
    }
    const list = projectId ? mem.projectReels.filter((r) => r.projectId === projectId) : mem.projectReels;
    return list.slice().sort((a, b) => a.reelNumber - b.reelNumber);
  },

  async getProjectReel(id: string): Promise<ProjectReelItem | null> {
    if (useFirestore && db) {
      const doc = await db.collection('projectReels').doc(id).get();
      return doc.exists ? (doc.data() as ProjectReelItem) : null;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const doc = await mdb.collection('projectReels').findOne({ _id: id as any });
      return stripId<ProjectReelItem>(doc as any);
    }
    return mem.projectReels.find((r) => r.id === id) || null;
  },

  async saveProjectReel(reel: ProjectReelItem): Promise<ProjectReelItem> {
    if (useFirestore && db) {
      await db.collection('projectReels').doc(reel.id).set(reel, { merge: true });
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('projectReels').replaceOne(
        { _id: reel.id as any },
        { ...reel, _id: reel.id as any },
        { upsert: true }
      );
    } else {
      const idx = mem.projectReels.findIndex((r) => r.id === reel.id);
      if (idx >= 0) mem.projectReels[idx] = reel;
      else mem.projectReels.push(reel);
    }
    return reel;
  },

  async addProjectActivity(entry: Omit<ProjectActivityLog, 'id' | 'timestamp'>): Promise<ProjectActivityLog> {
    const log: ProjectActivityLog = {
      ...entry,
      id: `pact_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowIso(),
    };
    if (useFirestore && db) {
      await db.collection('projectActivities').doc(log.id).set(log);
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('projectActivities').insertOne({ ...log, _id: log.id as any });
    } else {
      mem.projectActivities.unshift(log);
    }
    return log;
  },

  async listProjectActivities(projectId: string): Promise<ProjectActivityLog[]> {
    if (useFirestore && db) {
      const snap = await db.collection('projectActivities').where('projectId', '==', projectId).get();
      return snap.docs.map((d) => d.data() as ProjectActivityLog).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('projectActivities').find({ projectId }).sort({ timestamp: -1 }).toArray();
      return stripIds<ProjectActivityLog>(docs as any);
    }
    return mem.projectActivities
      .filter((a) => a.projectId === projectId)
      .slice()
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  },

  async listHolidays(): Promise<CompanyHolidayRecord[]> {
    if (useFirestore && db) {
      const snap = await db.collection('holidays').get();
      return snap.docs.map((d) => d.data() as CompanyHolidayRecord).sort((a, b) => a.date.localeCompare(b.date));
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('holidays').find({}).sort({ date: 1 }).toArray();
      return stripIds<CompanyHolidayRecord>(docs as any);
    }
    return mem.holidays.slice().sort((a, b) => a.date.localeCompare(b.date));
  },

  async saveHoliday(holiday: CompanyHolidayRecord): Promise<CompanyHolidayRecord> {
    if (useFirestore && db) {
      await db.collection('holidays').doc(holiday.id).set(holiday, { merge: true });
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('holidays').replaceOne(
        { _id: holiday.id as any },
        { ...holiday, _id: holiday.id as any },
        { upsert: true }
      );
    } else {
      const idx = mem.holidays.findIndex((h) => h.id === holiday.id || h.date === holiday.date);
      if (idx >= 0) mem.holidays[idx] = holiday;
      else mem.holidays.push(holiday);
    }
    return holiday;
  },

  async deleteHoliday(id: string): Promise<boolean> {
    if (useFirestore && db) {
      await db.collection('holidays').doc(id).delete();
      return true;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const res = await mdb.collection('holidays').deleteOne({ _id: id as any });
      return res.deletedCount > 0;
    }
    const before = mem.holidays.length;
    mem.holidays = mem.holidays.filter((h) => h.id !== id && h.date !== id);
    return mem.holidays.length < before;
  },

  async savePushSubscription(sub: PushSubscriptionRecord): Promise<PushSubscriptionRecord> {
    if (useFirestore && db) {
      await db.collection('pushSubscriptions').doc(sub.id).set(sub, { merge: true });
    } else if (isMongoReady() && getMongoDb()) {
      await getMongoDb()!.collection('pushSubscriptions').replaceOne(
        { _id: sub.id as any },
        { ...sub, _id: sub.id as any },
        { upsert: true }
      );
    } else {
      const idx = mem.pushSubscriptions.findIndex((s) => s.id === sub.id || s.endpoint === sub.endpoint);
      if (idx >= 0) mem.pushSubscriptions[idx] = sub;
      else mem.pushSubscriptions.push(sub);
    }
    return sub;
  },

  async listPushSubscriptionsForUser(uid: string): Promise<PushSubscriptionRecord[]> {
    if (useFirestore && db) {
      const snap = await db.collection('pushSubscriptions').where('uid', '==', uid).get();
      return snap.docs.map((d) => d.data() as PushSubscriptionRecord);
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const docs = await mdb.collection('pushSubscriptions').find({ uid }).toArray();
      return stripIds<PushSubscriptionRecord>(docs as any);
    }
    return mem.pushSubscriptions.filter((s) => s.uid === uid);
  },

  async deletePushSubscription(idOrEndpoint: string): Promise<boolean> {
    if (useFirestore && db) {
      await db.collection('pushSubscriptions').doc(idOrEndpoint).delete().catch(() => {});
      const snap = await db.collection('pushSubscriptions').where('endpoint', '==', idOrEndpoint).get();
      await Promise.all(snap.docs.map((d) => d.ref.delete()));
      return true;
    }
    const mdb = getMongoDb();
    if (isMongoReady() && mdb) {
      const res = await mdb.collection('pushSubscriptions').deleteMany({
        $or: [{ _id: idOrEndpoint as any }, { endpoint: idOrEndpoint }],
      });
      return res.deletedCount > 0;
    }
    const before = mem.pushSubscriptions.length;
    mem.pushSubscriptions = mem.pushSubscriptions.filter(
      (s) => s.id !== idOrEndpoint && s.endpoint !== idOrEndpoint
    );
    return mem.pushSubscriptions.length < before;
  },
};
