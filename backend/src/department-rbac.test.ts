import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { evaluateEmployeeMonthLateRules, type AttendanceRecord } from '../../shared/types.js';
import { app } from './index.js';
import { setTestMailSender } from './mailer.js';

let server: http.Server;
let baseUrl = '';

async function req(
  path: string,
  opts: { method?: string; body?: unknown; token?: string } = {}
): Promise<{ status: number; data: Record<string, any> }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, data };
}

before(async () => {
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind ephemeral port.');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
});

test('Dynamic Dept 1: Admin creates a custom department and it appears dynamically', async () => {
  const adminLogin = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token as string;

  const created = await req('/api/admin/departments', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Brand Strategy',
      code: 'BS',
      description: 'Positioning & brand voice',
      customMenus: ['Strategy Briefs', 'Client Decks'],
    },
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.department.slug, 'brand_strategy');
  assert.ok(created.data.department.menuItems.some((m: any) => m.label === 'Strategy Briefs'));
});

test('Dynamic Dept 2: Automatic department login redirection (GD -> Graphic Design, VE -> Video Editing)', async () => {
  const gdLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  });
  assert.equal(gdLogin.status, 200);
  assert.equal(gdLogin.data.redirectPath, '/user/dept/graphic_design');
  assert.ok(gdLogin.data.departmentRecord.menuItems.some((m: any) => m.label === 'My Design Tasks'));

  const veLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.ve@adsventureslab.local', password: 'User@123' },
  });
  assert.equal(veLogin.status, 200);
  assert.equal(veLogin.data.redirectPath, '/user/dept/video_editing');
  assert.ok(veLogin.data.departmentRecord.menuItems.some((m: any) => m.label === 'Raw Footage'));
});

test('Dynamic Dept 3: Cross-department URL/API access blocked with HTTP 403', async () => {
  const gdLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  });
  const gdToken = gdLogin.data.token as string;

  const own = await req('/api/user/dept/graphic_design', { token: gdToken });
  assert.equal(own.status, 200);

  const other = await req('/api/user/dept/video_editing', { token: gdToken });
  assert.equal(other.status, 403);

  const hrAttempt = await req('/api/user/dept/hr', { token: gdToken });
  assert.equal(hrAttempt.status, 403);
});

test('Dynamic Dept 4: Admin creates employee & reassigns department -> old access revoked, history preserved', async () => {
  const adminLogin = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  });
  const adminToken = adminLogin.data.token as string;

  const created = await req('/api/admin/employees', {
    method: 'POST',
    token: adminToken,
    body: {
      displayName: 'Test Designer',
      email: 'test.designer@adsventureslab.local',
      password: 'User@123',
      departmentSlug: 'graphic_design',
      designation: 'Visual Designer',
      role: 'jr_gd',
      active: true,
    },
  });
  assert.equal(created.status, 201);
  const empUid = created.data.employee.uid as string;

  const empLogin1 = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'test.designer@adsventureslab.local', password: 'User@123' },
  });
  assert.equal(empLogin1.data.redirectPath, '/user/dept/graphic_design');
  const empToken = empLogin1.data.token as string;

  // Admin dynamically moves employee from graphic_design -> seo
  const moved = await req(`/api/admin/employees/${empUid}`, {
    method: 'PUT',
    token: adminToken,
    body: { departmentSlug: 'seo', designation: 'SEO Analyst' },
  });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.employee.departmentSlug, 'seo');
  assert.equal(moved.data.employee.previousDepartmentHistory.length, 1);
  assert.equal(moved.data.employee.previousDepartmentHistory[0].fromSlug, 'graphic_design');
  assert.equal(moved.data.employee.previousDepartmentHistory[0].toSlug, 'seo');

  // Even with existing token, /api/user/me immediately reflects NEW department redirect!
  const meAfter = await req('/api/user/me', { token: empToken });
  assert.equal(meAfter.data.redirectPath, '/user/dept/seo');

  // Old department is IMMEDIATELY blocked (403)
  const oldDept = await req('/api/user/dept/graphic_design', { token: empToken });
  assert.equal(oldDept.status, 403);

  // New department is ALLOWED (200)
  const newDept = await req('/api/user/dept/seo', { token: empToken });
  assert.equal(newDept.status, 200);
});

test('Dynamic Dept 5: Sr. PM accesses authorized non-HR departments but is blocked from HR', async () => {
  const pmLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  });
  const pmToken = pmLogin.data.token as string;

  const gd = await req('/api/user/dept/graphic_design', { token: pmToken });
  assert.equal(gd.status, 200);

  const ve = await req('/api/user/dept/video_editing', { token: pmToken });
  assert.equal(ve.status, 200);

  const hr = await req('/api/user/dept/hr', { token: pmToken });
  assert.equal(hr.status, 403);
});

test('Dynamic Dept 6: Default Personal HR (Leave/Regularization/Comp-Off) & HR Approvals Firewall', async () => {
  const gdLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  });
  const gdToken = gdLogin.data.token as string;

  const veLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.ve@adsventureslab.local', password: 'User@123' },
  });
  const veToken = veLogin.data.token as string;

  const hrLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  });
  const hrToken = hrLogin.data.token as string;

  // Graphic Designer submits Leave & Comp-Off requests
  const leave = await req('/api/hr-requests', {
    method: 'POST',
    token: gdToken,
    body: {
      type: 'leave',
      date: '2027-01-10',
      endDate: '2027-01-11',
      subType: 'Casual Leave',
      reason: 'Family event',
    },
  });
  assert.equal(leave.status, 201);
  const leaveId = leave.data.request.id as string;

  const reg = await req('/api/hr-requests', {
    method: 'POST',
    token: gdToken,
    body: {
      type: 'regularization',
      date: '2026-12-24',
      requestedIn: '09:30',
      requestedOut: '18:30',
      reason: 'Missed punch-in',
    },
  });
  assert.equal(reg.status, 201);

  const compOff = await req('/api/hr-requests', {
    method: 'POST',
    token: gdToken,
    body: {
      type: 'comp_off',
      date: '2026-12-20',
      hours: 6,
      reason: 'Sunday client shoot',
    },
  });
  assert.equal(compOff.status, 201);

  // Another department employee (Video Editor) cannot see Graphic Designer's HR requests
  const veQueue = await req('/api/hr-requests/approvals', { token: veToken });
  assert.equal(veQueue.status, 200);
  assert.equal(veQueue.data.canApprove, false);
  assert.equal(veQueue.data.requests.some((r: any) => r.id === leaveId), false);

  // Graphic Designer cannot approve their own request (HTTP 403)
  const selfApprove = await req(`/api/hr-requests/${leaveId}/decision`, {
    method: 'PATCH',
    token: gdToken,
    body: { status: 'approved' },
  });
  assert.equal(selfApprove.status, 403);

  // HR Manager sees all requests and approves Leave request
  const hrQueue = await req('/api/hr-requests/approvals', { token: hrToken });
  assert.equal(hrQueue.status, 200);
  assert.equal(hrQueue.data.canApprove, true);
  assert.ok(hrQueue.data.requests.some((r: any) => r.id === leaveId));

  const approved = await req(`/api/hr-requests/${leaveId}/decision`, {
    method: 'PATCH',
    token: hrToken,
    body: { status: 'approved', reviewNote: 'Approved by HR' },
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.data.request.status, 'approved');
});

test('Dynamic Dept 7: Team Chat locked until HR adds employees', async () => {
  const gdLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  });
  const gdToken = gdLogin.data.token as string;

  const hrLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  });
  const hrToken = hrLogin.data.token as string;

  // Before HR adds jr_gd: GET returns chatEnabled=false and POST message returns 403
  const beforeGet = await req('/api/chat', { token: gdToken });
  assert.equal(beforeGet.status, 200);
  assert.equal(beforeGet.data.chatEnabled, false);
  assert.equal(beforeGet.data.groups.length, 0);

  const beforeSend = await req('/api/chat/messages', {
    method: 'POST',
    token: gdToken,
    body: { threadId: 'dm_u_hr__u_jr_gd', text: 'Hello before HR approval' },
  });
  assert.equal(beforeSend.status, 403);

  // Non-HR employee cannot add themselves to Team Chat (403)
  const selfAdd = await req('/api/chat/members/u_jr_gd', {
    method: 'PUT',
    token: gdToken,
    body: { chatEnabled: true },
  });
  assert.equal(selfAdd.status, 403);

  // HR Manager adds jr_gd to Team Chat -> allowed!
  const hrAdd = await req('/api/chat/members/u_jr_gd', {
    method: 'PUT',
    token: hrToken,
    body: { chatEnabled: true },
  });
  assert.equal(hrAdd.status, 200);

  const afterGet = await req('/api/chat', { token: gdToken });
  assert.equal(afterGet.data.chatEnabled, true);

  // Can now message HR (who is chatEnabled by default)
  const afterSend = await req('/api/chat/messages', {
    method: 'POST',
    token: gdToken,
    body: { threadId: 'dm_u_hr__u_jr_gd', text: 'Hello after HR added me!' },
  });
  assert.equal(afterSend.status, 201);

  // Cannot DM another colleague (jr_ve) who is NOT added by HR yet!
  const blockedDm = await req('/api/chat/messages', {
    method: 'POST',
    token: gdToken,
    body: { threadId: 'dm_u_jr_gd__u_jr_ve', text: 'Trying to DM unapproved user' },
  });
  assert.equal(blockedDm.status, 403);

  // HR removes jr_gd -> immediately locked again (403)
  await req('/api/chat/members/u_jr_gd', {
    method: 'PUT',
    token: hrToken,
    body: { chatEnabled: false },
  });
  const afterRemove = await req('/api/chat/messages', {
    method: 'POST',
    token: gdToken,
    body: { threadId: 'dm_u_hr__u_jr_gd', text: 'Should be blocked again' },
  });
  assert.equal(afterRemove.status, 403);
});

