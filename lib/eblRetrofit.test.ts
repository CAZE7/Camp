import { describe, expect, it } from 'vitest';
import {
  buildEblRetrofitPlan,
  DEFAULT_EBL_RETROFIT_CONFIG,
  EBL_BOOSTER_OPTIONS,
  EBL_CAPACITY_OPTIONS,
  EBL_INVERTER_OPTIONS,
  EBL_MODELS,
  EBL_SOLAR_OPTIONS,
  evaluateEblChecklist,
  type EblRetrofitConfig,
} from './eblRetrofit';
import { verifyPlan } from './verify';
import { buildConductionGraph } from './verify/graph';
import { buildPortGraph } from './verify/topology';
import { computeCableCurrents, getCableCurrents } from './electricalGraph/currentFlow';
import { calculateEnergyBalance } from './energyBalance';
import { NODE_DATA_SCHEMA, sanitizeNodeDataBySchema } from './nodeSchema';
import { isFuseTypeRatedForCurrent, isFuseTypeRatedForVoltage } from './shortCircuit';
import { SOLAR_FUSE_ISC_FACTOR } from './solar';

describe('lib/eblRetrofit — deterministischer EBL-Umrüstungsgenerator', () => {
  it('enthält alle 6 unterstützten OEM-EBL-Modelle mit eindeutigen IDs', () => {
    expect(EBL_MODELS).toHaveLength(6);
    const ids = new Set(EBL_MODELS.map((m) => m.id));
    expect(ids.size).toBe(6);
    expect(ids).toContain('schaudt-ebl-99');
    expect(ids).toContain('schaudt-ebl-119');
    expect(ids).toContain('schaudt-ebl-211');
    expect(ids).toContain('schaudt-ebl-227');
    expect(ids).toContain('cbe-ds300');
    expect(ids).toContain('nordelettronica-ne355');
  });

  it('erzeugt deterministische Pläne bei identischer Konfiguration', () => {
    const first = buildEblRetrofitPlan(DEFAULT_EBL_RETROFIT_CONFIG);
    const second = buildEblRetrofitPlan(DEFAULT_EBL_RETROFIT_CONFIG);
    expect(first).toEqual(second);
  });

  for (const model of EBL_MODELS) {
    it(`Standard-Umrüstung für ${model.label}: null SYN-002 und null TOPO-007/008 Verstöße`, () => {
      const config: EblRetrofitConfig = {
        ...DEFAULT_EBL_RETROFIT_CONFIG,
        eblModelId: model.id,
      };
      const plan = buildEblRetrofitPlan(config);
      expect(plan.nodes.some((n) => n.type === 'electroblock')).toBe(true);
      expect(plan.edges.length).toBeGreaterThanOrEqual(10);

      const report = verifyPlan({ nodes: plan.nodes, edges: plan.edges });
      const syn002 = report.events.filter((f) => f.ruleId === 'SYN-002-unmodeled-component');
      const topo007 = report.events.filter((f) => f.ruleId === 'TOPO-007-ebl-trennrelais-loop');
      const topo008 = report.events.filter((f) => f.ruleId === 'TOPO-008-ebl-internal-shunt-conflict');
      const critical = report.events.filter(
        (f) => f.kind === 'VIOLATION' && f.severity === 'CRITICAL_SAFETY'
      );

      expect(syn002, `SYN-002 für ${model.id}`).toEqual([]);
      expect(topo007, `TOPO-007 für ${model.id}`).toEqual([]);
      expect(topo008, `TOPO-008 für ${model.id}`).toEqual([]);
      expect(critical, `CRITICAL_SAFETY für ${model.id}`).toEqual([]);

      // Stromfluss-Solver muss ohne Fehler laufen und Ströme liefern
      const currents = getCableCurrents(plan.nodes, plan.edges);
      expect(Object.keys(currents).length).toBeGreaterThan(0);
    });
  }

  it('erzeugt einen validen Plan mit 2000-W-Wechselrichter und Netzvorrangschaltung (NVS)', () => {
    const config: EblRetrofitConfig = {
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      eblModelId: 'schaudt-ebl-119',
      lifepo4CapacityAh: 280,
      boosterAmps: 50,
      solarWp: 400,
      inverterWatts: 2000,
      enableNvs: true,
      keepShorePower: true,
    };
    const plan = buildEblRetrofitPlan(config);
    expect(plan.nodes.some((n) => n.type === 'inverter')).toBe(true);
    expect(plan.nodes.some((n) => n.type === 'transferSwitch')).toBe(true);
    expect(plan.nodes.some((n) => n.type === 'consumer230v')).toBe(true);

    const report = verifyPlan({
      nodes: plan.nodes,
      edges: plan.edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    expect(report.events.filter((f) => f.ruleId === 'SYN-002-unmodeled-component')).toEqual([]);
    expect(report.events.filter((f) => f.ruleId === 'TOPO-007-ebl-trennrelais-loop')).toEqual([]);
    expect(report.events.filter((f) => f.ruleId === 'TOPO-008-ebl-internal-shunt-conflict')).toEqual([]);
    expect(report.events.filter((f) => f.ruleId === 'NET-004-ac-backfeed')).toEqual([]);
    expect(report.events.filter((f) => f.ruleId === 'RCD-006-rcd-selectivity')).toEqual([]);
    expect(report.events.filter((f) => f.ruleId === 'RCD-001-rcd-deviation')).toEqual([]);
    expect(report.events.filter((f) => f.ruleId === 'RCD-003-rcd-position')).toEqual([]);
    expect(report.events.filter((f) => f.ruleId === 'RCD-004-two-pole-switching')).toEqual([]);

    const nvsLoadEdge = plan.edges.find((e) => e.id === 'e-nvs-to-load230v');
    expect(nvsLoadEdge?.data?.fuseSize).toBe(10);
    expect(nvsLoadEdge?.data?.acProtection).toEqual({
      kind: 'mcb',
      characteristic: 'B',
      breakingCapacityKA: 6,
      poles: 2,
    });
    expect(nvsLoadEdge?.data?.acProtection?.residualType).toBeUndefined();
  });

  it('meldet TOPO-007 in Checkliste und Pass 2, wenn internes Trennrelais trotz Ladebooster aktiv bleibt', () => {
    const unsafeConfig: EblRetrofitConfig = {
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      eblModelId: 'schaudt-ebl-99',
      boosterAmps: 30,
      trennrelaisMode: 'active',
    };
    const checklist = evaluateEblChecklist(unsafeConfig);
    expect(checklist.find((item) => item.id === 'trennrelais')?.status).toBe('error');

    const plan = buildEblRetrofitPlan(unsafeConfig);
    expect(plan.summary.hasBlockingWarning).toBe(true);

    const report = verifyPlan({ nodes: plan.nodes, edges: plan.edges });
    const topo007 = report.events.filter((f) => f.ruleId === 'TOPO-007-ebl-trennrelais-loop');
    expect(topo007).toHaveLength(1);
    expect(topo007[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(topo007[0]?.clause).toBeNull();
  });

  it('meldet TOPO-008 in Pass 2 bei internem EBL-Shunt + externem Shunt im Konflikt', () => {
    const plan = buildEblRetrofitPlan({
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      eblModelId: 'schaudt-ebl-99',
      shuntMode: 'external',
    });
    // Simuliere Fehlkonfiguration im Inspector: Nutzer schaltet im EBL auf internal trotz SmartShunt
    const misconfiguredNodes = plan.nodes.map((node) =>
      node.type === 'electroblock' ? { ...node, data: { ...node.data, shuntRouting: 'internal' } } : node
    );
    const report = verifyPlan({ nodes: misconfiguredNodes, edges: plan.edges });
    const topo008 = report.events.filter((f) => f.ruleId === 'TOPO-008-ebl-internal-shunt-conflict');
    expect(topo008).toHaveLength(1);
    expect(topo008[0]?.severity).toBe('CODE_VIOLATION');
    expect(topo008[0]?.clause).toBeNull();
  });

  it('schreibt kanonische Enum-Werte booster-loop und internal auf den erzeugten EBL-Knoten', () => {
    const config: EblRetrofitConfig = {
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      trennrelaisMode: 'booster-loop',
      shuntMode: 'internal',
    };
    const checklist = evaluateEblChecklist(config);
    expect(checklist.find((item) => item.id === 'trennrelais')?.status).toBe('ok');
    expect(checklist.find((item) => item.id === 'trennrelais')?.title).toMatch(/Bypass/i);

    const plan = buildEblRetrofitPlan(config);
    const eblNode = plan.nodes.find((n) => n.type === 'electroblock');
    expect(eblNode?.data?.trennrelaisMode).toBe('booster-loop');
    expect(eblNode?.data?.trennrelaisDisabled).toBe(true);
    expect(eblNode?.data?.shuntRouting).toBe('internal');
  });

  it('berechnet 18 A DC-Ladestrom und 1,14 A AC-Aufnahme am Standard-EBL-99 bei Landstrom EIN ohne 12-V-Last', () => {
    const plan = buildEblRetrofitPlan({
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      eblModelId: 'schaudt-ebl-99',
      keepShorePower: true,
      boosterAmps: 0,
      solarWp: 0,
    });
    const noLoadNodes = plan.nodes.filter((n) => n.id !== 'ebl-load-12v');
    const noLoadEdges = plan.edges.filter((e) => e.source !== 'ebl-load-12v' && e.target !== 'ebl-load-12v');

    const model = computeCableCurrents({ nodes: noLoadNodes, edges: noLoadEdges });
    expect(model.byEdgeId.get('e-busplus-to-ebl')?.operatingCurrent).toBe(18);
    expect(model.byEdgeId.get('e-busminus-to-ebl')?.operatingCurrent).toBe(18);
    expect(model.byEdgeId.get('e-shore-to-ebl-ac')?.operatingCurrent).toBeCloseTo(1.14, 2);

    // Ohne AC-Landstromkante an ac_in kein DC-Ladestrom
    const noShoreEdges = noLoadEdges.filter((e) => e.id !== 'e-shore-to-ebl-ac');
    const offShoreModel = computeCableCurrents({ nodes: noLoadNodes, edges: noShoreEdges });
    expect(offShoreModel.byEdgeId.get('e-busplus-to-ebl')?.operatingCurrent ?? 0).toBe(0);
    expect(offShoreModel.byEdgeId.get('e-busminus-to-ebl')?.operatingCurrent ?? 0).toBe(0);
  });

  it('zählt den EBL-99-Landstromlader in calculateEnergyBalance mit 6-h-Override', () => {
    const plan = buildEblRetrofitPlan({
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      eblModelId: 'schaudt-ebl-99',
      keepShorePower: true,
    });
    const balance = calculateEnergyBalance({
      nodes: plan.nodes,
      edges: plan.edges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu', shoreChargingEnabled: true, shoreHoursOverride: 6 },
    });
    expect(balance.assumptions.hasShoreCharger).toBe(true);
    expect(balance.recharge.shoreAcAh).toBeGreaterThan(0);
  });

  it('erkennt Kurzschluss, offene Minus-Rückleitung und invertierte Sicherungskaskade hinter ebl-block bei galvanischer AC/DC-Trennung', () => {
    const plan = buildEblRetrofitPlan({
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      eblModelId: 'schaudt-ebl-99',
      keepShorePower: true,
    });

    // Galvanische Trennung im Port-Graphen: ac_in hat keine internen series-Kanten zu DC-Ports
    const conduction = buildConductionGraph(plan.nodes, plan.edges);
    const portGraph = buildPortGraph(conduction);
    const eblComp = conduction.components.get('ebl-block');
    expect(eblComp?.behavior.kind).toBe('CONVERTER');
    if (eblComp?.behavior.kind === 'CONVERTER') {
      expect(eblComp.behavior.inputDomain).toBe('AC_LV');
      expect(eblComp.behavior.dcPassThrough).toBe(true);
    }
    const acInPort = eblComp?.ports.find((p) => p.handleId === 'ac_in');
    expect(acInPort).toBeDefined();
    const acInSeries = (portGraph.adjacency.get(acInPort!.key) ?? []).filter((e) => e.kind === 'series');
    expect(acInSeries).toEqual([]);

    // 1) Injizierter ungesicherter Kurzschluss (ebl-block.plus → ebl-busbar-minus.minus)
    const unfusedNodes = plan.nodes.filter((n) => n.id !== 'ebl-main-fuse');
    const unfusedEdges = [
      ...plan.edges
        .filter((e) => e.id !== 'e-house-to-mainfuse' && e.id !== 'e-mainfuse-to-busplus')
        .map((e) => (e.id === 'e-busplus-to-ebl' ? { ...e, data: { ...e.data, fuseSize: undefined } } : e)),
      {
        id: 'e-house-direct-busplus',
        type: 'cable',
        source: 'ebl-house-batt',
        target: 'ebl-busbar-plus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 0.5, crossSection: 50, edgeDomain: 'DC_12V' as const },
      },
      {
        id: 'e-injected-short',
        type: 'cable',
        source: 'ebl-block',
        target: 'ebl-busbar-minus',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { length: 0.5, crossSection: 6, edgeDomain: 'DC_12V' as const },
      },
    ];
    const shortReport = verifyPlan({ nodes: unfusedNodes, edges: unfusedEdges });
    expect(shortReport.events.some((e) => e.ruleId === 'TOPO-001-short-path')).toBe(true);

    // 2) Offene 12-V-Rückleitung hinter ebl-block (EBL-Minus schwebend: e-busminus-to-ebl entfernt)
    const floatingReturnEdges = plan.edges.filter((e) => e.id !== 'e-busminus-to-ebl');
    const returnReport = verifyPlan({ nodes: plan.nodes, edges: floatingReturnEdges });
    expect(
      returnReport.events.some(
        (e) => e.ruleId === 'TOPO-006-dc-return-path' && e.entity.id === 'ebl-load-12v'
      )
    ).toBe(true);

    // 3) Invertierte Sicherungskaskade 50 A (e-busplus-to-ebl) → 60 A (e-ebl-to-load12v-plus)
    const invertedFuseEdges = plan.edges.map((e) =>
      e.id === 'e-ebl-to-load12v-plus' ? { ...e, data: { ...e.data, fuseSize: 60 } } : e
    );
    const selectivityReport = verifyPlan({ nodes: plan.nodes, edges: invertedFuseEdges });
    expect(
      selectivityReport.events.some(
        (e) => e.ruleId === 'AMP-005-selectivity' && e.entity.id === 'e-ebl-to-load12v-plus'
      )
    ).toBe(true);
  });

  it('2000-W-NVS-Preset besteht verifyPlan im PRACTICE-Profil ohne AMP-001, AMP-005, RCD-001/003/004/006 und ohne RCD-005-Verstoß auf e-nvs-to-load230v', () => {
    const plan = buildEblRetrofitPlan({
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      inverterWatts: 2000,
      enableNvs: true,
      keepShorePower: true,
    });
    const report = verifyPlan({
      nodes: plan.nodes,
      edges: plan.edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    expect(report.events.filter((e) => e.ruleId === 'AMP-001-ib-in-iz')).toEqual([]);
    expect(report.events.filter((e) => e.ruleId === 'AMP-005-selectivity')).toEqual([]);
    expect(report.events.filter((e) => e.ruleId === 'RCD-001-rcd-deviation')).toEqual([]);
    expect(report.events.filter((e) => e.ruleId === 'RCD-003-rcd-position')).toEqual([]);
    expect(report.events.filter((e) => e.ruleId === 'RCD-004-two-pole-switching')).toEqual([]);
    expect(report.events.filter((e) => e.ruleId === 'RCD-006-rcd-selectivity')).toEqual([]);
    const nvsLoopEvents = report.events.filter(
      (e) => e.ruleId === 'RCD-005-loop-impedance' && e.entity.id === 'e-nvs-to-load230v'
    );
    expect(nvsLoopEvents.filter((e) => e.kind === 'VIOLATION')).toEqual([]);
    expect(
      nvsLoopEvents.every((e) => e.kind === 'UNVERIFIABLE' && e.message.includes('inverter-limited'))
    ).toBe(true);

    const shoreToNvs = plan.edges.find((e) => e.id === 'e-shore-to-nvs');
    const inverterToNvs = plan.edges.find((e) => e.id === 'e-inverter-to-nvs');
    const nvsToLoad = plan.edges.find((e) => e.id === 'e-nvs-to-load230v');
    const shoreToEbl = plan.edges.find((e) => e.id === 'e-shore-to-ebl-ac');
    expect(shoreToNvs?.data?.acProtection).toEqual({
      kind: 'rcbo',
      characteristic: 'B',
      breakingCapacityKA: 6,
      poles: 2,
      residualType: 'A',
    });
    expect(inverterToNvs?.data?.acProtection).toEqual({
      kind: 'rcbo',
      characteristic: 'B',
      breakingCapacityKA: 6,
      poles: 2,
      residualType: 'A',
    });
    expect(shoreToEbl?.data?.acProtection).toEqual({
      kind: 'rcbo',
      characteristic: 'B',
      breakingCapacityKA: 6,
      poles: 2,
      residualType: 'A',
    });
    expect(nvsToLoad?.data?.fuseSize).toBe(10);
    expect(nvsToLoad?.data?.acProtection).toEqual({
      kind: 'mcb',
      characteristic: 'B',
      breakingCapacityKA: 6,
      poles: 2,
    });

    const graph = buildConductionGraph(plan.nodes, plan.edges);
    const inv = graph.components.get('ebl-inverter');
    expect(inv?.behavior.kind).toBe('CONVERTER');
    if (inv?.behavior.kind === 'CONVERTER') {
      expect(inv.behavior.hasIntegratedRcd).toBe(true);
    }
  });

  it('NVS-Pläne bestehen PRACTICE/VEHICLE-Prüfung über alle EBL-Modelle und Wechselrichtergrößen ohne RCD-006 oder Sicherheitsverstöße', () => {
    for (const model of EBL_MODELS) {
      for (const inverterWatts of [1200, 2000] as const) {
        const plan = buildEblRetrofitPlan({
          ...DEFAULT_EBL_RETROFIT_CONFIG,
          eblModelId: model.id,
          inverterWatts,
          enableNvs: true,
          keepShorePower: true,
        });

        const nvsLoadEdge = plan.edges.find((e) => e.id === 'e-nvs-to-load230v');
        expect(nvsLoadEdge?.data?.acProtection?.kind, `${model.id} ${inverterWatts}W`).toBe('mcb');
        expect(nvsLoadEdge?.data?.acProtection?.poles, `${model.id} ${inverterWatts}W`).toBe(2);
        expect(nvsLoadEdge?.data?.fuseSize, `${model.id} ${inverterWatts}W`).toBe(10);

        const report = verifyPlan({
          nodes: plan.nodes,
          edges: plan.edges,
          options: { profile: 'PRACTICE', context: 'VEHICLE' },
        });
        const blockingViolations = report.events.filter(
          (e) =>
            e.kind === 'VIOLATION' && (e.severity === 'CRITICAL_SAFETY' || e.severity === 'CODE_VIOLATION')
        );
        expect(blockingViolations, `${model.id} ${inverterWatts}W`).toEqual([]);
      }
    }

    // Insel-Wechselrichter ohne NVS behält 2-poligen 30-mA-FI/LS auf e-inverter-to-load230v
    const islandPlan = buildEblRetrofitPlan({
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      inverterWatts: 1200,
      enableNvs: false,
      keepShorePower: true,
    });
    const islandEdge = islandPlan.edges.find((e) => e.id === 'e-inverter-to-load230v');
    expect(islandEdge?.data?.acProtection).toEqual({
      kind: 'rcbo',
      characteristic: 'B',
      breakingCapacityKA: 6,
      poles: 2,
      residualType: 'A',
    });
  });

  it('covers non-shunt EBL checklist, island inverter without NVS, no shore power, 70A booster, and 1200W inverter specs', () => {
    // 1) EBL 211 (hasInternalShunt: false) + internal shunt mode + no shore power + 70A booster
    const cfgNoShore: EblRetrofitConfig = {
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      eblModelId: 'schaudt-ebl-211',
      shuntMode: 'internal',
      keepShorePower: false,
      boosterAmps: 70,
      inverterWatts: 0,
      enableNvs: false,
    };
    const checklist70 = evaluateEblChecklist(cfgNoShore);
    expect(checklist70.find((i) => i.id === 'shunt')?.title).toContain('Kein interner Mess-Shunt');
    expect(checklist70.find((i) => i.id === 'ac_charger')?.status).toBe('info');
    const plan70 = buildEblRetrofitPlan(cfgNoShore);
    const boosterEdge = plan70.edges.find((e) => e.id === 'e-starter-to-booster-plus');
    expect(boosterEdge?.data?.crossSection).toBe(70);
    expect(boosterEdge?.data?.fuseSize).toBe(100);
    const mainEdge = plan70.edges.find((e) => e.id === 'e-house-to-mainfuse');
    // 70-A-Booster-Zweig (100 A) erfordert 160-A-Hauptsicherung (160/100 = 1,60:1, 120 mm²) für AMP-005-Selektivität.
    expect(mainEdge?.data?.crossSection).toBe(120);
    expect(mainEdge?.data?.fuseSize).toBe(160);
    const eblNode = plan70.nodes.find((n) => n.id === 'ebl-unit');
    expect(eblNode?.data?.acSourceId).toBeUndefined();

    // 2) 1200W island inverter without NVS
    const cfgIsland: EblRetrofitConfig = {
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      eblModelId: 'schaudt-ebl-99',
      inverterWatts: 1200,
      enableNvs: false,
      keepShorePower: true,
    };
    const checklistIsland = evaluateEblChecklist(cfgIsland);
    expect(checklistIsland.find((i) => i.id === 'ac_charger')?.status).toBe('warning');
    expect(checklistIsland.find((i) => i.id === 'ac_charger')?.title).toContain('ohne NVS');
    const planIsland = buildEblRetrofitPlan(cfgIsland);
    const invDcEdge = planIsland.edges.find((e) => e.id === 'e-busplus-to-inverter');
    expect(invDcEdge?.data?.crossSection).toBe(95);
    expect(invDcEdge?.data?.fuseSize).toBe(125);
    expect(planIsland.nodes.find((n) => n.id === 'ebl-nvs')).toBeUndefined();
    expect(planIsland.edges.find((e) => e.id === 'e-inverter-to-load230v')).toBeDefined();
    expect(planIsland.nodes.find((n) => n.id === 'ebl-load-230v')?.data?.acSourceId).toBe('ebl-inverter');
  });

  it('setzt numerische Strombelastbarkeiten (rating) auf SmartShunt und beide Sammelschienen', () => {
    const defaultPlan = buildEblRetrofitPlan(DEFAULT_EBL_RETROFIT_CONFIG);
    const shunt = defaultPlan.nodes.find((n) => n.id === 'ebl-shunt');
    const busPlus = defaultPlan.nodes.find((n) => n.id === 'ebl-busbar-plus');
    const busMinus = defaultPlan.nodes.find((n) => n.id === 'ebl-busbar-minus');

    expect(shunt?.data?.rating).toBe(500);
    expect(typeof busPlus?.data?.rating).toBe('number');
    expect(typeof busMinus?.data?.rating).toBe('number');
    expect(busPlus?.data?.rating as number).toBeGreaterThanOrEqual(defaultPlan.summary.mainFuseAmps);
    expect(busMinus?.data?.rating as number).toBeGreaterThanOrEqual(defaultPlan.summary.mainFuseAmps);

    // Hochstrom-Preset mit 200-A-Hauptsicherung (2000-W-Wechselrichter)
    const highPowerPlan = buildEblRetrofitPlan({
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      inverterWatts: 2000,
    });
    const highBusPlus = highPowerPlan.nodes.find((n) => n.id === 'ebl-busbar-plus');
    const highBusMinus = highPowerPlan.nodes.find((n) => n.id === 'ebl-busbar-minus');
    expect(highPowerPlan.summary.mainFuseAmps).toBe(200);
    expect(highBusPlus?.data?.rating as number).toBeGreaterThanOrEqual(200);
    expect(highBusMinus?.data?.rating as number).toBeGreaterThanOrEqual(200);
  });

  it('exponiert keine internen Regel-Codes (TOPO-007, TOPO-008) in Checklisten-Titeln oder -Texten', () => {
    const configs: EblRetrofitConfig[] = [
      DEFAULT_EBL_RETROFIT_CONFIG,
      { ...DEFAULT_EBL_RETROFIT_CONFIG, trennrelaisMode: 'active' },
      { ...DEFAULT_EBL_RETROFIT_CONFIG, shuntMode: 'internal' },
      { ...DEFAULT_EBL_RETROFIT_CONFIG, trennrelaisMode: 'active', shuntMode: 'internal' },
    ];
    for (const cfg of configs) {
      const checklist = evaluateEblChecklist(cfg);
      for (const item of checklist) {
        expect(item.title).not.toMatch(/TOPO-00[78]/);
        expect(item.detail).not.toMatch(/TOPO-00[78]/);
      }
    }
  });

  it('emittiert auf jeder erzeugten DC- und AC-Kante den kanonischen Typ cableEdge für alle EBL-Modelle und Optionen', () => {
    const variants: EblRetrofitConfig[] = [
      ...EBL_MODELS.map((model) => ({ ...DEFAULT_EBL_RETROFIT_CONFIG, eblModelId: model.id })),
      {
        ...DEFAULT_EBL_RETROFIT_CONFIG,
        inverterWatts: 2000,
        enableNvs: true,
        keepShorePower: true,
        solarWp: 400,
      },
      {
        ...DEFAULT_EBL_RETROFIT_CONFIG,
        inverterWatts: 1200,
        enableNvs: false,
        keepShorePower: false,
        boosterAmps: 0,
        solarWp: 0,
      },
    ];

    for (const cfg of variants) {
      const plan = buildEblRetrofitPlan(cfg);
      expect(plan.edges.length).toBeGreaterThan(0);
      for (const edge of plan.edges) {
        expect(edge.type, `Kante ${edge.id} bei ${cfg.eblModelId}`).toBe('cableEdge');
      }
    }
  });

  it('setzt schema-konforme role-Felder (positive/negative) statt pole auf beiden erzeugten Sammelschienen', () => {
    const plan = buildEblRetrofitPlan(DEFAULT_EBL_RETROFIT_CONFIG);
    const busPlus = plan.nodes.find((n) => n.id === 'ebl-busbar-plus');
    const busMinus = plan.nodes.find((n) => n.id === 'ebl-busbar-minus');

    expect(busPlus?.data?.role).toBe('positive');
    expect(busMinus?.data?.role).toBe('negative');
    expect('pole' in (busPlus?.data ?? {})).toBe(false);
    expect('pole' in (busMinus?.data ?? {})).toBe(false);
  });

  it('emittiert ausschließlich kanonische NODE_DATA_SCHEMA-Schlüssel ohne Sanitizer-Verluste über alle Modelle und Optionen', () => {
    const featureVariants: Partial<EblRetrofitConfig>[] = [
      {
        solarWp: 0,
        keepShorePower: false,
        boosterAmps: 0,
        shuntMode: 'internal',
        inverterWatts: 0,
        enableNvs: false,
        trennrelaisMode: 'disabled',
      },
      {
        solarWp: 200,
        keepShorePower: true,
        boosterAmps: 30,
        shuntMode: 'external',
        inverterWatts: 0,
        enableNvs: false,
        trennrelaisMode: 'booster-loop',
      },
      {
        solarWp: 400,
        keepShorePower: true,
        boosterAmps: 50,
        shuntMode: 'external',
        inverterWatts: 2000,
        enableNvs: true,
        trennrelaisMode: 'disabled',
      },
      {
        solarWp: 300,
        keepShorePower: true,
        boosterAmps: 70,
        shuntMode: 'internal',
        inverterWatts: 1200,
        enableNvs: false,
        trennrelaisMode: 'active',
      },
    ];

    for (const model of EBL_MODELS) {
      for (const variant of featureVariants) {
        const cfg: EblRetrofitConfig = {
          ...DEFAULT_EBL_RETROFIT_CONFIG,
          ...variant,
          eblModelId: model.id,
        };
        const plan = buildEblRetrofitPlan(cfg);

        for (const node of plan.nodes) {
          const nodeType = node.type;
          expect(nodeType, `Fehlender node.type auf ${node.id}`).toBeDefined();
          const schema = nodeType ? NODE_DATA_SCHEMA[nodeType] : undefined;
          expect(schema, `Unbekannter node.type "${String(nodeType)}" auf ${node.id}`).toBeDefined();

          const dataRecord = (node.data ?? {}) as Record<string, unknown>;
          for (const key of Object.keys(dataRecord)) {
            expect(
              key in schema!,
              `Nicht-Schema-Feld "${key}" auf Knoten ${node.id} (${nodeType}) bei ${model.id}`
            ).toBe(true);
          }

          const sanitized = sanitizeNodeDataBySchema(nodeType, dataRecord);
          expect(
            sanitized.removedFields,
            `sanitizeNodeDataBySchema entfernte Felder auf ${node.id} (${nodeType}) bei ${model.id}`
          ).toEqual([]);
        }
      }
    }
  });

  it('setzt erwartete kanonische Werte auf Starterbatterie, Solar, Landstrom, Booster, MPPT, Hauptsicherung und NVS', () => {
    const config: EblRetrofitConfig = {
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      solarWp: 400,
      keepShorePower: true,
      boosterAmps: 50,
      inverterWatts: 2000,
      enableNvs: true,
    };
    const plan = buildEblRetrofitPlan(config);

    const starterBatt = plan.nodes.find((n) => n.id === 'ebl-starter-batt');
    expect(starterBatt?.data?.alternatorAmps).toBe(140);
    expect('alternatorMaxAmps' in (starterBatt?.data ?? {})).toBe(false);

    const solar = plan.nodes.find((n) => n.id === 'ebl-solar');
    expect(solar?.data?.amps).toBe(Number((config.solarWp / 18.6).toFixed(1)));
    expect('imp' in (solar?.data ?? {})).toBe(false);
    expect('panelsInSeries' in (solar?.data ?? {})).toBe(false);
    expect('panelsInParallel' in (solar?.data ?? {})).toBe(false);

    const shore = plan.nodes.find((n) => n.id === 'ebl-shore');
    expect(shore?.data?.rating).toBe(16);
    expect(shore?.data?.hasRcd).toBe(true);
    expect(shore?.data?.systemForm).toBe('TN-S');
    expect('amps' in (shore?.data ?? {})).toBe(false);
    expect('hasLs' in (shore?.data ?? {})).toBe(false);
    expect('rcdCurrentMa' in (shore?.data ?? {})).toBe(false);
    expect('lsAmps' in (shore?.data ?? {})).toBe(false);

    const booster = plan.nodes.find((n) => n.id === 'ebl-booster');
    expect(booster?.data?.controlSignal).toBe('dplus');
    expect('dcdcControlSignal' in (booster?.data ?? {})).toBe(false);
    expect('dcdcInputVoltage' in (booster?.data ?? {})).toBe(false);
    expect('dcdcOutputVoltage' in (booster?.data ?? {})).toBe(false);

    const mppt = plan.nodes.find((n) => n.id === 'ebl-mppt');
    expect(mppt?.data?.maxPvVoltage).toBe(100);
    expect('maxInputVoltage' in (mppt?.data ?? {})).toBe(false);

    const mainFuse = plan.nodes.find((n) => n.id === 'ebl-main-fuse');
    expect(mainFuse?.data?.rating).toBe(plan.summary.mainFuseAmps);
    expect('fuseSize' in (mainFuse?.data ?? {})).toBe(false);
    expect('fuseOffset' in (mainFuse?.data ?? {})).toBe(false);

    const nvs = plan.nodes.find((n) => n.id === 'ebl-nvs');
    expect(nvs?.data?.transferSwitchAmps).toBe(16);
    expect(nvs?.data?.interlocked).toBe(true);
    expect('amps' in (nvs?.data ?? {})).toBe(false);
  });

  it('setzt edgeDomain Solar und dimensioniert die PV-Sicherung aus Isc für 200, 300 und 400 Wp', () => {
    const cases: ReadonlyArray<{
      solarWp: EblRetrofitConfig['solarWp'];
      expectedFuse: number;
      expectedCrossSection: number;
    }> = [
      { solarWp: 200, expectedFuse: 20, expectedCrossSection: 10 },
      { solarWp: 300, expectedFuse: 30, expectedCrossSection: 10 },
      { solarWp: 400, expectedFuse: 40, expectedCrossSection: 16 },
    ];

    for (const { solarWp, expectedFuse, expectedCrossSection } of cases) {
      const plan = buildEblRetrofitPlan({
        ...DEFAULT_EBL_RETROFIT_CONFIG,
        solarWp,
      });

      const solarNode = plan.nodes.find((n) => n.id === 'ebl-solar');
      expect(solarNode, `Solar-Knoten für ${solarWp} Wp`).toBeDefined();
      const isc = solarNode?.data?.isc as number;
      expect(isc).toBeGreaterThan(0);

      const solarPlus = plan.edges.find((e) => e.id === 'e-solar-to-mppt-plus');
      const solarMinus = plan.edges.find((e) => e.id === 'e-solar-to-mppt-minus');
      const mpptPlus = plan.edges.find((e) => e.id === 'e-mppt-to-busplus');
      const mpptMinus = plan.edges.find((e) => e.id === 'e-mppt-to-busminus');

      expect(solarPlus?.data?.edgeDomain, `Plus-Domäne für ${solarWp} Wp`).toBe('Solar');
      expect(solarMinus?.data?.edgeDomain, `Minus-Domäne für ${solarWp} Wp`).toBe('Solar');
      expect(solarPlus?.data?.crossSection).toBe(expectedCrossSection);
      expect(solarMinus?.data?.crossSection).toBe(expectedCrossSection);
      expect(solarPlus?.data?.fuseSize, `PV-Sicherung für ${solarWp} Wp`).toBe(expectedFuse);
      expect(solarPlus?.data?.fuseSize as number).toBeGreaterThanOrEqual(isc * SOLAR_FUSE_ISC_FACTOR);

      // MPPT-Ausgang bleibt 12-V-DC-Domäne
      expect(mpptPlus?.data?.edgeDomain).toBe('DC_12V');
      expect(mpptMinus?.data?.edgeDomain).toBe('DC_12V');

      const report = verifyPlan({ nodes: plan.nodes, edges: plan.edges });
      expect(
        report.events.filter(
          (e) =>
            e.kind === 'VIOLATION' && (e.severity === 'CRITICAL_SAFETY' || e.severity === 'CODE_VIOLATION')
        ),
        `Sicherheitsverstöße für ${solarWp} Wp`
      ).toEqual([]);
    }

    // Bei 0 Wp werden weder Solar-Knoten noch Solar-Leitungen erzeugt
    const noSolarPlan = buildEblRetrofitPlan({
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      solarWp: 0,
    });
    expect(noSolarPlan.nodes.find((n) => n.id === 'ebl-solar')).toBeUndefined();
    expect(noSolarPlan.edges.find((e) => e.id === 'e-solar-to-mppt-plus')).toBeUndefined();
    expect(noSolarPlan.edges.find((e) => e.id === 'e-solar-to-mppt-minus')).toBeUndefined();
  });

  it('erfüllt AMP-001, AMP-004, AMP-005 und katalogkonforme Sicherungsbauformen über alle EBL-Preset-Kombinationen', () => {
    const shoreModes = [true, false] as const;

    for (const boosterAmps of EBL_BOOSTER_OPTIONS) {
      for (const solarWp of EBL_SOLAR_OPTIONS) {
        for (const inverterWatts of EBL_INVERTER_OPTIONS) {
          for (const keepShorePower of shoreModes) {
            for (const lifepo4CapacityAh of EBL_CAPACITY_OPTIONS) {
              const label = `booster=${boosterAmps}A solar=${solarWp}Wp inv=${inverterWatts}W shore=${String(keepShorePower)} cap=${lifepo4CapacityAh}Ah`;
              const plan = buildEblRetrofitPlan({
                ...DEFAULT_EBL_RETROFIT_CONFIG,
                boosterAmps,
                solarWp,
                inverterWatts,
                keepShorePower,
                lifepo4CapacityAh,
              });

              const report = verifyPlan({ nodes: plan.nodes, edges: plan.edges });
              const amp001 = report.events.filter(
                (e) => e.ruleId === 'AMP-001-ib-in-iz' && e.kind === 'VIOLATION'
              );
              const amp004 = report.events.filter(
                (e) => e.ruleId === 'AMP-004-breaking-capacity' && e.kind === 'VIOLATION'
              );
              const amp005 = report.events.filter(
                (e) => e.ruleId === 'AMP-005-selectivity' && e.kind === 'VIOLATION'
              );

              expect(amp001, `AMP-001 für ${label}`).toEqual([]);
              expect(amp004, `AMP-004 für ${label}`).toEqual([]);
              expect(amp005, `AMP-005 für ${label}`).toEqual([]);

              const mainFuseNode = plan.nodes.find((n) => n.id === 'ebl-main-fuse');
              const mainFuseType = mainFuseNode?.data?.fuseType;
              const mainFuseRating = mainFuseNode?.data?.rating as number;
              expect(mainFuseType, `ebl-main-fuse fuseType für ${label}`).toBeDefined();
              expect(
                isFuseTypeRatedForCurrent(mainFuseType, mainFuseRating),
                `ebl-main-fuse Nennstrombereich (${String(mainFuseType)} @ ${mainFuseRating}A) für ${label}`
              ).toBe(true);
              expect(
                isFuseTypeRatedForVoltage(mainFuseType, 12.8),
                `ebl-main-fuse Spannungsbereich für ${label}`
              ).toBe(true);

              for (const edge of plan.edges) {
                const fuseType = edge.data?.fuseType;
                const fuseSize = edge.data?.fuseSize;
                if (fuseType !== undefined && typeof fuseSize === 'number') {
                  expect(
                    isFuseTypeRatedForCurrent(fuseType, fuseSize),
                    `Kante ${edge.id} (${fuseType} @ ${fuseSize}A) für ${label}`
                  ).toBe(true);
                  const voltageV =
                    edge.data?.edgeDomain === 'Solar'
                      ? 22.4
                      : edge.id === 'e-starter-to-booster-plus'
                        ? 12.6
                        : 12.8;
                  expect(
                    isFuseTypeRatedForVoltage(fuseType, voltageV),
                    `Kante ${edge.id} Spannung (${fuseType} @ ${voltageV}V) für ${label}`
                  ).toBe(true);
                }
              }

              if (solarWp > 0) {
                const solarEdge = plan.edges.find((e) => e.id === 'e-solar-to-mppt-plus');
                expect(solarEdge?.data?.fuseType, `Solar-Sicherung für ${label}`).toBe('ato');
              }

              // Regel M: 20-A-Lastzweig übersteigt ATO-Abschaltvermögen bei LiFePO4-Ik → fuseType ehrlich ungesetzt
              const load12vEdge = plan.edges.find((e) => e.id === 'e-ebl-to-load12v-plus');
              expect(load12vEdge?.data?.fuseType, `20-A-Lastzweig Regel M für ${label}`).toBeUndefined();
            }
          }
        }
      }
    }
  });
});
