import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Edge, Node } from '@xyflow/react';
import type { CableEdgeData } from '../edges/CableEdge';
import { HARDWARE_PRESETS, buildHardwarePresetPatch, getHardwarePreset } from '../registry/hardwarePresets';
import { getBaseBatteryVoltage, getSystemVoltage } from '../../lib/vde-standards';
import { TEMPLATE_POWERSTATION_HYBRID, TEMPLATES_DICT, resolvePlannerTemplateId } from './templates';
import { verificationReportFor } from './utils/verificationWarnings';
import { calculateEnergyBalance } from '../../lib/energyBalance';
import { performAutoWiring } from '../../lib/autoWire';
import { autoWireEdgeDiff } from '../../lib/autoWire/reviewDiff';
import { useLiveValidation } from './hooks/useLiveValidation';
import { buildBom, buildCableSchedule } from './utils/bom';

describe('Powerstation composite node — presets, template, safety checks & energy balance', () => {
  it('stellt EcoFlow-, Bluetti- und Jackery-Powerstations sowie Alternator-Charger-Presets bereit', () => {
    const powerstationPresets = HARDWARE_PRESETS.filter((p) => p.type === 'powerstation');
    const manufacturers = new Set(powerstationPresets.map((p) => p.manufacturer));
    expect(manufacturers).toEqual(new Set(['EcoFlow', 'Bluetti', 'Jackery']));
    expect(getHardwarePreset('ecoflow-delta-2-max')?.type).toBe('powerstation');
    expect(getHardwarePreset('bluetti-ac200l')?.type).toBe('powerstation');
    expect(getHardwarePreset('jackery-explorer-2000-plus')?.type).toBe('powerstation');
    expect(getHardwarePreset('ecoflow-alternator-charger-800w')?.type).toBe('dcdcCharger');
    expect(getHardwarePreset('bluetti-charger-1-560w')?.type).toBe('dcdcCharger');
  });

  it('lädt powerstation-hybrid mit 0 Prüffehlern und aktivem NET-003-Hinweis', () => {
    expect(resolvePlannerTemplateId('powerstation-hybrid')).toBe('powerstation-hybrid');
    expect(resolvePlannerTemplateId('powerstation')).toBe('powerstation-hybrid');
    expect(resolvePlannerTemplateId('ecoflow')).toBe('powerstation-hybrid');
    expect(TEMPLATES_DICT['powerstation-hybrid']).toBe(TEMPLATE_POWERSTATION_HYBRID);
    const autoWired = performAutoWiring(
      TEMPLATE_POWERSTATION_HYBRID.nodes,
      TEMPLATE_POWERSTATION_HYBRID.edges
    );
    expect(autoWired).not.toBeNull();
    expect(autoWired!.report.conflicts).toEqual([]);
    const autoWiredSecond = performAutoWiring(autoWired!.nodes, autoWired!.edges);
    expect(autoWiredSecond).not.toBeNull();
    expect(autoWiredSecond!.nodes.map((n) => n.id)).toEqual(autoWired!.nodes.map((n) => n.id));
    expect(autoWiredSecond!.edges).toEqual(autoWired!.edges);

    const autoWiredReport = verificationReportFor(
      autoWired!.nodes as Node[],
      autoWired!.edges as Edge<CableEdgeData>[]
    );
    const autoWiredFailures = autoWiredReport.events.filter((e) => e.kind === 'VIOLATION');
    expect(autoWiredFailures, JSON.stringify(autoWiredFailures, null, 2)).toEqual([]);

    const schedule = buildCableSchedule(
      TEMPLATE_POWERSTATION_HYBRID.nodes,
      TEMPLATE_POWERSTATION_HYBRID.edges
    );
    const terminalWarnings = schedule.filter((row) =>
      row.warningReason?.includes('Anschlussart am Gerät prüfen')
    );
    expect(terminalWarnings).toEqual([]);

    const psPortLabels = new Set<string>();
    for (const row of schedule) {
      if (row.fromNodeId === 'ps-1' && row.fromPolarity) psPortLabels.add(row.fromPolarity);
      if (row.toNodeId === 'ps-1' && row.toPolarity) psPortLabels.add(row.toPolarity);
    }
    expect(psPortLabels).toEqual(
      new Set(['PV+', 'PV-', 'DC-In+', 'DC-In-', 'AC-In', '12V-Out+', '12V-Out-', 'AC-Out'])
    );

    const bom = buildBom({
      nodes: TEMPLATE_POWERSTATION_HYBRID.nodes,
      edges: TEMPLATE_POWERSTATION_HYBRID.edges,
      waterNodes: [],
      waterEdges: [],
    });
    expect((bom.cableLugs ?? []).filter((lug) => lug.kind === 'unknown')).toEqual([]);
    const powerstationBomItem = (bom.componentItems ?? []).find((item) => item.type === 'powerstation');
    expect(powerstationBomItem).toMatchObject({
      label: 'EcoFlow DELTA 2 Max (2048 Wh · 2400 W)',
      manufacturer: 'EcoFlow',
      model: 'DELTA 2 Max (2048 Wh · 2400 W)',
      presetId: 'ecoflow-delta-2-max',
    });
    expect(powerstationBomItem?.customized).toBeUndefined();

    const report = verificationReportFor(
      TEMPLATE_POWERSTATION_HYBRID.nodes,
      TEMPLATE_POWERSTATION_HYBRID.edges
    );
    const failures = report.events.filter((e) => e.kind === 'VIOLATION');
    expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);

    const allChecks = report.passes.flatMap((p) => p.checks);
    const amp008 = allChecks.find((c) => c.ruleId === 'AMP-008-transfer-switch-ampacity');
    const amp009 = allChecks.find((c) => c.ruleId === 'AMP-009-ac-input-limit');
    expect(amp008?.status).toBe('PASS');
    expect(amp008?.evaluatedEntities).toBeGreaterThanOrEqual(1);
    expect(amp009?.status).toBe('PASS');
    expect(amp009?.evaluatedEntities).toBeGreaterThanOrEqual(1);

    const net003 = report.events.filter((e) => e.ruleId === 'NET-003-ac-model-scope');
    expect(net003.length).toBeGreaterThan(0);
    expect(report.events.filter((e) => e.ruleId === 'VDR-002-voltage-drop-path')).toEqual([]);
    expect(report.events.filter((e) => e.ruleId === 'PWR-001-energy-balance')).toEqual([]);
    expect(
      report.events.some(
        (e) =>
          e.ruleId === 'RCD-005-loop-impedance' &&
          e.kind === 'UNVERIFIABLE' &&
          e.message.includes('inverter-limited')
      )
    ).toBe(true);

    const { result } = renderHook(() =>
      useLiveValidation(TEMPLATE_POWERSTATION_HYBRID.nodes, TEMPLATE_POWERSTATION_HYBRID.edges, report)
    );
    const criticals = result.current.filter((w) => w.type === 'critical');
    expect(criticals, JSON.stringify(criticals, null, 2)).toEqual([]);
  });

  it('meldet Kalt-Voc-Überschreitung am PV-Eingang und fehlende maxPvVoltage ehrlich', () => {
    const nodes: Node[] = [
      {
        id: 'solar-1',
        type: 'solar',
        position: { x: 0, y: 0 },
        data: { label: 'Panel 1', watts: 200, vmp: 32, voc: 38, isc: 6.5 },
      },
      {
        id: 'solar-2',
        type: 'solar',
        position: { x: 0, y: 120 },
        data: { label: 'Panel 2', watts: 200, vmp: 32, voc: 38, isc: 6.5 },
      },
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 300, y: 60 },
        data: {
          label: 'EcoFlow DELTA 2 Max',
          capacityWh: 2048,
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          maxPvVoltage: 60,
          maxPvIsc: 15,
          maxDcOutAmps: 30,
          continuousPower: 2400,
          neutralEarthBond: 'never',
        },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-series',
        source: 'solar-1',
        sourceHandle: 'plus',
        target: 'solar-2',
        targetHandle: 'minus',
        type: 'cableEdge',
        data: { length: 1, crossSection: 6, edgeDomain: 'Solar' },
      },
      {
        id: 'e-pv-plus',
        source: 'solar-2',
        sourceHandle: 'plus',
        target: 'ps-1',
        targetHandle: 'pv_plus',
        type: 'cableEdge',
        data: { length: 4, crossSection: 6, fuseSize: 15, fuseType: 'ato', edgeDomain: 'Solar' },
      },
      {
        id: 'e-pv-minus',
        source: 'solar-1',
        sourceHandle: 'minus',
        target: 'ps-1',
        targetHandle: 'pv_minus',
        type: 'cableEdge',
        data: { length: 4, crossSection: 6, edgeDomain: 'Solar' },
      },
    ];

    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    const vocError = result.current.find((w) => w.ruleId === 'ELE-007-voc-window');
    expect(vocError).toBeDefined();
    expect(vocError?.type).toBe('critical');

    // Fehlende maxPvVoltage ⇒ explizite UNKNOWN-Warnung (Regel M)
    const nodesMissingLimit = nodes.map((n) =>
      n.id === 'ps-1' ? { ...n, data: { ...n.data, maxPvVoltage: undefined } } : n
    );
    const { result: missingResult } = renderHook(() => useLiveValidation(nodesMissingLimit, edges));
    expect(missingResult.current.some((w) => w.ruleId === 'ELE-007-voc-window-unknown')).toBe(true);
  });

  it('meldet 12-V-DC-Ausgangsüberlast (> maxDcOutAmps) und fehlende maxDcOutAmps ehrlich', () => {
    const nodes: Node[] = [
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 0, y: 0 },
        data: {
          label: 'EcoFlow DELTA 2',
          capacityWh: 1024,
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          maxPvVoltage: 60,
          maxPvIsc: 15,
          maxDcOutAmps: 10,
          continuousPower: 1800,
          neutralEarthBond: 'never',
        },
      },
      {
        id: 'cons-heavy',
        type: 'consumer',
        position: { x: 300, y: 0 },
        data: { label: 'Diesel-Standheizung Start', watts: 180, hours: 2 }, // 15 A > 10 A
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-dc-plus',
        source: 'ps-1',
        sourceHandle: 'dc_out_plus',
        target: 'cons-heavy',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 2, crossSection: 6, fuseSize: 20, fuseType: 'ato' },
      },
      {
        id: 'e-dc-minus',
        source: 'ps-1',
        sourceHandle: 'dc_out_minus',
        target: 'cons-heavy',
        targetHandle: 'minus',
        type: 'cableEdge',
        data: { length: 2, crossSection: 6 },
      },
    ];

    const reportOverload = verificationReportFor(nodes, edges);
    const engineOverload = reportOverload.events.find((e) => e.ruleId === 'AMP-012-powerstation-dc-out');
    expect(engineOverload).toBeDefined();
    expect(engineOverload?.kind).toBe('VIOLATION');
    expect(engineOverload?.severity).toBe('CRITICAL_SAFETY');
    expect(engineOverload?.allowedLimit).toBe(10);

    const { result } = renderHook(() => useLiveValidation(nodes, edges, reportOverload));
    const dcOverloadWarnings = result.current.filter((w) =>
      w.ruleId?.startsWith('AMP-012-powerstation-dc-out')
    );
    expect(dcOverloadWarnings).toHaveLength(1);
    const dcOverload = dcOverloadWarnings[0];
    expect(dcOverload?.ruleId).toBe('AMP-012-powerstation-dc-out');
    expect(dcOverload?.type).toBe('critical');
    expect(dcOverload?.remedy).toBe(engineOverload?.autoFixRemedy);

    // Fehlende maxDcOutAmps ⇒ explizite UNVERIFIABLE-Warnung aus verifyPlan (Regel M)
    const nodesMissingLimit = nodes.map((n) =>
      n.id === 'ps-1' ? { ...n, data: { ...n.data, maxDcOutAmps: undefined } } : n
    );
    const reportMissing = verificationReportFor(nodesMissingLimit, edges);
    expect(
      reportMissing.events.some(
        (e) => e.ruleId === 'AMP-012-powerstation-dc-out' && e.kind === 'UNVERIFIABLE'
      )
    ).toBe(true);
    const { result: missingResult } = renderHook(() =>
      useLiveValidation(nodesMissingLimit, edges, reportMissing)
    );
    const missingLimitWarnings = missingResult.current.filter((w) =>
      w.ruleId?.startsWith('AMP-012-powerstation-dc-out')
    );
    expect(missingLimitWarnings).toHaveLength(1);
    expect(missingLimitWarnings[0]?.ruleId).toBe('AMP-012-powerstation-dc-out');
    expect(missingLimitWarnings[0]?.unverified).toBe(true);
    expect(missingLimitWarnings[0]?.status).toBe('incomplete');
  });

  it('meldet NET-002 bei ≥ 2 230-V-Verbrauchern im IT-Netz und UNVERIFIABLE bei fehlender Netzform', () => {
    const baseNodes: Node[] = [
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 0, y: 0 },
        data: {
          label: 'EcoFlow DELTA 2 Max',
          capacityWh: 2048,
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          continuousPower: 2400,
          maxPvVoltage: 60,
          maxDcOutAmps: 30,
          neutralEarthBond: 'never',
          hasRcd: false,
        },
      },
      {
        id: 'ac-1',
        type: 'consumer230v',
        position: { x: 300, y: 0 },
        data: { label: 'Kaffeemaschine', watts: 1000, loadClass: 'I', acSourceId: 'ps-1' },
      },
      {
        id: 'ac-2',
        type: 'consumer230v',
        position: { x: 300, y: 120 },
        data: { label: 'Wasserkocher', watts: 1000, loadClass: 'I', acSourceId: 'ps-1' },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-ac-1',
        source: 'ps-1',
        sourceHandle: 'ac_out',
        target: 'ac-1',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: {
          length: 1.5,
          crossSection: 2.5,
          fuseSize: 10,
          edgeDomain: 'AC_230V',
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        },
      },
      {
        id: 'e-ac-2',
        source: 'ps-1',
        sourceHandle: 'ac_out',
        target: 'ac-2',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: {
          length: 1.5,
          crossSection: 2.5,
          fuseSize: 10,
          edgeDomain: 'AC_230V',
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        },
      },
    ];

    const reportIt = verificationReportFor(baseNodes, edges);
    expect(
      reportIt.events.some((e) => e.ruleId === 'NET-002-island-fault-loop' && e.kind === 'VIOLATION')
    ).toBe(true);
    expect(reportIt.events.some((e) => e.ruleId === 'NET-003-ac-model-scope')).toBe(true);

    // Fehlende neutralEarthBond ⇒ UNVERIFIABLE statt stillem OK
    const nodesUnknownBond = baseNodes.map((n) =>
      n.id === 'ps-1' ? { ...n, data: { ...n.data, neutralEarthBond: undefined } } : n
    );
    const reportUnknown = verificationReportFor(nodesUnknownBond, edges);
    expect(
      reportUnknown.events.some(
        (e) =>
          (e.ruleId === 'NET-002-island-fault-loop' || e.ruleId === 'RCD-002-rcd-type') &&
          e.kind === 'UNVERIFIABLE'
      )
    ).toBe(true);
  });

  it('meldet NET-004 bei paralleler Landstrom- und Powerstation-Einspeisung ohne Umschaltung', () => {
    const nodes: Node[] = [
      {
        id: 'shore-1',
        type: 'shorePower',
        position: { x: 0, y: 0 },
        data: { label: 'Landstrom', systemForm: 'TN-S', hasRcd: true, rcdType: 'A', rating: 16 },
      },
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 0, y: 160 },
        data: {
          label: 'EcoFlow DELTA 2 Max',
          capacityWh: 2048,
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          continuousPower: 2400,
          neutralEarthBond: 'never',
        },
      },
      {
        id: 'dist-ac',
        type: 'busbar',
        position: { x: 300, y: 80 },
        data: { label: 'AC-Verteiler', rating: 16 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-shore-dist',
        source: 'shore-1',
        sourceHandle: 'plus',
        target: 'dist-ac',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 2, crossSection: 2.5, fuseSize: 16, edgeDomain: 'AC_230V' },
      },
      {
        id: 'e-ps-dist',
        source: 'ps-1',
        sourceHandle: 'ac_out',
        target: 'dist-ac',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 2, crossSection: 2.5, fuseSize: 10, edgeDomain: 'AC_230V' },
      },
    ];

    const report = verificationReportFor(nodes, edges);
    expect(report.events.some((e) => e.ruleId === 'NET-004-ac-backfeed' && e.kind === 'VIOLATION')).toBe(
      true
    );
  });

  it('berechnet Energiebilanz inkl. Powerstation-Wh, Eigenverbrauch, Solar- und Ladeertrag', () => {
    const balance = calculateEnergyBalance({
      nodes: TEMPLATE_POWERSTATION_HYBRID.nodes,
      edges: TEMPLATE_POWERSTATION_HYBRID.edges,
      systemVoltage: 12,
      scenario: { solarPresetId: 'summer_central_eu', drivingHoursOverride: 2 },
    });
    // 2048 Wh LiFePO4 × 90 % DoD = 1843.2 Wh (~153.6 Ah bei 12 V) nutzbar
    expect(balance.usableCapacityAh * 12).toBeGreaterThan(1800);
    expect(balance.usableCapacityAh * 12).toBeLessThan(1900);
    // Verbrauch beinhaltet 45 W × 10 h (450 Wh) + 1200 W × 0.3 h / 0.88 (~409 Wh) + 25 W idle
    expect(balance.consumption.totalWh).toBeGreaterThan(800);
    expect(balance.consumption.inverterIdleWh).toBeGreaterThan(0);
    expect(balance.recharge.solarWh).toBeGreaterThan(0);
    expect(balance.recharge.b2bDrivingWh).toBeGreaterThan(0);
  });

  it('löst RCD-002-rcd-type bei Typ A/F mit rcdProofNoSmoothDc auf', () => {
    const makeNodes = (rcdProofNoSmoothDc: boolean): Node[] => [
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 0, y: 0 },
        data: {
          label: 'EcoFlow DELTA 2 Max',
          capacityWh: 2048,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          continuousPower: 2400,
          neutralEarthBond: 'dynamic',
          hasRcd: true,
          rcdType: 'A',
          rcdProofNoSmoothDc,
        },
      },
      {
        id: 'cons-1',
        type: 'consumer230v',
        position: { x: 300, y: 0 },
        data: { label: 'Kaffeemaschine', watts: 1200, hours: 0.5, acSourceId: 'ps-1' },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-ac-1',
        source: 'ps-1',
        sourceHandle: 'ac_out',
        target: 'cons-1',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 2, crossSection: 2.5, fuseSize: 16, edgeDomain: 'AC_230V' },
      },
    ];

    const unverified = verificationReportFor(makeNodes(false), edges);
    expect(unverified.events.some((e) => e.ruleId === 'RCD-002-rcd-type' && e.kind === 'UNVERIFIABLE')).toBe(
      true
    );

    const verified = verificationReportFor(makeNodes(true), edges);
    expect(verified.events.some((e) => e.ruleId === 'RCD-002-rcd-type')).toBe(false);
  });

  it('löscht veraltetes chargerEfficiency beim Powerstation-Preset-Wechsel', () => {
    const targetPreset = getHardwarePreset('bluetti-ac200l');
    expect(targetPreset).toBeDefined();
    if (!targetPreset) return;

    const patch = buildHardwarePresetPatch(targetPreset, {
      label: 'EcoFlow DELTA 2 Max',
      presetId: 'ecoflow-delta-2-max',
      chargerEfficiency: 85,
    });
    expect(patch).toHaveProperty('chargerEfficiency', undefined);
  });

  it('nutzt powerstation.nominalVoltage als Systemspannung wenn keine Batterie existiert', () => {
    const ps24: Node = {
      id: 'ps-24',
      type: 'powerstation',
      position: { x: 0, y: 0 },
      data: { label: '24V Powerstation', nominalVoltage: 25.6, chemistry: 'LiFePO4' },
    };
    expect(getBaseBatteryVoltage([ps24])).toBe(25.6);
    expect(getSystemVoltage([ps24])).toBe(25.6);

    // Mit bestehender Batterie bleibt Batterie-Spannung unverändert vorrangig
    const bat12: Node = {
      id: 'bat-1',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { label: 'Aufbaubatterie', nominalVoltage: 12.8, chemistry: 'LiFePO4', role: 'house' },
    };
    expect(getBaseBatteryVoltage([bat12, ps24])).toBe(12.8);
    expect(getSystemVoltage([bat12, ps24])).toBe(12.8);
  });

  it('verdrahtet einen unverdrahteten Powerstation-Plan vollständig, idempotent und ohne VIOLATION', () => {
    const unwiredNodes = TEMPLATE_POWERSTATION_HYBRID.nodes.map((node) => ({
      ...node,
      data: { ...(node.data || {}) },
    }));
    const first = performAutoWiring(unwiredNodes, []);
    expect(first).not.toBeNull();
    const acCoffeeEdge = first!.edges.find(
      (e) => e.source === 'ps-1' && e.target === 'cons-coffee' && e.data?.edgeDomain === 'AC_230V'
    );
    expect(acCoffeeEdge).toBeDefined();
    expect(acCoffeeEdge?.data?.acProtection).toBeUndefined();
    expect(first!.report.conflicts).toHaveLength(1);
    expect(first!.report.conflicts[0]).toMatchObject({
      kind: 'missing-ac-rcd',
      severity: 'warning',
      ruleId: 'AUTO-AC-RCD-001',
      edgeIds: [acCoffeeEdge!.id],
      nodeIds: ['cons-coffee', 'ps-1'],
    });
    expect(first!.report.questions).toHaveLength(1);
    // Kein externes MPPT wird erzeugt
    expect(first!.nodes.some((n) => n.type === 'mpptController')).toBe(false);

    const hasEdge = (
      source: string,
      target: string,
      sourceHandle: string,
      targetHandle: string,
      domain: string
    ) =>
      first!.edges.some(
        (e) =>
          e.source === source &&
          e.target === target &&
          e.sourceHandle === sourceHandle &&
          e.targetHandle === targetHandle &&
          e.data?.edgeDomain === domain
      );

    expect(hasEdge('solar-1', 'ps-1', 'plus', 'pv_plus', 'Solar')).toBe(true);
    expect(hasEdge('solar-1', 'ps-1', 'minus', 'pv_minus', 'Solar')).toBe(true);
    expect(hasEdge('starter-1', 'dcdc-1', 'plus', 'plus', 'DC_12V')).toBe(true);
    expect(hasEdge('starter-1', 'dcdc-1', 'minus', 'minus', 'DC_12V')).toBe(true);
    expect(hasEdge('dcdc-1', 'ps-1', 'plus', 'dc_in_plus', 'DC_12V')).toBe(true);
    expect(hasEdge('dcdc-1', 'ps-1', 'minus', 'dc_in_minus', 'DC_12V')).toBe(true);
    expect(hasEdge('shore-1', 'ps-1', 'plus', 'ac_in', 'AC_230V')).toBe(true);
    expect(hasEdge('ps-1', 'fusebox-1', 'dc_out_plus', 'plus', 'DC_12V')).toBe(true);
    expect(hasEdge('ps-1', 'fusebox-1', 'dc_out_minus', 'minus', 'DC_12V')).toBe(false);
    expect(hasEdge('fusebox-1', 'cons-fridge', 'plus', 'plus', 'DC_12V')).toBe(true);
    expect(hasEdge('fusebox-1', 'cons-fridge', 'minus', 'minus', 'DC_12V')).toBe(false);
    expect(hasEdge('ps-1', 'cons-fridge', 'dc_out_minus', 'minus', 'DC_12V')).toBe(true);
    expect(hasEdge('ps-1', 'cons-coffee', 'ac_out', 'plus', 'AC_230V')).toBe(true);

    // Alle Auto-Kanten tragen lengthIsAssumption und einen Normquerschnitt
    for (const edge of first!.edges) {
      expect(edge.data?.lengthIsAssumption).toBe(true);
      expect(edge.data?.crossSection).toBeGreaterThanOrEqual(1.5);
    }

    // Idempotenz über zweiten Lauf (inkl. stabiler IDs)
    const second = performAutoWiring(first!.nodes, first!.edges);
    expect(second).not.toBeNull();
    expect(second!.nodes).toEqual(first!.nodes);
    expect(second!.edges).toEqual(first!.edges);

    // Nutzer-gemessene Länge (`lengthIsAssumption: false`) bleibt beim erneuten Auto-Wire erhalten
    const withMeasuredLength = first!.edges.map((edge) =>
      edge.source === 'fusebox-1' && edge.target === 'cons-fridge' && edge.sourceHandle === 'plus'
        ? { ...edge, data: { ...edge.data, length: 4.5, lengthIsAssumption: false } }
        : edge
    );
    const afterMeasured = performAutoWiring(first!.nodes, withMeasuredLength);
    expect(afterMeasured).not.toBeNull();
    const measuredEdge = afterMeasured!.edges.find(
      (e) => e.source === 'fusebox-1' && e.target === 'cons-fridge' && e.sourceHandle === 'plus'
    );
    expect(measuredEdge?.data?.length).toBe(4.5);
    expect(measuredEdge?.data?.lengthIsAssumption).toBe(false);

    // Keine DC-/Solar-/Ampacity-/Selektivitäts-VIOLATIONs; RCD-001 bleibt ehrlich aktiv,
    // weil AutoWire weder `hasRcd` noch `acProtection` (FI/LS) still erfindet (AUDIT ELE-004).
    const report = verificationReportFor(first!.nodes as Node[], first!.edges as Edge<CableEdgeData>[]);
    const nonRcdViolations = report.events.filter(
      (e) => e.kind === 'VIOLATION' && e.ruleId !== 'RCD-001-rcd-deviation'
    );
    expect(nonRcdViolations, JSON.stringify(nonRcdViolations, null, 2)).toEqual([]);
  });

  it('verdrahtet 12-V-Verbraucher ohne Sicherungskasten direkt an dc_out_plus/dc_out_minus und setzt hasRcd nicht automatisch', () => {
    const nodes: Node[] = [
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 300, y: 100 },
        data: {
          label: 'EcoFlow DELTA 2 Max',
          capacityWh: 2048,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          maxDcOutAmps: 30,
          continuousPower: 2400,
          neutralEarthBond: 'never',
        },
      },
      {
        id: 'shore-1',
        type: 'shorePower',
        position: { x: 0, y: 100 },
        data: { label: 'CEE Landstrom', rating: 16 },
      },
      {
        id: 'cons-led',
        type: 'consumer',
        position: { x: 600, y: 40 },
        data: { label: 'LED Licht', watts: 24 },
      },
      {
        id: 'cons-ac',
        type: 'consumer230v',
        position: { x: 600, y: 200 },
        data: { label: 'Laptop-Netzteil', watts: 90 },
      },
    ];

    const result = performAutoWiring(nodes, []);
    expect(result).not.toBeNull();
    expect(result!.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'ps-1',
          target: 'cons-led',
          sourceHandle: 'dc_out_plus',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'ps-1',
          target: 'cons-led',
          sourceHandle: 'dc_out_minus',
          targetHandle: 'minus',
        }),
        expect.objectContaining({
          source: 'shore-1',
          target: 'ps-1',
          targetHandle: 'ac_in',
        }),
        expect.objectContaining({
          source: 'ps-1',
          target: 'cons-ac',
          sourceHandle: 'ac_out',
        }),
      ])
    );

    // hasRcd und neutralEarthBond werden niemals still gesetzt oder verändert
    const shoreOut = result!.nodes.find((n) => n.id === 'shore-1');
    const psOut = result!.nodes.find((n) => n.id === 'ps-1');
    expect(shoreOut?.data?.hasRcd).toBeUndefined();
    expect(psOut?.data?.hasRcd).toBeUndefined();
    expect(psOut?.data?.neutralEarthBond).toBe('never');
  });

  it('meldet bei mehreren Powerstations oder mehrdeutiger AC-Quelle Konflikte statt zu raten', () => {
    const multiPsNodes: Node[] = [
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 0, y: 0 },
        data: { label: 'Powerstation A', nominalVoltage: 12.8 },
      },
      {
        id: 'ps-2',
        type: 'powerstation',
        position: { x: 0, y: 200 },
        data: { label: 'Powerstation B', nominalVoltage: 12.8 },
      },
      {
        id: 'cons-1',
        type: 'consumer',
        position: { x: 300, y: 100 },
        data: { label: 'Kühlbox', watts: 45 },
      },
    ];
    const multiPsResult = performAutoWiring(multiPsNodes, []);
    expect(multiPsResult).not.toBeNull();
    expect(multiPsResult!.edges).toEqual([]);
    expect(multiPsResult!.report.conflicts.some((c) => c.ruleId === 'AUTO-PS-001')).toBe(true);
    expect(multiPsResult!.report.questions.length).toBeGreaterThan(0);

    const ambiguousAcNodes: Node[] = [
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 0, y: 0 },
        data: { label: 'Powerstation', nominalVoltage: 12.8, continuousPower: 2000 },
      },
      {
        id: 'inv-1',
        type: 'inverter',
        position: { x: 0, y: 200 },
        data: { label: 'Wechselrichter', continuousPower: 1500 },
      },
      {
        id: 'cons-ac',
        type: 'consumer230v',
        position: { x: 300, y: 100 },
        data: { label: 'Kaffeemaschine', watts: 1000 },
      },
    ];
    const ambiguousAcResult = performAutoWiring(ambiguousAcNodes, []);
    expect(ambiguousAcResult).not.toBeNull();
    expect(ambiguousAcResult!.edges.some((e) => e.target === 'cons-ac')).toBe(false);
    expect(ambiguousAcResult!.report.conflicts.some((c) => c.kind === 'ambiguous-ac-source')).toBe(true);
    expect(ambiguousAcResult!.report.questions.length).toBeGreaterThan(0);
  });

  it('nutzt vorhandene Busbar-Verteilung, legt fehlende Starterbatterie für Booster an und meldet mehrdeutigen Landstrom', () => {
    const nodes: Node[] = [
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 300, y: 120 },
        data: { label: 'Powerstation', nominalVoltage: 12.8, continuousPower: 2000 },
      },
      {
        id: 'dcdc-1',
        type: 'dcdcCharger',
        position: { x: 80, y: 200 },
        data: { label: 'Ladebooster', amps: 30 },
      },
      {
        id: 'shore-1',
        type: 'shorePower',
        position: { x: 80, y: 0 },
        data: { label: 'Landstrom 1', rating: 16 },
      },
      {
        id: 'shore-2',
        type: 'shorePower',
        position: { x: 80, y: 100 },
        data: { label: 'Landstrom 2', rating: 16 },
      },
      {
        id: 'bus-plus',
        type: 'busbar',
        position: { x: 560, y: 60 },
        data: { label: 'Plus-Sammelschiene', role: 'positive', rating: 100 },
      },
      {
        id: 'bus-minus',
        type: 'busbar',
        position: { x: 560, y: 180 },
        data: { label: 'Minus-Sammelschiene', role: 'negative', rating: 100 },
      },
      {
        id: 'fuse-1',
        type: 'fuse',
        position: { x: 760, y: 60 },
        data: { label: '12V Sicherungskasten', rating: 10 },
      },
      {
        id: 'cons-1',
        type: 'consumer',
        position: { x: 960, y: 120 },
        data: { label: 'Kühlbox', watts: 60 },
      },
      {
        id: 'cons-ac-missing',
        type: 'consumer230v',
        position: { x: 960, y: 280 },
        data: { label: 'Steckdose', watts: 500, acSourceId: 'nonexistent-source' },
      },
    ];

    const result = performAutoWiring(nodes, []);
    expect(result).not.toBeNull();
    // Starterbatterie wurde automatisch angelegt
    expect(result!.nodes.some((n) => n.type === 'battery' && n.data?.role === 'starter')).toBe(true);
    // Busbar + Sicherungskasten wurden an dc_out_plus/dc_out_minus eingebunden
    expect(
      result!.edges.some(
        (e) => e.source === 'ps-1' && e.sourceHandle === 'dc_out_plus' && e.target === 'bus-plus'
      )
    ).toBe(true);
    expect(
      result!.edges.some(
        (e) => e.source === 'ps-1' && e.sourceHandle === 'dc_out_minus' && e.target === 'bus-minus'
      )
    ).toBe(true);
    expect(result!.edges.some((e) => e.source === 'bus-plus' && e.target === 'fuse-1')).toBe(true);
    expect(result!.edges.some((e) => e.source === 'fuse-1' && e.target === 'cons-1')).toBe(true);
    expect(result!.edges.some((e) => e.source === 'bus-minus' && e.target === 'cons-1')).toBe(true);
    // Konflikte für mehrdeutigen Landstrom (AUTO-AC-001) und unbekannte acSourceId (AUTO-AC-002)
    expect(result!.report.conflicts.some((c) => c.ruleId === 'AUTO-AC-001')).toBe(true);
    expect(result!.report.conflicts.some((c) => c.ruleId === 'AUTO-AC-002')).toBe(true);

    // Mit expliziter acSourceId an der Powerstation wird der gewählte Landstrom verbunden
    const withDeclaredShore = nodes.map((n) =>
      n.id === 'ps-1' ? { ...n, data: { ...n.data, acSourceId: 'shore-1' } } : n
    );
    const declaredResult = performAutoWiring(withDeclaredShore, []);
    expect(declaredResult).not.toBeNull();
    expect(
      declaredResult!.edges.some(
        (e) => e.source === 'shore-1' && e.target === 'ps-1' && e.targetHandle === 'ac_in'
      )
    ).toBe(true);
  });

  it('erzeugt für alle Powerstation-DC-Verteiltopologien (fuse, positive/negative/dual busbar, fusedBusbar) 0 SYN-003-unknown-port- oder Polaritätsfehler', () => {
    const basePs: Node = {
      id: 'ps-1',
      type: 'powerstation',
      position: { x: 100, y: 120 },
      data: {
        label: 'EcoFlow DELTA 2 Max',
        capacityWh: 2048,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        maxDcOutAmps: 30,
        continuousPower: 2400,
        neutralEarthBond: 'never',
      },
    };
    const consumer: Node = {
      id: 'cons-1',
      type: 'consumer',
      position: { x: 700, y: 120 },
      data: { label: 'Kühlbox', watts: 45, hours: 8 },
    };
    const ground: Node = {
      id: 'ground-1',
      type: 'ground',
      position: { x: 400, y: 280 },
      data: { label: 'Massepunkt' },
    };

    const topologies: Array<{ name: string; extraNodes: Node[] }> = [
      {
        name: 'fuse box only',
        extraNodes: [
          {
            id: 'fuse-1',
            type: 'fuse',
            position: { x: 400, y: 80 },
            data: { label: '12V Sicherungskasten', rating: 30 },
          },
        ],
      },
      {
        name: 'single positive busbar',
        extraNodes: [
          {
            id: 'bus-pos',
            type: 'busbar',
            position: { x: 400, y: 80 },
            data: { label: 'Plus-Schiene', role: 'positive', rating: 100 },
          },
        ],
      },
      {
        name: 'single negative busbar',
        extraNodes: [
          {
            id: 'bus-neg',
            type: 'busbar',
            position: { x: 400, y: 160 },
            data: { label: 'Minus-Schiene', role: 'negative', rating: 100 },
          },
        ],
      },
      {
        name: 'dual busbar',
        extraNodes: [
          {
            id: 'bus-dual',
            type: 'busbar',
            position: { x: 400, y: 120 },
            data: { label: 'DualBus', role: 'dual', rating: 100 },
          },
        ],
      },
      {
        name: 'fusedBusbar + fuse',
        extraNodes: [
          {
            id: 'lynx-1',
            type: 'fusedBusbar',
            position: { x: 360, y: 120 },
            data: {
              label: 'Lynx Distributor',
              rating: 1000,
              slot4Label: '12V Verbraucher',
              slot4Rating: 30,
            },
          },
          {
            id: 'fuse-1',
            type: 'fuse',
            position: { x: 540, y: 80 },
            data: { label: '12V Sicherungskasten', rating: 30 },
          },
        ],
      },
    ];

    for (const topology of topologies) {
      const result = performAutoWiring([basePs, ...topology.extraNodes, consumer, ground], []);
      expect(result, topology.name).not.toBeNull();
      const report = verificationReportFor(result!.nodes as Node[], result!.edges as Edge<CableEdgeData>[]);
      const syntaxOrPolarity = report.events.filter(
        (e) => e.ruleId === 'SYN-003-unknown-port' || e.ruleId.includes('polarity') || e.kind === 'VIOLATION'
      );
      expect(syntaxOrPolarity, `${topology.name}: ${JSON.stringify(syntaxOrPolarity, null, 2)}`).toEqual([]);
    }
  });

  it('meldet AUTO-AC-RCD-001 mit offener Frage bei fehlendem FI, hält RCD-001 aktiv und schweigt bei hasRcd oder RCBO', () => {
    const unwiredNodes = TEMPLATE_POWERSTATION_HYBRID.nodes.map((node) => ({
      ...node,
      data: { ...(node.data || {}) },
    }));

    const unwired = performAutoWiring(unwiredNodes, []);
    expect(unwired).not.toBeNull();
    const acEdge = unwired!.edges.find(
      (e) => e.source === 'ps-1' && e.target === 'cons-coffee' && e.data?.edgeDomain === 'AC_230V'
    );
    expect(acEdge).toBeDefined();
    // AUDIT ELE-004: AutoWire erfindet weder acProtection noch hasRcd: true
    expect(acEdge?.data?.acProtection).toBeUndefined();
    expect(unwired!.nodes.find((n) => n.id === 'ps-1')?.data?.hasRcd).toBe(false);

    const rcdConflicts = unwired!.report.conflicts.filter((c) => c.ruleId === 'AUTO-AC-RCD-001');
    expect(rcdConflicts).toHaveLength(1);
    expect(rcdConflicts[0]).toMatchObject({
      kind: 'missing-ac-rcd',
      severity: 'warning',
      ruleId: 'AUTO-AC-RCD-001',
      edgeIds: [acEdge!.id],
      nodeIds: ['cons-coffee', 'ps-1'],
    });
    expect(unwired!.report.questions).toHaveLength(1);

    // Klartext-Vertrag: keine rohen Regel-IDs oder internen Bezeichner im sichtbaren Text
    const visibleTexts = [rcdConflicts[0]!.message, ...unwired!.report.questions];
    for (const text of visibleTexts) {
      expect(text).not.toMatch(/AUTO-[A-Z0-9-]+|RCD-001|hasRcd|acProtection|e-auto-|Auto-Wire/);
    }

    // Review-Diff ordnet den Konflikt der neu erzeugten AC-Leitung zu
    const diffRows = autoWireEdgeDiff(
      [],
      unwired!.edges as Edge<CableEdgeData>[],
      unwired!.nodes as Node[],
      unwired!.report.conflicts
    );
    const acRow = diffRows.find((row) => row.id === acEdge!.id);
    expect(acRow?.conflicts.map((c) => c.ruleId)).toEqual(['AUTO-AC-RCD-001']);

    // verifyPlan meldet weiterhin CRITICAL_SAFETY RCD-001-rcd-deviation
    const verification = verificationReportFor(
      unwired!.nodes as Node[],
      unwired!.edges as Edge<CableEdgeData>[]
    );
    expect(
      verification.events.some(
        (ev) =>
          ev.kind === 'VIOLATION' &&
          ev.severity === 'CRITICAL_SAFETY' &&
          ev.ruleId === 'RCD-001-rcd-deviation'
      )
    ).toBe(true);

    // 1. Quelle mit integriertem FI (`hasRcd: true`) ⇒ kein AUTO-AC-RCD-001
    const withSourceRcd = unwiredNodes.map((node) =>
      node.id === 'ps-1' ? { ...node, data: { ...node.data, hasRcd: true } } : node
    );
    const protectedBySource = performAutoWiring(withSourceRcd, []);
    expect(protectedBySource).not.toBeNull();
    expect(protectedBySource!.report.conflicts.filter((c) => c.ruleId === 'AUTO-AC-RCD-001')).toEqual([]);
    expect(protectedBySource!.report.questions).toEqual([]);

    // 2. Vorhandene Nutzer-Kante mit RCBO-Metadaten ⇒ kein AUTO-AC-RCD-001
    const existingRcboEdge: Edge<CableEdgeData> = {
      id: 'e-user-rcbo',
      source: 'ps-1',
      target: 'cons-coffee',
      sourceHandle: 'ac_out',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 2,
        crossSection: 1.5,
        fuseSize: 10,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'B' },
      },
    };
    const protectedByEdge = performAutoWiring(unwiredNodes, [existingRcboEdge]);
    expect(protectedByEdge).not.toBeNull();
    expect(protectedByEdge!.report.conflicts.filter((c) => c.ruleId === 'AUTO-AC-RCD-001')).toEqual([]);
    expect(protectedByEdge!.report.questions).toEqual([]);
  });
});