test('Dynamic Dept 8: Admin has full delete access (force-deletes dept & safely reassigns members)', async () => {
  const adminLogin = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  });
  const adminToken = adminLogin.data.token as string;

  // Create a temp department with 1 temp employee assigned
  const tmpDept = await req('/api/admin/departments', {
    method: 'POST',
    token: adminToken,
    body: { name: 'Temp Promo', code: 'TP', description: 'Temporary' },
  });
  assert.equal(tmpDept.status, 201);

  const tmpEmp = await req('/api/admin/employees', {
    method: 'POST',
    token: adminToken,
    body: {
      displayName: 'Temp User',
      email: 'temp.delete@adsventureslab.local',
      password: 'User@123',
      departmentSlug: 'temp_promo',
      role: 'jr_dmm',
    },
  });
  assert.equal(tmpEmp.status, 201);
  const tmpUid = tmpEmp.data.employee.uid as string;

  // Admin force-deletes department EVEN WITH employee assigned -> 200 & employee safely moved!
  const forceDel = await req('/api/admin/departments/temp_promo', {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(forceDel.status, 200);
  assert.equal(forceDel.data.reassignedCount, 1);
  assert.equal(forceDel.data.fallbackSlug, 'project_management');

  // Cannot delete own Admin account (400)
  const selfDel = await req('/api/admin/employees/u_admin', {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(selfDel.status, 400);

  // Clean up temp employee (200)
  const delEmp = await req(`/api/admin/employees/${tmpUid}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(delEmp.status, 200);

  // Delete empty custom department created in test 1 (200)
  const emptyDept = await req('/api/admin/departments/brand_strategy', {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(emptyDept.status, 200);
});

test('Dynamic Dept 9: HR Employee Management allowed for HR, blocked for Sr. PM, cannot escalate to Admin', async () => {
  const hrLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  });
  const hrToken = hrLogin.data.token as string;

  const pmLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  });
  const pmToken = pmLogin.data.token as string;

  // Sr. PM strictly blocked from HR Employee Management (403)
  const pmBlocked = await req('/api/hr/employees', { token: pmToken });
  assert.equal(pmBlocked.status, 403);

  // HR cannot create an Admin account (403)
  const hrAdminCreate = await req('/api/hr/employees', {
    method: 'POST',
    token: hrToken,
    body: {
      displayName: 'Fake Admin',
      email: 'fake.admin@adsventureslab.local',
      password: 'User@123',
      departmentSlug: 'project_management',
      role: 'admin',
    },
  });
  assert.equal(hrAdminCreate.status, 403);

  // HR cannot delete Admin account (403)
  const hrAdminDel = await req('/api/hr/employees/u_admin', {
    method: 'DELETE',
    token: hrToken,
  });
  assert.equal(hrAdminDel.status, 403);

  // HR creates, updates, and deletes a regular employee cleanly (201 / 200 / 200)
  const created = await req('/api/hr/employees', {
    method: 'POST',
    token: hrToken,
    body: {
      displayName: 'HR Added Designer',
      email: 'hr.added@adsventureslab.local',
      password: 'User@123',
      departmentSlug: 'graphic_design',
      role: 'jr_gd',
    },
  });
  assert.equal(created.status, 201);
  const uid = created.data.employee.uid as string;

  const edited = await req(`/api/hr/employees/${uid}`, {
    method: 'PUT',
    token: hrToken,
    body: { departmentSlug: 'video_editing', designation: 'Jr. Editor' },
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.employee.departmentSlug, 'video_editing');

  const deleted = await req(`/api/hr/employees/${uid}`, {
    method: 'DELETE',
    token: hrToken,
  });
  assert.equal(deleted.status, 200);
});

test('Dynamic Dept 10: Live IN/OUT reflects on Attendance Sheet & HR/Admin can edit it', async () => {
  const hrLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  });
  const hrToken = hrLogin.data.token as string;

  const gdLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  });
  const gdToken = gdLogin.data.token as string;

  const today = new Date().toISOString().slice(0, 10);

  // Login does NOT auto-mark IN — employee manually punches IN
  const inRes = await req('/api/attendance/punch', {
    method: 'POST',
    token: gdToken,
    body: { action: 'in' },
  });
  assert.equal(inRes.status, 200);
  assert.equal(inRes.data.today.status, 'in');

  // Employee IN reflects immediately on HR Attendance Sheet
  const sheet1 = await req(`/api/attendance/overview?date=${today}`, { token: hrToken });
  assert.equal(sheet1.status, 200);
  const gdRow1 = sheet1.data.records.find((r: any) => r.uid === 'u_jr_gd');
  assert.equal(gdRow1.status, 'in');

  // Employee punches OUT -> reflects immediately on HR Attendance Sheet
  const outRes = await req('/api/attendance/punch', {
    method: 'POST',
    token: gdToken,
    body: { action: 'out' },
  });
  assert.equal(outRes.status, 200);

  const sheet2 = await req(`/api/attendance/overview?date=${today}`, { token: hrToken });
  const gdRow2 = sheet2.data.records.find((r: any) => r.uid === 'u_jr_gd');
  assert.equal(gdRow2.status, 'out');

  // Regular employee cannot edit attendance (403)
  const deniedEdit = await req(`/api/attendance/u_jr_gd/${today}`, {
    method: 'PUT',
    token: gdToken,
    body: { status: 'in', loggedMinutes: 480 },
  });
  assert.equal(deniedEdit.status, 403);

  // HR Manager edits attendance record -> 200 & persisted!
  const hrEdit = await req(`/api/attendance/u_jr_gd/${today}`, {
    method: 'PUT',
    token: hrToken,
    body: { status: 'out', loggedMinutes: 510, note: 'Corrected shift hours' },
  });
  assert.equal(hrEdit.status, 200);
  assert.equal(hrEdit.data.record.loggedMinutes, 510);
  assert.equal(hrEdit.data.record.dayStatus, 'full_day');
  assert.equal(hrEdit.data.record.note, 'Corrected shift hours');
});

test('Dynamic Dept 11: Auto-calculates Logged Time, Half Day, Full Day & Short Day', async () => {
  const hrLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  });
  const hrToken = hrLogin.data.token as string;
  const testDate = '2026-12-20';

  // 1. OUT < IN rejected with HTTP 400
  const badRange = await req(`/api/attendance/u_jr_ve/${testDate}`, {
    method: 'PUT',
    token: hrToken,
    body: {
      status: 'out',
      inTime: `${testDate}T14:00:00.000Z`,
      outTime: `${testDate}T10:00:00.000Z`,
      autoCalc: true,
    },
  });
  assert.equal(badRange.status, 400);

  // 2. 3h shift (180m) -> Auto Logged Time = 180m & dayStatus = short_day
  const shortRes = await req(`/api/attendance/u_jr_ve/${testDate}`, {
    method: 'PUT',
    token: hrToken,
    body: {
      status: 'out',
      inTime: `${testDate}T09:00:00.000Z`,
      outTime: `${testDate}T12:00:00.000Z`,
      autoCalc: true,
    },
  });
  assert.equal(shortRes.status, 200);
  assert.equal(shortRes.data.record.loggedMinutes, 180);
  assert.equal(shortRes.data.record.dayStatus, 'short_day');

  // 3. 5h shift (300m) -> Auto Logged Time = 300m & dayStatus = half_day
  const halfRes = await req(`/api/attendance/u_jr_ve/${testDate}`, {
    method: 'PUT',
    token: hrToken,
    body: {
      status: 'out',
      inTime: `${testDate}T09:00:00.000Z`,
      outTime: `${testDate}T14:00:00.000Z`,
      autoCalc: true,
    },
  });
  assert.equal(halfRes.status, 200);
  assert.equal(halfRes.data.record.loggedMinutes, 300);
  assert.equal(halfRes.data.record.dayStatus, 'half_day');

  // 4. 8h 30m shift (510m) without passing loggedMinutes -> Auto-calculated full_day!
  const fullRes = await req(`/api/attendance/u_jr_ve/${testDate}`, {
    method: 'PUT',
    token: hrToken,
    body: {
      status: 'out',
      inTime: `${testDate}T09:00:00.000Z`,
      outTime: `${testDate}T17:30:00.000Z`,
    },
  });
  assert.equal(fullRes.status, 200);
  assert.equal(fullRes.data.record.loggedMinutes, 510);
  assert.equal(fullRes.data.record.dayStatus, 'full_day');

  // 5. Attendance sheet reflects auto-calculated values cleanly
  const sheet = await req(`/api/attendance/overview?date=${testDate}`, { token: hrToken });
  assert.equal(sheet.status, 200);
  const veRow = sheet.data.records.find((r: any) => r.uid === 'u_jr_ve');
  assert.equal(veRow.loggedMinutes, 510);
  assert.equal(veRow.dayStatus, 'full_day');

  // 6. Regression: Status = 'in' with an OUT time MUST NOT calculate Full Day / 9h!
  const stillInRes = await req(`/api/attendance/u_jr_ve/${testDate}`, {
    method: 'PUT',
    token: hrToken,
    body: {
      status: 'in',
      inTime: `${testDate}T09:30:00.000Z`,
      outTime: `${testDate}T18:30:00.000Z`,
      autoCalc: true,
    },
  });
  assert.equal(stillInRes.status, 200);
  assert.equal(stillInRes.data.record.outTime, null);
  assert.equal(stillInRes.data.record.loggedMinutes, 0);
  assert.equal(stillInRes.data.record.dayStatus, 'in_progress');
});

test('Dynamic Dept 12: Admin can add and remove clients; non-Admin cannot remove clients', async () => {
  const adminLogin = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  });
  const adminToken = adminLogin.data.token as string;

  const gdLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  });
  const gdToken = gdLogin.data.token as string;

  // Phone validation: 9 digits or 11 digits rejected with HTTP 400
  const badPhone9 = await req('/api/clients', {
    method: 'POST',
    token: adminToken,
    body: { name: 'Bad Phone Nine', phone: '+91 853072492' },
  });
  assert.equal(badPhone9.status, 400);

  const badPhone11 = await req('/api/clients', {
    method: 'POST',
    token: adminToken,
    body: { name: 'Bad Phone Eleven', phone: '+91 98765432101' },
  });
  assert.equal(badPhone11.status, 400);

  // Admin adds a new client with full details
  const addRes = await req('/api/clients', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Apex Fitness Studio',
      city: 'Ahmedabad',
      pointOfContact: 'Brand Head',
      phone: '+91 98765 43210',
      email: 'hello@apexfitness.in',
      industry: 'Fitness',
      socialHandle: '@apexfitness',
      monthlyPackage: '₹45,000 / mo',
      notes: 'Focus on Reels',
    },
  });
  assert.equal(addRes.status, 201);
  const clientId = addRes.data.client.id as string;
  assert.equal(addRes.data.client.name, 'Apex Fitness Studio');
  assert.equal(addRes.data.client.phone, '+91 98765 43210');
  assert.equal(addRes.data.client.monthlyPackage, '₹45,000 / mo');

  // Admin updates client details
  const editRes = await req(`/api/clients/${clientId}`, {
    method: 'PUT',
    token: adminToken,
    body: { website: 'https://apexfitness.in', monthlyPackage: '₹60,000 / mo' },
  });
  assert.equal(editRes.status, 200);
  assert.equal(editRes.data.client.website, 'https://apexfitness.in');
  assert.equal(editRes.data.client.monthlyPackage, '₹60,000 / mo');

  // Non-Admin cannot remove client (HTTP 403)
  const deniedDel = await req(`/api/clients/${clientId}`, {
    method: 'DELETE',
    token: gdToken,
  });
  assert.equal(deniedDel.status, 403);

  // Admin removes client (HTTP 200)
  const delRes = await req(`/api/clients/${clientId}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.data.deletedId, clientId);

  // Confirm client is removed from list
  const listRes = await req('/api/clients', { token: adminToken });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.data.clients.some((c: any) => c.id === clientId), false);
});

test('Dynamic Dept 13: Daily / Weekly / Monthly employee reports aggregate work & enforce access', async () => {
  const adminLogin = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  });
  const adminToken = adminLogin.data.token as string;

  const gdLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  });
  const gdToken = gdLogin.data.token as string;

  const srPmLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  });
  const srPmToken = srPmLogin.data.token as string;

  // Create & complete a task for Jr. GD today
  const today = new Date().toISOString().slice(0, 10);
  const taskRes = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: {
      title: 'Diwali Offer Carousel',
      description: 'Carousel slides for Instagram',
      assigneeUid: 'u_jr_gd',
      priority: 'high',
      dueDate: today,
    },
  });
  assert.equal(taskRes.status, 201);
  const doneRes = await req(`/api/tasks/${taskRes.data.task.id}/status`, {
    method: 'PATCH',
    token: gdToken,
    body: { status: 'completed' },
  });
  assert.equal(doneRes.status, 200);

  // 1. Daily report shows completed task for Jr. GD
  const daily = await req(`/api/reports/employees?period=daily&date=${today}`, { token: adminToken });
  assert.equal(daily.status, 200);
  assert.equal(daily.data.scope, 'all');
  assert.equal(daily.data.startDate, today);
  assert.equal(daily.data.endDate, today);
  const gdDaily = daily.data.records.find((r: any) => r.uid === 'u_jr_gd');
  assert.ok(gdDaily);
  assert.ok(gdDaily.tasksCompleted >= 1);
  assert.ok(gdDaily.completedTaskList.some((t: any) => t.title === 'Diwali Offer Carousel'));

  // 2. Weekly report spans 7 days (Mon..Sun)
  const weekly = await req('/api/reports/employees?period=weekly&date=2026-12-23', { token: adminToken });
  assert.equal(weekly.status, 200);
  assert.equal(weekly.data.startDate, '2026-12-21');
  assert.equal(weekly.data.endDate, '2026-12-27');

  // 3. Monthly report spans 1st..last day of month
  const monthly = await req('/api/reports/employees?period=monthly&date=2026-12-15', { token: adminToken });
  assert.equal(monthly.status, 200);
  assert.equal(monthly.data.startDate, '2026-12-01');
  assert.equal(monthly.data.endDate, '2026-12-31');

  // 4. Junior employee sees ONLY their own report
  const selfReport = await req(`/api/reports/employees?period=daily&date=${today}`, { token: gdToken });
  assert.equal(selfReport.status, 200);
  assert.equal(selfReport.data.scope, 'self');
  assert.equal(selfReport.data.records.length, 1);
  assert.equal(selfReport.data.records[0].uid, 'u_jr_gd');

  // 5. Sr. PM & Jr. PM see ALL non-HR employees (strict HR firewall preserved)
  const pmReport = await req(`/api/reports/employees?period=daily&date=${today}`, { token: srPmToken });
  assert.equal(pmReport.status, 200);
  assert.equal(pmReport.data.scope, 'all');
  assert.equal(pmReport.data.records.some((r: any) => r.departmentSlug === 'hr'), false);
  assert.ok(pmReport.data.records.some((r: any) => r.uid === 'u_jr_gd'));

  const jrPmLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.pm@adsventureslab.local', password: 'User@123' },
  });
  const jrPmReport = await req(`/api/reports/employees?period=daily&date=${today}`, { token: jrPmLogin.data.token });
  assert.equal(jrPmReport.status, 200);
  assert.equal(jrPmReport.data.scope, 'all');
  assert.equal(jrPmReport.data.records.some((r: any) => r.departmentSlug === 'hr'), false);
  assert.ok(jrPmReport.data.records.length > 1);

  // 6. Other senior roles (e.g. Sr. GD) see ONLY their own report
  const srGdLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.gd@adsventureslab.local', password: 'User@123' },
  });
  const srGdReport = await req(`/api/reports/employees?period=daily&date=${today}`, { token: srGdLogin.data.token });
  assert.equal(srGdReport.status, 200);
  assert.equal(srGdReport.data.scope, 'self');
  assert.equal(srGdReport.data.records.length, 1);
  assert.equal(srGdReport.data.records[0].uid, 'u_sr_gd');
});

test('Dynamic Dept 14: Email recovery sends link ONLY via email (never on screen) & self-registration is disabled', async () => {
  const sentEmails: { to: string; resetUrl: string }[] = [];
  setTestMailSender(async (payload) => {
    sentEmails.push({ to: payload.to, resetUrl: payload.resetUrl });
  });

  try {
    const unknownEmail = `newuser.${Date.now()}@adsventureslab.local`;

    // 1. Unknown email -> 404 with exists: false and NO email sent
    const unknownRes = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: unknownEmail, portal: 'user' },
    });
    assert.equal(unknownRes.status, 404);
    assert.equal(unknownRes.data.exists, false);
    assert.equal(sentEmails.length, 0);

    // 2. Public self-registration endpoint MUST NOT exist
    const regAttempt = await req('/api/auth/register', {
      method: 'POST',
      body: { displayName: 'Blocked Self User', email: unknownEmail, password: 'Pass@123', departmentSlug: 'graphic_design' },
    });
    assert.ok(regAttempt.status === 401 || regAttempt.status === 404);

    // 3. Registered email -> 200, email sent with link, ZERO code/token exposed in HTTP JSON!
    const knownRes = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'jr.vg@adsventureslab.local', portal: 'user' },
    });
    assert.equal(knownRes.status, 200);
    assert.equal(knownRes.data.exists, true);
    assert.equal('devRecoveryCode' in knownRes.data, false);
    assert.equal('token' in knownRes.data, false);
    assert.equal('resetUrl' in knownRes.data, false);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].to, 'jr.vg@adsventureslab.local');

    const sentUrl = new URL(sentEmails[0].resetUrl);
    assert.equal(sentUrl.pathname, '/user/reset-password');
    const token = sentUrl.searchParams.get('token') || '';
    assert.ok(token.length >= 32);

    // 4. Invalid token fails verify & reset
    const badVerify = await req('/api/auth/reset-password/verify?token=invalid_token_value');
    assert.equal(badVerify.status, 400);

    // 5. Valid token verifies cleanly
    const okVerify = await req(`/api/auth/reset-password/verify?token=${encodeURIComponent(token)}`);
    assert.equal(okVerify.status, 200);
    assert.equal(okVerify.data.valid, true);
    assert.equal(okVerify.data.email, 'jr.vg@adsventureslab.local');

    // 6. Password reset via email link succeeds -> old fails, new works
    const okReset = await req('/api/auth/reset-password', {
      method: 'POST',
      body: { token, newPassword: 'NewPass@123' },
    });
    assert.equal(okReset.status, 200);

    const oldLogin = await req('/api/auth/user/login', {
      method: 'POST',
      body: { email: 'jr.vg@adsventureslab.local', password: 'User@123' },
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await req('/api/auth/user/login', {
      method: 'POST',
      body: { email: 'jr.vg@adsventureslab.local', password: 'NewPass@123' },
    });
    assert.equal(newLogin.status, 200);

    // 7. Reusing the same link fails (single-use!)
    const reuseRes = await req('/api/auth/reset-password', {
      method: 'POST',
      body: { token, newPassword: 'AnotherPass@123' },
    });
    assert.equal(reuseRes.status, 400);
  } finally {
    setTestMailSender(null);
  }
});

test('Dynamic Dept 15: Any internal employee can directly submit or self-approve to Project Manager', async () => {
  const srPmLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  });
  const srPmToken = srPmLogin.data.token as string;

  const gdLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  });
  const gdToken = gdLogin.data.token as string;

  const hrLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  });
  const hrToken = hrLogin.data.token as string;

  // Create a workflow at Stage 1 (strategy — normally locked to Sr. DMM)
  const createRes = await req('/api/workflows', {
    method: 'POST',
    token: srPmToken,
    body: {
      title: 'Quick Submit Reel',
      description: 'Direct employee submit test',
      clientName: 'Lumina Skincare',
      contentType: 'Reel',
      platform: 'Instagram',
      strategyNotes: 'Quick test',
      dueDate: '2026-12-30',
    },
  });
  assert.equal(createRes.status, 201);
  const wfId = createRes.data.workflow.id as string;

  // HR is blocked (strict HR firewall)
  const hrBlocked = await req(`/api/workflows/${wfId}/action`, {
    method: 'POST',
    token: hrToken,
    body: { action: 'employee_submit_to_pm', comment: 'Blocked' },
  });
  assert.equal(hrBlocked.status, 403);

  // Jr. GD directly submits to Sr. PM without sequential role blocker
  const submitRes = await req(`/api/workflows/${wfId}/action`, {
    method: 'POST',
    token: gdToken,
    body: { action: 'employee_submit_to_pm', comment: 'Ready for PM review' },
  });
  assert.equal(submitRes.status, 200);
  assert.equal(submitRes.data.workflow.currentOwnerRole, 'sr_pm');
  assert.equal(submitRes.data.workflow.stage, 'second_review');

  // Non-PM employee (Jr. GD) is BLOCKED from using Approve -> PM (403)
  const gdApproveBlocked = await req(`/api/workflows/${wfId}/action`, {
    method: 'POST',
    token: gdToken,
    body: { action: 'employee_self_approve', comment: 'Blocked for non-PM' },
  });
  assert.equal(gdApproveBlocked.status, 403);

  // Project Manager (Sr. PM) IS allowed to use Approve -> PM (200)
  const approveRes = await req(`/api/workflows/${wfId}/action`, {
    method: 'POST',
    token: srPmToken,
    body: { action: 'employee_self_approve', comment: 'Approved by PM' },
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.data.workflow.internalApproved, true);
  assert.equal(approveRes.data.workflow.currentOwnerRole, 'sr_pm');
});

test('Dynamic Dept 16: Admin and User sessions expire strictly in 10 hours', async () => {
  const before = Date.now();
  const adminLogin = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  });
  const userLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  });
  const after = Date.now();
  const TEN_HOURS_MS = 10 * 60 * 60 * 1000;

  assert.equal(adminLogin.status, 200);
  assert.equal(userLogin.status, 200);

  const adminExp = new Date(adminLogin.data.expiresAt).getTime();
  const userExp = new Date(userLogin.data.expiresAt).getTime();

  assert.ok(adminExp - before >= TEN_HOURS_MS - 5000 && adminExp - after <= TEN_HOURS_MS + 5000);
  assert.ok(userExp - before >= TEN_HOURS_MS - 5000 && userExp - after <= TEN_HOURS_MS + 5000);
});

