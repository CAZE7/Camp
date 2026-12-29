import React, { useState } from 'react';
import { type Edge } from '@xyflow/react';
import { AlertTriangle, History } from 'lucide-react';
import { allowedPoleForNode, handlePolarity } from '../../lib/domain/connectionPolicy';
import {
  ELECTROBLOCK_DEFAULTS,
  normalizeElectroblockShuntRouting,
  normalizeElectroblockTrennrelaisMode,
  type ElectroblockShuntRouting,
  type ElectroblockTrennrelaisMode,
} from '../../lib/domain/electroblock';
import {
  FUSED_BUSBAR_SLOTS,
  readFusedBusbarSlot,
  type FusedBusbarSlotNumber,
} from '../../lib/domain/fusedBusbar';
import {
  analyzeConduitAssignments,
  countDistinctConduitCircuits,
  estimateConduitLength,
} from '../../lib/conduitAssignments';
import {
  resolveCableConditions,
  type CableConditionFields,
  type CableConditionPatch,
} from '../../lib/cableConditions';
import {
  VDE_GROUP_FACTORS_MAX_N,
  getEdgeDomain,
  getSingleConductorModelLimit,
  groupFactor,
} from '../../lib/electrical';
import {
  resolveDcdcSideVoltages,
  type DcVoltageIslandModel,
} from '../../lib/electricalGraph/dcVoltageIslands';
import { formatFixedComma } from '../nodes/formatNumber';
import { normalizeDisplayVoltage } from '../planner/utils/systemVoltageLabel';
import { type CableEdgeData } from '../edges/CableEdge';
import { buildSchemaRules, COMMON_RULES, type ValidationRule } from '../ui/ValidatingInput';
import { InspectorField, InspectorNumberField } from './InspectorField';
import { InspectorSection } from './InspectorSection';
import { formatFuseTypeOption, RcdTypeSelectField } from './ProtectionControls';
import { BatteryBankSection } from './BatteryBankSection'; // AUD-001: Bank-Erklärung
import { resolveInspectorEdgeDcDisplayVoltage, useDcIslandVoltage } from './useDcIslandVoltage';
import {
  calculateBoosterInputCurrent,
  DEFAULT_VEHICLE_BASE_LOAD_AMPS,
  isDcdcControlSignal,
  recommendMinimumFuseAmps,
  type DcdcControlSignal,
} from '../../lib/alternator';
import {
  solarArrayTopologyOf,
  SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET,
  SOLAR_DESIGN_MIN_TEMPERATURE_C,
  solarTempCoefficientPerKelvin,
} from '../../lib/solar'; // AUDIT S1: %/K ↔ 1/K
import { getCableCurrents } from '../../lib/electricalGraph/currentFlow';
import { UPSTREAM_IMPEDANCE_ASSUMPTION_OHM } from '../../lib/acProtection'; // AUDIT N1: I_k der Einspeisung
import { QUALIFIED_PERSONNEL_NOTICE } from '../../lib/verify/acScope'; // NET-003: Modellgrenzen
import { BATTERY_CHEMISTRIES, getNumericFieldBounds } from '../../lib/nodeSchema';
import { normalizeBatteryChemistry, PEUKERT_EXPONENT } from '../../lib/peukert';
import {
  FUSE_TYPE_LABELS,
  FUSE_TYPES,
  isFuseType,
  maxVoltageVOfFuseType,
  type FuseType,
} from '../../lib/shortCircuit';
import type { LoadClass } from '../../lib/verify/types';
import {
  calculateInverterDcInputCurrent,
  DEFAULT_CONVERTER_EFFICIENCY_PERCENT,
  resolveConverterEfficiency,
} from '../../lib/domain/converterEfficiency';
import {
  getSystemVoltage,
  isStarterBatteryLabel,
  VDE_CONDUIT_INNER_DIAMETERS,
  VDE_DISCHARGE_VOLTAGE_FACTOR,
} from '../../lib/vde-standards'; // AUTO-003 + H2/M7
import {
  effectiveSurgeMultiplier,
  INVERTER_LOAD_CATEGORIES,
  INVERTER_SURGE_MULTIPLIER_MAX,
  INVERTER_SURGE_MULTIPLIER_MIN,
  isInverterLoadCategory,
  LOAD_CATEGORY_LABELS,
  LOAD_CATEGORY_SURGE_MULTIPLIERS,
  sizeInverter,
  type InverterLoadCategory,
} from '../../lib/inverterSizing';
import {
  type NodeDataPatch,
  type PlannerFlowNode,
  type PlannerNodeType,
  type TypedNode,
} from '../nodes/types';

/**
 * Die Inspectors lesen/schreiben Node-Daten typisiert über die Registry
 * (`TypedNode<K>`, AGENTS.md M6-3): `node.data.capacity` ist eine Zahl oder
 * undefined, nicht `any`. Die Zuweisung des konkreten `type`-Literals passiert
 * zentral im `Inspector` (single boundary cast nach dem type-Switch).
 */
export type InspectorNode<K extends PlannerNodeType> = TypedNode<K>;
export type InspectorUpdate = (id: string, patch: NodeDataPatch) => void;

export interface BaseNodeInspectorProps {
  node: PlannerFlowNode;
  onUpdateNodeData?: InspectorUpdate;
  edges?: Edge[];
  /** Aktive DC-Systemspannung (V) zur Kennzeichnung der Sicherungs-Spannungsfestigkeit. */
  systemVoltage?: number;
}

function underRatedFuseWarningMessage(
  fuseType: FuseType | null,
  explicitMaxV: number | null,
  systemVoltage?: number
): string | null {
  if (fuseType === null) return null;
  const effectiveMaxV = explicitMaxV ?? maxVoltageVOfFuseType(fuseType);
  if (
    effectiveMaxV === null ||
    typeof systemVoltage !== 'number' ||
    !Number.isFinite(systemVoltage) ||
    systemVoltage <= effectiveMaxV
  ) {
    return null;
  }
  return `${FUSE_TYPE_LABELS[fuseType]} ist nur bis ${effectiveMaxV} V DC zugelassen — nicht geeignet für ${systemVoltage.toLocaleString('de-DE', { maximumFractionDigits: 1 })} V (Lichtbogengefahr). Für 48-V-Systeme MRBF (bis 58 V / 2 kA) oder Class T (bis 160 V / 20 kA) wählen oder Datenblatt-Spannung eintragen.`;
}

const LOAD_CLASS_OPTIONS: ReadonlyArray<{ value: LoadClass; label: string }> = [
  { value: 'standard', label: 'Standard (3 % Spannungsfall-Budget)' },
  { value: 'charging', label: 'Ladekreis (1 % Spannungsfall-Budget)' },
  { value: 'sensitive', label: 'Sensibel / Mess- & Funktechnik (1 %)' },
  { value: 'safety', label: 'Sicherheitsrelevant (1 %)' },
];

function isLoadClass(value: unknown): value is LoadClass {
  return value === 'charging' || value === 'sensitive' || value === 'standard' || value === 'safety';
}

