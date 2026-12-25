/**
 * lib/water/verifyWater.ts — Reine Hydraulik- und Winterfestigkeitsprüfung für den Wasserplan.
 *
 * Schichtenregel (ADR-0008 / ARCHITECTURE-RULES Regel A, B, M):
 * - Keine Imports aus `components/`, `store/`, `app/` oder `@xyflow/react`.
 * - Deterministisch (sortierte IDs, keine Zufallszahlen).
 * - Regel M: Fehlende Parameter (Tankvolumen, Fördermenge, Abschaltdruck,
 *   Boiler-Maximaldruck, Rohr-Innendurchmesser) werden explizit als
 *   offene Prüflücken gemeldet — niemals still durch Defaults ersetzt.
 */

import type { Node } from '../domain/graph';
import { safeText } from '../safeText';
import { VDE_INVERTER_EFFICIENCY } from '../vde-standards';
import {
  MIN_GRAY_DRAIN_DIAMETER_MM,
  MIN_GRAY_TO_FRESH_RATIO,
  WATER_PIPE_INNER_DIAMETERS,
  type BoilerHeatSource,
  type WaterFinding,
  type WaterPipeGraphEdge,
  type WaterPipeType,
  type WaterVerificationInput,
  type WaterVerificationReport,
} from './types';

const FALLBACK_SYSTEM_VOLTAGE = 12.8;

function readPositiveNumber(data: Record<string, unknown> | undefined, field: string): number | null {
  const raw = data?.[field];
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return null;
  return raw;
}

function readNodeLabel(node: Node | undefined, fallback: string): string {
  const raw = (node?.data as Record<string, unknown> | undefined)?.label;
  if (typeof raw === 'string' && raw.trim() !== '') return raw.trim();
  return fallback;
}

function formatDe(value: number, decimals = 1): string {
  if (Number.isInteger(value) && decimals === 0) return String(value);
  return value.toFixed(decimals).replace(/\.0$/, '').replace('.', ',');
}

/**
 * Ermittelt den effektiven Rohrtyp einer Wasserkante:
 * Explizites `data.pipeType` gewinnt; ansonsten Ableitung aus dem Quell-Bauteil.
 */
export function resolveWaterPipeType(
  edge: WaterPipeGraphEdge,
  nodeById: ReadonlyMap<string, Node>
): WaterPipeType {
  const explicit = edge.data?.pipeType;
  if (explicit === 'fresh' || explicit === 'hot' || explicit === 'gray') {
    return explicit;
  }
  const sourceNode = nodeById.get(edge.source);
  const targetNode = nodeById.get(edge.target);
  if (
    sourceNode?.type === 'sink' ||
    sourceNode?.type === 'shower' ||
    sourceNode?.type === 'grayWaterTank' ||
    targetNode?.type === 'grayWaterTank'
  ) {
    return 'gray';
  }
  if (sourceNode?.type === 'boiler' || sourceNode?.type === 'mixingValve') {
    return 'hot';
  }
  return 'fresh';
}

/**
 * Empfohlener Mindest-Innendurchmesser (mm) für eine Druckleitung
 * in Abhängigkeit von der Pumpen-Fördermenge (L/min).
 *
 * Physikalische Grundlage: Strömungsgeschwindigkeit v = Q / A ≤ 2,0 m/s
 * (plus praxisübliche Camper-Staffelung: bis 10 L/min ≥ 10 mm,
 * > 10 bis 15 L/min ≥ 12 mm, > 15 L/min ≥ 16 mm).
 */
export function recommendedPressureDiameterMm(flowRateLpm: number): number {
  if (flowRateLpm > 15) return 16;
  if (flowRateLpm > 10) return 12;
  return 10;
}

/** Prüft, ob ein elektrischer Knoten nach Label wie eine Wasserpumpe wirkt. */
export function isLikelyWaterPumpConsumer(node: Node): boolean {
  if (node.type !== 'consumer' && node.type !== 'consumer230v') return false;
  const label = safeText((node.data as Record<string, unknown> | undefined)?.label).toLowerCase();
  return (
    label.includes('wasserpumpe') ||
    label.includes('druckpumpe') ||
    label.includes('trinkwasserpumpe') ||
    label.includes('seaflo') ||
    label.includes('shurflo') ||
    /\bpumpe\b/.test(label)
  );
}