test('Dynamic Dept 17: Task Completion Notification System, dedupe & PM Review workflow', async () => {
  const srPmLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  });
  const srPmToken = srPmLogin.data.token as string;

  const jrPmLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.pm@adsventureslab.local', password: 'User@123' },
  });
  const jrPmToken = jrPmLogin.data.token as string;

  const gdLogin = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  });
  const gdToken = gdLogin.data.token as string;

  // 1. Sr. PM assigns task to Jr. GD -> employee gets task_assigned notification
  const assignRes = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: {
      title: 'Instagram Poster Design',
      description: 'Create carousel cover poster',
      assigneeUid: 'u_jr_gd',
      priority: 'high',
      dueDate: '2026-12-30',
    },
  });
  assert.equal(assignRes.status, 201);
  const taskId = assignRes.data.task.id as string;
  assert.equal(assignRes.data.task.assignedByUid, 'u_sr_pm');
  assert.equal(assignRes.data.task.status, 'assigned');

  const empNotifs1 = await req('/api/notifications', { token: gdToken });
  assert.equal(empNotifs1.status, 200);
  assert.ok(empNotifs1.data.notifications.some((n: any) => n.type === 'task_assigned' && n.taskId === taskId));

  // 2. Employee clicks MARK AS COMPLETE -> status becomes completed_pending_review & BOTH Sr. PM and Jr. PM are notified
  const comp1 = await req(`/api/tasks/${taskId}/complete`, {
    method: 'POST',
    token: gdToken,
    body: { comment: 'Poster ready for review' },
  });
  assert.equal(comp1.status, 200);
  assert.equal(comp1.data.duplicate, false);
  assert.equal(comp1.data.task.status, 'completed_pending_review');
  assert.equal(comp1.data.message, 'Your task has been submitted successfully. Sr. PM & Jr. PM have been notified.');

  // 3. Double-clicking MARK AS COMPLETE does NOT create duplicate notification
  const comp2 = await req(`/api/tasks/${taskId}/complete`, {
    method: 'POST',
    token: gdToken,
  });
  assert.equal(comp2.status, 200);
  assert.equal(comp2.data.duplicate, true);

  const srPmNotifs = await req('/api/notifications', { token: srPmToken });
  const srPmTaskComp = srPmNotifs.data.notifications.filter(
    (n: any) => n.type === 'task_completed_pending_review' && n.taskId === taskId
  );
  assert.equal(srPmTaskComp.length, 1);

  // 4. Jr. PM ALSO receives the submitted task completion notification (both PMs see submissions)
  const jrPmNotifs = await req('/api/notifications', { token: jrPmToken });
  const jrPmTaskComp = jrPmNotifs.data.notifications.filter(
    (n: any) => n.type === 'task_completed_pending_review' && n.taskId === taskId
  );
  assert.equal(jrPmTaskComp.length, 1);

  // Unrelated creative employee cannot review Sr. PM's task (403)
  const empReviewDenied = await req(`/api/tasks/${taskId}/review`, {
    method: 'POST',
    token: gdToken,
    body: { decision: 'approve' },
  });
  assert.equal(empReviewDenied.status, 403);

  // 5. Request Changes without comment rejected (400); with comment -> revision_required + employee notified
  const badRev = await req(`/api/tasks/${taskId}/review`, {
    method: 'POST',
    token: srPmToken,
    body: { decision: 'request_changes', comment: '' },
  });
  assert.equal(badRev.status, 400);

  const okRev = await req(`/api/tasks/${taskId}/review`, {
    method: 'POST',
    token: srPmToken,
    body: { decision: 'request_changes', comment: 'Make logo bigger' },
  });
  assert.equal(okRev.status, 200);
  assert.equal(okRev.data.task.status, 'revision_required');

  // 6. Employee re-submits after revision -> Sr. PM approves -> employee gets task_approved notification
  const resubmit = await req(`/api/tasks/${taskId}/complete`, {
    method: 'POST',
    token: gdToken,
    body: { comment: 'Updated logo size' },
  });
  assert.equal(resubmit.status, 200);
  assert.equal(resubmit.data.task.status, 'completed_pending_review');

  const approveRes = await req(`/api/tasks/${taskId}/review`, {
    method: 'POST',
    token: srPmToken,
    body: { decision: 'approve', comment: 'Looks great!' },
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.data.task.status, 'approved');

  const empNotifsFinal = await req('/api/notifications', { token: gdToken });
  assert.ok(empNotifsFinal.data.notifications.some((n: any) => n.type === 'task_revision_required' && n.taskId === taskId));
  assert.ok(empNotifsFinal.data.notifications.some((n: any) => n.type === 'task_approved' && n.taskId === taskId));

  // 7. Mark all as read clears unread count
  const readAll = await req('/api/notifications/read-all', { method: 'POST', token: gdToken });
  assert.equal(readAll.status, 200);
  const empAfterRead = await req('/api/notifications', { token: gdToken });
  assert.equal(empAfterRead.data.unreadCount, 0);
});

test('Dynamic Dept 18: Automatic Task Synchronisation across PM and Employee buckets (zero duplicates)', async () => {
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const jrPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const veToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.ve@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // 1. Sr. PM assigns task to Jr. VE
  const createRes = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: {
      title: 'Sync Test Reel Edit',
      description: 'Edit promo cut',
      assigneeUid: 'u_jr_ve',
      priority: 'urgent',
      dueDate: '2026-12-31',
    },
  });
  assert.equal(createRes.status, 201);
  const taskId = createRes.data.task.id as string;

  // 2. Appears in Jr. VE myAssigned & myPending; NOT in Sr. PM myPending; IS in Sr. PM assignedByMe
  const veSync1 = (await req('/api/tasks/sync', { token: veToken })).data;
  const pmSync1 = (await req('/api/tasks/sync', { token: srPmToken })).data;
  const jrPmSync1 = (await req('/api/tasks/sync', { token: jrPmToken })).data;
  assert.ok(veSync1.employee.myAssigned.some((t: any) => t.id === taskId));
  assert.ok(veSync1.employee.myPending.some((t: any) => t.id === taskId));
  assert.equal(pmSync1.employee.myPending.some((t: any) => t.id === taskId), false);
  assert.ok(pmSync1.manager.assignedByMe.some((t: any) => t.id === taskId));
  assert.equal(jrPmSync1.manager.assignedByMe.some((t: any) => t.id === taskId), false);

  // 3 & 4. Employee submits -> disappears from VE myPending, moves to VE submitted AND BOTH Sr. PM & Jr. PM pendingReviews
  await req(`/api/tasks/${taskId}/complete`, { method: 'POST', token: veToken });
  const veSync2 = (await req('/api/tasks/sync', { token: veToken })).data;
  const pmSync2 = (await req('/api/tasks/sync', { token: srPmToken })).data;
  const jrPmSync2 = (await req('/api/tasks/sync', { token: jrPmToken })).data;
  assert.equal(veSync2.employee.myPending.some((t: any) => t.id === taskId), false);
  assert.ok(veSync2.employee.submitted.some((t: any) => t.id === taskId));
  assert.ok(pmSync2.manager.pendingReviews.some((t: any) => t.id === taskId));
  assert.ok(jrPmSync2.manager.pendingReviews.some((t: any) => t.id === taskId));

  // 5. PM requests changes -> disappears from PM pendingReviews, returns to VE myPending & revisionRequired
  await req(`/api/tasks/${taskId}/review`, {
    method: 'POST',
    token: srPmToken,
    body: { decision: 'request_changes', comment: 'Fix audio transition' },
  });
  const veSync3 = (await req('/api/tasks/sync', { token: veToken })).data;
  const pmSync3 = (await req('/api/tasks/sync', { token: srPmToken })).data;
  assert.equal(pmSync3.manager.pendingReviews.some((t: any) => t.id === taskId), false);
  assert.ok(pmSync3.manager.revisionRequests.some((t: any) => t.id === taskId));
  assert.ok(veSync3.employee.myPending.some((t: any) => t.id === taskId));
  assert.ok(veSync3.employee.revisionRequired.some((t: any) => t.id === taskId));
  assert.equal(veSync3.employee.revisionRequired.find((t: any) => t.id === taskId).reviewComment, 'Fix audio transition');

  // 6. Employee re-submits & PM approves -> moves to VE completed & PM approved; zero duplicate task records
  await req(`/api/tasks/${taskId}/complete`, { method: 'POST', token: veToken });
  await req(`/api/tasks/${taskId}/review`, {
    method: 'POST',
    token: srPmToken,
    body: { decision: 'approve', comment: 'Perfect cut!' },
  });
  const veSync4 = (await req('/api/tasks/sync', { token: veToken })).data;
  const pmSync4 = (await req('/api/tasks/sync', { token: srPmToken })).data;
  assert.equal(veSync4.employee.myPending.some((t: any) => t.id === taskId), false);
  assert.equal(veSync4.employee.submitted.some((t: any) => t.id === taskId), false);
  assert.ok(veSync4.employee.completed.some((t: any) => t.id === taskId));
  assert.ok(pmSync4.manager.approved.some((t: any) => t.id === taskId));
  assert.equal(pmSync4.manager.pendingReviews.some((t: any) => t.id === taskId), false);

  // Confirm exact single task ID preserved (zero duplicates)
  const allTasks = (await req('/api/tasks', { token: srPmToken })).data.tasks;
  assert.equal(allTasks.filter((t: any) => t.id === taskId).length, 1);
  assert.equal(allTasks.find((t: any) => t.id === taskId).assignedByUid, 'u_sr_pm');
  assert.equal(allTasks.find((t: any) => t.id === taskId).assigneeUid, 'u_jr_ve');
});

test('Dynamic Dept 19: Only Sr. PM or Admin can assign tasks TO Jr. PM', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const srDmmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.dmm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const srGdToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.gd@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Non-Sr.PM / non-Admin roles BLOCKED from assigning tasks TO Jr. PM
  const dmmAssignJrPm = await req('/api/tasks', {
    method: 'POST',
    token: srDmmToken,
    body: { title: 'Blocked DMM->JrPM', assigneeUid: 'u_jr_pm', dueDate: '2026-12-30' },
  });
  assert.equal(dmmAssignJrPm.status, 403);

  const gdAssignJrPm = await req('/api/tasks', {
    method: 'POST',
    token: srGdToken,
    body: { title: 'Blocked GD->JrPM', assigneeUid: 'u_jr_pm', dueDate: '2026-12-30' },
  });
  assert.equal(gdAssignJrPm.status, 403);

  // Sr. PM ALLOWED to assign TO Jr. PM
  const pmAssignJrPm = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: { title: 'Allowed SrPM->JrPM', assigneeUid: 'u_jr_pm', dueDate: '2026-12-30' },
  });
  assert.equal(pmAssignJrPm.status, 201);

  // Admin ALLOWED to assign TO Jr. PM
  const adminAssignJrPm = await req('/api/tasks', {
    method: 'POST',
    token: adminToken,
    body: { title: 'Allowed Admin->JrPM', assigneeUid: 'u_jr_pm', dueDate: '2026-12-30' },
  });
  assert.equal(adminAssignJrPm.status, 201);
});

test('Dynamic Dept 20: DMM & PM can assign all except HR/Jr.PM; other non-PMs stay in own dept', async () => {
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const srDmmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.dmm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const jrDmmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.dmm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const srGdToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.gd@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Sr. DMM -> own dept Jr. DMM ALLOWED
  const dmmOwn = await req('/api/tasks', {
    method: 'POST',
    token: srDmmToken,
    body: { title: 'DMM Own Dept Task', assigneeUid: 'u_jr_dmm', dueDate: '2026-12-30' },
  });
  assert.equal(dmmOwn.status, 201);

  // Sr. DMM -> cross-dept Jr. GD ALLOWED
  const dmmCross = await req('/api/tasks', {
    method: 'POST',
    token: srDmmToken,
    body: { title: 'DMM Cross Dept Allowed', assigneeUid: 'u_jr_gd', dueDate: '2026-12-30' },
  });
  assert.equal(dmmCross.status, 201);

  // Jr. DMM -> cross-dept Jr. VE ALLOWED
  const jrDmmCross = await req('/api/tasks', {
    method: 'POST',
    token: jrDmmToken,
    body: { title: 'Jr DMM Cross Dept Allowed', assigneeUid: 'u_jr_ve', dueDate: '2026-12-30' },
  });
  assert.equal(jrDmmCross.status, 201);

  // Sr. DMM -> HR BLOCKED (403)
  const dmmToHr = await req('/api/tasks', {
    method: 'POST',
    token: srDmmToken,
    body: { title: 'DMM to HR Blocked', assigneeUid: 'u_hr', dueDate: '2026-12-30' },
  });
  assert.equal(dmmToHr.status, 403);

  // Sr. GD -> cross-dept Jr. VE BLOCKED (403)
  const gdCross = await req('/api/tasks', {
    method: 'POST',
    token: srGdToken,
    body: { title: 'GD Cross Dept Blocked', assigneeUid: 'u_jr_ve', dueDate: '2026-12-30' },
  });
  assert.equal(gdCross.status, 403);

  // Sr. PM -> cross-dept Jr. DMM ALLOWED, Jr. GD ALLOWED, HR BLOCKED (403)
  const pmToDmm = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: { title: 'PM to DMM', assigneeUid: 'u_jr_dmm', dueDate: '2026-12-30' },
  });
  assert.equal(pmToDmm.status, 201);

  const pmToGd = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: { title: 'PM to GD', assigneeUid: 'u_jr_gd', dueDate: '2026-12-30' },
  });
  assert.equal(pmToGd.status, 201);

  const pmToHr = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: { title: 'PM to HR Blocked', assigneeUid: 'u_hr', dueDate: '2026-12-30' },
  });
  assert.equal(pmToHr.status, 403);
});

test('Dynamic Dept 21: Assigner can delete ONLY their own assigned task (removed for assignee too; others blocked 403)', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const jrDmmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.dmm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const srDmmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.dmm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Sr. DMM assigns a task to Jr. DMM
  const created = await req('/api/tasks', {
    method: 'POST',
    token: srDmmToken,
    body: { title: 'Delete Ownership Test', assigneeUid: 'u_jr_dmm', dueDate: '2026-12-31' },
  });
  assert.equal(created.status, 201);
  const taskId = created.data.task.id as string;

  // Assignee (Jr. DMM) sees it before deletion
  const beforeAssignee = (await req('/api/tasks/sync', { token: jrDmmToken })).data;
  assert.ok(beforeAssignee.employee.myAssigned.some((t: any) => t.id === taskId));

  // Non-admin others (Sr. PM, Assignee Jr. DMM) are BLOCKED from deleting Sr. DMM's task (403)
  assert.equal((await req(`/api/tasks/${taskId}`, { method: 'DELETE', token: jrDmmToken })).status, 403);
  assert.equal((await req(`/api/tasks/${taskId}`, { method: 'DELETE', token: srPmToken })).status, 403);

  // Original assigner (Sr. DMM) CAN delete it (200)
  const delRes = await req(`/api/tasks/${taskId}`, { method: 'DELETE', token: srDmmToken });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.data.deletedId, taskId);

  // Immediately removed from BOTH assigner's and assignee's pages!
  const afterAssigner = (await req('/api/tasks/sync', { token: srDmmToken })).data;
  const afterAssignee = (await req('/api/tasks/sync', { token: jrDmmToken })).data;
  assert.equal(afterAssigner.manager.assignedByMe.some((t: any) => t.id === taskId), false);
  assert.equal(afterAssignee.employee.myAssigned.some((t: any) => t.id === taskId), false);
  assert.equal((await req('/api/tasks', { token: jrDmmToken })).data.tasks.some((t: any) => t.id === taskId), false);

  // Admin CAN delete ANY task assigned by someone else (200)
  const created2 = await req('/api/tasks', {
    method: 'POST',
    token: srDmmToken,
    body: { title: 'Admin Override Delete Task', assigneeUid: 'u_jr_dmm', dueDate: '2026-12-31' },
  });
  assert.equal(created2.status, 201);
  const taskId2 = created2.data.task.id as string;
  assert.equal((await req(`/api/tasks/${taskId2}`, { method: 'DELETE', token: adminToken })).status, 200);

  // Admin, Sr. PM, and Jr. PM CAN delete workflows/production items; non-PM (e.g. Jr. GD) is blocked (403)
  const jrGdToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const jrPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  const wfRes = await req('/api/workflows', {
    method: 'POST',
    token: adminToken,
    body: {
      title: 'Calendar Delete Test Reel',
      clientName: 'Lumina Skincare',
      contentType: 'Reel',
      platform: 'Instagram',
      strategyNotes: 'Test workflow delete',
      dueDate: '2026-12-31',
    },
  });
  assert.equal(wfRes.status, 201);
  const wfId = wfRes.data.workflow.id as string;
  assert.equal((await req(`/api/workflows/${wfId}`, { method: 'DELETE', token: jrGdToken })).status, 403);
  assert.equal((await req(`/api/workflows/${wfId}`, { method: 'DELETE', token: srPmToken })).status, 200);

  // Jr. PM can also delete a production workflow item
  const wfRes2 = await req('/api/workflows', {
    method: 'POST',
    token: adminToken,
    body: {
      title: 'Jr PM Delete Test Reel',
      clientName: 'Lumina Skincare',
      contentType: 'Reel',
      platform: 'Instagram',
      strategyNotes: 'Test Jr PM delete',
      dueDate: '2026-12-31',
    },
  });
  assert.equal(wfRes2.status, 201);
  assert.equal((await req(`/api/workflows/${wfRes2.data.workflow.id}`, { method: 'DELETE', token: jrPmToken })).status, 200);
});