function LoadClassSelector({
  nodeId,
  value,
  onChange,
}: {
  nodeId: string;
  value: unknown;
  onChange: (next: LoadClass | undefined) => void;
}) {
  const selected = isLoadClass(value) ? value : '';
  return (
    <InspectorField
      controlId={`${nodeId}-loadClass`}
      label="Lastklasse (Spannungsfall-Budget)"
      help="Bestimmt das zulässige Spannungsfall-Budget in der Prüfung (1 % für Lade-, Mess- und Sicherheitslasten, 3 % für Standardverbraucher)."
    >
      {(fieldProps) => (
        <select
          {...fieldProps}
          value={selected}
          onChange={(event) => {
            const next = event.target.value;
            onChange(next === '' ? undefined : (next as LoadClass));
          }}
          className="insp-field__input min-h-11"
        >
          <option value="">— Standard (3 %, Standardwert) —</option>
          {LOAD_CLASS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </InspectorField>
  );
}

function AcSourceSelector({
  nodeId,
  value,
  nodes,
  onChange,
  label = 'Speisende 230-V-Quelle',
  helpText = 'Bei mehreren 230-V-Quellen im Plan (z. B. Landstrom und Wechselrichter) ordnet dieses Feld das Gerät eindeutig einer Quelle zu.',
}: {
  nodeId: string;
  value: unknown;
  nodes?: PlannerFlowNode[];
  onChange: (next: string | undefined) => void;
  label?: string;
  helpText?: string;
}) {
  const acSources = React.useMemo(
    () =>
      (nodes ?? []).filter(
        (n) =>
          (n.type === 'shorePower' ||
            n.type === 'inverter' ||
            n.type === 'transferSwitch' ||
            n.type === 'powerstation') &&
          n.id !== nodeId
      ),
    [nodes, nodeId]
  );
  const currentValue = typeof value === 'string' ? value.trim() : '';
  const hasUnknownReference = currentValue !== '' && !acSources.some((source) => source.id === currentValue);

  return (
    <InspectorField controlId={`${nodeId}-acSourceId`} label={label} help={helpText}>
      {(fieldProps) => (
        <select
          {...fieldProps}
          value={currentValue}
          onChange={(event) => {
            const next = event.target.value;
            onChange(next === '' ? undefined : next);
          }}
          className="insp-field__input min-h-11"
        >
          <option value="">— Automatisch (Topologie) —</option>
          {acSources.map((source) => {
            const kindLabel =
              source.type === 'shorePower'
                ? 'Landstrom'
                : source.type === 'transferSwitch'
                  ? 'Netzvorrangschaltung'
                  : source.type === 'powerstation'
                    ? 'Powerstation'
                    : 'Wechselrichter';
            const sourceLabel =
              typeof source.data?.label === 'string' && source.data.label.trim() !== ''
                ? source.data.label.trim()
                : kindLabel;
            return (
              <option key={source.id} value={source.id}>
                {sourceLabel} ({kindLabel})
              </option>
            );
          })}
          {hasUnknownReference && <option value={currentValue}>Unbekannte Quelle ({currentValue})</option>}
        </select>
      )}
    </InspectorField>
  );
}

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
    const currentAllowedPole = allowedPoleForNode(
      'busbar',
      busbar.data as Record<string, unknown> | undefined
    );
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
                    const nextPole =
                      nextRole === 'positive' ? 'plus' : nextRole === 'negative' ? 'minus' : null;
                    const willDetach = incompatibleCountForPole(nextPole);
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
                  checked={busbar.data?.fused === true}
                  onChange={(e) => onUpdateNodeData?.(node.id, { fused: e.target.checked })}
                  className="h-4 w-4 rounded border-control-border"
                />
              )}
            </InspectorField>
            {busbar.data?.fused === true && (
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

export function FusedBusbarInspector({
  node,
  onUpdateNodeData,
  systemVoltage,
}: {
  node: InspectorNode<'fusedBusbar'>;
  onUpdateNodeData?: InspectorUpdate;
  /** Aktive DC-Systemspannung (V) zur Kennzeichnung der Sicherungs-Spannungsfestigkeit. */
  systemVoltage?: number;
}) {
  const handleSlotPatch = (
    slot: FusedBusbarSlotNumber,
    field: 'Rating' | 'FuseType' | 'Label' | 'MaxVoltageV' | 'BreakingCapacityA',
    value: number | string | undefined
  ) => {
    onUpdateNodeData?.(node.id, { [`slot${slot}${field}`]: value });
  };

  return (
    <div className="space-y-3">
      <p className="insp-note">
        Zweipoliger DC-Sicherungsverteiler (Plus &amp; Minus) mit vier integrierten Abgangssicherungen. Jeder
        Abgang (F1–F4) schützt die dort angeschlossene Plus-Leitung direkt am Verteiler.
      </p>
      <InspectorSection title="Sammelschiene" defaultOpen>
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-rating`}
            label="Sammelschienen-Dauerstrom (A)"
            help="Maximaler Gesamtstrom der internen Kupferschienen (z. B. 1000 A beim Lynx Distributor, 200 A beim SafetyHub 150). Die Prüfung warnt bei Überschreitung."
            isFloat
            min="1"
            max={getNumericFieldBounds('fusedBusbar', 'rating')?.max}
            value={node.data?.rating ?? 1000}
            rules={buildSchemaRules('fusedBusbar', 'rating', 'A', { strictlyPositive: true })}
            onValidChange={(value) => onUpdateNodeData?.(node.id, { rating: value })}
          />
        </div>
      </InspectorSection>

      <InspectorSection title="Abgangssicherungen (F1–F4)" defaultOpen>
        <div className="flex flex-col gap-3">
          {FUSED_BUSBAR_SLOTS.map((slotNum) => {
            const slot = readFusedBusbarSlot(node.data as Record<string, unknown> | undefined, slotNum);
            const slotVoltageAlert = underRatedFuseWarningMessage(
              slot.fuseType,
              slot.maxVoltageV,
              systemVoltage
            );
            const slotHeaderSummary = [
              slot.rating !== null ? `${slot.rating} A` : 'offen',
              slot.fuseType ? FUSE_TYPE_LABELS[slot.fuseType] : null,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <div
                key={slotNum}
                data-testid={`inspector-fused-slot-${slotNum}`}
                className="flex flex-col gap-2 rounded border border-border bg-muted/30 p-2.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-foreground">
                  <span className="shrink-0 font-mono">Abgang F{slotNum}</span>
                  <span className="truncate font-mono text-muted-foreground">{slotHeaderSummary}</span>
                </div>
                <div className="flex flex-col">
                  <label htmlFor={`${node.id}-slot${slotNum}Label`} className="insp-field__label">
                    Bezeichnung
                  </label>
                  <input
                    id={`${node.id}-slot${slotNum}Label`}
                    type="text"
                    value={slot.label}
                    onChange={(event) => handleSlotPatch(slotNum, 'Label', event.target.value)}
                    placeholder={`z. B. Abgang ${slotNum}`}
                    className="insp-field__input min-h-10"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <InspectorNumberField
                    id={`${node.id}-slot${slotNum}Rating`}
                    label="Sicherung (A)"
                    isFloat
                    min="1"
                    max={getNumericFieldBounds('fusedBusbar', `slot${slotNum}Rating`)?.max}
                    allowEmpty
                    value={slot.rating ?? ''}
                    placeholder="offen"
                    rules={buildSchemaRules('fusedBusbar', `slot${slotNum}Rating`, 'A', {
                      strictlyPositive: true,
                    })}
                    onValidChange={(value) => handleSlotPatch(slotNum, 'Rating', value)}
                    onEmptyChange={() => handleSlotPatch(slotNum, 'Rating', undefined)}
                    inputClassName="min-h-10"
                  />
                  <div className="flex flex-col">
                    <label htmlFor={`${node.id}-slot${slotNum}FuseType`} className="insp-field__label">
                      Bauform
                    </label>
                    <select
                      id={`${node.id}-slot${slotNum}FuseType`}
                      value={slot.fuseType ?? ''}
                      onChange={(event) => {
                        const next = event.target.value;
                        if (next === '') {
                          handleSlotPatch(slotNum, 'FuseType', undefined);
                        } else if (isFuseType(next)) {
                          handleSlotPatch(slotNum, 'FuseType', next);
                        }
                      }}
                      className="insp-field__input min-h-10"
                    >
                      <option value="">— nicht angegeben —</option>
                      {FUSE_TYPES.map((ft) => (
                        <option key={ft} value={ft}>
                          {formatFuseTypeOption(ft, systemVoltage)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {slotVoltageAlert && (
                  <p className="text-xs text-destructive" role="alert">
                    {slotVoltageAlert}
                  </p>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <InspectorNumberField
                    id={`${node.id}-slot${slotNum}MaxVoltageV`}
                    label="Max. DC-Spannung (V)"
                    help="Datenblatt-Spannungsgrenze (z. B. 58 V oder 70 V für 48-V-MEGA-Sicherungen)."
                    isFloat
                    min="0"
                    allowEmpty
                    value={slot.maxVoltageV ?? ''}
                    placeholder="z. B. 58"
                    rules={buildSchemaRules('fusedBusbar', `slot${slotNum}MaxVoltageV`, 'V')}
                    onValidChange={(value) => handleSlotPatch(slotNum, 'MaxVoltageV', value)}
                    onEmptyChange={() => handleSlotPatch(slotNum, 'MaxVoltageV', undefined)}
                    inputClassName="min-h-10"
                  />
                  <InspectorNumberField
                    id={`${node.id}-slot${slotNum}BreakingCapacityA`}
                    label="Abschaltvermögen (A)"
                    help="Datenblatt-Abschaltvermögen (AIC) in Ampere (z. B. 2000 für 2 kA)."
                    isFloat
                    min="0"
                    allowEmpty
                    value={slot.breakingCapacityA ?? ''}
                    placeholder="z. B. 2000"
                    rules={buildSchemaRules('fusedBusbar', `slot${slotNum}BreakingCapacityA`, 'A')}
                    onValidChange={(value) => handleSlotPatch(slotNum, 'BreakingCapacityA', value)}
                    onEmptyChange={() => handleSlotPatch(slotNum, 'BreakingCapacityA', undefined)}
                    inputClassName="min-h-10"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </InspectorSection>
    </div>
  );
}
const DCDC_CONTROL_SIGNAL_OPTIONS: ReadonlyArray<{ value: DcdcControlSignal; label: string }> = [
  { value: 'dplus', label: 'D+ Signal (Lichtmaschine)' },
  { value: 'ign', label: 'Zündplus (IGN / Klemme 15)' },
  { value: 'voltage', label: 'Spannungserkennung' },
  { value: 'none', label: 'Kein Steuersignal' },
];

export function BatteryInspector({
  node,
  onUpdateNodeData,
  nodes,
  chargingTimeStr,
  calculatedSolarWatts,
}: {
  node: InspectorNode<'battery'>;
  onUpdateNodeData?: InspectorUpdate;
  /** AUD-001: für die Bank-Ableitung braucht die Sektion alle Batterien. */
  nodes?: PlannerFlowNode[];
  chargingTimeStr?: string;
  calculatedSolarWatts?: number;
}) {
  const normalizedChemistry = normalizeBatteryChemistry(node.data?.chemistry) ?? 'LiFePO4';
  const defaultPeukert = PEUKERT_EXPONENT[normalizedChemistry] ?? 1.05;
  const effectiveRole = node.data?.role || (isStarterBatteryLabel(node.data?.label) ? 'starter' : 'house');

  return (
    <>
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-capacity`}
            label="Kapazität (Ah)"
            isFloat
            min="0"
            value={node.data?.capacity || 0}
            rules={buildSchemaRules('battery', 'capacity', 'Ah', { strictlyPositive: true })}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { capacity: val })}
          />
          <InspectorField
            controlId={`${node.id}-chemistry`}
            label="Zellchemie"
            help="Verschiedene Blei-Varianten (AGM/Gel/Nassblei) dürfen nicht parallel geschaltet werden — ihre Ladeschlussspannungen unterscheiden sich (Gel ~14,1–14,4 V, AGM ~14,2–14,6 V; Schnellladung 14,6–14,9 V, Float 13,5–13,8 V)."
          >
            {(fieldProps) => (
              <select
                {...fieldProps}
                value={normalizedChemistry}
                onChange={(e) => onUpdateNodeData?.(node.id, { chemistry: e.target.value })}
                className="insp-field__input"
              >
                {BATTERY_CHEMISTRIES.map((chem) => (
                  <option key={chem} value={chem}>
                    {chem}
                  </option>
                ))}
              </select>
            )}
          </InspectorField>
          <InspectorField
            controlId={`${node.id}-role`}
            label="Rolle im Verbund"
            help={
              'Explizite Angabe gewinnt über die Namens-Heuristik („Starter…") — umbenannte Batterien wechseln so nicht mehr still ihre Rolle.'
            }
          >
            {(fieldProps) => (
              <select
                {...fieldProps}
                value={effectiveRole}
                onChange={(e) =>
                  onUpdateNodeData?.(node.id, {
                    role: e.target.value === 'starter' ? 'starter' : 'house',
                  })
                }
                className="insp-field__input"
              >
                <option value="house">Aufbaubatterie</option>
                <option value="starter">Starterbatterie</option>
              </select>
            )}
          </InspectorField>
          {/* Nachtest: `|| 0` zeigte „0 V“, obwohl die Engine ohne Angabe
              den Chemie-Standard annimmt (Hinweistext darunter). Leer +
              Platzhalter sagt ehrlich: nicht angegeben, Annahme gilt. */}
          <InspectorNumberField
            id={`${node.id}-nominalVoltage`}
            label="Nennspannung (V)"
            help="Lässt du das Feld leer, wird 12,8 V (LiFePO4) bzw. 12,0 V (Blei) angenommen. 24-V-/48-V-Systeme müssen hier explizit eingetragen werden."
            min="0"
            step="0.1"
            isFloat={true}
            allowEmpty
            value={node.data?.nominalVoltage ?? ''}
            placeholder={normalizedChemistry === 'LiFePO4' ? '12,8 (angenommen)' : '12,0 (angenommen)'}
            rules={buildSchemaRules('battery', 'nominalVoltage', 'V')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { nominalVoltage: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { nominalVoltage: undefined })}
          />
        </div>
      </InspectorSection>
      {effectiveRole === 'starter' && (
        <InspectorSection title="Lichtmaschine" defaultOpen>
          <div className="flex flex-col gap-3">
            <InspectorNumberField
              id={`${node.id}-alternatorAmps`}
              label="Lichtmaschine Nennstrom (A)"
              help="Nennstrom der Fahrzeug-Lichtmaschine laut Typenschild oder Datenblatt. Ohne Angabe erfolgt keine Überlastprüfung."
              isFloat
              min="1"
              max="1000"
              allowEmpty
              value={node.data?.alternatorAmps ?? ''}
              placeholder="optional (z. B. 150)"
              rules={buildSchemaRules('battery', 'alternatorAmps', 'A')}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { alternatorAmps: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { alternatorAmps: undefined })}
            />
            <InspectorNumberField
              id={`${node.id}-vehicleBaseLoadAmps`}
              label="Fahrzeug-Grundlast (A)"
              help={`Typischer Bedarf für Steuergeräte, Licht und Lüftung (Standard: ${DEFAULT_VEHICLE_BASE_LOAD_AMPS} A).`}
              isFloat
              min="0"
              max="500"
              allowEmpty
              value={node.data?.vehicleBaseLoadAmps ?? ''}
              placeholder={`${DEFAULT_VEHICLE_BASE_LOAD_AMPS} (Standard)`}
              rules={buildSchemaRules('battery', 'vehicleBaseLoadAmps', 'A')}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { vehicleBaseLoadAmps: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { vehicleBaseLoadAmps: undefined })}
            />
            <InspectorField
              controlId={`${node.id}-smartAlternator`}
              layout="checkbox"
              labelClassName="flex cursor-pointer items-center gap-2 text-sm text-ink"
              label={<span>Intelligente Lichtmaschine (Euro 6)</span>}
              help="Euro-6-Fahrzeuge regeln die Bordspannung während der Fahrt herunter — der Ladebooster benötigt dann ein D+- oder Zündplus-Signal (IGN / Klemme 15)."
            >
              {(fieldProps) => (
                <input
                  {...fieldProps}
                  type="checkbox"
                  checked={node.data?.smartAlternator === true}
                  onChange={(e) => onUpdateNodeData?.(node.id, { smartAlternator: e.target.checked })}
                  className="h-4 w-4 rounded border-control-border"
                />
              )}
            </InspectorField>
          </div>
        </InspectorSection>
      )}
      {/* AUD-001: die Bank-Verschaltung ist eine Eingabe des Nutzers, keine
          aus der Mitgliederzahl geratene Annahme. Ohne diese Sektion war der
          Normalfall „zwei Aufbaubatterien" über die UI nicht abschließbar. */}
      <BatteryBankSection node={node} nodes={nodes} onUpdateNodeData={onUpdateNodeData} />
      <InspectorSection title="Anschluss">
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-bmsContinuousDischarge`}
            label="BMS Dauerentladung (A)"
            isFloat
            min="0"
            allowEmpty
            value={node.data?.bmsContinuousDischarge ?? ''}
            placeholder="optional (Datenblatt)"
            rules={buildSchemaRules('battery', 'bmsContinuousDischarge', 'A')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { bmsContinuousDischarge: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { bmsContinuousDischarge: undefined })}
          />
          <InspectorNumberField
            id={`${node.id}-bmsPeakDischarge`}
            label="BMS Peak-Entladung (A)"
            isFloat
            min="0"
            allowEmpty
            value={node.data?.bmsPeakDischarge ?? ''}
            placeholder="optional (Datenblatt)"
            rules={buildSchemaRules('battery', 'bmsPeakDischarge', 'A')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { bmsPeakDischarge: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { bmsPeakDischarge: undefined })}
          />
        </div>
      </InspectorSection>
      <InspectorSection title="Berechnung">
        <div className="flex flex-col gap-3">
          {(chargingTimeStr || calculatedSolarWatts !== undefined) && (
            <div className="warn-card warn-card-info mb-4 flex-col gap-2 p-3">
              <h4 className="kicker text-warn-info">Lade-Informationen</h4>
              <div className="flex flex-col gap-1 text-sm text-ink-soft">
                {chargingTimeStr && (
                  <div className="flex justify-between">
                    <span>Ladezeit:</span>
                    <span className="font-semibold">{chargingTimeStr}</span>
                  </div>
                )}
                {calculatedSolarWatts !== undefined && (
                  <div className="flex justify-between">
                    <span>Ladeleistung (Dach):</span>
                    <span className="font-semibold">{calculatedSolarWatts} W</span>
                  </div>
                )}
              </div>
            </div>
          )}
          {/* AUDIT DOM-002: Innenwiderstand treibt die Kurzschlussstrom-
              Schätzung (Abschaltvermögens-Check an Batterie-Hauptleitungen). */}
          <InspectorNumberField
            id={`${node.id}-internalResistance`}
            label="Innenwiderstand (mΩ)"
            help="Datenblattwert (Block inkl. BMS). Bleibt das Feld leer, schätzt der Planer aus Chemie und Kapazität (≈ 3 mΩ je 100 Ah bei LiFePO4) — Schätzung, kein Grenzfalldatenblatt."
            min="0"
            step="0.1"
            isFloat={true}
            allowEmpty
            value={node.data?.internalResistance ?? ''}
            placeholder="optional (aus Chemie geschätzt)"
            rules={buildSchemaRules('battery', 'internalResistance', 'mΩ')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { internalResistance: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { internalResistance: undefined })}
          />
          {/* DOM-002-Nachpflege (Peukert): lastabhängige Kapazität der
          Autarkie-Rechnung — Faustwerte lib/peukert.ts (UNVERIFIED). */}
          <InspectorNumberField
            id={`${node.id}-peukertExponent`}
            label="Peukert-Exponent (k)"
            help="Datenblattwert; k = 1 bedeutet „kein Peukert-Effekt“. Bleibt das Feld leer, gilt der Chemie-Faustwert (LiFePO4 1,05 / AGM 1,12 / Gel & Blei 1,15). Höhere Entladeströme mindern dann die angezeigte Autarkie."
            min="1"
            max="2"
            step="0.01"
            isFloat={true}
            allowEmpty
            value={node.data?.peukertExponent ?? ''}
            placeholder={`${defaultPeukert.toFixed(2).replace('.', ',')} (angenommen)`}
            rules={buildSchemaRules('battery', 'peukertExponent')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { peukertExponent: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { peukertExponent: undefined })}
          />
          <InspectorNumberField
            id={`${node.id}-bmsContinuousCharge`}
            label="BMS Dauer-Ladestrom (A)"
            isFloat
            min="0"
            allowEmpty
            value={node.data?.bmsContinuousCharge ?? ''}
            placeholder="optional (Datenblatt)"
            rules={buildSchemaRules('battery', 'bmsContinuousCharge', 'A')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { bmsContinuousCharge: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { bmsContinuousCharge: undefined })}
          />
          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={node.data?.hasInternalBms || false}
                onChange={(e) => onUpdateNodeData?.(node.id, { hasInternalBms: e.target.checked })}
                className="rounded border-control-border text-primary focus:ring-ring"
              />
              Internes BMS vorhanden
            </label>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={node.data?.hasExternalBms || false}
                onChange={(e) => onUpdateNodeData?.(node.id, { hasExternalBms: e.target.checked })}
                className="rounded border-control-border text-primary focus:ring-ring"
              />
              Externes BMS vorhanden
            </label>
          </div>
        </div>
      </InspectorSection>
    </>
  );
}

export function ConsumerInspector({
  node,
  onUpdateNodeData,
}: {
  node: InspectorNode<'consumer'>;
  onUpdateNodeData?: InspectorUpdate;
}) {
  return (
    <>
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-watts`}
            label="Leistung (W)"
            isFloat
            min="0"
            value={node.data?.watts || 0}
            rules={buildSchemaRules('consumer', 'watts', 'W', { strictlyPositive: true })}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { watts: val })}
          />
          <InspectorNumberField
            id={`${node.id}-hours`}
            label="Nutzung (h/Tag)"
            min="0"
            max="24"
            isFloat={true}
            value={node.data?.hours || 0}
            rules={[COMMON_RULES.hours]}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { hours: val })}
          />
          <LoadClassSelector
            nodeId={node.id}
            value={node.data?.loadClass}
            onChange={(loadClass) => onUpdateNodeData?.(node.id, { loadClass })}
          />
          <InspectorField
            controlId={`${node.id}-unswitched`}
            layout="checkbox"
            label="Dauerplus vor Hauptschalter"
            help="Für Dauerverbraucher (z. B. Standheizung, Alarmanlage, Bilgepumpe): AutoWire verbindet das Gerät batterieseitig vor dem Hauptschalter mit eigener Leitungssicherung."
          >
            {(fieldProps) => (
              <input
                {...fieldProps}
                type="checkbox"
                checked={Boolean(node.data?.unswitched)}
                onChange={(e) => onUpdateNodeData?.(node.id, { unswitched: e.target.checked })}
                className="rounded border-control-border text-primary focus:ring-ring"
              />
            )}
          </InspectorField>
        </div>
      </InspectorSection>
    </>
  );
}

