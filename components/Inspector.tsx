'use client';

import { requestConfirm } from './ui/ConfirmDialog';
import { formatDeleteSelectionConfirmMessage } from './planner/utils/editCommands';
import type React from 'react';
import { useState } from 'react';
import { type Connection, type Edge } from '@xyflow/react';
import { Button } from '@/components/ui/button';
import { BookmarkPlus, Layers, Lock, MousePointerClick, RotateCcw, Trash2, Unlink } from 'lucide-react';
import { buildCustomPresetDraftFromNode, isCustomPresetNodeType } from '../lib/domain/customPresets';
import { addCustomPresetToLibrary } from './sidebar/useCustomPresets';
import { compareNodeToPreset } from './registry';
import { type CableEdgeData } from './edges/CableEdge';
import type { ReconnectEdgeResult } from '../store/slices/types';
import { getSystemVoltage } from '../lib/vde-standards';
import { PIPE_COLORS, WIRE_COLORS } from './edges/utils/edgeColors';
import { EdgeInspector } from './inspector/EdgeInspector';
import {
  BatteryInspector,
  ChargerInspector,
  ConduitInspector,
  Consumer230VInspector,
  ConsumerInspector,
  FusedBusbarInspector,
  FuseInspector,
  InverterInspector,
  MainSwitchInspector,
  RoofSolarInspector,
  RoofWindowInspector,
  ShorePowerInspector,
  ShuntInspector,
  SolarInspector,
  TransferSwitchInspector,
  ComponentInfoInspector,
} from './inspector/NodeInspectors';
import { WaterPipeInspector } from './inspector/WaterPipeInspector';
import {
  BoilerInspector,
  WaterDeviceInspector,
  WaterPumpInspector,
  WaterTankInspector,
} from './inspector/WaterNodeInspectors';
import {
  type NodeDataPatch,
  type PlannerFlowNode,
  type PlannerNodeType,
  type TypedNode,
} from './nodes/types';

/**
 * React Flow liefert Nodes lose (`data: Record<string, any>`). Der Switch auf
 * `node.type` garantiert das Typ-Literal; diese einzige Engstelle schneidet
 * die diskriminierte Registry-Form (`TypedNode<K>`) heraus — alle Inspektoren
 * arbeiten danach datengetypisch statt mit `any`.
 */
function typedAs<K extends PlannerNodeType>(node: PlannerFlowNode, _type: K): TypedNode<K> {
  return node as unknown as TypedNode<K>;
}

interface InspectorProps {
  selectedNode?: PlannerFlowNode | null;
  selectedEdge?: Edge<CableEdgeData> | null;
  selectedNodesCount?: number;
  selectedEdgesCount?: number;
  // old names kept for backward-compat
  onDeleteNode?: (nodeId: string) => void;
  onUpdateNode?: (nodeId: string, data: NodeDataPatch) => void;

  // planner-specific props (some callers use these names)
  onDelete?: (nodeId?: string) => void;
  onUpdateNodeData?: (nodeId: string, data: NodeDataPatch) => void;
  onChangeLength?: (id: string, length: number) => void;
  onChangeFuseSize?: (id: string, fuseSize: number) => void;
  /** AUDIT ELE-004: Sicherungsabstand (m) vom Leitungsanfang pflegbar. */
  onChangeFuseOffset?: (id: string, offset: number) => void;
  /** AUDIT DOM-002: Bauform der Sicherung (Abschaltvermögens-Check). */
  onChangeFuseType?: (id: string, fuseType: string | undefined) => void;
  /** P0-3: auswählbare Verlegebedingungen der Leitung. */
  onChangeCableConditions?: (id: string, patch: import('../lib/cableConditions').CableConditionPatch) => void;
  /** Konventioneller Auslösestrom I₂ (A) aus dem Datenblatt des Produkts. */
  onChangeFuseI2?: (id: string, i2A: number) => void;
  /** V2-INTENT-002: Verbindlichkeit der Leitung (Automatik/Nutzer/fixiert). */
  onChangeIntent?: (id: string, intent: 'auto' | 'user' | 'locked') => void;
  /** AUDIT DOM-001: AC-Schutzorgan (LS/RCBO, Charakteristik, Icn). */
  onChangeAcProtection?: (id: string, acProtection: CableEdgeData['acProtection']) => void;
  /** UX-009: Endpunkt einer Leitung zerstörungsfrei umhängen. */
  onReconnectEdge?: (id: string, connection: Connection) => ReconnectEdgeResult;