test('Dynamic Dept 22: Assignee accepts task -> assigner receives deduped task_accepted notification', async () => {
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const gdToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Sr. PM assigns task to Jr. GD
  const created = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: { title: 'Accept Flow Banner', assigneeUid: 'u_jr_gd', dueDate: '2026-12-31' },
  });
  assert.equal(created.status, 201);
  const taskId = created.data.task.id as string;
  assert.equal(created.data.task.status, 'assigned');

  // Assigner (not assignee) cannot accept on assignee's behalf (403)
  assert.equal((await req(`/api/tasks/${taskId}/accept`, { method: 'POST', token: srPmToken })).status, 403);

  // Assignee accepts task (200) -> status 'accepted'
  const acc1 = await req(`/api/tasks/${taskId}/accept`, { method: 'POST', token: gdToken });
  assert.equal(acc1.status, 200);
  assert.equal(acc1.data.duplicate, false);
  assert.equal(acc1.data.task.status, 'accepted');

  // Rapid double-click does NOT duplicate notification
  const acc2 = await req(`/api/tasks/${taskId}/accept`, { method: 'POST', token: gdToken });
  assert.equal(acc2.status, 200);
  assert.equal(acc2.data.duplicate, true);

  // Original assigner (Sr. PM) receives exactly 1 task_accepted notification
  const pmNotifs = (await req('/api/notifications', { token: srPmToken })).data.notifications;
  const acceptedNotifs = pmNotifs.filter((n: any) => n.type === 'task_accepted' && n.taskId === taskId);
  assert.equal(acceptedNotifs.length, 1);

  // Task stays in assignee's myPending after accepting
  const gdSync = (await req('/api/tasks/sync', { token: gdToken })).data;
  assert.ok(gdSync.employee.myPending.some((t: any) => t.id === taskId));
});

test('Dynamic Dept 23: Assignee returns task for review with reason -> assigner notified & sees it in pendingReviews', async () => {
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const srDmmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.dmm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const jrDmmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.dmm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Sr. DMM assigns a task to Jr. DMM
  const created = await req('/api/tasks', {
    method: 'POST',
    token: srDmmToken,
    body: { title: 'Caption Copy Check', assigneeUid: 'u_jr_dmm', dueDate: '2026-12-31' },
  });
  assert.equal(created.status, 201);
  const taskId = created.data.task.id as string;

  // Assigner (not assignee) cannot return task for review (403)
  assert.equal(
    (await req(`/api/tasks/${taskId}/return-for-review`, {
      method: 'POST',
      token: srDmmToken,
      body: { reason: 'Not allowed' },
    })).status,
    403
  );

  // Reason is required (400 when missing/too short)
  assert.equal(
    (await req(`/api/tasks/${taskId}/return-for-review`, {
      method: 'POST',
      token: jrDmmToken,
      body: { reason: ' ' },
    })).status,
    400
  );

  // Assignee returns task for review with valid reason (200)
  const ret1 = await req(`/api/tasks/${taskId}/return-for-review`, {
    method: 'POST',
    token: jrDmmToken,
    body: { reason: 'Need client offer price confirmation before finalizing.' },
  });
  assert.equal(ret1.status, 200);
  assert.equal(ret1.data.duplicate, false);
  assert.equal(ret1.data.task.status, 'under_review');
  assert.equal(ret1.data.task.returnReason, 'Need client offer price confirmation before finalizing.');

  // Rapid double-click does NOT duplicate notification
  const ret2 = await req(`/api/tasks/${taskId}/return-for-review`, {
    method: 'POST',
    token: jrDmmToken,
    body: { reason: 'Need client offer price confirmation before finalizing.' },
  });
  assert.equal(ret2.status, 200);
  assert.equal(ret2.data.duplicate, true);

  // Original assigner (Sr. DMM) receives exactly 1 task_returned_for_review notification & Sr. PM is notified too
  const dmmNotifs = (await req('/api/notifications', { token: srDmmToken })).data.notifications;
  assert.equal(dmmNotifs.filter((n: any) => n.type === 'task_returned_for_review' && n.taskId === taskId).length, 1);

  const pmNotifs = (await req('/api/notifications', { token: srPmToken })).data.notifications;
  assert.equal(pmNotifs.filter((n: any) => n.type === 'task_returned_for_review' && n.taskId === taskId).length, 1);

  // Sync buckets: moved out of assignee's myPending -> into submitted, and appears in assigner's & PM's pendingReviews
  const jrSync = (await req('/api/tasks/sync', { token: jrDmmToken })).data;
  const srDmmSync = (await req('/api/tasks/sync', { token: srDmmToken })).data;
  const pmSync = (await req('/api/tasks/sync', { token: srPmToken })).data;
  assert.equal(jrSync.employee.myPending.some((t: any) => t.id === taskId), false);
  assert.ok(jrSync.employee.submitted.some((t: any) => t.id === taskId));
  assert.ok(srDmmSync.manager.pendingReviews.some((t: any) => t.id === taskId));
  assert.ok(pmSync.manager.pendingReviews.some((t: any) => t.id === taskId));

  // Assigner requests changes -> returnReason cleared & task returns to assignee's myPending
  const rev = await req(`/api/tasks/${taskId}/review`, {
    method: 'POST',
    token: srDmmToken,
    body: { decision: 'request_changes', comment: 'Use ₹999 flat offer price and resend.' },
  });
  assert.equal(rev.status, 200);
  assert.equal(rev.data.task.status, 'revision_required');
  assert.equal(rev.data.task.returnReason, null);
});

test('Dynamic Dept 24: Any department assignee can forward/reassign a task (HR firewall & Jr. PM guard preserved)', async () => {
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const srDmmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.dmm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const gdToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const veToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.ve@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Sr. PM assigns task to Sr. DMM
  const created = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: { title: 'Forwardable Campaign Brief', assigneeUid: 'u_sr_dmm', dueDate: '2026-12-31' },
  });
  assert.equal(created.status, 201);
  const taskId = created.data.task.id as string;

  // Non-HR cannot forward to HR (403)
  assert.equal(
    (await req(`/api/tasks/${taskId}/reassign`, {
      method: 'POST',
      token: srDmmToken,
      body: { assigneeUid: 'u_hr' },
    })).status,
    403
  );

  // Non-PM cannot forward to Jr. PM (403)
  assert.equal(
    (await req(`/api/tasks/${taskId}/reassign`, {
      method: 'POST',
      token: srDmmToken,
      body: { assigneeUid: 'u_jr_pm' },
    })).status,
    403
  );

  // Sr. DMM forwards received task to Jr. GD (200)
  const fwd1 = await req(`/api/tasks/${taskId}/reassign`, {
    method: 'POST',
    token: srDmmToken,
    body: { assigneeUid: 'u_jr_gd', note: 'Please design banner from this brief.' },
  });
  assert.equal(fwd1.status, 200);
  assert.equal(fwd1.data.task.assigneeUid, 'u_jr_gd');
  assert.equal(fwd1.data.task.forwardedByUid, 'u_sr_dmm');

  // Task leaves Sr. DMM's myPending and appears in Jr. GD's myPending
  const dmmSync = (await req('/api/tasks/sync', { token: srDmmToken })).data;
  const gdSync = (await req('/api/tasks/sync', { token: gdToken })).data;
  assert.equal(dmmSync.employee.myPending.some((t: any) => t.id === taskId), false);
  assert.ok(gdSync.employee.myPending.some((t: any) => t.id === taskId));

  // Jr. GD (different dept) can ALSO forward received task to Jr. VE (200)
  const fwd2 = await req(`/api/tasks/${taskId}/reassign`, {
    method: 'POST',
    token: gdToken,
    body: { assigneeUid: 'u_jr_ve', note: 'Passing motion cut over to video editing.' },
  });
  assert.equal(fwd2.status, 200);
  assert.equal(fwd2.data.task.assigneeUid, 'u_jr_ve');

  // Jr. VE sees it in myPending and received notification
  const veSync = (await req('/api/tasks/sync', { token: veToken })).data;
  assert.ok(veSync.employee.myPending.some((t: any) => t.id === taskId));
  const veNotifs = (await req('/api/notifications', { token: veToken })).data.notifications;
  assert.ok(veNotifs.some((n: any) => n.taskId === taskId && n.title === 'Task Forwarded to You'));
});

test('Dynamic Dept 25: HR creates & sends letterhead payroll slip -> employee sees ONLY own sent slip (drafts & others blocked)', async () => {
  const hrToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const gdToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const veToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.ve@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Non-HR blocked from creating or listing all payroll slips (403)
  assert.equal((await req('/api/payroll', { token: gdToken })).status, 403);
  assert.equal(
    (await req('/api/payroll', {
      method: 'POST',
      token: gdToken,
      body: { month: '2026-12', employeeUid: 'u_jr_gd', basicSalary: 10000 },
    })).status,
    403
  );

  // HR creates a DRAFT slip for Jr. GD
  const draftRes = await req('/api/payroll', {
    method: 'POST',
    token: hrToken,
    body: {
      month: '2026-12',
      employeeUid: 'u_jr_gd',
      employeeCode: 'AVL/EMP/0027',
      bankName: 'IDBI Bank Ltd.',
      bankAccountNumber: '0282104000126748',
      ifscCode: 'IBKL0000282',
      designation: 'Jr. Graphic Designer',
      dateOfJoining: '2026-02-02',
      paymentDate: '2026-12-30',
      totalWorkingDays: 30,
      attendedWorkingDays: 29,
      casualLeavePaid: 1,
      totalLeaveDays: 1,
      unpaidLeaveDays: 0,
      basicSalary: 7000,
      securityDeposit: 1500,
      paymentMethod: 'BANK TRANSFER',
      paymentStatus: 'PENDING',
      sendNow: false,
    },
  });
  assert.equal(draftRes.status, 201);
  const slipId = draftRes.data.slip.id as string;
  assert.equal(draftRes.data.slip.grossEarnings, 7000);
  assert.equal(draftRes.data.slip.totalDeductions, 1500);
  assert.equal(draftRes.data.slip.netSalary, 5500);

  // Draft slip is NOT visible to employee yet
  assert.equal((await req('/api/payroll/me', { token: gdToken })).data.slips.some((s: any) => s.id === slipId), false);
  assert.equal((await req(`/api/payroll/${slipId}`, { token: gdToken })).status, 403);

  // HR sends slip to Jr. GD
  const sendRes = await req(`/api/payroll/${slipId}/send`, { method: 'POST', token: hrToken });
  assert.equal(sendRes.status, 200);
  assert.equal(sendRes.data.slip.sentToEmployee, true);

  // Jr. GD NOW sees their own slip & received notification
  assert.ok((await req('/api/payroll/me', { token: gdToken })).data.slips.some((s: any) => s.id === slipId));
  const gdNotifs = (await req('/api/notifications', { token: gdToken })).data.notifications;
  assert.ok(gdNotifs.some((n: any) => n.title.includes('Salary Slip')));

  // Another employee (Jr. VE) is strictly BLOCKED from viewing Jr. GD's slip (403)
  assert.equal((await req(`/api/payroll/${slipId}`, { token: veToken })).status, 403);
  assert.equal((await req('/api/payroll/me', { token: veToken })).data.slips.some((s: any) => s.id === slipId), false);
});

test('Dynamic Dept 26: Admin account is strictly hidden from all non-Admin user lists, reports, HR, payroll & attendance', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const hrToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const gdToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Admin CAN see themselves in /api/users and /api/hr/employees
  assert.ok((await req('/api/users', { token: adminToken })).data.users.some((u: any) => u.role === 'admin'));
  assert.ok((await req('/api/hr/employees', { token: adminToken })).data.employees.some((u: any) => u.role === 'admin'));

  // Non-Admin users (Sr. PM, HR, Jr. GD) MUST NEVER see Admin in /api/users
  for (const tok of [hrToken, srPmToken, gdToken]) {
    assert.equal((await req('/api/users', { token: tok })).data.users.some((u: any) => u.role === 'admin'), false);
  }

  // HR MUST NOT see Admin in HR Employees, Payroll Employees, Attendance Overview, or Employee Reports
  assert.equal((await req('/api/hr/employees', { token: hrToken })).data.employees.some((u: any) => u.role === 'admin'), false);
  assert.equal((await req('/api/payroll/employees', { token: hrToken })).data.employees.some((u: any) => u.role === 'admin'), false);
  assert.equal((await req('/api/attendance/overview', { token: hrToken })).data.records.some((r: any) => r.role === 'admin'), false);
  assert.equal((await req('/api/reports/employees?period=daily', { token: hrToken })).data.records.some((r: any) => r.role === 'admin'), false);
  assert.equal((await req('/api/reports/employees?period=daily', { token: srPmToken })).data.records.some((r: any) => r.role === 'admin'), false);
});

test('Dynamic Dept 27: Paid leave accrual (+1/mo), carry-forward, probation (0/mo) & employee-wise monthly summary', async () => {
  const hrToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const gdToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const veToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.ve@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Set Jr. GD joining date to 2026-10-01 (regular, non-probation)
  const setReg = await req('/api/attendance/probation/u_jr_gd', {
    method: 'PUT',
    token: hrToken,
    body: { isProbation: false, dateOfJoining: '2026-10-01' },
  });
  assert.equal(setReg.status, 200);

  // Jr. GD takes NO leave in Oct & Nov 2026 -> by Dec 2026 has carryIn=2, earned=1, available=3!
  // Submit & approve a 4-day leave in Dec 2026 (2026-12-10..2026-12-13) -> paidUsed=3, unpaid=1, closingBalance=0!
  const leaveReq = await req('/api/hr-requests', {
    method: 'POST',
    token: gdToken,
    body: {
      type: 'leave',
      date: '2026-12-10',
      endDate: '2026-12-13',
      subType: 'Casual Leave',
      reason: 'Family wedding trip',
    },
  });
  assert.equal(leaveReq.status, 201);
  const approve = await req(`/api/hr-requests/${leaveReq.data.request.id}/decision`, {
    method: 'PATCH',
    token: hrToken,
    body: { status: 'approved' },
  });
  assert.equal(approve.status, 200);

  const gdSum = (await req('/api/attendance/summary?uid=u_jr_gd&month=2026-12', { token: hrToken })).data.summary;
  assert.equal(gdSum.isProbation, false);
  assert.equal(gdSum.carryForwardIn, 2);
  assert.equal(gdSum.earnedThisMonth, 1);
  assert.equal(gdSum.leavesTakenThisMonth, 4);
  assert.equal(gdSum.paidLeaveUsed, 3);
  assert.equal(gdSum.unpaidLeaveDays, 1);
  assert.equal(gdSum.paidLeaveRemaining, 0);

  // FY Carry-Forward check (note: Dynamic Dept 6 approved 2 leaves in 2027-01, so Jan closes at 0 -> Feb closes at 1 -> Mar has carryIn=1, remaining=2)
  const marSum = (await req('/api/attendance/summary?uid=u_jr_gd&month=2027-03', { token: hrToken })).data.summary;
  assert.equal(marSum.carryForwardIn, 1);
  assert.equal(marSum.earnedThisMonth, 1);
  assert.equal(marSum.paidLeaveRemaining, 2);

  // FY Reset check (1 April 2027): Carry-forward resets to 0 and starts fresh from +1!
  const aprSum = (await req('/api/attendance/summary?uid=u_jr_gd&month=2027-04', { token: hrToken })).data.summary;
  assert.equal(aprSum.carryForwardIn, 0);
  assert.equal(aprSum.earnedThisMonth, 1);
  assert.equal(aprSum.availablePaidLeave, 1);
  assert.equal(aprSum.paidLeaveRemaining, 1);

  // Set Jr. VE on PROBATION (0 paid leave/mo) & approve a 2-day leave -> BOTH days unpaid!
  const setProb = await req('/api/attendance/probation/u_jr_ve', {
    method: 'PUT',
    token: hrToken,
    body: { isProbation: true, dateOfJoining: '2026-10-01' },
  });
  assert.equal(setProb.status, 200);

  const veLeave = await req('/api/hr-requests', {
    method: 'POST',
    token: veToken,
    body: {
      type: 'leave',
      date: '2026-12-15',
      endDate: '2026-12-16',
      subType: 'Casual Leave',
      reason: 'Personal work',
    },
  });
  assert.equal(veLeave.status, 201);
  await req(`/api/hr-requests/${veLeave.data.request.id}/decision`, {
    method: 'PATCH',
    token: hrToken,
    body: { status: 'approved' },
  });

  const veRec = (await req('/api/attendance/employee/u_jr_ve?month=2026-12', { token: hrToken })).data;
  assert.equal(veRec.summary.isProbation, true);
  assert.equal(veRec.summary.earnedThisMonth, 0);
  assert.equal(veRec.summary.carryForwardIn, 0);
  assert.equal(veRec.summary.paidLeaveUsed, 0);
  assert.equal(veRec.summary.unpaidLeaveDays, 2);
  assert.equal(veRec.summary.paidLeaveRemaining, 0);
  assert.equal(veRec.days.length, 31);
  assert.equal(veRec.days.filter((d: any) => d.isOnApprovedLeave).length, 2);

  // Privacy: non-HR cannot view another employee's monthly record (403)
  assert.equal((await req('/api/attendance/employee/u_jr_gd?month=2026-12', { token: veToken })).status, 403);
});

