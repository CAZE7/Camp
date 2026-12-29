/**
 * NET-003 — 230-V-Modellgrenzen sind ein prüfbares Gate, kein Kommentar.
 */
import { describe, expect, it } from 'vitest';
import {
  AC_230V_SCOPE_ITEMS,
  AC_ASSESSMENT_LABEL,
  QUALIFIED_PERSONNEL_NOTICE,
  checkAcModelScope,
  hasModeledTransferDevice,
} from './acScope';
import { ruleSpec } from './rules';
import { ENGINE_LIMITATIONS, verifyPlan } from './pipeline';
import { verificationOptions, type PassContext } from './context';
import { buildConductionGraph } from './graph';
import { healthyDcPlan, shorePlan, type FixturePlan } from './planFixtures';

const contextOf = (plan: FixturePlan): PassContext => ({
  nodes: plan.nodes,
  edges: plan.edges,
  graph: buildConductionGraph(plan.nodes, plan.edges),
  options: verificationOptions(),
});

describe('NET-003 — Datengrundlage der 230-V-Absicherung', () => {
  it('nennt alle drei Bewertungsstufen und belegt sie mit Gegenständen', () => {
    const levels = new Set(AC_230V_SCOPE_ITEMS.map((item) => item.assessment));
    expect([...levels].sort()).toEqual(['assumption-based', 'computed', 'unverifiable']);
    expect(AC_ASSESSMENT_LABEL.computed).toBe('rechnerisch bewertet');
    expect(AC_ASSESSMENT_LABEL['assumption-based']).toBe('mit Annahmen bewertet');
    expect(AC_ASSESSMENT_LABEL.unverifiable).toBe('nicht überprüfbar');
    for (const item of AC_230V_SCOPE_ITEMS) {
      expect(item.basis.length).toBeGreaterThan(20);
      expect(item.remedy.length).toBeGreaterThan(20);
    }
  });

  it('deckt die vom Gutachten genannten Punkte namentlich ab', () => {
    const all = AC_230V_SCOPE_ITEMS.map((i) => `${i.id} ${i.title} ${i.basis}`)
      .join(' ')
      .toLowerCase();
    for (const needle of [
      'l/n/pe',
      'netzform',
      'zweipolige',
      'umschaltung',
      'rückspeisung',
      'karosserie',
      'messwerte',
      'abnahme',
    ]) {
      expect(all).toContain(needle);
    }
  });

  it('ist als Modellgrenze deklariert — kein erfundenes Normzitat', () => {
    const spec = ruleSpec('NET-003-ac-model-scope');
    expect(spec.provenance).toBe('UNVERIFIED');
    expect(spec.clause).toBeNull();
    expect(spec.defaultKind).toBe('UNVERIFIABLE');
    expect(spec.pass).toBe(5);
  });
});

