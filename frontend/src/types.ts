export * from '../../shared/types';

export const STAGE_LABELS: Record<string, string> = {
  strategy: '1. Content Strategy',
  scripting: '2. Scripts & Sub-Content',
  pm_requirements: '3. Production Req.',
  production_coord: '4. Production Coord.',
  shooting: '5. Shoot & Raw Footage',
  raw_footage_review: '6. Raw Footage → Sr. PM',
  creative_production: '7. Edit / Design (Sr.→Jr.)',
  first_review: '8. 1st Review (Jr. PM)',
  second_review: '9. 2nd Review (Sr. PM)',
  client_review: '10. Client Approval',
  post_client_pm_handoff: '11. Sr. PM Post-Client',
  post_client_dmm_handoff: '12. Sr. DMM Final Check',
  ready_to_publish: '13. Ready to Publish',
  published: '14. Published & Logged',
  reported: '15. Performance Report',
};

export const STAGE_ORDER = [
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
] as const;