test('Dynamic Dept 28: Employees cannot assign/forward to self, Admin, or HR + Read By receipt tracking', async () => {
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const srDmmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.dmm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const jrDmmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.dmm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Cannot assign to self, Admin, or HR (403)
  assert.equal(
    (await req('/api/tasks', {
      method: 'POST',
      token: srPmToken,
      body: { title: 'Self Assign Blocked', assigneeUid: 'u_sr_pm', dueDate: '2026-12-30' },
    })).status,
    403
  );
  assert.equal(
    (await req('/api/tasks', {
      method: 'POST',
      token: srPmToken,
      body: { title: 'Admin Assign Blocked', assigneeUid: 'u_admin', dueDate: '2026-12-30' },
    })).status,
    403
  );
  assert.equal(
    (await req('/api/tasks', {
      method: 'POST',
      token: srDmmToken,
      body: { title: 'HR Assign Blocked', assigneeUid: 'u_hr', dueDate: '2026-12-30' },
    })).status,
    403
  );

  // Create valid task: Sr. PM -> Sr. DMM
  const created = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: { title: 'Read Receipt Check', assigneeUid: 'u_sr_dmm', dueDate: '2026-12-30' },
  });
  assert.equal(created.status, 201);
  const taskId = created.data.task.id as string;
  assert.equal(created.data.task.readAt ?? null, null);

  // Sender reading does NOT mark it read by recipient
  const senderRead = await req(`/api/tasks/${taskId}/read`, { method: 'POST', token: srPmToken });
  assert.equal(senderRead.status, 200);
  assert.equal(senderRead.data.task.readAt ?? null, null);

  // Recipient reading marks readByUid / readByName / readAt
  const recipientRead = await req(`/api/tasks/${taskId}/read`, { method: 'POST', token: srDmmToken });
  assert.equal(recipientRead.status, 200);
  assert.equal(recipientRead.data.task.readByUid, 'u_sr_dmm');
  assert.ok(recipientRead.data.task.readAt);

  // Cannot forward to self, Admin, or HR (403)
  assert.equal(
    (await req(`/api/tasks/${taskId}/reassign`, {
      method: 'POST',
      token: srPmToken,
      body: { assigneeUid: 'u_sr_pm' },
    })).status,
    403
  );
  assert.equal(
    (await req(`/api/tasks/${taskId}/reassign`, {
      method: 'POST',
      token: srDmmToken,
      body: { assigneeUid: 'u_admin' },
    })).status,
    403
  );
  assert.equal(
    (await req(`/api/tasks/${taskId}/reassign`, {
      method: 'POST',
      token: srDmmToken,
      body: { assigneeUid: 'u_hr' },
    })).status,
    403
  );

  // Valid forward: Sr. DMM -> Jr. DMM resets read receipt to unread
  const fwd = await req(`/api/tasks/${taskId}/reassign`, {
    method: 'POST',
    token: srDmmToken,
    body: { assigneeUid: 'u_jr_dmm' },
  });
  assert.equal(fwd.status, 200);
  assert.equal(fwd.data.task.readAt, null);

  // New recipient reads it -> readByUid updates to Jr. DMM
  const jrRead = await req(`/api/tasks/${taskId}/read`, { method: 'POST', token: jrDmmToken });
  assert.equal(jrRead.status, 200);
  assert.equal(jrRead.data.task.readByUid, 'u_jr_dmm');
  assert.ok(jrRead.data.task.readAt);
});

test('Dynamic Dept 29: HR Manager assigns HR tasks to HR Juniors while non-HR firewall stays blocked', async () => {
  const hrToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // HR Manager adds an HR Junior inside Human Resource department
  const createdJr = await req('/api/hr/employees', {
    method: 'POST',
    token: hrToken,
    body: {
      displayName: 'Jr. HR Executive',
      email: 'jr.hr.exec@adsventureslab.local',
      password: 'User@123',
      departmentSlug: 'hr',
      designation: 'Jr. HR Executive',
      role: 'jr_dmm',
      active: true,
    },
  });
  assert.equal(createdJr.status, 201);
  const jrHrUid = createdJr.data.employee.uid as string;
  assert.equal(createdJr.data.employee.department, 'hr');
  assert.ok(createdJr.data.employee.allowedDepartments.includes('hr'));

  // HR Manager assigns an HR task to the HR Junior
  const hrTask = await req('/api/tasks', {
    method: 'POST',
    token: hrToken,
    body: {
      title: 'Collect Onboarding Documents',
      description: 'Verify PAN, Aadhaar, and bank details',
      assigneeUid: jrHrUid,
      priority: 'high',
      dueDate: '2027-01-10',
    },
  });
  assert.equal(hrTask.status, 201);
  const taskId = hrTask.data.task.id as string;
  assert.equal(hrTask.data.task.department, 'hr');

  // HR Junior logs in -> sees ONLY their HR task, marks read, accepts & completes it!
  const jrHrToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.hr.exec@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  const jrList = await req('/api/tasks', { token: jrHrToken });
  assert.equal(jrList.status, 200);
  assert.ok(jrList.data.tasks.some((t: any) => t.id === taskId));
  assert.ok(jrList.data.tasks.every((t: any) => t.department === 'hr'));

  assert.equal((await req(`/api/tasks/${taskId}/read`, { method: 'POST', token: jrHrToken })).status, 200);
  assert.equal((await req(`/api/tasks/${taskId}/accept`, { method: 'POST', token: jrHrToken })).status, 200);
  assert.equal((await req(`/api/tasks/${taskId}/complete`, { method: 'POST', token: jrHrToken, body: { comment: 'All docs verified' } })).status, 200);

  // Non-HR (Sr. PM) is STILL 100% blocked from seeing/reading/assigning HR Junior tasks!
  assert.equal((await req(`/api/tasks/${taskId}/read`, { method: 'POST', token: srPmToken })).status, 403);
  assert.equal(
    (await req('/api/tasks', {
      method: 'POST',
      token: srPmToken,
      body: { title: 'Blocked PM->JrHR', assigneeUid: jrHrUid, dueDate: '2027-01-10' },
    })).status,
    403
  );
});

test('Dynamic Dept 30: Dynamic Custom Roles (additive only — system roles & existing employees safe)', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const hrToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Admin creates a custom role "Accountant"
  const acctRole = await req('/api/roles/custom', {
    method: 'POST',
    token: adminToken,
    body: { label: 'Accountant', short: 'ACCT', baseRole: 'jr_dmm', departmentSlug: 'seo' },
  });
  assert.equal(acctRole.status, 201);
  const acctRoleId = acctRole.data.role.id as string;
  assert.equal(acctRole.data.role.label, 'Accountant');

  // HR Manager creates an HR custom role
  const hrJrRole = await req('/api/roles/custom', {
    method: 'POST',
    token: hrToken,
    body: { label: 'HR Coordinator', short: 'HRC', baseRole: 'jr_dmm', departmentSlug: 'hr' },
  });
  assert.equal(hrJrRole.status, 201);

  // HR Manager is BLOCKED from creating non-HR custom role (403)
  const hrBlocked = await req('/api/roles/custom', {
    method: 'POST',
    token: hrToken,
    body: { label: 'Sales Lead', baseRole: 'sr_dmm', departmentSlug: 'seo' },
  });
  assert.equal(hrBlocked.status, 403);

  // Employee assigned the custom role keeps both base role & customRoleLabel
  const empRes = await req('/api/admin/employees', {
    method: 'POST',
    token: adminToken,
    body: {
      displayName: 'Finance Member',
      email: 'finance.member@adsventureslab.local',
      password: 'User@123',
      departmentSlug: 'seo',
      designation: 'Accountant',
      role: 'jr_dmm',
      customRoleId: acctRoleId,
      customRoleLabel: 'Accountant',
      active: true,
    },
  });
  assert.equal(empRes.status, 201);
  assert.equal(empRes.data.employee.customRoleLabel, 'Accountant');

  // Removing the custom role preserves the employee safely
  const delRes = await req(`/api/roles/custom/${acctRoleId}`, { method: 'DELETE', token: adminToken });
  assert.equal(delRes.status, 200);
  const stillThere = await req('/api/admin/employees', { token: adminToken });
  assert.ok(stillThere.data.employees.some((e: any) => e.email === 'finance.member@adsventureslab.local'));
});

test('Dynamic Dept 31: Strictly ONLY Admin can update their own name, email & password', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Non-Admin blocked (403)
  assert.equal(
    (await req('/api/admin/me/profile', {
      method: 'PUT',
      token: srPmToken,
      body: { displayName: 'Hacked', email: 'hack@adsventureslab.local' },
    })).status,
    403
  );

  // Wrong current password rejected (400)
  assert.equal(
    (await req('/api/admin/me/profile', {
      method: 'PUT',
      token: adminToken,
      body: { currentPassword: 'WrongPassword', newPassword: 'NewAdmin@456' },
    })).status,
    400
  );

  // Valid update succeeds (200)
  const updated = await req('/api/admin/me/profile', {
    method: 'PUT',
    token: adminToken,
    body: {
      displayName: 'Super Admin Updated',
      email: 'superadmin@adsventureslab.local',
      currentPassword: 'Admin@123',
      newPassword: 'NewAdmin@456',
    },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.user.displayName, 'Super Admin Updated');
  assert.equal(updated.data.user.email, 'superadmin@adsventureslab.local');

  // Login works with new email & password
  const reLogin = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'superadmin@adsventureslab.local', password: 'NewAdmin@456' },
  });
  assert.equal(reLogin.status, 200);

  // Restore original seed Admin credentials cleanly
  const restore = await req('/api/admin/me/profile', {
    method: 'PUT',
    token: reLogin.data.token as string,
    body: {
      displayName: 'Admin / Super Admin',
      email: 'admin@adsventureslab.local',
      currentPassword: 'NewAdmin@456',
      newPassword: 'Admin@123',
    },
  });
  assert.equal(restore.status, 200);
});

test('Dynamic Dept 32: Private Personal Calendar Notes (hidden from Department Tasks & all other users)', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const gdToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const veToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.ve@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Employee creates a personal calendar note
  const created = await req('/api/calendar/notes', {
    method: 'POST',
    token: gdToken,
    body: {
      title: 'Private Study Reminder',
      content: 'Review colour grading LUT notes before weekend.',
      startDate: '2026-12-07',
      date: '2026-12-09',
      color: '#0f766e',
    },
  });
  assert.equal(created.status, 201);
  const noteId = created.data.note.id as string;

  // Owner sees it in calendar notes
  const ownerNotes = await req('/api/calendar/notes', { token: gdToken });
  assert.equal(ownerNotes.status, 200);
  assert.ok(ownerNotes.data.notes.some((n: any) => n.id === noteId));

  // Other employee AND Admin MUST NOT see it
  const veNotes = await req('/api/calendar/notes', { token: veToken });
  const adminNotes = await req('/api/calendar/notes', { token: adminToken });
  assert.equal(veNotes.data.notes.some((n: any) => n.id === noteId), false);
  assert.equal(adminNotes.data.notes.some((n: any) => n.id === noteId), false);

  // MUST NEVER appear in Tasks / Department Tasks / Sync buckets
  const adminTasks = await req('/api/tasks', { token: adminToken });
  const gdTasks = await req('/api/tasks', { token: gdToken });
  const gdSync = await req('/api/tasks/sync', { token: gdToken });
  assert.equal(adminTasks.data.tasks.some((t: any) => t.title === 'Private Study Reminder'), false);
  assert.equal(gdTasks.data.tasks.some((t: any) => t.title === 'Private Study Reminder'), false);
  assert.equal(gdSync.data.employee.myAssigned.some((t: any) => t.title === 'Private Study Reminder'), false);

  // Others blocked from editing or deleting (403)
  assert.equal((await req(`/api/calendar/notes/${noteId}`, { method: 'PATCH', token: veToken, body: { title: 'Hacked' } })).status, 403);
  assert.equal((await req(`/api/calendar/notes/${noteId}`, { method: 'DELETE', token: adminToken })).status, 403);

  // Owner CAN reschedule/edit & delete
  const moved = await req(`/api/calendar/notes/${noteId}`, {
    method: 'PATCH',
    token: gdToken,
    body: { startDate: '2026-12-10', date: '2026-12-12', content: 'Updated private note' },
  });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.note.date, '2026-12-12');
  assert.equal((await req(`/api/calendar/notes/${noteId}`, { method: 'DELETE', token: gdToken })).status, 200);
});

test('Dynamic Dept 33: Opt-in Calendar Sharing (read-only for shared teammates; hidden from others)', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const gdToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const veToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.ve@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const pmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Jr. GD creates a calendar note
  const created = await req('/api/calendar/notes', {
    method: 'POST',
    token: gdToken,
    body: { title: 'GD Sync Note', content: 'Shoot refs ready', date: '2026-12-18', color: '#4f46e5' },
  });
  assert.equal(created.status, 201);
  const noteId = created.data.note.id as string;

  // Before sharing: Jr. VE cannot see it
  const beforeVe = await req('/api/calendar/shared-notes', { token: veToken });
  assert.equal(beforeVe.data.sharedNotes.some((n: any) => n.id === noteId), false);

  // Jr. GD shares calendar ONLY with Jr. VE
  const shareRes = await req('/api/calendar/sharing', {
    method: 'PUT',
    token: gdToken,
    body: { sharedWithUids: ['u_jr_ve'] },
  });
  assert.equal(shareRes.status, 200);
  assert.deepEqual(shareRes.data.sharedWithUids, ['u_jr_ve']);

  // Jr. VE sees the shared note; Sr. PM and Admin do NOT
  const veShared = await req('/api/calendar/shared-notes', { token: veToken });
  assert.ok(veShared.data.sharedNotes.some((n: any) => n.id === noteId && n.ownerName));
  assert.equal((await req('/api/calendar/shared-notes', { token: pmToken })).data.sharedNotes.some((n: any) => n.id === noteId), false);
  assert.equal((await req('/api/calendar/shared-notes', { token: adminToken })).data.sharedNotes.some((n: any) => n.id === noteId), false);

  // Shared calendar viewer is strictly READ-ONLY (403 on edit & delete)
  assert.equal((await req(`/api/calendar/notes/${noteId}`, { method: 'PATCH', token: veToken, body: { title: 'Tamper' } })).status, 403);
  assert.equal((await req(`/api/calendar/notes/${noteId}`, { method: 'DELETE', token: veToken })).status, 403);

  // Revoke sharing -> disappears immediately for Jr. VE
  await req('/api/calendar/sharing', { method: 'PUT', token: gdToken, body: { sharedWithUids: [] } });
  assert.equal((await req('/api/calendar/shared-notes', { token: veToken })).data.sharedNotes.some((n: any) => n.id === noteId), false);

  // Clean up test note
  assert.equal((await req(`/api/calendar/notes/${noteId}`, { method: 'DELETE', token: gdToken })).status, 200);
});

