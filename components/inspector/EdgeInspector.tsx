import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type Connection, type Edge } from '@xyflow/react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RadioCardGroup, RadioCardOption } from '@/components/ui/RadioCardGroup';
import { InspectorField, InspectorNumberField } from './InspectorField';
import { InspectorReadOnlyContext, InspectorSection, useInspectorReadOnly } from './InspectorSection';
import { formatFuseTypeOption, RcdTypeSelectField } from './ProtectionControls';
import { type CableEdgeData } from '../edges/CableEdge';
import { useCableRoute } from '../edges/utils/cableRouteStore';
import {
  extractDraggableSegments,
  findShiftedSegmentIndex,
  nudgeOrthogonalSegment,
  waypointsEqual,
  type DraggableSegment,
} from '../edges/utils/segmentDrag';
import { PLANNER_SNAP_GRID } from '../planner/grid';
import type { Point } from '../../lib/routing/geometry';
import { PX_PER_METER } from '../../lib/units';
import { buildEdgeSchemaRules } from '../ui/ValidatingInput';
import { FUSE_MAP } from '../../lib/electrical';
import { formatDeDecimal, formatDeFixed } from '../../lib/formatDe';
import type { PlannerFlowNode } from '../nodes/types';
import { formatFixedDe } from '../nodes/formatNumber';
import type { ReconnectEdgeResult } from '../../store/slices/types';
import { connectionRejectionMessage } from '../planner/utils/connectionFeedback';
import { decodeEndpointValue, encodeEndpointValue, listCompatibleEndpoints } from './edgeEndpoints';
import {
  FUSE_TYPE_LABELS,
  FUSE_TYPES,
  isFuseType,
  maxVoltageVOfFuseType,
  type FuseType,
} from '../../lib/shortCircuit';
import { edgeIntentOf } from '../../lib/electricalGraph/intent';
import { QUALIFIED_PERSONNEL_NOTICE } from '../../lib/verify/acScope';
import {
  CABLE_INSULATION_LABELS,
  CABLE_INSTALLATION_CONDITIONS,
  cableIzFor,
  maxFuseForConditions,
  resolveCableConditions,
  type CableConditionFields,
  type CableConditionPatch,
} from '../../lib/cableConditions';
import {
  MCB_BREAKING_CAPACITY_KA_OPTIONS,
  UPSTREAM_IMPEDANCE_ASSUMPTION_OHM,
  acCableComposition,
  evaluateAcEdgeProtection,
  type AcProtectionDescriptor,
} from '../../lib/acProtection';

export interface EdgeEndpointsOpenRequest {
  edgeId: string | null;
  nonce: number;
}

export interface EdgeInspectorProps {
  edge: Edge<CableEdgeData>;
  /** Aktive DC-Systemspannung (V) zur Kennzeichnung der Sicherungs-Spannungsfestigkeit. */
  systemVoltage?: number;
  onChangeLength: (id: string, length: number) => void;
  onChangeFuseSize?: (id: string, fuseSize: number) => void;
  /** AUDIT ELE-004: Position der Sicherung ab Batteriepol (m). */
  onChangeFuseOffset?: (id: string, fuseOffset: number) => void;
  /** AUDIT DOM-002: Bauform der Sicherung (Abschaltvermögens-Check). */
  onChangeFuseType?: (id: string, fuseType: string | undefined) => void;
  /** Konventioneller Auslösestrom I₂ (A) aus dem Datenblatt des Produkts. */
  onChangeFuseI2?: (id: string, i2A: number) => void;
  /** AUDIT DOM-001: AC-Schutzorgan (LS/RCBO, Charakteristik, Icn). */
  onChangeAcProtection?: (id: string, acProtection: AcProtectionDescriptor | undefined) => void;
  /** V2-INTENT-002: Verbindlichkeit der Leitung gegenüber der Automatik. */
  onChangeIntent?: (id: string, intent: 'auto' | 'user' | 'locked') => void;
  /** Manuell verschobene Wegpunkte einer Leitung festschreiben (WCAG 2.5.7 Einzelzeiger-Alternative). */
  onChangeLockedWaypoints?: (id: string, lockedWaypoints: readonly Point[]) => void;
  /** P0-3: auswählbare Verlegebedingungen (Temperatur, Bündelung, Leitungstyp). */
  onChangeCableConditions?: (id: string, patch: CableConditionPatch) => void;
  /** UX-009: Zerstörungsfreies Umhängen von Quell- oder Zielanschluss. */
  onReconnectEdge?: (id: string, connection: Connection) => ReconnectEdgeResult;
  nodes?: PlannerFlowNode[];
  edges?: Edge[];
  /** Anzahl kanonisch gebündelter Leiter im Einlinienplan (> 1 blendet Hinweisbanner ein). */
  bundledConductorCount?: number;
  /** Blendet „Verlauf zurücksetzen“ in Ansichten ohne manuelles Routing (z. B. Einlinienplan) aus. */
  allowRouteReset?: boolean;
  /** Öffnet die Sektion „Anschlüsse“ für die Zielkante (z. B. via Kontextmenü „Verbindung umhängen“). */
  endpointsOpenRequest?: EdgeEndpointsOpenRequest | null;
  /** Markiert eine verarbeitete `endpointsOpenRequest`-Anfrage als konsumiert. */
  onConsumeEndpointsOpenRequest?: (nonce: number) => void;
  readOnly?: boolean;
}

/**
 * Die drei Stufen, die der Nutzer von Hand setzen darf.
 *
 * `required` (Regel) und `suggested` (Vorschlag) fehlen bewusst: Beides sind
 * Aussagen des Systems über sich selbst. Könnte man sie hier wählen, hieße
 * das, eine Regel per Klick zu behaupten.
 */
const INTENT_CHOICES: { value: 'auto' | 'user' | 'locked'; label: string; hint: string }[] = [
  {
    value: 'auto',
    label: 'Automatik',
    hint: 'Die Auto-Verdrahtung darf diese Leitung umbauen oder ersetzen.',
  },
  {
    value: 'user',
    label: 'Meine Entscheidung',
    hint: 'Topologie bleibt, wie du sie gezogen hast. Widerspricht sie einer Regel, erscheint eine Warnung — geändert wird nichts.',
  },
  {
    value: 'locked',
    label: 'Fixiert',
    hint: 'Zusätzlich bleibt der Kabelweg unverändert: Das Routing rechnet um diese Leitung herum.',
  },
];

