import { describe, expect, it } from 'vitest';
import { buildPlanExportSnapshot, type PlanExportStateInput } from './planExportSnapshot';
import { verificationReportFor, verificationSummary } from './verificationWarnings';

function makeBaseState(overrides: Partial<PlanExportStateInput> = {}): PlanExportStateInput {
  return {
    nodes: [],
    edges: [],
    waterNodes: [],
    waterEdges: [],
    viewMode: 'electric',
    season: 'summer',
    lockedMutationErrors: [],
    waterWarning: null,
    ...overrides,
  };
}

describe('buildPlanExportSnapshot', () => {
  it('handles an empty plan consistently', () => {
    const snapshot = buildPlanExportSnapshot(makeBaseState(), null);

    expect(snapshot.empty).toBe(true);
    expect(snapshot.componentCount).toBe(0);
    expect(snapshot.projectEmpty).toBe(true);
    expect(snapshot.projectComponentCount).toBe(0);
    expect(snapshot.summary).toBeNull();
    expect(snapshot.viewMode).toBe('electric');
    expect(snapshot.hasCriticalFindings).toBe(false);
    expect(snapshot.planFingerprint).toBe('kein-planstand');
    expect(snapshot.bom.counts).toEqual({});
    expect(snapshot.warnings).toEqual([]);
  });

  it('computes BOM, metrics, verification summary, release assessment, and critical findings for a populated plan', () => {
    const state = makeBaseState({
      nodes: [
        {
          id: 'bat',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Batterie', capacity: 200 },
        },
        {
          id: 'inv',
          type: 'inverter',
          position: { x: 200, y: 0 },
          data: { label: 'Wechselrichter', watts: 2000 },
        },
      ],
      edges: [
        {
          id: 'e-crit',
          source: 'bat',
          target: 'inv',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 2, crossSection: 1.5 },
        },
      ],
    });

    const snapshot = buildPlanExportSnapshot(state, null);

    expect(snapshot.empty).toBe(false);
    expect(snapshot.componentCount).toBe(2);
    expect(snapshot.summary).not.toBeNull();
    expect(snapshot.planFingerprint).toBe(snapshot.assessment.planFingerprintHash);
    expect(snapshot.planFingerprint).not.toBe('kein-planstand');
    expect(snapshot.assessment.canExportDocument).toBe(false);
    expect(snapshot.hasCriticalFindings).toBe(true);
    expect(snapshot.warnings.length).toBeGreaterThan(0);
    expect(snapshot.bom.counts).toMatchObject({ battery: 1, inverter: 1 });
    expect(snapshot.metrics.batteryCapacityAh).toBe(200);
  });

  it('reuses sharedValidation domainWarnings when in electric mode and fingerprint matches', () => {
    const state = makeBaseState({
      nodes: [
        {
          id: 'bat',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Batterie', capacity: 100 },
        },
      ],
    });
    const summary = verificationSummary(verificationReportFor(state.nodes, state.edges));
    const sharedWarning = {
      id: 'shared-custom',
      category: 'safety' as const,
      type: 'warning' as const,
      severity: 'warning' as const,
      message: 'Gemeinsame Warnung aus Provider',
    };

    const snapshot = buildPlanExportSnapshot(state, {
      verificationSummary: summary,
      domainWarnings: [sharedWarning],
    });

    expect(snapshot.warnings).toEqual([{ severity: 'warning', message: 'Gemeinsame Warnung aus Provider' }]);
  });

  it('falls back to buildDomainWarnings when shared fingerprint mismatches or viewMode is water', () => {
    const state = makeBaseState({
      viewMode: 'water',
      nodes: [
        {
          id: 'bat',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Batterie', capacity: 100 },
        },
      ],
    });
    const summary = verificationSummary(verificationReportFor(state.nodes, state.edges));
    const sharedWarning = {
      id: 'shared-stale',
      category: 'safety' as const,
      type: 'critical' as const,
      severity: 'critical' as const,
      message: 'Veraltete Warnung',
    };

    const waterSnapshot = buildPlanExportSnapshot(
      { ...state, waterWarning: 'Pumpe direkt an Spüle angeschlossen.' },
      {
        verificationSummary: summary,
        domainWarnings: [sharedWarning],
      }
    );
    expect(waterSnapshot.viewMode).toBe('water');
    expect(waterSnapshot.hasCriticalFindings).toBe(false);
    expect(waterSnapshot.warnings.map((w) => w.message)).not.toContain('Veraltete Warnung');
    expect(waterSnapshot.warnings).toHaveLength(1);
    expect(waterSnapshot.warnings[0]?.message).toContain('Pumpe direkt an Spüle angeschlossen.');

    const staleElectricSnapshot = buildPlanExportSnapshot(
      { ...state, viewMode: 'electric' },
      {
        verificationSummary: { ...summary, planFingerprintHash: 'other-hash' },
        domainWarnings: [sharedWarning],
      }
    );
    expect(staleElectricSnapshot.warnings.map((w) => w.message)).not.toContain('Veraltete Warnung');
  });

  it('scopes water mode strictly to waterNodes/waterEdges and never blocks on electrical verification', () => {
    const state = makeBaseState({
      viewMode: 'water',
      nodes: [
        { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie', capacity: 200 } },
        {
          id: 'inv',
          type: 'inverter',
          position: { x: 200, y: 0 },
          data: { label: 'Wechselrichter', watts: 2000 },
        },
      ],
      edges: [
        {
          id: 'e-crit',
          source: 'bat',
          target: 'inv',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 2, crossSection: 1.5 },
        },
      ],
      waterNodes: [
        { id: 'tank-1', type: 'freshTank', position: { x: 0, y: 0 }, data: { label: 'Frischwassertank' } },
      ],
      waterEdges: [],
    });

    const snapshot = buildPlanExportSnapshot(state, null);

    expect(snapshot.viewMode).toBe('water');
    expect(snapshot.componentCount).toBe(1);
    expect(snapshot.empty).toBe(false);
    expect(snapshot.summary).toBeNull();
    expect(snapshot.assessment.status).toBe('entwurf');
    expect(snapshot.assessment.canExportDocument).toBe(true);
    expect(snapshot.assessment.blockers).toEqual([]);
    expect(snapshot.hasCriticalFindings).toBe(false);
    expect(snapshot.bom.counts).toEqual({ freshTank: 1 });
    expect(snapshot.bom.cableLengths).toEqual({});
  });

  it('scopes electric mode strictly to electrical nodes/edges and omits water nodes', () => {
    const state = makeBaseState({
      viewMode: 'electric',
      nodes: [{ id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } }],
      waterNodes: [
        { id: 'tank-1', type: 'freshTank', position: { x: 0, y: 0 }, data: { label: 'Frischwassertank' } },
      ],
    });

    const snapshot = buildPlanExportSnapshot(state, null);

    expect(snapshot.viewMode).toBe('electric');
    expect(snapshot.componentCount).toBe(1);
    expect(snapshot.projectComponentCount).toBe(2);
    expect(snapshot.projectEmpty).toBe(false);
    expect(snapshot.bom.counts).toEqual({ battery: 1 });
  });

  it('tracks projectComponentCount and projectEmpty independently when only the inactive domain is populated', () => {
    const electricInWaterView = buildPlanExportSnapshot(
      makeBaseState({
        viewMode: 'water',
        nodes: [
          {
            id: 'bat',
            type: 'battery',
            position: { x: 0, y: 0 },
            data: { label: 'Batterie', capacity: 200 },
          },
        ],
        waterNodes: [],
      }),
      null
    );

    expect(electricInWaterView.viewMode).toBe('water');
    expect(electricInWaterView.componentCount).toBe(0);
    expect(electricInWaterView.empty).toBe(true);
    expect(electricInWaterView.projectComponentCount).toBe(1);
    expect(electricInWaterView.projectEmpty).toBe(false);

    const waterInElectricView = buildPlanExportSnapshot(
      makeBaseState({
        viewMode: 'electric',
        nodes: [],
        waterNodes: [
          { id: 'tank-1', type: 'freshTank', position: { x: 0, y: 0 }, data: { label: 'Frischwassertank' } },
          { id: 'pump-1', type: 'waterPump', position: { x: 160, y: 0 }, data: { label: 'Druckpumpe' } },
        ],
      }),
      null
    );

    expect(waterInElectricView.viewMode).toBe('electric');
    expect(waterInElectricView.componentCount).toBe(0);
    expect(waterInElectricView.empty).toBe(true);
    expect(waterInElectricView.projectComponentCount).toBe(2);
    expect(waterInElectricView.projectEmpty).toBe(false);
  });

  it('evaluates forum metrics with active energyBalanceRegionId and energyBalanceMonth', () => {
    const heaterNodes = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie', capacity: 200 } },
      {
        id: 'heat',
        type: 'consumer',
        position: { x: 200, y: 0 },
        data: { label: 'Standheizung 2 kW', watts: 40, hours: 5 },
      },
    ];

    const summerJune = buildPlanExportSnapshot(
      makeBaseState({
        season: 'summer',
        energyBalanceRegionId: 'southern_europe',
        energyBalanceMonth: 3,
        nodes: heaterNodes,
      }),
      null
    );
    const summerPinnedJan = buildPlanExportSnapshot(
      makeBaseState({
        season: 'summer',
        energyBalanceRegionId: 'scandinavia',
        energyBalanceMonth: 1,
        nodes: heaterNodes,
      }),
      null
    );

    expect(summerJune.metrics.regionId).toBe('southern_europe');
    expect(summerJune.metrics.month).toBe(3);
    expect(summerJune.metrics.regionLabel).toBe('Südeuropa');
    expect(summerJune.metrics.monthLabel).toBe('März');

    expect(summerPinnedJan.metrics.regionId).toBe('scandinavia');
    expect(summerPinnedJan.metrics.month).toBe(1);
    expect(summerPinnedJan.metrics.regionLabel).toBe('Skandinavien');
    expect(summerPinnedJan.metrics.monthLabel).toBe('Januar');
    // Januar aktiviert den 2×-Heizfaktor auch wenn season noch auf summer steht.
    expect(summerPinnedJan.metrics.dailyConsumptionWh).toBeGreaterThan(
      summerJune.metrics.dailyConsumptionWh ?? 0
    );
  });
});