test('Dynamic Dept 34: IST late-arrival 3-day grace, 9:51 cutoff & automatic monthly reset (all 8 scenarios)', async () => {
  const mkRec = (uid: string, date: string, istTime: string): AttendanceRecord => ({
    id: `${uid}_${date}`,
    uid,
    displayName: 'Test Employee',
    role: 'jr_gd',
    department: 'creative_production',
    date,
    status: 'in',
    inTime: new Date(`${date}T${istTime}:00+05:30`).toISOString(),
    outTime: null,
    loggedMinutes: 0,
    punches: [{ action: 'in', timestamp: new Date(`${date}T${istTime}:00+05:30`).toISOString() }],
    updatedAt: new Date(`${date}T${istTime}:00+05:30`).toISOString(),
  });

  // Scenarios 1–6: Employee A in March 2027
  const empARecords: AttendanceRecord[] = [
    mkRec('u_a', '2027-03-01', '09:30'), // On time -> Full Day, 0 grace
    mkRec('u_a', '2027-03-02', '09:31'), // 1st late -> Full Day (1/3 grace)
    mkRec('u_a', '2027-03-03', '09:31'), // 2nd late -> Full Day (2/3 grace)
    mkRec('u_a', '2027-03-04', '09:31'), // 3rd late -> Full Day (3/3 grace)
    mkRec('u_a', '2027-03-05', '09:31'), // 4th late -> Half Day
    mkRec('u_a', '2027-03-06', '09:31'), // 5th late -> Half Day
    mkRec('u_a', '2027-03-07', '09:51'), // Strict cutoff -> Half Day, no grace
    // Scenario 8: 1st day of next month (April 2027) -> auto reset 0/3 used, 3 remaining
    mkRec('u_a', '2027-04-01', '09:30'),
  ];

  const mar = evaluateEmployeeMonthLateRules(empARecords, '2027-03');
  assert.equal(mar.enrichedByDate.get('2027-03-01')?.dayStatus, 'full_day');
  assert.equal(mar.enrichedByDate.get('2027-03-01')?.graceDayUsed, false);
  // 1st, 2nd, 3rd late at 9:31 AM -> Full Day (grace 1/3, 2/3, 3/3)
  assert.equal(mar.enrichedByDate.get('2027-03-02')?.dayStatus, 'full_day');
  assert.equal(mar.enrichedByDate.get('2027-03-02')?.graceDayNumber, 1);
  assert.equal(mar.enrichedByDate.get('2027-03-03')?.dayStatus, 'full_day');
  assert.equal(mar.enrichedByDate.get('2027-03-03')?.graceDayNumber, 2);
  assert.equal(mar.enrichedByDate.get('2027-03-04')?.dayStatus, 'full_day');
  assert.equal(mar.enrichedByDate.get('2027-03-04')?.graceDayNumber, 3);
  // 4th & 5th late at 9:31 AM -> Half Day
  assert.equal(mar.enrichedByDate.get('2027-03-05')?.dayStatus, 'half_day');
  assert.equal(mar.enrichedByDate.get('2027-03-05')?.lateHalfDay, true);
  assert.equal(mar.enrichedByDate.get('2027-03-06')?.dayStatus, 'half_day');
  assert.equal(mar.enrichedByDate.get('2027-03-06')?.lateHalfDay, true);
  // 9:51 AM -> Immediate Half Day, NO grace consumed
  assert.equal(mar.enrichedByDate.get('2027-03-07')?.dayStatus, 'half_day');
  assert.equal(mar.enrichedByDate.get('2027-03-07')?.graceDayUsed, false);
  assert.equal(mar.enrichedByDate.get('2027-03-07')?.arrivalStatus, 'after_cutoff');
  assert.equal(mar.summary.graceDaysUsed, 3);
  assert.equal(mar.summary.graceDaysRemaining, 0);
  assert.equal(mar.summary.halfDaysDueToLate, 3);
  assert.equal(mar.summary.afterCutoffCount, 1);
  assert.equal(mar.summary.resetDate, '2027-04-01');

  // Scenario 7: Fresh employee IN at 9:51 AM with ALL 3 grace days unused -> Half Day, 3 remaining!
  const empB = evaluateEmployeeMonthLateRules([mkRec('u_b', '2027-03-10', '09:51')], '2027-03');
  assert.equal(empB.enrichedByDate.get('2027-03-10')?.dayStatus, 'half_day');
  assert.equal(empB.enrichedByDate.get('2027-03-10')?.graceDayUsed, false);
  assert.equal(empB.summary.graceDaysUsed, 0);
  assert.equal(empB.summary.graceDaysRemaining, 3);
  assert.equal(empB.summary.halfDaysDueToLate, 1);

  // Scenario 8: Next month automatically resets to 0/3 used, 3 remaining while March history preserved
  const apr = evaluateEmployeeMonthLateRules(empARecords, '2027-04');
  assert.equal(apr.summary.graceDaysUsed, 0);
  assert.equal(apr.summary.graceDaysRemaining, 3);
  assert.equal(apr.summary.lateArrivalCount, 0);
  assert.equal(apr.summary.halfDaysDueToLate, 0);
  assert.equal(apr.enrichedByDate.get('2027-04-01')?.dayStatus, 'full_day');
});

test('Dynamic Dept 35: Strictly ONLY Admin can change an employee email address', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const hrToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // HR trying to change employee email MUST be blocked (403)
  const hrAttempt = await req('/api/hr/employees/u_jr_gd', {
    method: 'PUT',
    token: hrToken,
    body: { email: 'blocked.hr@adsventureslab.local' },
  });
  assert.equal(hrAttempt.status, 403);

  // Admin trying to set a duplicate email MUST fail (409)
  const dupAttempt = await req('/api/admin/employees/u_jr_gd', {
    method: 'PUT',
    token: adminToken,
    body: { email: 'hr@adsventureslab.local' },
  });
  assert.equal(dupAttempt.status, 409);

  // Admin CAN change employee email (200)
  const okChange = await req('/api/admin/employees/u_jr_gd', {
    method: 'PUT',
    token: adminToken,
    body: { email: 'jr.gd.updated@adsventureslab.local' },
  });
  assert.equal(okChange.status, 200);
  assert.equal(okChange.data.employee.email, 'jr.gd.updated@adsventureslab.local');

  // Restore original seed email cleanly
  const restore = await req('/api/admin/employees/u_jr_gd', {
    method: 'PUT',
    token: adminToken,
    body: { email: 'jr.gd@adsventureslab.local' },
  });
  assert.equal(restore.status, 200);
});

test('Dynamic Dept 36: Team Chat is recipient-only (Admin does NOT receive employee DMs) + WhatsApp ticks (sent -> delivered -> read)', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const hrToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const gdToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const veToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.ve@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Enable both Jr. GD and Jr. VE in Team Chat
  await req('/api/chat/members/u_jr_gd', { method: 'PUT', token: hrToken, body: { chatEnabled: true } });
  await req('/api/chat/members/u_jr_ve', { method: 'PUT', token: hrToken, body: { chatEnabled: true } });

  const threadId = `dm_${['u_jr_gd', 'u_jr_ve'].sort().join('__')}`;
  // 1. Send message -> single tick (deliveredToUids=[], readByUids=[])
  const sentRes = await req('/api/chat/messages', {
    method: 'POST',
    token: gdToken,
    body: { threadId, text: 'Private ping to VE' },
  });
  assert.equal(sentRes.status, 201);
  const msgId = sentRes.data.message.id as string;
  assert.deepEqual(sentRes.data.message.deliveredToUids, []);
  assert.deepEqual(sentRes.data.message.readByUids, []);

  // 2. Admin MUST NOT see or receive notification for Jr. GD <-> Jr. VE private DM
  const adminChat = await req('/api/chat', { token: adminToken });
  assert.equal(adminChat.status, 200);
  assert.equal(adminChat.data.messages.some((m: any) => m.id === msgId), false);

  // 3. Recipient (Jr. VE) polls /api/chat -> auto-marks delivered (double grey tick)
  const veChat = await req('/api/chat', { token: veToken });
  const veMsg = veChat.data.messages.find((m: any) => m.id === msgId);
  assert.ok(veMsg);
  assert.ok(veMsg.deliveredToUids.includes('u_jr_ve'));
  assert.equal(veMsg.readByUids.includes('u_jr_ve'), false);

  // 4. Recipient (Jr. VE) opens thread -> POST /api/chat/read -> double blue tick
  const readRes = await req('/api/chat/read', {
    method: 'POST',
    token: veToken,
    body: { threadId },
  });
  assert.equal(readRes.status, 200);
  assert.ok(readRes.data.updatedCount >= 1);

  const gdChatAfter = await req('/api/chat', { token: gdToken });
  const gdMsgAfter = gdChatAfter.data.messages.find((m: any) => m.id === msgId);
  assert.ok(gdMsgAfter.deliveredToUids.includes('u_jr_ve'));
  assert.ok(gdMsgAfter.readByUids.includes('u_jr_ve'));
});

test('Dynamic Dept 37: HR/Admin can manually add/edit Paid Leave Left (carries forward, resets on null & 1 April)', async () => {
  const hrToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const gdToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Non-HR blocked (403)
  assert.equal(
    (await req('/api/attendance/employee/u_jr_gd/paid-leave', {
      method: 'PUT',
      token: gdToken,
      body: { month: '2027-01', paidLeaveLeft: 5 },
    })).status,
    403
  );

  // HR sets Paid Leave Left = 5 for 2027-01
  const setRes = await req('/api/attendance/employee/u_jr_gd/paid-leave', {
    method: 'PUT',
    token: hrToken,
    body: { month: '2027-01', paidLeaveLeft: 5 },
  });
  assert.equal(setRes.status, 200);
  assert.equal(setRes.data.summary.paidLeaveRemaining, 5);
  assert.equal(setRes.data.summary.manualPaidLeaveOverride, true);

  // Next month (2027-02) carries forward 5 -> +1 = 6
  const febRes = await req('/api/attendance/employee/u_jr_gd?month=2027-02', { token: hrToken });
  assert.equal(febRes.data.summary.carryForwardIn, 5);
  assert.equal(febRes.data.summary.paidLeaveRemaining, 6);

  // 1 April (2027-04) STILL resets carry-forward to 0 -> +1 = 1
  const aprRes = await req('/api/attendance/employee/u_jr_gd?month=2027-04', { token: hrToken });
  assert.equal(aprRes.data.summary.carryForwardIn, 0);
  assert.equal(aprRes.data.summary.paidLeaveRemaining, 1);

  // Reset back to auto (null) cleanly
  const resetRes = await req('/api/attendance/employee/u_jr_gd/paid-leave', {
    method: 'PUT',
    token: hrToken,
    body: { month: '2027-01', paidLeaveLeft: null },
  });
  assert.equal(resetRes.status, 200);
  assert.equal(resetRes.data.summary.manualPaidLeaveOverride, false);
});

test('Dynamic Dept 38: Sr. PM and Jr. PM have strictly read-only Attendance Sheet access (HR & Admin hidden, edits blocked 403)', async () => {
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const jrPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  for (const token of [srPmToken, jrPmToken]) {
    // Can view daily overview, monthly summary, and non-HR employee record
    const ov = await req('/api/attendance/overview', { token });
    assert.equal(ov.status, 200);
    assert.equal(ov.data.records.some((r: any) => r.role === 'admin' || r.role === 'hr_manager'), false);

    const mo = await req('/api/attendance/monthly?month=2027-01', { token });
    assert.equal(mo.status, 200);
    assert.equal(mo.data.summaries.some((s: any) => s.role === 'admin' || s.role === 'hr_manager'), false);

    assert.equal((await req('/api/attendance/employee/u_jr_gd?month=2027-01', { token })).status, 200);

    // Strictly blocked from viewing HR employee record (403)
    assert.equal((await req('/api/attendance/employee/u_hr?month=2027-01', { token })).status, 403);

    // Strictly blocked from ALL attendance edit endpoints (403)
    assert.equal(
      (await req('/api/attendance/u_jr_gd/2027-01-01', { method: 'PUT', token, body: { status: 'out', loggedMinutes: 480 } })).status,
      403
    );
    assert.equal(
      (await req('/api/attendance/probation/u_jr_gd', { method: 'PUT', token, body: { isProbation: true } })).status,
      403
    );
    assert.equal(
      (await req('/api/attendance/employee/u_jr_gd/paid-leave', { method: 'PUT', token, body: { month: '2027-01', paidLeaveLeft: 9 } })).status,
      403
    );
  }
});

test('Dynamic Dept 39: Complete 15-day Project Management, 9-Reel Tracker, Mandatory Delay, Auto Done & Manual Closure', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const jrPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const dmmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.dmm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const veToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.ve@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // 1. Admin creates ABC Client Project (1 Jan, 15 days -> 15 Jan deadline, 16 Jan 1st publishing, 9 reels)
  const created = await req('/api/projects', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'ABC Client Project',
      clientName: 'ABC Corp',
      description: 'Complete 9-reel launch cycle',
      startDate: '2027-01-01',
      productionDurationDays: 15,
      totalReels: 9,
      assignedSrPmUid: 'u_sr_pm',
      assignedJrPmUid: 'u_jr_pm',
      assignedDmmUid: 'u_sr_dmm',
      assignedVeUid: 'u_sr_ve',
      assignedGdUid: 'u_sr_gd',
      assignedVgUid: 'u_sr_vg',
      priority: 'high',
      status: 'active',
    },
  });
  assert.equal(created.status, 201);
  const projId = created.data.project.id as string;
  assert.equal(created.data.project.productionDeadline, '2027-01-15');
  assert.equal(created.data.project.firstPublishingDate, '2027-01-16');
  assert.equal(created.data.reels.length, 9);

  // 2. Appears in Assign New Task dropdown (/api/projects/options)
  const opts = await req('/api/projects/options', { token: srPmToken });
  assert.ok(opts.data.projects.some((p: any) => p.id === projId));

  // 3. Sr. PM assigns task linked permanently to Project & Reel 04
  const reel4 = created.data.reels[3];
  const taskRes = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: {
      title: 'Edit ABC Reel 04',
      description: 'Cut vertical teaser',
      assigneeUid: 'u_sr_ve',
      priority: 'high',
      startDate: '2027-01-02',
      dueDate: '2027-01-10',
      projectId: projId,
      reelId: reel4.id,
      reelNumber: 4,
      taskCategory: 'Editing',
    },
  });
  assert.equal(taskRes.status, 201);
  assert.equal(taskRes.data.task.projectId, projId);
  assert.equal(taskRes.data.task.reelNumber, 4);

  // 4. VE can update editing stage, but CANNOT approve or mark uploaded (403)
  assert.equal(
    (await req(`/api/projects/${projId}/reels/${reel4.id}`, {
      method: 'PATCH',
      token: veToken,
      body: { stage: 'editing_in_progress' },
    })).status,
    200
  );
  assert.equal(
    (await req(`/api/projects/${projId}/reels/${reel4.id}`, {
      method: 'PATCH',
      token: veToken,
      body: { stage: 'approved' },
    })).status,
    403
  );

  // 5 & 6. Mandatory delay validations
  assert.equal(
    (await req(`/api/projects/${projId}/reels/${reel4.id}/report-delay`, {
      method: 'POST',
      token: veToken,
      body: { expectedCompletionDate: '', reasonCategory: 'Client feedback pending' },
    })).status,
    400
  );
  assert.equal(
    (await req(`/api/projects/${projId}/reels/${reel4.id}/report-delay`, {
      method: 'POST',
      token: veToken,
      body: { expectedCompletionDate: '2027-01-12', reasonCategory: '   ' },
    })).status,
    400
  );
  assert.equal(
    (await req(`/api/projects/${projId}/reels/${reel4.id}/report-delay`, {
      method: 'POST',
      token: veToken,
      body: { expectedCompletionDate: '2027-01-12', reasonCategory: 'Other', reasonDetail: ' ' },
    })).status,
    400
  );

  // 7. Valid delay report -> reel & project delayed, managers notified
  const delayOk = await req(`/api/projects/${projId}/reels/${reel4.id}/report-delay`, {
    method: 'POST',
    token: veToken,
    body: {
      expectedCompletionDate: '2027-01-12',
      reasonCategory: 'Client feedback pending',
    },
  });
  assert.equal(delayOk.status, 201);
  assert.equal(delayOk.data.reel.stage, 'delayed');
  const jrPmNotifs = (await req('/api/notifications', { token: jrPmToken })).data.notifications;
  assert.ok(jrPmNotifs.some((n: any) => n.type === 'reel_delay_alert' && n.projectId === projId && n.reelNumber === 4));

  // 8. Complete all 9 reels to approved/production_ready -> project becomes production_ready & delay history preserved
  for (const r of created.data.reels) {
    const up = await req(`/api/projects/${projId}/reels/${r.id}`, {
      method: 'PATCH',
      token: srPmToken,
      body: { stage: 'ready_for_publishing' },
    });
    assert.equal(up.status, 200);
  }
  const midDetails = (await req(`/api/projects/${projId}`, { token: srPmToken })).data;
  assert.equal(midDetails.project.status, 'production_ready');
  assert.equal(midDetails.delays.length, 1); // Never deleted!
  assert.equal(midDetails.delays[0].status, 'resolved');

  // 9. DMM marks Reels 1–8 Done -> project MUST STAY ACTIVE (publishing)
  for (let i = 0; i < 8; i += 1) {
    const doneRes = await req(`/api/projects/${projId}/reels/${created.data.reels[i].id}/upload-done`, {
      method: 'POST',
      token: dmmToken,
    });
    assert.equal(doneRes.status, 200);
    assert.equal(doneRes.data.autoCompleted, false);
    assert.equal(doneRes.data.project.status, 'publishing');
  }

  // 10. DMM marks 9th Reel Done -> AUTOMATICALLY COMPLETED!
  const done9 = await req(`/api/projects/${projId}/reels/${created.data.reels[8].id}/upload-done`, {
    method: 'POST',
    token: dmmToken,
  });
  assert.equal(done9.status, 200);
  assert.equal(done9.data.autoCompleted, true);
  assert.equal(done9.data.project.status, 'completed');
  assert.equal(done9.data.project.completionType, 'automatic');

  // 11. Manual Completion test (separate 9-reel project, 7 done, mandatory reason & checkbox)
  const p2Res = await req('/api/projects', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'XYZ Partial Project',
      clientName: 'XYZ Brand',
      startDate: '2027-02-01',
      productionDurationDays: 15,
      totalReels: 9,
      assignedSrPmUid: 'u_sr_pm',
      assignedDmmUid: 'u_sr_dmm',
    },
  });
  const p2Id = p2Res.data.project.id as string;
  for (let i = 0; i < 7; i += 1) {
    await req(`/api/projects/${p2Id}/reels/${p2Res.data.reels[i].id}/upload-done`, {
      method: 'POST',
      token: dmmToken,
    });
  }

  // VE cannot manually complete (403)
  assert.equal(
    (await req(`/api/projects/${p2Id}/manual-complete`, {
      method: 'POST',
      token: veToken,
      body: { reasonCategory: 'Client cancelled the remaining reels', confirmed: true },
    })).status,
    403
  );
  // Missing reason or checkbox rejected (400)
  assert.equal(
    (await req(`/api/projects/${p2Id}/manual-complete`, {
      method: 'POST',
      token: adminToken,
      body: { reasonCategory: '   ', confirmed: true },
    })).status,
    400
  );
  assert.equal(
    (await req(`/api/projects/${p2Id}/manual-complete`, {
      method: 'POST',
      token: adminToken,
      body: { reasonCategory: 'Client cancelled the remaining reels', confirmed: false },
    })).status,
    400
  );

  // Valid manual close -> manually_completed, 2 pending reels preserved in history!
  const manOk = await req(`/api/projects/${p2Id}/manual-complete`, {
    method: 'POST',
    token: srPmToken,
    body: {
      reasonCategory: 'Client cancelled the remaining reels',
      reasonDetail: 'Budget revised after Reel 07',
      confirmed: true,
    },
  });
  assert.equal(manOk.status, 200);
  assert.equal(manOk.data.project.status, 'manually_completed');
  assert.equal(manOk.data.project.completionType, 'manual');
  assert.equal(manOk.data.audit.completedReels, 7);
  assert.equal(manOk.data.audit.pendingReels, 2);
  const p2Details = (await req(`/api/projects/${p2Id}`, { token: adminToken })).data;
  assert.equal(p2Details.reels.length, 9); // Pending reels NEVER deleted!
  assert.ok(p2Details.project.manualCompletionAudit.combinedReason.includes('Budget revised after Reel 07'));

  // 12. Jr. PM can also create a new project (auto-assigned as Jr. PM)
  const jrPmProj = await req('/api/projects', {
    method: 'POST',
    token: jrPmToken,
    body: {
      name: 'Jr PM Initiated Project',
      clientName: 'Alpha Studio',
      startDate: '2027-03-01',
      productionDurationDays: 15,
      totalReels: 6,
    },
  });
  assert.equal(jrPmProj.status, 201);
  assert.equal(jrPmProj.data.project.assignedJrPmUid, 'u_jr_pm');
  assert.equal(jrPmProj.data.reels.length, 6);
});

