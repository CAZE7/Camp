import { describe, expect, it } from 'vitest';
import type { Edge, Node } from '../../lib/domain/graph';
import type { CableEdgeData } from '../../lib/domain/cableEdgeData';
import { performAutoWiring } from '../../lib/autoWire';
import { verifyPlan } from '../../lib/verify';
import { calculateEdgeVoltageDrop, resolveEffectiveCableLengthM } from '../../lib/verify/physics';
import { routeAllCables } from '../edges/utils/routeAll';
import { computeCableRouteFinalValidation } from '../edges/utils/cableRouteStore';
import { evaluateCableEdge, hasVoltageDropError } from '../edges/utils/voltageDrop';
import { buildBom } from './utils/bom';
import {
  resolveExportLabelPositions,
  WATERMARK_STRIP_GAP,
  WATERMARK_STRIP_HEIGHT,
  watermarkBadgeLayout,
  type ExportLabelBox,
  type ExportRect,
} from './utils/exportPlanImage';
import {
  TEMPLATE_AUTARK,
  TEMPLATE_AUTARK_24V,
  TEMPLATE_AUTARK_48V,
  TEMPLATE_EBL_RETROFIT,
  TEMPLATE_KASTENWAGEN,
  TEMPLATE_MINIMALIST,
  TEMPLATE_NVS_230V,
  TEMPLATE_POWERSTATION_HYBRID,
} from './templates';

const ALL_SHIPPED_TEMPLATES = [
  ['minimalist', TEMPLATE_MINIMALIST],
  ['kastenwagen', TEMPLATE_KASTENWAGEN],
  ['autark', TEMPLATE_AUTARK],
  ['autark-24v', TEMPLATE_AUTARK_24V],
  ['autark-48v', TEMPLATE_AUTARK_48V],
  ['nvs-230v', TEMPLATE_NVS_230V],
  ['ebl-retrofit', TEMPLATE_EBL_RETROFIT],
  ['powerstation-hybrid', TEMPLATE_POWERSTATION_HYBRID],
] as const;

/**
 * Exakter Reproduktions-Testfall aus den Anforderungen:
 * Vorlage „Autarker Kastenwagen“ mit 200 Ah LiFePO4 (12,8 V), 100 A Class-T auf 70 mm²
 * (0,1 m vom Pol), 400 W Solar (36 V, 11,1 A) + MPPT 150/35, Starterbatterie + 30 A Booster,
 * Hauptschalter, Smart Shunt, Plus-/Minus-Sammelschiene, Massepunkt, Sicherungskasten,
 * Kompressorkühlschrank, LED-Beleuchtung, USB-/12-V-Steckdosen (18 W), Wasserpumpe,
 * 500 W Wechselrichter, 230-V-Steckdose.
 */
function buildKastenwagenReproPlan(): { nodes: Node[]; edges: Edge<CableEdgeData>[] } {
  const nodes: Node[] = TEMPLATE_KASTENWAGEN.nodes.map((node) => {
    const cloned = { ...node, position: { ...node.position }, data: { ...node.data } };
    if (cloned.id === 'battery-1') {
      cloned.data = {
        ...cloned.data,
        label: '200Ah LiFePO4 (12,8V)',
        capacity: 200,
        nominalVoltage: 12.8,
        chemistry: 'LiFePO4',
        hasInternalBms: true,
        bmsContinuousDischarge: 150,
      };
    } else if (cloned.id === 'solar-1') {
      cloned.data = {
        ...cloned.data,
        label: '400W Solar (36V, 11,1A)',
        watts: 400,
        vmp: 36,
        voc: 44,
        amps: 11.1,
        isc: 11.8,
      };
    } else if (cloned.id === 'charger-1') {
      cloned.data = {
        ...cloned.data,
        label: 'MPPT 150/35',
        amps: 35,
        maxPvVoltage: 150,
        maxPvIsc: 40,
      };
    } else if (cloned.id === 'inverter-1') {
      cloned.data = {
        ...cloned.data,
        label: '500W Wechselrichter',
        watts: 500,
        continuousPower: 500,
      };
    }
    return cloned;
  });

  // Hauptschalter + USB-/12-V-Steckdosen (18 W) ergänzen, falls noch nicht enthalten
  nodes.push(
    {
      id: 'mainswitch-1',
      type: 'mainSwitch',
      position: { x: 80, y: 860 },
      data: { label: 'Batterie-Hauptschalter', rating: 250 },
    },
    {
      id: 'cons-usb',
      type: 'consumer',
      position: { x: 1040, y: 820 },
      data: { label: 'USB-/12-V-Steckdosen', watts: 18, hours: 4 },
    }
  );

  const edges: Edge<CableEdgeData>[] = TEMPLATE_KASTENWAGEN.edges.map((edge) => {
    const cloned: Edge<CableEdgeData> = { ...edge, data: { ...(edge.data ?? {}) } };
    if (cloned.id === 'e-batt-plus') {
      cloned.data = {
        ...cloned.data,
        crossSection: 70,
        fuseSize: 100,
        fuseType: 'classT',
        fuseOffset: 0.1,
        length: 0.5,
      };
    } else if (cloned.id === 'e-solar-charger') {
      cloned.data = {
        ...cloned.data,
        fuseType: 'pv10x38',
      };
    }
    return cloned;
  });

  return { nodes, edges };
}

