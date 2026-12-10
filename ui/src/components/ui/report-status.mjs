// Presentation only: labels and permissions are owned by ReportDisplay and the
// existing workflow. Tones align report list icons with polish.css badges.
const appearances = Object.freeze({
  DRAFT: Object.freeze({ icon: 'draft', tone: 'neutral' }),
  MANAGER_REVIEW: Object.freeze({ icon: 'clock', tone: 'warning' }),
  REJECTED: Object.freeze({ icon: 'alert', tone: 'danger' }),
  EMPLOYEE_CORRECTION: Object.freeze({ icon: 'alert', tone: 'danger' }),
  FINANCE_REVIEW: Object.freeze({ icon: 'clock', tone: 'info' }),
  FINANCE_CORRECTION: Object.freeze({ icon: 'alert', tone: 'review' }),
  REAPPROVAL_REQUIRED: Object.freeze({ icon: 'clock', tone: 'review' }),
  READY_FOR_ERP: Object.freeze({ icon: 'send', tone: 'success' }),
  ERP_EXPORTED: Object.freeze({ icon: 'send', tone: 'info' }),
  POSTED: Object.freeze({ icon: 'check', tone: 'success' }),
  CLOSED: Object.freeze({ icon: 'check', tone: 'success' }),
});
const fallback = Object.freeze({ icon: 'receipt', tone: 'neutral' });
export function reportStatusAppearance(state) {
  return typeof state === 'string' && Object.hasOwn(appearances, state) ? appearances[state] : fallback;
}
