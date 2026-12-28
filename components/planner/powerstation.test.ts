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
import { useLiveValidation } from './hooks/useLiveValidation';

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
    expect(
      performAutoWiring(TEMPLATE_POWERSTATION_HYBRID.nodes, TEMPLATE_POWERSTATION_HYBRID.edges)
    ).toBeNull();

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
});