  // data props
  edges?: Edge[];
  nodes?: PlannerFlowNode[];
  chargingTimeStr?: string;
  calculatedSolarWatts?: number;
  viewMode?: PlannerViewMode;
  readOnly?: boolean;
  hideHeader?: boolean;
}

type PlannerViewMode = 'electric' | 'water';

type LegendEntry = {
  label: string;
  stroke: string;
  dash?: string;
};

function RoutingLegend({ viewMode }: { viewMode: PlannerViewMode }) {
  // Dieselbe Quelle wie die gemalten Kanten (edgeColors.ts): die Legende kann
  // so nicht mehr hinter der Leitung herlaufen, wenn eine Rolle umzieht.
  const entries: LegendEntry[] =
    viewMode === 'water'
      ? [
          { label: 'Frischwasser', stroke: PIPE_COLORS.fresh },
          { label: 'Warmwasser', stroke: PIPE_COLORS.hot },
          { label: 'Abwasser', stroke: PIPE_COLORS.gray, dash: '10 6' },
        ]
      : [
          { label: '12 V DC · Plus', stroke: WIRE_COLORS.dcPlus },
          { label: '12 V DC · Minus', stroke: WIRE_COLORS.dcMinus },
          { label: '230 V AC', stroke: WIRE_COLORS.acL, dash: '10 6' },
          { label: 'Solar', stroke: WIRE_COLORS.solar, dash: '3 5' },
        ];

  return (
    <section className="cad-routing-legend" aria-labelledby="routing-legend-title">
      <h3 id="routing-legend-title" className="cad-routing-legend__title">
        {viewMode === 'water' ? 'Rohr-Legende' : 'Leitungs-Legende'}
      </h3>
      <ul className="cad-routing-legend__list">
        {entries.map((entry) => (
          <li key={entry.label} className="cad-routing-legend__row">
            <svg className="cad-routing-legend__sample" viewBox="0 0 40 16" aria-hidden="true">
              <path
                d="M2 13H15V3H36"
                fill="none"
                stroke={entry.stroke}
                strokeDasharray={entry.dash}
                strokeLinecap="square"
                strokeLinejoin="round"
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <span>{entry.label}</span>
          </li>
        ))}
      </ul>
      <p className="cad-routing-legend__note">
        {viewMode === 'water'
          ? 'Rohre verlaufen rechtwinklig und werden beim Verschieben automatisch neu geführt.'
          : 'Kabel verlaufen rechtwinklig. Kreuzungen markiert eine Brücke; beim Verschieben routet der Plan neu.'}
      </p>
    </section>
  );
}

const EmptySelection = ({ viewMode }: { viewMode: PlannerViewMode }) => (
  <div className="cad-empty-selection">
    <div className="cad-empty-selection__intro">
      <span className="cad-empty-selection__icon" aria-hidden="true">
        <MousePointerClick className="h-5 w-5" />
      </span>
      <div>
        <p className="font-semibold text-foreground">Kein Element ausgewählt</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Bauteil oder Leitung im Plan auswählen – hier erscheinen die passenden Einstellungen.
        </p>
      </div>
    </div>

    <RoutingLegend viewMode={viewMode} />

    <div className="cad-empty-selection__steps">
      <p className="panel-title">Schnellstart</p>
      <p>Bauteile ergänzen → automatisch verbinden → prüfen.</p>
    </div>
  </div>
);