export function ChargerInspector({
  node,
  onUpdateNodeData,
  nodes,
  edges,
  dcIslandModel,
}: {
  node: InspectorNode<'charger' | 'mpptController' | 'dcdcCharger' | 'acBatteryCharger'>;
  onUpdateNodeData?: InspectorUpdate;
  nodes?: PlannerFlowNode[];
  edges?: Edge[];
  dcIslandModel?: DcVoltageIslandModel;
}) {
  const dcdcReadout = React.useMemo(() => {
    if (node.type !== 'dcdcCharger') return null;
    const outputAmps =
      typeof node.data?.amps === 'number' && Number.isFinite(node.data.amps) && node.data.amps > 0
        ? node.data.amps
        : 0;
    if (outputAmps <= 0) return null;
    const systemVoltageV = nodes && nodes.length > 0 ? getSystemVoltage(nodes) : 12.8;
    const sideVoltages = resolveDcdcSideVoltages(node.id, nodes ?? [], edges, systemVoltageV, dcIslandModel);
    if (!sideVoltages) return null;
    const { vIn, vOut } = sideVoltages;
    const inputAmps = calculateBoosterInputCurrent({
      outputAmps,
      efficiency: node.data?.efficiency,
      vIn,
      vOut,
    });
    return {
      vIn,
      vOut,
      inputAmps,
      outputAmps,
      inputFuseA: recommendMinimumFuseAmps(inputAmps),
      outputFuseA: recommendMinimumFuseAmps(outputAmps),
    };
  }, [node, nodes, edges, dcIslandModel]);

  const resolvedEfficiency = resolveConverterEfficiency(node.type, node.data?.efficiency);
  const defaultEfficiencyPercent = DEFAULT_CONVERTER_EFFICIENCY_PERCENT[node.type];

  return (
    <>
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          {node.type === 'mpptController' && (
            <>
              {/* ELE-007: Basis der Kalt-Voc-Fensterprüfung — 0/leer = Prüfung aus. */}
              <InspectorNumberField
                id={`${node.id}-maxPvVoltage`}
                label="Max. PV-Eingangsspannung (V)"
                help="Der Regler muss die Kalt-Leerlaufspannung des Strings verkraften — der Planer prüft Voc(−20 °C) gegen diesen Wert, sobald die Panels ihr Datenblatt-Voc tragen."
                min="0"
                step="0.1"
                isFloat={true}
                allowEmpty
                value={node.data?.maxPvVoltage ?? ''}
                placeholder="optional (z. B. 100)"
                rules={buildSchemaRules('mpptController', 'maxPvVoltage', 'V')}
                onValidChange={(val) => onUpdateNodeData?.(node.id, { maxPvVoltage: val })}
                onEmptyChange={() => onUpdateNodeData?.(node.id, { maxPvVoltage: undefined })}
              />
              <InspectorNumberField
                id={`${node.id}-maxPvIsc`}
                label="Max. PV-Kurzschlussstrom (A)"
                help="Maximal zulässiger PV-Kurzschlussstrom am Reglereingang laut Datenblatt — der Planer prüft die Summe der parallelen String-Isc gegen diesen Wert (leer oder 0 = unbewertet)."
                min="0"
                max="1000"
                step="0.1"
                isFloat={true}
                allowEmpty
                value={node.data?.maxPvIsc ?? ''}
                placeholder="optional (z. B. 35)"
                rules={buildSchemaRules('mpptController', 'maxPvIsc', 'A')}
                onValidChange={(val) => onUpdateNodeData?.(node.id, { maxPvIsc: val })}
                onEmptyChange={() => onUpdateNodeData?.(node.id, { maxPvIsc: undefined })}
              />
              <InspectorNumberField
                id={`${node.id}-startupVoltageOffset`}
                label="Startspannungs-Offset (V)"
                help={`Mindest-Spannungsabstand der String-Vmp über der Batteriespannung zum Ladestart. Ohne Angabe gilt der Standard von ${Number(SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET)} V (z. B. Victron MPPT).`}
                min="0"
                max="100"
                step="0.1"
                isFloat={true}
                allowEmpty
                value={node.data?.startupVoltageOffset ?? ''}
                placeholder={`Standard: ${Number(SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET)} V`}
                rules={buildSchemaRules('mpptController', 'startupVoltageOffset', 'V')}
                onValidChange={(val) => onUpdateNodeData?.(node.id, { startupVoltageOffset: val })}
                onEmptyChange={() => onUpdateNodeData?.(node.id, { startupVoltageOffset: undefined })}
              />
            </>
          )}
          {node.type === 'acBatteryCharger' && (
            <AcSourceSelector
              nodeId={node.id}
              value={node.data?.acSourceId}
              nodes={nodes}
              onChange={(acSourceId) => onUpdateNodeData?.(node.id, { acSourceId })}
            />
          )}
          <InspectorNumberField
            id={`${node.id}-amps`}
            label="Ladeleistung (A)"
            min="0"
            step="0.1"
            isFloat
            value={node.data?.amps || 0}
            rules={buildSchemaRules(node.type, 'amps', 'A', { strictlyPositive: true })}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { amps: val })}
          />
          {(node.type === 'dcdcCharger' || node.type === 'acBatteryCharger') && (
            <InspectorNumberField
              id={`${node.id}-hours`}
              label={
                node.type === 'dcdcCharger' ? 'Fahrzeit / Betrieb (h/Tag)' : 'Landstrom-Ladezeit (h/Tag)'
              }
              min="0"
              max="24"
              step="0.5"
              isFloat
              allowEmpty
              value={node.data?.hours ?? ''}
              placeholder="0 (optional)"
              rules={[COMMON_RULES.hours]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { hours: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { hours: undefined })}
            />
          )}
          {node.type === 'dcdcCharger' && (
            <InspectorField
              controlId={`${node.id}-controlSignal`}
              label="Steuersignal (Motorlauferkennung)"
              help={
                typeof node.data?.dplusRequirement === 'string' && node.data.dplusRequirement.trim() !== ''
                  ? `Hersteller-Hinweis: ${node.data.dplusRequirement}`
                  : 'Bei intelligenten Euro-6-Lichtmaschinen ist D+ oder Zündplus (IGN / Klemme 15) nötig, da reine Spannungserkennung während der Rekuperation abschalten kann.'
              }
            >
              {(fieldProps) => (
                <select
                  {...fieldProps}
                  value={isDcdcControlSignal(node.data?.controlSignal) ? node.data.controlSignal : ''}
                  onChange={(event) => {
                    const next = event.target.value;
                    onUpdateNodeData?.(node.id, {
                      controlSignal: next === '' ? undefined : (next as DcdcControlSignal),
                    });
                  }}
                  className="insp-field__input min-h-11"
                >
                  <option value="">— nicht angegeben —</option>
                  {DCDC_CONTROL_SIGNAL_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              )}
            </InspectorField>
          )}
        </div>
      </InspectorSection>
      <InspectorSection title="Berechnung" defaultOpen={node.type === 'dcdcCharger'}>
        <div className="flex flex-col gap-3">
          {dcdcReadout && (
            <div className="warn-card warn-card-info flex-col gap-2.5 p-3" data-testid="dcdc-current-readout">
              <h4 className="kicker text-warn-info">Ein- &amp; Ausgangsstrom</h4>
              <div className="flex flex-col gap-2 text-sm text-ink-soft">
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span>Eingang (Starter, {dcdcReadout.vIn.toLocaleString('de-DE')} V)</span>
                    <span className="shrink-0 font-mono font-semibold text-ink">
                      {dcdcReadout.inputAmps.toLocaleString('de-DE', {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1,
                      })}{' '}
                      A
                    </span>
                  </div>
                  {dcdcReadout.inputFuseA !== null && (
                    <div className="text-ink-muted text-xs">
                      Mindest-Sicherung:{' '}
                      <span className="font-mono font-semibold text-ink">{dcdcReadout.inputFuseA} A</span>
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-0.5 border-t border-rule pt-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span>Ausgang (Aufbau, {dcdcReadout.vOut.toLocaleString('de-DE')} V)</span>
                    <span className="shrink-0 font-mono font-semibold text-ink">
                      {dcdcReadout.outputAmps.toLocaleString('de-DE', {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1,
                      })}{' '}
                      A
                    </span>
                  </div>
                  {dcdcReadout.outputFuseA !== null && (
                    <div className="text-ink-muted text-xs">
                      Mindest-Sicherung:{' '}
                      <span className="font-mono font-semibold text-ink">{dcdcReadout.outputFuseA} A</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          <InspectorNumberField
            id={`${node.id}-efficiency`}
            label="Effizienz in %"
            help={
              resolvedEfficiency.isDefault
                ? `Kein Wert hinterlegt — Standardwert (${defaultEfficiencyPercent} %) für diesen Ladertyp aktiv.`
                : `Wirkungsgrad für Strom- und Energiebilanzberechnung (Standard: ${defaultEfficiencyPercent} %).`
            }
            isFloat
            min="1"
            max="100"
            value={resolvedEfficiency.percent}
            rules={[COMMON_RULES.efficiency]}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { efficiency: val })}
          />
        </div>
      </InspectorSection>
    </>
  );
}

export function FuseInspector({
  node,
  onUpdateNodeData,
  systemVoltage,
}: {
  node: InspectorNode<'fuse'>;
  onUpdateNodeData?: InspectorUpdate;
  /** Aktive DC-Systemspannung (V) zur Kennzeichnung der Sicherungs-Spannungsfestigkeit. */
  systemVoltage?: number;
}) {
  const selectedFuseType = isFuseType(node.data?.fuseType) ? node.data.fuseType : null;
  const explicitMaxV =
    typeof node.data?.fuseMaxVoltageV === 'number' &&
    Number.isFinite(node.data.fuseMaxVoltageV) &&
    node.data.fuseMaxVoltageV > 0
      ? node.data.fuseMaxVoltageV
      : null;
  const effectiveMaxV = explicitMaxV ?? (selectedFuseType ? maxVoltageVOfFuseType(selectedFuseType) : null);
  const isUnderRated =
    selectedFuseType !== null &&
    effectiveMaxV !== null &&
    typeof systemVoltage === 'number' &&
    Number.isFinite(systemVoltage) &&
    systemVoltage > effectiveMaxV;

  return (
    <div className="flex flex-col">
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-rating`}
            label="Sicherung (A)"
            isFloat
            min="0"
            value={node.data?.rating || 0}
            rules={buildSchemaRules('fuse', 'rating', 'A', { strictlyPositive: true })}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { rating: val })}
          />
          <InspectorField
            controlId={`${node.id}-fuseType`}
            label="Sicherungs-Bauform"
            help="DC-Spannungsfestigkeit und Abschaltvermögen der Bauform nach Hersteller-Datenblatt (Standard-ATO/MIDI/MEGA/ANL bis 32 V DC; MRBF bis 58 V; Class T bis 160 V). Ohne Bauform oder Datenblattwert bleibt die Kurzschluss-Prüfung offen."
            afterHelp={
              isUnderRated && selectedFuseType && effectiveMaxV !== null && systemVoltage !== undefined ? (
                <p className="mt-1 text-xs text-destructive" role="alert">
                  {FUSE_TYPE_LABELS[selectedFuseType]} ist nur bis {effectiveMaxV} V DC zugelassen — nicht
                  geeignet für {systemVoltage.toLocaleString('de-DE', { maximumFractionDigits: 1 })} V
                  (Lichtbogengefahr). Für 48-V-Systeme MRBF (bis 58 V / 2 kA) oder Class T (bis 160 V / 20 kA)
                  wählen oder Datenblatt-Spannung eintragen.
                </p>
              ) : undefined
            }
          >
            {(fieldProps) => (
              <select
                {...fieldProps}
                value={selectedFuseType ?? ''}
                onChange={(event) => {
                  const value = event.target.value;
                  onUpdateNodeData?.(node.id, {
                    fuseType: value === '' ? undefined : (value as FuseType),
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
          <InspectorNumberField
            id={`${node.id}-i2A`}
            label="Prüfstrom I₂ (A, Datenblatt, optional)"
            help="Konventioneller Auslösestrom I₂ laut Produktdatenblatt (IEC 60364-4-43). Leer = Produktnorm der Bauform (ATO und Class T belegt)."
            isFloat
            min="0"
            allowEmpty
            value={node.data?.i2A ?? ''}
            placeholder="z. B. 160 (Datenblatt)"
            rules={buildSchemaRules('fuse', 'i2A', 'A')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { i2A: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { i2A: undefined })}
          />
          <InspectorNumberField
            id={`${node.id}-fuseBreakingCapacity`}
            label="Abschaltvermögen (A, Datenblatt, optional)"
            help="Direktangabe des Abschaltvermögens in Ampere aus dem Datenblatt — überschreibt den Tabellen-Anker der Bauform."
            isFloat
            min="0"
            allowEmpty
            value={node.data?.fuseBreakingCapacity ?? ''}
            placeholder="z. B. 10000 (10 kA)"
            rules={buildSchemaRules('fuse', 'fuseBreakingCapacity', 'A')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { fuseBreakingCapacity: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { fuseBreakingCapacity: undefined })}
          />
          <InspectorNumberField
            id={`${node.id}-fuseMaxVoltageV`}
            label="Max. DC-Spannung (V, Datenblatt, optional)"
            help="Maximale zulässige DC-Nennspannung laut Datenblatt (z. B. für Spezial-58-V-MIDI oder 70-V-MEGA) — überschreibt die 32-V-Standardgrenze der Bauform."
            isFloat
            min="0"
            allowEmpty
            value={node.data?.fuseMaxVoltageV ?? ''}
            placeholder="z. B. 58 oder 70"
            rules={buildSchemaRules('fuse', 'fuseMaxVoltageV', 'V')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { fuseMaxVoltageV: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { fuseMaxVoltageV: undefined })}
          />
        </div>
      </InspectorSection>
    </div>
  );
}

export function MainSwitchInspector({
  node,
  onUpdateNodeData,
}: {
  node: InspectorNode<'mainSwitch'>;
  onUpdateNodeData?: InspectorUpdate;
}) {
  return (
    <div className="space-y-3">
      <p className="insp-note">
        Der Batterie-Hauptschalter sitzt hinter der Hauptsicherung vor der Plus-Sammelschiene und trennt alle
        geschalteten 12-V-Verbraucher und Wechselrichter für Wartung, Not-Aus und Winterpause.
      </p>
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-rating`}
            label="Dauerstrom (A)"
            help="Zulässiger Dauerstrom des Trennschalters laut Datenblatt (z. B. 250 A oder 275 A). Muss mindestens dem nachgelagerten geschalteten Betriebsstrom entsprechen."
            isFloat
            min="1"
            value={node.data?.rating || 0}
            rules={buildSchemaRules('mainSwitch', 'rating', 'A', { strictlyPositive: true })}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { rating: val })}
          />
        </div>
      </InspectorSection>
    </div>
  );
}

