'use client';

import { findFirstFocusableElement, restoreFallbackFocus } from './ui/AccessibleDialog';
import { requestConfirm } from './ui/ConfirmDialog';
import { InlineFeedbackBanner } from './planner/ui/InlineFeedbackBanner';
import {
  formatDeleteBundledEdgeConfirmMessage,
  formatDeleteSelectionConfirmMessage,
} from './planner/utils/editCommands';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type Connection, type Edge } from '@xyflow/react';
import { Button } from '@/components/ui/button';
import {
  BookmarkPlus,
  Car,
  CopyPlus,
  Layers,
  Lock,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import type { AlignMode, DistributeMode } from '../lib/planner/alignDistribute';
import { isPresentationOnlyNode } from './edges/utils/routableNodes';
import { ALIGN_ACTIONS, DISTRIBUTE_ACTIONS } from './planner/ui/SelectionArrangeBar';
import {
  buildCustomPresetDraftFromNode,
  CUSTOM_PRESET_VOLTAGES,
  isCustomPresetNodeType,
  modeForCustomPresetType,
  type CustomPresetVoltage,
} from '../lib/domain/customPresets';
import { cn } from '@/lib/utils';
import { addCustomPresetToLibrary } from './sidebar/useCustomPresets';
import { useUnifiedPresetCatalog } from './sidebar/catalog';
import {
  buildDetachHardwarePresetPatch,
  buildHardwarePresetPatch,
  compareNodeToPreset,
  getComponentSpec,
  type ResolvableHardwarePreset,
} from './registry';
import { HardwarePresetPicker } from './inspector/HardwarePresetPicker';
import { type CableEdgeData } from './edges/CableEdge';
import type { ReconnectEdgeResult } from '../store/slices/types';
import type { DcVoltageIslandModel } from '../lib/electricalGraph/dcVoltageIslands';
import { getDisplaySystemVoltage } from './planner/utils/systemVoltageLabel';
import {
  resolveInspectorEdgeDcVoltage,
  resolveInspectorNodeDcDisplayVoltage,
  resolveInspectorNodeDcVoltage,
  useDcIslandVoltage,
} from './inspector/useDcIslandVoltage';
import { vehicleTemplates } from '../lib/vehicleTemplates';
import { PIPE_COLORS, WIRE_COLORS } from './edges/utils/edgeColors';
import { EdgeInspector, type EdgeEndpointsOpenRequest } from './inspector/EdgeInspector';
import { InspectorReadOnlyContext } from './inspector/InspectorSection';
import {
  BatteryInspector,
  ChargerInspector,
  ConduitInspector,
  Consumer230VInspector,
  ConsumerInspector,
  ElectroblockInspector,
  FusedBusbarInspector,
  FuseInspector,
  InverterInspector,
  MainSwitchInspector,
  PowerstationInspector,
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
  selectedNodes?: PlannerFlowNode[];
  selectedNodesCount?: number;
  selectedEdgesCount?: number;
  /** Anzahl gebündelter Leiter einer einzelnen ausgewählten Leitung im Einlinienplan. */
  bundledConductorCount?: number;
  /** Gesamtzahl gebündelter Leiter bei Mehrfachauswahl im Einlinienplan. */
  multiSelectionBundledConductorCount?: number;
  // planner-specific props
  onAlign?: (mode: AlignMode) => void;
  onDistribute?: (mode: DistributeMode) => void;
  onDuplicate?: () => void;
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
  /** Manuell verschobene Wegpunkte einer Leitung festschreiben. */
  onChangeLockedWaypoints?: (
    id: string,
    lockedWaypoints: readonly import('../lib/routing/geometry').Point[]
  ) => void;
  /** AUDIT DOM-001: AC-Schutzorgan (LS/RCBO, Charakteristik, Icn). */
  onChangeAcProtection?: (id: string, acProtection: CableEdgeData['acProtection']) => void;
  /** UX-009: Endpunkt einer Leitung zerstörungsfrei umhängen. */
  onReconnectEdge?: (id: string, connection: Connection) => ReconnectEdgeResult;
  /** Blendet „Verlauf zurücksetzen“ im EdgeInspector aus (z. B. im Einlinienplan). */
  allowRouteReset?: boolean;
  /** Öffnet die Sektion „Anschlüsse“ für die Zielkante (z. B. via Kontextmenü). */
  edgeEndpointsOpenRequest?: EdgeEndpointsOpenRequest | null;
  /** Markiert eine verarbeitete `edgeEndpointsOpenRequest`-Anfrage als konsumiert. */
  onConsumeEdgeEndpointsOpenRequest?: (nonce: number) => void;

  // data props
  edges?: Edge[];
  nodes?: PlannerFlowNode[];
  chargingTimeStr?: string;
  calculatedSolarWatts?: number;
  viewMode?: PlannerViewMode;
  readOnly?: boolean;
  hideHeader?: boolean;
  vehicleTemplateId?: string | null;
  onChangeVehicleTemplateId?: (vehicleTemplateId: string | null) => void;
  onRecalculateCableLengths?: () => void;
}

type PlannerViewMode = 'electric' | 'water';

type LegendEntry = {
  label: string;
  stroke: string;
  dash?: string;
};

const VEHICLE_BRANDS_FOR_INSPECTOR: readonly string[] = Array.from(
  new Set(vehicleTemplates.map((vehicle) => vehicle.brand))
);

function formatVehicleMetersDe(value: number): string {
  return value.toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function VehicleProfileCard({
  vehicleTemplateId,
  readOnly,
  onChangeVehicleTemplateId,
  onRecalculateCableLengths,
}: {
  vehicleTemplateId: string | null;
  readOnly: boolean;
  onChangeVehicleTemplateId?: (vehicleTemplateId: string | null) => void;
  onRecalculateCableLengths?: () => void;
}) {
  const activeVehicle = vehicleTemplateId
    ? (vehicleTemplates.find((vehicle) => vehicle.id === vehicleTemplateId) ?? null)
    : null;
  const canEdit = !readOnly && Boolean(onChangeVehicleTemplateId);

  return (
    <section
      className="space-y-2.5 border-t border-border pt-3"
      aria-labelledby="inspector-vehicle-profile-title"
      data-testid="inspector-vehicle-profile"
    >
      <div className="flex items-center justify-between gap-2">
        <h3
          id="inspector-vehicle-profile-title"
          className="cad-routing-legend__title mb-0 flex items-center gap-1.5"
        >
          <Car className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Fahrzeugprofil</span>
        </h3>
        {activeVehicle && canEdit && (
          <button
            type="button"
            data-testid="inspector-vehicle-clear"
            onClick={() => onChangeVehicleTemplateId?.(null)}
            className="inline-flex min-h-7 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <X className="h-3 w-3" aria-hidden="true" />
            <span>Zurücksetzen</span>
          </button>
        )}
      </div>

      <div className="space-y-1">
        <p className="text-xs font-medium text-foreground" data-testid="inspector-vehicle-summary">
          {activeVehicle
            ? `${activeVehicle.brand} ${activeVehicle.model} ${activeVehicle.version}`
            : 'Kein Fahrzeug (Standardlängen)'}
        </p>
        <p className="font-mono text-[11px] text-muted-foreground">
          {activeVehicle
            ? `${formatVehicleMetersDe(activeVehicle.length)} m innen · ${formatVehicleMetersDe(activeVehicle.roofLength)} m Dach`
            : 'Konservative Standardlängen für Auto-Wire'}
        </p>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="inspector-vehicle-select" className="sr-only">
          Fahrzeugprofil auswählen
        </label>
        <select
          id="inspector-vehicle-select"
          data-testid="inspector-vehicle-select"
          value={activeVehicle?.id ?? ''}
          disabled={!canEdit}
          onChange={(event) => {
            const nextValue = event.target.value;
            onChangeVehicleTemplateId?.(nextValue === '' ? null : nextValue);
          }}
          className="min-h-9 w-full rounded border border-control-border bg-surface-raised px-2.5 py-1.5 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        >
          <option value="">Kein Fahrzeug (Standardlängen)</option>
          {VEHICLE_BRANDS_FOR_INSPECTOR.map((brand) => (
            <optgroup key={brand} label={brand}>
              {vehicleTemplates
                .filter((vehicle) => vehicle.brand === brand)
                .map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicle.model} {vehicle.version} ({formatVehicleMetersDe(vehicle.length)} m)
                  </option>
                ))}
            </optgroup>
          ))}
        </select>

        {!readOnly && onRecalculateCableLengths && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="inspector-recalculate-cables"
            onClick={onRecalculateCableLengths}
            className="w-full gap-1.5 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Kabellängen neu berechnen</span>
          </Button>
        )}
      </div>
    </section>
  );
}