/** Prüft, ob ein elektrischer Knoten nach Label wie ein elektrischer Boiler wirkt. */
export function isLikelyElectricBoilerConsumer(node: Node): boolean {
  if (node.type !== 'consumer' && node.type !== 'consumer230v') return false;
  const label = safeText((node.data as Record<string, unknown> | undefined)?.label).toLowerCase();
  return label.includes('boiler') || label.includes('warmwasser');
}

/** Prüft, ob ein Boiler elektrisch betrieben wird (12 V oder 230 V). */
export function isElectricBoilerHeatSource(
  heatSource: unknown
): heatSource is 'electric_12v' | 'electric_230v' {
  return heatSource === 'electric_12v' || heatSource === 'electric_230v';
}

/** Berechnet den täglichen Ah-Bedarf eines gekoppelten Wasser-Bauteils (Pumpe oder E-Boiler). */
export function syncedWaterNodeDailyAh(node: Node, systemVoltage: number): number {
  const data = node.data as Record<string, unknown> | undefined;
  if (data?.syncToEnergyBalance !== true) return 0;
  const watts = readPositiveNumber(data, 'watts');
  const dutyMinutes = readPositiveNumber(data, 'dailyDutyMinutes');
  if (watts === null || dutyMinutes === null) return 0;
  const voltage =
    Number.isFinite(systemVoltage) && systemVoltage > 0 ? systemVoltage : FALLBACK_SYSTEM_VOLTAGE;
  const hours = Math.min(24, dutyMinutes / 60);

  if (node.type === 'pump') {
    return (watts / voltage) * hours;
  }
  if (node.type === 'boiler') {
    const heatSource = data.boilerHeatSource as BoilerHeatSource | undefined;
    if (heatSource === 'electric_12v') {
      return (watts / voltage) * hours;
    }
    if (heatSource === 'electric_230v') {
      return ((watts / voltage) * hours) / VDE_INVERTER_EFFICIENCY;
    }
  }
  return 0;
}

/** BFS-Erreichbarkeit über gerichtete Wasserkanten. */
function canReach(
  startIds: readonly string[],
  targetType: string,
  outgoing: ReadonlyMap<string, readonly string[]>,
  nodeById: ReadonlyMap<string, Node>,
  blockedTypes?: ReadonlySet<string>
): boolean {
  const visited = new Set<string>(startIds);
  const queue = [...startIds];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const neighbors = outgoing.get(current) ?? [];
    for (const next of neighbors) {
      if (visited.has(next)) continue;
      const nextNode = nodeById.get(next);
      if (!nextNode) continue;
      if (nextNode.type === targetType) return true;
      if (blockedTypes && nextNode.type && blockedTypes.has(nextNode.type)) continue;
      visited.add(next);
      queue.push(next);
    }
  }
  return false;
}

/**
 * Prüft einen Wasserplan auf Komponenten-Reihenfolge, Tankverhältnis,
 * Rohrdurchmesser, Boiler-Druckgrenze, Warmwassertrennung, Frostschutz
 * und doppelte Pumpen-/Boiler-Lasten im Elektrikplan.
 */