export function ShuntInspector({
  node,
  onUpdateNodeData,
}: {
  node: InspectorNode<'shunt'>;
  onUpdateNodeData?: InspectorUpdate;
}) {
  return (
    <div className="space-y-3">
      <p className="insp-note">
        Der Batteriemonitor mit Shunt wird in die Minusleitung eingebaut und misst alle ein- und ausgehenden
        Ströme. Sein Nennstrom muss mindestens dem maximalen Summenstrom entsprechen.
      </p>
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-rating`}
            label="Nennstrom (A)"
            help="Zulässiger Dauerstrom des Mess-Shunts laut Datenblatt (z. B. 200 A, 500 A oder 1.000 A). Ohne Angabe bleibt die Belastungsprüfung offen."
            isFloat
            min="1"
            allowEmpty
            value={node.data?.rating ?? ''}
            placeholder="z. B. 500 (Datenblatt)"
            rules={buildSchemaRules('shunt', 'rating', 'A', { strictlyPositive: true })}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { rating: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { rating: undefined })}
          />
        </div>
      </InspectorSection>
    </div>
  );
}

export function ShorePowerInspector({
  node,
  onUpdateNodeData,
}: {
  node: InspectorNode<'shorePower'>;
  onUpdateNodeData?: InspectorUpdate;
}) {
  return (
    <div className="flex flex-col gap-2">
      <InspectorSection title="Anschluss" defaultOpen>
        <div className="flex flex-col gap-3">
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={node.data?.hasRcd || false}
              onChange={(e) => onUpdateNodeData?.(node.id, { hasRcd: e.target.checked })}
              className="rounded border-control-border text-primary focus:ring-ring"
            />
            RCD (FI-Schalter) 30mA installiert
          </label>
          {!node.data?.hasRcd && (
            <div className="warn-card warn-card-critical p-2 text-xs">
              Ein FI-Schutzschalter (max. 30mA) ist bei Landstromanschlüssen vorgeschrieben (DIN VDE
              0100-721).
            </div>
          )}
          {node.data?.hasRcd && (
            <RcdTypeSelectField
              controlId={`${node.id}-rcdType`}
              label="FI-Typ (RCD)"
              help="Fehlerstromtyp des 30-mA-RCD am Landstromanschluss (z. B. Typ A als Standard oder Typ B bei möglichen glatten Gleichfehlerströmen)."
              value={node.data?.rcdType}
              onChange={(rcdType) => onUpdateNodeData?.(node.id, { rcdType })}
            />
          )}
          {/*
            ELEC-003: `rating` ist die modellierte Absicherung des
            Landstromanschlusses (CEE 16 A / 32 A …). `sizeAcEdges` liest den
            Wert, um `fuseSize` der AC-Leitungen zu setzen — ohne dieses Feld
            war die Eigenschaft nur über Import/Altpläne erreichbar (B3).
            Optional und löschbar: leer = „Anschluss nicht deklariert", dann
            entscheidet die Leitung selbst (Normwert ≥ Astlast, ≤ Kabel-Max).
          */}
          <InspectorNumberField
            id={`${node.id}-rating`}
            label="Absicherung des Anschlusses in Ampere (optional)"
            type="number"
            value={node.data?.rating ?? ''}
            allowEmpty
            rules={buildSchemaRules('shorePower', 'rating', 'A', { strictlyPositive: true })}
            onValidChange={(value) => onUpdateNodeData?.(node.id, { rating: value })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { rating: undefined })}
          />
          <InspectorField
            controlId={`${node.id}-systemForm`}
            label="Netzform der Einspeisung"
            help="Für die Fahrzeuginstallation ist TN-S (getrennter N/PE, kein PEN) die Anforderung; ohne Angabe bleibt die PEN-Freiheit unbewertet."
          >
            {(fieldProps) => (
              <select
                {...fieldProps}
                value={node.data?.systemForm ?? ''}
                onChange={(event) => {
                  const value = event.target.value;
                  onUpdateNodeData?.(node.id, {
                    systemForm: value === '' ? undefined : (value as 'TN-S' | 'TN-C' | 'TT' | 'IT'),
                  });
                }}
                className="insp-field__input"
              >
                <option value="">— nicht angegeben —</option>
                <option value="TN-S">TN-S (ohne PEN)</option>
                <option value="TN-C">TN-C (PEN — im Fahrzeug unzulässig)</option>
                <option value="TT">TT</option>
                <option value="IT">IT</option>
              </select>
            )}
          </InspectorField>
        </div>
      </InspectorSection>
      <InspectorSection title="Berechnung">
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-acCurrentA`}
            label="Modellierter AC-Strom in Ampere (optional)"
            help="Optionaler Laststrom am Landstromanschluss in Ampere. Leer = Strom wird aus den angeschlossenen 230-V-Verbrauchern berechnet."
            isFloat
            min="0"
            max="1000"
            step="0.1"
            allowEmpty
            value={node.data?.acCurrentA ?? ''}
            placeholder="aus angeschlossenen Lasten abgeleitet"
            rules={buildSchemaRules('shorePower', 'acCurrentA', 'A')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { acCurrentA: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { acCurrentA: undefined })}
          />
          <InspectorNumberField
            id={`${node.id}-prospectiveIkA`}
            wrapperClassName="mt-2"
            label={
              <>
                Prospektiver Kurzschlussstrom I<sub>k</sub> der Einspeisung in Ampere
              </>
            }
            help={`Optional, aber der stärkste Wert, den du hier eintragen kannst: Steht der gemessene oder vom Platzbetreiber genannte Kurzschlussstrom an der Einspeisestelle fest, prüft der Planer das Abschaltvermögen (Icn) deiner AC-Schutzorgane gegen diese Zahl statt gegen eine Annahme. Bleibt das Feld leer, rechnet der Planer mit ${UPSTREAM_IMPEDANCE_ASSUMPTION_OHM} Ω vorgelagert (Campingplatz-Pitch) und weist die Reichweite dieser Annahme am Verdikt aus.`}
            isFloat
            min="1"
            step="1"
            allowEmpty
            value={node.data?.prospectiveIkA ?? ''}
            rules={buildSchemaRules('shorePower', 'prospectiveIkA', 'A', { strictlyPositive: true })}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { prospectiveIkA: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { prospectiveIkA: undefined })}
          />
        </div>
      </InspectorSection>
    </div>
  );
}

function TransferSwitchAmpsField({
  nodeId,
  nodeType,
  value,
  label,
  placeholder,
  help,
  onUpdateNodeData,
}: {
  nodeId: string;
  nodeType: 'inverter' | 'transferSwitch' | 'powerstation';
  value: number | undefined;
  label: string;
  placeholder: string;
  help?: string;
  onUpdateNodeData?: InspectorUpdate;
}) {
  return (
    <InspectorNumberField
      id={`${nodeId}-transferSwitchAmps`}
      label={label}
      help={help}
      isFloat
      min="0"
      max="1000"
      allowEmpty
      value={value ?? ''}
      placeholder={placeholder}
      rules={buildSchemaRules(nodeType, 'transferSwitchAmps', 'A')}
      onValidChange={(val) => onUpdateNodeData?.(nodeId, { transferSwitchAmps: val })}
      onEmptyChange={() => onUpdateNodeData?.(nodeId, { transferSwitchAmps: undefined })}
    />
  );
}