function runAutoWireWithRoutedLengths(nodes: Node[], edges: Edge<CableEdgeData>[]) {
  const pass1 = performAutoWiring(nodes, edges);
  expect(pass1).not.toBeNull();
  const routes1 = routeAllCables(pass1!.nodes, pass1!.edges);
  const routeLengthPxByEdgeId: Record<string, number> = {};
  for (const [edgeId, path] of routes1.entries()) {
    if (Number.isFinite(path.length) && path.length > 0) {
      routeLengthPxByEdgeId[edgeId] = path.length;
    }
  }
  const wired = performAutoWiring(nodes, edges, { routeLengthPxByEdgeId });
  expect(wired).not.toBeNull();
  const routes = routeAllCables(wired!.nodes, wired!.edges);
  const finalRouteLengthPxByEdgeId: Record<string, number> = {};
  for (const [edgeId, path] of routes.entries()) {
    finalRouteLengthPxByEdgeId[edgeId] = path.length;
  }
  return { wired: wired!, routes, routeLengthPxByEdgeId: finalRouteLengthPxByEdgeId };
}

describe('Planer-Regression: Spannungsfall-SSoT, Hauptsicherung, Vorlagen-Routing & PNG-Export', () => {
  it('Akzeptanzkriterium 1: Kastenwagen-Repro nach AutoWire hat 0 kritische Fehler, keine ΔU > 3 %, behält 100 A Class T auf 70 mm² (0,1 m) und 0 Routing-Verstöße', () => {
    const { nodes, edges } = buildKastenwagenReproPlan();
    const { wired, routes, routeLengthPxByEdgeId } = runAutoWireWithRoutedLengths(nodes, edges);

    // 1. Hauptsicherung bleibt 100 A Class T auf 70 mm² (0,1 m Polabstand)
    const mainFuseEdge = wired.edges.find(
      (e) => e.source === 'battery-1' && e.sourceHandle?.includes('plus')
    );
    expect(mainFuseEdge).toBeDefined();
    expect(mainFuseEdge?.data?.crossSection).toBe(70);
    expect(mainFuseEdge?.data?.fuseSize).toBe(100);
    expect(mainFuseEdge?.data?.fuseType).toBe('classT');
    expect(mainFuseEdge?.data?.fuseOffset).toBe(0.1);

    // 2. Keine kritischen Sicherheitsverstöße im Prüfbericht
    const verification = verifyPlan({
      nodes: wired.nodes,
      edges: wired.edges,
      routeLengthPxByEdgeId,
    });
    const criticalViolations = verification.events.filter(
      (e) => e.kind === 'VIOLATION' && e.severity === 'CRITICAL_SAFETY'
    );
    expect(criticalViolations).toEqual([]);

    // 3. Keine Spannungsfall-Warnung > 3 % (DC/Solar) bzw. > 2 % (AC) im Kabelplan & Prüfbericht
    const bom = buildBom({ nodes: wired.nodes, edges: wired.edges, waterNodes: [], waterEdges: [] }, (id) =>
      routes.get(id)
    );
    const overLimitRows = (bom.cableSchedule ?? []).filter(
      (row) => (row.voltageDropPercent ?? 0) > (row.domain === 'AC_230V' ? 2 : 3)
    );
    expect(overLimitRows).toEqual([]);
    const vdrViolations = verification.events.filter(
      (e) => e.kind === 'VIOLATION' && e.ruleId.startsWith('VDR-')
    );
    expect(vdrViolations).toEqual([]);

    // 4. 0 Routing-Verstöße und 0 unvollständige/gelöste Routen
    const routingValidation = computeCableRouteFinalValidation(wired.nodes, wired.edges, routes);
    expect(routingValidation.status).toBe('VALID');
    expect(routingValidation.violations).toEqual([]);
  });

  it('Bug 2 Hinweis: Wenn AutoWire eine zu kleine Nutzer-Leitung/Sicherung vergrößern muss, wird dies als Hinweis gemeldet', () => {
    const nodes: Node[] = [
      {
        id: 'bat1',
        type: 'battery',
        position: { x: 80, y: 200 },
        data: {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          nominalVoltage: 12.8,
          chemistry: 'LiFePO4',
        },
      },
      {
        id: 'bus-p',
        type: 'busbar',
        position: { x: 380, y: 200 },
        data: { label: 'Plus-Schiene', rating: 250 },
      },
      {
        id: 'fusebox-1',
        type: 'fuse',
        position: { x: 560, y: 200 },
        data: { label: 'Sicherungskasten', rating: 60 },
      },
      {
        id: 'load1',
        type: 'consumer',
        position: { x: 840, y: 200 },
        data: { label: 'Kompressorkühlbox', watts: 240, hours: 6 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-user-thin',
        source: 'fusebox-1',
        sourceHandle: 'plus',
        target: 'load1',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { crossSection: 1.5, fuseSize: 5, length: 4, autoWired: false },
      },
    ];

    const wired = performAutoWiring(nodes, edges);
    expect(wired).not.toBeNull();
    const updated = wired!.edges.find((e) => e.id === 'e-user-thin');
    expect(Number(updated?.data?.crossSection)).toBeGreaterThan(1.5);
    expect(Number(updated?.data?.fuseSize)).toBeGreaterThan(5);
    expect(
      wired!.report.conflicts.some((c) => c.kind === 'upsized-user-edge' && c.edgeIds.includes('e-user-thin'))
    ).toBe(true);
  });

  it('Akzeptanzkriterium 2: Kabelplan, Schaltbild und Single-Source-of-Truth-Physik liefern für jede Leitung denselben Spannungsfallwert', () => {
    const { wired, routes } = runAutoWireWithRoutedLengths(
      TEMPLATE_KASTENWAGEN.nodes,
      TEMPLATE_KASTENWAGEN.edges
    );
    const bom = buildBom({ nodes: wired.nodes, edges: wired.edges, waterNodes: [], waterEdges: [] }, (id) =>
      routes.get(id)
    );
    const nodeById = new Map(wired.nodes.map((n) => [n.id, n]));

    for (const row of bom.cableSchedule ?? []) {
      if (row.voltageDropPercent === null) continue;
      const edge = wired.edges.find((e) => e.id === row.edgeId)!;
      const src = nodeById.get(edge.source);
      const tgt = nodeById.get(edge.target);
      const routedPx = routes.get(edge.id)?.length;

      // 1. SSoT-Länge aus lib/verify/physics.ts
      const ssotLength = resolveEffectiveCableLengthM({
        rawLength: edge.data?.length,
        lengthIsAssumption: edge.data?.lengthIsAssumption === true,
        routeLengthPx: routedPx,
        sourcePosition: src?.position,
        targetPosition: tgt?.position,
        fallbackMeters: 1,
      });

      // 2. Schaltbild-Bewertung (CableEdge → evaluateCableEdge + hasVoltageDropError)
      const evaluation = evaluateCableEdge({
        edge,
        sourceNode: src,
        targetNode: tgt,
        nodes: wired.nodes,
        edges: wired.edges,
        routeLengthPx: routedPx,
        operatingCurrent: row.currentA,
      });
      expect(evaluation.length).toBeCloseTo(ssotLength.lengthM ?? 1, 6);

      // 3. Direkter SSoT-Abgleich mit calculateEdgeVoltageDrop (70 °C, Hin- und Rückleiter k=2)
      const schaltbild = hasVoltageDropError({
        isAC: evaluation.isAC,
        I: evaluation.I,
        length: evaluation.length,
        crossSection: evaluation.crossSection,
        sysVoltage: evaluation.sysVoltage,
        cumulativeDropVolts: 0,
      });
      const physicsSsot = calculateEdgeVoltageDrop({
        isAC: evaluation.isAC,
        currentA: evaluation.I,
        lengthM: ssotLength.lengthM ?? 1,
        crossSectionMm2: evaluation.crossSection,
        nominalVoltageV: evaluation.sysVoltage,
        cumulativeDropVolts: 0,
      });
      expect(schaltbild.totalDropPercentage).toBeCloseTo(physicsSsot.totalDropPercentage, 10);
      expect(schaltbild.hasDropError).toBe(physicsSsot.hasDropError);
    }
  });

  it.each(ALL_SHIPPED_TEMPLATES)(
    'Akzeptanzkriterium 3: Vorlage „%s“ besteht geladen UND nach AutoWire mit 0 kritischen Fehlern und 0 Routing-Verstößen',
    (_name, template) => {
      // Direkt nach dem Laden
      const rawRoutes = routeAllCables(template.nodes, template.edges);
      const rawRouting = computeCableRouteFinalValidation(template.nodes, template.edges, rawRoutes);
      expect(rawRouting.status).toBe('VALID');
      expect(rawRouting.violations).toEqual([]);

      const rawRouteLen: Record<string, number> = {};
      for (const [id, r] of rawRoutes.entries()) rawRouteLen[id] = r.length;
      const rawVerify = verifyPlan({
        nodes: template.nodes,
        edges: template.edges,
        routeLengthPxByEdgeId: rawRouteLen,
      });
      expect(
        rawVerify.events.filter((e) => e.kind === 'VIOLATION' && e.severity === 'CRITICAL_SAFETY')
      ).toEqual([]);

      // Nach „Automatisch verbinden“ (AutoWire)
      const { wired, routes, routeLengthPxByEdgeId } = runAutoWireWithRoutedLengths(
        template.nodes,
        template.edges
      );
      const wiredRouting = computeCableRouteFinalValidation(wired.nodes, wired.edges, routes);
      expect(wiredRouting.status).toBe('VALID');
      expect(wiredRouting.violations).toEqual([]);

      const wiredVerify = verifyPlan({
        nodes: wired.nodes,
        edges: wired.edges,
        routeLengthPxByEdgeId,
      });
      expect(
        wiredVerify.events.filter((e) => e.kind === 'VIOLATION' && e.severity === 'CRITICAL_SAFETY')
      ).toEqual([]);
    }
  );

  describe('Akzeptanzkriterium 4: Negativtests bleiben rot (Sicherheitsregeln nicht abgeschwächt)', () => {
    it('meldet eine absichtlich zu dünne Leitung (1,5 mm² für 20 A über 5 m) weiterhin als CRITICAL_SAFETY', () => {
      const nodes: Node[] = [
        {
          id: 'bat1',
          type: 'battery',
          position: { x: 80, y: 120 },
          data: {
            label: 'Aufbaubatterie',
            role: 'house',
            capacity: 200,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            hasInternalBms: true,
            bmsContinuousDischarge: 150,
            internalResistance: 10,
          },
        },
        {
          id: 'load1',
          type: 'consumer',
          position: { x: 480, y: 120 },
          data: { label: '256W-Verbraucher (20 A)', watts: 256, hours: 2 },
        },
        {
          id: 'gnd1',
          type: 'ground',
          position: { x: 80, y: 320 },
          data: { label: 'Massepunkt' },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        {
          id: 'e-thin-plus',
          source: 'bat1',
          sourceHandle: 'plus',
          target: 'load1',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: { crossSection: 1.5, length: 5, fuseSize: 25, fuseType: 'ato', fuseOffset: 0.1 },
        },
        {
          id: 'e-thin-minus',
          source: 'load1',
          sourceHandle: 'minus',
          target: 'bat1',
          targetHandle: 'minus',
          type: 'cableEdge',
          data: { crossSection: 1.5, length: 5 },
        },
        {
          id: 'e-gnd',
          source: 'bat1',
          sourceHandle: 'minus',
          target: 'gnd1',
          targetHandle: 'minus',
          type: 'cableEdge',
          data: { crossSection: 16, length: 0.5 },
        },
      ];

      const report = verifyPlan({ nodes, edges });
      const critical = report.events.filter(
        (e) => e.kind === 'VIOLATION' && e.severity === 'CRITICAL_SAFETY'
      );
      expect(critical.length).toBeGreaterThan(0);
      expect(critical.some((e) => e.ruleId === 'AMP-001-ib-in-iz')).toBe(true);
      const drop = calculateEdgeVoltageDrop({
        isAC: false,
        currentA: 20,
        lengthM: 5,
        crossSectionMm2: 1.5,
        nominalVoltageV: 12.8,
      });
      expect(drop.hasDropError).toBe(true);
      expect(drop.totalDropPercentage).toBeGreaterThan(20);
    });

    it('meldet eine fehlende Hauptsicherung an der Batterie weiterhin als CRITICAL_SAFETY', () => {
      const nodes: Node[] = [
        {
          id: 'bat1',
          type: 'battery',
          position: { x: 80, y: 120 },
          data: {
            label: 'Aufbaubatterie',
            role: 'house',
            capacity: 200,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            hasInternalBms: true,
            bmsContinuousDischarge: 150,
            internalResistance: 10,
          },
        },
        {
          id: 'bus-p',
          type: 'busbar',
          position: { x: 380, y: 120 },
          data: { label: 'Plus-Schiene', rating: 250 },
        },
        {
          id: 'load1',
          type: 'consumer',
          position: { x: 680, y: 120 },
          data: { label: 'Kühlbox', watts: 60, hours: 8 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        {
          id: 'e-unfused-main',
          source: 'bat1',
          sourceHandle: 'plus',
          target: 'bus-p',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: { crossSection: 50, length: 0.5 }, // bewusst OHNE fuseSize!
        },
        {
          id: 'e-load-plus',
          source: 'bus-p',
          sourceHandle: 'plus',
          target: 'load1',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: { crossSection: 4, length: 2, fuseSize: 10, fuseType: 'ato' },
        },
        {
          id: 'e-load-minus',
          source: 'load1',
          sourceHandle: 'minus',
          target: 'bat1',
          targetHandle: 'minus',
          type: 'cableEdge',
          data: { crossSection: 4, length: 2 },
        },
      ];

      const report = verifyPlan({ nodes, edges });
      const missingMainFuse = report.events.filter(
        (e) =>
          e.kind === 'VIOLATION' &&
          e.severity === 'CRITICAL_SAFETY' &&
          e.ruleId === 'AMP-003-source-protection-position'
      );
      expect(missingMainFuse.length).toBeGreaterThan(0);
    });
  });

  it('Akzeptanzkriterium 5: PNG-Export des Repro-Plans hat 0 paarweise Label-Überlappungen und Wasserzeichen im eigenen unteren Randstreifen', () => {
    const { nodes, edges } = buildKastenwagenReproPlan();
    const { wired, routes } = runAutoWireWithRoutedLengths(nodes, edges);

    // Realistische Label-Boxen (wie im DOM gerendert: ~132 × 24 px) aus den gerouteten Kanten
    const labelBoxes: ExportLabelBox[] = [];
    for (const [edgeId, path] of routes.entries()) {
      labelBoxes.push({
        id: edgeId,
        x: path.labelX,
        y: path.labelY,
        width: 132,
        height: 24,
      });
    }

    const nodeRects: ExportRect[] = wired.nodes.map((n) => ({
      left: n.position.x,
      top: n.position.y,
      right: n.position.x + 192,
      bottom: n.position.y + 100,
    }));

    const resolved = resolveExportLabelPositions(labelBoxes, nodeRects);
    const placedRects = labelBoxes.map((b) => {
      const p = resolved.get(b.id)!;
      return {
        id: b.id,
        left: p.x - b.width / 2,
        top: p.y - b.height / 2,
        right: p.x + b.width / 2,
        bottom: p.y + b.height / 2,
      };
    });

    // 0 paarweise Bounding-Box-Überlappungen zwischen allen Kabelbeschriftungen
    let overlapCount = 0;
    for (let i = 0; i < placedRects.length; i += 1) {
      for (let j = i + 1; j < placedRects.length; j += 1) {
        const a = placedRects[i]!;
        const b = placedRects[j]!;
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) {
          overlapCount += 1;
        }
      }
    }
    expect(overlapCount).toBe(0);

    // Wasserzeichen liegt streng im unteren Randstreifen unterhalb aller Bauteile (0 Überdeckungen)
    const minX = Math.min(...nodeRects.map((r) => r.left));
    const minY = Math.min(...nodeRects.map((r) => r.top));
    const maxX = Math.max(...nodeRects.map((r) => r.right));
    const maxY = Math.max(...nodeRects.map((r) => r.bottom));
    const bounds = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    const wm = watermarkBadgeLayout(bounds);

    expect(wm.top).toBeGreaterThanOrEqual(maxY + WATERMARK_STRIP_GAP);
    expect(wm.height).toBe(WATERMARK_STRIP_HEIGHT);
    const wmRect: ExportRect = {
      left: wm.left,
      top: wm.top,
      right: wm.left + wm.width,
      bottom: wm.top + wm.height,
    };
    const coveredNodes = nodeRects.filter(
      (n) => n.left < wmRect.right && n.right > wmRect.left && n.top < wmRect.bottom && n.bottom > wmRect.top
    );
    expect(coveredNodes).toEqual([]);
  });
});