test('Dynamic Dept 40: Floor Plan task requires DMM to name all reels/posts before submitting', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const dmmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.dmm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  const projRes = await req('/api/projects', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Floor Plan Validation Project',
      clientName: 'FP Client',
      startDate: '2027-04-01',
      productionDurationDays: 15,
      totalReels: 3,
      assignedSrPmUid: 'u_sr_pm',
      assignedDmmUid: 'u_sr_dmm',
    },
  });
  assert.equal(projRes.status, 201);
  const pid = projRes.data.project.id as string;
  const [r1, r2, r3] = projRes.data.reels as { id: string; reelNumber: number }[];

  // Assign a Floor Plan task to DMM (no reel linked)
  const taskRes = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: {
      title: 'Create April Floor Plan',
      description: 'Plan all 3 reels/posts',
      assigneeUid: 'u_sr_dmm',
      priority: 'high',
      dueDate: '2027-04-03',
      projectId: pid,
      taskCategory: 'Floor Plan',
    },
  });
  assert.equal(taskRes.status, 201);
  const taskId = taskRes.data.task.id as string;

  // Cannot submit while all 3 reels are unnamed -> 400
  const blockedAll = await req(`/api/tasks/${taskId}/complete`, {
    method: 'POST',
    token: dmmToken,
    body: { comment: 'Trying early submit' },
  });
  assert.equal(blockedAll.status, 400);
  assert.deepEqual(blockedAll.data.missingReelNumbers, [1, 2, 3]);

  // Save partial draft with 2 items named (1 Reel + 1 Post)
  const draftRes = await req(`/api/projects/${pid}/floor-plan`, {
    method: 'PATCH',
    token: dmmToken,
    body: {
      entries: [
        { reelId: r1.id, title: 'Launch Teaser Hook', contentType: 'reel' },
        { reelId: r2.id, title: 'Product Benefits Carousel', contentType: 'post' },
        { reelId: r3.id, title: '   ', contentType: 'reel' },
      ],
    },
  });
  assert.equal(draftRes.status, 200);
  assert.equal(draftRes.data.namedCount, 2);
  assert.equal(draftRes.data.allNamed, false);

  // Still cannot submit because #3 is blank -> 400
  const blockedOne = await req(`/api/tasks/${taskId}/complete`, {
    method: 'POST',
    token: dmmToken,
    body: {},
  });
  assert.equal(blockedOne.status, 400);
  assert.deepEqual(blockedOne.data.missingReelNumbers, [3]);

  // Complete with all 3 named inline -> 200!
  const submitOk = await req(`/api/tasks/${taskId}/complete`, {
    method: 'POST',
    token: dmmToken,
    body: {
      comment: 'All reels and posts named',
      floorPlanEntries: [
        { reelId: r1.id, title: 'Launch Teaser Hook', contentType: 'reel', scheduledUploadDate: '2027-04-16' },
        { reelId: r2.id, title: 'Product Benefits Carousel', contentType: 'post', scheduledUploadDate: '2027-04-18' },
        { reelId: r3.id, title: 'Founder Q&A Behind the Scenes', contentType: 'reel', scheduledUploadDate: '2027-04-20' },
      ],
    },
  });
  assert.equal(submitOk.status, 200);
  assert.equal(submitOk.data.task.status, 'completed_pending_review');

  // Verify Project Details reflects all updated names, Post type & Upload dates!
  const details = (await req(`/api/projects/${pid}`, { token: srPmToken })).data;
  const byNum = new Map<number, { title: string; contentType?: string; scheduledUploadDate?: string | null }>(
    details.reels.map((x: { reelNumber: number; title: string; contentType?: string; scheduledUploadDate?: string | null }) => [x.reelNumber, x])
  );
  assert.equal(byNum.get(1)?.title, 'Launch Teaser Hook');
  assert.equal(byNum.get(1)?.scheduledUploadDate, '2027-04-16');
  assert.equal(byNum.get(2)?.title, 'Product Benefits Carousel');
  assert.equal(byNum.get(2)?.contentType, 'post');
  assert.equal(byNum.get(2)?.scheduledUploadDate, '2027-04-18');
  assert.equal(byNum.get(3)?.title, 'Founder Q&A Behind the Scenes');
  assert.equal(byNum.get(3)?.scheduledUploadDate, '2027-04-20');

  // Verify Calendar auto-sync endpoint returns all 3 scheduled upload dates!
  const calRes = await req('/api/projects/calendar-events', { token: srPmToken });
  assert.equal(calRes.status, 200);
  const projEvents = (calRes.data.events as { projectId: string; uploadDate: string; contentType: string; title: string }[])
    .filter((e) => e.projectId === pid);
  assert.equal(projEvents.length, 3);
  assert.equal(projEvents[0].uploadDate, '2027-04-16');
  assert.equal(projEvents[1].uploadDate, '2027-04-18');
  assert.equal(projEvents[1].contentType, 'post');
  assert.equal(projEvents[2].uploadDate, '2027-04-20');

  // Verify PM can mark a scheduled reel as Uploaded Done from Calendar -> updates project progress!
  const pmDoneRes = await req(`/api/projects/${pid}/reels/${r1.id}/upload-done`, {
    method: 'POST',
    token: srPmToken,
  });
  assert.equal(pmDoneRes.status, 200);
  assert.equal(pmDoneRes.data.project.stats.completedReels, 1);
  assert.equal(pmDoneRes.data.project.stats.uploadProgressPct, 33);

  const calAfter = await req('/api/projects/calendar-events', { token: dmmToken });
  const r1Event = (calAfter.data.events as { reelId: string; done: boolean }[]).find((e) => e.reelId === r1.id);
  assert.equal(r1Event?.done, true);

  // Verify Jr. PM ALSO sees all projects' scheduled Reel/Post upload dates on Calendar (even when unassigned!)
  const jrPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const jrPmCal = await req('/api/projects/calendar-events', { token: jrPmToken });
  assert.equal(jrPmCal.status, 200);
  const jrPmProjEvents = (jrPmCal.data.events as { projectId: string; reelId: string; done: boolean }[])
    .filter((e) => e.projectId === pid);
  assert.equal(jrPmProjEvents.length, 3);
  assert.equal(jrPmProjEvents.find((e) => e.reelId === r1.id)?.done, true);

  // Verify creating a project with Reels + Posts initializes exact counts & contentTypes
  const rpRes = await req('/api/projects', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Reels and Posts Mix',
      clientName: 'Mix Client',
      startDate: '2027-05-01',
      productionDurationDays: 15,
      reelCount: 2,
      postCount: 2,
    },
  });
  assert.equal(rpRes.status, 201);
  assert.equal(rpRes.data.project.totalReels, 4);
  assert.equal(rpRes.data.project.reelCount, 2);
  assert.equal(rpRes.data.project.postCount, 2);
  const rpReels = rpRes.data.reels as { contentType: string; title: string }[];
  assert.equal(rpReels.filter((r) => r.contentType === 'reel').length, 2);
  assert.equal(rpReels.filter((r) => r.contentType === 'post').length, 2);
  assert.equal(rpReels[2].title, 'Post 01');
  assert.equal(rpReels[3].title, 'Post 02');

  // Verify Jr. PM sees ALL projects in All Projects list — exact same as Admin!
  const adminAllProj = await req('/api/projects', { token: adminToken });
  const jrPmAllProj = await req('/api/projects', { token: jrPmToken });
  assert.equal(jrPmAllProj.status, 200);
  const adminIds = (adminAllProj.data.projects as { id: string }[]).map((p) => p.id).sort();
  const jrPmIds = (jrPmAllProj.data.projects as { id: string }[]).map((p) => p.id).sort();
  assert.deepEqual(jrPmIds, adminIds);
});

test('Dynamic Dept 41: Sunday & HR-declared Holidays auto-credit Full Day; Sunday IN counts as Overtime', async () => {
  const hrToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const veToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.ve@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // 1. Non-HR / non-Admin cannot declare a holiday (403)
  const denied = await req('/api/holidays', {
    method: 'POST',
    token: veToken,
    body: { date: '2027-01-26', name: 'Republic Day' },
  });
  assert.equal(denied.status, 403);

  // 2. HR declares a company holiday (Tuesday, 2027-01-26)
  const holRes = await req('/api/holidays', {
    method: 'POST',
    token: hrToken,
    body: { date: '2027-01-26', name: 'Republic Day', description: 'National Holiday' },
  });
  assert.equal(holRes.status, 201);
  const holId = holRes.data.holiday.id as string;

  // 3. Holiday shows automatically as Full Day for all employees with NO IN/OUT punch!
  const holOv = await req('/api/attendance/overview?date=2027-01-26', { token: hrToken });
  assert.equal(holOv.status, 200);
  const veHolRec = (holOv.data.records as { uid: string; dayStatus: string; isHoliday: boolean; holidayName: string }[])
    .find((r) => r.uid === 'u_sr_ve');
  assert.equal(veHolRec?.dayStatus, 'full_day');
  assert.equal(veHolRec?.isHoliday, true);
  assert.equal(veHolRec?.holidayName, 'Republic Day');

  // 4. Sunday (2027-01-03) auto-credits Full Day with NO IN/OUT punch!
  const sunOv = await req('/api/attendance/overview?date=2027-01-03', { token: hrToken });
  assert.equal(sunOv.status, 200);
  const veSunBefore = (sunOv.data.records as { uid: string; dayStatus: string; isSunday: boolean; isSundayOvertime: boolean }[])
    .find((r) => r.uid === 'u_sr_ve');
  assert.equal(veSunBefore?.dayStatus, 'full_day');
  assert.equal(veSunBefore?.isSunday, true);
  assert.equal(veSunBefore?.isSundayOvertime, false);

  // 5. If an employee DOES punch/mark IN on Sunday -> counted as Sunday Overtime!
  await req('/api/attendance/u_sr_ve/2027-01-03', {
    method: 'PUT',
    token: hrToken,
    body: {
      status: 'out',
      inTime: '2027-01-03T10:00:00.000Z',
      outTime: '2027-01-03T14:00:00.000Z',
      loggedMinutes: 240,
      autoCalc: false,
    },
  });
  const sunAfter = await req('/api/attendance/overview?date=2027-01-03', { token: hrToken });
  const veSunAfter = (sunAfter.data.records as { uid: string; dayStatus: string; isSundayOvertime: boolean; overtimeMinutes: number }[])
    .find((r) => r.uid === 'u_sr_ve');
  assert.equal(veSunAfter?.dayStatus, 'full_day');
  assert.equal(veSunAfter?.isSundayOvertime, true);
  assert.equal(veSunAfter?.overtimeMinutes, 240);

  // 6. Monthly summary reflects Sunday count, Holiday count & Sunday Overtime!
  const monthRes = await req('/api/attendance/monthly?month=2027-01', { token: hrToken });
  const veSum = (monthRes.data.summaries as { uid: string; sundayCount: number; holidayCount: number; sundayOvertimeDays: number; overtimeMinutes: number }[])
    .find((s) => s.uid === 'u_sr_ve');
  assert.equal(veSum?.sundayCount, 5); // Jan 2027 has 5 Sundays (3,10,17,24,31)
  assert.equal(veSum?.holidayCount, 1); // 2027-01-26
  assert.equal(veSum?.sundayOvertimeDays, 1);
  assert.equal(veSum?.overtimeMinutes, 240);

  // 7. Cleanup holiday (DELETE)
  const delRes = await req(`/api/holidays/${holId}`, { method: 'DELETE', token: hrToken });
  assert.equal(delRes.status, 200);
});

test('Dynamic Dept 42: Delete Project removes project and child reels cleanly (VE blocked 403)', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const veToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.ve@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  const created = await req('/api/projects', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Temp Delete Project',
      clientName: 'Temp Client',
      startDate: '2027-06-01',
      productionDurationDays: 15,
      reelCount: 2,
      postCount: 1,
    },
  });
  assert.equal(created.status, 201);
  const pid = created.data.project.id as string;

  // VE cannot delete project (403)
  const blocked = await req(`/api/projects/${pid}`, { method: 'DELETE', token: veToken });
  assert.equal(blocked.status, 403);

  // Admin deletes project (200)
  const del = await req(`/api/projects/${pid}`, { method: 'DELETE', token: adminToken });
  assert.equal(del.status, 200);

  // Confirm project is gone (404)
  const after = await req(`/api/projects/${pid}`, { token: adminToken });
  assert.equal(after.status, 404);
});

test('Dynamic Dept 43: HR & Project Manager Leave/Regularization requests require Admin approval ONLY', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const hrToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const jrPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // 1. HR submits Leave -> cannot self-approve (403); only Admin can approve (200)
  const hrLeave = await req('/api/hr-requests', {
    method: 'POST',
    token: hrToken,
    body: { type: 'leave', date: '2027-02-10', endDate: '2027-02-10', subType: 'Casual Leave', reason: 'Family function' },
  });
  assert.equal(hrLeave.status, 201);
  const hrLeaveId = hrLeave.data.request.id as string;

  assert.equal(
    (await req(`/api/hr-requests/${hrLeaveId}/decision`, { method: 'PATCH', token: hrToken, body: { status: 'approved' } })).status,
    403
  );
  assert.equal(
    (await req(`/api/hr-requests/${hrLeaveId}/decision`, { method: 'PATCH', token: adminToken, body: { status: 'approved' } })).status,
    200
  );

  // 2. Sr. PM submits Regularization -> HR CANNOT approve (403); Admin approves (200)
  const pmReg = await req('/api/hr-requests', {
    method: 'POST',
    token: srPmToken,
    body: { type: 'regularization', date: '2027-02-11', requestedIn: '09:30', requestedOut: '18:30', reason: 'Biometric missed' },
  });
  assert.equal(pmReg.status, 201);
  const pmRegId = pmReg.data.request.id as string;

  assert.equal(
    (await req(`/api/hr-requests/${pmRegId}/decision`, { method: 'PATCH', token: hrToken, body: { status: 'approved' } })).status,
    403
  );
  assert.equal(
    (await req(`/api/hr-requests/${pmRegId}/decision`, { method: 'PATCH', token: adminToken, body: { status: 'approved' } })).status,
    200
  );

  // 3. Jr. PM submits Leave -> HR CANNOT see/approve it (403); Admin sees it & rejects with compulsory reason (200)
  const jrPmLeave = await req('/api/hr-requests', {
    method: 'POST',
    token: jrPmToken,
    body: { type: 'leave', date: '2027-02-12', endDate: '2027-02-12', subType: 'Casual Leave', reason: 'Personal errand' },
  });
  assert.equal(jrPmLeave.status, 201);
  const jrPmLeaveId = jrPmLeave.data.request.id as string;

  assert.equal(
    (await req(`/api/hr-requests/${jrPmLeaveId}/decision`, { method: 'PATCH', token: hrToken, body: { status: 'approved' } })).status,
    403
  );
  // Reject without reason -> 400
  assert.equal(
    (await req(`/api/hr-requests/${jrPmLeaveId}/decision`, { method: 'PATCH', token: adminToken, body: { status: 'rejected' } })).status,
    400
  );
  // Reject with reason -> 200
  assert.equal(
    (await req(`/api/hr-requests/${jrPmLeaveId}/decision`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'rejected', reviewNote: 'Shoot day overlap' },
    })).status,
    200
  );
});

