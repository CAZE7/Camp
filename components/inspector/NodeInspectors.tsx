import React, { useState } from 'react';
import { type Edge } from '@xyflow/react';
import { AlertTriangle, History } from 'lucide-react';
import { allowedPoleForNode, handlePolarity } from '../../lib/domain/connectionPolicy';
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
import { getEdgeDomain, groupFactor } from '../../lib/electrical';
import { formatFixedComma } from '../nodes/formatNumber';
import { getDisplaySystemVoltage } from '../planner/utils/systemVoltageLabel';
import { type CableEdgeData } from '../edges/CableEdge';
import { ValidatingInput, COMMON_RULES, type ValidationRule } from '../ui/ValidatingInput';
import { InspectorSection } from './InspectorSection';
import { BatteryBankSection } from './BatteryBankSection'; // AUD-001: Bank-Erklärung
import {
  calculateBoosterInputCurrent,
  DEFAULT_VEHICLE_BASE_LOAD_AMPS,
  isDcdcControlSignal,
  recommendMinimumFuseAmps,
  resolveDcdcSideVoltages,
  type DcdcControlSignal,
} from '../../lib/alternator';
import { SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET, solarTempCoefficientPerKelvin } from '../../lib/solar'; // AUDIT S1: %/K ↔ 1/K
import { UPSTREAM_IMPEDANCE_ASSUMPTION_OHM } from '../../lib/acProtection'; // AUDIT N1: I_k der Einspeisung
import { QUALIFIED_PERSONNEL_NOTICE } from '../../lib/verify/acScope'; // NET-003: Modellgrenzen
import { BATTERY_CHEMISTRIES } from '../../lib/nodeSchema';
import { normalizeBatteryChemistry, PEUKERT_EXPONENT } from '../../lib/peukert';
import {
  FUSE_BREAKING_CAPACITY_A,
  FUSE_TYPE_LABELS,
  FUSE_TYPES,
  isFuseType,
  type FuseType,
} from '../../lib/shortCircuit';
import type { LoadClass } from '../../lib/verify/types';
import {
  getSystemVoltage,
  isStarterBatteryLabel,
  VDE_CONDUIT_INNER_DIAMETERS,
  VDE_DISCHARGE_VOLTAGE_FACTOR,
  VDE_INVERTER_EFFICIENCY,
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
    <div className="flex flex-col">
      <label className="insp-field__label" htmlFor={`${nodeId}-loadClass`}>
        Lastklasse (Spannungsfall-Budget)
      </label>
      <select
        id={`${nodeId}-loadClass`}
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
      <p className="insp-field__help">
        Bestimmt das zulässige Spannungsfall-Budget in der Prüfung (1 % für Lade-, Mess- und
        Sicherheitslasten, 3 % für Standardverbraucher).
      </p>
    </div>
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
          (n.type === 'shorePower' || n.type === 'inverter' || n.type === 'transferSwitch') && n.id !== nodeId
      ),
    [nodes, nodeId]
  );
  const currentValue = typeof value === 'string' ? value.trim() : '';
  const hasUnknownReference = currentValue !== '' && !acSources.some((source) => source.id === currentValue);

  return (
    <div className="flex flex-col">
      <label className="insp-field__label" htmlFor={`${nodeId}-acSourceId`}>
        {label}
      </label>
      <select
        id={`${nodeId}-acSourceId`}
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
      <p className="insp-field__help">{helpText}</p>
    </div>
  );
}

const SHORE_AC_CURRENT_MAX_RULE: ValidationRule = {
  validate: (v: number) => v <= 1_000,
  message: 'AC-Strom darf höchstens 1.000 A betragen.',
};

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

