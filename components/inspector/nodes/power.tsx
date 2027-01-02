import React from 'react';
import type { Edge } from '@xyflow/react';
import type { DcVoltageIslandModel } from '../../../lib/electricalGraph/dcVoltageIslands';
import { getSingleConductorModelLimit } from '../../../lib/electrical';
import { formatFixedComma } from '../../nodes/formatNumber';
import { buildSchemaRules, COMMON_RULES } from '../../ui/ValidatingInput';
import { InspectorField, InspectorNumberField } from '../InspectorField';
import { InspectorSection } from '../InspectorSection';
import { RcdTypeSelectField } from '../ProtectionControls';
import { BatteryBankSection } from '../BatteryBankSection';
import { resolveInspectorNodeDcVoltage, useDcIslandVoltage } from '../useDcIslandVoltage';
import { DEFAULT_VEHICLE_BASE_LOAD_AMPS } from '../../../lib/alternator';
import { BATTERY_CHEMISTRIES } from '../../../lib/nodeSchema';
import { normalizeBatteryChemistry, PEUKERT_EXPONENT } from '../../../lib/peukert';
import {
  calculateInverterDcInputCurrent,
  DEFAULT_CONVERTER_EFFICIENCY_PERCENT,
  resolveConverterEfficiency,
} from '../../../lib/domain/converterEfficiency';
import {
  getSystemVoltage,
  isStarterBatteryLabel,
  VDE_DISCHARGE_VOLTAGE_FACTOR,
} from '../../../lib/vde-standards';
import {
  effectiveSurgeMultiplier,
  evaluateAcConverterContinuousOverload,
  isInverterLoadCategory,
  sizeInverter,
} from '../../../lib/inverterSizing';
import type { NodeDataPatch, PlannerFlowNode } from '../../nodes/types';
import {
  type InspectorNode,
  type InspectorUpdate,
  AcSourceSelector,
  TransferSwitchAmpsField,
} from './shared';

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
                onChange={(e) => {
                  const nextRole = e.target.value === 'starter' ? 'starter' : 'house';
                  if (nextRole === 'starter') {
                    onUpdateNodeData?.(node.id, {
                      role: 'starter',
                      bankId: undefined,
                      bankTopology: undefined,
                      bankSeries: undefined,
                      bankParallel: undefined,
                    });
                    return;
                  }
                  onUpdateNodeData?.(node.id, {
                    role: 'house',
                    alternatorAmps: undefined,
                    vehicleBaseLoadAmps: undefined,
                    smartAlternator: undefined,
                  });
                }}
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

