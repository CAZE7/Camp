import type { CustomHardwarePreset } from '../../../lib/domain/customPresets';
import type { PlannerState } from '../../../store/slices/types';
import type { PlannerValidationState } from '../hooks/usePlannerValidation';
import {
  buildBom,
  computeForumMetrics,
  type BomData,
  type ForumMarkdownMetrics,
  type ForumMarkdownWarning,
} from './bom';
import { buildDomainWarnings } from './domainWarnings';
import { assessRelease, type ReleaseAssessment } from './releaseStatus';
import {
  verificationReportFor,
  verificationSummary,
  verificationWarnings,
  type VerificationSummary,
} from './verificationWarnings';

export type PlanExportStateInput = Pick<
  PlannerState,
  | 'nodes'
  | 'edges'
  | 'waterNodes'
  | 'waterEdges'
  | 'viewMode'
  | 'season'
  | 'lockedMutationErrors'
  | 'waterWarning'
>;

export type SharedValidationInput = Pick<
  PlannerValidationState,
  'verificationSummary' | 'domainWarnings'
> | null;

export interface PlanExportSnapshot {
  bom: BomData;
  metrics: ForumMarkdownMetrics;
  summary: VerificationSummary | null;
  assessment: ReleaseAssessment;
  warnings: ForumMarkdownWarning[];
  componentCount: number;
  empty: boolean;
  viewMode: 'electric' | 'water';
  planFingerprint: string;
  hasCriticalFindings: boolean;
}

/** Pure snapshot builder shared by `BOMModal` and `SharePlanModal`. */
export function buildPlanExportSnapshot(
  state: PlanExportStateInput,
  sharedValidation: SharedValidationInput = null,
  customPresets?: readonly CustomHardwarePreset[]
): PlanExportSnapshot {
  const { nodes, edges, waterNodes, waterEdges, lockedMutationErrors, waterWarning, season } = state;
  const bom = buildBom({ nodes, edges, waterNodes, waterEdges, customPresets });
  const report = verificationReportFor(nodes, edges);
  const rawSummary = verificationSummary(report);
  const componentCount = nodes.length + waterNodes.length;
  const empty = componentCount === 0;
  const viewMode: 'electric' | 'water' = state.viewMode === 'water' ? 'water' : 'electric';
  const unifiedFindings =
    viewMode === 'electric' &&
    sharedValidation !== null &&
    sharedValidation.verificationSummary.planFingerprintHash === rawSummary.planFingerprintHash
      ? sharedValidation.domainWarnings
      : buildDomainWarnings({
          viewMode,
          nodes,
          edges,
          waterNodes,
          waterEdges,
          liveWarnings: viewMode === 'electric' ? verificationWarnings(report) : [],
          lockedMutationErrors: viewMode === 'electric' ? lockedMutationErrors : [],
          waterWarning,
        });
  const summary = componentCount > 0 ? rawSummary : null;
  const assessment = assessRelease(summary, componentCount, unifiedFindings);
  return {
    bom,
    metrics: computeForumMetrics(nodes, season),
    summary,
    assessment,
    warnings: unifiedFindings.map(({ severity, message }) => ({ severity, message })),
    componentCount,
    empty,
    viewMode,
    planFingerprint: assessment.planFingerprintHash ?? 'kein-planstand',
    hasCriticalFindings: viewMode === 'electric' && !assessment.canExportDocument && !empty,
  };
}