export function ComponentInfoInspector({ node, onUpdateNodeData, edges }: BaseNodeInspectorProps) {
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
          Die Sammelschiene verteilt Plus oder Minus auf mehrere Leitungen. Ihr Nennstrom muss mindestens dem
          maximalen Gesamtstrom entsprechen.
        </p>
        <InspectorSection title="Elektrisch" defaultOpen>
          <div className="flex flex-col gap-3">
            <div>
              <label htmlFor={`${node.id}-rating`} className="insp-field__label">
                Maximaler Strom in Ampere
              </label>
              <ValidatingInput
                isFloat
                id={`${node.id}-rating`}
                min="1"
                value={busbar.data?.rating || 250}
                rules={[COMMON_RULES.strictlyPositive]}
                onValidChange={(value) => onUpdateNodeData?.(node.id, { rating: value })}
                className="insp-field__input min-h-11"
              />
            </div>
            <div className="flex flex-col">
              <label htmlFor={`${node.id}-role`} className="insp-field__label">
                Polarität / Rolle
              </label>
              <select
                id={`${node.id}-role`}
                value={
                  busbar.data?.role === 'positive' || busbar.data?.role === 'negative' ? busbar.data.role : ''
                }
                onChange={(event) => {
                  const value = event.target.value;
                  const nextRole = value === '' ? undefined : (value as 'positive' | 'negative');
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
              </select>
              <p className="insp-field__help">
                Legt fest, ob die Sammelschiene den Plus- oder Minus-Verteiler im DC-Kreis führt. Beim Wechsel
                werden nicht passende Leitungen getrennt.
              </p>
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
            </div>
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

export function ShuntInspector({
  node,
  onUpdateNodeData,
}: {
  node: InspectorNode<'shunt'>;
  onUpdateNodeData?: InspectorUpdate;
}) {
  return (
    <div className="space-y-3">
      <p className="insp-note">{COMPONENT_HELP.shunt}</p>
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col">
            <label htmlFor={`${node.id}-rating`} className="insp-field__label">
              Maximaler Dauerstrom (A)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-rating`}
              min="1"
              max="5000"
              allowEmpty
              value={node.data?.rating ?? ''}
              placeholder="z. B. 300 oder 500"
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(value) => onUpdateNodeData?.(node.id, { rating: value })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { rating: undefined })}
              className="insp-field__input min-h-11"
            />
            <p className="insp-field__help">
              Zulässiger Dauerstrom laut Datenblatt (z. B. SmartShunt 300 A / 500 A). Bei hinterlegtem Wert
              prüft die Engine die Strombelastbarkeit des Shunts (AMP-010).
            </p>
          </div>
        </div>
      </InspectorSection>
    </div>
  );
}

export function FusedBusbarInspector({
  node,
  onUpdateNodeData,
}: {
  node: InspectorNode<'fusedBusbar'>;
  onUpdateNodeData?: InspectorUpdate;
}) {
  const handleSlotPatch = (
    slot: FusedBusbarSlotNumber,
    field: 'Rating' | 'FuseType' | 'Label',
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
          <div className="flex flex-col">
            <label htmlFor={`${node.id}-rating`} className="insp-field__label">
              Sammelschienen-Dauerstrom (A)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-rating`}
              min="1"
              max="5000"
              value={node.data?.rating ?? 1000}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(value) => onUpdateNodeData?.(node.id, { rating: value })}
              className="insp-field__input min-h-11"
            />
            <p className="insp-field__help">
              Maximaler Gesamtstrom der internen Kupferschienen (z. B. 1000 A beim Lynx Distributor, 200 A
              beim SafetyHub 150). Wird durch AMP-011 geprüft.
            </p>
          </div>
        </div>
      </InspectorSection>

      <InspectorSection title="Abgangssicherungen (F1–F4)" defaultOpen>
        <div className="flex flex-col gap-3">
          {FUSED_BUSBAR_SLOTS.map((slotNum) => {
            const slot = readFusedBusbarSlot(node.data as Record<string, unknown> | undefined, slotNum);
            return (
              <div
                key={slotNum}
                data-testid={`inspector-fused-slot-${slotNum}`}
                className="flex flex-col gap-2 rounded border border-border bg-muted/30 p-2.5"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                  <span className="font-mono">Abgang F{slotNum}</span>
                  <span className="font-mono text-muted-foreground">
                    {slot.rating ?? '—'} A · {slot.fuseType ?? '—'}
                  </span>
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
                  <div className="flex flex-col">
                    <label htmlFor={`${node.id}-slot${slotNum}Rating`} className="insp-field__label">
                      Sicherung (A)
                    </label>
                    <ValidatingInput
                      isFloat
                      id={`${node.id}-slot${slotNum}Rating`}
                      min="1"
                      max="1000"
                      value={slot.rating ?? ''}
                      rules={[COMMON_RULES.strictlyPositive]}
                      onValidChange={(value) => handleSlotPatch(slotNum, 'Rating', value)}
                      className="insp-field__input min-h-10"
                    />
                  </div>
                  <div className="flex flex-col">
                    <label htmlFor={`${node.id}-slot${slotNum}FuseType`} className="insp-field__label">
                      Bauform
                    </label>
                    <select
                      id={`${node.id}-slot${slotNum}FuseType`}
                      value={slot.fuseType ?? 'mega'}
                      onChange={(event) => {
                        const next = event.target.value;
                        if (isFuseType(next)) {
                          handleSlotPatch(slotNum, 'FuseType', next);
                        }
                      }}
                      className="insp-field__input min-h-10"
                    >
                      {FUSE_TYPES.map((ft) => (
                        <option key={ft} value={ft}>
                          {FUSE_TYPE_LABELS[ft]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </InspectorSection>
    </div>
  );
}

const PEUKERT_EXPONENT_RULE: ValidationRule = {
  validate: (v: number) => v >= 1 && v <= 2,
  message: 'Peukert-Exponent muss zwischen 1 und 2 liegen.',
};

const IDLE_WATTS_RULE: ValidationRule = {
  validate: (v: number) => v >= 0 && v <= 1_000,
  message: 'Eigenverbrauch muss zwischen 0 und 1.000 W liegen.',
};

const ALTERNATOR_AMPS_RULE: ValidationRule = {
  validate: (v: number) => v > 0 && v <= 1_000,
  message: 'Lichtmaschinen-Nennstrom muss zwischen 1 und 1.000 A liegen.',
};

const VEHICLE_BASE_LOAD_RULE: ValidationRule = {
  validate: (v: number) => v >= 0 && v <= 500,
  message: 'Fahrzeug-Grundlast muss zwischen 0 und 500 A liegen.',
};

const MAX_PV_ISC_RULE: ValidationRule = {
  validate: (v: number) => v >= 0 && v <= 1_000,
  message: 'Max. PV-Kurzschlussstrom muss zwischen 0 und 1.000 A liegen.',
};

const STARTUP_VOLTAGE_OFFSET_RULE: ValidationRule = {
  validate: (v: number) => v >= 0 && v <= 100,
  message: 'Startspannungs-Offset muss zwischen 0 und 100 V liegen.',
};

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
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-capacity`}>
              Kapazität (Ah)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-capacity`}
              min="0"
              value={node.data?.capacity || 0}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { capacity: val })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-chemistry`}>
              Zellchemie
            </label>
            <select
              id={`${node.id}-chemistry`}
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
            <p className="insp-field__help">
              Verschiedene Blei-Varianten (AGM/Gel/Nassblei) dürfen nicht parallel geschaltet werden — ihre
              Ladeschlussspannungen unterscheiden sich (Gel ~14,1–14,4 V, AGM ~14,2–14,6 V; Schnellladung
              14,6–14,9 V, Float 13,5–13,8 V).
            </p>
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-role`}>
              Rolle im Verbund
            </label>
            <select
              id={`${node.id}-role`}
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
            <p className="insp-field__help">
              Explizite Angabe gewinnt über die Namens-Heuristik („Starter…") — umbenannte Batterien wechseln
              so nicht mehr still ihre Rolle.
            </p>
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-nominalVoltage`}>
              Nennspannung (V)
            </label>
            <ValidatingInput
              id={`${node.id}-nominalVoltage`}
              min="0"
              step="0.1"
              isFloat={true}
              // Nachtest: `|| 0` zeigte „0 V“, obwohl die Engine ohne Angabe
              // den Chemie-Standard annimmt (Hinweistext darunter). Leer +
              // Platzhalter sagt ehrlich: nicht angegeben, Annahme gilt.
              allowEmpty
              value={node.data?.nominalVoltage ?? ''}
              placeholder={normalizedChemistry === 'LiFePO4' ? '12,8 (angenommen)' : '12,0 (angenommen)'}
              rules={[COMMON_RULES.positive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { nominalVoltage: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { nominalVoltage: undefined })}
              className="insp-field__input"
            />
            <p className="insp-field__help">
              Lässt du das Feld leer, wird 12,8 V (LiFePO4) bzw. 12,0 V (Blei) angenommen. 24-V-/48-V-Systeme
              müssen hier explizit eingetragen werden.
            </p>
          </div>
        </div>
      </InspectorSection>
      {effectiveRole === 'starter' && (
        <InspectorSection title="Lichtmaschine" defaultOpen>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col">
              <label className="insp-field__label" htmlFor={`${node.id}-alternatorAmps`}>
                Lichtmaschine Nennstrom (A)
              </label>
              <ValidatingInput
                isFloat
                id={`${node.id}-alternatorAmps`}
                min="1"
                max="1000"
                allowEmpty
                value={node.data?.alternatorAmps ?? ''}
                placeholder="optional (z. B. 150)"
                rules={[ALTERNATOR_AMPS_RULE]}
                onValidChange={(val) => onUpdateNodeData?.(node.id, { alternatorAmps: val })}
                onEmptyChange={() => onUpdateNodeData?.(node.id, { alternatorAmps: undefined })}
                className="insp-field__input"
              />
              <p className="insp-field__help">
                Nennstrom der Fahrzeug-Lichtmaschine laut Typenschild oder Datenblatt. Ohne Angabe erfolgt
                keine Überlastprüfung.
              </p>
            </div>
            <div className="flex flex-col">
              <label className="insp-field__label" htmlFor={`${node.id}-vehicleBaseLoadAmps`}>
                Fahrzeug-Grundlast (A)
              </label>
              <ValidatingInput
                isFloat
                id={`${node.id}-vehicleBaseLoadAmps`}
                min="0"
                max="500"
                allowEmpty
                value={node.data?.vehicleBaseLoadAmps ?? ''}
                placeholder={`${DEFAULT_VEHICLE_BASE_LOAD_AMPS} (Standard)`}
                rules={[VEHICLE_BASE_LOAD_RULE]}
                onValidChange={(val) => onUpdateNodeData?.(node.id, { vehicleBaseLoadAmps: val })}
                onEmptyChange={() => onUpdateNodeData?.(node.id, { vehicleBaseLoadAmps: undefined })}
                className="insp-field__input"
              />
              <p className="insp-field__help">
                Typischer Bedarf für Steuergeräte, Licht und Lüftung (Standard:{' '}
                {DEFAULT_VEHICLE_BASE_LOAD_AMPS} A).
              </p>
            </div>
            <div className="flex flex-col gap-1">
              <label
                className="flex cursor-pointer items-center gap-2 text-sm text-ink"
                htmlFor={`${node.id}-smartAlternator`}
              >
                <input
                  id={`${node.id}-smartAlternator`}
                  type="checkbox"
                  checked={node.data?.smartAlternator === true}
                  onChange={(e) => onUpdateNodeData?.(node.id, { smartAlternator: e.target.checked })}
                  className="h-4 w-4 rounded border-border"
                />
                <span>Intelligente Lichtmaschine (Euro 6)</span>
              </label>
              <p className="insp-field__help">
                Euro-6-Fahrzeuge regeln die Bordspannung während der Fahrt herunter — der Ladebooster benötigt
                dann ein D+- oder Zündplus-Signal (IGN / Klemme 15).
              </p>
            </div>
          </div>
        </InspectorSection>
      )}
      {/* AUD-001: die Bank-Verschaltung ist eine Eingabe des Nutzers, keine
          aus der Mitgliederzahl geratene Annahme. Ohne diese Sektion war der
          Normalfall „zwei Aufbaubatterien" über die UI nicht abschließbar. */}
      <BatteryBankSection node={node} nodes={nodes} onUpdateNodeData={onUpdateNodeData} />
      <InspectorSection title="Anschluss">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-bmsContinuousDischarge`}>
              BMS Dauerentladung (A)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-bmsContinuousDischarge`}
              min="0"
              allowEmpty
              value={node.data?.bmsContinuousDischarge ?? ''}
              placeholder="optional (Datenblatt)"
              rules={[COMMON_RULES.positive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { bmsContinuousDischarge: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { bmsContinuousDischarge: undefined })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-bmsPeakDischarge`}>
              BMS Peak-Entladung (A)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-bmsPeakDischarge`}
              min="0"
              allowEmpty
              value={node.data?.bmsPeakDischarge ?? ''}
              placeholder="optional (Datenblatt)"
              rules={[COMMON_RULES.positive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { bmsPeakDischarge: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { bmsPeakDischarge: undefined })}
              className="insp-field__input"
            />
          </div>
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
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-internalResistance`}>
              Innenwiderstand (mΩ)
            </label>
            <ValidatingInput
              id={`${node.id}-internalResistance`}
              min="0"
              step="0.1"
              isFloat={true}
              allowEmpty
              value={node.data?.internalResistance ?? ''}
              placeholder="optional (aus Chemie geschätzt)"
              rules={[COMMON_RULES.positive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { internalResistance: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { internalResistance: undefined })}
              className="insp-field__input"
            />
            <p className="insp-field__help">
              Datenblattwert (Block inkl. BMS). Bleibt das Feld leer, schätzt der Planer aus Chemie und
              Kapazität (≈ 3 mΩ je 100 Ah bei LiFePO4) — Schätzung, kein Grenzfalldatenblatt.
            </p>
          </div>
          {/* DOM-002-Nachpflege (Peukert): lastabhängige Kapazität der
          Autarkie-Rechnung — Faustwerte lib/peukert.ts (UNVERIFIED). */}
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-peukertExponent`}>
              Peukert-Exponent (k)
            </label>
            <ValidatingInput
              id={`${node.id}-peukertExponent`}
              min="1"
              max="2"
              step="0.01"
              isFloat={true}
              allowEmpty
              value={node.data?.peukertExponent ?? ''}
              placeholder={`${defaultPeukert.toFixed(2).replace('.', ',')} (angenommen)`}
              rules={[PEUKERT_EXPONENT_RULE]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { peukertExponent: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { peukertExponent: undefined })}
              className="insp-field__input"
            />
            <p className="insp-field__help">
              Datenblattwert; k = 1 bedeutet „kein Peukert-Effekt“. Bleibt das Feld leer, gilt der
              Chemie-Faustwert (LiFePO4 1,05 / AGM 1,12 / Gel &amp; Blei 1,15). Höhere Entladeströme mindern
              dann die angezeigte Autarkie.
            </p>
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-bmsContinuousCharge`}>
              BMS Dauer-Ladestrom (A)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-bmsContinuousCharge`}
              min="0"
              allowEmpty
              value={node.data?.bmsContinuousCharge ?? ''}
              placeholder="optional (Datenblatt)"
              rules={[COMMON_RULES.positive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { bmsContinuousCharge: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { bmsContinuousCharge: undefined })}
              className="insp-field__input"
            />
          </div>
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
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-watts`}>
              Leistung (W)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-watts`}
              min="0"
              value={node.data?.watts || 0}
              rules={[COMMON_RULES.strictlyPositive, COMMON_RULES.maxPower]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { watts: val })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-hours`}>
              Nutzung (h/Tag)
            </label>
            <ValidatingInput
              id={`${node.id}-hours`}
              min="0"
              max="24"
              isFloat={true}
              value={node.data?.hours || 0}
              rules={[COMMON_RULES.hours]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { hours: val })}
              className="insp-field__input"
            />
          </div>
          <LoadClassSelector
            nodeId={node.id}
            value={node.data?.loadClass}
            onChange={(loadClass) => onUpdateNodeData?.(node.id, { loadClass })}
          />
          <div className="flex flex-col gap-1">
            <label
              className="flex items-center gap-2 text-sm text-foreground"
              htmlFor={`${node.id}-unswitched`}
            >
              <input
                id={`${node.id}-unswitched`}
                type="checkbox"
                checked={Boolean(node.data?.unswitched)}
                onChange={(e) => onUpdateNodeData?.(node.id, { unswitched: e.target.checked })}
                className="rounded border-control-border text-primary focus:ring-ring"
              />
              Dauerplus vor Hauptschalter
            </label>
            <p className="insp-field__help">
              Für Dauerverbraucher (z. B. Standheizung, Alarmanlage, Bilgepumpe): AutoWire verbindet das Gerät
              batterieseitig vor dem Hauptschalter mit eigener Leitungssicherung.
            </p>
          </div>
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
}: {
  node: InspectorNode<'charger' | 'mpptController' | 'dcdcCharger' | 'acBatteryCharger'>;
  onUpdateNodeData?: InspectorUpdate;
  nodes?: PlannerFlowNode[];
  edges?: Edge[];
}) {
  const dcdcReadout = React.useMemo(() => {
    if (node.type !== 'dcdcCharger') return null;
    const outputAmps =
      typeof node.data?.amps === 'number' && Number.isFinite(node.data.amps) && node.data.amps > 0
        ? node.data.amps
        : 0;
    if (outputAmps <= 0) return null;
    const systemVoltageV = nodes && nodes.length > 0 ? getSystemVoltage(nodes) : 12.8;
    const { vIn, vOut } = resolveDcdcSideVoltages(node.id, nodes ?? [], edges, systemVoltageV);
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
  }, [node, nodes, edges]);

  return (
    <>
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          {node.type === 'mpptController' && (
            <>
              <div className="flex flex-col">
                <label className="insp-field__label" htmlFor={`${node.id}-maxPvVoltage`}>
                  Max. PV-Eingangsspannung (V)
                </label>
                {/* ELE-007: Basis der Kalt-Voc-Fensterprüfung — 0/leer = Prüfung aus. */}
                <ValidatingInput
                  id={`${node.id}-maxPvVoltage`}
                  min="0"
                  step="0.1"
                  isFloat={true}
                  allowEmpty
                  value={node.data?.maxPvVoltage ?? ''}
                  placeholder="optional (z. B. 100)"
                  rules={[COMMON_RULES.positive]}
                  onValidChange={(val) => onUpdateNodeData?.(node.id, { maxPvVoltage: val })}
                  onEmptyChange={() => onUpdateNodeData?.(node.id, { maxPvVoltage: undefined })}
                  className="insp-field__input"
                />
                <p className="insp-field__help">
                  Der Regler muss die Kalt-Leerlaufspannung des Strings verkraften — der Planer prüft Voc(−20
                  °C) gegen diesen Wert, sobald die Panels ihr Datenblatt-Voc tragen.
                </p>
              </div>
              <div className="flex flex-col">
                <label className="insp-field__label" htmlFor={`${node.id}-maxPvIsc`}>
                  Max. PV-Kurzschlussstrom (A)
                </label>
                <ValidatingInput
                  id={`${node.id}-maxPvIsc`}
                  min="0"
                  max="1000"
                  step="0.1"
                  isFloat={true}
                  allowEmpty
                  value={node.data?.maxPvIsc ?? ''}
                  placeholder="optional (z. B. 35)"
                  rules={[MAX_PV_ISC_RULE]}
                  onValidChange={(val) => onUpdateNodeData?.(node.id, { maxPvIsc: val })}
                  onEmptyChange={() => onUpdateNodeData?.(node.id, { maxPvIsc: undefined })}
                  className="insp-field__input"
                />
                <p className="insp-field__help">
                  Maximal zulässiger PV-Kurzschlussstrom am Reglereingang laut Datenblatt — der Planer prüft
                  die Summe der parallelen String-Isc gegen diesen Wert (leer oder 0 = unbewertet).
                </p>
              </div>
              <div className="flex flex-col">
                <label className="insp-field__label" htmlFor={`${node.id}-startupVoltageOffset`}>
                  Startspannungs-Offset (V)
                </label>
                <ValidatingInput
                  id={`${node.id}-startupVoltageOffset`}
                  min="0"
                  max="100"
                  step="0.1"
                  isFloat={true}
                  allowEmpty
                  value={node.data?.startupVoltageOffset ?? ''}
                  placeholder={`Standard: ${Number(SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET)} V`}
                  rules={[STARTUP_VOLTAGE_OFFSET_RULE]}
                  onValidChange={(val) => onUpdateNodeData?.(node.id, { startupVoltageOffset: val })}
                  onEmptyChange={() => onUpdateNodeData?.(node.id, { startupVoltageOffset: undefined })}
                  className="insp-field__input"
                />
                <p className="insp-field__help">
                  Mindest-Spannungsabstand der String-Vmp über der Batteriespannung zum Ladestart. Ohne Angabe
                  gilt der Standard von {Number(SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET)} V (z. B. Victron MPPT).
                </p>
              </div>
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
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-amps`}>
              Ladeleistung (A)
            </label>
            <ValidatingInput
              id={`${node.id}-amps`}
              min="0"
              step="0.1"
              isFloat
              value={node.data?.amps || 0}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { amps: val })}
              className="insp-field__input"
            />
          </div>
          {(node.type === 'dcdcCharger' || node.type === 'acBatteryCharger') && (
            <div className="flex flex-col">
              <label className="insp-field__label" htmlFor={`${node.id}-hours`}>
                {node.type === 'dcdcCharger' ? 'Fahrzeit / Betrieb (h/Tag)' : 'Landstrom-Ladezeit (h/Tag)'}
              </label>
              <ValidatingInput
                id={`${node.id}-hours`}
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
                className="insp-field__input"
              />
            </div>
          )}
          {node.type === 'dcdcCharger' && (
            <div className="flex flex-col">
              <label className="insp-field__label" htmlFor={`${node.id}-controlSignal`}>
                Steuersignal (Motorlauferkennung)
              </label>
              <select
                id={`${node.id}-controlSignal`}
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
              {typeof node.data?.dplusRequirement === 'string' && node.data.dplusRequirement.trim() !== '' ? (
                <p className="insp-field__help">Hersteller-Hinweis: {node.data.dplusRequirement}</p>
              ) : (
                <p className="insp-field__help">
                  Bei intelligenten Euro-6-Lichtmaschinen ist D+ oder Zündplus (IGN / Klemme 15) nötig, da
                  reine Spannungserkennung während der Rekuperation abschalten kann.
                </p>
              )}
            </div>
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
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-efficiency`}>
              Effizienz in %
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-efficiency`}
              min="0"
              max="100"
              value={node.data?.efficiency ?? 100}
              rules={[COMMON_RULES.efficiency]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { efficiency: val })}
              className="insp-field__input"
            />
          </div>
        </div>
      </InspectorSection>
    </>
  );
}

export function FuseInspector({
  node,
  onUpdateNodeData,
}: {
  node: InspectorNode<'fuse'>;
  onUpdateNodeData?: InspectorUpdate;
}) {
  return (
    <div className="flex flex-col">
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-rating`}>
              Sicherung (A)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-rating`}
              min="0"
              value={node.data?.rating || 0}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { rating: val })}
              className="insp-field__input min-h-11"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-fuseType`}>
              Sicherungs-Bauform
            </label>
            <select
              id={`${node.id}-fuseType`}
              value={isFuseType(node.data?.fuseType) ? node.data.fuseType : ''}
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
                  {FUSE_TYPE_LABELS[ft]} (
                  {ft === 'mrbf'
                    ? '≈ 10 kA @ 12 V / 5 kA @ 24 V'
                    : `≈ ${(FUSE_BREAKING_CAPACITY_A[ft] / 1000).toLocaleString('de-DE')} kA`}
                  )
                </option>
              ))}
            </select>
            <p className="insp-field__help">
              Abschaltvermögen der Bauform nach Hersteller-Datenblatt. Ohne Bauform oder Datenblattwert bleibt
              die Kurzschluss-Prüfung offen.
            </p>
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-i2A`}>
              Prüfstrom I₂ (A, Datenblatt, optional)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-i2A`}
              min="0"
              allowEmpty
              value={node.data?.i2A ?? ''}
              placeholder="z. B. 160 (Datenblatt)"
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { i2A: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { i2A: undefined })}
              className="insp-field__input min-h-11"
            />
            <p className="insp-field__help">
              Konventioneller Auslösestrom I₂ laut Produktdatenblatt (IEC 60364-4-43). Leer = Produktnorm der
              Bauform (ATO und Class T belegt).
            </p>
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-fuseBreakingCapacity`}>
              Abschaltvermögen (A, Datenblatt, optional)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-fuseBreakingCapacity`}
              min="0"
              allowEmpty
              value={node.data?.fuseBreakingCapacity ?? ''}
              placeholder="z. B. 10000 (10 kA)"
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { fuseBreakingCapacity: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { fuseBreakingCapacity: undefined })}
              className="insp-field__input min-h-11"
            />
            <p className="insp-field__help">
              Direktangabe des Abschaltvermögens in Ampere aus dem Datenblatt — überschreibt den
              Tabellen-Anker der Bauform.
            </p>
          </div>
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
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-rating`}>
              Dauerstrom (A)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-rating`}
              min="1"
              value={node.data?.rating || 0}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { rating: val })}
              className="insp-field__input"
            />
            <p className="insp-field__help">
              Zulässiger Dauerstrom des Trennschalters laut Datenblatt (z. B. 250 A oder 275 A). Muss
              mindestens dem nachgelagerten geschalteten Betriebsstrom entsprechen.
            </p>
          </div>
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
          <div>
            {/*
              ELEC-003: `rating` ist die modellierte Absicherung des
              Landstromanschlusses (CEE 16 A / 32 A …). `sizeAcEdges` liest den
              Wert, um `fuseSize` der AC-Leitungen zu setzen — ohne dieses Feld
              war die Eigenschaft nur über Import/Altpläne erreichbar (B3).
              Optional und löschbar: leer = „Anschluss nicht deklariert", dann
              entscheidet die Leitung selbst (Normwert ≥ Astlast, ≤ Kabel-Max).
            */}
            <label htmlFor={`${node.id}-rating`} className="insp-field__label">
              Absicherung des Anschlusses in Ampere (optional)
            </label>
            <ValidatingInput
              id={`${node.id}-rating`}
              type="number"
              value={node.data?.rating ?? ''}
              allowEmpty
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(value) => onUpdateNodeData?.(node.id, { rating: value })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { rating: undefined })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-systemForm`}>
              Netzform der Einspeisung
            </label>
            <select
              id={`${node.id}-systemForm`}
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
            <p className="insp-field__help">
              Für die Fahrzeuginstallation ist TN-S (getrennter N/PE, kein PEN) die Anforderung; ohne Angabe
              bleibt die PEN-Freiheit unbewertet.
            </p>
          </div>
        </div>
      </InspectorSection>
      <InspectorSection title="Berechnung">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col">
            <label htmlFor={`${node.id}-acCurrentA`} className="insp-field__label">
              Modellierter AC-Strom in Ampere (optional)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-acCurrentA`}
              min="0"
              max="1000"
              step="0.1"
              allowEmpty
              value={node.data?.acCurrentA ?? ''}
              placeholder="aus angeschlossenen Lasten abgeleitet"
              rules={[COMMON_RULES.positive, SHORE_AC_CURRENT_MAX_RULE]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { acCurrentA: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { acCurrentA: undefined })}
              className="insp-field__input min-h-11"
            />
            <p className="insp-field__help">
              Optionaler Laststrom am Landstromanschluss in Ampere. Leer = Strom wird aus den angeschlossenen
              230-V-Verbrauchern berechnet.
            </p>
          </div>
          <div className="mt-2">
            <label htmlFor={`${node.id}-prospectiveIkA`} className="insp-field__label">
              Prospektiver Kurzschlussstrom I<sub>k</sub> der Einspeisung in Ampere
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-prospectiveIkA`}
              min="1"
              step="1"
              allowEmpty
              value={node.data?.prospectiveIkA ?? ''}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { prospectiveIkA: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { prospectiveIkA: undefined })}
              className="insp-field__input"
            />
            <p className="insp-field__help">
              Optional, aber der stärkste Wert, den du hier eintragen kannst: Steht der gemessene oder vom
              Platzbetreiber genannte Kurzschlussstrom an der Einspeisestelle fest, prüft der Planer das
              Abschaltvermögen (Icn) deiner AC-Schutzorgane gegen diese Zahl statt gegen eine Annahme. Bleibt
              das Feld leer, rechnet der Planer mit {UPSTREAM_IMPEDANCE_ASSUMPTION_OHM} Ω vorgelagert
              (Campingplatz-Pitch) und weist die Reichweite dieser Annahme am Verdikt aus.
            </p>
          </div>
        </div>
      </InspectorSection>
    </div>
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
    });
  }, [consumerNodes, node.data?.concurrentDevices, sysVoltage]);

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
  const dcInputAmps = currentPowerW > 0 ? currentPowerW / (floorVoltage * VDE_INVERTER_EFFICIENCY) : 0;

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

  return (
    <>
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-continuousPower`}>
              Dauerleistung (W)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-continuousPower`}
              min="0"
              value={node.data?.continuousPower || 0}
              rules={[COMMON_RULES.strictlyPositive, COMMON_RULES.maxPower]}
              onValidChange={handlePowerChange}
              className="insp-field__input"
            />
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
            {dcInputAmps > 100 && (
              <div className="warn-card warn-card-warning mt-2 p-2 text-xs leading-relaxed">
                <p>
                  <strong>Modellgrenze Einzelader (max. 70 mm² / 100 A):</strong> Bei {dcInputAmps.toFixed(0)}{' '}
                  A DC-Strom reicht eine einzelne Leitung bis 70 mm² im Planermodell nicht aus. Lösung in der
                  Praxis: Aufbaubank auf <strong>24 V / 48 V</strong> auslegen (halbiert bzw. viertelt den
                  Strom), nach Herstellervorgabe <strong>parallele Zuleitungen</strong> gleicher Länge führen
                  oder Dauerleistung reduzieren.
                </p>
              </div>
            )}
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-surgePower`}>
              Spitzenleistung (W)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-surgePower`}
              min="0"
              allowEmpty
              value={node.data?.surgePower ?? ''}
              placeholder="optional (Anlaufleistung)"
              rules={[COMMON_RULES.positive, COMMON_RULES.maxPower]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { surgePower: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { surgePower: undefined })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-idleWatts`}>
              Eigenverbrauch im Betrieb (W)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-idleWatts`}
              min="0"
              max="1000"
              value={node.data?.idleWatts || 0}
              rules={[IDLE_WATTS_RULE]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { idleWatts: val })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-hours`}>
              Einschaltdauer (h/Tag, optional)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-hours`}
              min="0"
              max="24"
              allowEmpty
              value={node.data?.hours ?? ''}
              placeholder="Standard: aktive 230-V-Zeit bzw. 24 h"
              rules={[COMMON_RULES.hours]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { hours: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { hours: undefined })}
              className="insp-field__input min-h-11"
            />
            <p className="insp-field__help">
              Steuert den täglichen Standby-Eigenverbrauch in der Energiebilanz. Leer = höchste Laufzeit der
              230-V-Verbraucher (sonst 24 h).
            </p>
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-neutralEarthBond`}>
              N-PE-Erdungsschlüssel im Inselbetrieb (Datenblatt)
            </label>
            <select
              id={`${node.id}-neutralEarthBond`}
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
            <p className="insp-field__help">
              Bei ≥ 2 Verbrauchern am Wechselrichter erforderlich, um den Fehlerschutz (FI-Auslösung, NET-002)
              nachzuweisen.
            </p>
          </div>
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
                <div className="flex flex-col">
                  <label className="insp-field__label" htmlFor={`${node.id}-rcdType`}>
                    FI-Typ des integrierten FI/LS
                  </label>
                  <select
                    id={`${node.id}-rcdType`}
                    value={node.data?.rcdType ?? ''}
                    onChange={(event) => {
                      const value = event.target.value;
                      onUpdateNodeData?.(node.id, {
                        rcdType: value === '' ? undefined : (value as 'AC' | 'A' | 'F' | 'B'),
                      });
                    }}
                    className="insp-field__input"
                  >
                    <option value="">— nicht angegeben —</option>
                    <option value="A">A (Standard)</option>
                    <option value="AC">AC</option>
                    <option value="F">F</option>
                    <option value="B">B (glatte Gleichfehlerströme)</option>
                  </select>
                  <p className="insp-field__help">
                    Typ B ist für Halbleiterquellen belegt. Typ A/F gilt nur mit Herstellernachweis; Typ AC
                    ist unzureichend.
                  </p>
                </div>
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
          <div className="flex flex-col gap-1">
            <label
              className="flex items-center gap-2 text-sm text-foreground"
              htmlFor={`${node.id}-hasTransferSwitch`}
            >
              <input
                id={`${node.id}-hasTransferSwitch`}
                type="checkbox"
                checked={node.data?.hasTransferSwitch === true}
                onChange={(e) => onUpdateNodeData?.(node.id, { hasTransferSwitch: e.target.checked })}
                className="rounded border-control-border text-primary focus:ring-ring"
              />
              Integrierte Netzvorrangschaltung (ATS)
            </label>
            <p className="insp-field__help">
              Schaltet 230-V-Verbraucher am Ausgang automatisch zwischen Landstrom-Eingang und Wechselrichter
              um.
            </p>
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-chargerAmps`}>
              Integrierter Ladestrom (A)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-chargerAmps`}
              min="0"
              max="1000"
              allowEmpty
              value={node.data?.chargerAmps ?? ''}
              placeholder="optional (z. B. 70)"
              rules={[COMMON_RULES.positive, SHORE_AC_CURRENT_MAX_RULE]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { chargerAmps: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { chargerAmps: undefined })}
              className="insp-field__input"
            />
            <p className="insp-field__help">
              Zählt in der Ladezeit-Berechnung und bei der DC-Kabeldimensionierung mit.
            </p>
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-chargerEfficiency`}>
              Lade-Wirkungsgrad (%)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-chargerEfficiency`}
              min="1"
              max="100"
              allowEmpty
              value={node.data?.chargerEfficiency ?? ''}
              placeholder="optional (Standard: 90 %)"
              rules={[COMMON_RULES.efficiency]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { chargerEfficiency: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { chargerEfficiency: undefined })}
              className="insp-field__input"
            />
            <p className="insp-field__help">
              Wirkungsgrad des integrierten Ladegeräts für die AC-Eingangsstromberechnung (leer = Standardwert
              90 % wie beim AC-Ladegerät).
            </p>
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-transferSwitchAmps`}>
              Transferschalter-Nennstrom (A)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-transferSwitchAmps`}
              min="0"
              max="1000"
              allowEmpty
              value={node.data?.transferSwitchAmps ?? ''}
              placeholder="optional (z. B. 16 oder 32)"
              rules={[COMMON_RULES.positive, SHORE_AC_CURRENT_MAX_RULE]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { transferSwitchAmps: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { transferSwitchAmps: undefined })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-acInputLimitAmps`}>
              AC-Eingangslimit (A)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-acInputLimitAmps`}
              min="0"
              max="1000"
              allowEmpty
              value={node.data?.acInputLimitAmps ?? ''}
              placeholder="optional (z. B. 16)"
              rules={[COMMON_RULES.positive, SHORE_AC_CURRENT_MAX_RULE]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { acInputLimitAmps: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { acInputLimitAmps: undefined })}
              className="insp-field__input"
            />
            <p className="insp-field__help">
              Maximaler Landstrom-Eingangsstrom (z. B. PowerControl-Limit für Campingplatz-Absicherung).
            </p>
          </div>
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
            <p className="insp-field__help">
              Diese Auswahl prüft nur, ob der Wechselrichter die gleichzeitig laufenden Geräte dauerhaft
              liefern kann. Kabelquerschnitt und Schutzorgane werden unabhängig davon für{' '}
              <strong className="font-medium text-foreground">alle angeschlossenen 230-V-Verbraucher</strong>{' '}
              dieser Insel ausgelegt — das ist die sichere Seite und lässt sich nicht wegkonfigurieren.
            </p>
            {selectedWatts > 0 && (
              <>
                <p className="insp-field__help" data-testid="inverter-concurrent-watts">
                  Ausgewählt: <strong className="font-medium text-foreground">{selectedWatts} W</strong>
                  {continuousPower > 0 && <> von dauerhaft {continuousPower} W</>}
                </p>
                <p className="insp-field__help" data-testid="inverter-concurrent-surge">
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
        <div className="flex flex-col">
          <label className="insp-field__label" htmlFor={`${node.id}-transferSwitchAmps`}>
            Nennstrom / Belastbarkeit (A)
          </label>
          <ValidatingInput
            isFloat
            id={`${node.id}-transferSwitchAmps`}
            min="0"
            max="1000"
            allowEmpty
            value={node.data?.transferSwitchAmps ?? ''}
            placeholder="z. B. 16 oder 32"
            rules={[COMMON_RULES.positive, SHORE_AC_CURRENT_MAX_RULE]}
            onValidChange={(val) => onUpdateNodeData?.(node.id, { transferSwitchAmps: val })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { transferSwitchAmps: undefined })}
            className="insp-field__input"
          />
          <p className="insp-field__help">
            Maximaler Schalt- und Dauerstrom der Netzvorrangschaltung (typisch 16 A oder 32 A).
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <label
            className="flex items-center gap-2 text-sm text-foreground"
            htmlFor={`${node.id}-interlocked`}
          >
            <input
              id={`${node.id}-interlocked`}
              type="checkbox"
              checked={node.data?.interlocked !== false}
              onChange={(e) => onUpdateNodeData?.(node.id, { interlocked: e.target.checked })}
              className="rounded border-control-border text-primary focus:ring-ring"
            />
            Gegeneinander verriegelte Umschaltung (Interlock)
          </label>
          <p className="insp-field__help">
            Verhindert die gleichzeitige Paralleleinspeisung von Landstrom und Wechselrichter. Ohne
            Verriegelung meldet der Planer einen Quellenkonflikt.
          </p>
        </div>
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
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-watts230`}>
              Leistung 230V (W)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-watts230`}
              min="0"
              value={node.data?.watts || 0}
              rules={[COMMON_RULES.strictlyPositive, COMMON_RULES.maxPower]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { watts: val })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-hours230`}>
              Nutzung (h/Tag)
            </label>
            <ValidatingInput
              id={`${node.id}-hours230`}
              min="0"
              max="24"
              isFloat={true}
              value={node.data?.hours || 0}
              rules={[COMMON_RULES.hours]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { hours: val })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-loadCategory`}>
              Lastkategorie (Anlaufstrom)
            </label>
            <select
              id={`${node.id}-loadCategory`}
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
            <p className="insp-field__help">
              Bestimmt den Anlaufstrom-Faktor für die Wechselrichter-Spitzenleistung (Kabel und Sicherung
              bleiben beim Dauerstrom).
            </p>
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-surgeMultiplier`}>
              Anlauffaktor-Überschreibung (optional)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-surgeMultiplier`}
              min={String(INVERTER_SURGE_MULTIPLIER_MIN)}
              max={String(INVERTER_SURGE_MULTIPLIER_MAX)}
              step="0.25"
              allowEmpty
              value={node.data?.surgeMultiplier ?? ''}
              placeholder={`Standard: ${categoryMultiplier.toString().replace('.', ',')}×`}
              rules={[SURGE_MULTIPLIER_RULE]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { surgeMultiplier: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { surgeMultiplier: undefined })}
              className="insp-field__input"
            />
          </div>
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
        <p className="insp-field__help" data-testid="inspector-230v-scope-note">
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
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-wattsSolar`}>
              Leistung (W)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-wattsSolar`}
              min="0"
              value={node.data?.watts || 0}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { watts: val })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-voltage`}>
              Arbeitsspannung (V)
            </label>
            <ValidatingInput
              id={`${node.id}-voltage`}
              min="0"
              step="0.1"
              isFloat={true}
              value={node.data?.vmp ?? node.data?.voltage ?? 0}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { vmp: val, voltage: undefined })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-ampsSolar`}>
              Strom (A)
            </label>
            <ValidatingInput
              id={`${node.id}-ampsSolar`}
              min="0"
              step="0.1"
              isFloat={true}
              value={node.data?.amps || 0}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { amps: val })}
              className="insp-field__input"
            />
          </div>
          {/* ELE-007: Datenblattwerte für Isc/Voc — ohne sie schätzt/kappt der Planer
          konservativ bzw. fordert den Wert für die Voc-Fensterprüfung an. */}
        </div>
      </InspectorSection>
      <InspectorSection title="Berechnung">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-isc`}>
              Kurzschlussstrom Isc (A)
            </label>
            <ValidatingInput
              id={`${node.id}-isc`}
              min="0"
              step="0.1"
              isFloat={true}
              allowEmpty
              value={node.data?.isc ?? ''}
              placeholder="optional (geschätzt: 1,25 × Imp)"
              rules={[COMMON_RULES.positive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { isc: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { isc: undefined })}
              className="insp-field__input"
            />
            <p className="insp-field__help">
              Fehlt der Wert, schätzt der Planer Isc = 1,25 × Imp (konservativ) und sichert die Zuleitung nach
              der 1,56 × Isc-Regel ab.
            </p>
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-voc`}>
              Leerlaufspannung Voc, STC (V)
            </label>
            <ValidatingInput
              id={`${node.id}-voc`}
              min="0"
              step="0.1"
              isFloat={true}
              allowEmpty
              value={node.data?.voc ?? ''}
              placeholder="optional (Datenblatt)"
              rules={[COMMON_RULES.positive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { voc: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { voc: undefined })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-tempCoefficient`}>
              Temp.-Koeffizient Voc (%/K)
            </label>
            <ValidatingInput
              id={`${node.id}-tempCoefficient`}
              step="0.01"
              isFloat={true}
              // AUDIT S1: Beschriftung und gespeicherter Wert müssen dieselbe
              // Einheit haben. Angezeigt wird %/K (Datenblatt-Schreibweise),
              // gespeichert der Bruch 1/K (Modell-Schreibweise) — Umrechnung an
              // genau dieser Grenze. `solarTempCoefficientPerKelvin` normalisiert
              // auch Altpläne, die den Prozentwert gespeichert hatten.
              value={solarTempCoefficientPercentOf(node.data?.tempCoefficient)}
              rules={[TEMP_COEFF_PERCENT_RULE]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { tempCoefficient: -Math.abs(val) / 100 })}
              className="insp-field__input"
            />
            <p className="insp-field__help">
              Typisch c-Si: −0,25 bis −0,35 %/K. Der Planer rechnet Voc kalt bei −20 °C hoch und prüft es
              gegen das Regler-Fenster (falls dort ein Maximalwert steht).
            </p>
          </div>
        </div>
      </InspectorSection>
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
    <>
      <InspectorSection title="Allgemein" defaultOpen>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-width`}>
              Breite (cm)
            </label>
            <ValidatingInput
              id={`${node.id}-width`}
              min="1"
              value={node.data?.width || 0}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { width: val })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-height`}>
              Länge (cm)
            </label>
            <ValidatingInput
              id={`${node.id}-height`}
              min="1"
              value={node.data?.height || 0}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { height: val })}
              className="insp-field__input"
            />
          </div>
        </div>
      </InspectorSection>
    </>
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
      <InspectorSection title="Allgemein" defaultOpen>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-width2`}>
              Breite (cm)
            </label>
            <ValidatingInput
              id={`${node.id}-width2`}
              min="1"
              value={node.data?.width || 0}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { width: val })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-height2`}>
              Länge (cm)
            </label>
            <ValidatingInput
              id={`${node.id}-height2`}
              min="1"
              value={node.data?.height || 0}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { height: val })}
              className="insp-field__input"
            />
          </div>
        </div>
      </InspectorSection>
      <InspectorSection title="Elektrisch" defaultOpen>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-wattsRoof`}>
              Leistung (Wp)
            </label>
            <ValidatingInput
              isFloat
              id={`${node.id}-wattsRoof`}
              min="0"
              value={node.data?.watts || 0}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { watts: val })}
              className="insp-field__input"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-roof-vmp`}>
              Arbeitsspannung Vmp (V)
            </label>
            <ValidatingInput
              id={`${node.id}-roof-vmp`}
              min="0"
              step="0.1"
              isFloat={true}
              allowEmpty
              value={node.data?.vmp ?? ''}
              rules={[COMMON_RULES.strictlyPositive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { vmp: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { vmp: undefined })}
              className="insp-field__input min-h-11"
            />
          </div>
        </div>
      </InspectorSection>
      <InspectorSection title="Berechnung">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-roof-isc`}>
              Kurzschlussstrom Isc (A)
            </label>
            <ValidatingInput
              id={`${node.id}-roof-isc`}
              min="0"
              step="0.1"
              isFloat={true}
              allowEmpty
              value={node.data?.isc ?? ''}
              rules={[COMMON_RULES.positive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { isc: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { isc: undefined })}
              className="insp-field__input min-h-11"
            />
            <p className="insp-field__help">
              Fehlt der Wert, schätzt der Planer Isc = 1,25 × Imp (konservativ) und sichert die Zuleitung nach
              der 1,56 × Isc-Regel ab.
            </p>
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-roof-voc`}>
              Leerlaufspannung Voc, STC (V)
            </label>
            <ValidatingInput
              id={`${node.id}-roof-voc`}
              min="0"
              step="0.1"
              isFloat={true}
              allowEmpty
              value={node.data?.voc ?? ''}
              rules={[COMMON_RULES.positive]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { voc: val })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { voc: undefined })}
              className="insp-field__input min-h-11"
            />
          </div>
          <div className="flex flex-col">
            <label className="insp-field__label" htmlFor={`${node.id}-roof-tempCoefficient`}>
              Temp.-Koeffizient Voc (%/K)
            </label>
            <ValidatingInput
              id={`${node.id}-roof-tempCoefficient`}
              step="0.01"
              isFloat={true}
              value={solarTempCoefficientPercentOf(node.data?.tempCoefficient)}
              rules={[TEMP_COEFF_PERCENT_RULE]}
              onValidChange={(val) => onUpdateNodeData?.(node.id, { tempCoefficient: -Math.abs(val) / 100 })}
              className="insp-field__input min-h-11"
            />
            <p className="insp-field__help">
              Typisch c-Si: −0,25 bis −0,35 %/K. Der Planer rechnet Voc kalt bei −20 °C hoch und prüft es
              gegen das Regler-Fenster (falls dort ein Maximalwert steht).
            </p>
          </div>
        </div>
      </InspectorSection>
    </>
  );
}

export function ConduitInspector({
  node,
  onUpdateNodeData,
  onChangeCableConditions,
  nodes,
  edges,
}: {
  node: InspectorNode<'conduit'>;
  onUpdateNodeData?: InspectorUpdate;
  onChangeCableConditions?: (id: string, patch: CableConditionPatch) => void;
  nodes?: PlannerFlowNode[];
  edges?: Edge[];
}) {
  const storedConduitType = typeof node.data?.conduitType === 'string' ? node.data.conduitType : '';
  const hasKnownConduitType = Object.prototype.hasOwnProperty.call(
    VDE_CONDUIT_INNER_DIAMETERS,
    storedConduitType
  );

  const safeEdges = edges ?? [];
  const safeNodes = nodes ?? [];
  const presentEdgeIds = new Set(safeEdges.map((edge) => edge.id));
  const analysis = analyzeConduitAssignments(node.data?.assignedEdges, presentEdgeIds);
  const assignedEdgesSet = new Set(analysis.validEdgeIds);

  const nodeById = new Map(safeNodes.map((n) => [n.id, n]));
  const nodeLabelOf = (nodeId: string): string => {
    const label = nodeById.get(nodeId)?.data?.label;
    return typeof label === 'string' && label.trim() !== '' ? label.trim() : nodeId;
  };
  const systemVoltage = safeNodes.length > 0 ? getDisplaySystemVoltage(safeNodes) : 12;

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
    return {
      label: `DC ${systemVoltage}V${sign}`,
      toneClass: polarity === 'minus' ? 'bg-muted text-muted-foreground' : 'bg-accent text-primary',
    };
  };

  const edgeById = new Map(safeEdges.map((edge) => [edge.id, edge]));
  const assignedEdgeObjects = analysis.validEdgeIds
    .map((id) => edgeById.get(id))
    .filter((edge): edge is Edge => edge !== undefined);
  const { circuitCount, loadedEdgeIds } = countDistinctConduitCircuits(assignedEdgeObjects, safeNodes);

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
        if (conditions.bundledCircuits <= 1) {
          unbundledEntries.push({ edgeId, conditions });
        }
      } catch {
        // Ungültige Kantenbedingungen werden im Leitungs-Inspektor separat gemeldet.
      }
    }
  }

  const clampedBundlingN = Math.min(Math.max(circuitCount, 2), 9);
  const bundlingFactor = groupFactor(clampedBundlingN);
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
                  {circuitCount} Stromkreise im Leerrohr werden derzeit einzeln bewertet (n = 1).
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
