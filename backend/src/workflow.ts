import { Role, UserProfile, WorkflowItem, WorkflowStage } from '../../shared/types.js';

export const WORKFLOW_STAGE_LABELS: Record<WorkflowStage, string> = {
  strategy: '1. Content Strategy',
  scripting: '2. Scripts & Sub-Content',
  pm_requirements: '3. Production Requirements',
  production_coord: '4. Production Coordination',
  shooting: '5. Shoot & Raw Footage',
  raw_footage_review: '6. Raw Footage → Sr. PM',
  creative_production: '7. Edit / Design (Sr.→Jr.)',
  first_review: '8. 1st-Level Review (Jr. PM)',
  second_review: '9. 2nd-Level Review (Sr. PM)',
  client_review: '10. Client Approval',
  post_client_pm_handoff: '11. Post-Client Sr. PM Handoff',
  post_client_dmm_handoff: '12. Sr. DMM Final Check',
  ready_to_publish: '13. Ready to Publish (Jr. DMM)',
  published: '14. Published & Logged',
  reported: '15. Performance Report (END)',
};

export const WORKFLOW_STAGE_ORDER: WorkflowStage[] = [
  'strategy',
  'scripting',
  'pm_requirements',
  'production_coord',
  'shooting',
  'raw_footage_review',
  'creative_production',
  'first_review',
  'second_review',
  'client_review',
  'post_client_pm_handoff',
  'post_client_dmm_handoff',
  'ready_to_publish',
  'published',
  'reported',
];

export type WorkflowActionType =
  | 'assign_strategy_to_jr_dmm'
  | 'submit_script'
  | 'approve_requirements'
  | 'start_shoot'
  | 'upload_raw_to_sr_pm'
  | 'assign_creative_lead'
  | 'submit_creative_draft'
  | 'first_review_approve'
  | 'first_review_reject'
  | 'second_review_approve'
  | 'second_review_reject'
  | 'client_approve'
  | 'client_reject'
  | 'pm_assign_to_sr_dmm'
  | 'dmm_assign_to_jr_dmm'
  | 'publish_content'
  | 'generate_report'
  | 'employee_submit_to_pm'
  | 'employee_self_approve';

export interface WorkflowActionInput {
  action: WorkflowActionType;
  comment?: string;
  scriptText?: string;
  assigneeUid?: string | null;
  assigneeName?: string | null;
  assigneeRole?: Role | null;
  creativeLead?: 'sr_ve' | 'sr_gd';
  creativeJunior?: 'jr_ve' | 'jr_gd' | null;
  publishedUrl?: string;
  metrics?: { reach: number; likes: number; leads: number; conversions: number };
}

function addEvent(
  item: WorkflowItem,
  actor: UserProfile,
  action: string,
  decision?: 'YES' | 'NO',
  comment?: string
) {
  item.history.push({
    id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    stage: item.stage,
    action,
    actorUid: actor.uid,
    actorRole: actor.role,
    decision,
    comment,
    timestamp: new Date().toISOString(),
  });
}

export function canPublishItem(item: WorkflowItem): boolean {
  return (
    item.stage === 'ready_to_publish' &&
    item.internalApproved &&
    item.clientApproved &&
    item.pmPostClientAssigned &&
    item.dmmPostClientAssigned
  );
}

/**
 * Pure state machine implementing Diagram 5 EXACTLY:
 * - Sr. DMM -> Jr. DMM -> Sr. PM -> Jr. PM -> Sr./Jr. Videographer
 * - Raw Footage -> Sr. PM -> Sr. Video Editor / Sr. Graphic Designer (Sr.->Jr.)
 * - 1st-Level Review (Jr. PM): NO -> creative_production (revisionCount++), YES -> second_review
 * - 2nd-Level Review (Sr. PM): NO -> creative_production (revisionCount++), YES -> client_review
 * - Client Approval:
 *     NO  -> raw_footage_review (Sr. PM receives client revision & reassigns to Sr. VE/GD!)
 *     YES -> post_client_pm_handoff (Sr. PM assigns task to Sr. DMM)
 * - Sr. PM assigns -> post_client_dmm_handoff (Sr. DMM final check & assigns to Jr. DMM)
 * - Sr. DMM assigns -> ready_to_publish (Jr. DMM publishes ONLY when hard lock unlocks)
 * - Published -> Update Publishing Log -> Generate Performance Report (END)
 */