const MultiSelectionSummary = ({
  nodesCount,
  edgesCount,
  viewMode,
  readOnly,
  onDelete,
}: {
  nodesCount: number;
  edgesCount: number;
  viewMode: PlannerViewMode;
  readOnly: boolean;
  onDelete?: () => void;
}) => {
  const totalCount = nodesCount + edgesCount;
  const edgeSingular = viewMode === 'water' ? 'Rohr' : 'Leitung';
  const edgePlural = viewMode === 'water' ? 'Rohre' : 'Leitungen';

  return (
    <div
      className="panel-section de-inspector__section flex flex-col gap-4"
      data-testid="inspector-multi-selection"
    >
      <div className="flex items-start gap-3">
        <span className="cad-empty-selection__icon shrink-0" aria-hidden="true">
          <Layers className="h-5 w-5" />
        </span>
        <div>
          <p className="font-semibold text-foreground">{totalCount} Elemente ausgewählt</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Einzelnes Element auswählen, um dessen Einstellungen zu bearbeiten.
          </p>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-2 rounded border border-border bg-muted/40 p-3 text-xs">
        <div>
          <dt className="text-muted-foreground">{nodesCount === 1 ? 'Bauteil' : 'Bauteile'}</dt>
          <dd
            className="mt-0.5 font-mono text-sm font-semibold text-foreground"
            data-testid="multi-selection-nodes-count"
          >
            {nodesCount}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{edgesCount === 1 ? edgeSingular : edgePlural}</dt>
          <dd
            className="mt-0.5 font-mono text-sm font-semibold text-foreground"
            data-testid="multi-selection-edges-count"
          >
            {edgesCount}
          </dd>
        </div>
      </dl>

      {!readOnly && onDelete && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void requestConfirm(formatDeleteSelectionConfirmMessage(totalCount)).then((ok) => {
              if (ok) onDelete();
            });
          }}
          className="w-full gap-2 border-destructive text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 size={16} />
          {totalCount} Elemente löschen
        </Button>
      )}
    </div>
  );
};

function TypeSpecificInspector({
  node,
  onUpdateNodeData,
  onChangeCableConditions,
  nodes,
  edges,
  chargingTimeStr,
  calculatedSolarWatts,
}: {
  node: PlannerFlowNode;
  onUpdateNodeData?: (id: string, patch: NodeDataPatch) => void;
  onChangeCableConditions?: (id: string, patch: import('../lib/cableConditions').CableConditionPatch) => void;
  nodes?: PlannerFlowNode[];
  edges?: Edge[];
  chargingTimeStr?: string;
  calculatedSolarWatts?: number;
}) {
  switch (node.type) {
    case 'battery':
      return (
        <BatteryInspector
          node={typedAs(node, 'battery')}
          onUpdateNodeData={onUpdateNodeData}
          nodes={nodes}
          chargingTimeStr={chargingTimeStr}
          calculatedSolarWatts={calculatedSolarWatts}
        />
      );
    case 'consumer':
      return <ConsumerInspector node={typedAs(node, 'consumer')} onUpdateNodeData={onUpdateNodeData} />;
    case 'charger':
    case 'mpptController':
    case 'dcdcCharger':
    case 'acBatteryCharger':
      return (
        <ChargerInspector
          node={typedAs(node, node.type)}
          onUpdateNodeData={onUpdateNodeData}
          nodes={nodes}
          edges={edges}
        />
      );
    case 'fuse':
      return (
        <FuseInspector
          node={typedAs(node, 'fuse')}
          onUpdateNodeData={onUpdateNodeData}
          systemVoltage={nodes && nodes.length > 0 ? getSystemVoltage(nodes) : undefined}
        />
      );
    case 'mainSwitch':
      return <MainSwitchInspector node={typedAs(node, 'mainSwitch')} onUpdateNodeData={onUpdateNodeData} />;
    case 'shorePower':
      return <ShorePowerInspector node={typedAs(node, 'shorePower')} onUpdateNodeData={onUpdateNodeData} />;
    case 'transferSwitch':
      return (
        <TransferSwitchInspector node={typedAs(node, 'transferSwitch')} onUpdateNodeData={onUpdateNodeData} />
      );
    case 'inverter':
      return (
        <InverterInspector
          node={typedAs(node, 'inverter')}
          onUpdateNodeData={onUpdateNodeData}
          nodes={nodes}
        />
      );
    case 'consumer230v':
      return (
        <Consumer230VInspector
          node={typedAs(node, 'consumer230v')}
          onUpdateNodeData={onUpdateNodeData}
          nodes={nodes}
        />
      );
    case 'solar':
      return <SolarInspector node={typedAs(node, 'solar')} onUpdateNodeData={onUpdateNodeData} />;
    case 'roofWindow':
      return <RoofWindowInspector node={typedAs(node, 'roofWindow')} onUpdateNodeData={onUpdateNodeData} />;
    case 'roofSolar':
      return <RoofSolarInspector node={typedAs(node, 'roofSolar')} onUpdateNodeData={onUpdateNodeData} />;
    case 'conduit':
      return (
        <ConduitInspector
          node={typedAs(node, 'conduit')}
          onUpdateNodeData={onUpdateNodeData}
          onChangeCableConditions={onChangeCableConditions}
          nodes={nodes}
          edges={edges}
        />
      );
    case 'fusedBusbar':
      return <FusedBusbarInspector node={typedAs(node, 'fusedBusbar')} onUpdateNodeData={onUpdateNodeData} />;
    case 'shunt':
      return <ShuntInspector node={typedAs(node, 'shunt')} onUpdateNodeData={onUpdateNodeData} />;
    case 'busbar':
    case 'ground':
      return <ComponentInfoInspector node={node} onUpdateNodeData={onUpdateNodeData} edges={edges} />;
    case 'freshWaterTank':
    case 'grayWaterTank':
      return <WaterTankInspector node={node} onUpdateNodeData={onUpdateNodeData} />;
    case 'pump':
      return <WaterPumpInspector node={node} onUpdateNodeData={onUpdateNodeData} electricNodes={nodes} />;
    case 'boiler':
      return <BoilerInspector node={node} onUpdateNodeData={onUpdateNodeData} electricNodes={nodes} />;
    case 'accumulator':
    case 'preFilter':
    case 'mixingValve':
    case 'drinkingFilter':
    case 'frostDrain':
    case 'sink':
    case 'shower':
      return <WaterDeviceInspector node={node} onUpdateNodeData={onUpdateNodeData} />;
    default:
      return <ComponentInfoInspector node={node} onUpdateNodeData={onUpdateNodeData} edges={edges} />;
  }
}

