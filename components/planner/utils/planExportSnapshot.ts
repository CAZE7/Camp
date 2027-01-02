import type { CustomHardwarePreset } from '../../../lib/domain/customPresets';
import type { RouteLengthPxByEdgeId } from '../../../lib/verify/graph';
import { WATER_VERIFICATION_SCOPE_SHORT } from '../../../lib/water/verificationScope';
import type { PlannerState } from '../../../store/slices/types';
import { getSettledCableRouteLengths } from '../../edges/utils/cableRouteStore';
import type { ValidationWarning } from '../hooks/useLiveValidation';
import type { PlannerValidationState } from '../hooks/usePlannerValidation';
import {
  buildBom,
  computeForumMetrics,
  type BomData,
  type ForumMarkdownMetrics,
  type ForumMarkdownWarning,
} from './bom';
import { buildDomainWarnings } from './domainWarnings';
import {
  assessRelease,
  DOCUMENT_STATUS_LABEL,
  isBlockingFinding,
  type ReleaseAssessment,
} from './releaseStatus';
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
> &
  Partial<Pick<PlannerState, 'energyBalanceRegionId' | 'energyBalanceMonth'>>;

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
  projectComponentCount: number;
  projectEmpty: boolean;
  viewMode: 'electric' | 'water';
  planFingerprint: string;
  hasCriticalFindings: boolean;
}

function buildWaterDraftAssessment(
  componentCount: number,
  warnings: readonly ValidationWarning[]
): ReleaseAssessment {
  let critical = 0;
  let warning = 0;
  let info = 0;
  for (const item of warnings) {
    if (item.type === 'critical') critical += 1;
    else if (item.type === 'warning') warning += 1;
    else info += 1;
  }
  const total = critical + warning + info;
  const empty = componentCount === 0;
  const criticalMessages = Array.from(
    new Set(warnings.filter(isBlockingFinding).map((item) => item.message))
  );
  const explanation = empty
    ? 'Der Wasserplan ist leer. Es gibt nichts zu dokumentieren.'
    : criticalMessages.length > 0
      ? `${criticalMessages.length} ${criticalMessages.length === 1 ? 'kritischer Befund' : 'kritische Befunde'} im Wasserplan — bitte vor der Umsetzung prüfen. ${WATER_VERIFICATION_SCOPE_SHORT}`
      : WATER_VERIFICATION_SCOPE_SHORT;
  return {
    status: 'entwurf',
    label: DOCUMENT_STATUS_LABEL.entwurf,
    explanation,
    blockers: empty ? [] : criticalMessages,
    openPoints: total,
    counts: { critical, warning, info, total },
    canExportDocument: !empty,
    planFingerprintHash: null,
  };
}

/** Pure snapshot builder shared by `BOMModal` and `SharePlanModal`. */
export function buildPlanExportSnapshot(
  state: PlanExportStateInput,
  sharedValidation: SharedValidationInput = null,
  customPresets?: readonly CustomHardwarePreset[],
  routeLengthPxByEdgeId: RouteLengthPxByEdgeId = getSettledCableRouteLengths()
): PlanExportSnapshot {
  const {
    nodes,
    edges,
    waterNodes,
    waterEdges,
    lockedMutationErrors,
    waterWarning,
    season,
    energyBalanceRegionId,
    energyBalanceMonth,
  } = state;
  const solarScenario = {
    regionId: energyBalanceRegionId,
    month: energyBalanceMonth,
  };
  const viewMode: 'electric' | 'water' = state.viewMode === 'water' ? 'water' : 'electric';
  const projectComponentCount = nodes.length + waterNodes.length;
  const projectEmpty = projectComponentCount === 0;

  if (viewMode === 'water') {
    const bom = buildBom({ nodes: [], edges: [], waterNodes, waterEdges, customPresets });
    const componentCount = waterNodes.length;
    const empty = componentCount === 0;
    const unifiedFindings = buildDomainWarnings({
      viewMode: 'water',
      nodes: [],
      edges: [],
      waterNodes,
      waterEdges,
      liveWarnings: [],
      lockedMutationErrors: [],
      waterWarning,
    });
    const assessment = buildWaterDraftAssessment(componentCount, unifiedFindings);
    return {
      bom,
      metrics: computeForumMetrics([], season, solarScenario),
      summary: null,
      assessment,
      warnings: unifiedFindings.map(({ severity, message }) => ({ severity, message })),
      componentCount,
      empty,
      projectComponentCount,
      projectEmpty,
      viewMode,
      planFingerprint: 'kein-planstand',
      hasCriticalFindings: !empty && assessment.blockers.length > 0,
    };
  }

  const bom = buildBom({ nodes, edges, waterNodes: [], waterEdges: [], customPresets });
  const report = verificationReportFor(nodes, edges, routeLengthPxByEdgeId);
  const rawSummary = verificationSummary(report);
  const componentCount = nodes.length;
  const empty = componentCount === 0;
  const unifiedFindings =
    sharedValidation !== null &&
    sharedValidation.verificationSummary.planFingerprintHash === rawSummary.planFingerprintHash
      ? sharedValidation.domainWarnings
      : buildDomainWarnings({
          viewMode,
          nodes,
          edges,
          waterNodes: [],
          waterEdges: [],
          liveWarnings: verificationWarnings(report),
          lockedMutationErrors,
          waterWarning: null,
        });
  const summary = componentCount > 0 ? rawSummary : null;
  const assessment = assessRelease(summary, componentCount, unifiedFindings);
  return {
    bom,
    metrics: computeForumMetrics(nodes, season, solarScenario),
    summary,
    assessment,
    warnings: unifiedFindings.map(({ severity, message }) => ({ severity, message })),
    componentCount,
    empty,
    projectComponentCount,
    projectEmpty,
    viewMode,
    planFingerprint: assessment.planFingerprintHash ?? 'kein-planstand',
    hasCriticalFindings: !assessment.canExportDocument && !empty,
  };
}