export function applyWorkflowAction(
  original: WorkflowItem,
  actor: UserProfile,
  input: WorkflowActionInput
): { ok: boolean; item?: WorkflowItem; error?: string } {
  const isAdmin = actor.role === 'admin';
  const item: WorkflowItem = structuredClone(original);
  const now = new Date().toISOString();
  const comment = input.comment?.trim() || undefined;

  const deny = (msg: string) => ({ ok: false, error: msg });
  const roleIs = (...roles: Role[]) => isAdmin || roles.includes(actor.role);

  switch (input.action) {
    case 'assign_strategy_to_jr_dmm':
      if (item.stage !== 'strategy') return deny('Item is not in Content Strategy stage.');
      if (!roleIs('sr_dmm')) return deny('Only Sr. DMM or Admin can assign strategy to Jr. DMM.');
      item.stage = 'scripting';
      item.assignedJuniorUid = input.assigneeUid || null;
      item.assignedJuniorName = input.assigneeName || null;
      item.currentOwnerRole = input.assigneeRole || 'jr_dmm';
      addEvent(
        item,
        actor,
        input.assigneeName
          ? `Strategy approved & task assigned to ${input.assigneeName}`
          : 'Strategy approved & task assigned to Jr. DMM',
        'YES',
        comment
      );
      break;

    case 'submit_script':
      if (item.stage !== 'scripting') return deny('Item is not in Scripting stage.');
      if (!roleIs('jr_dmm', 'sr_dmm') && item.assignedJuniorUid !== actor.uid) {
        return deny('Only the assigned Jr. / Jr. DMM / Sr. DMM can submit scripts.');
      }
      if (input.scriptText) item.scriptText = input.scriptText;
      item.stage = 'pm_requirements';
      item.currentOwnerRole = 'sr_pm';
      item.assignedJuniorUid = null;
      item.assignedJuniorName = null;
      addEvent(item, actor, 'Scripts & sub-content submitted to Sr. PM', 'YES', comment);
      break;

    case 'approve_requirements':
      if (item.stage !== 'pm_requirements') return deny('Item is not in Production Requirements stage.');
      if (!roleIs('sr_pm')) return deny('Only Sr. PM or Admin can review production requirements.');
      item.stage = 'production_coord';
      item.currentOwnerRole = 'jr_pm';
      item.assignedJuniorUid = null;
      item.assignedJuniorName = null;
      addEvent(item, actor, 'Production requirements reviewed & sent to Jr. PM', 'YES', comment);
      break;

    case 'start_shoot':
      if (item.stage !== 'production_coord') return deny('Item is not in Production Coordination stage.');
      if (!roleIs('jr_pm', 'sr_pm')) return deny('Only Jr. PM or Sr. PM can dispatch shoot.');
      item.stage = 'shooting';
      item.currentOwnerRole = 'sr_vg';
      item.assignedJuniorUid = null;
      item.assignedJuniorName = null;
      addEvent(item, actor, 'Production coordinated & assigned to Sr./Jr. Videographer', 'YES', comment);
      break;

    case 'upload_raw_to_sr_pm':
      if (item.stage !== 'shooting') return deny('Item is not in Shooting stage.');
      if (!roleIs('sr_vg', 'jr_vg', 'sr_pm')) return deny('Only Sr./Jr. Videographer can upload raw footage.');
      item.rawFootageBy = actor.uid;
      item.stage = 'raw_footage_review';
      item.currentOwnerRole = 'sr_pm';
      item.assignedJuniorUid = null;
      item.assignedJuniorName = null;
      addEvent(item, actor, 'Raw footage uploaded & sent to Sr. Project Manager', 'YES', comment);
      break;

    case 'assign_creative_lead':
      if (item.stage !== 'raw_footage_review') return deny('Item is not awaiting Sr. PM footage/revision routing.');
      if (!roleIs('sr_pm')) return deny('Only Sr. PM or Admin can assign to Sr. Video Editor / Sr. Graphic Designer.');
      item.assignedCreativeLead = input.creativeLead || item.assignedCreativeLead || 'sr_ve';
      item.assignedCreativeJunior = input.creativeJunior ?? item.assignedCreativeJunior ?? null;
      item.assignedJuniorUid = null;
      item.assignedJuniorName = null;
      item.stage = 'creative_production';
      item.currentOwnerRole = item.assignedCreativeLead;
      addEvent(
        item,
        actor,
        `Sr. PM assigned to ${item.assignedCreativeLead === 'sr_ve' ? 'Sr. Video Editor' : 'Sr. Graphic Designer'}${item.assignedCreativeJunior ? ` (delegated to ${item.assignedCreativeJunior === 'jr_ve' ? 'Jr. VE' : 'Jr. GD'})` : ''}`,
        'YES',
        comment
      );
      break;

    case 'submit_creative_draft':
      if (item.stage !== 'creative_production') return deny('Item is not in Creative Production stage.');
      if (!roleIs('sr_ve', 'jr_ve', 'sr_gd', 'jr_gd', 'sr_pm')) {
        return deny('Only Creative Production team can submit drafts.');
      }
      item.stage = 'first_review';
      item.currentOwnerRole = 'jr_pm';
      item.assignedJuniorUid = null;
      item.assignedJuniorName = null;
      addEvent(item, actor, 'Creative draft submitted for 1st-Level Review (Jr. PM)', 'YES', comment);
      break;

    case 'first_review_approve':
      if (item.stage !== 'first_review') return deny('Item is not in 1st-Level Review.');
      if (!roleIs('jr_pm', 'sr_pm')) return deny('Only Jr. PM or Sr. PM can perform 1st-Level Review.');
      item.stage = 'second_review';
      item.currentOwnerRole = 'sr_pm';
      item.assignedJuniorUid = null;
      item.assignedJuniorName = null;
      addEvent(item, actor, '1st-Level Review Approved → sent to Sr. PM', 'YES', comment);
      break;

    case 'first_review_reject':
      if (item.stage !== 'first_review') return deny('Item is not in 1st-Level Review.');
      if (!roleIs('jr_pm', 'sr_pm')) return deny('Only Jr. PM or Sr. PM can request 1st-Level revision.');
      if (!comment) return deny('Revision comment is required when rejecting.');
      item.revisionCount += 1;
      item.internalApproved = false;
      item.stage = 'creative_production';
      item.currentOwnerRole = item.assignedCreativeLead || 'sr_ve';
      item.assignedJuniorUid = null;
      item.assignedJuniorName = null;
      addEvent(item, actor, '1st-Level Review Rejected → Revision sent to Creative Team', 'NO', comment);
      break;

    case 'second_review_approve':
      if (item.stage !== 'second_review') return deny('Item is not in 2nd-Level Review.');
      if (!roleIs('sr_pm')) return deny('Only Sr. PM or Admin can perform 2nd-Level Review.');
      item.internalApproved = true;
      item.stage = 'client_review';
      item.currentOwnerRole = 'client';
      item.assignedJuniorUid = null;
      item.assignedJuniorName = null;
      addEvent(item, actor, '2nd-Level Review Approved → sent to Client Portal', 'YES', comment);
      break;

    case 'second_review_reject':
      if (item.stage !== 'second_review') return deny('Item is not in 2nd-Level Review.');
      if (!roleIs('sr_pm')) return deny('Only Sr. PM or Admin can request 2nd-Level revision.');
      if (!comment) return deny('Revision comment is required when rejecting.');
      item.revisionCount += 1;
      item.internalApproved = false;
      item.stage = 'creative_production';
      item.currentOwnerRole = item.assignedCreativeLead || 'sr_ve';
      item.assignedJuniorUid = null;
      item.assignedJuniorName = null;
      addEvent(item, actor, '2nd-Level Review Rejected → Revision sent to Creative Team', 'NO', comment);
      break;

    case 'client_approve':
      if (item.stage !== 'client_review') return deny('Item is not awaiting Client approval.');
      if (!roleIs('client', 'sr_pm')) return deny('Only Client (or Admin/Sr. PM on client behalf) can record approval.');
      if (actor.role === 'client' && item.clientUid !== actor.uid) return deny('You can only approve your own content.');
      item.clientApproved = true;
      item.pmPostClientAssigned = false;
      item.dmmPostClientAssigned = false;
      item.stage = 'post_client_pm_handoff';
      item.currentOwnerRole = 'sr_pm';
      item.assignedJuniorUid = null;
      item.assignedJuniorName = null;
      addEvent(item, actor, 'Client Approved → sent to Sr. Project Manager to assign Sr. DMM', 'YES', comment);
      break;

    case 'client_reject':
      if (item.stage !== 'client_review') return deny('Item is not awaiting Client approval.');
      if (!roleIs('client', 'sr_pm')) return deny('Only Client (or Admin/Sr. PM) can request revisions.');
      if (actor.role === 'client' && item.clientUid !== actor.uid) return deny('You can only review your own content.');
      if (!comment) return deny('Please share feedback notes for client revisions.');
      item.clientApproved = false;
      item.internalApproved = false;
      item.clientFeedback = comment;
      item.revisionCount += 1;
      // Exact Flowchart Rule: Client NOT approved ALSO goes to Sr. Project Manager!
      item.stage = 'raw_footage_review';
      item.currentOwnerRole = 'sr_pm';
      item.assignedJuniorUid = null;
      item.assignedJuniorName = null;
      addEvent(item, actor, 'Client Requested Revisions (NO) → routed to Sr. Project Manager', 'NO', comment);
      break;

    case 'pm_assign_to_sr_dmm':
      if (item.stage !== 'post_client_pm_handoff') return deny('Item is not awaiting post-client Sr. PM handoff.');
      if (!roleIs('sr_pm')) return deny('Only Sr. PM or Admin can assign approved item to Sr. DMM.');
      item.pmPostClientAssigned = true;
      item.assignedJuniorUid = input.assigneeUid || null;
      item.assignedJuniorName = input.assigneeName || null;
      item.stage = 'post_client_dmm_handoff';
      item.currentOwnerRole = input.assigneeRole || 'sr_dmm';
      addEvent(
        item,
        actor,
        input.assigneeName
          ? `Sr. PM reviewed client approval & assigned task to ${input.assigneeName}`
          : 'Sr. PM reviewed client approval & assigned task to Sr. DMM',
        'YES',
        comment
      );
      break;

    case 'dmm_assign_to_jr_dmm':
      if (item.stage !== 'post_client_dmm_handoff') return deny('Item is not awaiting Sr. DMM final handoff.');
      if (!roleIs('sr_dmm')) return deny('Only Sr. DMM or Admin can assign publishing task to Jr. DMM.');
      item.dmmPostClientAssigned = true;
      item.assignedJuniorUid = input.assigneeUid || null;
      item.assignedJuniorName = input.assigneeName || null;
      item.stage = 'ready_to_publish';
      item.currentOwnerRole = input.assigneeRole || 'jr_dmm';
      addEvent(
        item,
        actor,
        input.assigneeName
          ? `Sr. DMM final check passed & assigned publishing task to ${input.assigneeName}`
          : 'Sr. DMM final check passed & assigned publishing task to Jr. DMM',
        'YES',
        comment
      );
      break;

    case 'publish_content':
      if (!canPublishItem(item)) {
        return deny('HARD PUBLISH LOCK: Requires Internal QA + Client Approval + Sr. PM→Sr. DMM→Jr. DMM handoffs.');
      }
      if (!roleIs('jr_dmm', 'sr_dmm') && item.assignedJuniorUid !== actor.uid) {
        return deny('Only the assigned Jr. DMM / Sr. DMM / Admin can publish approved content.');
      }
      if (!input.publishedUrl?.trim()) return deny('Live published URL is required.');
      item.publishedUrl = input.publishedUrl.trim();
      item.stage = 'published';
      item.currentOwnerRole = item.assignedJuniorUid ? item.currentOwnerRole : 'jr_dmm';
      addEvent(item, actor, 'Content published & Publishing Log updated', 'YES', item.publishedUrl);
      break;

    case 'generate_report':
      if (item.stage !== 'published') return deny('Item must be published before generating performance report.');
      if (!roleIs('jr_dmm', 'sr_dmm', 'sr_pm')) return deny('Only Digital Marketing or Sr. PM can generate reports.');
      item.metrics = input.metrics || {
        reach: 12400,
        likes: 980,
        leads: 34,
        conversions: 9,
      };
      item.stage = 'reported';
      item.currentOwnerRole = 'sr_dmm';
      addEvent(item, actor, 'Performance Report generated (Workflow Complete)', 'YES', comment);
      break;

    case 'employee_submit_to_pm':
      if (actor.role === 'client' || actor.role === 'hr_manager') {
        return deny('Only internal production/marketing employees can submit work directly to Project Manager.');
      }
      if (item.stage === 'reported') {
        return deny('This workflow is already completed.');
      }
      if (!['post_client_pm_handoff', 'ready_to_publish', 'published', 'client_review'].includes(item.stage)) {
        item.stage = 'second_review';
      }
      item.currentOwnerRole = 'sr_pm';
      item.assignedJuniorUid = null;
      item.assignedJuniorName = null;
      addEvent(item, actor, 'Direct Submit to Sr. Project Manager (bypassed sequential lock)', undefined, comment);
      break;

    case 'employee_self_approve':
      if (!roleIs('sr_pm', 'jr_pm')) {
        return deny('Only Project Manager (Sr. PM / Jr. PM) or Admin can use Approve → PM.');
      }
      if (item.stage === 'reported') {
        return deny('This workflow is already completed.');
      }
      item.internalApproved = true;
      if (!['post_client_pm_handoff', 'ready_to_publish', 'published', 'client_review'].includes(item.stage)) {
        item.stage = 'second_review';
      }
      item.currentOwnerRole = 'sr_pm';
      item.assignedJuniorUid = null;
      item.assignedJuniorName = null;
      addEvent(item, actor, 'Direct Self-Approve → sent to Sr. Project Manager', 'YES', comment);
      break;

    default:
      return deny(`Unknown workflow action: ${String(input.action)}`);
  }

  item.updatedAt = now;
  return { ok: true, item };
}