const FUSE_TYPE_SHORT_LABELS: Record<FuseType, string> = {
  ato: 'ATO',
  midi: 'MIDI',
  mega: 'MEGA',
  anl: 'ANL',
  mrbf: 'MRBF',
  classT: 'Class T',
  gpv: 'gPV',
};

type NudgeDirection = 'up' | 'down' | 'left' | 'right';

const EMPTY_WAYPOINTS: readonly Point[] = [];

const nudgeButtonKey = (
  edgeId: string,
  segmentIndex: number,
  orientation: DraggableSegment['orientation'],
  direction: NudgeDirection
): string => `${edgeId}:${segmentIndex}-${orientation}-${direction}`;

const requestMatchesEdge = (request: EdgeEndpointsOpenRequest | null | undefined, edgeId: string): boolean =>
  Boolean(request && (request.edgeId === null || request.edgeId === edgeId));

const compactEndpointLabel = (label: string | undefined): string | undefined =>
  label?.split(' — ')[0]?.trim() || undefined;

export function EdgeInspector({
  edge,
  systemVoltage,
  onChangeLength,
  onChangeFuseSize,
  onChangeFuseOffset,
  onChangeFuseType,
  onChangeFuseI2,
  onChangeAcProtection,
  onChangeIntent,
  onChangeLockedWaypoints,
  onChangeCableConditions,
  onReconnectEdge,
  nodes,
  edges,
  bundledConductorCount,
  allowRouteReset = true,
  endpointsOpenRequest,
  onConsumeEndpointsOpenRequest,
  readOnly,
}: EdgeInspectorProps) {
  const contextReadOnly = useInspectorReadOnly();
  const isReadOnly = readOnly ?? contextReadOnly;
  // Die angezeigte Stufe kommt aus DERSELBEN Ableitung, die AutoWire und
  // Routing lesen (`edgeIntentOf`) — nicht aus einem zweiten Feldvergleich im
  // UI. Sonst zeigte der Inspector „Automatik", während AutoWire die Kante
  // längst als Nutzerkante behandelt. `required`/`suggested` fallen für die
  // Anzeige auf die nächstliegende wählbare Stufe zurück.
  const intent = edgeIntentOf(edge);
  const selectedIntent: 'auto' | 'user' | 'locked' =
    intent === 'locked' ? 'locked' : intent === 'auto' || intent === 'suggested' ? 'auto' : 'user';
  const isAc = edge.data?.edgeDomain === 'AC_230V';
  const fallbackBundledCount =
    (edge.data as { singleLineBundledEdgeIds?: readonly string[] } | undefined)?.singleLineBundledEdgeIds
      ?.length ?? 1;
  const effectiveBundledCount = bundledConductorCount ?? fallbackBundledCount;
  const showBundleNotice = effectiveBundledCount > 1;
  const storedCs = edge.data?.crossSection;
  // P0-3: Verlegebedingungen dieser Leitung — EINE Ableitung für Anzeige,
  // AutoWire-Sizing und Prüfbericht. Ein ungültiger Importwert wird als
  // Fehler gezeigt, nicht still auf 30 °C zurückgesetzt.
  const conditionFields: CableConditionFields = {
    installationCondition: edge.data?.installationCondition,
    ambientC: edge.data?.ambientC,
    bundledCircuits: edge.data?.bundledCircuits,
    cableInsulation: edge.data?.cableInsulation,
    manufacturerIzA: edge.data?.manufacturerIzA,
  };
  let cableConditions: ReturnType<typeof resolveCableConditions> | null = null;
  let conditionError = '';
  try {
    cableConditions = resolveCableConditions(conditionFields);
  } catch (error) {
    conditionError = error instanceof Error ? error.message : String(error);
  }
  const hasOwnConditions = cableConditions !== null && cableConditions.kind !== 'reference';
  let conditionIz: number | null = null;
  let conditionMaxFuse: number | null = null;
  if (cableConditions && typeof storedCs === 'number' && storedCs > 0) {
    try {
      conditionIz = cableIzFor(storedCs, cableConditions).correctedIz;
      conditionMaxFuse = maxFuseForConditions(storedCs, cableConditions);
    } catch {
      conditionIz = null;
    }
  }
  const patchConditions = (patch: CableConditionPatch) => {
    if (isReadOnly) return;
    onChangeCableConditions?.(edge.id, patch);
  };
  const nudgeButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pendingFocusButtonKeyRef = useRef<string | null>(null);
  // R1: Ohne eingetragene Länge zeigt das Feld die geroutete Verlegelänge
  // (dieselbe Quelle wie das Kanten-Label) statt einer fiktiven Konstante.
  // Beim Drag des Plans ändert sich die Schätzung live (gedrosselt).
  const globalRoute = useCableRoute(edge.id);
  const routeWaypoints = globalRoute?.waypoints ?? EMPTY_WAYPOINTS;
  const draggableSegments = useMemo(
    () =>
      !isReadOnly && allowRouteReset && Boolean(onChangeLockedWaypoints)
        ? extractDraggableSegments(routeWaypoints)
        : [],
    [isReadOnly, allowRouteReset, onChangeLockedWaypoints, routeWaypoints]
  );

  useLayoutEffect(() => {
    pendingFocusButtonKeyRef.current = null;
  }, [edge.id, isReadOnly, allowRouteReset]);

  useLayoutEffect(() => {
    const pendingKey = pendingFocusButtonKeyRef.current;
    if (!pendingKey) return;
    const targetButton = nudgeButtonRefs.current.get(pendingKey);
    if (!targetButton) return;
    pendingFocusButtonKeyRef.current = null;
    if (typeof document !== 'undefined' && document.activeElement !== targetButton) {
      targetButton.focus({ preventScroll: true });
    }
  }, [draggableSegments]);

  const setNudgeButtonRef = (buttonKey: string) => (el: HTMLButtonElement | null) => {
    if (el) {
      nudgeButtonRefs.current.set(buttonKey, el);
    } else {
      nudgeButtonRefs.current.delete(buttonKey);
    }
  };

  const handleNudgeSegment = (segment: DraggableSegment, deltaPx: number, direction: NudgeDirection) => {
    if (isReadOnly || !allowRouteReset || !onChangeLockedWaypoints) return;
    const nextWaypoints = nudgeOrthogonalSegment(routeWaypoints, segment.index, deltaPx, PLANNER_SNAP_GRID);
    if (!waypointsEqual(routeWaypoints, nextWaypoints)) {
      const nextIndex = findShiftedSegmentIndex(nextWaypoints, segment, deltaPx, PLANNER_SNAP_GRID);
      if (nextIndex !== null && nextIndex !== segment.index) {
        pendingFocusButtonKeyRef.current = nudgeButtonKey(edge.id, nextIndex, segment.orientation, direction);
      } else {
        pendingFocusButtonKeyRef.current = null;
      }
      onChangeLockedWaypoints(edge.id, nextWaypoints);
    }
  };
  const lengthEstimateM =
    globalRoute !== undefined ? Math.round((globalRoute.length / PX_PER_METER) * 10) / 10 : undefined;
  // Bewusst kein calculateMaxFuse: das wirft für Nicht-Normquerschnitte aus
  // alten gespeicherten Plänen (z. B. 3 mm²) einen RangeError und ließ den
  // Inspector crashen. Unbekannte Werte ergeben 0 → kein Hinweis, kein Absturz.
  const maxFuse = typeof storedCs === 'number' && FUSE_MAP[storedCs] !== undefined ? FUSE_MAP[storedCs] : 0;

  // AUDIT DOM-001: AC-Schutzorgan + Mehrleiter-Auswertung, live am Modell.
  const acKind =
    edge.data?.acProtection?.kind === 'mcb' || edge.data?.acProtection?.kind === 'rcbo'
      ? edge.data.acProtection.kind
      : '';
  const acChar =
    edge.data?.acProtection?.characteristic === 'B' || edge.data?.acProtection?.characteristic === 'C'
      ? edge.data.acProtection.characteristic
      : '';
  const acBic = MCB_BREAKING_CAPACITY_KA_OPTIONS.includes(Number(edge.data?.acProtection?.breakingCapacityKA))
    ? Number(edge.data?.acProtection?.breakingCapacityKA)
    : '';
  // Polzahl: ein FI/LS ist bauartbedingt zweipolig; ein LS ist ohne Angabe
  // unbekannt (RCD-004). Der Wert ist im Inspektor pflegbar.
  const acPoles =
    edge.data?.acProtection?.poles === 1 || edge.data?.acProtection?.poles === 2
      ? edge.data.acProtection.poles
      : edge.data?.acProtection?.kind === 'rcbo'
        ? 2
        : '';
  const acResidual =
    edge.data?.acProtection?.residualType === 'AC' ||
    edge.data?.acProtection?.residualType === 'A' ||
    edge.data?.acProtection?.residualType === 'F' ||
    edge.data?.acProtection?.residualType === 'B'
      ? edge.data.acProtection.residualType
      : '';
  const acComposition = isAc && typeof storedCs === 'number' ? acCableComposition(storedCs) : null;
  const tripAssessment = isAc
    ? evaluateAcEdgeProtection({
        ratedCurrentA: Number(edge.data?.fuseSize),
        descriptor: edge.data?.acProtection,
        lengthM: typeof edge.data?.length === 'number' ? edge.data.length : undefined,
        crossSection: typeof storedCs === 'number' ? storedCs : undefined,
        // Woher gespeist (Landstrom/Wechselrichter) weiß die Live-Validierung
        // (A8) mit Knotenzugriff — der Inspektor bewertet die Kante pur
        // gegen die TN-Referenz, ohne FI-Deckung (ehrlich = konservativ).
        sourceKind: 'unknown',
        upstreamRcd: false,
      })
    : null;

  const setAcProtection = (acProtection: AcProtectionDescriptor | undefined) => {
    if (isReadOnly) return;
    onChangeAcProtection?.(edge.id, acProtection);
  };
  const updateAcProtection = (patch: Partial<AcProtectionDescriptor>) => {
    const current = edge.data?.acProtection;
    if (!current) return;
    setAcProtection({ ...current, ...patch });
  };

  const tripVerdictTone =
    tripAssessment?.verdict === 'fail'
      ? 'text-signal font-semibold'
      : tripAssessment?.verdict === 'borderline'
        ? 'text-oxide'
        : tripAssessment?.verdict === 'rcd-covered'
          ? 'text-info'
          : tripAssessment?.verdict === 'ok-with-assumption'
            ? 'text-moss'
            : 'text-muted-foreground';

  const intentSummary =
    selectedIntent === 'locked' ? 'Fixiert' : selectedIntent === 'user' ? 'Meine Wahl' : undefined;

  const dcProtectionSummaryParts: string[] = [];
  if (isFuseType(edge.data?.fuseType)) {
    dcProtectionSummaryParts.push(FUSE_TYPE_SHORT_LABELS[edge.data.fuseType]);
  }
  if (typeof edge.data?.fuseOffset === 'number' && edge.data.fuseOffset > 0) {
    dcProtectionSummaryParts.push(`${edge.data.fuseOffset.toLocaleString('de-DE')} m`);
  }
  if (typeof edge.data?.i2A === 'number' && edge.data.i2A > 0) {
    dcProtectionSummaryParts.push(`I₂ ${edge.data.i2A.toLocaleString('de-DE')} A`);
  }
  const acProtectionSummary =
    acKind !== '' ? `${acKind === 'rcbo' ? 'FI/LS' : 'LS'} ${acChar || 'B'}` : undefined;
  const protectionSummary = isAc
    ? acProtectionSummary
    : dcProtectionSummaryParts.length > 0
      ? dcProtectionSummaryParts.join(' · ')
      : undefined;

  const conditionsSummary = hasOwnConditions ? cableConditions?.label : undefined;

  const showFuseSize = Boolean(onChangeFuseSize) || isReadOnly;
  const showIntent = Boolean(onChangeIntent) || isReadOnly;
  const hasLockedWaypoints =
    Array.isArray(edge.data?.lockedWaypoints) && edge.data.lockedWaypoints.length >= 2;
  const showFuseOffset =
    !isAc && edge.data?.fuseSize !== undefined && (Boolean(onChangeFuseOffset) || isReadOnly);
  const showFuseType =
    !isAc && edge.data?.fuseSize !== undefined && (Boolean(onChangeFuseType) || isReadOnly);
  const showFuseI2 = !isAc && edge.data?.fuseSize !== undefined && (Boolean(onChangeFuseI2) || isReadOnly);
  const hasDcProtectionControls = showFuseOffset || showFuseType || showFuseI2;
  const hasAcProtectionControls = isAc && (Boolean(onChangeAcProtection) || isReadOnly);
  const hasProtectionControls = hasDcProtectionControls || hasAcProtectionControls;
  const showCableConditions = Boolean(onChangeCableConditions) || isReadOnly;

  const canEditEndpoints = Boolean(!isReadOnly && onReconnectEdge && nodes && nodes.length > 0);
  const sourceEndpointOptions = canEditEndpoints
    ? listCompatibleEndpoints(edge, 'source', nodes ?? [], edges ?? [])
    : [];
  const targetEndpointOptions = canEditEndpoints
    ? listCompatibleEndpoints(edge, 'target', nodes ?? [], edges ?? [])
    : [];
  const currentSourceValue = encodeEndpointValue(edge.source, edge.sourceHandle ?? null);
  const currentTargetValue = encodeEndpointValue(edge.target, edge.targetHandle ?? null);
  const currentSourceOption = sourceEndpointOptions.find((option) => option.value === currentSourceValue);
  const currentTargetOption = targetEndpointOptions.find((option) => option.value === currentTargetValue);
  const sourceEndpointSummary = compactEndpointLabel(currentSourceOption?.label);
  const targetEndpointSummary = compactEndpointLabel(currentTargetOption?.label);
  const endpointsSummary =
    sourceEndpointSummary && targetEndpointSummary
      ? `${sourceEndpointSummary} → ${targetEndpointSummary}`
      : (sourceEndpointSummary ?? targetEndpointSummary);

  const initialEndpointsOpen = requestMatchesEdge(endpointsOpenRequest, edge.id);
  const [endpointsOpen, setEndpointsOpen] = useState(initialEndpointsOpen);
  const [trackedEdgeId, setTrackedEdgeId] = useState(edge.id);
  const [handledEndpointsOpenNonce, setHandledEndpointsOpenNonce] = useState<number | null>(
    initialEndpointsOpen && endpointsOpenRequest ? endpointsOpenRequest.nonce : null
  );

  const hasNewMatchingEndpointsOpenRequest =
    Boolean(endpointsOpenRequest) &&
    endpointsOpenRequest!.nonce !== handledEndpointsOpenNonce &&
    requestMatchesEdge(endpointsOpenRequest, edge.id);

  if (edge.id !== trackedEdgeId || hasNewMatchingEndpointsOpenRequest) {
    const nextEndpointsOpen = hasNewMatchingEndpointsOpenRequest;
    if (edge.id !== trackedEdgeId) {
      setTrackedEdgeId(edge.id);
    }
    if (hasNewMatchingEndpointsOpenRequest && endpointsOpenRequest) {
      setHandledEndpointsOpenNonce(endpointsOpenRequest.nonce);
    }
    if (endpointsOpen !== nextEndpointsOpen) {
      setEndpointsOpen(nextEndpointsOpen);
    }
  }

  useEffect(() => {
    if (!endpointsOpenRequest || !requestMatchesEdge(endpointsOpenRequest, edge.id)) return;
    onConsumeEndpointsOpenRequest?.(endpointsOpenRequest.nonce);
  }, [edge.id, endpointsOpenRequest, onConsumeEndpointsOpenRequest]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOpenEndpoints = (event: Event) => {
      const detail = (event as CustomEvent<{ edgeId?: unknown }>).detail;
      const requestedEdgeId =
        typeof detail?.edgeId === 'string' && detail.edgeId.length > 0 ? detail.edgeId : null;
      if (requestedEdgeId === null || requestedEdgeId === edge.id) {
        setEndpointsOpen(true);
      }
    };
    window.addEventListener('planner-open-edge-endpoints', handleOpenEndpoints);
    return () => window.removeEventListener('planner-open-edge-endpoints', handleOpenEndpoints);
  }, [edge.id]);

  const handleEndpointSelect = (end: 'source' | 'target', encodedValue: string) => {
    if (isReadOnly || !onReconnectEdge) return;
    const decoded = decodeEndpointValue(encodedValue);
    if (!decoded) return;
    const nextConnection: Connection =
      end === 'source'
        ? {
            source: decoded.nodeId,
            sourceHandle: decoded.handleId,
            target: edge.target,
            targetHandle: edge.targetHandle ?? null,
          }
        : {
            source: edge.source,
            sourceHandle: edge.sourceHandle ?? null,
            target: decoded.nodeId,
            targetHandle: decoded.handleId,
          };
    const result = onReconnectEdge(edge.id, nextConnection);
    if (typeof window === 'undefined') return;
    if (result.status === 'reconnected') {
      window.dispatchEvent(
        new CustomEvent('planner-action-feedback', {
          detail: {
            type: 'info',
            message: result.unlockedRoute
              ? 'Verbindung umgehängt. Die Routen-Fixierung wurde gelöst.'
              : 'Verbindung umgehängt.',
          },
        })
      );
    } else if (result.status === 'rejected') {
      window.dispatchEvent(
        new CustomEvent('planner-action-feedback', {
          detail: {
            type: 'info',
            message: connectionRejectionMessage(result.reason),
          },
        })
      );
    }
  };

  return (
    <InspectorReadOnlyContext.Provider value={isReadOnly}>
      <div className="flex flex-col space-y-4">
        <h3 className="text-sm font-semibold text-foreground">Kabel</h3>
        {showBundleNotice && (
          <div
            role="note"
            data-testid="edge-single-line-bundle-notice"
            className="space-y-1 rounded border border-border bg-muted/50 p-2.5"
          >
            <p className="text-xs font-semibold text-foreground">
              {isAc
                ? `Gebündelte Leitung · ${Math.max(3, effectiveBundledCount)} Leiter (L/N/PE)`
                : `Gebündelte Leitung · ${effectiveBundledCount} Leiter (Plus + Minus)`}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {isAc
                ? 'Länge, Querschnitt, Verlegebedingungen und AC-Schutzorgan gelten für alle Leiter im Bündel.'
                : 'Länge, Querschnitt und Verlegebedingungen gelten für alle Leiter im Bündel. Sicherungsdaten gelten für den Plusleiter.'}
            </p>
          </div>
        )}
        <InspectorSection title="Basisdaten" defaultOpen>
          <div className="flex flex-col gap-3">
            <InspectorNumberField
              id="length-input"
              label="Länge (m)"
              help={
                typeof edge.data?.length !== 'number'
                  ? 'Aus dem Kabelweg geschätzt — ein eigener Wert überschreibt die Schätzung dauerhaft.'
                  : edge.data.lengthIsAssumption === true
                    ? 'Planungsannahme aus der Vorlage (kein Messwert) — nach dem Verlegen den echten Wert eintragen.'
                    : undefined
              }
              min="0.1"
              step="0.1"
              isFloat={true}
              value={edge.data?.length ?? lengthEstimateM ?? 3}
              rules={buildEdgeSchemaRules('length', 'm', { strictlyPositive: true })}
              onValidChange={(val) => {
                if (isReadOnly) return;
                onChangeLength(edge.id, val);
              }}
            />
            {!isAc && showFuseSize && (
              <InspectorNumberField
                id="fuse-input"
                label="Sicherung (A)"
                help={
                  maxFuse > 0 ? (
                    <>
                      Empfohlen: max. {maxFuse} A für {storedCs} mm²
                      {hasOwnConditions ? ' (gewählte Verlegebedingungen)' : ''}.
                    </>
                  ) : undefined
                }
                isFloat
                min="0"
                value={edge.data?.fuseSize ?? 0}
                rules={buildEdgeSchemaRules('fuseSize', 'A')}
                onValidChange={(val) => {
                  if (isReadOnly) return;
                  onChangeFuseSize?.(edge.id, val);
                }}
              />
            )}
            {isAc && showFuseSize && (
              <InspectorNumberField
                id="ac-fuse-input"
                label="Bemessungsstrom In (A)"
                help={
                  maxFuse > 0 ? (
                    <>
                      Empfohlen: max. {maxFuse} A für {storedCs} mm².
                    </>
                  ) : undefined
                }
                isFloat
                min="1"
                value={edge.data?.fuseSize ?? 0}
                rules={buildEdgeSchemaRules('fuseSize', 'A')}
                onValidChange={(val) => {
                  if (isReadOnly) return;
                  onChangeFuseSize?.(edge.id, val);
                }}
              />
            )}
            {hasLockedWaypoints && !isReadOnly && onChangeIntent && allowRouteReset && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="edge-reset-route"
                onClick={() => onChangeIntent(edge.id, 'auto')}
                className="w-full gap-2"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Verlauf zurücksetzen
              </Button>
            )}
          </div>
        </InspectorSection>
        {canEditEndpoints && (
          <InspectorSection
            title="Anschlüsse"
            summary={endpointsSummary}
            open={endpointsOpen}
            onOpenChange={setEndpointsOpen}
          >
            <div className="flex flex-col gap-3" data-testid="edge-endpoints-section">
              <div className="flex flex-col">
                <label className="insp-field__label" htmlFor="edge-source-endpoint">
                  Start (Ausgang)
                </label>
                <select
                  id="edge-source-endpoint"
                  data-testid="edge-source-endpoint"
                  value={currentSourceValue}
                  onChange={(event) => handleEndpointSelect('source', event.target.value)}
                  className="insp-field__input"
                >
                  {sourceEndpointOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col">
                <label className="insp-field__label" htmlFor="edge-target-endpoint">
                  Ziel (Eingang)
                </label>
                <select
                  id="edge-target-endpoint"
                  data-testid="edge-target-endpoint"
                  value={currentTargetValue}
                  onChange={(event) => handleEndpointSelect('target', event.target.value)}
                  className="insp-field__input"
                >
                  {targetEndpointOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-xs text-muted-foreground">
                Länge, Querschnitt, Sicherung und Verlegebedingungen bleiben beim Umhängen erhalten.
              </p>
            </div>
          </InspectorSection>
        )}
        {draggableSegments.length > 0 && (
          <InspectorSection
            title="Kabelverlauf"
            summary={draggableSegments.length === 1 ? '1 Segment' : `${draggableSegments.length} Segmente`}
          >
            <div className="flex flex-col gap-2" data-testid="edge-segment-nudge-section">
              <p className="text-xs text-muted-foreground">
                Segmente schrittweise um {PLANNER_SNAP_GRID[0]} px auf dem Raster verschieben.
              </p>
              <ul className="flex flex-col gap-2">
                {draggableSegments.map((segment, idx) => {
                  const segmentNumber = idx + 1;
                  const isHorizontal = segment.orientation === 'horizontal';
                  return (
                    <li
                      key={`${segment.index}-${segment.orientation}`}
                      className="flex items-center justify-between gap-2 rounded border border-border px-2 py-1"
                    >
                      <span className="min-w-0 text-xs font-medium text-foreground">
                        Segment {segmentNumber}{' '}
                        <span className="font-normal text-muted-foreground">
                          ({isHorizontal ? 'horizontal' : 'vertikal'})
                        </span>
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {isHorizontal ? (
                          <>
                            <Button
                              ref={setNudgeButtonRef(
                                nudgeButtonKey(edge.id, segment.index, segment.orientation, 'up')
                              )}
                              type="button"
                              variant="outline"
                              size="icon"
                              className="min-h-11 min-w-11 shrink-0"
                              data-testid={`edge-segment-nudge-${segment.index}-up`}
                              aria-label={`Segment ${segmentNumber} nach oben verschieben`}
                              onClick={() => handleNudgeSegment(segment, -PLANNER_SNAP_GRID[1], 'up')}
                            >
                              <ArrowUp className="h-4 w-4" aria-hidden="true" />
                            </Button>
                            <Button
                              ref={setNudgeButtonRef(
                                nudgeButtonKey(edge.id, segment.index, segment.orientation, 'down')
                              )}
                              type="button"
                              variant="outline"
                              size="icon"
                              className="min-h-11 min-w-11 shrink-0"
                              data-testid={`edge-segment-nudge-${segment.index}-down`}
                              aria-label={`Segment ${segmentNumber} nach unten verschieben`}
                              onClick={() => handleNudgeSegment(segment, PLANNER_SNAP_GRID[1], 'down')}
                            >
                              <ArrowDown className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              ref={setNudgeButtonRef(
                                nudgeButtonKey(edge.id, segment.index, segment.orientation, 'left')
                              )}
                              type="button"
                              variant="outline"
                              size="icon"
                              className="min-h-11 min-w-11 shrink-0"
                              data-testid={`edge-segment-nudge-${segment.index}-left`}
                              aria-label={`Segment ${segmentNumber} nach links verschieben`}
                              onClick={() => handleNudgeSegment(segment, -PLANNER_SNAP_GRID[0], 'left')}
                            >
                              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                            </Button>
                            <Button
                              ref={setNudgeButtonRef(
                                nudgeButtonKey(edge.id, segment.index, segment.orientation, 'right')
                              )}
                              type="button"
                              variant="outline"
                              size="icon"
                              className="min-h-11 min-w-11 shrink-0"
                              data-testid={`edge-segment-nudge-${segment.index}-right`}
                              aria-label={`Segment ${segmentNumber} nach rechts verschieben`}
                              onClick={() => handleNudgeSegment(segment, PLANNER_SNAP_GRID[0], 'right')}
                            >
                              <ArrowRight className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </InspectorSection>
        )}
        {showIntent && (
          <InspectorSection title="Automatik & Routing" summary={intentSummary}>
            <div className="flex flex-col gap-3">
              {/* V2-INTENT-002: Vorher gab es keinen Weg, eine bewusste Entscheidung
            zu erklären — jeder Auto-Wire-Lauf konnte sie einsammeln. */}
              <fieldset className="flex flex-col">
                <legend className="insp-field__label">Verbindlichkeit</legend>
                <RadioCardGroup
                  value={selectedIntent}
                  onChange={(nextIntent) => {
                    if (isReadOnly) return;
                    onChangeIntent?.(edge.id, nextIntent);
                  }}
                  readOnly={isReadOnly}
                  aria-label="Verbindlichkeit"
                  aria-describedby="edge-intent-help"
                  className="flex gap-1"
                >
                  {INTENT_CHOICES.map((choice) => (
                    <RadioCardOption
                      key={choice.value}
                      value={choice.value}
                      data-testid={`edge-intent-${choice.value}`}
                      title={choice.hint}
                      className="flex min-h-11 min-w-0 flex-1 items-center justify-center rounded border border-control-border px-1 py-1 text-center text-xs leading-tight font-semibold break-words hyphens-auto text-muted-foreground hover:bg-accent aria-checked:border-primary aria-checked:bg-accent aria-checked:text-foreground"
                    >
                      {choice.label}
                    </RadioCardOption>
                  ))}
                </RadioCardGroup>
                <p id="edge-intent-help" className="insp-field__help">
                  {INTENT_CHOICES.find((choice) => choice.value === selectedIntent)?.hint}
                </p>
              </fieldset>
            </div>
          </InspectorSection>
        )}
        {hasProtectionControls && (
          <InspectorSection title="Schutz & Normdaten" summary={protectionSummary}>
            <div className="flex flex-col gap-3">
              {/* AUDIT ELE-004: Position der Sicherung — ohne diese Angabe gilt eine
            vorhandene Sicherung als „am Pol sitzend" (≤ 20 cm ungeschützt). */}
              {showFuseOffset && (
                <InspectorNumberField
                  id="fuse-offset-input"
                  label="Abstand Sicherung → Batteriepol (m)"
                  help="Die Hauptsicherung soll möglichst direkt am Batteriepol sitzen — ungeschützte Strecke ≤ 0,2 m (planerinterne Planungsvorgabe; historisch ISO 10133:2000 §8.1 = 200 mm, aktuell ISO 13297:2020 Clause 12.1 = 175 mm; ABYC E-11: 7 in = 178 mm)."
                  min="0"
                  max="1"
                  step="0.05"
                  isFloat={true}
                  value={edge.data?.fuseOffset ?? 0}
                  rules={buildEdgeSchemaRules('fuseOffset', 'm')}
                  onValidChange={(val) => {
                    if (isReadOnly) return;
                    onChangeFuseOffset?.(edge.id, val);
                  }}
                />
              )}
              {/* AUDIT DOM-002: Bauform → typisches Abschaltvermögen (kA) für den
            Kurzschluss-Check der Live-Validierung. Ohne Bauform bleibt der
            Check offen und meldet sich als Hinweis. */}
              {showFuseType && (
                <InspectorField
                  controlId="fuse-type-select"
                  label="Sicherungs-Bauform"
                  help="DC-Spannungsfestigkeit und Abschaltvermögen der Bauform nach Hersteller-Datenblatt (Littelfuse/Blue Sea; MRBF spannungsabhängig bis 58 V; gPV 10×38 mm bis 1 000 V DC / 10 kA für PV-Stränge 1–30 A). Standard-ATO/MIDI/MEGA/ANL gelten nur bis 32 V DC."
                  afterHelp={(() => {
                    const selectedType = isFuseType(edge.data?.fuseType) ? edge.data.fuseType : null;
                    const explicitMaxV =
                      typeof edge.data?.fuseMaxVoltageV === 'number' &&
                      Number.isFinite(edge.data.fuseMaxVoltageV) &&
                      edge.data.fuseMaxVoltageV > 0
                        ? edge.data.fuseMaxVoltageV
                        : null;
                    const effectiveMaxV =
                      explicitMaxV ?? (selectedType ? maxVoltageVOfFuseType(selectedType) : null);
                    if (
                      selectedType &&
                      effectiveMaxV !== null &&
                      typeof systemVoltage === 'number' &&
                      Number.isFinite(systemVoltage) &&
                      systemVoltage > effectiveMaxV
                    ) {
                      return (
                        <p className="mt-1 text-xs text-destructive" role="alert">
                          {FUSE_TYPE_LABELS[selectedType]} ist nur bis {effectiveMaxV} V DC zugelassen — nicht
                          geeignet für {systemVoltage.toLocaleString('de-DE', { maximumFractionDigits: 1 })} V
                          (Lichtbogengefahr). Für 48-V-Systeme MRBF (bis 58 V / 2 kA) oder Class T (bis 160 V
                          / 20 kA) wählen.
                        </p>
                      );
                    }
                    return null;
                  })()}
                >
                  {(fieldProps) => (
                    <select
                      {...fieldProps}
                      value={isFuseType(edge.data?.fuseType) ? edge.data?.fuseType : ''}
                      onChange={(e) => {
                        if (isReadOnly) return;
                        onChangeFuseType?.(edge.id, e.target.value === '' ? undefined : e.target.value);
                      }}
                      className="insp-field__input"
                    >
                      <option value="">— nicht angegeben —</option>
                      {FUSE_TYPES.map((ft) => (
                        <option key={ft} value={ft}>
                          {formatFuseTypeOption(ft, systemVoltage)}
                        </option>
                      ))}
                    </select>
                  )}
                </InspectorField>
              )}
              {/* I₂-Koordination nach IEC 60364-4-43 §433.1: Für Bauformen ohne
            belegte Produktnorm (MIDI/MEGA/ANL/MRBF) ist der Datenblattwert die
            einzige ehrliche Grundlage — ohne ihn bleibt der Punkt offen. */}
              {showFuseI2 && (
                <InspectorNumberField
                  id="fuse-i2-input"
                  label="Prüfstrom I₂ (A, Datenblatt)"
                  help="Konventioneller Auslösestrom aus dem Datenblatt. Leer bzw. 0 = Produktnorm der Bauform (ATO, gPV und Class T sind belegt). Für MIDI/MEGA/ANL/MRBF ohne Datenblatt bleibt die I₂-Prüfung offen — der Planer erfindet keinen Wert."
                  isFloat
                  min="0"
                  allowEmpty
                  value={edge.data?.i2A ?? ''}
                  rules={buildEdgeSchemaRules('i2A', 'A', { allowZero: true })}
                  onValidChange={(val) => {
                    if (isReadOnly) return;
                    onChangeFuseI2?.(edge.id, val);
                  }}
                  onEmptyChange={() => {
                    if (isReadOnly) return;
                    onChangeFuseI2?.(edge.id, 0);
                  }}
                />
              )}
              {/* AUDIT DOM-001: Die AC-„Sicherung" war ein Zahlenfeld ohne Bauform;
            jetzt LS/RCBO + Charakteristik (B/C) + Icn — mit Mehrleiter-
            Zusammensetzung (PE nach IEC 60364-5-54 Tab. 54.2) und
            Abschaltbedingungs-Schätzung (IEC 60364-4-41, 2/3-Regel). */}
              {hasAcProtectionControls && (
                <div className="flex flex-col gap-3 rounded border border-border p-3">
                  <h4 className="insp-field__label">Schutzorgan (230 V)</h4>

                  <div className="flex flex-col">
                    <label className="insp-field__label" htmlFor="ac-kind-select">
                      Bauform
                    </label>
                    <select
                      id="ac-kind-select"
                      value={acKind}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value === '') {
                          setAcProtection(undefined);
                          return;
                        }
                        setAcProtection({
                          ...(edge.data?.acProtection ?? {}),
                          kind: value,
                          characteristic: acChar === '' ? 'B' : acChar,
                          breakingCapacityKA: acBic === '' ? 6 : acBic,
                        });
                      }}
                      className="insp-field__input"
                    >
                      <option value="">— nicht angegeben —</option>
                      <option value="mcb">LS-Schalter (MCB)</option>
                      <option value="rcbo">FI/LS (RCBO, 30 mA)</option>
                    </select>
                  </div>

                  {acKind !== '' && (
                    <>
                      <div className="flex flex-col">
                        <label className="insp-field__label" htmlFor="ac-char-select">
                          Charakteristik (IEC 60898-1)
                        </label>
                        <select
                          id="ac-char-select"
                          value={acChar === '' ? 'B' : acChar}
                          onChange={(event) =>
                            updateAcProtection({
                              characteristic: event.target.value as 'B' | 'C',
                            })
                          }
                          className="insp-field__input"
                        >
                          <option value="B">B (3–5×In, Standard)</option>
                          <option value="C">C (5–10×In, induktive Lasten)</option>
                        </select>
                      </div>

                      <div className="flex flex-col">
                        <label className="insp-field__label" htmlFor="ac-bic-select">
                          Abschaltvermögen Icn
                        </label>
                        <select
                          id="ac-bic-select"
                          value={String(acBic === '' ? 6 : acBic)}
                          onChange={(event) =>
                            updateAcProtection({ breakingCapacityKA: Number(event.target.value) })
                          }
                          className="insp-field__input"
                        >
                          {MCB_BREAKING_CAPACITY_KA_OPTIONS.map((ka) => (
                            <option key={ka} value={ka}>
                              {ka} kA
                            </option>
                          ))}
                        </select>
                      </div>

                      <InspectorField
                        controlId="ac-poles-select"
                        label="Polzahl"
                        help="Für die Landstrom-Einspeisung sind zwei Pole (L und N gemeinsam) erforderlich. Ohne Angabe bleibt die Polzahl unbekannt."
                      >
                        {(fieldProps) => (
                          <select
                            {...fieldProps}
                            value={acPoles === '' ? '' : String(acPoles)}
                            onChange={(event) => {
                              const value = event.target.value;
                              updateAcProtection({
                                poles: value === '' ? undefined : value === '1' ? 1 : 2,
                              });
                            }}
                            className="insp-field__input"
                          >
                            <option value="">— nicht angegeben —</option>
                            <option value="1">1-polig (nur L)</option>
                            <option value="2">2-polig (L+N)</option>
                          </select>
                        )}
                      </InspectorField>

                      {acKind === 'rcbo' && (
                        <RcdTypeSelectField
                          controlId="ac-residual-select"
                          label="Fehlerstromtyp"
                          help="Typ B ist für Wechselrichter-Inseln die belegte Wahl; Typ A/F braucht einen Herstellernachweis, Typ AC ist unzureichend."
                          value={acResidual}
                          onChange={(residualType) => updateAcProtection({ residualType })}
                        />
                      )}
                    </>
                  )}

                  {acComposition && (
                    <p className="text-xs text-muted-foreground">
                      Mehrleiter: <strong className="text-foreground">{acComposition.label}</strong> — L/N je{' '}
                      {formatDeDecimal(acComposition.phase)} mm², PE ={' '}
                      {formatDeDecimal(acComposition.protectiveEarth)} mm² (IEC 60364-5-54, Tabelle 54.2).
                    </p>
                  )}

                  {tripAssessment && (
                    <div className={`text-xs ${tripVerdictTone}`}>
                      <p>{tripAssessment.reason}</p>
                      {tripAssessment.verdict !== 'not-modeled' && tripAssessment.iaA !== null && (
                        <p className="mt-1 text-muted-foreground">
                          Ia = {Math.round(tripAssessment.iaA)} A · Zs zulässig ≤{' '}
                          {tripAssessment.zsMaxOhm !== null ? formatDeFixed(tripAssessment.zsMaxOhm, 2) : ''}{' '}
                          Ω · Leitungsanteil ≈ {formatDeFixed(tripAssessment.cableLoopOhm, 2)} Ω (Annahme
                          vorgelagert ≈ {formatDeDecimal(UPSTREAM_IMPEDANCE_ASSUMPTION_OHM)} Ω ohne FI-Deckung
                          — die Plan-Hinweise werten die tatsächliche Speisung mit FI-Feld aus).
                        </p>
                      )}
                    </div>
                  )}
                  <p
                    className="insp-field__help"
                    data-testid="edge-230v-scope-note"
                    data-standalone-note="true"
                  >
                    Modellgrenze (230 V): Diese Felder beschreiben EIN Schutzorgan im einleiterigen Modell.
                    Zweipolige Trennung als reales Gerät, Umschaltung, Rückspeiseschutz und der PE-Anschluss
                    zur Karosserie sind nicht modelliert und nicht überprüfbar. {QUALIFIED_PERSONNEL_NOTICE}
                  </p>
                </div>
              )}
            </div>
          </InspectorSection>
        )}
        {/* P0-3: auswählbare Verlegebedingungen. Kein neuer Pauschalfaktor:
          Es werden nur die dokumentierten f₁/f₂ der einen I_z-Rechnung je
          Leitung gesetzt. */}
        <InspectorSection title="Verlegebedingungen" summary={conditionsSummary}>
          <div className="flex flex-col gap-3">
            {showCableConditions ? (
              <>
                <InspectorField
                  controlId="cable-condition-select"
                  label="Einbausituation"
                  help={[
                    <>
                      {cableConditions?.label ?? '—'} ·{' '}
                      {cableConditions?.assessment === 'manufacturer-data'
                        ? 'Herstellerangabe hinterlegt'
                        : cableConditions?.assessment === 'assumption-based'
                          ? 'mit Annahmen bewertet'
                          : 'rechnerisch mit Referenzmodell bewertet'}
                      . Grundlage: hinterlegte Tabellenwerte — keine normgeprüfte Auslegung.
                    </>,
                    /* AUD-003: Der Nutzer muss erfahren, WOHER die Tabelle kommt.
                     „Referenzmodell" allein sagt nicht, dass es eine
                     Hausinstallationstabelle ist und keine geprüfte
                     Fahrzeugleitungs-Tabelle. Ohne diesen Satz wirkt die
                     Zahl fahrzeugspezifisch, obwohl sie es nicht ist. */
                    cableConditions?.assessment !== 'manufacturer-data' && {
                      testId: 'cable-ampacity-basis',
                      content:
                        'Die Tabelle gilt für Hausinstallation (DIN VDE 0298-4, Verlegeart B2) — nicht für Fahrzeugleitungen nach ISO 6722 / FLRY. Für eine belegte Auslegung die zulässige Strombelastbarkeit aus dem Kabel-Datenblatt eintragen.',
                    },
                  ]}
                >
                  {(fieldProps) => (
                    <select
                      {...fieldProps}
                      value={conditionFields.installationCondition ?? 'reference'}
                      onChange={(event) =>
                        patchConditions(
                          event.target.value === 'reference'
                            ? { reset: true }
                            : { installationCondition: event.target.value }
                        )
                      }
                      className="insp-field__input"
                    >
                      {Object.values(CABLE_INSTALLATION_CONDITIONS).map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.label}
                        </option>
                      ))}
                      <option value="custom">Eigene Werte (Temperatur / Bündelung / Leitungstyp)</option>
                      <option value="datasheet">Herstellerangabe zur Strombelastbarkeit (Datenblatt)</option>
                    </select>
                  )}
                </InspectorField>

                {(conditionFields.installationCondition === 'custom' ||
                  conditionFields.installationCondition === 'datasheet') && (
                  <div className="grid grid-cols-2 gap-2">
                    <InspectorNumberField
                      id="cable-ambient-input"
                      label="Umgebung (°C)"
                      isFloat
                      step="1"
                      value={conditionFields.ambientC ?? 30}
                      rules={buildEdgeSchemaRules('ambientC', '°C')}
                      onValidChange={(val) => patchConditions({ ambientC: val })}
                    />
                    <InspectorNumberField
                      id="cable-bundle-input"
                      label="Stromkreise im Bündel (1–9)"
                      step="1"
                      value={conditionFields.bundledCircuits ?? 1}
                      rules={buildEdgeSchemaRules('bundledCircuits')}
                      onValidChange={(val) => patchConditions({ bundledCircuits: val })}
                    />
                    <div className="col-span-2 flex flex-col">
                      <label className="insp-field__label" htmlFor="cable-insulation-select">
                        Fahrzeugleitung
                      </label>
                      <select
                        id="cable-insulation-select"
                        value={conditionFields.cableInsulation ?? 'FLRY-B'}
                        onChange={(event) => patchConditions({ cableInsulation: event.target.value })}
                        className="insp-field__input"
                      >
                        {Object.entries(CABLE_INSULATION_LABELS).map(([id, label]) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                    {conditionFields.installationCondition === 'datasheet' && (
                      <InspectorNumberField
                        id="cable-datasheet-iz"
                        label="Zulässige Strombelastbarkeit laut Datenblatt (A)"
                        wrapperClassName="col-span-2"
                        isFloat
                        step="1"
                        value={conditionFields.manufacturerIzA ?? 0}
                        rules={buildEdgeSchemaRules('manufacturerIzA', 'A')}
                        onValidChange={(val) => patchConditions({ manufacturerIzA: val })}
                      />
                    )}
                  </div>
                )}

                {conditionError && (
                  <p className="text-xs text-destructive" role="alert">
                    {conditionError}
                  </p>
                )}
                {!conditionError && conditionIz !== null && (
                  <p className="text-xs text-muted-foreground">
                    Zulässige Strombelastbarkeit für {storedCs} mm²:{' '}
                    <strong className="text-foreground">{formatFixedDe(conditionIz, 1)} A</strong>
                    {conditionMaxFuse !== null && ` · größte zulässige Sicherung ${conditionMaxFuse} A`}.
                  </p>
                )}
                {!conditionError && (
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer">Rechenweg und Datengrundlage</summary>
                    <p className="mt-1">{cableConditions?.explanation}</p>
                    <ul className="mt-1 list-disc pl-5">
                      {cableConditions?.basis.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                      {cableConditions?.assumptions.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                Verlegebedingungen sind in dieser Ansicht nicht editierbar.
              </p>
            )}
          </div>
        </InspectorSection>
        <InspectorSection title="Berechnung">
          <div className="flex flex-col gap-3">
            <p className="mt-2 text-xs text-muted-foreground">
              Der Kabelquerschnitt wird automatisch nach den implementierten Regeln (thermische Belastbarkeit
              + Spannungsfall) berechnet und an der Leitung im Planer angezeigt — keine normengeprüfte
              Auslegung.
            </p>
          </div>
        </InspectorSection>
      </div>
    </InspectorReadOnlyContext.Provider>
  );
}