const NodeInspector = ({
  node,
  onDelete,
  onUpdate,
  onChangeCableConditions,
  nodes,
  edges,
  chargingTimeStr,
  calculatedSolarWatts,
  readOnly = false,
}: {
  node: PlannerFlowNode;
  onDelete: (nodeId: string) => void;
  onUpdate?: (nodeId: string, data: NodeDataPatch) => void;
  onChangeCableConditions?: (id: string, patch: import('../lib/cableConditions').CableConditionPatch) => void;
  nodes?: PlannerFlowNode[];
  edges?: Edge[];
  chargingTimeStr?: string;
  calculatedSolarWatts?: number;
  readOnly?: boolean;
}) => {
  const [label, setLabel] = useState(node.data?.label || '');
  const [savedPresetNotice, setSavedPresetNotice] = useState<string | null>(null);

  // AUDIT T1 (react-hooks/set-state-in-effect): Neuer Knoten -> neues Label,
  // zur Render-Zeit statt in einem zweiten Commit.
  const [syncedNode, setSyncedNode] = useState(node);
  if (syncedNode !== node) {
    setSyncedNode(node);
    setLabel(node.data?.label || '');
    setSavedPresetNotice(null);
  }

  const canSaveAsCustomPreset = isCustomPresetNodeType(node.type);

  const handleSaveAsCustomPreset = () => {
    const draft = buildCustomPresetDraftFromNode({
      type: node.type,
      data: {
        ...(node.data as Record<string, unknown>),
        label: label || node.data?.label,
      },
    });
    if (!draft) return;
    const saved = addCustomPresetToLibrary(draft);
    setSavedPresetNotice(`„${saved.label}“ unter Eigene Modelle gespeichert.`);
  };

  const handleLabelChange = (e: React.ChangeEvent<HTMLInputElement>) => setLabel(e.target.value);
  const commitLabel = () => {
    if (onUpdate && label !== (node.data?.label || '')) onUpdate(node.id, { label });
  };
  const presetComparison = compareNodeToPreset(node);
  const presetMetaText = [node.data?.manufacturer, node.data?.model].filter(Boolean).join(' · ');

  const handleResetToPreset = () => {
    if (!onUpdate || !presetComparison.preset) return;
    onUpdate(node.id, { ...presetComparison.preset.data });
  };

  const handleDetachPreset = () => {
    if (!onUpdate) return;
    onUpdate(node.id, {
      presetId: undefined,
      manufacturer: undefined,
      model: undefined,
    });
  };

  return (
    // panel-section: ohne Innenabstand standen Felder randlos an der
    // Spaltenkante und Inputs liefen über die 288-px-Spalte hinaus
    // (Kanten-Inspector nutzte den Abstand bereits). DE: 4px/8px Grid + de-inspector__section
    <div className="panel-section de-inspector__section flex flex-col gap-4">
      <fieldset disabled={readOnly} className="contents">
        <div>
          <label className="mb-1 block text-xs font-medium text-foreground" htmlFor={`${node.id}-label`}>
            Bezeichnung
          </label>
          <input
            id={`${node.id}-label`}
            type="text"
            value={label}
            onChange={handleLabelChange}
            onBlur={commitLabel}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
            className="min-h-11 w-full rounded border border-border px-3 text-sm focus:ring-2 focus:ring-ring focus:outline-none disabled:cursor-not-allowed disabled:opacity-70"
            placeholder="Bezeichnung"
          />
          {presetComparison.isModified && presetComparison.preset ? (
            <div
              data-testid="inspector-preset-modified"
              className="mt-2 rounded border border-warn-warning/35 bg-warn-warning/10 px-2.5 py-2 text-xs text-foreground"
            >
              <p className="leading-snug font-medium">
                Abweichend vom Modell
                {presetMetaText ? (
                  <span className="mt-0.5 block font-mono text-[11px] font-normal break-words text-muted-foreground">
                    {presetMetaText}
                  </span>
                ) : null}
              </p>
              <p className="mt-1 leading-snug text-muted-foreground">
                Elektrische Werte wurden angepasst — in der Stückliste als angepasste Komponente geführt.
              </p>
              {!readOnly && onUpdate && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    data-testid="inspector-preset-reset"
                    onClick={handleResetToPreset}
                    className="inline-flex min-h-8 items-center gap-1 rounded border border-border bg-surface-raised px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Auf Modellwerte zurücksetzen</span>
                  </button>
                  <button
                    type="button"
                    data-testid="inspector-preset-detach"
                    onClick={handleDetachPreset}
                    className="inline-flex min-h-8 items-center gap-1 rounded border border-border bg-surface-raised px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <Unlink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Modellbezug lösen</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            presetMetaText && (
              <p
                className="mt-1.5 font-mono text-xs text-muted-foreground"
                data-testid="inspector-preset-meta"
              >
                {presetMetaText}
              </p>
            )
          )}
        </div>

        <TypeSpecificInspector
          node={node}
          onUpdateNodeData={readOnly ? () => {} : onUpdate}
          onChangeCableConditions={readOnly ? undefined : onChangeCableConditions}
          nodes={nodes}
          edges={edges}
          chargingTimeStr={chargingTimeStr}
          calculatedSolarWatts={calculatedSolarWatts}
        />
      </fieldset>

      {!readOnly && canSaveAsCustomPreset && (
        <div className="flex flex-col gap-1.5">
          <Button
            variant="outline"
            size="sm"
            data-testid="inspector-save-custom-preset"
            onClick={handleSaveAsCustomPreset}
            className="w-full gap-2"
          >
            <BookmarkPlus size={16} />
            Als eigenes Modell speichern
          </Button>
          {savedPresetNotice && (
            <p
              role="status"
              data-testid="inspector-save-custom-preset-feedback"
              className="text-xs text-muted-foreground"
            >
              {savedPresetNotice}
            </p>
          )}
        </div>
      )}

      {!readOnly && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void requestConfirm(
              `„${node.data?.label || node.type || 'Komponente'}“ wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.`
            ).then((ok) => {
              if (ok) onDelete(node.id);
            });
          }}
          // §10 (B6, Freigabe 2026-11-04): Statusfarbe wird nicht gefüllt — die
          // Löschaktion behält Wort, Symbol und Rückfrage als benannten Weg und
          // trägt die Fehlerfarbe als Umriss.
          className="w-full gap-2 border-destructive text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 size={16} />
          Löschen
        </Button>
      )}
    </div>
  );
};

