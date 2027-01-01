import assert from 'node:assert/strict';
import test from 'node:test';
import { ROLE_META, UserProfile, WorkflowItem } from '../../shared/types.js';
import { canAssignTaskTo, defaultPermissionsForRole, validatePermissionUpdate } from './rbac.js';
import { applyWorkflowAction, canPublishItem } from './workflow.js';

function mkUser(uid: string, role: UserProfile['role'], jrPmCanAssignProduction = false): UserProfile {
  return {
    uid,
    email: `${uid}@test.local`,
    displayName: uid,
    role,
    department: ROLE_META[role].department,
    active: true,
    jrPmCanAssignProduction,
    permissions: defaultPermissionsForRole(role),
    createdAt: '',
    updatedAt: '',
  };
}

test('HR Firewall: Sr. PM cannot assign tasks to HR or grant HR access', () => {
  const srPm = mkUser('pm1', 'sr_pm');
  const jrPm = mkUser('pm2', 'jr_pm');
  const hr = mkUser('hr1', 'hr_manager');
  assert.equal(canAssignTaskTo(srPm, hr).ok, false);
  assert.equal(validatePermissionUpdate(srPm, jrPm, { hr_module: 1 }).ok, false);
});

test('Ceiling Rule: Sr. DMM cannot grant permissions beyond own authorized level', () => {
  const srDmm = mkUser('dmm1', 'sr_dmm');
  const jrDmm = mkUser('dmm2', 'jr_dmm');
  // Sr. DMM has qa_review = 5, so granting 6 must fail
  assert.equal(validatePermissionUpdate(srDmm, jrDmm, { qa_review: 6 }).ok, false);
  // Granting <= 5 must succeed
  assert.equal(validatePermissionUpdate(srDmm, jrDmm, { qa_review: 4 }).ok, true);
});

test('Sr. -> Jr. task assignment across DM and all Creative roles', () => {
  assert.equal(canAssignTaskTo(mkUser('a', 'sr_dmm'), mkUser('b', 'jr_dmm')).ok, true);
  assert.equal(canAssignTaskTo(mkUser('a', 'sr_gd'), mkUser('b', 'jr_gd')).ok, true);
  assert.equal(canAssignTaskTo(mkUser('a', 'sr_ve'), mkUser('b', 'jr_ve')).ok, true);
  assert.equal(canAssignTaskTo(mkUser('a', 'sr_vg'), mkUser('b', 'jr_vg')).ok, true);
  // Cross-junior assignment blocked for creative senior
  assert.equal(canAssignTaskTo(mkUser('a', 'sr_gd'), mkUser('b', 'jr_ve')).ok, false);
});

test('Jr. PM can assign tasks to all non-HR employees (Admin, Self, HR remain blocked)', () => {
  const jrPm = mkUser('pm2', 'jr_pm', false);
  const jrVe = mkUser('ve2', 'jr_ve');
  const srGd = mkUser('gd1', 'sr_gd');
  const jrDmm = mkUser('dmm2', 'jr_dmm');
  const admin = mkUser('adm1', 'admin');
  const hr = mkUser('hr1', 'hr_manager');
  assert.equal(canAssignTaskTo(jrPm, jrVe).ok, true);
  assert.equal(canAssignTaskTo(jrPm, srGd).ok, true);
  assert.equal(canAssignTaskTo(jrPm, jrDmm).ok, true);
  assert.equal(canAssignTaskTo(jrPm, admin).ok, false);
  assert.equal(canAssignTaskTo(jrPm, hr).ok, false);
  assert.equal(canAssignTaskTo(jrPm, jrPm).ok, false);
});

test('Diagram 5 full workflow: Raw Footage -> Sr. PM -> Sr. VE/GD; Client NO/YES -> Sr. PM -> Sr. DMM -> Jr. DMM -> Locked Publish', () => {
  const srDmm = mkUser('dmm1', 'sr_dmm');
  const jrDmm = mkUser('dmm2', 'jr_dmm');
  const srPm = mkUser('pm1', 'sr_pm');
  const jrPm = mkUser('pm2', 'jr_pm');
  const jrVg = mkUser('vg2', 'jr_vg');
  const srVe = mkUser('ve1', 'sr_ve');
  const client = mkUser('c1', 'client');

  let wf: WorkflowItem = {
    id: 'w1',
    title: 'Test Reel',
    clientName: 'Client A',
    clientUid: 'c1',
    contentType: 'Reel',
    platform: 'Instagram',
    stage: 'strategy',
    currentOwnerRole: 'sr_dmm',
    revisionCount: 0,
    internalApproved: false,
    clientApproved: false,
    pmPostClientAssigned: false,
    dmmPostClientAssigned: false,
    assets: [],
    history: [],
    dueDate: '2026-12-30',
    createdAt: '',
    updatedAt: '',
  };

  const step = (actor: UserProfile, action: Parameters<typeof applyWorkflowAction>[2]) => {
    const res = applyWorkflowAction(wf, actor, action);
    assert.equal(res.ok, true, `Failed on ${action.action}: ${res.error}`);
    wf = res.item!;
  };

  step(srDmm, { action: 'assign_strategy_to_jr_dmm' });
  step(jrDmm, { action: 'submit_script', scriptText: 'Hook + CTA' });
  step(srPm, { action: 'approve_requirements' });
  step(jrPm, { action: 'start_shoot' });
  step(jrVg, { action: 'upload_raw_to_sr_pm' });
  assert.equal(wf.stage, 'raw_footage_review');
  assert.equal(wf.currentOwnerRole, 'sr_pm');

  step(srPm, { action: 'assign_creative_lead', creativeLead: 'sr_ve', creativeJunior: 'jr_ve' });
  step(srVe, { action: 'submit_creative_draft' });
  step(jrPm, { action: 'first_review_approve' });
  step(srPm, { action: 'second_review_approve' });
  assert.equal(wf.stage, 'client_review');

  // Client NOT approved -> MUST go to Sr. PM!
  step(client, { action: 'client_reject', comment: 'Swap intro clip' });
  assert.equal(wf.stage, 'raw_footage_review');
  assert.equal(wf.currentOwnerRole, 'sr_pm');
  assert.equal(wf.clientApproved, false);

  // Back through Sr. PM -> Creative -> 1st QA -> 2nd QA -> Client YES
  step(srPm, { action: 'assign_creative_lead', creativeLead: 'sr_ve', creativeJunior: 'jr_ve' });
  step(srVe, { action: 'submit_creative_draft' });
  step(jrPm, { action: 'first_review_approve' });
  step(srPm, { action: 'second_review_approve' });
  step(client, { action: 'client_approve' });

  // Publish must stay HARD LOCKED until Sr. PM -> Sr. DMM -> Jr. DMM handoffs complete
  assert.equal(canPublishItem(wf), false);
  assert.equal(wf.stage, 'post_client_pm_handoff');
  assert.equal(wf.currentOwnerRole, 'sr_pm');

  step(srPm, { action: 'pm_assign_to_sr_dmm' });
  assert.equal(wf.stage, 'post_client_dmm_handoff');
  assert.equal(canPublishItem(wf), false);

  step(srDmm, { action: 'dmm_assign_to_jr_dmm' });
  assert.equal(wf.stage, 'ready_to_publish');
  assert.equal(canPublishItem(wf), true);

  step(jrDmm, { action: 'publish_content', publishedUrl: 'https://instagram.com/reel/ok' });
  step(jrDmm, { action: 'generate_report' });
  assert.equal(wf.stage, 'reported');
});