test('Dynamic Dept 44: WhatsApp-style Chat actions (reply, react, pin, star, forward, broadcast, report, delete)', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const hrToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'hr@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const gdToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const veToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.ve@adsventureslab.local', password: 'User@123' },
  })).data.token as string;
  const pmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  await req('/api/chat/members/u_jr_gd', { method: 'PUT', token: hrToken, body: { chatEnabled: true } });
  await req('/api/chat/members/u_jr_ve', { method: 'PUT', token: hrToken, body: { chatEnabled: true } });
  await req('/api/chat/members/u_sr_pm', { method: 'PUT', token: hrToken, body: { chatEnabled: true } });

  // Create group with GD, VE, PM
  const grpRes = await req('/api/chat/groups', {
    method: 'POST',
    token: gdToken,
    body: { name: 'WA Actions Group', memberUids: ['u_jr_ve', 'u_sr_pm'] },
  });
  assert.equal(grpRes.status, 201);
  const gid = grpRes.data.group.id as string;

  // 1. Send message + Reply
  const m1Res = await req('/api/chat/messages', {
    method: 'POST',
    token: gdToken,
    body: { threadId: gid, text: 'Original brief ready' },
  });
  assert.equal(m1Res.status, 201);
  const m1Id = m1Res.data.message.id as string;

  const replyRes = await req('/api/chat/messages', {
    method: 'POST',
    token: veToken,
    body: {
      threadId: gid,
      text: 'Got it, starting edit',
      replyTo: { id: m1Id, senderUid: 'u_jr_gd', senderName: 'Jr. GD', text: 'Original brief ready' },
    },
  });
  assert.equal(replyRes.status, 201);
  assert.equal(replyRes.data.message.replyTo.id, m1Id);

  // 2. React (toggle on & off)
  const rOn = await req(`/api/chat/messages/${m1Id}/react`, { method: 'POST', token: veToken, body: { emoji: '👍' } });
  assert.equal(rOn.status, 200);
  assert.deepEqual(rOn.data.message.reactions['👍'], ['u_jr_ve']);
  const rOff = await req(`/api/chat/messages/${m1Id}/react`, { method: 'POST', token: veToken, body: { emoji: '👍' } });
  assert.equal(rOff.status, 200);
  assert.equal(rOff.data.message.reactions['👍'], undefined);

  // 3. Pin & Unpin
  const pinOn = await req(`/api/chat/messages/${m1Id}/pin`, { method: 'POST', token: pmToken });
  assert.equal(pinOn.status, 200);
  assert.equal(pinOn.data.pinned, true);
  assert.ok(pinOn.data.message.pinnedAt);
  const pinOff = await req(`/api/chat/messages/${m1Id}/pin`, { method: 'POST', token: pmToken });
  assert.equal(pinOff.status, 200);
  assert.equal(pinOff.data.pinned, false);

  // 4. Star (per-user)
  const starOn = await req(`/api/chat/messages/${m1Id}/star`, { method: 'POST', token: veToken });
  assert.equal(starOn.status, 200);
  assert.equal(starOn.data.starred, true);
  assert.ok(starOn.data.message.starredByUids.includes('u_jr_ve'));
  assert.equal(starOn.data.message.starredByUids.includes('u_sr_pm'), false);

  // 5. Forward to DM
  const dmId = `dm_${['u_jr_ve', 'u_sr_pm'].sort().join('__')}`;
  const fwdRes = await req(`/api/chat/messages/${m1Id}/forward`, {
    method: 'POST',
    token: veToken,
    body: { targetThreadIds: [dmId] },
  });
  assert.equal(fwdRes.status, 201);
  assert.equal(fwdRes.data.count, 1);
  assert.equal(fwdRes.data.messages[0].forwarded, true);
  assert.equal(fwdRes.data.messages[0].text, 'Original brief ready');

  // 6. Broadcast to multiple colleagues
  const bcRes = await req('/api/chat/broadcast', {
    method: 'POST',
    token: pmToken,
    body: { recipientUids: ['u_jr_gd', 'u_jr_ve'], text: 'Meeting at 4 PM today' },
  });
  assert.equal(bcRes.status, 201);
  assert.equal(bcRes.data.count, 2);
  assert.equal(bcRes.data.messages[0].broadcast, true);

  // 7. Report requires reason (400 empty, 200 valid + Admin notified)
  assert.equal((await req(`/api/chat/messages/${m1Id}/report`, { method: 'POST', token: veToken, body: { reason: ' ' } })).status, 400);
  const repOk = await req(`/api/chat/messages/${m1Id}/report`, {
    method: 'POST',
    token: veToken,
    body: { reason: 'Contains outdated client instructions' },
  });
  assert.equal(repOk.status, 200);
  const adminNotifs = (await req('/api/notifications', { token: adminToken })).data.notifications;
  assert.ok(adminNotifs.some((n: any) => String(n.title).includes('Chat Message Reported')));

  // 8. Delete for me vs Delete for everyone RBAC
  // Non-sender non-admin CANNOT delete for everyone (403)
  assert.equal((await req(`/api/chat/messages/${m1Id}?scope=everyone`, { method: 'DELETE', token: veToken })).status, 403);
  // Delete for me hides ONLY for VE, still visible to GD
  const delMe = await req(`/api/chat/messages/${m1Id}?scope=me`, { method: 'DELETE', token: veToken });
  assert.equal(delMe.status, 200);
  assert.equal((await req('/api/chat', { token: veToken })).data.messages.some((m: any) => m.id === m1Id), false);
  assert.equal((await req('/api/chat', { token: gdToken })).data.messages.some((m: any) => m.id === m1Id), true);
  // Sender CAN delete for everyone
  const delAll = await req(`/api/chat/messages/${m1Id}?scope=everyone`, { method: 'DELETE', token: gdToken });
  assert.equal(delAll.status, 200);
  assert.equal(delAll.data.message.deletedForEveryone, true);
  assert.equal(delAll.data.message.text, '');

  // 9. Live Online / Offline presence & Last Seen
  const chatOnline = await req('/api/chat', { token: gdToken });
  const veOnlineEntry = (chatOnline.data.enabledMembers as { uid: string; online: boolean; lastSeenAt: string | null }[])
    .find((m) => m.uid === 'u_jr_ve');
  assert.equal(veOnlineEntry?.online, true);
  assert.ok(veOnlineEntry?.lastSeenAt);

  const offRes = await req('/api/chat/offline', { method: 'POST', token: veToken });
  assert.equal(offRes.status, 200);

  const chatOffline = await req('/api/chat', { token: gdToken });
  const veOfflineEntry = (chatOffline.data.enabledMembers as { uid: string; online: boolean; lastSeenAt: string | null }[])
    .find((m) => m.uid === 'u_jr_ve');
  assert.equal(veOfflineEntry?.online, false);
  assert.ok(veOfflineEntry?.lastSeenAt);
});

test('Dynamic Dept 45: Background Web Push config, subscribe & unsubscribe lifecycle', async () => {
  const gdToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  // Config endpoint works cleanly even when VAPID env vars are unset
  const cfg = await req('/api/push/config', { token: gdToken });
  assert.equal(cfg.status, 200);
  assert.equal(typeof cfg.data.enabled, 'boolean');

  // Invalid subscription payload rejected (400)
  assert.equal(
    (await req('/api/push/subscribe', { method: 'POST', token: gdToken, body: { endpoint: 'bad' } })).status,
    400
  );

  // Valid subscription saved cleanly & idempotently
  const endpoint = 'https://fcm.googleapis.com/fcm/send/test-sub-endpoint-12345';
  const subRes = await req('/api/push/subscribe', {
    method: 'POST',
    token: gdToken,
    body: {
      endpoint,
      keys: {
        p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
        auth: 'tBHItJI5svbpez7KI4CCXg',
      },
    },
  });
  assert.equal(subRes.status, 201);
  assert.equal(subRes.data.ok, true);

  // Unsubscribe removes cleanly
  const unsubRes = await req('/api/push/unsubscribe', {
    method: 'POST',
    token: gdToken,
    body: { endpoint },
  });
  assert.equal(unsubRes.status, 200);
  assert.equal(unsubRes.data.ok, true);
});

test('Dynamic Dept 46: Duplicate Process Lock blocks re-assigning Floor Plan & already-assigned Reel processes', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  const projRes = await req('/api/projects', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'No Duplicate Process Project',
      clientName: 'Unique Client',
      startDate: '2027-06-01',
      productionDurationDays: 15,
      reelCount: 2,
      postCount: 0,
    },
  });
  assert.equal(projRes.status, 201);
  const pid = projRes.data.project.id as string;
  const [r1, r2] = projRes.data.reels as { id: string; reelNumber: number }[];

  // 1. First Floor Plan succeeds (201)
  const fp1 = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: {
      title: 'Floor Plan for Unique Client',
      assigneeUid: 'u_sr_dmm',
      dueDate: '2027-06-03',
      projectId: pid,
      taskCategory: 'Floor Plan',
    },
  });
  assert.equal(fp1.status, 201);

  // 2. Second Floor Plan for same project MUST be blocked (409)
  const fp2 = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: {
      title: 'Duplicate Floor Plan',
      assigneeUid: 'u_sr_dmm',
      dueDate: '2027-06-04',
      projectId: pid,
      taskCategory: 'Floor Plan',
    },
  });
  assert.equal(fp2.status, 409);

  // 3. Editing on Reel 01 succeeds (201); duplicate Editing on Reel 01 blocked (409)
  const ed1 = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: {
      title: 'Edit Reel 01',
      assigneeUid: 'u_sr_ve',
      dueDate: '2027-06-08',
      projectId: pid,
      reelIds: [r1.id],
      reelNumbers: [r1.reelNumber],
      taskCategory: 'Editing',
    },
  });
  assert.equal(ed1.status, 201);

  const ed1Dup = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: {
      title: 'Edit Reel 01 Again',
      assigneeUid: 'u_sr_ve',
      dueDate: '2027-06-09',
      projectId: pid,
      reelIds: [r1.id],
      reelNumbers: [r1.reelNumber],
      taskCategory: 'Editing',
    },
  });
  assert.equal(ed1Dup.status, 409);

  // 4. Editing on Reel 02 (different reel!) still succeeds (201)
  const ed2 = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: {
      title: 'Edit Reel 02',
      assigneeUid: 'u_sr_ve',
      dueDate: '2027-06-09',
      projectId: pid,
      reelIds: [r2.id],
      reelNumbers: [r2.reelNumber],
      taskCategory: 'Editing',
    },
  });
  assert.equal(ed2.status, 201);

  // 5. Same Reel 01 on a DIFFERENT process (Scripting) still succeeds (201)
  const sc1 = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: {
      title: 'Script Reel 01',
      assigneeUid: 'u_sr_dmm',
      dueDate: '2027-06-05',
      projectId: pid,
      reelIds: [r1.id],
      reelNumbers: [r1.reelNumber],
      taskCategory: 'Scripting',
    },
  });
  assert.equal(sc1.status, 201);

  // 6. Approving Scripting task automatically syncs Reel 01 scriptStatus & stage in Project Details!
  const approveRes = await req(`/api/tasks/${sc1.data.task.id}/review`, {
    method: 'POST',
    token: srPmToken,
    body: { decision: 'approve', comment: 'Script approved' },
  });
  assert.equal(approveRes.status, 200);
  const detailsAfter = await req(`/api/projects/${pid}`, { token: srPmToken });
  const r1After = (detailsAfter.data.reels as { id: string; scriptStatus: string; stage: string }[]).find((x) => x.id === r1.id);
  assert.equal(r1After?.scriptStatus, 'Completed');
  assert.equal(r1After?.stage, 'script_completed');
});

test('Dynamic Dept 47: Strict Sequential Workflow auto-completes previous stages and resets future stages to Pending', async () => {
  const adminToken = (await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  })).data.token as string;
  const srPmToken = (await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  })).data.token as string;

  const projRes = await req('/api/projects', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Sequential Cascade Project',
      clientName: 'Seq Client',
      startDate: '2027-07-01',
      productionDurationDays: 15,
      reelCount: 2,
      postCount: 0,
    },
  });
  assert.equal(projRes.status, 201);
  const pid = projRes.data.project.id as string;
  const [r1, r2] = projRes.data.reels as { id: string; reelNumber: number }[];

  // 1. Shooting Completed -> Scripting auto-completed; future stages stay Pending
  const s1 = await req(`/api/projects/${pid}/reels/${r1.id}`, {
    method: 'PATCH',
    token: srPmToken,
    body: { stage: 'shooting_completed' },
  });
  assert.equal(s1.status, 200);
  assert.equal(s1.data.reel.scriptStatus, 'Completed');
  assert.equal(s1.data.reel.shootingStatus, 'Completed');
  assert.equal(s1.data.reel.editingStatus, 'Pending');
  assert.equal(s1.data.reel.reviewStatus, 'Pending');
  assert.equal(s1.data.reel.uploadStatus, 'Pending');

  // 2. Review Approved -> Scripting, Shooting & Editing ALL auto-completed; Upload stays Pending
  const s2 = await req(`/api/projects/${pid}/reels/${r1.id}`, {
    method: 'PATCH',
    token: srPmToken,
    body: { stage: 'approved' },
  });
  assert.equal(s2.status, 200);
  assert.equal(s2.data.reel.scriptStatus, 'Completed');
  assert.equal(s2.data.reel.shootingStatus, 'Completed');
  assert.equal(s2.data.reel.editingStatus, 'Completed');
  assert.equal(s2.data.reel.reviewStatus, 'Approved');
  assert.equal(s2.data.reel.uploadStatus, 'Pending');

  // 3. Moving backwards to script_in_progress -> ALL future stages strictly reset to Pending
  const s3 = await req(`/api/projects/${pid}/reels/${r1.id}`, {
    method: 'PATCH',
    token: srPmToken,
    body: { stage: 'script_in_progress' },
  });
  assert.equal(s3.status, 200);
  assert.equal(s3.data.reel.scriptStatus, 'In Progress');
  assert.equal(s3.data.reel.shootingStatus, 'Pending');
  assert.equal(s3.data.reel.editingStatus, 'Pending');
  assert.equal(s3.data.reel.reviewStatus, 'Pending');
  assert.equal(s3.data.reel.uploadStatus, 'Pending');

  // 4. Approving an Editing task on fresh Reel 02 auto-completes Scripting & Shooting in DB
  const edTask = await req('/api/tasks', {
    method: 'POST',
    token: srPmToken,
    body: {
      title: 'Edit Seq Reel 02',
      assigneeUid: 'u_sr_ve',
      dueDate: '2027-07-10',
      projectId: pid,
      reelIds: [r2.id],
      reelNumbers: [r2.reelNumber],
      taskCategory: 'Editing',
    },
  });
  assert.equal(edTask.status, 201);
  const edApp = await req(`/api/tasks/${edTask.data.task.id}/review`, {
    method: 'POST',
    token: srPmToken,
    body: { decision: 'approve' },
  });
  assert.equal(edApp.status, 200);
  const det = await req(`/api/projects/${pid}`, { token: srPmToken });
  const r2After = (det.data.reels as { id: string; scriptStatus: string; shootingStatus: string; editingStatus: string; reviewStatus: string; uploadStatus: string }[]).find((x) => x.id === r2.id);
  assert.equal(r2After?.scriptStatus, 'Completed');
  assert.equal(r2After?.shootingStatus, 'Completed');
  assert.equal(r2After?.editingStatus, 'Completed');
  assert.equal(r2After?.reviewStatus, 'Pending');
  assert.equal(r2After?.uploadStatus, 'Pending');
});
