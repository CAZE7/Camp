import { useState } from 'react';
import type { Edge } from '@xyflow/react';
import { AlertTriangle, History } from 'lucide-react';
import {
  allowedPoleForNode,
  busbarRoleOf,
  handlePolarity,
  isBusbarFused,
} from '../../../lib/domain/connectionPolicy';
import {
  analyzeConduitAssignments,
  countDistinctConduitCircuits,
  estimateConduitLength,
} from '../../../lib/conduitAssignments';
import {
  resolveCableConditions,
  type CableConditionFields,
  type CableConditionPatch,
} from '../../../lib/cableConditions';
import { VDE_GROUP_FACTORS_MAX_N, getEdgeDomain, groupFactor } from '../../../lib/electrical';
import type { DcVoltageIslandModel } from '../../../lib/electricalGraph/dcVoltageIslands';
import { formatFixedComma } from '../../nodes/formatNumber';
import type { CableEdgeData } from '../../edges/CableEdge';
import { buildSchemaRules } from '../../ui/ValidatingInput';
import { InspectorField, InspectorNumberField } from '../InspectorField';
import { InspectorSection } from '../InspectorSection';
import { formatFuseTypeOption } from '../ProtectionControls';
import { resolveInspectorEdgeDcDisplayVoltage, useDcIslandVoltage } from '../useDcIslandVoltage';
import { FUSE_TYPES, isFuseType, type FuseType } from '../../../lib/shortCircuit';
import { VDE_CONDUIT_INNER_DIAMETERS } from '../../../lib/vde-standards';
import type { PlannerFlowNode, TypedNode } from '../../nodes/types';
import {
  type InspectorNode,
  type InspectorUpdate,
  type BaseNodeInspectorProps,
  underRatedFuseWarningMessage,
} from './shared';

const COMPONENT_HELP: Record<string, string> = {
  shunt:
    'Der Batteriemonitor mit Shunt wird in die Minusleitung eingebaut und misst alle ein- und ausgehenden Ströme.',
  ground:
    'Der Massepunkt bündelt Minusverbindungen. Korrosionsschutz und fachgerechter Kabelquerschnitt sind wichtig.',
  freshWaterTank: 'Speichert sauberes Wasser und speist die Pumpe über den Ausgang.',
  grayWaterTank: 'Sammelt Abwasser von Spüle und Dusche.',
  pump: 'Fördert Frischwasser. Ein Vorfilter vor der Pumpe schützt sie vor Schmutz.',
  accumulator:
    'Das Druckausgleichsgefäß beruhigt den Wasserfluss und reduziert das häufige Ein- und Ausschalten der Pumpe.',
  preFilter: 'Der Vorfilter sitzt vor der Pumpe und muss für die Reinigung erreichbar bleiben.',
  sink: 'Die Spüle benötigt einen Frischwasser-Zulauf und einen getrennten Abwasser-Ablauf.',
  shower: 'Die Dusche benötigt einen Frischwasser-Zulauf und einen getrennten Abwasser-Ablauf.',
};

