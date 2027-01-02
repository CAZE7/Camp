import React, { useMemo, useRef, useState } from 'react';
import { BaseEdge, type Edge, type EdgeProps, EdgeLabelRenderer, useReactFlow } from '@xyflow/react';
import {
  usePlannerStore,
  getElectricalSnapshot,
  getSnapshotCumulativeDrop,
  resolveDcVoltageForElement,
} from '../../store/usePlannerStore';
import { useShallow } from 'zustand/react/shallow';
import { edgeLabelNudge, waypointsToPath } from './utils/pathUtils';
import { findCablePath, nodesToObstacles, ROUTE_BORDER_RADIUS, type Point } from './utils/pathfinding';
import { fanOutLanesForEdge } from './utils/routeAll';
import { useCableRoute } from './utils/cableRouteStore';
import { crossingSegmentsNear } from './utils/routingCache';
import { cableStrokeWidth } from './utils/cableStyle';
import {
  extractDraggableSegments,
  findShiftedSegmentIndex,
  moveOrthogonalSegment,
  nudgeOrthogonalSegment,
  SEGMENT_NUDGE_COARSE_STEP,
  waypointsEqual,
  type DraggableSegment,
  type SegmentOrientation,
} from './utils/segmentDrag';
import { PLANNER_SNAP_GRID } from '../planner/grid';
import { useMediaQuery, MOBILE_QUERY } from '../planner/hooks/useMediaCapabilities';
import { isBackboneConnection } from '../planner/utils/backbone';
import { routeStatusDetailsFor } from '../planner/utils/leitungAria';
import { toPlainGerman } from '../planner/utils/plainGerman';
import { getWireColor } from './utils/edgeColors';
import { formatDeDecimal, formatDeFixed } from '../../lib/formatDe';
import { evaluateCableEdge, hasVoltageDropError } from './utils/voltageDrop';
import {
  calculateStrokeWidth,
  evaluateCableProtection,
  fuseLimitForInstalledCrossSection,
  getEdgeDomain,
  maxFuseForDisplay,
  voltageDropLimitPercent,
  FUSE_MAX_UNPROTECTED_LENGTH_M,
  FUSE_MAX_UNPROTECTED_SOURCE,
  MAX_MODELED_CROSS_SECTION_MM2,
} from '../../lib/electrical';
import { cableSizingFor } from '../../lib/cableConditions';

/** Wie lange ein angetipptes Kabel sein Label als Tooltip zeigt (Touch). */
export const TAP_LABEL_TIMEOUT_MS = 5000;

/**
 * AUDIT ARCH-001: CableEdgeData ist in die Domänenschicht gewandert
 * (lib/domain/cableEdgeData.ts) — lib/ importierte ihn typseitig aus einer
 * Komponente. Re-Export hält bestehende Importe stabil.
 */
export type { CableEdgeData } from '../../lib/domain/cableEdgeData';
import type { CableEdgeData } from '../../lib/domain/cableEdgeData';
import { solarEdgeFuseFloorOf } from '../../lib/solar'; // ELE-007: 1,56×Isc-Sicherungsregel
import { acCableComposition } from '../../lib/acProtection'; // DOM-001: Mehrleiter-Zusammensetzung
import {
  resolveEffectiveDcEdgeProtection,
  type EffectiveDcEdgeProtection,
} from '../../lib/domain/fusedBusbar';

/**
 * React Flow 12 typisiert `EdgeProps` über den KANTEN-Typ, nicht mehr über die
 * Datenform (v11: `EdgeProps<TData>`). `CableEdgeType` ist deshalb die Kante
 * inklusive ihrer Daten; `EdgeProps<CableEdgeType>` liefert `data` weiterhin
 * als `CableEdgeData`.
 */
export type CableEdgeType = Edge<CableEdgeData, 'cable'>;

type CableEdgeProps = EdgeProps<CableEdgeType> & {
  sourceHandle?: string | null;
  targetHandle?: string | null;
};

/**
 * Animationsdauer des Strom-Partikels (Sekunden pro Umlauf).
 * 0 = keine Animation: Auf stromlosen Leitungen (I = 0, z. B. Solar ohne
 * eingetragene Watt oder unbelastete AC-Leitungen) darf kein Partikel
 * „fließen“ — vorher lief er mit der 5-s-Default-Periode weiter, als ob
 * Strom flösse.
 */
export const calculateAnimationDuration = (I: number): number => {
  if (!Number.isFinite(I) || I <= 0) return 0;
  return Math.max(0.5, 5 - I / 10);
};

/**
 * Zentrale Fehler-Sammlung für eine Kante — identisch verwendet von der
 * Kanten-Darstellung und den Auto-Wire-Regressionstests.
 *
 * Regeln (DC- und AC-Leitungen):
 *  - Spannungsfall inkl. Vorschaltpfad max. 3% (VDE 0298-4: 0,36 V bei 12 V,
 *    6,9 V bei 230 V)
 *  - Plus-Leitung braucht eine Sicherung: Nennstrom ≤ Sicherung ≤ Kabel-Max.
 *  - Unabgesicherte Batterie-Plusleitung max. 20 cm (Sicherung sitzt am Pol)
 *    — unabhängig davon, ob die Batterie Quelle ODER Ziel der Leitung ist
 *    (die Batterie kann auch über eine ungesicherte Ladeleitung Kurzschluss-
 *    strom in ein defektes Kabel liefern).
 *
 * Die „Sicherung fehlt!“-Regel deckt sich bewusst mit Rule A der
 * Live-Validierung (useLiveValidation): Hochstromquellen (Batterie,
 * Wechselrichter, Ladequellen) und Solar-Zuleitungen brauchen zwingend eine
 * eigene Sicherung am Kabel. Solar-Zuleitungen sind NICHT über ihre Quelle
 * geschützt — das Datenblatt fordert 1,56 × Isc (AUDIT ELE-003/007).
 * Abgänge ab dem Sicherungskasten sind über die vorgelagerte Sicherung
 * geschützt und melden hier keinen Fehler.
 */
const HIGH_POWER_SOURCE_TYPES = new Set([
  'battery',
  'inverter',
  'charger',
  'mpptController',
  'dcdcCharger',
  'acBatteryCharger',
  'solar',
  'roofSolar',
]);

/**
 * AUDIT UX-001 (Rest): Strukturierte Kantenfehler statt reiner Strings.
 * Jeder Fehler trägt Regel-ID, Messwert/Grenzwert (wenn sinnvoll) und seine
 * Quelle — Anzeige (Chips), Tests und WarningCenter konsumieren dasselbe
 * Objekt statt Text-Präfixe zu parsen.
 */
export type EdgeErrorRule =
  | 'negative-length'
  | 'cross-section-undersized'
  | 'thermal-overload'
  | 'drop-exceeded'
  | 'fuse-no-recommendation'
  | 'fuse-missing'
  | 'fuse-too-large'
  /**
   * Sicherung über der konservativen Grenze des Nicht-Normquerschnitts, aber
   * ohne Tabellenzeile, die das als Verstoß belegen könnte — Lückenbefund
   * (info), kein kritischer Fehler. ELE-011, Gegenstück zu
   * `ampacity-outside-model` für das Sicherungs-Paarend.
   */
  | 'fuse-undetermined'
  | 'fuse-below-minimum'
  | 'main-fuse-distance'
  | 'fuse-offset'
  | 'fuse-offset-missing'
  | 'current-undetermined'
  /** Ungültige gespeicherte Verlegebedingungen (Regel M — kein stiller Rückfall auf Referenz). */
  | 'invalid-cable-conditions'
  /** Kein Tabellenwert für diesen Strom (Auftrag Phase 5) — Datenlücke, kein Verstoß. */
  | 'ampacity-outside-model';

export interface EdgeError {
  ruleId: EdgeErrorRule;
  severity: 'critical' | 'warning' | 'info';
  /** Anzeigetext (Chip) — bewusst weiter Mensch-Sprache. */
  message: string;
  /** Messwert (z. B. Strom in A, Spannungsfall in %). */
  measuredValue?: number;
  /** Grenzwert desselben Werttyps. */
  expectedValue?: number;
  unit?: string;
  /** Regelquelle: Modellannahme oder Norm-Kontext, nie unbelegt „VDE". */
  source: string;
}

