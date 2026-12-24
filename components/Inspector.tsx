'use client';

import { requestConfirm } from './ui/ConfirmDialog';
import type React from 'react';
import { useState } from 'react';
import { type Edge } from '@xyflow/react';
import { Button } from '@/components/ui/button';
import { MousePointerClick, Trash2 } from 'lucide-react';
import { type CableEdgeData } from './edges/CableEdge';
import { PIPE_COLORS, WIRE_COLORS } from './edges/utils/edgeColors';
import { EdgeInspector } from './inspector/EdgeInspector';
import {
  BatteryInspector,
  ChargerInspector,
  ConduitInspector,
  Consumer230VInspector,
  ConsumerInspector,
  FuseInspector,
  InverterInspector,
  MainSwitchInspector,
  RoofSolarInspector,
  RoofWindowInspector,
  ShorePowerInspector,
  SolarInspector,
  ComponentInfoInspector,
} from './inspector/NodeInspectors';
import { WaterPipeInspector } from './inspector/WaterPipeInspector';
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

  // data props
  edges?: Edge[];
  nodes?: PlannerFlowNode[];
  chargingTimeStr?: string;
  calculatedSolarWatts?: number;
  viewMode?: PlannerViewMode;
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

function TypeSpecificInspector({
  node,
  onUpdateNodeData,
  nodes,
  edges,
  chargingTimeStr,
  calculatedSolarWatts,
}: {
  node: PlannerFlowNode;
  onUpdateNodeData?: (id: string, patch: NodeDataPatch) => void;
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
        <ChargerInspector node={typedAs(node, node.type)} onUpdateNodeData={onUpdateNodeData} nodes={nodes} />
      );
    case 'fuse':
      return <FuseInspector node={typedAs(node, 'fuse')} onUpdateNodeData={onUpdateNodeData} />;
    case 'mainSwitch':
      return <MainSwitchInspector node={typedAs(node, 'mainSwitch')} onUpdateNodeData={onUpdateNodeData} />;
    case 'shorePower':
      return <ShorePowerInspector node={typedAs(node, 'shorePower')} onUpdateNodeData={onUpdateNodeData} />;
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
        <ConduitInspector node={typedAs(node, 'conduit')} onUpdateNodeData={onUpdateNodeData} edges={edges} />
      );
    case 'busbar':
    case 'shunt':
    case 'ground':
    case 'freshWaterTank':
    case 'grayWaterTank':
    case 'pump':
    case 'accumulator':
    case 'preFilter':
    case 'sink':
    case 'shower':
      return <ComponentInfoInspector node={node} onUpdateNodeData={onUpdateNodeData} />;
    default:
      return <ComponentInfoInspector node={node} onUpdateNodeData={onUpdateNodeData} />;
  }
}

const NodeInspector = ({
  node,
  onDelete,
  onUpdate,
  nodes,
  edges,
  chargingTimeStr,
  calculatedSolarWatts,
}: {
  node: PlannerFlowNode;
  onDelete: (nodeId: string) => void;
  onUpdate?: (nodeId: string, data: NodeDataPatch) => void;
  nodes?: PlannerFlowNode[];
  edges?: Edge[];
  chargingTimeStr?: string;
  calculatedSolarWatts?: number;
}) => {
  const [label, setLabel] = useState(node.data?.label || '');

  // AUDIT T1 (react-hooks/set-state-in-effect): Neuer Knoten -> neues Label,
  // zur Render-Zeit statt in einem zweiten Commit.
  const [syncedNode, setSyncedNode] = useState(node);
  if (syncedNode !== node) {
    setSyncedNode(node);
    setLabel(node.data?.label || '');
  }

  const handleLabelChange = (e: React.ChangeEvent<HTMLInputElement>) => setLabel(e.target.value);
  const commitLabel = () => {
    if (onUpdate && label !== (node.data?.label || '')) onUpdate(node.id, { label });
  };

  return (
    // panel-section: ohne Innenabstand standen Felder randlos an der
    // Spaltenkante und Inputs liefen über die 288-px-Spalte hinaus
    // (Kanten-Inspector nutzte den Abstand bereits). DE: 4px/8px Grid + de-inspector__section
    <div className="panel-section de-inspector__section flex flex-col gap-4">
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
          className="min-h-11 w-full rounded border border-border px-3 text-sm focus:ring-2 focus:ring-ring focus:outline-none"
          placeholder="Bezeichnung"
        />
        {(node.data?.manufacturer || node.data?.model) && (
          <p className="mt-1.5 font-mono text-xs text-muted-foreground" data-testid="inspector-preset-meta">
            {[node.data?.manufacturer, node.data?.model].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>

      <TypeSpecificInspector
        node={node}
        onUpdateNodeData={onUpdate}
        nodes={nodes}
        edges={edges}
        chargingTimeStr={chargingTimeStr}
        calculatedSolarWatts={calculatedSolarWatts}
      />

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
    </div>
  );
};

export default function Inspector({
  selectedNode,
  selectedEdge,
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
  edges,
  nodes,
  chargingTimeStr,
  calculatedSolarWatts,
  viewMode = 'electric',
}: InspectorProps) {
  const hasSelection = selectedNode || selectedEdge;

  return (
    <div
      tabIndex={0}
      className="panel de-inspector relative flex h-full w-full flex-col overflow-y-auto text-foreground"
    >
      <div className="panel-header de-inspector__header sticky top-0 z-10">
        <h2 className="panel-title de-label-eyebrow">Details</h2>
      </div>

      {!hasSelection ? (
        <EmptySelection viewMode={viewMode} />
      ) : selectedNode ? (
        <NodeInspector
          node={selectedNode}
          onDelete={(id: string) => {
            if (onDeleteNode) return onDeleteNode(id);
            if (onDelete) return onDelete(id);
          }}
          onUpdate={(id: string, data: NodeDataPatch) => {
            if (onUpdateNode) return onUpdateNode(id, data);
            if (onUpdateNodeData) return onUpdateNodeData(id, data);
          }}
          nodes={nodes}
          edges={edges}
          chargingTimeStr={chargingTimeStr}
          calculatedSolarWatts={calculatedSolarWatts}
        />
      ) : selectedEdge ? (
        <div className="panel-section space-y-4">
          {selectedEdge.type === 'waterPipe' ? (
            <WaterPipeInspector edge={selectedEdge} onChangeLength={onChangeLength || (() => {})} />
          ) : (
            <EdgeInspector
              edge={selectedEdge}
              onChangeLength={onChangeLength || (() => {})}
              onChangeFuseSize={onChangeFuseSize}
              onChangeFuseOffset={onChangeFuseOffset}
              onChangeFuseType={onChangeFuseType}
              onChangeCableConditions={onChangeCableConditions}
              onChangeFuseI2={onChangeFuseI2}
              onChangeAcProtection={onChangeAcProtection}
              onChangeIntent={onChangeIntent}
            />
          )}
          {onDelete && (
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