export function ComponentInfoInspector({
  node,
  onUpdateNodeData,
  edges,
  systemVoltage,
}: BaseNodeInspectorProps) {
  const [detachedNotice, setDetachedNotice] = useState<{ nodeId: string; message: string } | null>(null);

  if (node.type === 'busbar') {
    // Engstelle wie im Inspector-Switch: das `type`-Literal garantiert die
    // Datenform, erst danach ist `rating` eine Zahl statt `unknown`.
    const busbar = node as unknown as TypedNode<'busbar'>;
    const busbarData = busbar.data as Record<string, unknown> | undefined;
    const isNegativeBusbar = busbarRoleOf(busbarData) === 'negative';
    const busbarFused = isBusbarFused(busbarData);
    const currentAllowedPole = allowedPoleForNode('busbar', busbarData);
    const attachedEdges = (edges ?? []).filter((edge) => edge.source === node.id || edge.target === node.id);
    const incompatibleCountForPole = (pole: 'plus' | 'minus' | null): number => {
      if (pole === null) return 0;
      return attachedEdges.filter((edge) => {
        if (edge.source === node.id) {
          const p = handlePolarity(edge.sourceHandle);
          if (p !== null && p !== pole) return true;
        }
        if (edge.target === node.id) {
          const p = handlePolarity(edge.targetHandle);
          if (p !== null && p !== pole) return true;
        }
        return false;
      }).length;
    };
    const currentIncompatibleCount = incompatibleCountForPole(currentAllowedPole);
    const activeNotice = detachedNotice?.nodeId === node.id ? detachedNotice.message : null;

    return (
      <div className="space-y-3">
        <p className="insp-note">
          Die Sammelschiene verteilt Plus, Minus oder beide Pole (z. B. Lynx Distributor) auf mehrere
          Leitungen. Ihr Nennstrom muss mindestens dem maximalen Gesamtstrom entsprechen.
        </p>
        <InspectorSection title="Elektrisch" defaultOpen>
          <div className="flex flex-col gap-3">
            <InspectorNumberField
              id={`${node.id}-rating`}
              label="Maximaler Strom in Ampere"
              isFloat
              min="1"
              placeholder="z. B. 250"
              value={busbar.data?.rating ?? ''}
              rules={buildSchemaRules('busbar', 'rating', 'A', { strictlyPositive: true })}
              onValidChange={(value) => onUpdateNodeData?.(node.id, { rating: value })}
            />
            <InspectorField
              controlId={`${node.id}-role`}
              label="Polarität / Rolle"
              help="Legt fest, ob die Sammelschiene Plus, Minus oder beide Pole (z. B. Lynx Distributor / Sicherungsblock) im DC-Kreis führt. Beim Wechsel werden nicht passende Leitungen getrennt."
              afterHelp={
                <>
                  {currentIncompatibleCount > 0 && (
                    <p role="alert" className="insp-note mt-2 text-xs font-medium text-destructive">
                      Achtung: {currentIncompatibleCount}{' '}
                      {currentIncompatibleCount === 1
                        ? 'angeschlossene Leitung passt nicht zur gewählten Polarität und muss neu verdrahtet werden.'
                        : 'angeschlossene Leitungen passen nicht zur gewählten Polarität und müssen neu verdrahtet werden.'}
                    </p>
                  )}
                  {activeNotice && (
                    <p role="status" className="insp-note mt-2 text-xs font-medium">
                      {activeNotice}
                    </p>
                  )}
                </>
              }
            >
              {(fieldProps) => (
                <select
                  {...fieldProps}
                  value={
                    busbar.data?.role === 'positive' ||
                    busbar.data?.role === 'negative' ||
                    busbar.data?.role === 'dual'
                      ? busbar.data.role
                      : ''
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    const nextRole = value === '' ? undefined : (value as 'positive' | 'negative' | 'dual');
                    const nextPole = allowedPoleForNode('busbar', {
                      ...(busbar.data as Record<string, unknown> | undefined),
                      role: nextRole,
                    });
                    const willDetach =
                      nextPole !== currentAllowedPole ? incompatibleCountForPole(nextPole) : 0;
                    if (willDetach > 0) {
                      setDetachedNotice({
                        nodeId: node.id,
                        message: `${willDetach} nicht passende ${willDetach === 1 ? 'Leitung wurde' : 'Leitungen wurden'} beim Polaritätswechsel getrennt.`,
                      });
                    } else {
                      setDetachedNotice(null);
                    }
                    onUpdateNodeData?.(node.id, { role: nextRole });
                  }}
                  className="insp-field__input min-h-11"
                >
                  <option value="">— nicht angegeben —</option>
                  <option value="positive">Plus (+)</option>
                  <option value="negative">Minus (−)</option>
                  <option value="dual">Zweipolig (+/-)</option>
                </select>
              )}
            </InspectorField>
            {isNegativeBusbar ? (
              <div className="border-t border-border/60 pt-3">
                <p className="insp-note text-xs">
                  Integrierte Sicherungen stehen nur für Plus- oder zweipolige Sammelschienen zur Verfügung.
                  Minus-Sammelschienen führen den Rückleiter und werden nicht abgesichert.
                </p>
              </div>
            ) : (
              <InspectorField
                layout="checkbox"
                controlId={`${node.id}-fused`}
                label={<span>Integrierte Sicherungen</span>}
                labelClassName="flex cursor-pointer items-center gap-2 text-sm text-foreground"
                className="border-t border-border/60 pt-3"
                help="Für abgesicherte Stromverteiler (z. B. Victron Lynx Distributor, Blue Sea ST Blade): jeder Plus-Abgang wird direkt an der Sammelschiene abgesichert."
              >
                {(fieldProps) => (
                  <input
                    {...fieldProps}
                    type="checkbox"
                    checked={busbarFused}
                    onChange={(e) => onUpdateNodeData?.(node.id, { fused: e.target.checked })}
                    className="h-4 w-4 rounded border-control-border"
                  />
                )}
              </InspectorField>
            )}
            {busbarFused && (
              <div className="flex flex-col gap-3 rounded border border-border/70 bg-muted/30 p-2.5">
                <InspectorNumberField
                  id={`${node.id}-fuseSlots`}
                  label="Sicherungsplätze"
                  min="1"
                  max="24"
                  allowEmpty
                  value={busbar.data?.fuseSlots ?? ''}
                  placeholder="z. B. 4 oder 6"
                  rules={[
                    {
                      validate: (v: number) => Number.isInteger(v) && v >= 1 && v <= 24,
                      message: 'Sicherungsplätze müssen zwischen 1 und 24 liegen.',
                    },
                  ]}
                  onValidChange={(value) => onUpdateNodeData?.(node.id, { fuseSlots: value })}
                  onEmptyChange={() => onUpdateNodeData?.(node.id, { fuseSlots: undefined })}
                />
                <InspectorNumberField
                  id={`${node.id}-branchFuseRating`}
                  label="Abgangssicherung (A)"
                  help="Gilt für Plus-Abgänge ohne eigene Leitungssicherung. Ein individueller Sicherungswert an der Leitung überschreibt diesen Wert."
                  isFloat
                  min="1"
                  allowEmpty
                  value={busbar.data?.branchFuseRating ?? ''}
                  placeholder="z. B. 100 (Standard je Abgang)"
                  rules={buildSchemaRules('busbar', 'branchFuseRating', 'A', { strictlyPositive: true })}
                  onValidChange={(value) => onUpdateNodeData?.(node.id, { branchFuseRating: value })}
                  onEmptyChange={() => onUpdateNodeData?.(node.id, { branchFuseRating: undefined })}
                />
                {(() => {
                  const selectedBusbarFuseType = isFuseType(busbar.data?.fuseType)
                    ? busbar.data.fuseType
                    : null;
                  const explicitBusbarMaxV =
                    typeof busbar.data?.fuseMaxVoltageV === 'number' &&
                    Number.isFinite(busbar.data.fuseMaxVoltageV) &&
                    busbar.data.fuseMaxVoltageV > 0
                      ? busbar.data.fuseMaxVoltageV
                      : null;
                  const busbarVoltageAlert = underRatedFuseWarningMessage(
                    selectedBusbarFuseType,
                    explicitBusbarMaxV,
                    systemVoltage
                  );
                  return (
                    <InspectorField
                      controlId={`${node.id}-fuseType`}
                      label="Sicherungs-Bauform"
                      afterHelp={
                        busbarVoltageAlert ? (
                          <p className="mt-1 text-xs text-destructive" role="alert">
                            {busbarVoltageAlert}
                          </p>
                        ) : undefined
                      }
                    >
                      {(fieldProps) => (
                        <select
                          {...fieldProps}
                          value={selectedBusbarFuseType ?? ''}
                          onChange={(event) => {
                            const val = event.target.value;
                            onUpdateNodeData?.(node.id, {
                              fuseType: val === '' ? undefined : (val as FuseType),
                            });
                          }}
                          className="insp-field__input min-h-11"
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
                  );
                })()}
                <InspectorNumberField
                  id={`${node.id}-fuseMaxVoltageV`}
                  label="Max. DC-Spannung (V, Datenblatt, optional)"
                  help="Maximale zulässige DC-Nennspannung laut Datenblatt (z. B. 58 V oder 70 V für 48-V-MEGA-Sicherungen) — überschreibt die 32-V-Standardgrenze der Bauform."
                  isFloat
                  min="0"
                  allowEmpty
                  value={busbar.data?.fuseMaxVoltageV ?? ''}
                  placeholder="z. B. 58 oder 70"
                  rules={buildSchemaRules('busbar', 'fuseMaxVoltageV', 'V')}
                  onValidChange={(value) => onUpdateNodeData?.(node.id, { fuseMaxVoltageV: value })}
                  onEmptyChange={() => onUpdateNodeData?.(node.id, { fuseMaxVoltageV: undefined })}
                />
                <InspectorNumberField
                  id={`${node.id}-fuseBreakingCapacity`}
                  label="Abschaltvermögen (A, Datenblatt, optional)"
                  help="Direktangabe des Abschaltvermögens in Ampere aus dem Datenblatt — überschreibt den Tabellen-Anker der Bauform."
                  isFloat
                  min="0"
                  allowEmpty
                  value={busbar.data?.fuseBreakingCapacity ?? ''}
                  placeholder="z. B. 2000 (2 kA)"
                  rules={buildSchemaRules('busbar', 'fuseBreakingCapacity', 'A')}
                  onValidChange={(value) => onUpdateNodeData?.(node.id, { fuseBreakingCapacity: value })}
                  onEmptyChange={() => onUpdateNodeData?.(node.id, { fuseBreakingCapacity: undefined })}
                />
              </div>
            )}
          </div>
        </InspectorSection>
      </div>
    );
  }
  if (node.type === 'shunt') {
    const shunt = node as unknown as TypedNode<'shunt'>;
    return (
      <div className="space-y-3">
        <p className="insp-note">{COMPONENT_HELP.shunt}</p>
        <InspectorSection title="Elektrisch" defaultOpen>
          <div className="flex flex-col gap-3">
            <InspectorNumberField
              id={`${node.id}-rating`}
              label="Dauerstrom (A)"
              help="Zulässiger Dauerstrom des Messwiderstands (Shunt) laut Datenblatt (z. B. 300 A oder 500 A). Muss mindestens dem maximalen Batteriestrom entsprechen."
              isFloat
              min="1"
              placeholder="z. B. 500"
              value={shunt.data?.rating ?? ''}
              rules={buildSchemaRules('shunt', 'rating', 'A', { strictlyPositive: true })}
              onValidChange={(value) => onUpdateNodeData?.(node.id, { rating: value })}
            />
          </div>
        </InspectorSection>
      </div>
    );
  }
  return (
    <p className="insp-note">
      {COMPONENT_HELP[node.type || ''] || 'Für dieses Bauteil sind keine weiteren Werte erforderlich.'}
    </p>
  );
}

export function ConduitInspector({
  node,
  onUpdateNodeData,
  onChangeCableConditions,
  nodes,
  edges,
  dcIslandModel,
}: {
  node: InspectorNode<'conduit'>;
  onUpdateNodeData?: InspectorUpdate;
  onChangeCableConditions?: (id: string, patch: CableConditionPatch) => void;
  nodes?: PlannerFlowNode[];
  edges?: Edge[];
  dcIslandModel?: DcVoltageIslandModel;
}) {
  const storedConduitType = typeof node.data?.conduitType === 'string' ? node.data.conduitType : '';
  const hasKnownConduitType = Object.prototype.hasOwnProperty.call(
    VDE_CONDUIT_INNER_DIAMETERS,
    storedConduitType
  );

  const safeEdges = edges ?? [];
  const safeNodes = nodes ?? [];
  const effectiveIslandModel = useDcIslandVoltage(nodes, edges, dcIslandModel);
  const presentEdgeIds = new Set(safeEdges.map((edge) => edge.id));
  const analysis = analyzeConduitAssignments(node.data?.assignedEdges, presentEdgeIds);
  const assignedEdgesSet = new Set(analysis.validEdgeIds);

  const nodeById = new Map(safeNodes.map((n) => [n.id, n]));
  const nodeLabelOf = (nodeId: string): string => {
    const label = nodeById.get(nodeId)?.data?.label;
    return typeof label === 'string' && label.trim() !== '' ? label.trim() : nodeId;
  };

  const domainPolarityBadge = (edge: Edge): { label: string; toneClass: string } => {
    const edgeData = edge.data as CableEdgeData | undefined;
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    const domain =
      edgeData?.edgeDomain ??
      getEdgeDomain(sourceNode?.type, targetNode?.type, edge.sourceHandle, edge.targetHandle);
    const polarity = handlePolarity(edge.sourceHandle) ?? handlePolarity(edge.targetHandle);
    const sign = polarity === 'plus' ? ' +' : polarity === 'minus' ? ' −' : '';
    if (domain === 'AC_230V') {
      return { label: 'AC 230V', toneClass: 'bg-warn-critical-bg text-warn-critical' };
    }
    if (domain === 'Solar') {
      return { label: `Solar${sign}`, toneClass: 'bg-warn-warning-bg text-warn-warning' };
    }
    const edgeDisplayVoltage = resolveInspectorEdgeDcDisplayVoltage(edge.id, effectiveIslandModel);
    return {
      label: edgeDisplayVoltage !== undefined ? `DC ${edgeDisplayVoltage}V${sign}` : `DC${sign}`,
      toneClass: polarity === 'minus' ? 'bg-muted text-muted-foreground' : 'bg-accent text-primary',
    };
  };

  const edgeById = new Map(safeEdges.map((edge) => [edge.id, edge]));
  const assignedEdgeObjects = analysis.validEdgeIds
    .map((id) => edgeById.get(id))
    .filter((edge): edge is Edge => edge !== undefined);
  const { circuitCount, loadedEdgeIds } = countDistinctConduitCircuits(assignedEdgeObjects, safeNodes);

  const clampedBundlingN = Math.min(Math.max(circuitCount, 2), VDE_GROUP_FACTORS_MAX_N);
  const unbundledEntries: Array<{
    edgeId: string;
    conditions: ReturnType<typeof resolveCableConditions>;
  }> = [];
  if (circuitCount >= 2) {
    for (const edgeId of loadedEdgeIds) {
      const edge = edgeById.get(edgeId);
      if (!edge) continue;
      const edgeData = edge.data as CableEdgeData | undefined;
      const fields: CableConditionFields = {
        installationCondition: edgeData?.installationCondition,
        ambientC: edgeData?.ambientC,
        bundledCircuits: edgeData?.bundledCircuits,
        cableInsulation: edgeData?.cableInsulation,
        manufacturerIzA: edgeData?.manufacturerIzA,
      };
      try {
        const conditions = resolveCableConditions(fields);
        if (conditions.manufacturerIzA !== undefined) continue;
        if (conditions.bundledCircuits < clampedBundlingN) {
          unbundledEntries.push({ edgeId, conditions });
        }
      } catch {
        // Ungültige Kantenbedingungen werden im Leitungs-Inspektor separat gemeldet.
      }
    }
  }

  const bundlingFactor = groupFactor(clampedBundlingN);
  const hasPartiallyBundled = unbundledEntries.some((entry) => entry.conditions.bundledCircuits > 1);
  const handleApplyBundling = () => {
    if (!onChangeCableConditions || unbundledEntries.length === 0) return;
    for (const { edgeId, conditions } of unbundledEntries) {
      if (conditions.kind === 'reference' && clampedBundlingN === 3) {
        onChangeCableConditions(edgeId, { installationCondition: 'interior-bundle' });
      } else {
        onChangeCableConditions(edgeId, {
          installationCondition: 'custom',
          ambientC: conditions.ambientC,
          cableInsulation: conditions.insulationId,
          bundledCircuits: clampedBundlingN,
        });
      }
    }
  };

  const lengthEstimate = estimateConduitLength(analysis.validEdgeIds, (edgeId) => {
    const raw = (edgeById.get(edgeId)?.data as CableEdgeData | undefined)?.length;
    return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : null;
  });
  const conduitTypePreviewLabel =
    storedConduitType.trim() !== '' ? storedConduitType.trim() : 'Typ nicht angegeben';

  return (
    <>
      <InspectorSection title="Allgemein" defaultOpen>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor="conduit-type-select">
              Rohrtyp
            </label>
            <select
              id="conduit-type-select"
              value={storedConduitType}
              onChange={(e) => onUpdateNodeData?.(node.id, { conduitType: e.target.value })}
              className="insp-field__input"
            >
              {!hasKnownConduitType && (
                <option value={storedConduitType} disabled>
                  {storedConduitType.trim() !== ''
                    ? `— Unbekannter Typ (${storedConduitType}) —`
                    : '— nicht angegeben —'}
                </option>
              )}
              {Object.entries(VDE_CONDUIT_INNER_DIAMETERS).map(([conduitType, innerDiameterMm]) => (
                <option key={conduitType} value={conduitType}>
                  {conduitType} ({innerDiameterMm} mm Innen-Ø)
                </option>
              ))}
            </select>
          </div>
        </div>
      </InspectorSection>
      <InspectorSection title="Anschluss" defaultOpen>
        <div className="flex flex-col gap-3">
          {analysis.needsCleanup && (
            <div
              className="warn-card warn-card-warning flex flex-col items-start gap-2 p-2.5 text-xs"
              data-testid="conduit-stale-recovery"
            >
              <div className="flex min-w-0 items-start gap-2">
                <History className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="leading-snug font-medium break-words">
                  {analysis.staleCount === 1
                    ? '1 veraltete Kabelzuordnung erkannt'
                    : `${analysis.staleCount} veraltete/ungültige Kabelzuordnungen erkannt`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onUpdateNodeData?.(node.id, { assignedEdges: analysis.validEdgeIds })}
                className="rounded border border-control-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent"
              >
                Veraltete entfernen
              </button>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            {/* Gruppenüberschrift, kein Steuerelement-Label (a11y: label bräuchte ein Control) */}
            <span className="insp-field__label">Zugewiesene Kabel</span>
            {safeEdges.length > 0 ? (
              <div className="flex max-h-56 flex-col divide-y divide-border overflow-y-auto rounded border border-border">
                {safeEdges.map((edge) => {
                  const isAssigned = assignedEdgesSet.has(edge.id);
                  const edgeData = edge.data as CableEdgeData | undefined;
                  const storedLength =
                    typeof edgeData?.length === 'number' &&
                    Number.isFinite(edgeData.length) &&
                    edgeData.length > 0
                      ? edgeData.length
                      : null;
                  const storedCrossSection =
                    typeof edgeData?.crossSection === 'number' &&
                    Number.isFinite(edgeData.crossSection) &&
                    edgeData.crossSection > 0
                      ? edgeData.crossSection
                      : null;
                  const crossSectionText =
                    storedCrossSection !== null
                      ? `${String(storedCrossSection).replace('.', ',')} mm²`
                      : 'Querschnitt nicht angegeben';
                  const lengthText =
                    storedLength !== null ? `${formatFixedComma(storedLength)} m` : 'Länge nicht angegeben';
                  const endpointLabel = `${nodeLabelOf(edge.source)} → ${nodeLabelOf(edge.target)}`;
                  const badge = domainPolarityBadge(edge);

                  return (
                    <label
                      key={edge.id}
                      className="flex min-h-11 cursor-pointer items-center gap-2.5 px-2.5 py-1.5 text-sm text-foreground hover:bg-paper"
                    >
                      <input
                        type="checkbox"
                        id={`edge-assign-${edge.id}`}
                        checked={isAssigned}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          const nextAssignedEdges = checked
                            ? analysis.validEdgeIds.includes(edge.id)
                              ? analysis.validEdgeIds
                              : [...analysis.validEdgeIds, edge.id]
                            : analysis.validEdgeIds.filter((id) => id !== edge.id);
                          onUpdateNodeData?.(node.id, { assignedEdges: nextAssignedEdges });
                        }}
                        className="h-4 w-4 shrink-0 rounded border-control-border text-primary focus:ring-ring"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className="truncate text-xs font-semibold text-foreground"
                            title={endpointLabel}
                          >
                            {endpointLabel}
                          </span>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-xs leading-none ${badge.toneClass}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                          {crossSectionText} · {lengthText}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div className="rounded border border-rule bg-paper p-2 text-xs text-muted-foreground italic">
                Keine Kabel im Plan vorhanden.
              </div>
            )}
          </div>

          {circuitCount >= 2 && unbundledEntries.length > 0 && (
            <div
              className="warn-card warn-card-warning flex items-start gap-2 p-3 text-xs"
              data-testid="conduit-bundling-advisory"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">Thermische Häufung prüfen</div>
                <p className="mt-1 leading-relaxed">
                  {hasPartiallyBundled
                    ? `${unbundledEntries.length} Leitung(en) im Leerrohr (${circuitCount} Stromkreise) sind mit weniger als n = ${clampedBundlingN} Häufungs-Stromkreisen bewertet.`
                    : `${circuitCount} Stromkreise im Leerrohr werden derzeit einzeln bewertet (n = 1).`}
                </p>
                <button
                  type="button"
                  disabled={!onChangeCableConditions}
                  onClick={handleApplyBundling}
                  className="mt-2 rounded border border-control-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Häufungsfaktor anwenden{' '}
                  <span className="whitespace-nowrap">
                    (n = {clampedBundlingN}, f₂ = {bundlingFactor.toFixed(2).replace('.', ',')})
                  </span>
                </button>
              </div>
            </div>
          )}

          {circuitCount >= 2 && unbundledEntries.length === 0 && (
            <div
              className="rounded border border-border bg-paper px-2.5 py-2 text-xs text-muted-foreground"
              data-testid="conduit-bundling-applied"
            >
              Häufungsfaktor für {circuitCount} Stromkreise berücksichtigt (Faktor f₂ ={' '}
              {bundlingFactor.toFixed(2).replace('.', ',')}).
            </div>
          )}

          <div
            className="rounded border border-border bg-paper px-3 py-2.5"
            data-testid="conduit-bom-preview"
          >
            <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Stückliste-Vorschau
            </div>
            <div className="mt-1 font-mono text-xs text-foreground tabular-nums">
              Leerrohr {conduitTypePreviewLabel} ·{' '}
              {lengthEstimate.meters !== null
                ? `ca. ${formatFixedComma(lengthEstimate.meters)} m (aus Kabelstrecken geschätzt)`
                : 'Länge nicht bestimmbar (keine Kabellängen)'}
            </div>
          </div>
        </div>
      </InspectorSection>
    </>
  );
}