function RoutingLegend({ viewMode, displayVoltage }: { viewMode: PlannerViewMode; displayVoltage: number }) {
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
          { label: `${displayVoltage} V DC · Plus`, stroke: WIRE_COLORS.dcPlus },
          { label: `${displayVoltage} V DC · Minus`, stroke: WIRE_COLORS.dcMinus },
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

const EmptySelection = ({
  viewMode,
  displayVoltage,
  vehicleTemplateId,
  readOnly,
  onChangeVehicleTemplateId,
  onRecalculateCableLengths,
}: {
  viewMode: PlannerViewMode;
  displayVoltage: number;
  vehicleTemplateId: string | null;
  readOnly: boolean;
  onChangeVehicleTemplateId?: (vehicleTemplateId: string | null) => void;
  onRecalculateCableLengths?: () => void;
}) => (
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

    {viewMode === 'electric' && (
      <VehicleProfileCard
        vehicleTemplateId={vehicleTemplateId}
        readOnly={readOnly}
        onChangeVehicleTemplateId={onChangeVehicleTemplateId}
        onRecalculateCableLengths={onRecalculateCableLengths}
      />
    )}

    <RoutingLegend viewMode={viewMode} displayVoltage={displayVoltage} />

    <div className="cad-empty-selection__steps">
      <p className="panel-title">Schnellstart</p>
      <p>Bauteile ergänzen → automatisch verbinden → prüfen.</p>
    </div>
  </div>
);

const MultiSelectionSummary = ({
  nodesCount,
  edgesCount,
  bundledConductorCount,
  viewMode,
  readOnly,
  onAlign,
  onDistribute,
  onDuplicate,
  onDelete,
  returnFocusOnConfirm,
}: {
  nodesCount: number;
  edgesCount: number;
  bundledConductorCount?: number;
  viewMode: PlannerViewMode;
  readOnly: boolean;
  onAlign?: (mode: AlignMode) => void;
  onDistribute?: (mode: DistributeMode) => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
  returnFocusOnConfirm?: () => HTMLElement | null;
}) => {
  const totalCount = nodesCount + edgesCount;
  const edgeSingular = viewMode === 'water' ? 'Rohr' : 'Leitung';
  const edgePlural = viewMode === 'water' ? 'Rohre' : 'Leitungen';
  const canAlign = !readOnly && nodesCount >= 2 && Boolean(onAlign);
  const canDistribute = !readOnly && nodesCount >= 3 && Boolean(onDistribute);
  const showArrange = !readOnly && nodesCount >= 2 && (Boolean(onAlign) || Boolean(onDistribute));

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
            {showArrange
              ? 'Bauteile gemeinsam ausrichten, verteilen oder verwalten.'
              : 'Einzelnes Element auswählen, um dessen Einstellungen zu bearbeiten.'}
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

      {showArrange && onAlign && (
        <section className="space-y-2 border-t border-border pt-3" aria-label="Ausrichten">
          <h3 className="font-mono text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
            Ausrichten
          </h3>
          <div className="grid grid-cols-3 gap-1.5">
            {ALIGN_ACTIONS.map(({ mode, label, icon: Icon }) => (
              <button
                key={mode}
                type="button"
                data-testid={`inspector-align-${mode}`}
                title={label}
                aria-label={label}
                disabled={!canAlign}
                onClick={() => onAlign(mode)}
                className="flex min-h-9 items-center justify-center rounded border border-control-border bg-surface-raised text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      )}

      {showArrange && onDistribute && (
        <section className="space-y-2 border-t border-border pt-3" aria-label="Verteilen">
          <h3 className="font-mono text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
            Verteilen
          </h3>
          <div className="grid grid-cols-2 gap-1.5">
            {DISTRIBUTE_ACTIONS.map(({ mode, label, shortLabel, icon: Icon }) => (
              <button
                key={mode}
                type="button"
                data-testid={`inspector-distribute-${mode}`}
                title={canDistribute ? label : `${label} (mind. 3 Bauteile auswählen)`}
                aria-label={label}
                disabled={!canDistribute}
                onClick={() => onDistribute(mode)}
                className="flex min-h-9 items-center justify-center gap-1.5 rounded border border-control-border bg-surface-raised px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{shortLabel}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {!readOnly && (onDuplicate || onDelete) && (
        <div className="space-y-2 border-t border-border pt-3">
          {onDuplicate && nodesCount >= 1 && (
            <Button
              variant="outline"
              size="sm"
              data-testid="inspector-multi-duplicate"
              onClick={onDuplicate}
              className="w-full gap-2"
            >
              <CopyPlus size={16} aria-hidden="true" />
              Duplizieren
            </Button>
          )}
          {onDelete && (
            <Button
              variant="outline"
              size="sm"
              data-testid="inspector-multi-delete"
              onClick={() => {
                void requestConfirm(formatDeleteSelectionConfirmMessage(totalCount, bundledConductorCount), {
                  returnFocusOnConfirm,
                }).then((ok) => {
                  if (ok) onDelete();
                });
              }}
              className="w-full gap-2 border-destructive text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 size={16} aria-hidden="true" />
              {totalCount} Elemente löschen
            </Button>
          )}
        </div>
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
  dcIslandModel,
  chargingTimeStr,
  calculatedSolarWatts,
}: {
  node: PlannerFlowNode;
  onUpdateNodeData?: (id: string, patch: NodeDataPatch) => void;
  onChangeCableConditions?: (id: string, patch: import('../lib/cableConditions').CableConditionPatch) => void;
  nodes?: PlannerFlowNode[];
  edges?: Edge[];
  dcIslandModel: DcVoltageIslandModel;
  chargingTimeStr?: string;
  calculatedSolarWatts?: number;
}) {
  const nodeDcVoltage = resolveInspectorNodeDcVoltage(node.id, dcIslandModel, nodes);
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
          dcIslandModel={dcIslandModel}
        />
      );
    case 'fuse':
      return (
        <FuseInspector
          node={typedAs(node, 'fuse')}
          onUpdateNodeData={onUpdateNodeData}
          systemVoltage={nodeDcVoltage}
        />
      );
    case 'mainSwitch':
      return <MainSwitchInspector node={typedAs(node, 'mainSwitch')} onUpdateNodeData={onUpdateNodeData} />;
    case 'shunt':
      return <ShuntInspector node={typedAs(node, 'shunt')} onUpdateNodeData={onUpdateNodeData} />;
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
          edges={edges}
          dcIslandModel={dcIslandModel}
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
          dcIslandModel={dcIslandModel}
        />
      );
    case 'electroblock':
      return (
        <ElectroblockInspector
          node={typedAs(node, 'electroblock')}
          onUpdateNodeData={onUpdateNodeData}
          nodes={nodes}
        />
      );
    case 'powerstation':
      return (
        <PowerstationInspector
          node={typedAs(node, 'powerstation')}
          onUpdateNodeData={onUpdateNodeData}
          nodes={nodes}
          edges={edges}
        />
      );
    case 'fusedBusbar':
      return (
        <FusedBusbarInspector
          node={typedAs(node, 'fusedBusbar')}
          onUpdateNodeData={onUpdateNodeData}
          systemVoltage={nodeDcVoltage}
        />
      );
    case 'busbar':
    case 'ground':
      return (
        <ComponentInfoInspector
          node={node}
          onUpdateNodeData={onUpdateNodeData}
          edges={edges}
          systemVoltage={nodeDcVoltage}
        />
      );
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
  dcIslandModel,
  chargingTimeStr,
  calculatedSolarWatts,
  viewMode = 'electric',
  readOnly = false,
  returnFocusOnConfirm,
}: {
  node: PlannerFlowNode;
  onDelete?: (nodeId: string) => void;
  onUpdate?: (nodeId: string, data: NodeDataPatch) => void;
  onChangeCableConditions?: (id: string, patch: import('../lib/cableConditions').CableConditionPatch) => void;
  nodes?: PlannerFlowNode[];
  edges?: Edge[];
  dcIslandModel: DcVoltageIslandModel;
  chargingTimeStr?: string;
  calculatedSolarWatts?: number;
  viewMode?: PlannerViewMode;
  readOnly?: boolean;
  returnFocusOnConfirm?: () => HTMLElement | null;
}) => {
  const [label, setLabel] = useState(node.data?.label || '');
  const [savingPresetOpen, setSavingPresetOpen] = useState(false);
  const [showIncompatiblePresets, setShowIncompatiblePresets] = useState(false);
  const [presetLabel, setPresetLabel] = useState(node.data?.label || '');
  const [presetManufacturer, setPresetManufacturer] = useState(node.data?.manufacturer || '');
  const [presetModel, setPresetModel] = useState(node.data?.model || '');
  const [presetVoltages, setPresetVoltages] = useState<CustomPresetVoltage[]>([...CUSTOM_PRESET_VOLTAGES]);
  const [presetSavedMessage, setPresetSavedMessage] = useState<string | null>(null);
  const savePresetButtonRef = useRef<HTMLButtonElement>(null);
  const presetLabelInputRef = useRef<HTMLInputElement>(null);
  const pendingPresetFocusRef = useRef<'label-input' | 'save-button' | null>(null);

  const resolveSavePresetFocusTarget = useCallback((): HTMLElement | null => {
    const saveButton = savePresetButtonRef.current;
    if (saveButton && saveButton.isConnected && !saveButton.disabled) {
      return saveButton;
    }
    return returnFocusOnConfirm?.() ?? null;
  }, [returnFocusOnConfirm]);

  useEffect(() => {
    const pendingTarget = pendingPresetFocusRef.current;
    if (!pendingTarget) return;
    if (pendingTarget === 'label-input' && savingPresetOpen) {
      pendingPresetFocusRef.current = null;
      presetLabelInputRef.current?.focus();
    } else if (pendingTarget === 'save-button' && !savingPresetOpen) {
      pendingPresetFocusRef.current = null;
      restoreFallbackFocus({
        resolveReturnFocus: resolveSavePresetFocusTarget,
        preventScroll: true,
      });
    }
  }, [savingPresetOpen, node.id, resolveSavePresetFocusTarget]);

  // AUDIT T1 (react-hooks/set-state-in-effect): Neuer Knoten -> Preset-UI-State
  // nur bei Knotenwechsel (`node.id`) zurücksetzen; externes Label separat
  // synchronisieren, damit Knoten-Updates (z. B. nach Speichern/Editieren)
  // Bestätigungsbanner und Inkompatibilitäts-Toggle erhalten.
  const nodeLabel = node.data?.label || '';
  const [syncedNodeId, setSyncedNodeId] = useState(node.id);
  const [syncedNodeLabel, setSyncedNodeLabel] = useState(nodeLabel);
  if (syncedNodeId !== node.id) {
    setSyncedNodeId(node.id);
    setSyncedNodeLabel(nodeLabel);
    setLabel(nodeLabel);
    setSavingPresetOpen(false);
    setShowIncompatiblePresets(false);
    setPresetSavedMessage(null);
  } else if (syncedNodeLabel !== nodeLabel) {
    setSyncedNodeLabel(nodeLabel);
    setLabel(nodeLabel);
  }

  const presetMode: PlannerViewMode = getComponentSpec(node.type)?.mode ?? viewMode;
  const effectiveNodes = useMemo(() => (nodes && nodes.length > 0 ? nodes : [node]), [nodes, node]);
  const nodeIslandDisplayVoltage =
    presetMode === 'electric'
      ? resolveInspectorNodeDcDisplayVoltage(node.id, dcIslandModel, effectiveNodes)
      : undefined;
  const {
    systemVoltage: nodeSystemVoltage,
    resolvablePresets: availablePresets,
    customPresetRecords: customPresets,
    incompatibleCount,
    incompatibleVoltages,
  } = useUnifiedPresetCatalog({
    mode: presetMode,
    nodeType: node.type,
    nodes: effectiveNodes,
    systemVoltage: nodeIslandDisplayVoltage,
    includeIncompatible: showIncompatiblePresets,
  });

  const canSaveAsCustomPreset = isCustomPresetNodeType(node.type);

  const handleLabelChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (readOnly) return;
    setLabel(e.target.value);
  };
  const commitLabel = () => {
    if (readOnly) return;
    if (onUpdate && label !== (node.data?.label || '')) onUpdate(node.id, { label });
  };
  const presetComparison = compareNodeToPreset(node, customPresets);
  const hasAnyPresets = availablePresets.length > 0 || incompatibleCount > 0;
  const presetMetaText = [node.data?.manufacturer, node.data?.model].filter(Boolean).join(' · ');

  const handleSelectPreset = (preset: ResolvableHardwarePreset) => {
    if (!onUpdate || preset.type !== node.type) return;
    setPresetSavedMessage(null);
    onUpdate(
      node.id,
      buildHardwarePresetPatch(
        preset,
        node.data as Record<string, unknown>,
        undefined,
        customPresets,
        node.type
      )
    );
  };

  const handleResetToPreset = () => {
    if (
      !onUpdate ||
      presetComparison.isTypeMismatch ||
      !presetComparison.preset ||
      presetComparison.preset.type !== node.type
    ) {
      return;
    }
    const presetLabelToRestore = presetComparison.preset.label;
    onUpdate(
      node.id,
      buildHardwarePresetPatch(
        presetComparison.preset,
        node.data as Record<string, unknown>,
        undefined,
        customPresets,
        node.type
      )
    );
    setPresetSavedMessage(`Auf Modellwerte von „${presetLabelToRestore}“ zurückgesetzt.`);
  };

  const handleDetachPreset = () => {
    if (!onUpdate) return;
    setPresetSavedMessage(null);
    onUpdate(node.id, buildDetachHardwarePresetPatch());
  };

  const openSavePresetForm = () => {
    const currentLabel = (label || node.data?.label || node.type || '').trim();
    const baseDraft = buildCustomPresetDraftFromNode({
      type: node.type,
      data: { ...(node.data as Record<string, unknown>), label: currentLabel },
    });
    setPresetLabel(currentLabel);
    setPresetManufacturer(typeof node.data?.manufacturer === 'string' ? node.data.manufacturer : '');
    setPresetModel(typeof node.data?.model === 'string' ? node.data.model : currentLabel);
    setPresetVoltages(baseDraft?.supportedVoltages ? [...baseDraft.supportedVoltages] : []);
    setPresetSavedMessage(null);
    pendingPresetFocusRef.current = 'label-input';
    setSavingPresetOpen(true);
  };

  const cancelSavePresetForm = () => {
    pendingPresetFocusRef.current = 'save-button';
    setSavingPresetOpen(false);
  };

  const togglePresetVoltage = (voltage: CustomPresetVoltage) => {
    setPresetVoltages((prev) => {
      if (prev.includes(voltage)) {
        return prev.length > 1 ? prev.filter((v) => v !== voltage) : prev;
      }
      return [...prev, voltage].sort((a, b) => a - b);
    });
  };

  const handleSaveCustomPreset = (event: React.FormEvent) => {
    event.preventDefault();
    const effectiveLabel = presetLabel.trim();
    if (!effectiveLabel || !node.type) return;
    const baseDraft = buildCustomPresetDraftFromNode({
      type: node.type,
      data: { ...(node.data as Record<string, unknown>), label: effectiveLabel },
    });
    if (!baseDraft) return;
    const isElectricPreset = modeForCustomPresetType(baseDraft.type) === 'electric';
    const saved = addCustomPresetToLibrary({
      ...baseDraft,
      label: effectiveLabel,
      manufacturer: presetManufacturer.trim() || baseDraft.manufacturer,
      model: presetModel.trim() || effectiveLabel,
      ...(isElectricPreset && presetVoltages.length > 0 ? { supportedVoltages: presetVoltages } : {}),
    });
    onUpdate?.(node.id, {
      presetId: saved.id,
      manufacturer: saved.manufacturer,
      model: saved.model,
    });
    pendingPresetFocusRef.current = 'save-button';
    setSavingPresetOpen(false);
    setPresetSavedMessage(`„${saved.label}“ unter Eigene Modelle gespeichert.`);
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
          disabled={readOnly}
          onChange={handleLabelChange}
          onBlur={commitLabel}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
          className="min-h-11 w-full rounded border border-control-border px-3 text-sm focus:ring-2 focus:ring-ring focus:outline-none disabled:cursor-not-allowed disabled:opacity-70"
          placeholder="Bezeichnung"
        />
        {!hasAnyPresets &&
          (presetComparison.isTypeMismatch ? (
            <div
              data-testid="inspector-preset-type-mismatch"
              className="mt-2 rounded border border-warn-warning/35 bg-warn-warning/10 px-2.5 py-2 text-xs text-foreground"
            >
              <p className="leading-snug font-medium">
                Modelltyp passt nicht zu diesem Bauteil
                {presetMetaText || presetComparison.mismatchedPreset?.label ? (
                  <span className="mt-0.5 block font-mono text-[11px] font-normal break-words text-muted-foreground">
                    {presetMetaText || presetComparison.mismatchedPreset?.label}
                  </span>
                ) : null}
              </p>
              <p className="mt-1 leading-snug text-muted-foreground">
                Das verknüpfte Modell gehört zu einem anderen Komponententyp und kann hier nicht zurückgesetzt
                werden. Bitte vom Modell lösen.
              </p>
              {!readOnly && onUpdate && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    data-testid="inspector-preset-detach"
                    onClick={handleDetachPreset}
                    className="inline-flex min-h-8 items-center gap-1 rounded border border-control-border bg-surface-raised px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <Unlink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Vom Modell lösen</span>
                  </button>
                </div>
              )}
            </div>
          ) : presetComparison.isModified && presetComparison.preset ? (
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
                    className="inline-flex min-h-8 items-center gap-1 rounded border border-control-border bg-surface-raised px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Auf Modellwerte zurücksetzen</span>
                  </button>
                  <button
                    type="button"
                    data-testid="inspector-preset-detach"
                    onClick={handleDetachPreset}
                    className="inline-flex min-h-8 items-center gap-1 rounded border border-control-border bg-surface-raised px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <Unlink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Vom Modell lösen</span>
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
          ))}
      </div>

      {hasAnyPresets && (
        <HardwarePresetPicker
          nodeId={node.id}
          presets={availablePresets}
          activePresetId={typeof node.data?.presetId === 'string' ? node.data.presetId : undefined}
          manufacturer={typeof node.data?.manufacturer === 'string' ? node.data.manufacturer : undefined}
          model={typeof node.data?.model === 'string' ? node.data.model : undefined}
          presetComparison={presetComparison}
          systemVoltage={presetMode === 'electric' ? nodeSystemVoltage : undefined}
          incompatibleCount={presetMode === 'electric' ? incompatibleCount : 0}
          incompatibleVoltages={presetMode === 'electric' ? incompatibleVoltages : []}
          showIncompatible={showIncompatiblePresets}
          onToggleIncompatible={() => setShowIncompatiblePresets((previous) => !previous)}
          readOnly={readOnly}
          onSelectPreset={onUpdate ? handleSelectPreset : undefined}
          onResetPreset={onUpdate && !presetComparison.isTypeMismatch ? handleResetToPreset : undefined}
          onDetachPreset={onUpdate ? handleDetachPreset : undefined}
        />
      )}

      <TypeSpecificInspector
        node={node}
        onUpdateNodeData={readOnly ? () => {} : onUpdate}
        onChangeCableConditions={readOnly ? undefined : onChangeCableConditions}
        nodes={nodes}
        edges={edges}
        dcIslandModel={dcIslandModel}
        chargingTimeStr={chargingTimeStr}
        calculatedSolarWatts={calculatedSolarWatts}
      />

      {!readOnly && (
        <div className="flex flex-col gap-2 border-t border-border/70 pt-3">
          {canSaveAsCustomPreset &&
            (!savingPresetOpen ? (
              <Button
                ref={savePresetButtonRef}
                type="button"
                variant="outline"
                size="sm"
                data-testid="inspector-save-custom-preset"
                onClick={openSavePresetForm}
                className="w-full gap-2"
              >
                <BookmarkPlus size={16} aria-hidden="true" />
                Als eigenes Modell speichern
              </Button>
            ) : (
              <form
                onSubmit={handleSaveCustomPreset}
                data-testid="inspector-save-custom-preset-form"
                className="flex flex-col gap-2 rounded border border-border bg-muted/30 p-2.5"
              >
                <p className="text-xs font-semibold text-foreground">Als eigenes Modell speichern</p>
                <div className="flex flex-col">
                  <label htmlFor={`${node.id}-preset-label`} className="insp-field__label">
                    Modellname
                  </label>
                  <input
                    ref={presetLabelInputRef}
                    id={`${node.id}-preset-label`}
                    type="text"
                    required
                    value={presetLabel}
                    onChange={(e) => setPresetLabel(e.target.value)}
                    className="insp-field__input min-h-9 text-xs"
                    placeholder="z. B. Meine 200 Ah LiFePO4"
                  />
                </div>
                <div className="flex flex-col">
                  <label htmlFor={`${node.id}-preset-manufacturer`} className="insp-field__label">
                    Hersteller (optional)
                  </label>
                  <input
                    id={`${node.id}-preset-manufacturer`}
                    type="text"
                    value={presetManufacturer}
                    onChange={(e) => setPresetManufacturer(e.target.value)}
                    className="insp-field__input min-h-9 text-xs"
                    placeholder="z. B. Victron Energy"
                  />
                </div>
                <div className="flex flex-col">
                  <label htmlFor={`${node.id}-preset-model`} className="insp-field__label">
                    Modellbezeichnung (optional)
                  </label>
                  <input
                    id={`${node.id}-preset-model`}
                    type="text"
                    value={presetModel}
                    onChange={(e) => setPresetModel(e.target.value)}
                    className="insp-field__input min-h-9 text-xs"
                    placeholder="z. B. Lynx Distributor 1000A"
                  />
                </div>
                {isCustomPresetNodeType(node.type) && modeForCustomPresetType(node.type) === 'electric' && (
                  <fieldset className="flex flex-col gap-1 border-0 p-0">
                    <legend className="insp-field__label">Systemspannung</legend>
                    <div className="grid grid-cols-3 gap-1.5" data-testid="inspector-save-preset-voltages">
                      {CUSTOM_PRESET_VOLTAGES.map((voltage) => {
                        const active = presetVoltages.includes(voltage);
                        return (
                          <button
                            key={voltage}
                            type="button"
                            aria-pressed={active}
                            data-testid={`inspector-save-preset-voltage-${voltage}`}
                            onClick={() => togglePresetVoltage(voltage)}
                            className={cn(
                              'flex min-h-11 items-center justify-center rounded border px-2 font-mono text-xs font-medium tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                              active
                                ? 'border-primary bg-primary/10 text-primary'
                                : 'border-control-border bg-surface-raised text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                            )}
                          >
                            {voltage} V
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                )}
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    type="submit"
                    size="sm"
                    data-testid="inspector-save-custom-preset-submit"
                    disabled={presetLabel.trim() === ''}
                    className="flex-1"
                  >
                    Speichern
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={cancelSavePresetForm}>
                    Abbrechen
                  </Button>
                </div>
              </form>
            ))}
          <InlineFeedbackBanner
            variant="compact"
            tone="success"
            message={presetSavedMessage}
            testId="inspector-save-custom-preset-live-region"
            bannerTestId="inspector-save-custom-preset-status"
            dismissTestId="inspector-save-custom-preset-status-dismiss"
            dismissLabel="Hinweis schließen"
            onDismiss={() => setPresetSavedMessage(null)}
            resolveDismissFocus={resolveSavePresetFocusTarget}
          />
          {onDelete && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void requestConfirm(
                  `„${node.data?.label || node.type || 'Komponente'}“ wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.`,
                  { returnFocusOnConfirm }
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
      )}
    </div>
  );
};

export default function Inspector({
  selectedNode,
  selectedEdge,
  selectedNodes,
  selectedNodesCount,
  selectedEdgesCount,
  bundledConductorCount,
  multiSelectionBundledConductorCount,
  onAlign,
  onDistribute,
  onDuplicate,
  onDelete,
  onUpdateNodeData,
  onChangeLength,
  onChangeFuseSize,
  onChangeFuseOffset,
  onChangeFuseType,
  onChangeCableConditions,
  onChangeFuseI2,
  onChangeIntent,
  onChangeLockedWaypoints,
  onChangeAcProtection,
  onReconnectEdge,
  allowRouteReset = true,
  edgeEndpointsOpenRequest,
  onConsumeEdgeEndpointsOpenRequest,
  edges,
  nodes,
  chargingTimeStr,
  calculatedSolarWatts,
  viewMode = 'electric',
  readOnly = false,
  hideHeader = false,
  vehicleTemplateId = null,
  onChangeVehicleTemplateId,
  onRecalculateCableLengths,
}: InspectorProps) {
  const arrangeableSelectedNodes = selectedNodes
    ? selectedNodes.filter((node) => !isPresentationOnlyNode(node))
    : undefined;
  const resolvedNodesCount =
    arrangeableSelectedNodes !== undefined
      ? arrangeableSelectedNodes.length
      : (selectedNodesCount ?? (selectedNode ? 1 : 0));
  const resolvedEdgesCount = selectedEdgesCount ?? (selectedEdge ? 1 : 0);
  const totalSelectedCount = resolvedNodesCount + resolvedEdgesCount;
  const isMultiSelection = totalSelectedCount > 1;
  const hasSelection = isMultiSelection || Boolean(selectedNode || selectedEdge);
  const effectiveNodes = useMemo(
    () => (nodes && nodes.length > 0 ? nodes : selectedNode ? [selectedNode] : []),
    [nodes, selectedNode]
  );
  const effectiveEdges = useMemo(
    () => (edges && edges.length > 0 ? edges : selectedEdge ? [selectedEdge] : []),
    [edges, selectedEdge]
  );
  const dcIslandModel = useDcIslandVoltage(effectiveNodes, effectiveEdges);
  const edgeSystemVoltage = selectedEdge
    ? resolveInspectorEdgeDcVoltage(selectedEdge.id, dcIslandModel)
    : undefined;
  const displayVoltage = nodes && nodes.length > 0 ? getDisplaySystemVoltage(nodes) : 12;
  const fallbackBundledCount =
    (selectedEdge?.data as { singleLineBundledEdgeIds?: readonly string[] } | undefined)
      ?.singleLineBundledEdgeIds?.length ?? 1;
  const effectiveBundledCount = bundledConductorCount ?? fallbackBundledCount;

  const inspectorPanelRef = useRef<HTMLDivElement>(null);
  const resolveInspectorFocusTarget = useCallback((): HTMLElement | null => {
    const panel = inspectorPanelRef.current;
    if (!panel || !panel.isConnected) return null;
    return findFirstFocusableElement(panel) ?? panel;
  }, []);

  const guardEdgeCallback = <T extends (...args: never[]) => void>(cb: T | undefined): T | undefined =>
    cb ? (readOnly ? ((() => {}) as T) : cb) : undefined;

  return (
    <InspectorReadOnlyContext.Provider value={readOnly}>
      <div
        ref={inspectorPanelRef}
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
          <EmptySelection
            viewMode={viewMode}
            displayVoltage={displayVoltage}
            vehicleTemplateId={vehicleTemplateId}
            readOnly={readOnly}
            onChangeVehicleTemplateId={onChangeVehicleTemplateId}
            onRecalculateCableLengths={onRecalculateCableLengths}
          />
        ) : isMultiSelection ? (
          <MultiSelectionSummary
            nodesCount={resolvedNodesCount}
            edgesCount={resolvedEdgesCount}
            bundledConductorCount={multiSelectionBundledConductorCount}
            viewMode={viewMode}
            readOnly={readOnly}
            onAlign={onAlign}
            onDistribute={onDistribute}
            onDuplicate={onDuplicate}
            onDelete={onDelete ? () => onDelete() : undefined}
            returnFocusOnConfirm={resolveInspectorFocusTarget}
          />
        ) : selectedNode ? (
          <NodeInspector
            node={selectedNode}
            onDelete={
              onDelete
                ? (id: string) => {
                    if (readOnly) return;
                    onDelete(id);
                  }
                : undefined
            }
            onUpdate={(id: string, data: NodeDataPatch) => {
              if (readOnly) return;
              onUpdateNodeData?.(id, data);
            }}
            onChangeCableConditions={readOnly ? undefined : onChangeCableConditions}
            nodes={nodes}
            edges={edges}
            dcIslandModel={dcIslandModel}
            chargingTimeStr={chargingTimeStr}
            calculatedSolarWatts={calculatedSolarWatts}
            viewMode={viewMode}
            readOnly={readOnly}
            returnFocusOnConfirm={resolveInspectorFocusTarget}
          />
        ) : selectedEdge ? (
          <div className="panel-section space-y-4">
            {selectedEdge.type === 'waterPipe' ? (
              <WaterPipeInspector
                edge={selectedEdge}
                onChangeLength={readOnly ? () => {} : onChangeLength || (() => {})}
                readOnly={readOnly}
              />
            ) : (
              <EdgeInspector
                edge={selectedEdge}
                systemVoltage={edgeSystemVoltage}
                readOnly={readOnly}
                onChangeLength={readOnly ? () => {} : onChangeLength || (() => {})}
                onChangeFuseSize={guardEdgeCallback(onChangeFuseSize)}
                onChangeFuseOffset={guardEdgeCallback(onChangeFuseOffset)}
                onChangeFuseType={guardEdgeCallback(onChangeFuseType)}
                onChangeCableConditions={guardEdgeCallback(onChangeCableConditions)}
                onChangeFuseI2={guardEdgeCallback(onChangeFuseI2)}
                onChangeAcProtection={guardEdgeCallback(onChangeAcProtection)}
                onChangeIntent={guardEdgeCallback(onChangeIntent)}
                onChangeLockedWaypoints={guardEdgeCallback(onChangeLockedWaypoints)}
                onReconnectEdge={readOnly ? undefined : onReconnectEdge}
                nodes={nodes}
                edges={edges}
                bundledConductorCount={effectiveBundledCount > 1 ? effectiveBundledCount : undefined}
                allowRouteReset={allowRouteReset}
                endpointsOpenRequest={edgeEndpointsOpenRequest}
                onConsumeEndpointsOpenRequest={onConsumeEdgeEndpointsOpenRequest}
              />
            )}
            {!readOnly && onDelete && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const confirmMessage =
                    effectiveBundledCount > 1
                      ? formatDeleteBundledEdgeConfirmMessage(effectiveBundledCount)
                      : 'Diese Leitung wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.';
                  void requestConfirm(confirmMessage, {
                    returnFocusOnConfirm: resolveInspectorFocusTarget,
                  }).then((ok) => {
                    if (ok) onDelete();
                  });
                }}
                className="w-full gap-2 border-destructive text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 size={16} />
                {effectiveBundledCount > 1 ? `Bündel löschen (${effectiveBundledCount} Leiter)` : 'Löschen'}
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </InspectorReadOnlyContext.Provider>
  );
}
