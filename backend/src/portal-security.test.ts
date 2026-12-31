import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { app } from './index.js';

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

test('1. Admin credentials on Admin Login -> Allow (200) & manual IN only', async () => {
  // Missing password must be blocked (401)
  const noPw = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local' },
  });
  assert.equal(noPw.status, 401);

  // Wrong password must be blocked (401)
  const badPw = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'wrong' },
  });
  assert.equal(badPw.status, 401);

  const res = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.portal, 'admin');
  assert.equal(res.data.attendance.status, 'not_marked');
  assert.ok(res.data.token);
});

test('2. Employee credentials on Admin Login -> Block (403)', async () => {
  const res = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'sr.gd@adsventureslab.local', password: 'User@123' },
  });
  assert.equal(res.status, 403);
});

test('3. Junior employee credentials on Admin Login -> Block (403)', async () => {
  const res = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'jr.ve@adsventureslab.local', password: 'User@123' },
  });
  assert.equal(res.status, 403);
});

test('4. Senior Project Manager credentials on Admin Login -> Block (403)', async () => {
  const res = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  });
  assert.equal(res.status, 403);
});

test('5. Employee credentials on User Login -> Allow (200) & manual IN only', async () => {
  const res = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.portal, 'user');
  assert.equal(res.data.attendance.status, 'not_marked');
  assert.ok(res.data.token);

  // Confirm live attendance API stays not_marked until employee manually punches IN
  const attBefore = await req('/api/attendance/me', { token: res.data.token as string });
  assert.equal(attBefore.status, 200);
  assert.equal(attBefore.data.today.status, 'not_marked');

  const punchIn = await req('/api/attendance/punch', {
    method: 'POST',
    token: res.data.token as string,
    body: { action: 'in' },
  });
  assert.equal(punchIn.status, 200);
  assert.equal(punchIn.data.today.status, 'in');
});

test('6. Admin-only credentials on User Login -> Block (403)', async () => {
  const res = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  });
  assert.equal(res.status, 403);
});

test('7 & 8. Employee / Unauthenticated hitting Admin APIs -> Block (401/403)', async () => {
  const unauth = await req('/api/admin/dashboard');
  assert.equal(unauth.status, 401);

  const unauthLegacy = await req('/api/users');
  assert.equal(unauthLegacy.status, 401);

  const login = await req('/api/auth/user/login', {
    method: 'POST',
    body: { email: 'jr.gd@adsventureslab.local', password: 'User@123' },
  });
  assert.equal(login.status, 200);
  const userToken = login.data.token as string;

  const adminDash = await req('/api/admin/dashboard', { token: userToken });
  assert.equal(adminDash.status, 403);

  const adminSettings = await req('/api/admin/settings', { token: userToken });
  assert.equal(adminSettings.status, 403);

  const adminLogin = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token as string;

  const userDashWithAdminToken = await req('/api/user/dashboard', { token: adminToken });
  assert.equal(userDashWithAdminToken.status, 403);

  const logout = await req('/api/auth/logout', { method: 'POST', token: adminToken });
  assert.equal(logout.status, 200);

  const afterLogout = await req('/api/admin/dashboard', { token: adminToken });
  assert.equal(afterLogout.status, 401);
});

test('Bonus: Explicit dual authorization grants access only after Admin enables it', async () => {
  const adminLogin = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@adsventureslab.local', password: 'Admin@123' },
  });
  const adminToken = adminLogin.data.token as string;

  const before = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  });
  assert.equal(before.status, 403);

  const grant = await req('/api/admin/employees/u_sr_pm/portal-access', {
    method: 'PUT',
    token: adminToken,
    body: { portalAccess: ['user', 'admin'], isAdminAuthorized: true },
  });
  assert.equal(grant.status, 200);

  const afterGrant = await req('/api/auth/admin/login', {
    method: 'POST',
    body: { email: 'sr.pm@adsventureslab.local', password: 'User@123' },
  });
  assert.equal(afterGrant.status, 200);
  assert.equal(afterGrant.data.portal, 'admin');

  await req('/api/admin/employees/u_sr_pm/portal-access', {
    method: 'PUT',
    token: adminToken,
    body: { portalAccess: ['user'], isAdminAuthorized: false },
  });
});