export const collectEdgeErrors = (input: {
  edgeDomain: 'DC_12V' | 'AC_230V' | 'Solar';
  data?: CableEdgeData;
  I: number;
  /**
   * Kritische Sicherungsgrenze (A) des verlegten Querschnitts — ELE-011,
   * aus `fuseLimitForInstalledCrossSection`. `0` = nicht kritisch
   * entscheidbar (kein Querschnitt, oder Nicht-Norm oberhalb des
   * Tabellenrands): kein `fuse-too-large` möglich, höchstens
   * `fuse-undetermined` (info).
   */
  maxFuse: number;
  /**
   * Höchstbeweisbar zulässige Sicherung (A) — die geklemmte
   * Tabellenzeile. `0` = nicht entscheidbar. Dazwischen (hier
   * und `maxFuse`) = Datenlücke: Lückenbefund (info), kein Verstoß.
   */
  conservativeMaxFuse?: number;
  /** VERLEGTER Querschnitt der Kante (mm²) — der gespeicherte Wert. */
  crossSection?: number;
  /** Empfohlener Querschnitt (mm²) — was Spannungsfall/Thermik fordern. */
  recommendedCrossSection?: number;
  isPlus: boolean;
  sourceNodeType?: string;
  targetNodeType?: string;
  length: number;
  totalDropPercentage: number;
  /**
   * AUDIT ELE-007: Mindest-Sicherungsstrom dieser Kante. Standard ist der
   * Laststrom I; für Solar-Zuleitungen gilt stattdessen 1,56 × Isc
   * (NEC 690.8/690.9-Modellannahme, s. lib/solar.ts) — Aufrufer reichen
   * solarEdgeFuseFloorOf(...) herein.
   */
  fuseFloor?: number;
  /**
   * Aufgelöster wirksamer DC-Schutz aus `resolveEffectiveDcEdgeProtection`
   * (z. B. aktiver `fusedBusbar`-Slot). Optional für direkte Testaufrufe —
   * ohne Angabe gilt abwärtskompatibel `data?.fuseSize`.
   */
  effectiveProtection?: Pick<
    EffectiveDcEdgeProtection,
    'effectiveFuseSize' | 'batteryPoleFuseSize' | 'source'
  >;
}): EdgeError[] => {
  const {
    edgeDomain,
    data,
    I,
    maxFuse,
    conservativeMaxFuse,
    crossSection,
    recommendedCrossSection,
    isPlus,
    sourceNodeType,
    targetNodeType,
    length,
    totalDropPercentage,
    fuseFloor,
    effectiveProtection,
  } = input;
  const errors: EdgeError[] = [];

  /** Höchstbeweisbar zulässige Sicherung (A) — 0 = nicht entscheidbar (ELE-011). */
  const provableMaxFuse = conservativeMaxFuse ?? 0;

  // AUDIT AUTO-002: Negativ gespeicherte Längen (Import/Altdaten) würden den
  // angezeigten Spannungsfall VERKLEINERN und echte Verstöße unsichtbar
  // machen — explizit melden statt still durchzurechnen.
  if (typeof data?.length === 'number' && data.length < 0) {
    errors.push({
      ruleId: 'negative-length',
      severity: 'critical',
      message: 'Ungültige (negative) Länge!',
      measuredValue: data.length,
      expectedValue: 0,
      unit: 'm',
      source: 'Datenmodell: Länge ≥ 0 (Import/Altdaten-Validierung)',
    });
  }

  const sizing = cableSizingFor(data ?? {});
  if (!sizing.valid) {
    errors.push({
      ruleId: 'invalid-cable-conditions',
      severity: 'critical',
      message: `Ungültige Verlegebedingungen: ${sizing.error ?? 'Kabelbedingungen nicht prüfbar'}!`,
      source:
        'Modell: Verlegebedingungen (lib/cableConditions.ts) — kein stiller Rückfall auf Referenzmodell',
    });
  }

  // AUDIT ELE-002: Thermische Sättigung sichtbar machen — gilt für DC, Solar
  // UND 230V AC. Die Belastbarkeit Iz berücksichtigt dabei die jeweiligen
  // Verlegebedingungen der Kante (z. B. Motorraum / Bündelung) statt pauschal
  // das Referenzmodell zu nutzen. Bei ungültigen Verlegebedingungen erfolgt
  // KEIN stiller Rückfall auf Referenz-Iz.
  const csForThermalCheck = data?.crossSection ?? crossSection;
  let ampacityOfCableA: number | null = null;
  if (sizing.valid && csForThermalCheck !== undefined) {
    const boundary = sizing.thermalCrossSection(I);
    let iz: number | null;
    try {
      iz = sizing.iz(csForThermalCheck);
    } catch {
      iz = null;
    }
    ampacityOfCableA = iz;
    if (iz !== null && Number.isFinite(iz) && iz > 0 && I > iz) {
      errors.push({
        ruleId: 'thermal-overload',
        severity: 'critical',
        message: `Leitung thermisch überlastet (${Math.round(I)}A > ${Math.round(iz)}A)!`,
        measuredValue: Math.round(I),
        expectedValue: Math.round(iz),
        unit: 'A',
        source: 'Modell: Iz = Tabellenwert × min(0,7 [Planerpauschale], f₁·f₂) (lib/electrical.ts)',
      });
    }
    // Auftrag Phase 5: Oberhalb der größten hinterlegten Belastbarkeit gibt es
    // KEINE Tabellenaussage. Das ist eine Datenlücke — sie wird als solche
    // gemeldet und nicht als „70 mm² genügt“ verdeckt.
    if (boundary.status === 'outside-model') {
      errors.push({
        ruleId: 'ampacity-outside-model',
        severity: 'info',
        message: `Für diesen Strom liegt keine hinterlegte Belastbarkeitstabelle vor (${formatDeFixed(
          I,
          1
        )} A erforderlich, größter Tabellenwert ${formatDeFixed(boundary.maximumModeledCurrentA, 1)} A).`,
        measuredValue: Number(I.toFixed(1)),
        expectedValue: Number(boundary.maximumModeledCurrentA.toFixed(1)),
        unit: 'A',
        source: `Modellgrenze: Belastbarkeitstabelle endet bei ${MAX_MODELED_CROSS_SECTION_MM2} mm²; für höhere Ströme ist eine Leitungsteilung/-parallelführung oder eine andere Spannungsebene zu planen.`,
      });
    }
  }

  // Bei gültigen nicht-Referenz-Verlegebedingungen die Sicherungsgrenzen
  // gegen die abgewertete Grenze der Kante kappen, damit direkte Aufrufer von
  // `collectEdgeErrors` ebenfalls die derateten Grenzwerte durchsetzen.
  // Bei ungültigen Verlegebedingungen kein Rückfall auf Referenz-Grenzen.
  let effectiveMaxFuse = sizing.valid ? maxFuse : 0;
  let effectiveProvableMaxFuse = sizing.valid ? provableMaxFuse : 0;
  if (sizing.valid && !sizing.isReference && csForThermalCheck !== undefined && csForThermalCheck > 0) {
    const deratedFuseLimit = fuseLimitForInstalledCrossSection(csForThermalCheck, data);
    if (deratedFuseLimit.status === 'modelCapped') {
      effectiveMaxFuse =
        effectiveMaxFuse > 0
          ? Math.min(effectiveMaxFuse, deratedFuseLimit.maxFuse)
          : deratedFuseLimit.maxFuse;
      effectiveProvableMaxFuse =
        effectiveProvableMaxFuse > 0
          ? Math.min(effectiveProvableMaxFuse, deratedFuseLimit.conservativeMaxFuse)
          : deratedFuseLimit.conservativeMaxFuse;
    } else if (deratedFuseLimit.status === 'noModelAbove') {
      effectiveMaxFuse = 0;
      effectiveProvableMaxFuse =
        effectiveProvableMaxFuse > 0
          ? Math.min(effectiveProvableMaxFuse, deratedFuseLimit.conservativeMaxFuse)
          : deratedFuseLimit.conservativeMaxFuse;
    } else {
      effectiveMaxFuse = 0;
      effectiveProvableMaxFuse = 0;
    }
  }

  // AUDIT ELE-001: Verlegter Querschnitt unter der Empfehlung ist ein
  // kritischer Befund — Spannungsfall und Sicherungsgrenze richten sich nach
  // der real verlegten Leitung, nicht nach der Empfehlung.
  if (
    typeof recommendedCrossSection === 'number' &&
    typeof crossSection === 'number' &&
    crossSection > 0 &&
    crossSection < recommendedCrossSection - 1e-9
  ) {
    errors.push({
      ruleId: 'cross-section-undersized',
      severity: 'critical',
      message: `Querschnitt zu klein (${formatDeDecimal(crossSection)} mm² < ${formatDeDecimal(recommendedCrossSection)} mm²)!`,
      measuredValue: crossSection,
      expectedValue: recommendedCrossSection,
      unit: 'mm²',
      source:
        'Modell: max(Spannungsfall-Budget, Iz = Tabellenwert × 0,7); bewertet wird der verlegte Querschnitt',
    });
  }

  // Spannungsfall gilt für DC- UND AC-Leitungen über dieselbe Quelle wie
  // `hasVoltageDropError` und `calculateCrossSection` (3 % DC, 2 % AC).
  const dropLimitPct = voltageDropLimitPercent(edgeDomain === 'AC_230V' ? 'AC_230V' : 'DC_12V');
  if (totalDropPercentage > dropLimitPct) {
    errors.push({
      ruleId: 'drop-exceeded',
      severity: 'critical',
      message: `Gesamt-Drop! (${formatDeFixed(totalDropPercentage, 1)}% > ${formatDeDecimal(dropLimitPct)}%)`,
      measuredValue: Number(totalDropPercentage.toFixed(1)),
      expectedValue: dropLimitPct,
      unit: '%',
      source: `Modellannahme Planungsbudget: max. ${dropLimitPct} % Gesamt-Spannungsfall`,
    });
  }

  // AUDIT ELE-007: Mindest-Sicherungsstrom — Laststrom, bei Solar-Zuleitungen
  // 1,56 × Isc (NEC 690.8 × 690.9; Quellen-/Annahmedoku in lib/solar.ts).
  const minimumFuseCurrent = fuseFloor ?? I;
  const isSolarRule = fuseFloor !== undefined && fuseFloor > I;

  const fallbackEdgeFuseSize =
    typeof data?.fuseSize === 'number' && Number.isFinite(data.fuseSize) && data.fuseSize > 0
      ? data.fuseSize
      : null;
  const effectiveFuseSize =
    edgeDomain !== 'AC_230V' && effectiveProtection !== undefined
      ? effectiveProtection.effectiveFuseSize
      : fallbackEdgeFuseSize;
  const batteryPoleFuseSize =
    edgeDomain !== 'AC_230V' && effectiveProtection !== undefined
      ? effectiveProtection.batteryPoleFuseSize
      : fallbackEdgeFuseSize;

  // EIN Koordinationsurteil für alle Ungleichungen dieser Kante (Auftrag
  // Phase 7). Die Meldungen bleiben im Wortlaut der Chip-Anzeige; entschieden
  // wird `I_b ≤ I_n ≤ I_z` nur noch in `evaluateCableProtection`.
  const coordination = evaluateCableProtection({
    ib: I,
    in: effectiveFuseSize,
    iz: ampacityOfCableA,
  });

  if (isPlus || edgeDomain === 'AC_230V') {
    // AC-Sicherungen sind explizit pflegbar (AutoWire setzt sie in
    // `sizeAcEdges`). Fehlende AC-Sicherung wird NICHT als „Sicherung fehlt!“
    // gemeldet (AC-Schutz ist FI/LS-Schutz), aber eine vorhandene Sicherung
    // wird gegen die Kabelträgkeit geprüft — sonst konnte sie ungeprüft
    // bleiben (AUDIT ELE-008).
    // ELE-012: Reihenfolge ist sicherheitsrelevant. Fehlender Quellschutz
    // (kritisch) wird UNBEDINGT zuerst geprüft — auch wenn aus der Tabelle
    // keine Sicherungsgrenze entscheidbar ist (`belowModel`/`noModelAbove`:
    // `maxFuse` 0). Die frühere Reihenfolge ließ den beidseitig-Null-Zweig
    // den fehlenden Quellschutz schlucken. Eine GEsETZTE Sicherung bekommt
    // weiter unten immer die lastbasierte Prüfung „Sicherung zu klein“,
    // auch ohne Tabellenzeile.
    const needsSourceFuse =
      effectiveFuseSize === null &&
      edgeDomain !== 'AC_230V' &&
      HIGH_POWER_SOURCE_TYPES.has(sourceNodeType || '') &&
      targetNodeType !== 'fuse';
    if (needsSourceFuse) {
      errors.push({
        ruleId: 'fuse-missing',
        severity: 'critical',
        message: 'Sicherung fehlt!',
        expectedValue: minimumFuseCurrent,
        unit: 'A',
        source: 'Modell: Quellschutz auf DC-Plus-Kanten',
      });
    } else if (
      sizing.valid &&
      effectiveMaxFuse === 0 &&
      effectiveProvableMaxFuse === 0 &&
      effectiveFuseSize === null
    ) {
      errors.push({
        ruleId: 'fuse-no-recommendation',
        severity: 'warning',
        message: 'Keine Empfehlung möglich / Querschnitt prüfen',
        source: 'Modell: kein Normquerschnitt für die Last absicherbar',
      });
    } else if (effectiveFuseSize !== null && effectiveFuseSize > 0) {
      // Gesetzte Sicherung (0/undefined = nicht gesetzt — das gehört oben
      // zu fehlendem Quellschutz, nicht hierher; Bug-7-Pin). ELE-011:
      // kritisches „Sicherung zu groß“ nur gegen die aus der Tabelle
      // entscheidbare Grenze (`effectiveMaxFuse > 0`). Für Nicht-Norm oberhalb
      // des Modellrands ist `effectiveMaxFuse` 0 — dort gilt höchstens der
      // Lückenbefund (info) gegen `effectiveProvableMaxFuse`.
      if (effectiveMaxFuse > 0 && effectiveFuseSize > effectiveMaxFuse) {
        errors.push({
          ruleId: 'fuse-too-large',
          severity: 'critical',
          message: 'Sicherung zu groß!',
          measuredValue: effectiveFuseSize,
          expectedValue: effectiveMaxFuse,
          unit: 'A',
          source: 'Modell: I_n ≤ FUSE_MAP[querschnitt] = 0,7 × Ampacity',
        });
      } else if (effectiveProvableMaxFuse > 0 && effectiveFuseSize > effectiveProvableMaxFuse) {
        // ELE-011: Nicht-Normquerschnitt ohne Tabellenzeile — die geklemmte
        // Zeile (effectiveProvableMaxFuse) ist nur eine Untergrenze. Dazwischen
        // entscheidet das Modell nicht: Lückenbefund wie bei
        // `ampacity-outside-model`, kein Verstoß.
        errors.push({
          ruleId: 'fuse-undetermined',
          severity: 'info',
          message: `Sicherung ${formatDeDecimal(effectiveFuseSize)} A — keine Tabellenzeile für ${
            typeof crossSection === 'number' ? formatDeDecimal(crossSection) : String(crossSection)
          } mm² (beweisbar bis ${formatDeDecimal(effectiveProvableMaxFuse)} A).`,
          measuredValue: effectiveFuseSize,
          expectedValue: effectiveProvableMaxFuse,
          unit: 'A',
          source:
            'Modellgrenze: Belastbarkeitstabelle ohne Zeile für diesen Nicht-Normquerschnitt — Datenlücke, kein Verstoß.',
        });
      }
      const belowMinimum = isSolarRule
        ? effectiveFuseSize < minimumFuseCurrent
        : coordination.violations.includes('ib-over-in');
      if (belowMinimum) {
        errors.push({
          ruleId: 'fuse-below-minimum',
          severity: 'critical',
          // Die Zahlen gehören in den Chip: Auf einer 70-mm²-Leitung mit
          // 306 A Last steht als Kabelgrenze „Max: 100A“ direkt daneben — der
          // nackte Satz „Sicherung zu klein!“ las sich dann wie ein
          // Widerspruch zu dieser 100-A-Grenze (Prüfbericht). Mit
          // „(100A < 306A Last)“ ist sichtbar, WAS zu klein ist: nicht die
          // Leitung, sondern jedes noch so große Schutzorgan für diese Last.
          message: isSolarRule
            ? `Sicherung zu klein (Solar: ≥ 1,56 × Isc = ${Math.ceil(minimumFuseCurrent)}A)!`
            : `Sicherung zu klein (${effectiveFuseSize}A < ${Math.ceil(minimumFuseCurrent)}A Last)!`,
          measuredValue: effectiveFuseSize,
          expectedValue: Math.ceil(minimumFuseCurrent * 10) / 10,
          unit: 'A',
          source: isSolarRule
            ? 'Modellannahme: 1,56 × Isc (NEC 690.8/690.9; lib/solar.ts)'
            : 'Modell: Sicherung ≥ Laststrom',
        });
      }
    }
    // 20-cm-Regel (FUSE_MAX_UNPROTECTED_LENGTH_M, Quellenlage in
    // lib/electrical.ts: planerinterne Vorgabe 0,2 m; historisch
    // ISO 10133:2000 §8.1 = 200 mm; ISO 13297:2020 Clause 12.1 = 175 mm;
    // ABYC E-11 = 178 mm)
    // gilt für die Lage der Sicherung am Batteriepol — unabhängig von der
    // Flussrichtung der Kante. Ist die Leitung bereits abgesichert, gilt die
    // Sicherung als am Pol sitzend; die Strecke danach (z. B.
    // Starterbatterie → Ladebooster) darf länger sein.
    const batteryAtEnd = sourceNodeType === 'battery' || targetNodeType === 'battery';
    if (
      edgeDomain !== 'AC_230V' &&
      batteryAtEnd &&
      length > FUSE_MAX_UNPROTECTED_LENGTH_M &&
      batteryPoleFuseSize === null
    ) {
      errors.push({
        ruleId: 'main-fuse-distance',
        severity: 'critical',
        message: 'Hauptsicherung nach Batterie max 20cm!',
        measuredValue: length,
        expectedValue: FUSE_MAX_UNPROTECTED_LENGTH_M,
        unit: 'm',
        source: FUSE_MAX_UNPROTECTED_SOURCE,
      });
    }
    // AUDIT ELE-004: Eine vorhandene fuseSize darf die Lage der Sicherung
    // nicht „wegzaubern“: Sitzt die Sicherung (fuseOffset in Metern ab
    // Batteriepol) weiter als die Grenze entfernt, bleibt die Anfangsstrecke
    // ungeschützt. Fehlt fuseOffset bei gesetzter fuseSize, ist das laut
    // S-03 ein kritischer Befund („Fehlen ist ein kritischer Befund“),
    // weil die 20-cm-Regel nicht prüfbar ist.
    if (edgeDomain !== 'AC_230V' && batteryAtEnd && batteryPoleFuseSize !== null) {
      if (data?.fuseOffset === undefined) {
        errors.push({
          ruleId: 'fuse-offset-missing',
          severity: 'critical',
          message: 'Sicherungsabstand zum Batteriepol fehlt — 20-cm-Regel nicht prüfbar!',
          measuredValue: undefined,
          expectedValue: FUSE_MAX_UNPROTECTED_LENGTH_M,
          unit: 'm',
          source: FUSE_MAX_UNPROTECTED_SOURCE,
        });
      } else if (data.fuseOffset > FUSE_MAX_UNPROTECTED_LENGTH_M) {
        errors.push({
          ruleId: 'fuse-offset',
          severity: 'critical',
          message: `Sicherung sitzt ${formatDeFixed(data.fuseOffset, 1)}m vom Batteriepol (max ${formatDeDecimal(FUSE_MAX_UNPROTECTED_LENGTH_M)}m)!`,
          measuredValue: data.fuseOffset,
          expectedValue: FUSE_MAX_UNPROTECTED_LENGTH_M,
          unit: 'm',
          source: FUSE_MAX_UNPROTECTED_SOURCE,
        });
      }
    }
  }

  return errors;
};

