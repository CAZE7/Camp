import type { NodeRcdBadgeStatus } from '../../lib/acProtection';

const RCD_BADGE_TONE_CLASS: Record<NodeRcdBadgeStatus, string> = {
  ok: 'border-border bg-secondary text-success',
  unverified: 'border-warn-warning-border bg-warn-warning-bg text-warn-warning',
  invalid: 'border-warn-critical-border bg-warn-critical-bg text-warn-critical',
  missing: 'border-warn-critical-border bg-warn-critical-bg text-warn-critical',
};

export function rcdBadgeToneClass(status: NodeRcdBadgeStatus): string {
  return RCD_BADGE_TONE_CLASS[status];
}