export function InverterInspector({
  node,
  onUpdateNodeData,
  nodes,
}: {
  node: InspectorNode<'inverter'>;
  onUpdateNodeData?: InspectorUpdate;
  nodes?: PlannerFlowNode[];
}) {
  const consumerNodes = React.useMemo(() => {
    return nodes?.filter((n) => n.type === 'consumer230v') || [];
  }, [nodes]);

  const sysVoltage = React.useMemo(() => getSystemVoltage(nodes ?? []), [nodes]);
  const resolvedEfficiency = resolveConverterEfficiency('inverter', node.data?.efficiency);
  const resolvedChargerEfficiency = resolveConverterEfficiency(
    'inverterCharger',
    node.data?.chargerEfficiency
  );

  // AUD-005: dieselbe Auswahl, die Karten-Badge und Dashboard-Überlastwarnung
  // auswerten — hier nur angezeigt, nicht in die Kabelauslegung gerechnet.
  const concurrentSizing = React.useMemo(() => {
    const selected = new Set(node.data?.concurrentDevices ?? []);
    const selectedLoads = consumerNodes
      .filter((consumer) => selected.has(consumer.id))
      .map((consumer) => ({
        watts: Math.max(0, Number(consumer.data?.watts) || 0),
        loadCategory: isInverterLoadCategory(consumer.data?.loadCategory)
          ? consumer.data.loadCategory
          : undefined,
        surgeMultiplier:
          typeof consumer.data?.surgeMultiplier === 'number' ? consumer.data.surgeMultiplier : undefined,
      }));
    return sizeInverter({
      loads: selectedLoads,
      systemVoltageV: sysVoltage > 0 ? sysVoltage : 12,
      efficiency: resolvedEfficiency.fraction,
    });
  }, [consumerNodes, node.data?.concurrentDevices, sysVoltage, resolvedEfficiency.fraction]);

  const selectedWatts = concurrentSizing.continuousWatts;
  const peakSurgeWatts = concurrentSizing.peakSurgeWatts;
  const continuousPower = Number(node.data?.continuousPower ?? 0) || 0;
  const surgePower =
    typeof node.data?.surgePower === 'number' &&
    Number.isFinite(node.data.surgePower) &&
    node.data.surgePower > 0
      ? node.data.surgePower
      : undefined;
  const surgeExceeded = surgePower !== undefined && peakSurgeWatts > surgePower + 1e-9;

  const currentPowerW = Number(node.data?.continuousPower ?? node.data?.watts ?? 0) || 0;
  const floorVoltage = Math.max(1, sysVoltage * VDE_DISCHARGE_VOLTAGE_FACTOR);
  const dcInputAmps = calculateInverterDcInputCurrent(currentPowerW, floorVoltage, node.data?.efficiency);

  // M7: Automatische Leistungsbezeichnung („500W Inverter“ → „2000W Inverter“)
  // mitschreiben, ohne individuelle Nutzernamen („MultiPlus Sitzbank“) zu überschreiben.
  const handlePowerChange = React.useCallback(
    (val: number) => {
      const patch: NodeDataPatch = { continuousPower: val, watts: val };
      const currentLabel = typeof node.data?.label === 'string' ? node.data.label.trim() : '';
      const autoLabelMatch = currentLabel.match(/^(\d+(?:[.,]\d+)?)\s*W\s+(Inverter|Wechselrichter)$/i);
      if (autoLabelMatch?.[2]) {
        patch.label = `${Math.round(val)}W ${autoLabelMatch[2]}`;
      }
      onUpdateNodeData?.(node.id, patch);
    },
    [node.data, node.id, onUpdateNodeData]
  );

  const configuredNominalVoltage =
    typeof node.data?.nominalVoltage === 'number' &&
    Number.isFinite(node.data.nominalVoltage) &&
    node.data.nominalVoltage > 0
      ? node.data.nominalVoltage
      : typeof node.data?.systemVoltageV === 'number' &&
          Number.isFinite(node.data.systemVoltageV) &&
          node.data.systemVoltageV > 0
        ? node.data.systemVoltageV
        : '';

  const singleConductorLimit = getSingleConductorModelLimit();

  return (
    <>
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-continuousPower`}
            label="Dauerleistung (W)"
            isFloat
            min="0"
            value={node.data?.continuousPower || 0}
            rules={buildSchemaRules('inverter', 'continuousPower', 'W', { strictlyPositive: true })}
            onValidChange={handlePowerChange}
            footer={
              <>
                {dcInputAmps > 0 && (
                  <span className="insp-field__mono">
                    DC-Eingangsstrom ≈ {dcInputAmps.toFixed(1).replace('.', ',')} A (bei{' '}
                    {sysVoltage.toFixed(1).replace(/\.0$/, '').replace('.', ',')} V Systemspannung)
                  </span>
                )}
                {/* M19 (Layout-Runde 27.10.2026): `.warn-card` ist eine Flex-Zeile
                    — jeder direkte Textknoten wird darin zum eigenen Flex-Item,
                    und der Hinweis zerfiel in zwei Spalten. Ein einziges `p` hält
                    den Absatz zusammen. */}
                {dcInputAmps > singleConductorLimit.deratedAmpacityA && (
                  <div className="warn-card warn-card-warning mt-2 p-2 text-xs leading-relaxed">
                    <p>
                      <strong>
                        Modellgrenze Einzelader (max. {singleConductorLimit.maxCrossSectionMm2} mm² /{' '}
                        {formatFixedComma(singleConductorLimit.deratedAmpacityA, 1)} A,{' '}
                        {singleConductorLimit.maxStandardFuseA} A Sicherung):
                      </strong>{' '}
                      Bei {dcInputAmps.toFixed(0)} A DC-Strom reicht eine einzelne Leitung bis{' '}
                      {singleConductorLimit.maxCrossSectionMm2} mm² im Planermodell nicht aus. Lösung in der
                      Praxis: Aufbaubank auf <strong>24 V / 48 V</strong> auslegen (halbiert bzw. viertelt den
                      Strom), nach Herstellervorgabe <strong>parallele Zuleitungen</strong> gleicher Länge
                      führen oder Dauerleistung reduzieren.
                    </p>
                  </div>
                )}
              </>
            }
          />
          <InspectorNumberField
            id={`${node.id}-nominalVoltage`}
            label="Nennspannung (V)"
            help="Nennspannung für die Bordnetzebenen-Prüfung (12 V, 24 V oder 48 V)."
            min="0"
            step="0.1"
            isFloat={true}
            allowEmpty
            value={configuredNominalVoltage}
            placeholder="optional (z. B. 12, 24 oder 48)"
            rules={buildSchemaRules('inverter', 'nominalVoltage', 'V')}
            onValidChange={(val) => {
              const nextVoltage = val > 0 ? val : undefined;
              onUpdateNodeData?.(node.id, {
                nominalVoltage: nextVoltage,
                systemVoltageV: nextVoltage,
              });
            }}
            onEmptyChange={() =>
              onUpdateNodeData?.(node.id, {
                nominalVoltage: undefined,
                systemVoltageV: undefined,
              })
            }
          />
          <InspectorNumberField
            id={`${node.id}-efficiency`}
            label="Effizienz DC→AC (%)"
            help={
              resolvedEfficiency.isDefault
                ? `Kein Wert hinterlegt — konservativer Standardwert (${DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter} %) aktiv.`
                : `Wechselrichter-Wirkungsgrad für DC-Eingangsstrom und 230-V-Energiebilanz (Standard: ${DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter} %).`
            }
            isFloat
            min="1"
            max="100"
            value={resolvedEfficiency.percent}
            rules={[COMMON_RULES.efficiency]}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { efficiency: val })}
          />
          <InspectorNumberField
            id={`${node.id}-surgePower`}
            label="Spitzenleistung (W)"
            isFloat
            min="0"
            allowEmpty
            value={node.data?.surgePower ?? ''}
            placeholder="optional (Anlaufleistung)"
            rules={buildSchemaRules('inverter', 'surgePower', 'W')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { surgePower: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { surgePower: undefined })}
          />
          <InspectorNumberField
            id={`${node.id}-idleWatts`}
            label="Eigenverbrauch im Betrieb (W)"
            isFloat
            min="0"
            max="1000"
            value={node.data?.idleWatts || 0}
            rules={buildSchemaRules('inverter', 'idleWatts', 'W')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { idleWatts: val })}
          />
          <InspectorNumberField
            id={`${node.id}-hours`}
            label="Einschaltdauer (h/Tag, optional)"
            help="Steuert den täglichen Standby-Eigenverbrauch in der Energiebilanz. Leer = höchste Laufzeit der 230-V-Verbraucher (sonst 24 h)."
            isFloat
            min="0"
            max="24"
            allowEmpty
            value={node.data?.hours ?? ''}
            placeholder="Standard: aktive 230-V-Zeit bzw. 24 h"
            rules={[COMMON_RULES.hours]}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { hours: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { hours: undefined })}
          />
          <InspectorField
            controlId={`${node.id}-neutralEarthBond`}
            label="N-PE-Erdungsschlüssel im Inselbetrieb (Datenblatt)"
            help="Bei ≥ 2 Verbrauchern am Wechselrichter erforderlich, um den Fehlerschutz (FI-Auslösung im Inselbetrieb) nachzuweisen."
          >
            {(fieldProps) => (
              <select
                {...fieldProps}
                value={
                  node.data?.neutralEarthBond === 'always' ||
                  node.data?.neutralEarthBond === 'dynamic' ||
                  node.data?.neutralEarthBond === 'never'
                    ? node.data.neutralEarthBond
                    : ''
                }
                onChange={(event) => {
                  const value = event.target.value;
                  onUpdateNodeData?.(node.id, {
                    neutralEarthBond: value === '' ? undefined : (value as 'always' | 'dynamic' | 'never'),
                  });
                }}
                className="insp-field__input min-h-11"
              >
                <option value="">— nicht angegeben —</option>
                <option value="always">always (feste N-PE-Brücke im Gerät)</option>
                <option value="dynamic">dynamic (Erdungsrelais im Inselbetrieb)</option>
                <option value="never">never (kein N-PE-Bezug / potenzialfrei)</option>
              </select>
            )}
          </InspectorField>
          <AcSourceSelector
            nodeId={node.id}
            value={node.data?.acSourceId}
            nodes={nodes}
            onChange={(acSourceId) => onUpdateNodeData?.(node.id, { acSourceId })}
            label="Speisende 230-V-Quelle (Landstrom-Eingang)"
            helpText="Ordnet den AC-Eingang dieses Wechselrichters bei mehreren 230-V-Quellen eindeutig einer Einspeisung zu."
          />
          {/* AUDIT AC-001: FI-Schutz am AC-Ausgangskreis pflegbar (30 mA Typ A),
          sonst war die neue Live-Regel „Inverter-Kreis ohne RCD“ nicht behebbar. */}
          <div className="mt-4 flex flex-col gap-2">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={node.data?.hasRcd || false}
                onChange={(e) => onUpdateNodeData?.(node.id, { hasRcd: e.target.checked })}
                className="rounded border-control-border text-primary focus:ring-ring"
              />
              FI/LS (RCBO) im AC-Ausgang installiert
            </label>
            {!node.data?.hasRcd && (
              <div className="warn-card warn-card-critical p-2 text-xs">
                Speist der Wechselrichter 230-V-Geräte, muss der Ausgangskreis einen FI-Schutzschalter (max.
                30 mA, Typ A) haben — sonst droht Stromschlaggefahr auch ohne Landstrom.
              </div>
            )}
            {node.data?.hasRcd && (
              <div className="mt-2 flex flex-col gap-2 rounded border border-border p-3">
                <RcdTypeSelectField
                  controlId={`${node.id}-rcdType`}
                  label="FI-Typ des integrierten FI/LS"
                  help="Typ B ist für Halbleiterquellen belegt. Typ A/F gilt nur mit Herstellernachweis; Typ AC ist unzureichend."
                  value={node.data?.rcdType}
                  onChange={(rcdType) => onUpdateNodeData?.(node.id, { rcdType })}
                />
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={node.data?.rcdProofNoSmoothDc === true}
                    onChange={(event) =>
                      onUpdateNodeData?.(node.id, { rcdProofNoSmoothDc: event.target.checked })
                    }
                    className="rounded border-control-border text-primary focus:ring-ring"
                  />
                  Herstellernachweis: keine glatten Gleichfehlerströme
                </label>
              </div>
            )}
          </div>
        </div>
      </InspectorSection>
      <InspectorSection title="Kombi: Ladegerät & Netzvorrang">
        <div className="flex flex-col gap-3">
          <InspectorField
            controlId={`${node.id}-hasTransferSwitch`}
            layout="checkbox"
            label="Integrierte Netzvorrangschaltung (ATS)"
            help="Schaltet 230-V-Verbraucher am Ausgang automatisch zwischen Landstrom-Eingang und Wechselrichter um."
          >
            {(fieldProps) => (
              <input
                {...fieldProps}
                type="checkbox"
                checked={node.data?.hasTransferSwitch === true}
                onChange={(e) => onUpdateNodeData?.(node.id, { hasTransferSwitch: e.target.checked })}
                className="rounded border-control-border text-primary focus:ring-ring"
              />
            )}
          </InspectorField>
          <InspectorNumberField
            id={`${node.id}-chargerAmps`}
            label="Integrierter Ladestrom (A)"
            help="Zählt in der Ladezeit-Berechnung und bei der DC-Kabeldimensionierung mit."
            isFloat
            min="0"
            max="1000"
            allowEmpty
            value={node.data?.chargerAmps ?? ''}
            placeholder="optional (z. B. 70)"
            rules={buildSchemaRules('inverter', 'chargerAmps', 'A')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { chargerAmps: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { chargerAmps: undefined })}
          />
          <InspectorNumberField
            id={`${node.id}-shoreHours`}
            label="Landstrom-Ladezeit (h/Tag)"
            help="Tägliche Ladezeit am Landstrom für die Energiebilanz."
            min="0"
            max="24"
            step="0.5"
            isFloat
            allowEmpty
            value={node.data?.shoreHours ?? ''}
            placeholder="0 (optional)"
            rules={[COMMON_RULES.hours]}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { shoreHours: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { shoreHours: undefined })}
          />
          <InspectorNumberField
            id={`${node.id}-chargerEfficiency`}
            label="Lade-Wirkungsgrad (%)"
            help={`Wirkungsgrad des integrierten Ladegeräts für die AC-Eingangsstromberechnung (leer = Standardwert ${DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverterCharger} % wie beim AC-Ladegerät).`}
            isFloat
            min="1"
            max="100"
            allowEmpty
            value={resolvedChargerEfficiency.isDefault ? '' : resolvedChargerEfficiency.percent}
            placeholder={`optional (Standard: ${DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverterCharger} %)`}
            rules={[COMMON_RULES.efficiency]}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { chargerEfficiency: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { chargerEfficiency: undefined })}
          />
          <TransferSwitchAmpsField
            nodeId={node.id}
            nodeType="inverter"
            value={node.data?.transferSwitchAmps}
            label="Transferschalter-Nennstrom (A)"
            placeholder="optional (z. B. 16 oder 32)"
            onUpdateNodeData={onUpdateNodeData}
          />
          <InspectorNumberField
            id={`${node.id}-acInputLimitAmps`}
            label="AC-Eingangslimit (A)"
            help="Maximaler Landstrom-Eingangsstrom (z. B. PowerControl-Limit für Campingplatz-Absicherung)."
            isFloat
            min="0"
            max="1000"
            allowEmpty
            value={node.data?.acInputLimitAmps ?? ''}
            placeholder="optional (z. B. 16)"
            rules={buildSchemaRules('inverter', 'acInputLimitAmps', 'A')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { acInputLimitAmps: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { acInputLimitAmps: undefined })}
          />
        </div>
      </InspectorSection>
      <InspectorSection title="Berechnung">
        <div className="flex flex-col gap-3">
          <div className="mt-4 flex flex-col">
            {/* Gruppenüberschrift, kein Steuerelement-Label (a11y: label bräuchte ein Control) */}
            <span className="insp-field__label">Gleichzeitige Nutzung (Überlast-Prüfung)</span>
            {/* AUD-005: Die Auswahl steuerte nur die Überlast-Warnung, während
                das Strommodell (getCableCurrents → buildAcIslandWatts) die
                VOLLE Insel-Summe ansetzt. Karte und Kabel erzählten dadurch
                zwei Geschichten. Die Auslegung bleibt bewusst konservativ —
                die Oberfläche sagt jetzt ehrlich, was die Auswahl bewirkt. */}
            <p className="insp-field__help" data-standalone-note="true">
              Diese Auswahl prüft nur, ob der Wechselrichter die gleichzeitig laufenden Geräte dauerhaft
              liefern kann. Kabelquerschnitt und Schutzorgane werden unabhängig davon für{' '}
              <strong className="font-medium text-foreground">alle angeschlossenen 230-V-Verbraucher</strong>{' '}
              dieser Insel ausgelegt — das ist die sichere Seite und lässt sich nicht wegkonfigurieren.
            </p>
            {selectedWatts > 0 && (
              <>
                <p
                  className="insp-field__help"
                  data-testid="inverter-concurrent-watts"
                  data-standalone-note="true"
                >
                  Ausgewählt: <strong className="font-medium text-foreground">{selectedWatts} W</strong>
                  {continuousPower > 0 && <> von dauerhaft {continuousPower} W</>}
                </p>
                <p
                  className="insp-field__help"
                  data-testid="inverter-concurrent-surge"
                  data-standalone-note="true"
                >
                  Anlaufspitze:{' '}
                  <strong
                    className={surgeExceeded ? 'font-medium text-signal' : 'font-medium text-foreground'}
                  >
                    {Math.round(peakSurgeWatts)} W
                  </strong>
                  {surgePower !== undefined ? (
                    <> von {Math.round(surgePower)} W Spitzenleistung</>
                  ) : (
                    <> (Spitzenleistung nicht angegeben — ungeprüft)</>
                  )}
                </p>
                {surgeExceeded && surgePower !== undefined && (
                  <div className="warn-card warn-card-warning mt-1 p-2 text-xs leading-relaxed">
                    <p>
                      Die Anlaufspitze ({Math.round(peakSurgeWatts)} W) überschreitet die Spitzenleistung des
                      Wechselrichters ({Math.round(surgePower)} W).
                    </p>
                  </div>
                )}
              </>
            )}
            <div className="flex max-h-32 flex-col gap-1 overflow-y-auto rounded border border-rule p-1">
              {consumerNodes.map((consumer) => {
                const isChecked = (node.data?.concurrentDevices || []).includes(consumer.id);
                const multiplier = effectiveSurgeMultiplier({
                  loadCategory: isInverterLoadCategory(consumer.data?.loadCategory)
                    ? consumer.data.loadCategory
                    : undefined,
                  surgeMultiplier:
                    typeof consumer.data?.surgeMultiplier === 'number'
                      ? consumer.data.surgeMultiplier
                      : undefined,
                });
                return (
                  <label
                    key={consumer.id}
                    className="flex cursor-pointer items-center gap-2 rounded p-1 text-sm text-foreground hover:bg-paper"
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={(e) => {
                        const curr = node.data?.concurrentDevices || [];
                        const next = e.target.checked
                          ? [...curr, consumer.id]
                          : curr.filter((id: string) => id !== consumer.id);
                        onUpdateNodeData?.(node.id, { concurrentDevices: next });
                      }}
                      className="rounded border-control-border text-primary focus:ring-ring"
                    />
                    <span className="flex-1 truncate">
                      {consumer.data?.label || '230V Verbraucher'} ({consumer.data?.watts || 0}W
                      {multiplier > 1 ? ` · ${multiplier.toString().replace('.', ',')}×` : ''})
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      </InspectorSection>
    </>
  );
}

export function TransferSwitchInspector({
  node,
  onUpdateNodeData,
}: {
  node: InspectorNode<'transferSwitch'>;
  onUpdateNodeData?: InspectorUpdate;
}) {
  return (
    <InspectorSection title="Elektrisch" defaultOpen>
      <div className="flex flex-col gap-3">
        <TransferSwitchAmpsField
          nodeId={node.id}
          nodeType="transferSwitch"
          value={node.data?.transferSwitchAmps}
          label="Nennstrom / Belastbarkeit (A)"
          placeholder="z. B. 16 oder 32"
          help="Maximaler Schalt- und Dauerstrom der Netzvorrangschaltung (typisch 16 A oder 32 A)."
          onUpdateNodeData={onUpdateNodeData}
        />
        <InspectorField
          controlId={`${node.id}-interlocked`}
          layout="checkbox"
          label="Gegeneinander verriegelte Umschaltung (Interlock)"
          help="Verhindert die gleichzeitige Paralleleinspeisung von Landstrom und Wechselrichter. Ohne Verriegelung meldet der Planer einen Quellenkonflikt."
        >
          {(fieldProps) => (
            <input
              {...fieldProps}
              type="checkbox"
              checked={node.data?.interlocked !== false}
              onChange={(e) => onUpdateNodeData?.(node.id, { interlocked: e.target.checked })}
              className="rounded border-control-border text-primary focus:ring-ring"
            />
          )}
        </InspectorField>
      </div>
    </InspectorSection>
  );
}

const SURGE_MULTIPLIER_RULE: ValidationRule = {
  validate: (v: number) => v >= INVERTER_SURGE_MULTIPLIER_MIN && v <= INVERTER_SURGE_MULTIPLIER_MAX,
  message: `Anlauffaktor muss zwischen ${INVERTER_SURGE_MULTIPLIER_MIN} und ${INVERTER_SURGE_MULTIPLIER_MAX} liegen.`,
};

export function Consumer230VInspector({
  node,
  onUpdateNodeData,
  nodes,
}: {
  node: InspectorNode<'consumer230v'>;
  onUpdateNodeData?: InspectorUpdate;
  nodes?: PlannerFlowNode[];
}) {
  const activeCategory: InverterLoadCategory | '' = isInverterLoadCategory(node.data?.loadCategory)
    ? node.data.loadCategory
    : '';
  const categoryMultiplier =
    activeCategory !== ''
      ? LOAD_CATEGORY_SURGE_MULTIPLIERS[activeCategory]
      : LOAD_CATEGORY_SURGE_MULTIPLIERS.resistive;

  return (
    <>
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-watts230`}
            label="Leistung 230V (W)"
            isFloat
            min="0"
            value={node.data?.watts || 0}
            rules={buildSchemaRules('consumer230v', 'watts', 'W', { strictlyPositive: true })}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { watts: val })}
          />
          <InspectorNumberField
            id={`${node.id}-hours230`}
            label="Nutzung (h/Tag)"
            min="0"
            max="24"
            isFloat={true}
            value={node.data?.hours || 0}
            rules={[COMMON_RULES.hours]}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { hours: val })}
          />
          <InspectorField
            controlId={`${node.id}-loadCategory`}
            label="Lastkategorie (Anlaufstrom)"
            help="Bestimmt den Anlaufstrom-Faktor für die Wechselrichter-Spitzenleistung (Kabel und Sicherung bleiben beim Dauerstrom)."
          >
            {(fieldProps) => (
              <select
                {...fieldProps}
                value={activeCategory}
                onChange={(event) => {
                  const value = event.target.value;
                  onUpdateNodeData?.(node.id, {
                    loadCategory: value === '' ? undefined : (value as InverterLoadCategory),
                  });
                }}
                className="insp-field__input"
              >
                <option value="">— Standard (1×, ohmsch) —</option>
                {INVERTER_LOAD_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {LOAD_CATEGORY_LABELS[category]}
                  </option>
                ))}
              </select>
            )}
          </InspectorField>
          <InspectorNumberField
            id={`${node.id}-surgeMultiplier`}
            label="Anlauffaktor-Überschreibung (optional)"
            isFloat
            min={String(INVERTER_SURGE_MULTIPLIER_MIN)}
            max={String(INVERTER_SURGE_MULTIPLIER_MAX)}
            step="0.25"
            allowEmpty
            value={node.data?.surgeMultiplier ?? ''}
            placeholder={`Standard: ${categoryMultiplier.toString().replace('.', ',')}×`}
            rules={[SURGE_MULTIPLIER_RULE]}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { surgeMultiplier: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { surgeMultiplier: undefined })}
          />
          <LoadClassSelector
            nodeId={node.id}
            value={node.data?.loadClass}
            onChange={(loadClass) => onUpdateNodeData?.(node.id, { loadClass })}
          />
          <AcSourceSelector
            nodeId={node.id}
            value={node.data?.acSourceId}
            nodes={nodes}
            onChange={(acSourceId) => onUpdateNodeData?.(node.id, { acSourceId })}
          />
        </div>
      </InspectorSection>
      <InspectorSection title="230 V · Modellgrenzen">
        <p className="insp-field__help" data-testid="inspector-230v-scope-note" data-standalone-note="true">
          Der Plan bildet 230 V einleiterig ab. L/N/PE als getrennte Leiter im Graphen, die Netzform, FI/LS
          als reale Schaltgeräte, die Umschaltung Landstrom/Wechselrichter, der Rückspeiseschutz und der
          PE-Anschluss zur Karosserie sind nicht modelliert. Der Prüfbericht weist sie im Abschnitt zu den
          230-V-Modellgrenzen einzeln als „nicht überprüfbar“ aus. {QUALIFIED_PERSONNEL_NOTICE}
        </p>
      </InspectorSection>
    </>
  );
}