export function verifyWaterPlan(input: WaterVerificationInput): WaterVerificationReport {
  const nodes = [...input.waterNodes].sort((a, b) => a.id.localeCompare(b.id));
  const edges = [...input.waterEdges].sort((a, b) => a.id.localeCompare(b.id));
  const electricNodes = input.electricNodes ?? [];
  const sysVoltage =
    typeof input.systemVoltage === 'number' && Number.isFinite(input.systemVoltage) && input.systemVoltage > 0
      ? input.systemVoltage
      : FALLBACK_SYSTEM_VOLTAGE;

  const findings: WaterFinding[] = [];
  const nodeById = new Map<string, Node>();
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();

  for (const node of nodes) {
    nodeById.set(node.id, node);
  }
  for (const edge of edges) {
    const out = outgoing.get(edge.source) ?? [];
    out.push(edge.target);
    outgoing.set(edge.source, out);

    const inc = incoming.get(edge.target) ?? [];
    inc.push(edge.source);
    incoming.set(edge.target, inc);
  }

  const freshTanks = nodes.filter((n) => n.type === 'freshWaterTank');
  const grayTanks = nodes.filter((n) => n.type === 'grayWaterTank');
  const pumps = nodes.filter((n) => n.type === 'pump');
  const accumulators = nodes.filter((n) => n.type === 'accumulator');
  const preFilters = nodes.filter((n) => n.type === 'preFilter');
  const boilers = nodes.filter((n) => n.type === 'boiler');
  const frostDrains = nodes.filter((n) => n.type === 'frostDrain');
  const fixtures = nodes.filter((n) => n.type === 'sink' || n.type === 'shower');

  // ── 1. Tankgrößen & Verhältnis Grauwasser / Frischwasser ──────────────────
  let freshTotalLiters = 0;
  let freshHasMissing = false;
  for (const tank of freshTanks) {
    const liters = readPositiveNumber(tank.data as Record<string, unknown> | undefined, 'capacityLiters');
    if (liters === null) {
      freshHasMissing = true;
      findings.push({
        id: `water-tank-capacity-missing-${tank.id}`,
        ruleId: 'WATER-TANK-CAPACITY-MISSING',
        severity: 'info',
        category: 'estimation',
        title: 'Frischwassertank-Volumen fehlt',
        message: `Am Frischwassertank „${readNodeLabel(tank, 'Frischwassertank')}“ ist kein Volumen in Litern eingetragen. Das Tankverhältnis kann erst nach Eingabe geprüft werden.`,
        focusId: tank.id,
        focusType: 'node',
        measuredValue: 'nicht angegeben',
        expectedValue: 'Volumen in L eintragen',
        unit: 'L',
        remedy: 'Tankvolumen im Inspektor eintragen (z. B. 100 L).',
        unverified: true,
      });
    } else {
      freshTotalLiters += liters;
    }
  }

  let grayTotalLiters = 0;
  let grayHasMissing = false;
  for (const tank of grayTanks) {
    const liters = readPositiveNumber(tank.data as Record<string, unknown> | undefined, 'capacityLiters');
    if (liters === null) {
      grayHasMissing = true;
      findings.push({
        id: `water-tank-capacity-missing-${tank.id}`,
        ruleId: 'WATER-TANK-CAPACITY-MISSING',
        severity: 'info',
        category: 'estimation',
        title: 'Abwassertank-Volumen fehlt',
        message: `Am Abwassertank „${readNodeLabel(tank, 'Abwassertank')}“ ist kein Volumen in Litern eingetragen. Das Tankverhältnis kann erst nach Eingabe geprüft werden.`,
        focusId: tank.id,
        focusType: 'node',
        measuredValue: 'nicht angegeben',
        expectedValue: 'Volumen in L eintragen',
        unit: 'L',
        remedy: 'Tankvolumen im Inspektor eintragen (z. B. 80 L).',
        unverified: true,
      });
    } else {
      grayTotalLiters += liters;
    }
  }

  const freshLiters = freshTanks.length > 0 && !freshHasMissing ? freshTotalLiters : null;
  const grayLiters = grayTanks.length > 0 && !grayHasMissing ? grayTotalLiters : null;
  let tankRatioPercent: number | null = null;
  let tankRatioOk: boolean | null = null;

  if (freshLiters !== null && grayLiters !== null && freshLiters > 0) {
    const ratio = grayLiters / freshLiters;
    tankRatioPercent = Math.round(ratio * 100);
    tankRatioOk = ratio >= MIN_GRAY_TO_FRESH_RATIO;
    if (!tankRatioOk) {
      const targetGray = grayTanks[0];
      findings.push({
        id: `water-tank-ratio-${targetGray?.id ?? 'system'}`,
        ruleId: 'WATER-TANK-RATIO',
        severity: 'warning',
        category: 'topology',
        title: 'Abwassertank unterdimensioniert (< 70 %)',
        message: `Das Abwasservolumen (${formatDe(grayLiters, 0)} L) entspricht nur ${tankRatioPercent} % des Frischwassertanks (${formatDe(freshLiters, 0)} L). Empfohlen sind mindestens 70 % (${formatDe(Math.ceil(freshLiters * MIN_GRAY_TO_FRESH_RATIO), 0)} L), damit der Grauwassertank nicht vorzeitig überläuft.`,
        focusId: targetGray?.id,
        focusType: targetGray ? 'node' : undefined,
        measuredValue: `${tankRatioPercent} % (${formatDe(grayLiters, 0)} L / ${formatDe(freshLiters, 0)} L)`,
        expectedValue: `≥ ${Math.round(MIN_GRAY_TO_FRESH_RATIO * 100)} %`,
        unit: '%',
        remedy: `Abwassertank auf mindestens ${Math.ceil(freshLiters * MIN_GRAY_TO_FRESH_RATIO)} L vergrößern oder Frischwassertank anpassen.`,
      });
    }
  }

  // ── 2. Komponenten-Reihenfolge (Tank → Vorfilter → Pumpe → Druckausgleich) ──
  for (const pump of pumps) {
    const pumpLabel = readNodeLabel(pump, 'Wasserpumpe');
    const directUpstreamIds = incoming.get(pump.id) ?? [];
    const directUpstreamNodes = directUpstreamIds
      .map((id) => nodeById.get(id))
      .filter((n): n is Node => n !== undefined);

    // 2a. Vorfilter vor der Pumpe
    const directFromFreshTank = directUpstreamNodes.some((n) => n.type === 'freshWaterTank');
    const hasUpstreamPreFilter = canReach([pump.id], 'preFilter', incoming, nodeById);
    const hasDownstreamPreFilter = canReach([pump.id], 'preFilter', outgoing, nodeById);

    if (hasDownstreamPreFilter && !hasUpstreamPreFilter) {
      findings.push({
        id: `water-order-prefilter-after-${pump.id}`,
        ruleId: 'WATER-ORDER-PREFILTER',
        severity: 'warning',
        category: 'topology',
        title: 'Vorfilter sitzt hinter statt vor der Pumpe',
        message: `Der Vorfilter liegt hinter der Wasserpumpe „${pumpLabel}“. Ein Vorfilter muss auf der Saugseite zwischen Frischwassertank und Pumpe sitzen, um die Membran vor Schmutz zu schützen.`,
        focusId: pump.id,
        focusType: 'node',
        measuredValue: 'Pumpe → Vorfilter',
        expectedValue: 'Frischwassertank → Vorfilter → Pumpe',
        remedy: 'Vorfilter zwischen Frischwassertank und Pumpeneingang versetzen.',
      });
    } else if (directFromFreshTank || (freshTanks.length > 0 && preFilters.length === 0)) {
      findings.push({
        id: `water-order-prefilter-missing-${pump.id}`,
        ruleId: 'WATER-ORDER-PREFILTER',
        severity: 'warning',
        category: 'topology',
        title: 'Vorfilter vor der Wasserpumpe fehlt',
        message: `Vor der Wasserpumpe „${pumpLabel}“ ist kein Vorfilter eingebunden. Schmutzpartikel aus dem Tank können Ventile und Membran der Pumpe beschädigen.`,
        focusId: pump.id,
        focusType: 'node',
        measuredValue: 'ohne Vorfilter',
        expectedValue: 'Frischwassertank → Vorfilter → Pumpe',
        remedy: 'Vorfilter zwischen Frischwassertank und Pumpe einsetzen.',
      });
    }

    // 2b. Druckausgleichsgefäß nach der Pumpe
    const hasDownstreamAccumulator = canReach([pump.id], 'accumulator', outgoing, nodeById);
    const hasDownstreamConsumer =
      canReach([pump.id], 'sink', outgoing, nodeById) ||
      canReach([pump.id], 'shower', outgoing, nodeById) ||
      canReach([pump.id], 'boiler', outgoing, nodeById) ||
      canReach([pump.id], 'mixingValve', outgoing, nodeById);
    const hasUpstreamAccumulator = canReach([pump.id], 'accumulator', incoming, nodeById);

    if (hasUpstreamAccumulator && !hasDownstreamAccumulator) {
      findings.push({
        id: `water-order-accumulator-before-${pump.id}`,
        ruleId: 'WATER-ORDER-ACCUMULATOR',
        severity: 'warning',
        category: 'topology',
        title: 'Druckausgleichsgefäß sitzt vor statt nach der Pumpe',
        message: `Das Druckausgleichsgefäß ist vor der Wasserpumpe „${pumpLabel}“ angeschlossen. Es gehört auf die Druckseite direkt hinter die Pumpe.`,
        focusId: pump.id,
        focusType: 'node',
        measuredValue: 'Druckausgleich → Pumpe',
        expectedValue: 'Pumpe → Druckausgleichsgefäß',
        remedy: 'Druckausgleichsgefäß hinter dem Pumpenausgang anschließen.',
      });
    } else if (
      (hasDownstreamConsumer || fixtures.length > 0 || boilers.length > 0) &&
      !hasDownstreamAccumulator &&
      accumulators.length === 0
    ) {
      findings.push({
        id: `water-order-accumulator-missing-${pump.id}`,
        ruleId: 'WATER-ORDER-ACCUMULATOR',
        severity: 'info',
        category: 'topology',
        title: 'Druckausgleichsgefäß hinter der Pumpe empfohlen',
        message: `Hinter der Druckpumpe „${pumpLabel}“ fehlt ein Druckausgleichsgefäß. Es verhindert stotternden Wasserfluss und häufiges Takten der Pumpe.`,
        focusId: pump.id,
        focusType: 'node',
        measuredValue: 'ohne Druckausgleich',
        expectedValue: 'Pumpe → Druckausgleichsgefäß',
        remedy: 'Druckausgleichsgefäß direkt hinter der Wasserpumpe ergänzen.',
      });
    }
  }

  // ── 3. Pumpendruck vs. Boiler-Maximaldruck ────────────────────────────────
  let maxPumpCutoffBar: number | null = null;
  let maxPumpFlowLpm: number | null = null;

  for (const pump of pumps) {
    const pumpData = pump.data as Record<string, unknown> | undefined;
    const pumpLabel = readNodeLabel(pump, 'Wasserpumpe');
    const cutoffBar = readPositiveNumber(pumpData, 'cutoffPressureBar');
    const flowLpm = readPositiveNumber(pumpData, 'flowRateLpm');

    if (cutoffBar === null) {
      findings.push({
        id: `water-pump-pressure-missing-${pump.id}`,
        ruleId: 'WATER-PRESSURE-MISSING',
        severity: 'info',
        category: 'estimation',
        title: 'Abschaltdruck der Wasserpumpe fehlt',
        message: `An der Wasserpumpe „${pumpLabel}“ ist kein Abschaltdruck (bar) eingetragen. Die Druckprüfung gegen Boiler und Armaturen ist damit unvollständig.`,
        focusId: pump.id,
        focusType: 'node',
        measuredValue: 'nicht angegeben',
        expectedValue: 'Abschaltdruck in bar (z. B. 2,1–3,1 bar)',
        unit: 'bar',
        remedy: 'Abschaltdruck laut Datenblatt im Pumpen-Inspektor eintragen.',
        unverified: true,
      });
    } else if (maxPumpCutoffBar === null || cutoffBar > maxPumpCutoffBar) {
      maxPumpCutoffBar = cutoffBar;
    }

    if (flowLpm === null) {
      findings.push({
        id: `water-pump-flow-missing-${pump.id}`,
        ruleId: 'WATER-PIPE-DIAMETER-FLOW',
        severity: 'info',
        category: 'estimation',
        title: 'Fördermenge der Wasserpumpe fehlt',
        message: `An der Wasserpumpe „${pumpLabel}“ ist keine Fördermenge (L/min) eingetragen. Der erforderliche Rohr-Innendurchmesser kann nicht gegen die Pumpe geprüft werden.`,
        focusId: pump.id,
        focusType: 'node',
        measuredValue: 'nicht angegeben',
        expectedValue: 'Fördermenge in L/min eintragen',
        unit: 'L/min',
        remedy: 'Fördermenge laut Datenblatt im Pumpen-Inspektor eintragen.',
        unverified: true,
      });
    } else if (maxPumpFlowLpm === null || flowLpm > maxPumpFlowLpm) {
      maxPumpFlowLpm = flowLpm;
    }
  }

  let boilerPressureMismatch: WaterVerificationReport['summary']['boilerPressureMismatch'] = null;

  for (const boiler of boilers) {
    const boilerData = boiler.data as Record<string, unknown> | undefined;
    const boilerLabel = readNodeLabel(boiler, 'Boiler');
    const maxBoilerBar = readPositiveNumber(boilerData, 'maxPressureBar');

    if (maxBoilerBar === null) {
      findings.push({
        id: `water-boiler-pressure-missing-${boiler.id}`,
        ruleId: 'WATER-PRESSURE-MISSING',
        severity: 'info',
        category: 'estimation',
        title: 'Maximaldruck des Boilers fehlt',
        message: `Am Boiler „${boilerLabel}“ ist kein maximal zulässiger Betriebsdruck (bar) eingetragen. Die Druckprüfung gegen die Wasserpumpe ist damit offen.`,
        focusId: boiler.id,
        focusType: 'node',
        measuredValue: 'nicht angegeben',
        expectedValue: 'max. Druck in bar (z. B. 2,8 bar)',
        unit: 'bar',
        remedy: 'Maximaldruck laut Boiler-Datenblatt im Inspektor eintragen.',
        unverified: true,
      });
    } else if (maxPumpCutoffBar !== null && maxPumpCutoffBar > maxBoilerBar) {
      if (!boilerPressureMismatch) {
        boilerPressureMismatch = {
          pumpBar: maxPumpCutoffBar,
          boilerMaxBar: maxBoilerBar,
          boilerNodeId: boiler.id,
        };
      }
      findings.push({
        id: `water-boiler-overpressure-${boiler.id}`,
        ruleId: 'WATER-BOILER-OVERPRESSURE',
        severity: 'critical',
        category: 'safety',
        title: 'Pumpendruck überschreitet Boiler-Maximaldruck',
        message: `Der Abschaltdruck der Wasserpumpe (${formatDe(maxPumpCutoffBar)} bar) liegt über dem zulässigen Maximaldruck von „${boilerLabel}“ (${formatDe(maxBoilerBar)} bar). Überdruck kann Sicherheitsventil auslösen oder den Boiler beschädigen.`,
        focusId: boiler.id,
        focusType: 'node',
        measuredValue: `${formatDe(maxPumpCutoffBar)} bar`,
        expectedValue: `≤ ${formatDe(maxBoilerBar)} bar`,
        unit: 'bar',
        remedy: 'Druckminderer vor dem Boiler einbauen oder Pumpe mit niedrigerem Abschaltdruck wählen.',
      });
    }
  }

  // ── 4. Rohr-Innendurchmesser & Warmwassertrennung ─────────────────────────
  const minPressureMm = maxPumpFlowLpm !== null ? recommendedPressureDiameterMm(maxPumpFlowLpm) : null;

  for (const edge of edges) {
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    const pipeType = resolveWaterPipeType(edge, nodeById);
    const rawDiameter = edge.data?.innerDiameterMm;
    const diameterMm =
      typeof rawDiameter === 'number' && Number.isFinite(rawDiameter) && rawDiameter > 0 ? rawDiameter : null;

    if (diameterMm === null) {
      findings.push({
        id: `water-pipe-diameter-missing-${edge.id}`,
        ruleId: 'WATER-PIPE-DIAMETER-MISSING',
        severity: 'info',
        category: 'estimation',
        title: 'Rohr-Innendurchmesser fehlt',
        message: `Für die Wasserleitung (${readNodeLabel(sourceNode, edge.source)} → ${readNodeLabel(targetNode, edge.target)}) ist kein Innendurchmesser (mm) eingetragen. Durchfluss- und Stücklisten-Fittings bleiben unvollständig.`,
        focusId: edge.id,
        focusType: 'edge',
        measuredValue: 'nicht angegeben',
        expectedValue: `${WATER_PIPE_INNER_DIAMETERS.join(' / ')} mm`,
        unit: 'mm',
        remedy: 'Innendurchmesser im Leitungs-Inspektor wählen (z. B. 12 mm Druckseite, 25 mm Abwasser).',
        unverified: true,
      });
    } else if (pipeType === 'gray') {
      if (diameterMm < MIN_GRAY_DRAIN_DIAMETER_MM) {
        findings.push({
          id: `water-pipe-drain-diameter-${edge.id}`,
          ruleId: 'WATER-PIPE-DRAIN-DIAMETER',
          severity: 'warning',
          category: 'topology',
          title: 'Abwasserleitung zu eng (< 19 mm)',
          message: `Die Abwasserleitung hat nur ${diameterMm} mm Innendurchmesser. Drucklose Abwasserleitungen sollten mindestens ${MIN_GRAY_DRAIN_DIAMETER_MM} mm (besser 25 mm) haben, um langsames Ablaufen und Verstopfungen zu vermeiden.`,
          focusId: edge.id,
          focusType: 'edge',
          measuredValue: `${diameterMm} mm`,
          expectedValue: `≥ ${MIN_GRAY_DRAIN_DIAMETER_MM} mm`,
          unit: 'mm',
          remedy: 'Innendurchmesser der Abwasserleitung auf 19 mm oder 25 mm erhöhen.',
        });
      }
    } else if (minPressureMm !== null && diameterMm < minPressureMm) {
      findings.push({
        id: `water-pipe-diameter-flow-${edge.id}`,
        ruleId: 'WATER-PIPE-DIAMETER-FLOW',
        severity: 'warning',
        category: 'topology',
        title: 'Rohr-Innendurchmesser für Pumpen-Fördermenge zu klein',
        message: `Die ${pipeType === 'hot' ? 'Warmwasser' : 'Frischwasser'}-Leitung hat ${diameterMm} mm Innendurchmesser, bei ${formatDe(maxPumpFlowLpm!)} L/min Fördermenge sind aber mindestens ${minPressureMm} mm empfohlen, um Druckverlust und Strömungsgeräusche zu vermeiden.`,
        focusId: edge.id,
        focusType: 'edge',
        measuredValue: `${diameterMm} mm`,
        expectedValue: `≥ ${minPressureMm} mm`,
        unit: 'mm',
        remedy: `Innendurchmesser im Leitungs-Inspektor auf mindestens ${minPressureMm} mm erhöhen.`,
      });
    }

    // 4b. Warmwassertrennung prüfen
    if (sourceNode?.type === 'boiler' && edge.data?.pipeType && edge.data.pipeType !== 'hot') {
      findings.push({
        id: `water-hot-separation-boiler-out-${edge.id}`,
        ruleId: 'WATER-HOT-SEPARATION',
        severity: 'warning',
        category: 'safety',
        title: 'Boiler-Ausgang nicht als Warmwasserleitung markiert',
        message: `Die Leitung ab „${readNodeLabel(sourceNode, 'Boiler')}“ ist als „${edge.data.pipeType === 'gray' ? 'Abwasser' : 'Frischwasser'}“ statt als temperaturfeste Warmwasserleitung markiert.`,
        focusId: edge.id,
        focusType: 'edge',
        measuredValue: edge.data.pipeType,
        expectedValue: 'hot (Warmwasser)',
        remedy: 'Leitungsart im Leitungs-Inspektor auf „Warmwasser“ umstellen.',
      });
    }

    if (
      pipeType === 'hot' &&
      (targetNode?.type === 'freshWaterTank' || targetNode?.type === 'grayWaterTank')
    ) {
      findings.push({
        id: `water-hot-separation-tank-${edge.id}`,
        ruleId: 'WATER-HOT-SEPARATION',
        severity: 'critical',
        category: 'safety',
        title: 'Warmwasserleitung direkt an Tank angeschlossen',
        message: `Eine Warmwasserleitung führt direkt in „${readNodeLabel(targetNode, 'Tank')}“. Warmwasser darf nicht direkt in den Frisch- oder Abwassertank zurückgeführt werden.`,
        focusId: edge.id,
        focusType: 'edge',
        measuredValue: `Warmwasser → ${targetNode.type}`,
        expectedValue: 'Warmwasser → Mischventil / Entnahmestelle',
        remedy: 'Warmwasserleitung über Mischventil oder Entnahmestelle (Spüle/Dusche) führen.',
      });
    }
  }

  // ── 5. Frostschutz / Winterfestigkeit ─────────────────────────────────────
  const frostDrainRequired = boilers.length > 0 || (pumps.length > 0 && freshTanks.length > 0);
  const hasFrostDrain = frostDrains.length > 0;

  if (frostDrainRequired && !hasFrostDrain) {
    const focusTarget = boilers[0] ?? pumps[0];
    findings.push({
      id: 'water-frost-drain-missing',
      ruleId: 'WATER-FROST-DRAIN-MISSING',
      severity: 'warning',
      category: 'safety',
      title: 'Frostschutzventil fehlt (Winterfestigkeit)',
      message:
        boilers.length > 0
          ? 'Im Wasserkreislauf mit Boiler fehlt ein Frostschutzventil (Ablassventil am tiefsten Punkt / Boiler). Bei Frost drohen Platzschäden an Boiler, Pumpe und Leitungen.'
          : 'Im Druckwasserkreislauf fehlt ein Frostschutz-/Ablassventil für die Winterentleerung.',
      focusId: focusTarget?.id,
      focusType: focusTarget ? 'node' : undefined,
      measuredValue: '0 Frostschutzventile',
      expectedValue: '≥ 1 Frostschutzventil am Boiler / tiefsten Punkt',
      remedy:
        'Frostschutzventil aus der Kategorie „Schutz“ ergänzen und am Boiler oder tiefsten Leitungsabschnitt anbinden.',
    });
  }

  // ── 6. Energiebilanz-Kopplung & Duplikat-Prüfung ──────────────────────────
  let syncedLoadAhPerDay = 0;
  const hasManualPumpConsumer = electricNodes.some(isLikelyWaterPumpConsumer);
  const hasManualBoilerConsumer = electricNodes.some(isLikelyElectricBoilerConsumer);

  for (const node of nodes) {
    const ah = syncedWaterNodeDailyAh(node, sysVoltage);
    if (ah > 0) {
      syncedLoadAhPerDay += ah;
    }
    const data = node.data as Record<string, unknown> | undefined;
    if (data?.syncToEnergyBalance === true) {
      if (node.type === 'pump' && hasManualPumpConsumer) {
        findings.push({
          id: `water-energy-duplicate-pump-${node.id}`,
          ruleId: 'WATER-ENERGY-DUPLICATE',
          severity: 'warning',
          category: 'estimation',
          title: 'Mögliche Doppelzählung: Wasserpumpe auch im Elektrikplan',
          message: `Die Wasserpumpe „${readNodeLabel(node, 'Wasserpumpe')}“ ist mit der Energiebilanz gekoppelt, aber im Elektrikplan existiert bereits ein manueller Pumpen-Verbraucher. Prüfe, ob die Last doppelt gezählt wird.`,
          focusId: node.id,
          focusType: 'node',
          remedy:
            'Entweder den manuellen Pumpen-Verbraucher im Elektrikplan entfernen oder die Kopplung im Pumpen-Inspektor deaktivieren.',
        });
      }
      if (
        node.type === 'boiler' &&
        isElectricBoilerHeatSource(data.boilerHeatSource) &&
        hasManualBoilerConsumer
      ) {
        findings.push({
          id: `water-energy-duplicate-boiler-${node.id}`,
          ruleId: 'WATER-ENERGY-DUPLICATE',
          severity: 'warning',
          category: 'estimation',
          title: 'Mögliche Doppelzählung: Boiler auch im Elektrikplan',
          message: `Der elektrische Boiler „${readNodeLabel(node, 'Boiler')}“ ist mit der Energiebilanz gekoppelt, aber im Elektrikplan existiert bereits ein manueller Boiler-/Warmwasser-Verbraucher.`,
          focusId: node.id,
          focusType: 'node',
          remedy:
            'Entweder den manuellen Verbraucher im Elektrikplan entfernen oder die Kopplung im Boiler-Inspektor deaktivieren.',
        });
      }
    }
  }

  return {
    findings,
    summary: {
      freshTankLiters: freshLiters,
      grayTankLiters: grayLiters,
      tankRatioPercent,
      tankRatioOk,
      hasFrostDrain,
      frostDrainRequired,
      boilerPressureMismatch,
      syncedLoadAhPerDay,
    },
  };
}