describe('NET-003 — Verhalten im Prüfbericht', () => {
  it('reiner 12-V-Plan: nicht anwendbar, keine künstliche Warnung', () => {
    const check = checkAcModelScope(contextOf(healthyDcPlan()));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(0);
    expect(check.events).toEqual([]);
  });

  it('230-V-Plan: drei UNVERIFIABLE-Befunde mit allen neun Einzelpunkten', () => {
    const check = checkAcModelScope(contextOf(shorePlan()));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.evaluatedEntities).toBeGreaterThan(0);
    expect(check.events).toHaveLength(3);
    const items = check.events.flatMap((event) => event.details?.acScopeItems ?? []);
    expect(items).toHaveLength(AC_230V_SCOPE_ITEMS.length);
    expect(new Set(items.map((item) => item.id)).size).toBe(AC_230V_SCOPE_ITEMS.length);
    for (const event of check.events) {
      expect(event.kind).toBe('UNVERIFIABLE');
      expect(event.details?.acAssessment).toBe('unverifiable');
      expect(event.message).toContain('qualifiziertes Personal');
      expect(event.autoFixRemedy.length).toBeGreaterThan(20);
      expect(event.entity.kind).toBe('system');
    }
  });

  it('deterministisch: zwei Läufe liefern identische Befunde', () => {
    const a = checkAcModelScope(contextOf(shorePlan()));
    const b = checkAcModelScope(contextOf(shorePlan()));
    expect(a.events.map((e) => `${e.entity.id}|${e.message}`)).toEqual(
      b.events.map((e) => `${e.entity.id}|${e.message}`)
    );
  });

  it('der Gesamtbericht bleibt INCOMPLETE und nennt die drei Stufen', () => {
    const report = verifyPlan({
      nodes: shorePlan().nodes,
      edges: shorePlan().edges,
      options: { profile: 'PRACTICE', context: 'STATIONARY' },
    });
    expect(report.verdict).toBe('INCOMPLETE');
    expect(report.coverage.unprovable).toBeGreaterThan(0);
    expect(report.limitations.some((line) => line.includes('[rechnerisch bewertet]'))).toBe(true);
    expect(report.limitations.some((line) => line.includes('[mit Annahmen bewertet]'))).toBe(true);
    expect(report.limitations.some((line) => line.includes('[nicht überprüfbar]'))).toBe(true);
    expect(report.limitations.some((line) => line.includes(QUALIFIED_PERSONNEL_NOTICE))).toBe(true);
    expect(ENGINE_LIMITATIONS.length).toBeGreaterThanOrEqual(7);
  });

  it('ein 12-V-Plan bleibt COMPLIANT (kein unnötiger Vertrauensverlust)', () => {
    const report = verifyPlan({
      nodes: healthyDcPlan().nodes,
      edges: healthyDcPlan().edges,
      options: { profile: 'PRACTICE' },
    });
    expect(report.verdict).toBe('COMPLIANT');
    expect(report.events).toEqual([]);
    expect(report.skippedRules).toContain('NET-003-ac-model-scope');
  });

  it('aktiv verdrahteter Kombi-Wechselrichter (hasTransferSwitch) stuft changeover & backfeed als assumption-based ein, unverbunden bleibt unverifiable', () => {
    const base = shorePlan();
    // Unverbundener Kombi-WR darf NET-003 nicht herabstufen
    const withUnconnectedCombi: FixturePlan = {
      ...base,
      nodes: [
        ...base.nodes,
        {
          id: 'mp1',
          type: 'inverter',
          position: { x: 200, y: 0 },
          data: {
            label: 'MultiPlus',
            continuousPower: 1300,
            hasTransferSwitch: true,
            transferSwitchAmps: 16,
          },
        },
      ],
    };
    const checkUnconnected = checkAcModelScope(contextOf(withUnconnectedCombi));
    const unconnectedItems = checkUnconnected.events.flatMap((event) => event.details?.acScopeItems ?? []);
    expect(unconnectedItems.find((i) => i.id === 'changeover')?.assessment).toBe('unverifiable');
    expect(unconnectedItems.find((i) => i.id === 'backfeed')?.assessment).toBe('unverifiable');

    // Aktiv in Reihe verdrahteter Kombi-WR (shore → mp1:ac_in → tv)
    const wiredCombi: FixturePlan = {
      nodes: [
        { id: 'shore1', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'Landstrom' } },
        {
          id: 'mp1',
          type: 'inverter',
          position: { x: 200, y: 0 },
          data: {
            label: 'MultiPlus',
            continuousPower: 1300,
            hasTransferSwitch: true,
            transferSwitchAmps: 16,
          },
        },
        {
          id: 'tv1',
          type: 'consumer230v',
          position: { x: 400, y: 0 },
          data: { label: 'Steckdose', watts: 500 },
        },
      ],
      edges: [
        {
          id: 'e1',
          source: 'shore1',
          target: 'mp1',
          sourceHandle: 'plus',
          targetHandle: 'ac_in',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
        {
          id: 'e2',
          source: 'mp1',
          target: 'tv1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
      ],
    };
    const checkWired = checkAcModelScope(contextOf(wiredCombi));
    const wiredItems = checkWired.events.flatMap((event) => event.details?.acScopeItems ?? []);
    expect(wiredItems.find((i) => i.id === 'changeover')?.assessment).toBe('assumption-based');
    expect(wiredItems.find((i) => i.id === 'backfeed')?.assessment).toBe('assumption-based');
    expect(wiredItems.find((i) => i.id === 'two-pole-disconnect')?.assessment).toBe('unverifiable');
    for (const event of checkWired.events) {
      expect(event.message).toContain(QUALIFIED_PERSONNEL_NOTICE);
    }
  });

  it('unverbundene, unkonfigurierte oder umgangene transferSwitch bleibt unverifiable; aktiv verdrahtete verriegelte ATS stuft auf assumption-based herab', () => {
    const base = shorePlan();
    // 1. Unverbundene transferSwitch mit interlocked: true bleibt unverifiable
    const withUnconnectedAts: FixturePlan = {
      ...base,
      nodes: [
        ...base.nodes,
        {
          id: 'ats1',
          type: 'transferSwitch',
          position: { x: 200, y: 0 },
          data: { label: 'ATS', transferSwitchAmps: 16, interlocked: true },
        },
      ],
    };
    const unconnectedItems = checkAcModelScope(contextOf(withUnconnectedAts)).events.flatMap(
      (event) => event.details?.acScopeItems ?? []
    );
    expect(unconnectedItems.find((i) => i.id === 'changeover')?.assessment).toBe('unverifiable');
    expect(unconnectedItems.find((i) => i.id === 'backfeed')?.assessment).toBe('unverifiable');

    const buildWiredAtsPlan = (atsData: Record<string, unknown>, bypassEdge = false): FixturePlan => ({
      nodes: [
        { id: 'shore1', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'Landstrom' } },
        {
          id: 'inv1',
          type: 'inverter',
          position: { x: 0, y: 120 },
          data: { label: 'WR', continuousPower: 1500 },
        },
        {
          id: 'ats1',
          type: 'transferSwitch',
          position: { x: 200, y: 60 },
          data: { label: 'ATS', ...atsData },
        },
        {
          id: 'tv1',
          type: 'consumer230v',
          position: { x: 400, y: 60 },
          data: { label: 'Steckdose', watts: 600 },
        },
      ],
      edges: [
        {
          id: 'e1',
          source: 'shore1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_shore_in',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
        {
          id: 'e2',
          source: 'inv1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_inv_in',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
        {
          id: 'e3',
          source: 'ats1',
          target: 'tv1',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
        ...(bypassEdge
          ? [
              {
                id: 'e-bypass',
                source: 'inv1',
                target: 'tv1',
                sourceHandle: 'plus',
                targetHandle: 'plus',
                data: { edgeDomain: 'AC_230V' as const, crossSection: 2.5, length: 2 },
              },
            ]
          : []),
      ],
    });

    // 2. Aktiv verdrahtete ATS mit interlocked: true ⇒ assumption-based
    const validItems = checkAcModelScope(
      contextOf(buildWiredAtsPlan({ transferSwitchAmps: 16, interlocked: true }))
    ).events.flatMap((event) => event.details?.acScopeItems ?? []);
    expect(validItems.find((i) => i.id === 'changeover')?.assessment).toBe('assumption-based');
    expect(validItems.find((i) => i.id === 'backfeed')?.assessment).toBe('assumption-based');

    // 3. Aktiv verdrahtete ATS mit fehlendem interlocked (fail-closed) ⇒ unverifiable
    const omittedItems = checkAcModelScope(
      contextOf(buildWiredAtsPlan({ transferSwitchAmps: 16 }))
    ).events.flatMap((event) => event.details?.acScopeItems ?? []);
    expect(omittedItems.find((i) => i.id === 'changeover')?.assessment).toBe('unverifiable');
    expect(omittedItems.find((i) => i.id === 'backfeed')?.assessment).toBe('unverifiable');

    // 4. Aktiv verdrahtete ATS mit interlocked: false ⇒ unverifiable
    const falseItems = checkAcModelScope(
      contextOf(buildWiredAtsPlan({ transferSwitchAmps: 16, interlocked: false }))
    ).events.flatMap((event) => event.details?.acScopeItems ?? []);
    expect(falseItems.find((i) => i.id === 'changeover')?.assessment).toBe('unverifiable');
    expect(falseItems.find((i) => i.id === 'backfeed')?.assessment).toBe('unverifiable');

    // 5. Aktiv verdrahtete ATS mit Umgehung (multiple-sources Konflikt) ⇒ unverifiable
    const bypassedItems = checkAcModelScope(
      contextOf(buildWiredAtsPlan({ transferSwitchAmps: 16, interlocked: true }, true))
    ).events.flatMap((event) => event.details?.acScopeItems ?? []);
    expect(bypassedItems.find((i) => i.id === 'changeover')?.assessment).toBe('unverifiable');
    expect(bypassedItems.find((i) => i.id === 'backfeed')?.assessment).toBe('unverifiable');
  });

  it('kurzgeschlossene ATS-Eingänge, Rückspeisung auf ac_out und ungültige Zielhandles liefern hasModeledTransferDevice = false und halten NET-003 auf unverifiable', () => {
    const baseNodes: FixturePlan['nodes'] = [
      { id: 'shore1', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'Landstrom' } },
      {
        id: 'inv1',
        type: 'inverter',
        position: { x: 0, y: 120 },
        data: { label: 'WR', continuousPower: 1500 },
      },
      {
        id: 'ats1',
        type: 'transferSwitch',
        position: { x: 200, y: 60 },
        data: { label: 'ATS', transferSwitchAmps: 16, interlocked: true },
      },
      {
        id: 'tv1',
        type: 'consumer230v',
        position: { x: 400, y: 60 },
        data: { label: 'Steckdose', watts: 600 },
      },
    ];

    const assertUnverifiable = (plan: FixturePlan): void => {
      expect(hasModeledTransferDevice(plan.nodes, plan.edges)).toBe(false);
      const items = checkAcModelScope(contextOf(plan)).events.flatMap(
        (event) => event.details?.acScopeItems ?? []
      );
      expect(items.find((i) => i.id === 'changeover')?.assessment).toBe('unverifiable');
      expect(items.find((i) => i.id === 'backfeed')?.assessment).toBe('unverifiable');
    };

    // 1. Zwei Quellen auf ats1:ac_shore_in
    assertUnverifiable({
      nodes: baseNodes,
      edges: [
        {
          id: 'e1',
          source: 'shore1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_shore_in',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
        {
          id: 'e2',
          source: 'inv1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_shore_in',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
        {
          id: 'e3',
          source: 'ats1',
          target: 'tv1',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
      ],
    });

    // 2. Zwei Quellen über getrennte Sicherungen auf ats1:ac_inv_in
    assertUnverifiable({
      nodes: [
        ...baseNodes,
        { id: 'f1', type: 'fuse', position: { x: 100, y: 0 }, data: { label: 'F1' } },
        { id: 'f2', type: 'fuse', position: { x: 100, y: 120 }, data: { label: 'F2' } },
      ],
      edges: [
        {
          id: 'e1',
          source: 'shore1',
          target: 'f1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
        {
          id: 'e2',
          source: 'f1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_inv_in',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
        {
          id: 'e3',
          source: 'inv1',
          target: 'f2',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
        {
          id: 'e4',
          source: 'f2',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_inv_in',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
        {
          id: 'e5',
          source: 'ats1',
          target: 'tv1',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
      ],
    });

    // 3. Externe Quelle rückgespeist auf ats1:ac_out
    assertUnverifiable({
      nodes: baseNodes,
      edges: [
        {
          id: 'e1',
          source: 'shore1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_out',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
        {
          id: 'e2',
          source: 'ats1',
          target: 'tv1',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
      ],
    });

    // 4. Einzelne Quelle über unbekanntes Zielhandle (kein gültiger ATS-Eingang)
    assertUnverifiable({
      nodes: baseNodes,
      edges: [
        {
          id: 'e1',
          source: 'shore1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'unknown_in',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
        {
          id: 'e2',
          source: 'ats1',
          target: 'tv1',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
        },
      ],
    });
  });
});