const CableEdge = function ({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style = {},
  data,
  markerEnd,
  selected,
  sourceHandleId,
  targetHandleId,
  sourceHandle,
  targetHandle,
}: CableEdgeProps) {
  const resolvedSourceHandle = sourceHandle ?? sourceHandleId;
  const resolvedTargetHandle = targetHandle ?? targetHandleId;
  const { getNode, screenToFlowPosition } = useReactFlow();
  const [isHovered, setIsHovered] = useState(false);
  const [segmentDrag, setSegmentDrag] = useState<{
    segmentIndex: number;
    orientation: SegmentOrientation;
    originalWaypoints: readonly Point[];
    previewWaypoints: readonly Point[];
  } | null>(null);
  const segmentDragCleanupRef = useRef<(() => void) | null>(null);
  const segmentHandleRefs = useRef<Map<string, SVGGElement>>(new Map());
  const pendingFocusHandleKeyRef = useRef<string | null>(null);
  // Auf schmalen Displays sind Kabel-Labels der größte Störfaktor: sie
  // überdecken bei 375 px mehr Fläche als der Plan selbst. Deshalb dort
  // ausgeblendet und erst bei Tap auf das Kabel als Tooltip eingeblendet.
  const isCompact = useMediaQuery(MOBILE_QUERY);
  const [tapRevealed, setTapRevealed] = useState(false);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const revealLabel = React.useCallback(() => {
    setTapRevealed(true);
    if (tapTimer.current) clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => setTapRevealed(false), TAP_LABEL_TIMEOUT_MS);
  }, []);

  React.useEffect(
    () => () => {
      if (tapTimer.current) clearTimeout(tapTimer.current);
      segmentDragCleanupRef.current?.();
      segmentDragCleanupRef.current = null;
    },
    []
  );

  // Subscribe only to endpoint node types/data, system load, cumulative drop,
  // and the position-agnostic electrical topology signature so pure node-drag
  // position updates do not re-render unrelated CableEdge instances.
  const {
    sourceNodeType,
    targetNodeType,
    sNodeData,
    tNodeData,
    systemLoad,
    cumulativeDrop,
    electricalVersion,
    currentCalculationMethod,
    currentExplanationVoltage,
    modelCurrent,
    dcSystemVoltage,
    wireId,
  } = usePlannerStore(
    useShallow((state) => {
      const snapshot = getElectricalSnapshot(state);
      const s = snapshot.nodesMap.get(source) || snapshot.waterNodesMap.get(source);
      const t = snapshot.nodesMap.get(target) || snapshot.waterNodesMap.get(target);
      const selectorDomain =
        data?.edgeDomain ?? getEdgeDomain(s?.type, t?.type, resolvedSourceHandle, resolvedTargetHandle);
      const cumulativeDrop = getSnapshotCumulativeDrop(
        snapshot,
        source,
        selectorDomain === 'AC_230V' ? 'AC_230V' : 'DC_12V'
      );
      const currentExplanation = snapshot.currentModel.byEdgeId.get(id);

      return {
        sourceNodeType: s?.type,
        targetNodeType: t?.type,
        sNodeData: s?.data,
        tNodeData: t?.data,
        systemLoad: snapshot.totalWatts,
        cumulativeDrop,
        electricalVersion: snapshot.electricalVersion,
        // Direkt als primitive WERTE aus dem revisions-gecachten Snapshot
        // (getCableCurrents) gewählt: Alle Kanten teilen sich EINE Ableitung je
        // electricalRevision; Drags oder reine Präsentationsänderungen (Label/Notiz)
        // ändern die Primitivwerte unbeteiligter Kanten nicht und rendern sie nicht neu.
        currentCalculationMethod: currentExplanation?.calculationMethod,
        currentExplanationVoltage: currentExplanation?.voltage,
        modelCurrent: currentExplanation?.operatingCurrent ?? null,
        dcSystemVoltage: resolveDcVoltageForElement(snapshot, { edgeId: id }),
        wireId: snapshot.wireIdByEdgeId.get(id),
      };
    })
  );

  const trunkMode = usePlannerStore((state) => state.trunkMode);
  const readOnlyShare = usePlannerStore((state) => state.readOnlyShare);
  const globalRoute = useCableRoute(id);

  const {
    path: edgePath,
    waypoints: routeWaypoints,
    labelX,
    labelY,
    routeLengthPx,
    routeTight,
    routeInvalid,
    routeCrossings,
  } = useMemo(() => {
    // Einzige Geometrie-Quelle ist der globale Routing-Pass
    // (`lib/routing/rules` via `cableRouteStore`). Er ist der einzige Ort, an
    // dem ALLE Leitungen gleichzeitig sichtbar sind — nur dort können
    // Prioritäts-Hopping (§8: Backbone bleibt gerade), Lane-Registry und die
    // harte Overlap-Invariante (ADR 0009) überhaupt greifen.
    //
    // Vorher stand hier ein Vorrang für `data.geometry.points` aus einer
    // zweiten, parallel laufenden Engine (`lib/planner/routing-v2`). Die
    // entschied das Hopping per Edge-ID-Vergleich und behandelte Overlaps als
    // „teuer“ (100_000) statt als verboten — und überstimmte damit still den
    // ausgereiften Pass. Zwei Engines, zwei Wahrheiten, die schlechtere gewann.
    if (globalRoute) {
      return {
        path: globalRoute.path,
        waypoints: globalRoute.waypoints,
        labelX: globalRoute.labelX,
        labelY: globalRoute.labelY,
        routeLengthPx: globalRoute.length,
        routeTight: globalRoute.tightMarginUsed ?? false,
        routeInvalid: globalRoute.fallbackHitsObstacles ?? false,
        routeCrossings: globalRoute.crossings,
      };
    }
    const { nodes: currentNodes, edges: currentEdges } = usePlannerStore.getState();
    // Fremde Leitungen als grobe Strecken — Grundlage der Kreuzungszählung
    // ausschließlich im Einzelfall-Fallback (solange kein globalRoute vorliegt).
    // Kanten desselben Node-Paars sind ausgenommen: die liegen bereits sauber
    // als parallele Lanes nebeneinander und dürfen die Route nicht aufblähen.
    // R-4: Der Scan bleibt ab NOW auch in großen Plänen aktiv — der spatiale
    // Index liefert nur die Segmente in der Umgebung der eigenen Route
    // (BBox + 120 px = 2 × ALTERNATIVE_ROUTE_GAP), statt alles zu vergleichen
    // oder ab einer Kantezahl ganz zu verzichten (PERF-04, R-4).
    const crossingSegments = crossingSegmentsNear(
      currentNodes,
      currentEdges,
      { id, source, target },
      {
        x: Math.min(sourceX, targetX) - 120,
        y: Math.min(sourceY, targetY) - 120,
        width: Math.abs(sourceX - targetX) + 240,
        height: Math.abs(sourceY - targetY) + 240,
      }
    );
    const obstacles = nodesToObstacles(currentNodes, new Set([source, target]));
    // R8: Die Lane-Staffelung des Port-Fan-Outs kennt DIESELBE Mechanik wie
    // `routeAllCables` — kein zweites „Lane 0“-Modell mehr im Einzelfall.
    // Bis der globale Pass publiziert ist (≤ ROUTE_THROTTLE_MS), fährt die
    // Einzelfall-Route damit dasselbe Bündelbild wie das Endergebnis: kein
    // kurzes Aufblitzen überlagerter Trassen beim Anlegen neuer Kanten.
    const lanes = fanOutLanesForEdge(currentNodes, currentEdges, id);
    const routed = findCablePath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      lane: lanes?.lane ?? 0,
      laneTarget: lanes?.laneTarget ?? 0,
      stubCapRank: lanes?.laneRank,
      stubCapRankTarget: lanes?.laneTargetRank,
      stubTie: lanes?.laneTie,
      stubTieTarget: lanes?.laneTargetTie,
      obstacles,
      crossingSegments,
    });
    return {
      path: routed.path,
      waypoints: routed.waypoints,
      labelX: routed.labelX,
      labelY: routed.labelY,
      routeLengthPx: routed.length,
      routeTight: routed.tightMarginUsed ?? false,
      routeInvalid: routed.fallbackHitsObstacles ?? false,
      routeCrossings: routed.crossings,
    };
    // electricalVersion triggert die Fallback-Neuberechnung bei Topologieänderungen,
    // während Nodes/Edges im Fallback-Zweig lazy über usePlannerStore.getState() gelesen werden.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    globalRoute,
    id,
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    source,
    target,
    electricalVersion,
  ]);

  /**
   * Bündel-Versatz für Labels an demselben Knotenpaar/Handle.
   *
   * Er wird seit dem Befund 2026-09-28 **im globalen Routing-Pass** gerechnet
   * (`routeAllCables` → `edgeLabelNudge` + `placeLabelClearOfLabels`), weil
   * nur dort alle Kanten gleichzeitig bekannt sind: So kann die
   * Kollisionsauflösung die Position prüfen, die tatsächlich gerendert wird.
   * Vorher addierte diese Komponente den Versatz nachträglich auf die fertige
   * Route — die Prüfung sah eine andere Lage als der Nutzer. Nur der
   * Einzelfall-Fallback (bevor der Pass publiziert ist, ≤ ROUTE_THROTTLE_MS)
   * braucht ihn noch lokal; sonst zählte er doppelt.
   */
  const labelNudgeY = useMemo(() => {
    if (globalRoute) return 0;
    return edgeLabelNudge({
      edgeId: id,
      source,
      target,
      sourceHandle: resolvedSourceHandle,
      siblingEdges: usePlannerStore.getState().edges,
    });
    // electricalVersion triggert den Fallback-Versatz bei Kantenänderungen ohne Voll-Subscription.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [globalRoute, id, source, target, resolvedSourceHandle, electricalVersion]);

  const isPlus = !!resolvedSourceHandle?.includes('plus');

  const {
    length,
    lengthIsEstimated,
    lengthIsAssumption,
    crossSection,
    maxFuse,
    animationDuration,
    recommendedCrossSection,
    crossSectionUndersized,
    I,
    currentUndetermined,
    sourceNode,
    targetNode,
    edgeDomain,
    sysVoltage,
  } = useMemo(() => {
    const sourceNode = getNode(source);
    const targetNode = getNode(target);
    const storeState = usePlannerStore.getState();
    const { nodes: storeNodes, edges: storeEdges } = storeState;
    const currentExplanation = getElectricalSnapshot(storeState).currentModel.byEdgeId.get(id);

    // Topologieabhängiger Betriebsstrom aus dem gemeinsamen Strommodell
    // (`modelCurrent` aus dem Store-Selektor — dieselbe Quelle wie Engine und
    // Live-Validierung). `null` = nicht bestimmbar (Datenlücke): Die Anzeige
    // rechnet dann mit 0 A, meldet es aber als eigenen Befund statt eine
    // Zahl zu erfinden.
    const I = modelCurrent ?? 0;
    const currentUndetermined = modelCurrent === null;

    // Gemeinsame Kanten-Auswertung (Domäne, Länge, Solar-String-Vmp,
    // Verlegebedingungen, verlegter vs. empfohlener Querschnitt).
    const evaluation = evaluateCableEdge({
      edge: {
        id,
        source,
        target,
        sourceHandle: resolvedSourceHandle,
        targetHandle: resolvedTargetHandle,
        data,
      },
      sourceNode,
      targetNode,
      nodes: storeNodes,
      edges: storeEdges,
      routeLengthPx,
      sourcePosition: { x: sourceX, y: sourceY },
      targetPosition: { x: targetX, y: targetY },
      operatingCurrent: I,
      currentExplanation,
      dcSystemVoltage,
      fallbackLengthMeters: 1,
    });

    const {
      length,
      lengthIsEstimated,
      crossSection,
      recommendedCrossSection,
      undersized: crossSectionUndersized,
      edgeDomain,
      sysVoltage,
    } = evaluation;
    // Drei Zustände, nicht zwei (dreißigste Fassung): Eine Vorlagen-Annahme ist
    // kein Messwert des Nutzers. Vorher stand für sie „(eingetragen)" im
    // Tooltip — dieselbe Sorte stiller Behauptung wie ein erfundener
    // Datenblattwert.
    const lengthIsAssumption = data?.lengthIsAssumption === true;
    // maxFuseForDisplay mit Verlegebedingungen: Nicht-Normquerschnitte
    // (importierte 95 mm²) dürfen das Edge-Rendering nicht mit RangeError
    // crashen — für Label/Metrics wird auf die größte Normstufe ≤ cs
    // geklemmt, gewarnt wird separat über collectEdgeErrors.
    const maxFuse = maxFuseForDisplay(crossSection, data);
    const strokeWidth = calculateStrokeWidth(crossSection);
    const animationDuration = calculateAnimationDuration(I);

    return {
      length,
      lengthIsEstimated,
      lengthIsAssumption,
      crossSection,
      recommendedCrossSection,
      crossSectionUndersized,
      maxFuse,
      strokeWidth,
      animationDuration,
      I,
      currentUndetermined,
      sourceNode,
      targetNode,
      edgeDomain,
      sysVoltage,
    };
    // Dependencies include node data, system load, electricalVersion, and coordinates to force re-calc when anything relevant changes including moves.
    // sNodeData/tNodeData/systemLoad/electricalVersion werden hier nicht direkt referenziert, sondern lesen
    // Live-Daten über getNode(); sie sind bewusste Re-Compute-Trigger. Strom und Systemspannung kommen
    // dagegen als Werte aus dem Selektor und hängen an KEINER handgepflegten Feldliste.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    id,
    getNode,
    currentCalculationMethod,
    currentExplanationVoltage,
    modelCurrent,
    dcSystemVoltage,
    data?.length,
    data?.lengthIsAssumption,
    data?.crossSection,
    data?.edgeDomain,
    data?.installationCondition,
    data?.ambientC,
    data?.bundledCircuits,
    data?.cableInsulation,
    data?.manufacturerIzA,
    routeLengthPx,
    source,
    target,
    sNodeData,
    tNodeData,
    systemLoad,
    sourceX,
    sourceY,
    targetX,
    targetY,
    resolvedSourceHandle,
    resolvedTargetHandle,
    electricalVersion,
  ]);

  const effectiveProtection = useMemo(
    () =>
      edgeDomain === 'AC_230V'
        ? undefined
        : resolveEffectiveDcEdgeProtection(
            {
              sourceHandle: resolvedSourceHandle,
              targetHandle: resolvedTargetHandle,
              data,
            },
            sourceNode ??
              (sourceNodeType ? { id: source, type: sourceNodeType, data: sNodeData } : undefined),
            targetNode ?? (targetNodeType ? { id: target, type: targetNodeType, data: tNodeData } : undefined)
          ),
    [
      edgeDomain,
      resolvedSourceHandle,
      resolvedTargetHandle,
      data,
      source,
      target,
      sourceNode,
      targetNode,
      sourceNodeType,
      targetNodeType,
      sNodeData,
      tNodeData,
    ]
  );

  const { hasDropError, errors } = useMemo(() => {
    // Kumulierter Spannungsfall — einheitlich über die Shared-Helper berechnet.
    const { totalDropPercentage, hasDropError: dropError } = hasVoltageDropError({
      isAC: edgeDomain === 'AC_230V',
      I,
      length,
      crossSection,
      sysVoltage,
      cumulativeDropVolts: cumulativeDrop,
    });

    // ELE-007: Solar-Zuleitungen brauchen eine Sicherung ≥ 1,56 × Isc —
    // der Floor wird topologiebewusst über alle speisenden Parallel-Strings abgeleitet (0 bei Nicht-Solar).
    const fuseFloor =
      edgeDomain === 'Solar' && sourceNode && targetNode
        ? solarEdgeFuseFloorOf(
            usePlannerStore.getState().nodes,
            {
              id,
              source,
              target,
              sourceHandle: resolvedSourceHandle,
              targetHandle: resolvedTargetHandle,
            },
            usePlannerStore.getState().edges
          )
        : undefined;

    // ELE-011: Die PRÜFUNG nutzt die zweistufige Grenze des verlegten
    // Querschnitts (Normzeile / aufrundende Normstufe / Modellrand), NICHT den
    // geklemmten Anzeigewert `maxFuse` (Label „Max: … A“ bleibt bei der
    // ehrlichen Untergrenze). Für Nicht-Norm oberhalb des Modellrands ist das
    // kritische Limit 0 — dort meldet die Kante nur den Lückenbefund, die
    // Engine parallel UNVERIFIABLE (dieselbe Datenlage, ein Urteil).
    // ELE-012: Unterhalb der kleinsten Tabellenzeile (1,5 mm²) ist der Status
    // `belowModel` — ebenfalls kein kritisches Limit (der Klemm-Wert 1,5 mm²
    // wäre eine Behauptung über ein größeres Kabel). Die Tabelle-Aussagen
    // bleiben hier aus; die Kante meldet zwingend `cross-section-undersized`
    // (kritisch, da die Empfehlung nie unter 1,5 mm² liegt) und die Engine
    // UNVERIFIABLE — dieselbe Datenlage, ein Urteil. Label „Max: … A“ bleibt
    // über `maxFuseForDisplay` = 0 verborgen.
    const fuseLimit = fuseLimitForInstalledCrossSection(crossSection, data);
    const collectedErrors = collectEdgeErrors({
      edgeDomain,
      data,
      I,
      maxFuse: fuseLimit.status === 'modelCapped' ? fuseLimit.maxFuse : 0,
      conservativeMaxFuse: fuseLimit.conservativeMaxFuse,
      crossSection,
      recommendedCrossSection,
      isPlus,
      sourceNodeType: sourceNode?.type ?? sourceNodeType,
      targetNodeType: targetNode?.type ?? targetNodeType,
      fuseFloor,
      length,
      totalDropPercentage,
      effectiveProtection,
    });

    // EHRLICHE MELDUNG statt erfundener Zahl (Prinzip: Datenlücke ≠ Fehler):
    // Wenn das Strommodell den Betriebsstrom der Leitung nicht bestimmen kann
    // (Last ohne Watt-/Ampere-Angabe), wird dies als Warnung angezeigt — die
    // Engine meldet dieselbe Kante parallel als „nicht prüfbar" (Gap-Prinzip).
    // Es wird NICHT stillschweigend mit 0 A gerechnet, als wäre alles sicher.
    if (currentUndetermined) {
      collectedErrors.push({
        ruleId: 'current-undetermined',
        severity: 'warning',
        message:
          'Ib nicht bestimmbar — Betriebsstrom unklar (Last ohne W/A-Angabe). Thermik & Spannungsfall nicht bewertet!',
        source: 'Strommodell: Datenlücke (die Engine meldet die Kante parallel als „nicht prüfbar“)',
      });
    }

    return { hasDropError: dropError, errors: collectedErrors };
    // sNodeData/tNodeData triggern die Solar-Fuse-Floor-Neuberechnung (liest nur die Endpunkte der Kante).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    edgeDomain,
    I,
    length,
    crossSection,
    sysVoltage,
    cumulativeDrop,
    sourceNode,
    targetNode,
    sourceNodeType,
    targetNodeType,
    source,
    target,
    resolvedSourceHandle,
    resolvedTargetHandle,
    data,
    recommendedCrossSection,
    isPlus,
    currentUndetermined,
    effectiveProtection,
    sNodeData,
    tNodeData,
    electricalVersion,
  ]);
  // §3.4 (Freigabe 2026-11-04): Die Domänenfarbe bleibt auch bei verletztem
  // Spannungsfall — der Zustand sitzt im Strichmuster `8 6`, der Laufanimation
  // und dem Label-Chip. Ersetzte `--error` die Farbe, war die Fehlerleitung in
  // beiden Themen farbgleich mit einer anderen Leitung.
  const stroke = getWireColor({ edgeDomain, isPlus });
  const emphasized = selected || isHovered;
  const isBackbone = useMemo(
    () => isBackboneConnection(sourceNodeType, targetNodeType),
    [sourceNodeType, targetNodeType]
  );
  // Linienstärke kodiert die Rolle der Leitung (Backbone 3 px / normal 2 px),
  // nicht mehr den Querschnitt — der steht im Label. Siehe utils/cableStyle.ts.
  const renderedStrokeWidth = cableStrokeWidth({ isBackbone, emphasized, trunkMode });
  const routeStatusDetails = routeStatusDetailsFor({
    fallbackHitsObstacles: routeInvalid,
    tightMarginUsed: routeTight,
  });

  // Sichtbarkeit des Labels: kompakt = nur bei Auswahl oder nach Tap.
  // Nachtest Bug 16: Im Modus „Physisch“ (Frage: Wo liegt es?) sind die
  // Längen-Labels immer sichtbar — sonst unterscheidet sich der Modus
  // nicht von „Planung“.
  // Einlinien-Ansicht (DIN EN 61082): Desktop-Labels nur auf Hauptsträngen
  // (Backbone), bei Hover oder Auswahl statt dauerhaft auf jeder Leitung.
  const physicalMode = usePlannerStore((state) => state.plannerMode) === 'physisch';
  const planView = usePlannerStore((state) => state.planView ?? 'detail');
  const isSingleLine = planView === 'single-line';
  const singleLineConductorCount =
    isSingleLine &&
    typeof (data as { singleLineConductorCount?: unknown } | undefined)?.singleLineConductorCount === 'number'
      ? Number((data as { singleLineConductorCount?: number }).singleLineConductorCount)
      : 0;
  const labelVisible = isSingleLine
    ? isBackbone || selected || isHovered || tapRevealed || physicalMode
    : !isCompact || selected || tapRevealed || physicalMode;

  /**
   * L1/L10 (Layout-Runde 27.10.2026): Der Routing-Pass meldet, wenn für die
   * volle Beschriftung kein Platz war, der nicht auf einer Karte oder einer
   * fremden Beschriftung liegt. `labelCompact` ⇒ nur der Querschnitt (~60 px
   * statt 156 px); `labelHidden` ⇒ gar keine Beschriftung, weil auch die
   * Kurzform keinen freien Platz gefunden hat. Zwei deckungsgleiche Chips
   * lesen sich als EIN Label mit vermischten Zahlen — das ist der Fehler, den
   * die beiden Marken verhindern. Die Werte stehen unverändert im Inspector,
   * und ein Klick auf die Leitung wählt sie.
   */
  const labelCompact = globalRoute?.labelCompact === true;
  const labelHidden = globalRoute?.labelHidden === true;

  const crossSectionToken = formatDeDecimal(crossSection);
  const lengthToken = formatDeFixed(length, 1);
  const recommendedToken = formatDeDecimal(recommendedCrossSection);
  // Der ausgeschriebene Warnsatz wanderte aus dem Chip in den `title` (L10):
  // „zu klein · … (empf. 70)“ machte das Label rund 270 px breit und damit
  // breiter als jede Prüfbox — der Chip lag auf Karten und Nachbar-Labels.
  const undersizedTitle = crossSectionUndersized
    ? `Querschnitt zu klein: verlegt ${crossSectionToken} mm², gefordert ${recommendedToken} mm² (Spannungsfall/Thermik)`
    : undefined;
  const labelTitle = labelCompact
    ? [wireId, undersizedTitle, `Länge ${lengthToken} m`].filter(Boolean).join(' · ')
    : undersizedTitle;

  const canDragSegments = Boolean(selected && !readOnlyShare && !isSingleLine);
  const activeWaypoints = segmentDrag ? segmentDrag.previewWaypoints : routeWaypoints;
  const previewPath = useMemo(
    () => (segmentDrag ? waypointsToPath([...segmentDrag.previewWaypoints], ROUTE_BORDER_RADIUS) : null),
    [segmentDrag]
  );
  const activeEdgePath = previewPath ?? edgePath;
  const draggableSegments = useMemo(
    () => (canDragSegments ? extractDraggableSegments(activeWaypoints) : []),
    [canDragSegments, activeWaypoints]
  );

  React.useLayoutEffect(() => {
    const pendingKey = pendingFocusHandleKeyRef.current;
    if (!pendingKey) return;
    const targetHandle = segmentHandleRefs.current.get(pendingKey);
    if (!targetHandle) return;
    pendingFocusHandleKeyRef.current = null;
    if (typeof document !== 'undefined' && document.activeElement !== targetHandle) {
      targetHandle.focus({ preventScroll: true });
    }
  }, [draggableSegments]);

  const handleSegmentKeyDown = React.useCallback(
    (event: React.KeyboardEvent<SVGGElement>, segment: DraggableSegment) => {
      if (readOnlyShare || isSingleLine) return;

      const isHorizontal = segment.orientation === 'horizontal';
      const step = event.shiftKey ? SEGMENT_NUDGE_COARSE_STEP : PLANNER_SNAP_GRID[0];

      switch (event.key) {
        case 'ArrowUp':
        case 'ArrowDown':
        case 'ArrowLeft':
        case 'ArrowRight': {
          event.preventDefault();
          event.stopPropagation();

          let deltaPx = 0;
          if (isHorizontal && event.key === 'ArrowUp') deltaPx = -step;
          else if (isHorizontal && event.key === 'ArrowDown') deltaPx = step;
          else if (!isHorizontal && event.key === 'ArrowLeft') deltaPx = -step;
          else if (!isHorizontal && event.key === 'ArrowRight') deltaPx = step;

          if (deltaPx === 0) return;

          const nextWaypoints = nudgeOrthogonalSegment(
            routeWaypoints,
            segment.index,
            deltaPx,
            PLANNER_SNAP_GRID
          );
          if (waypointsEqual(routeWaypoints, nextWaypoints)) return;

          const nextIndex = findShiftedSegmentIndex(nextWaypoints, segment, deltaPx, PLANNER_SNAP_GRID);
          if (nextIndex !== null && nextIndex !== segment.index) {
            pendingFocusHandleKeyRef.current = `${nextIndex}-${segment.orientation}`;
          }

          usePlannerStore.getState().setEdgeLockedWaypoints(id, nextWaypoints);
          return;
        }
        case 'Home': {
          event.preventDefault();
          event.stopPropagation();
          segmentDragCleanupRef.current?.();
          setSegmentDrag(null);
          pendingFocusHandleKeyRef.current = null;
          usePlannerStore.getState().setEdgeIntent(id, 'auto');
          return;
        }
        case 'Escape': {
          event.preventDefault();
          event.stopPropagation();
          pendingFocusHandleKeyRef.current = null;
          if (segmentDrag) {
            segmentDragCleanupRef.current?.();
            setSegmentDrag(null);
          } else {
            event.currentTarget.blur();
          }
          return;
        }
        default:
          return;
      }
    },
    [id, isSingleLine, readOnlyShare, routeWaypoints, segmentDrag]
  );

  const startSegmentDrag = React.useCallback(
    (event: React.PointerEvent<SVGGElement>, segmentIndex: number, orientation: SegmentOrientation) => {
      if (readOnlyShare || isSingleLine) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();

      segmentDragCleanupRef.current?.();
      const startWaypoints = routeWaypoints.map((point) => ({ x: point.x, y: point.y }));
      let latestWaypoints: Point[] = startWaypoints;

      setSegmentDrag({
        segmentIndex,
        orientation,
        originalWaypoints: startWaypoints,
        previewWaypoints: startWaypoints,
      });

      const toFlowPoint = (clientX: number, clientY: number): Point =>
        typeof screenToFlowPosition === 'function'
          ? screenToFlowPosition({ x: clientX, y: clientY })
          : { x: clientX, y: clientY };

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const flowPoint = toFlowPoint(moveEvent.clientX, moveEvent.clientY);
        const nextWaypoints = moveOrthogonalSegment(
          startWaypoints,
          segmentIndex,
          flowPoint,
          PLANNER_SNAP_GRID
        );
        if (waypointsEqual(latestWaypoints, nextWaypoints)) return;
        latestWaypoints = nextWaypoints;
        setSegmentDrag((prev) => (prev ? { ...prev, previewWaypoints: nextWaypoints } : null));
      };

      const cleanup = () => {
        if (typeof window !== 'undefined') {
          window.removeEventListener('pointermove', handlePointerMove);
          window.removeEventListener('pointerup', handlePointerUp);
          window.removeEventListener('pointercancel', handlePointerCancel);
        }
        segmentDragCleanupRef.current = null;
      };

      const handlePointerUp = () => {
        cleanup();
        setSegmentDrag(null);
        if (!waypointsEqual(startWaypoints, latestWaypoints)) {
          usePlannerStore.getState().setEdgeLockedWaypoints(id, latestWaypoints);
        }
      };

      const handlePointerCancel = () => {
        cleanup();
        setSegmentDrag(null);
      };

      segmentDragCleanupRef.current = cleanup;
      if (typeof window !== 'undefined') {
        window.addEventListener('pointermove', handlePointerMove);
        window.addEventListener('pointerup', handlePointerUp);
        window.addEventListener('pointercancel', handlePointerCancel);
      }
    },
    [id, isSingleLine, readOnlyShare, routeWaypoints, screenToFlowPosition]
  );

  return (
    <>
      {/* R9: Routing-Ausnahmen pro Leitung sichtbar, nicht nur aggregiert im
          Berichtsteil „Kabeltrassen“ (`routingStatusView`). `fallbackHitsObstacles` = Fallback unterschreitet
          die normale Bauteil-Reserve (rot, gepunktet); `tightMarginUsed` =
          verringerte Reserve an einer Engstelle (neutral, §3.4 — die Engstelle
          ist ein Zustand, keine Domäne, und eine akzentfarbene Halbung wäre zur
          Plus-Leitung farbgleich). Ob auch der
          verbindliche Mindestabstand verletzt ist, prüft das Final-Gate (I3).
          Der Halo liegt UNTER der Leitung und ändert weder Pfad noch Trefferzone. */}
      {(routeInvalid || routeTight) && (
        <path
          d={activeEdgePath}
          fill="none"
          stroke={routeInvalid ? 'var(--error)' : 'var(--text-high)'}
          strokeWidth={renderedStrokeWidth + 6}
          strokeLinecap="round"
          strokeDasharray="2 7"
          opacity={0.7}
          style={{ pointerEvents: 'none' }}
          aria-hidden="true"
        />
      )}
      {segmentDrag && (
        <path
          data-testid="cable-segment-drag-ghost"
          d={edgePath}
          fill="none"
          stroke={stroke}
          strokeWidth={Math.max(1.5, renderedStrokeWidth - 0.5)}
          strokeDasharray="5 4"
          opacity={0.45}
          style={{ pointerEvents: 'none' }}
          aria-hidden="true"
        />
      )}
      <BaseEdge
        id={id}
        path={activeEdgePath}
        markerEnd={markerEnd}
        interactionWidth={44}
        style={{
          ...style,
          strokeWidth: renderedStrokeWidth,
          stroke,
          // Fehler-Kanten bekommen ihr Dash direkt hier; der frühere zusätz-
          // liche .planner-edge-error-dash-Pfad lag doppelt über dem BaseEdge
          // (durchgezogene Fehlerfarbe + gestrichelte Fehlerfarbe) und ließ
          // die Leitung optisch doppelt/verbreitert erscheinen. Die Lauf-
          // animation der alten Klasse (wire-error-dash) bleibt über die
          // inline-Animation erhalten — BaseEdge akzeptiert kein className.
          strokeDasharray: hasDropError
            ? '8 6'
            : edgeDomain === 'AC_230V'
              ? '10 6'
              : edgeDomain === 'Solar'
                ? '3 5'
                : undefined,
          animation: hasDropError ? 'wire-error-dash 1s linear infinite' : undefined,
          filter: emphasized ? 'drop-shadow(0 0 4px var(--edge-glow))' : undefined,
          transition: segmentDrag ? undefined : 'stroke-width 0.3s ease, stroke 0.3s ease',
          cursor: 'pointer',
        }}
      />

      {/* Strom-Partikel nur auf belasteten Leitungen: animationDuration ist 0,
          wenn kein Strom fließt (I = 0), und der Kreis wird dann gar nicht
          erst gerendert. */}
      {animationDuration > 0 && (
        <circle
          className="planner-flow-particle"
          r={Math.max(2, renderedStrokeWidth)}
          fill={stroke}
          aria-hidden="true"
        >
          <animateMotion dur={`${animationDuration}s`} repeatCount="indefinite" path={edgePath} />
        </circle>
      )}

      {/* DIN EN 61082 Adernzahl-Kerbe in der Einlinien-Ansicht (≥ 2 Leiter). */}
      {isSingleLine && singleLineConductorCount >= 2 && (
        <g
          data-testid="single-line-conductor-notch"
          data-conductor-count={singleLineConductorCount}
          style={{ pointerEvents: 'none' }}
          aria-hidden="true"
        >
          <line
            x1={labelX - 5}
            y1={labelY + 7}
            x2={labelX + 5}
            y2={labelY - 7}
            stroke={stroke}
            strokeWidth={1.6}
            strokeLinecap="round"
          />
          <text
            x={labelX + 8}
            y={labelY - 6}
            fill="var(--text-high)"
            stroke="var(--surface-panel)"
            strokeWidth={3}
            paintOrder="stroke"
            fontFamily="var(--font-mono), ui-monospace, monospace"
            fontSize={11}
            fontWeight={600}
            textAnchor="start"
          >
            {singleLineConductorCount}
          </text>
        </g>
      )}

      {/* Label: compact auf der Zeichenfläche, mit Messwerten bei Auswahl/Touch.
          Der opaque Labelgrund und die Domain-Markierung passen zu den orthogonalen
          Trassen, ohne in deren Routing-Geometrie einzugreifen.
          `labelHidden` (L1): keine Beschriftung zeichnen, wenn der Pass keinen
          kollisionsfreien Platz gefunden hat. */}
      {labelVisible && !labelHidden && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY + labelNudgeY + (isSingleLine && singleLineConductorCount >= 2 ? 18 : 0)}px)`,
              pointerEvents: 'all',
              cursor: 'pointer',
            }}
            onClick={() => {
              revealLabel();
              usePlannerStore.getState().focusElement(id, 'edge');
            }}
            className={`nodrag nopan edge-label ${
              edgeDomain === 'AC_230V'
                ? 'edge-label--ac'
                : edgeDomain === 'Solar'
                  ? 'edge-label--solar'
                  : isPlus
                    ? 'edge-label--dc-plus'
                    : 'edge-label--dc-minus'
            } ${hasDropError ? 'edge-label--error' : ''}`}
          >
            {/* Kernlabel zeigt den VERLEGTEN Querschnitt; eine unterschrittene
                Empfehlung bleibt als ⚠ direkt an der betroffenen Leitung
                sichtbar (der Satz dazu steht in `title`, im Prüfbericht und im
                Inspector). In der Kurzform (`labelCompact`) bleibt nur der
                Querschnitt — Länge und Domain stehen dann im `title`. */}
            <span className="edge-label-main">
              {!labelCompact && wireId && (
                <span className="edge-label__wire-id" data-testid="edge-wire-id">
                  {wireId}
                </span>
              )}
              {!labelCompact && (
                <span className="edge-label__domain">
                  {edgeDomain === 'AC_230V'
                    ? '230 V'
                    : edgeDomain === 'Solar'
                      ? 'SOLAR'
                      : isPlus
                        ? 'DC +'
                        : 'DC −'}
                </span>
              )}
              <span
                className={`edge-label__spec ${crossSectionUndersized ? 'edge-label__spec--error' : ''}`}
                title={labelTitle}
              >
                {labelCompact
                  ? `${crossSectionUndersized ? '⚠ ' : ''}${crossSectionToken} mm²`
                  : `${crossSectionUndersized ? '⚠ · ' : '· '}${crossSectionToken} mm² · ${lengthToken} m`}
              </span>
            </span>
            {emphasized && routeInvalid && (
              <span className="edge-label__error-message">
                Abstandshinweis: Leitung liegt zu nah an einem Bauteil.
              </span>
            )}
            {emphasized && routeTight && (
              <span className="edge-label__note">
                Engstelle: reduzierte Bauteil-Reserve; verbindlicher Mindestabstand wird separat geprüft.
              </span>
            )}

            {/* Details bei Auswahl / Hover */}
            {emphasized && edgeDomain === 'AC_230V' ? (
              <>
                <span className="edge-label__detail">
                  real ausführen: {acCableComposition(crossSection).label} (L/N je{' '}
                  {formatDeDecimal(crossSection)} mm² + PE{' '}
                  {formatDeDecimal(acCableComposition(crossSection).protectiveEarth)} mm² · Tab. 54.2)
                </span>
                <span className="edge-label__note">
                  {data?.acProtection?.kind === 'rcbo'
                    ? 'FI/LS gewählt (RCBO, 30 mA) — Abschaltung wird geschätzt'
                    : 'FI/LS (RCD ≤ 30 mA) einplanen — Abschaltung wird geschätzt'}
                </span>
                {/* Auch AC-Kanten zeigen ihren Spannungsfall-Fehler (Bug 10). */}
                {errors.map((err, idx) => (
                  <span key={`${err.ruleId}-${idx}`} className="edge-label__error-message">
                    {toPlainGerman(err.message)}
                  </span>
                ))}
              </>
            ) : emphasized ? (
              <>
                {effectiveProtection?.effectiveFuseSize != null && (
                  <span className="edge-label__fuse">
                    {effectiveProtection.source === 'fused-busbar-slot' &&
                    effectiveProtection.primarySlot !== null
                      ? `${effectiveProtection.effectiveFuseSize}A Sicherung (Slot ${effectiveProtection.primarySlot.slot.slot})`
                      : `${effectiveProtection.effectiveFuseSize}A Sicherung`}
                  </span>
                )}
                {maxFuse > 0 && <span className="edge-label__hint">Max: {maxFuse}A</span>}
                {errors.map((err, idx) => (
                  <span key={`${err.ruleId}-${idx}`} className="edge-label__error-message">
                    {toPlainGerman(err.message)}
                  </span>
                ))}
              </>
            ) : null}
          </div>
        </EdgeLabelRenderer>
      )}

      <path
        id={id + '_interaction'}
        className="planner-edge-hit-target"
        d={activeEdgePath}
        fill="none"
        stroke="transparent"
        strokeOpacity={0}
        strokeWidth={44}
        style={{ cursor: 'pointer', pointerEvents: 'stroke' }}
        onClick={() => {
          revealLabel();
          usePlannerStore.getState().focusElement(id, 'edge');
        }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        <title>
          {`${formatDeFixed(length, 2)} m${lengthIsAssumption ? ' (Planungsannahme aus der Vorlage — im Inspektor überschreibbar)' : lengthIsEstimated ? ' (Schätzung: gerouteter Verlegeweg)' : ' (eingetragen)'} | ${formatDeDecimal(crossSection)} mm²${routeCrossings > 0 ? ` | ${routeCrossings} Kreuzung(en)` : ''}${routeStatusDetails.length > 0 ? ` | ${routeStatusDetails.join('; ')}` : ''}`}
        </title>
      </path>

      {draggableSegments.map((segment, segmentListIndex) => {
        const isDraggingThis = segmentDrag?.segmentIndex === segment.index;
        const isHorizontal = segment.orientation === 'horizontal';
        const cursor = isHorizontal ? 'ns-resize' : 'ew-resize';
        const handleTitle = isHorizontal ? 'Segment vertikal verschieben' : 'Segment horizontal verschieben';
        const segmentNumber = segmentListIndex + 1;
        const handleAriaLabel = isHorizontal
          ? `Segment ${segmentNumber} von ${draggableSegments.length} vertikal verschieben`
          : `Segment ${segmentNumber} von ${draggableSegments.length} horizontal verschieben`;
        const currentCoord = Math.round(isHorizontal ? segment.midpoint.y : segment.midpoint.x);
        const minCoord = Math.min(-10000, currentCoord - 1000);
        const maxCoord = Math.max(10000, currentCoord + 1000);
        const valueText = isHorizontal
          ? `Y-Position ${currentCoord} Pixel`
          : `X-Position ${currentCoord} Pixel`;
        const handleKey = `${segment.index}-${segment.orientation}`;
        const iconStroke = isDraggingThis ? 'var(--surface-canvas)' : stroke;
        return (
          <g
            key={handleKey}
            ref={(el) => {
              if (el) {
                segmentHandleRefs.current.set(handleKey, el);
              } else {
                segmentHandleRefs.current.delete(handleKey);
              }
            }}
            transform={`translate(${segment.midpoint.x}, ${segment.midpoint.y})`}
            className="nodrag nopan cable-segment-handle"
            tabIndex={0}
            role="slider"
            aria-label={handleAriaLabel}
            aria-orientation={isHorizontal ? 'vertical' : 'horizontal'}
            aria-valuemin={minCoord}
            aria-valuemax={maxCoord}
            aria-valuenow={currentCoord}
            aria-valuetext={valueText}
            data-testid={`cable-segment-handle-${segment.index}`}
            data-orientation={segment.orientation}
            data-dragging={isDraggingThis ? 'true' : 'false'}
            style={{ cursor, pointerEvents: 'all' }}
            onPointerDown={(event) => startSegmentDrag(event, segment.index, segment.orientation)}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => handleSegmentKeyDown(event, segment)}
          >
            <g style={{ transform: 'scale(calc(1 / max(0.25, var(--planner-viewport-zoom, 1))))' }}>
              <title>{handleTitle}</title>
              <circle
                r={14}
                fill="transparent"
                style={{ pointerEvents: 'all' }}
                data-testid={`cable-segment-handle-hit-${segment.index}`}
              />
              <circle
                className="cable-segment-handle__knob"
                r={isDraggingThis ? 11 : 9}
                fill={isDraggingThis ? stroke : 'var(--surface-panel)'}
                stroke={isDraggingThis ? 'var(--text-high)' : stroke}
                strokeWidth={isDraggingThis ? 2 : 1.5}
                style={{ pointerEvents: 'all' }}
              />
              {isHorizontal ? (
                <path
                  d="M 0 -5 L 0 5 M -2.5 -2.5 L 0 -5 L 2.5 -2.5 M -2.5 2.5 L 0 5 L 2.5 2.5"
                  fill="none"
                  stroke={iconStroke}
                  strokeWidth={1.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ pointerEvents: 'none' }}
                  aria-hidden="true"
                />
              ) : (
                <path
                  d="M -5 0 L 5 0 M -2.5 -2.5 L -5 0 L -2.5 2.5 M 2.5 -2.5 L 5 0 L 2.5 2.5"
                  fill="none"
                  stroke={iconStroke}
                  strokeWidth={1.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ pointerEvents: 'none' }}
                  aria-hidden="true"
                />
              )}
            </g>
          </g>
        );
      })}
    </>
  );
};

export default React.memo(CableEdge);