/**
 * Anzeige des Temperaturkoeffizienten in %/K (AUDIT S1).
 *
 * Gespeichert wird der Bruch 1/K (`lib/solar.ts` rechnet damit); das
 * Datenblatt und dieses Feld sprechen %/K. Die Normalisierungsfunktion der
 * Domäne kennt beide Schreibweisen — auch die Altpläne, in denen der
 * Prozentwert direkt im Feld stand.
 */
function solarTempCoefficientPercentOf(raw: unknown): number {
  return solarTempCoefficientPerKelvin(raw) * 100;
}

/**
 * Gültiger Bereich in %/K. Vorher galt hier `COMMON_RULES.positive`, das den
 * laut Beschriftung „negativen" Wert pauschal ablehnte — ein Feld, dessen
 * eigener Label-Wert seine Validierung nicht besteht. Der Betrag ist die
 * physikalisch relevante Größe: c-Si liegt bei 0,20…0,50 %/K, alles darüber ist ein
 * Tippfehler (z. B. 35 statt 0,35) und würde die Kalt-Voc um Faktor 100
 * aufblasen.
 */
const TEMP_COEFF_PERCENT_RULE: ValidationRule = {
  validate: (v: number) => Math.abs(v) > 0 && Math.abs(v) <= 1,
  message: 'Temp.-Koeffizient muss zwischen −1 und 0 %/K liegen (c-Si typisch −0,25 bis −0,35).',
};

function SolarCalculationSection({
  nodeId,
  nodeType,
  idPrefix = '',
  isc,
  voc,
  tempCoefficient,
  onUpdateNodeData,
}: {
  nodeId: string;
  nodeType: 'solar' | 'roofSolar';
  idPrefix?: string;
  isc: number | undefined;
  voc: number | undefined;
  tempCoefficient: unknown;
  onUpdateNodeData?: InspectorUpdate;
}) {
  return (
    <InspectorSection title="Berechnung">
      <div className="flex flex-col gap-3">
        <InspectorNumberField
          id={`${nodeId}-${idPrefix}isc`}
          label="Kurzschlussstrom Isc (A)"
          help="Fehlt der Wert, schätzt der Planer Isc = 1,25 × Imp (konservativ) und sichert die Zuleitung nach der 1,56 × Isc-Regel ab."
          min="0"
          step="0.1"
          isFloat={true}
          allowEmpty
          value={isc ?? ''}
          placeholder="optional (geschätzt: 1,25 × Imp)"
          rules={buildSchemaRules(nodeType, 'isc', 'A')}
          onValidChange={(val) => onUpdateNodeData?.(nodeId, { isc: val })}
          onEmptyChange={() => onUpdateNodeData?.(nodeId, { isc: undefined })}
        />
        <InspectorNumberField
          id={`${nodeId}-${idPrefix}voc`}
          label="Leerlaufspannung Voc, STC (V)"
          min="0"
          step="0.1"
          isFloat={true}
          allowEmpty
          value={voc ?? ''}
          placeholder="optional (Datenblatt)"
          rules={buildSchemaRules(nodeType, 'voc', 'V')}
          onValidChange={(val) => onUpdateNodeData?.(nodeId, { voc: val })}
          onEmptyChange={() => onUpdateNodeData?.(nodeId, { voc: undefined })}
        />
        {/* AUDIT S1: Beschriftung und gespeicherter Wert müssen dieselbe
            Einheit haben. Angezeigt wird %/K (Datenblatt-Schreibweise),
            gespeichert der Bruch 1/K (Modell-Schreibweise) — Umrechnung an
            genau dieser Grenze. `solarTempCoefficientPerKelvin` normalisiert
            auch Altpläne, die den Prozentwert gespeichert hatten. */}
        <InspectorNumberField
          id={`${nodeId}-${idPrefix}tempCoefficient`}
          label="Temp.-Koeffizient Voc (%/K)"
          help="Typisch c-Si: −0,25 bis −0,35 %/K. Der Planer rechnet Voc kalt bei −20 °C hoch und prüft es gegen das Regler-Fenster (falls dort ein Maximalwert steht)."
          step="0.01"
          isFloat={true}
          value={solarTempCoefficientPercentOf(tempCoefficient)}
          rules={[TEMP_COEFF_PERCENT_RULE]}
          onValidChange={(val) => onUpdateNodeData?.(nodeId, { tempCoefficient: -Math.abs(val) / 100 })}
        />
      </div>
    </InspectorSection>
  );
}

function RoofDimensionsSection({
  nodeId,
  nodeType,
  idSuffix = '',
  width,
  height,
  onUpdateNodeData,
}: {
  nodeId: string;
  nodeType: 'roofWindow' | 'roofSolar';
  idSuffix?: string;
  width: number | undefined;
  height: number | undefined;
  onUpdateNodeData?: InspectorUpdate;
}) {
  return (
    <InspectorSection title="Allgemein" defaultOpen>
      <div className="flex flex-col gap-3">
        <InspectorNumberField
          id={`${nodeId}-width${idSuffix}`}
          label="Breite (cm)"
          min="1"
          value={width || 0}
          rules={buildSchemaRules(nodeType, 'width', 'cm', { strictlyPositive: true })}
          onValidChange={(val) => onUpdateNodeData?.(nodeId, { width: val })}
        />
        <InspectorNumberField
          id={`${nodeId}-height${idSuffix}`}
          label="Länge (cm)"
          min="1"
          value={height || 0}
          rules={buildSchemaRules(nodeType, 'height', 'cm', { strictlyPositive: true })}
          onValidChange={(val) => onUpdateNodeData?.(nodeId, { height: val })}
        />
      </div>
    </InspectorSection>
  );
}

export function SolarInspector({
  node,
  onUpdateNodeData,
}: {
  node: InspectorNode<'solar'>;
  onUpdateNodeData?: InspectorUpdate;
}) {
  return (
    <>
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-wattsSolar`}
            label="Leistung (W)"
            isFloat
            min="0"
            value={node.data?.watts || 0}
            rules={buildSchemaRules('solar', 'watts', 'W', { strictlyPositive: true })}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { watts: val })}
          />
          <InspectorNumberField
            id={`${node.id}-voltage`}
            label="Arbeitsspannung (V)"
            min="0"
            step="0.1"
            isFloat={true}
            value={node.data?.vmp ?? node.data?.voltage ?? 0}
            rules={buildSchemaRules('solar', 'vmp', 'V', { strictlyPositive: true })}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { vmp: val, voltage: undefined })}
          />
          <InspectorNumberField
            id={`${node.id}-ampsSolar`}
            label="Strom (A)"
            min="0"
            step="0.1"
            isFloat={true}
            value={node.data?.amps || 0}
            rules={buildSchemaRules('solar', 'amps', 'A', { strictlyPositive: true })}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { amps: val })}
          />
          {/* ELE-007: Datenblattwerte für Isc/Voc — ohne sie schätzt/kappt der Planer
          konservativ bzw. fordert den Wert für die Voc-Fensterprüfung an. */}
        </div>
      </InspectorSection>
      <SolarCalculationSection
        nodeId={node.id}
        nodeType="solar"
        isc={node.data?.isc}
        voc={node.data?.voc}
        tempCoefficient={node.data?.tempCoefficient}
        onUpdateNodeData={onUpdateNodeData}
      />
    </>
  );
}

export function RoofWindowInspector({
  node,
  onUpdateNodeData,
}: {
  node: InspectorNode<'roofWindow'>;
  onUpdateNodeData?: InspectorUpdate;
}) {
  return (
    <RoofDimensionsSection
      nodeId={node.id}
      nodeType="roofWindow"
      width={node.data?.width}
      height={node.data?.height}
      onUpdateNodeData={onUpdateNodeData}
    />
  );
}

export function RoofSolarInspector({
  node,
  onUpdateNodeData,
}: {
  node: InspectorNode<'roofSolar'>;
  onUpdateNodeData?: InspectorUpdate;
}) {
  return (
    <>
      <RoofDimensionsSection
        nodeId={node.id}
        nodeType="roofSolar"
        idSuffix="2"
        width={node.data?.width}
        height={node.data?.height}
        onUpdateNodeData={onUpdateNodeData}
      />
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-wattsRoof`}
            label="Leistung (Wp)"
            isFloat
            min="0"
            value={node.data?.watts || 0}
            rules={buildSchemaRules('roofSolar', 'watts', 'Wp', { strictlyPositive: true })}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { watts: val })}
          />
          <InspectorNumberField
            id={`${node.id}-roof-vmp`}
            label="Arbeitsspannung Vmp (V)"
            min="0"
            step="0.1"
            isFloat={true}
            allowEmpty
            value={node.data?.vmp ?? ''}
            rules={buildSchemaRules('roofSolar', 'vmp', 'V', { strictlyPositive: true })}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { vmp: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { vmp: undefined })}
          />
        </div>
      </InspectorSection>
      <SolarCalculationSection
        nodeId={node.id}
        nodeType="roofSolar"
        idPrefix="roof-"
        isc={node.data?.isc}
        voc={node.data?.voc}
        tempCoefficient={node.data?.tempCoefficient}
        onUpdateNodeData={onUpdateNodeData}
      />
    </>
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
                            className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] leading-none ${badge.toneClass}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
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
            <div className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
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

const EBL_TRENNRELAIS_OPTIONS: ReadonlyArray<{
  value: ElectroblockTrennrelaisMode;
  label: string;
}> = [
  { value: 'active', label: 'Aktiv (Serienzustand)' },
  { value: 'disabled', label: 'Deaktiviert (z. B. Sicherung / Brücke entfernt)' },
  { value: 'booster-loop', label: 'Umgehung / Bypass (Booster direkt Starter → Aufbau)' },
];

const EBL_SHUNT_ROUTING_OPTIONS: ReadonlyArray<{
  value: ElectroblockShuntRouting;
  label: string;
}> = [
  { value: 'external', label: 'Externer SmartShunt (Alle Minus-Rückleiter zentral)' },
  { value: 'internal', label: 'Interner EBL-Shunt (Masse über EBL)' },
];

