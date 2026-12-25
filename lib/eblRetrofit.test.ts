import { describe, expect, it } from 'vitest';
import {
  buildEblRetrofitPlan,
  DEFAULT_EBL_RETROFIT_CONFIG,
  EBL_MODELS,
  evaluateEblChecklist,
  type EblRetrofitConfig,
} from './eblRetrofit';
import { verifyPlan } from './verify';
import { getCableCurrents } from './electricalGraph/currentFlow';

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
    it(`Standard-Umrüstung für ${model.label}: null SYN-002 und null TOPO-006/007 Verstöße`, () => {
      const config: EblRetrofitConfig = {
        ...DEFAULT_EBL_RETROFIT_CONFIG,
        eblModelId: model.id,
      };
      const plan = buildEblRetrofitPlan(config);
      expect(plan.nodes.some((n) => n.type === 'electroblock')).toBe(true);
      expect(plan.edges.length).toBeGreaterThanOrEqual(10);

      const report = verifyPlan({ nodes: plan.nodes, edges: plan.edges });
      const syn002 = report.events.filter((f) => f.ruleId === 'SYN-002-unmodeled-component');
      const topo006 = report.events.filter((f) => f.ruleId === 'TOPO-006-ebl-trennrelais-loop');
      const topo007 = report.events.filter((f) => f.ruleId === 'TOPO-007-ebl-internal-shunt-conflict');
      const critical = report.events.filter((f) => f.severity === 'CRITICAL_SAFETY');

      expect(syn002, `SYN-002 für ${model.id}`).toEqual([]);
      expect(topo006, `TOPO-006 für ${model.id}`).toEqual([]);
      expect(topo007, `TOPO-007 für ${model.id}`).toEqual([]);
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

    const report = verifyPlan({ nodes: plan.nodes, edges: plan.edges });
    expect(report.events.filter((f) => f.ruleId === 'SYN-002-unmodeled-component')).toEqual([]);
    expect(report.events.filter((f) => f.ruleId === 'TOPO-006-ebl-trennrelais-loop')).toEqual([]);
    expect(report.events.filter((f) => f.ruleId === 'TOPO-007-ebl-internal-shunt-conflict')).toEqual([]);
    expect(report.events.filter((f) => f.ruleId === 'NET-004-ac-backfeed')).toEqual([]);
  });

  it('meldet TOPO-006 in Checkliste und Pass 2, wenn internes Trennrelais trotz Ladebooster aktiv bleibt', () => {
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
    const topo006 = report.events.filter((f) => f.ruleId === 'TOPO-006-ebl-trennrelais-loop');
    expect(topo006).toHaveLength(1);
    expect(topo006[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(topo006[0]?.clause).toBeNull();
  });

  it('meldet TOPO-007 in Pass 2 bei internem EBL-Shunt + externem Shunt im Konflikt', () => {
    const plan = buildEblRetrofitPlan({
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      eblModelId: 'schaudt-ebl-99',
      shuntMode: 'external',
    });
    // Simuliere Fehlkonfiguration im Inspector: Nutzer schaltet im EBL auf ebl_internal trotz SmartShunt
    const misconfiguredNodes = plan.nodes.map((node) =>
      node.type === 'electroblock' ? { ...node, data: { ...node.data, shuntRouting: 'ebl_internal' } } : node
    );
    const report = verifyPlan({ nodes: misconfiguredNodes, edges: plan.edges });
    const topo007 = report.events.filter((f) => f.ruleId === 'TOPO-007-ebl-internal-shunt-conflict');
    expect(topo007).toHaveLength(1);
    expect(topo007[0]?.severity).toBe('CODE_VIOLATION');
    expect(topo007[0]?.clause).toBeNull();
  });
});