export function InverterInspector({
  node,
  onUpdateNodeData,
  nodes,
  edges,
  dcIslandModel,
}: {
  node: InspectorNode<'inverter'>;
  onUpdateNodeData?: InspectorUpdate;
  nodes?: PlannerFlowNode[];
  edges?: Edge[];
  dcIslandModel?: DcVoltageIslandModel;
}) {
  const consumerNodes = React.useMemo(() => {
    return nodes?.filter((n) => n.type === 'consumer230v') || [];
  }, [nodes]);

  const effectiveIslandModel = useDcIslandVoltage(nodes, edges, dcIslandModel);
  const sysVoltage = React.useMemo(() => {
    const resolved = resolveInspectorNodeDcVoltage(node.id, effectiveIslandModel, nodes);
    if (resolved !== undefined) return resolved;
    const hasAssignedIsland =
      effectiveIslandModel.islandIdByNodeId.has(node.id) ||
      effectiveIslandModel.converterOutputIslandId.has(node.id);
    return hasAssignedIsland ? undefined : getSystemVoltage([]);
  }, [node.id, effectiveIslandModel, nodes]);
  const resolvedEfficiency = resolveConverterEfficiency('inverter', node.data?.efficiency);
  const resolvedChargerEfficiency = resolveConverterEfficiency(
    'inverterCharger',
    node.data?.chargerEfficiency
  );

  // AUD-005: dieselbe Auswahl, die Karten-Badge und Dashboard-Überlastwarnung
  // auswerten — hier nur angezeigt, nicht in die Kabelauslegung gerechnet.
  const concurrentSizing = React.useMemo(() => {
    if (sysVoltage === undefined || sysVoltage <= 0) return null;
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
      systemVoltageV: sysVoltage,
      efficiency: resolvedEfficiency.fraction,
    });
  }, [consumerNodes, node.data?.concurrentDevices, sysVoltage, resolvedEfficiency.fraction]);

  const continuousOverload = React.useMemo(
    () => evaluateAcConverterContinuousOverload(node, consumerNodes),
    [node, consumerNodes]
  );

  const selectedWatts = continuousOverload.selectedWatts;
  const validContinuousPower = continuousOverload.continuousPower;
  const continuousExceeded = continuousOverload.isOverloaded;
  const peakSurgeWatts = concurrentSizing?.peakSurgeWatts ?? 0;
  const surgePower =
    typeof node.data?.surgePower === 'number' &&
    Number.isFinite(node.data.surgePower) &&
    node.data.surgePower > 0
      ? node.data.surgePower
      : undefined;
  const surgeExceeded = surgePower !== undefined && peakSurgeWatts > surgePower + 1e-9;

  const currentPowerW = Number(node.data?.continuousPower ?? node.data?.watts ?? 0) || 0;
  const floorVoltage =
    sysVoltage !== undefined && sysVoltage > 0
      ? Math.max(1, sysVoltage * VDE_DISCHARGE_VOLTAGE_FACTOR)
      : undefined;
  const dcInputAmps =
    floorVoltage !== undefined
      ? calculateInverterDcInputCurrent(currentPowerW, floorVoltage, node.data?.efficiency)
      : undefined;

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
            value={node.data?.continuousPower ?? node.data?.watts ?? 0}
            rules={buildSchemaRules('inverter', 'continuousPower', 'W', { strictlyPositive: true })}
            onValidChange={handlePowerChange}
            footer={
              <>
                {dcInputAmps !== undefined && dcInputAmps > 0 && sysVoltage !== undefined && (
                  <span className="insp-field__mono">
                    DC-Eingangsstrom ≈ {dcInputAmps.toFixed(1).replace('.', ',')} A (bei{' '}
                    {sysVoltage.toFixed(1).replace(/\.0$/, '').replace('.', ',')} V Systemspannung)
                  </span>
                )}
                {/* M19 (Layout-Runde 27.10.2026): `.warn-card` ist eine Flex-Zeile
                    — jeder direkte Textknoten wird darin zum eigenen Flex-Item,
                    und der Hinweis zerfiel in zwei Spalten. Ein einziges `p` hält
                    den Absatz zusammen. */}
                {dcInputAmps !== undefined && dcInputAmps > singleConductorLimit.deratedAmpacityA && (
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
                onChange={(e) =>
                  onUpdateNodeData?.(
                    node.id,
                    e.target.checked
                      ? { hasTransferSwitch: true }
                      : { hasTransferSwitch: false, transferSwitchAmps: undefined }
                  )
                }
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
          {node.data?.hasTransferSwitch === true && (
            <TransferSwitchAmpsField
              nodeId={node.id}
              nodeType="inverter"
              value={node.data?.transferSwitchAmps}
              label="Transferschalter-Nennstrom (A)"
              placeholder="optional (z. B. 16 oder 32)"
              onUpdateNodeData={onUpdateNodeData}
            />
          )}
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
                  Ausgewählt:{' '}
                  <strong
                    className={continuousExceeded ? 'font-medium text-signal' : 'font-medium text-foreground'}
                  >
                    {selectedWatts} W
                  </strong>
                  {validContinuousPower !== null && <> von dauerhaft {validContinuousPower} W</>}
                </p>
                {continuousExceeded && validContinuousPower !== null && (
                  <div
                    className="warn-card warn-card-critical mt-1 p-2 text-xs leading-relaxed"
                    data-testid="inverter-continuous-overload-warning"
                  >
                    <p>
                      Die gewählte Dauerlast ({Math.round(selectedWatts)} W) überschreitet die Dauerleistung
                      des Wechselrichters ({Math.round(validContinuousPower)} W).
                    </p>
                  </div>
                )}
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