export function ElectroblockInspector({
  node,
  onUpdateNodeData,
  nodes,
}: {
  node: InspectorNode<'electroblock'>;
  onUpdateNodeData?: InspectorUpdate;
  nodes?: PlannerFlowNode[];
}) {
  const hasInternalTrennrelais =
    node.data?.hasInternalTrennrelais ?? ELECTROBLOCK_DEFAULTS.hasInternalTrennrelais;
  const trennrelaisMode: ElectroblockTrennrelaisMode =
    normalizeElectroblockTrennrelaisMode(node.data?.trennrelaisMode) ??
    (node.data?.trennrelaisDisabled === true ? 'disabled' : 'active');
  const hasInternalShunt = node.data?.hasInternalShunt ?? ELECTROBLOCK_DEFAULTS.hasInternalShunt;
  const shuntRouting: ElectroblockShuntRouting =
    normalizeElectroblockShuntRouting(node.data?.shuntRouting) ?? 'external';
  const efficiency = node.data?.efficiency ?? ELECTROBLOCK_DEFAULTS.efficiency;

  return (
    <>
      <InspectorSection title="Elektroblock (EBL)">
        <div className="flex flex-col gap-3">
          {node.data?.eblModel && (
            <div className="rounded border border-rule bg-paper/60 px-2.5 py-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">Modellkennung:</span> {node.data.eblModel}
            </div>
          )}

          <InspectorNumberField
            isFloat
            id={`${node.id}-amps`}
            label="Interner 230-V-Lader (A)"
            help="Typisch 16–20 A bei serienmäßigen Wohnmobil-EBLs (z. B. Schaudt LAS 1218)."
            min="1"
            max="80"
            value={node.data?.amps ?? ELECTROBLOCK_DEFAULTS.amps}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { amps: val })}
            rules={[COMMON_RULES.strictlyPositive, { validate: (v) => v <= 80, message: 'Max. 80 A' }]}
          />

          <InspectorNumberField
            isFloat
            id={`${node.id}-efficiency`}
            label="Wirkungsgrad (%)"
            help="Typischer Wirkungsgrad für IUoU-Kennlinie bei 230 V Netzbetrieb."
            min="50"
            max="100"
            value={efficiency}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { efficiency: val })}
            rules={[
              { validate: (v) => v >= 50, message: 'Min. 50 %' },
              { validate: (v) => v <= 100, message: 'Max. 100 %' },
            ]}
          />

          <div className="flex flex-col gap-3 rounded-lg border border-rule bg-paper/40 p-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={hasInternalTrennrelais}
                onChange={(e) => onUpdateNodeData?.(node.id, { hasInternalTrennrelais: e.target.checked })}
                className="rounded border-control-border text-primary focus:ring-ring"
              />
              <span>EBL besitzt internes Trennrelais</span>
            </label>

            <InspectorField
              controlId={`${node.id}-trennrelaisMode`}
              label="Internes Trennrelais"
              help="Bei Nachrüstung eines DC-DC-Ladeboosters muss das interne Trennrelais deaktiviert oder per Bypass umgangen werden, um Rückspeiseschleifen zu verhindern."
            >
              {(fieldProps) => (
                <select
                  {...fieldProps}
                  value={trennrelaisMode}
                  disabled={!hasInternalTrennrelais}
                  onChange={(e) => {
                    const next = e.target.value as ElectroblockTrennrelaisMode;
                    onUpdateNodeData?.(node.id, {
                      trennrelaisMode: next,
                      trennrelaisDisabled: next === 'disabled' || next === 'booster-loop',
                    });
                  }}
                  className="insp-field__input min-h-11 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {EBL_TRENNRELAIS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}
            </InspectorField>
          </div>

          <div className="flex flex-col gap-3 rounded-lg border border-rule bg-paper/40 p-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={hasInternalShunt}
                onChange={(e) => onUpdateNodeData?.(node.id, { hasInternalShunt: e.target.checked })}
                className="rounded border-control-border text-primary focus:ring-ring"
              />
              <span>EBL besitzt internen Mess-Shunt</span>
            </label>

            <InspectorField
              controlId={`${node.id}-shuntRouting`}
              label="Minus- / Shunt-Führung"
              help="Bei externem SmartShunt gehören alle Minus-Rückleiter auf die Lastseite des externen Shunts, damit kein Strom am Mess-Shunt vorbeifließt."
            >
              {(fieldProps) => (
                <select
                  {...fieldProps}
                  value={shuntRouting}
                  disabled={!hasInternalShunt}
                  onChange={(e) =>
                    onUpdateNodeData?.(node.id, {
                      shuntRouting: e.target.value as ElectroblockShuntRouting,
                    })
                  }
                  className="insp-field__input min-h-11 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {EBL_SHUNT_ROUTING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}
            </InspectorField>
          </div>
        </div>
      </InspectorSection>

      <InspectorSection title="230-V-Landstrom & Hinweis">
        <div className="flex flex-col gap-3">
          <AcSourceSelector
            nodeId={node.id}
            value={node.data?.acSourceId}
            nodes={nodes}
            onChange={(next) => onUpdateNodeData?.(node.id, { acSourceId: next })}
            label="Speisende 230-V-Quelle (EBL-Lader)"
          />
          <InspectorNumberField
            id={`${node.id}-shoreHours`}
            label="Landstrom-Ladezeit (h/Tag)"
            help="Tägliche Ladezeit am Landstrom für die Energiebilanz."
            min="0"
            max="24"
            step="0.5"
            isFloat
            allowEmpty
            value={node.data?.shoreHours ?? ''}
            placeholder="0 (optional)"
            rules={[COMMON_RULES.hours]}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { shoreHours: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { shoreHours: undefined })}
          />
          <p className="rounded border border-rule bg-paper/60 p-2.5 text-xs leading-relaxed text-muted-foreground">
            Hinweis: Dieser Plan bildet die elektrische Systemtopologie ab. Physische Steckverbinder,
            Klemmenbelegungen und Brücken (z. B. Trennrelais-Deaktivierung) richten sich verbindlich nach dem
            jeweiligen Herstellerhandbuch des Elektroblocks.
          </p>
        </div>
      </InspectorSection>
    </>
  );
}

const POWERSTATION_BOND_OPTIONS: ReadonlyArray<{
  value: '' | 'never' | 'always' | 'dynamic';
  label: string;
}> = [
  { value: '', label: 'Unbekannt / nicht angegeben' },
  { value: 'never', label: 'IT-Netz (isoliert, kein N-PE-Bond)' },
  { value: 'dynamic', label: 'Umschaltrelais (TN im Inselbetrieb)' },
  { value: 'always', label: 'Feste N-PE-Brücke (TN-Netz)' },
];

export function PowerstationInspector({
  node,
  onUpdateNodeData,
  nodes,
  edges,
}: {
  node: InspectorNode<'powerstation'>;
  onUpdateNodeData?: InspectorUpdate;
  nodes?: PlannerFlowNode[];
  edges?: Edge[];
}) {
  const data = node.data ?? {};
  const capacityWh = data.capacityWh;
  const chemistry = data.chemistry ?? 'LiFePO4';
  const maxPvVoltage = data.maxPvVoltage;
  const maxPvIsc = data.maxPvIsc;
  const maxDcInAmps = data.maxDcInAmps;
  const maxDcOutAmps = data.maxDcOutAmps;
  const continuousPower = data.continuousPower ?? data.watts;
  const surgePower = data.surgePower;
  const idleWatts = data.idleWatts;
  const efficiency = data.efficiency ?? DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter;
  const resolvedChargerEfficiency = resolveConverterEfficiency('inverterCharger', data.chargerEfficiency);
  const neutralEarthBond = data.neutralEarthBond ?? '';
  const hasRcd = data.hasRcd === true;
  const hasTransferSwitch = data.hasTransferSwitch === true;

  const nominalVoltage =
    typeof data.nominalVoltage === 'number' && Number.isFinite(data.nominalVoltage) && data.nominalVoltage > 0
      ? data.nominalVoltage
      : null;
  const dcOutVoltageClass = nominalVoltage !== null ? normalizeDisplayVoltage(nominalVoltage) : null;
  const dcOutLoadLabel = dcOutVoltageClass !== null ? `${dcOutVoltageClass}-V-Last` : 'DC-Last';
  const maxDcOutFieldLabel =
    dcOutVoltageClass !== null ? `Max. ${dcOutVoltageClass}-V-Ausgang (A)` : 'Max. DC-Ausgang (A)';
  const maxDcOutFieldHelp = `Dauerstrom-Limit des ${
    dcOutVoltageClass !== null ? `${dcOutVoltageClass}-V-DC-Ausgangs` : 'DC-Ausgangs'
  } (z. B. 10 A KFZ-Buchse oder 30 A Anderson). Leer = unbewertet.`;

  const consumerNodes = React.useMemo(() => {
    return nodes?.filter((n) => n.type === 'consumer230v') || [];
  }, [nodes]);
  const sysVoltage = React.useMemo(() => getSystemVoltage(nodes ?? []), [nodes]);
  const inverterVoltageV = nominalVoltage ?? (sysVoltage > 0 ? sysVoltage : 12);
  const resolvedEfficiency = resolveConverterEfficiency('inverter', data.efficiency);
  const concurrentSizing = React.useMemo(() => {
    const selected = new Set(data.concurrentDevices ?? []);
    const selectedLoads = consumerNodes
      .filter((consumer) => selected.has(consumer.id))
      .map((consumer) => ({
        watts: Math.max(0, Number(consumer.data?.watts) || 0),
        loadCategory: isInverterLoadCategory(consumer.data?.loadCategory)
          ? consumer.data.loadCategory
          : undefined,
        surgeMultiplier:
          typeof consumer.data?.surgeMultiplier === 'number' ? consumer.data.surgeMultiplier : undefined,
      }));
    return sizeInverter({
      loads: selectedLoads,
      systemVoltageV: inverterVoltageV,
      efficiency: resolvedEfficiency.fraction,
    });
  }, [consumerNodes, data.concurrentDevices, inverterVoltageV, resolvedEfficiency.fraction]);

  const selectedWatts = concurrentSizing.continuousWatts;
  const peakSurgeWatts = concurrentSizing.peakSurgeWatts;
  const validSurgePower =
    typeof surgePower === 'number' && Number.isFinite(surgePower) && surgePower > 0 ? surgePower : undefined;
  const surgeExceeded = validSurgePower !== undefined && peakSurgeWatts > validSurgePower + 1e-9;

  // Live-Status für Netzform, Kalt-Voc und 12-V-Ausgangslast
  const solarTopology = nodes && edges ? solarArrayTopologyOf(nodes, edges as Edge<CableEdgeData>[]) : null;
  const pvSummary = solarTopology?.byMpptId.get(node.id);
  const coldVoc = pvSummary && pvSummary.strings.length > 0 ? pvSummary.maxColdVoc : null;
  const coldVocOver =
    coldVoc !== null && typeof maxPvVoltage === 'number' && maxPvVoltage > 0 && coldVoc > maxPvVoltage;

  let dcOutLoadA: number | null = null;
  let dcOutUndetermined = false;
  if (nodes && edges) {
    const dcOutEdges = edges.filter(
      (edge) =>
        edge.source === node.id && (edge.sourceHandle === 'dc_out_plus' || edge.sourceHandle === 'plus')
    );
    if (dcOutEdges.length > 0) {
      const currentModel = getCableCurrents(nodes, edges as Edge<CableEdgeData>[]);
      let sum = 0;
      let complete = true;
      for (const edge of dcOutEdges) {
        const current = currentModel.byEdgeId.get(edge.id)?.operatingCurrent ?? null;
        if (current === null) {
          complete = false;
          break;
        }
        sum += current;
      }
      if (complete) {
        dcOutLoadA = sum;
      } else {
        dcOutUndetermined = true;
      }
    }
  }
  const dcOutOver =
    dcOutLoadA !== null &&
    typeof maxDcOutAmps === 'number' &&
    maxDcOutAmps > 0 &&
    dcOutLoadA > maxDcOutAmps + 1e-9;

  const netzformLabel =
    neutralEarthBond === 'never'
      ? 'IT-Netz (kein PE)'
      : neutralEarthBond === 'dynamic'
        ? 'TN-Inselrelais'
        : neutralEarthBond === 'always'
          ? 'TN-Netz (feste Brücke)'
          : 'Unbewertet (Angabe fehlt)';

  return (
    <>
      <InspectorSection title="Live-Status" defaultOpen>
        <div
          className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/30 p-2.5 text-xs"
          data-testid="powerstation-live-status"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Netzform</span>
            <span
              className={`font-mono font-medium ${neutralEarthBond === '' ? 'text-warn-warning' : 'text-foreground'}`}
            >
              {netzformLabel}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Kalt-Voc ({SOLAR_DESIGN_MIN_TEMPERATURE_C} °C)</span>
            <span
              className={`font-mono font-medium tabular-nums ${
                coldVocOver
                  ? 'text-destructive'
                  : typeof maxPvVoltage !== 'number' || maxPvVoltage <= 0
                    ? 'text-warn-warning'
                    : 'text-foreground'
              }`}
            >
              {typeof maxPvVoltage !== 'number' || maxPvVoltage <= 0
                ? 'Limit fehlt'
                : coldVoc !== null
                  ? `${formatFixedComma(coldVoc, 1)} V / ${maxPvVoltage} V`
                  : `Kein PV / max. ${maxPvVoltage} V`}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{dcOutLoadLabel}</span>
            <span
              className={`font-mono font-medium tabular-nums ${
                dcOutOver
                  ? 'text-destructive'
                  : typeof maxDcOutAmps !== 'number' || maxDcOutAmps <= 0 || dcOutUndetermined
                    ? 'text-warn-warning'
                    : 'text-foreground'
              }`}
            >
              {typeof maxDcOutAmps !== 'number' || maxDcOutAmps <= 0
                ? 'Limit fehlt'
                : dcOutUndetermined
                  ? `Unbestimmt / ${maxDcOutAmps} A`
                  : dcOutLoadA !== null
                    ? `${formatFixedComma(dcOutLoadA, 1)} A / ${maxDcOutAmps} A`
                    : `0,0 A / ${maxDcOutAmps} A`}
            </span>
          </div>
        </div>
      </InspectorSection>

      <InspectorSection title="Speicher & Chemie">
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-capacityWh`}
            label="Kapazität (Wh)"
            help="Nenn-Energieinhalt laut Datenblatt (z. B. 1024 Wh oder 2048 Wh)."
            min="50"
            max="50000"
            isFloat
            value={capacityWh ?? ''}
            placeholder="z. B. 2048"
            onValidChange={(val) => onUpdateNodeData?.(node.id, { capacityWh: val })}
            rules={[COMMON_RULES.strictlyPositive]}
          />

          <InspectorField controlId={`${node.id}-chemistry`} label="Zellchemie">
            {(fieldProps) => (
              <select
                {...fieldProps}
                value={chemistry}
                onChange={(e) => onUpdateNodeData?.(node.id, { chemistry: e.target.value })}
                className="insp-field__input min-h-11"
              >
                {BATTERY_CHEMISTRIES.map((chem) => (
                  <option key={chem} value={chem}>
                    {chem}
                  </option>
                ))}
              </select>
            )}
          </InspectorField>

          <InspectorNumberField
            id={`${node.id}-nominalVoltage`}
            label="Nennspannung (V)"
            help="Interne bzw. geregelte DC-Ausgangs-Nennspannung (z. B. 12,8 V, 25,6 V oder 51,2 V)."
            min="0"
            step="0.1"
            isFloat
            allowEmpty
            value={data.nominalVoltage ?? ''}
            placeholder="z. B. 12,8"
            rules={buildSchemaRules('powerstation', 'nominalVoltage', 'V')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { nominalVoltage: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { nominalVoltage: undefined })}
          />
        </div>
      </InspectorSection>

      <InspectorSection title="PV- & DC-Grenzen" defaultOpen>
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-maxPvVoltage`}
            label="Max. PV-Spannung (V)"
            help={`Leerlaufspannungs-Limit des internen Solar-MPPT (bei ${SOLAR_DESIGN_MIN_TEMPERATURE_C} °C geprüft). Leer = unbewertet.`}
            min="10"
            isFloat
            allowEmpty
            value={maxPvVoltage ?? ''}
            placeholder="z. B. 60"
            onValidChange={(val) => onUpdateNodeData?.(node.id, { maxPvVoltage: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { maxPvVoltage: undefined })}
            rules={buildSchemaRules('powerstation', 'maxPvVoltage', 'V', { strictlyPositive: true })}
          />

          <InspectorNumberField
            id={`${node.id}-maxPvIsc`}
            label="Max. PV-Kurzschlussstrom Isc (A)"
            help="Maximal zulässiger PV-Eingangsstrom laut Datenblatt."
            min="1"
            max="100"
            isFloat
            allowEmpty
            value={maxPvIsc ?? ''}
            placeholder="z. B. 15"
            onValidChange={(val) => onUpdateNodeData?.(node.id, { maxPvIsc: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { maxPvIsc: undefined })}
            rules={[COMMON_RULES.strictlyPositive]}
          />

          <InspectorNumberField
            id={`${node.id}-maxDcInAmps`}
            label="Max. DC-Ladeeingang (A)"
            help="Maximaler Ladestrom über DC-In / Alternator Charger."
            min="1"
            max="150"
            isFloat
            allowEmpty
            value={maxDcInAmps ?? ''}
            placeholder="z. B. 60"
            onValidChange={(val) => onUpdateNodeData?.(node.id, { maxDcInAmps: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { maxDcInAmps: undefined })}
            rules={[COMMON_RULES.strictlyPositive]}
          />

          <InspectorNumberField
            id={`${node.id}-maxDcOutAmps`}
            label={maxDcOutFieldLabel}
            help={maxDcOutFieldHelp}
            min="1"
            max="100"
            isFloat
            allowEmpty
            value={maxDcOutAmps ?? ''}
            placeholder="z. B. 30"
            onValidChange={(val) => onUpdateNodeData?.(node.id, { maxDcOutAmps: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { maxDcOutAmps: undefined })}
            rules={[COMMON_RULES.strictlyPositive]}
          />
        </div>
      </InspectorSection>

      <InspectorSection title="230-V-Wechselrichter & Netzform">
        <div className="flex flex-col gap-3">
          <InspectorNumberField
            id={`${node.id}-continuousPower`}
            label="230-V-Dauerleistung (W)"
            min="100"
            max="10000"
            isFloat
            value={continuousPower ?? ''}
            placeholder="z. B. 2400"
            onValidChange={(val) => onUpdateNodeData?.(node.id, { continuousPower: val })}
            rules={[COMMON_RULES.strictlyPositive]}
          />

          <InspectorNumberField
            id={`${node.id}-surgePower`}
            label="Spitzenleistung (W)"
            min="100"
            max="20000"
            isFloat
            allowEmpty
            value={surgePower ?? ''}
            placeholder="z. B. 4800"
            onValidChange={(val) => onUpdateNodeData?.(node.id, { surgePower: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { surgePower: undefined })}
            rules={[COMMON_RULES.strictlyPositive]}
          />

          <InspectorNumberField
            id={`${node.id}-idleWatts`}
            label="Eigenverbrauch AC aktiv (W)"
            help="Leerlauf-Eigenverbrauch bei eingeschaltetem 230-V-Wechselrichter (fließt in die Energiebilanz ein)."
            min="0"
            max="200"
            isFloat
            allowEmpty
            value={idleWatts ?? ''}
            placeholder="z. B. 25"
            onValidChange={(val) => onUpdateNodeData?.(node.id, { idleWatts: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { idleWatts: undefined })}
            rules={[COMMON_RULES.positive]}
          />

          <InspectorNumberField
            id={`${node.id}-efficiency`}
            label="Wechselrichter-Wirkungsgrad (%)"
            min="50"
            max="100"
            isFloat
            value={efficiency}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { efficiency: val })}
            rules={[
              { validate: (v) => v >= 50, message: 'Min. 50 %' },
              { validate: (v) => v <= 100, message: 'Max. 100 %' },
            ]}
          />

          <InspectorField
            controlId={`${node.id}-neutralEarthBond`}
            label="Netzform / N-PE-Verbindung"
            help="Tragbare Powerstations arbeiten im Inselbetrieb typischerweise als isoliertes IT-Netz (kein N-PE-Bond). Bei mehreren 230-V-Verbrauchern ist der Fehlerschutz nach VDE 0100-410 erforderlich."
          >
            {(fieldProps) => (
              <select
                {...fieldProps}
                value={neutralEarthBond}
                onChange={(e) => {
                  const val = e.target.value;
                  onUpdateNodeData?.(node.id, {
                    neutralEarthBond: val === '' ? undefined : (val as 'never' | 'always' | 'dynamic'),
                  });
                }}
                className="insp-field__input min-h-11"
              >
                {POWERSTATION_BOND_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}
          </InspectorField>

          <AcSourceSelector
            nodeId={node.id}
            value={data.acSourceId}
            nodes={nodes}
            onChange={(acSourceId) => onUpdateNodeData?.(node.id, { acSourceId })}
            label="Speisende 230-V-Quelle"
            helpText="Ordnet den AC-Eingang dieser Powerstation bei mehreren 230-V-Quellen eindeutig einer Einspeisung zu."
          />

          <InspectorNumberField
            id={`${node.id}-hours`}
            label="AC-Betriebszeit (h/Tag)"
            help="Steuert den täglichen Standby-Eigenverbrauch des aktiven 230-V-Wechselrichters in der Energiebilanz."
            min="0"
            max="24"
            step="0.5"
            isFloat
            allowEmpty
            value={data.hours ?? ''}
            placeholder="Standard: aktive 230-V-Zeit"
            rules={[COMMON_RULES.hours]}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { hours: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { hours: undefined })}
          />

          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
            <input
              type="checkbox"
              checked={hasRcd}
              onChange={(e) => onUpdateNodeData?.(node.id, { hasRcd: e.target.checked })}
              className="rounded border-control-border text-primary focus:ring-ring"
            />
            <span>Integrierter FI-Schutzschalter (RCD)</span>
          </label>

          {hasRcd && (
            <div className="mt-1 flex flex-col gap-2 rounded border border-border p-3">
              <RcdTypeSelectField
                controlId={`${node.id}-rcdType`}
                label="FI-Typ des integrierten FI/LS"
                help="Typ B ist für Halbleiterquellen belegt. Typ A/F gilt nur mit Herstellernachweis; Typ AC ist unzureichend."
                value={data.rcdType}
                onChange={(rcdType) => onUpdateNodeData?.(node.id, { rcdType })}
              />
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={data.rcdProofNoSmoothDc === true}
                  onChange={(event) =>
                    onUpdateNodeData?.(node.id, { rcdProofNoSmoothDc: event.target.checked })
                  }
                  className="rounded border-control-border text-primary focus:ring-ring"
                />
                <span>Herstellernachweis: keine glatten Gleichfehlerströme</span>
              </label>
            </div>
          )}
        </div>
      </InspectorSection>

      <InspectorSection title="Ladegerät & AC-Bypass">
        <div className="flex flex-col gap-3">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
            <input
              type="checkbox"
              checked={hasTransferSwitch}
              onChange={(e) => onUpdateNodeData?.(node.id, { hasTransferSwitch: e.target.checked })}
              className="rounded border-control-border text-primary focus:ring-ring"
            />
            <span>Integrierter AC-Bypass / USV-Durchleitung</span>
          </label>

          <TransferSwitchAmpsField
            nodeId={node.id}
            nodeType="powerstation"
            value={data.transferSwitchAmps}
            label="Transferschalter-Nennstrom (A)"
            placeholder="optional (z. B. 10 oder 16)"
            help="Maximal zulässiger Durchleitungsstrom des integrierten AC-Bypass / USV-Umschalters."
            onUpdateNodeData={onUpdateNodeData}
          />

          <InspectorNumberField
            id={`${node.id}-acInputLimitAmps`}
            label="AC-Eingangslimit (A)"
            help="Maximaler 230-V-Landstrom-Eingangsstrom der Powerstation (z. B. 10 A oder 16 A)."
            isFloat
            min="0"
            max="1000"
            allowEmpty
            value={data.acInputLimitAmps ?? ''}
            placeholder="optional (z. B. 10)"
            rules={buildSchemaRules('powerstation', 'acInputLimitAmps', 'A')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { acInputLimitAmps: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { acInputLimitAmps: undefined })}
          />

          <InspectorNumberField
            id={`${node.id}-chargerAmps`}
            label="Integrierter Ladestrom (A)"
            help="Interner AC-Ladestrom auf Batteriespannung (zählt in Energiebilanz und AC-Eingangsstrom mit)."
            isFloat
            min="0"
            max="1000"
            allowEmpty
            value={data.chargerAmps ?? ''}
            placeholder="optional (z. B. 100)"
            rules={buildSchemaRules('powerstation', 'chargerAmps', 'A')}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { chargerAmps: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { chargerAmps: undefined })}
          />

          <InspectorNumberField
            id={`${node.id}-chargerEfficiency`}
            label="Lade-Wirkungsgrad (%)"
            help={`Wirkungsgrad des integrierten AC-Ladegeräts für die AC-Eingangsstromberechnung (leer = Standardwert ${DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverterCharger} %).`}
            isFloat
            min="1"
            max="100"
            allowEmpty
            value={resolvedChargerEfficiency.isDefault ? '' : resolvedChargerEfficiency.percent}
            placeholder={`optional (Standard: ${DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverterCharger} %)`}
            rules={[COMMON_RULES.efficiency]}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { chargerEfficiency: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { chargerEfficiency: undefined })}
          />

          <InspectorNumberField
            id={`${node.id}-shoreHours`}
            label="Landstrom-Ladezeit (h/Tag)"
            help="Tägliche Ladezeit am 230-V-Landstrom für die Energiebilanz."
            min="0"
            max="24"
            step="0.5"
            isFloat
            allowEmpty
            value={data.shoreHours ?? ''}
            placeholder="0 (optional)"
            rules={[COMMON_RULES.hours]}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { shoreHours: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { shoreHours: undefined })}
          />

          <p className="rounded border border-border bg-muted/30 p-2.5 text-xs leading-relaxed text-muted-foreground">
            {QUALIFIED_PERSONNEL_NOTICE}
          </p>
        </div>
      </InspectorSection>

      <InspectorSection title="Berechnung">
        <div className="flex flex-col gap-3">
          <div className="mt-2 flex flex-col">
            <span className="insp-field__label">Gleichzeitige Nutzung (Überlast-Prüfung)</span>
            <p className="insp-field__help" data-standalone-note="true">
              Diese Auswahl prüft, ob die Powerstation die gleichzeitig laufenden 230-V-Geräte dauerhaft und
              beim Einschalten (Spitzenleistung) liefern kann. Kabelquerschnitt und Schutzorgane werden
              unabhängig davon für{' '}
              <strong className="font-medium text-foreground">alle angeschlossenen 230-V-Verbraucher</strong>{' '}
              ausgelegt.
            </p>
            {selectedWatts > 0 && (
              <>
                <p
                  className="insp-field__help"
                  data-testid="powerstation-concurrent-watts"
                  data-standalone-note="true"
                >
                  Ausgewählt: <strong className="font-medium text-foreground">{selectedWatts} W</strong>
                  {typeof continuousPower === 'number' && continuousPower > 0 && (
                    <> von dauerhaft {continuousPower} W</>
                  )}
                </p>
                <p
                  className="insp-field__help"
                  data-testid="powerstation-concurrent-surge"
                  data-standalone-note="true"
                >
                  Anlaufspitze:{' '}
                  <strong
                    className={surgeExceeded ? 'font-medium text-signal' : 'font-medium text-foreground'}
                  >
                    {Math.round(peakSurgeWatts)} W
                  </strong>
                  {validSurgePower !== undefined ? (
                    <> von {Math.round(validSurgePower)} W Spitzenleistung</>
                  ) : (
                    <> (Spitzenleistung nicht angegeben — ungeprüft)</>
                  )}
                </p>
                {surgeExceeded && validSurgePower !== undefined && (
                  <div className="warn-card warn-card-warning mt-1 p-2 text-xs leading-relaxed">
                    <p>
                      Die Anlaufspitze ({Math.round(peakSurgeWatts)} W) überschreitet die Spitzenleistung der
                      Powerstation ({Math.round(validSurgePower)} W).
                    </p>
                  </div>
                )}
              </>
            )}
            <div className="flex max-h-32 flex-col gap-1 overflow-y-auto rounded border border-rule p-1">
              {consumerNodes.map((consumer) => {
                const isChecked = (data.concurrentDevices || []).includes(consumer.id);
                const multiplier = effectiveSurgeMultiplier({
                  loadCategory: isInverterLoadCategory(consumer.data?.loadCategory)
                    ? consumer.data.loadCategory
                    : undefined,
                  surgeMultiplier:
                    typeof consumer.data?.surgeMultiplier === 'number'
                      ? consumer.data.surgeMultiplier
                      : undefined,
                });
                return (
                  <label
                    key={consumer.id}
                    className="flex cursor-pointer items-center gap-2 rounded p-1 text-sm text-foreground hover:bg-paper"
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={(e) => {
                        const curr = data.concurrentDevices || [];
                        const next = e.target.checked
                          ? [...curr, consumer.id]
                          : curr.filter((id: string) => id !== consumer.id);
                        onUpdateNodeData?.(node.id, { concurrentDevices: next });
                      }}
                      className="rounded border-control-border text-primary focus:ring-ring"
                    />
                    <span className="flex-1 truncate">
                      {consumer.data?.label || '230V Verbraucher'} ({consumer.data?.watts || 0}W
                      {multiplier > 1 ? ` · ${multiplier.toString().replace('.', ',')}×` : ''})
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      </InspectorSection>
    </>
  );
}