export default function Inspector({
  selectedNode,
  selectedEdge,
  selectedNodesCount,
  selectedEdgesCount,
  onDeleteNode,
  onUpdateNode,
  onDelete,
  onUpdateNodeData,
  onChangeLength,
  onChangeFuseSize,
  onChangeFuseOffset,
  onChangeFuseType,
  onChangeCableConditions,
  onChangeFuseI2,
  onChangeIntent,
  onChangeAcProtection,
  onReconnectEdge,
  edges,
  nodes,
  chargingTimeStr,
  calculatedSolarWatts,
  viewMode = 'electric',
  readOnly = false,
  hideHeader = false,
}: InspectorProps) {
  const resolvedNodesCount = selectedNodesCount ?? (selectedNode ? 1 : 0);
  const resolvedEdgesCount = selectedEdgesCount ?? (selectedEdge ? 1 : 0);
  const totalSelectedCount = resolvedNodesCount + resolvedEdgesCount;
  const isMultiSelection = totalSelectedCount > 1;
  const hasSelection = isMultiSelection || Boolean(selectedNode || selectedEdge);
  const systemVoltage = nodes && nodes.length > 0 ? getSystemVoltage(nodes) : undefined;

  return (
    <div
      tabIndex={0}
      className="panel de-inspector relative flex h-full w-full flex-col overflow-y-auto text-foreground"
    >
      {!hideHeader && (
        <div className="panel-header de-inspector__header sticky top-0 z-10 flex items-center justify-between gap-2">
          <h2 className="panel-title de-label-eyebrow">Details</h2>
          {readOnly && (
            <span
              className="inline-flex items-center gap-1 rounded border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground"
              data-testid="inspector-readonly-badge"
            >
              <Lock className="h-3 w-3" aria-hidden="true" />
              Schreibgeschützt
            </span>
          )}
        </div>
      )}

      {!hasSelection ? (
        <EmptySelection viewMode={viewMode} />
      ) : isMultiSelection ? (
        <MultiSelectionSummary
          nodesCount={resolvedNodesCount}
          edgesCount={resolvedEdgesCount}
          viewMode={viewMode}
          readOnly={readOnly}
          onDelete={onDelete ? () => onDelete() : undefined}
        />
      ) : selectedNode ? (
        <NodeInspector
          node={selectedNode}
          onDelete={(id: string) => {
            if (readOnly) return;
            if (onDeleteNode) return onDeleteNode(id);
            if (onDelete) return onDelete(id);
          }}
          onUpdate={(id: string, data: NodeDataPatch) => {
            if (readOnly) return;
            if (onUpdateNode) return onUpdateNode(id, data);
            if (onUpdateNodeData) return onUpdateNodeData(id, data);
          }}
          onChangeCableConditions={readOnly ? undefined : onChangeCableConditions}
          nodes={nodes}
          edges={edges}
          chargingTimeStr={chargingTimeStr}
          calculatedSolarWatts={calculatedSolarWatts}
          readOnly={readOnly}
        />
      ) : selectedEdge ? (
        <div className="panel-section space-y-4">
          <fieldset disabled={readOnly} className="contents">
            {selectedEdge.type === 'waterPipe' ? (
              <WaterPipeInspector
                edge={selectedEdge}
                onChangeLength={readOnly ? () => {} : onChangeLength || (() => {})}
              />
            ) : (
              <EdgeInspector
                edge={selectedEdge}
                systemVoltage={systemVoltage}
                onChangeLength={readOnly ? () => {} : onChangeLength || (() => {})}
                onChangeFuseSize={readOnly ? undefined : onChangeFuseSize}
                onChangeFuseOffset={readOnly ? undefined : onChangeFuseOffset}
                onChangeFuseType={readOnly ? undefined : onChangeFuseType}
                onChangeCableConditions={readOnly ? undefined : onChangeCableConditions}
                onChangeFuseI2={readOnly ? undefined : onChangeFuseI2}
                onChangeAcProtection={readOnly ? undefined : onChangeAcProtection}
                onChangeIntent={readOnly ? undefined : onChangeIntent}
                onReconnectEdge={readOnly ? undefined : onReconnectEdge}
                nodes={nodes}
                edges={edges}
              />
            )}
          </fieldset>
          {!readOnly && onDelete && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void requestConfirm(
                  'Diese Leitung wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.'
                ).then((ok) => {
                  if (ok) onDelete();
                });
              }}
              className="w-full gap-2 border-destructive text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 size={16} />
              Löschen
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}
