import React from 'react';
import type { Edge } from '@xyflow/react';
import { formatFixedComma } from '../../nodes/formatNumber';
import { normalizeDisplayVoltage } from '../../planner/utils/systemVoltageLabel';
import type { CableEdgeData } from '../../edges/CableEdge';
import { buildSchemaRules, COMMON_RULES } from '../../ui/ValidatingInput';
import { InspectorField, InspectorNumberField } from '../InspectorField';
import { InspectorSection } from '../InspectorSection';
import { RcdTypeSelectField } from '../ProtectionControls';
import { solarArrayTopologyOf, SOLAR_DESIGN_MIN_TEMPERATURE_C } from '../../../lib/solar';
import { getEdgeDomain } from '../../../lib/electrical';
import { getCableCurrents } from '../../../lib/electricalGraph/currentFlow';
import { QUALIFIED_PERSONNEL_NOTICE } from '../../../lib/verify/acScope';
import { BATTERY_CHEMISTRIES } from '../../../lib/nodeSchema';
import {
  DEFAULT_CONVERTER_EFFICIENCY_PERCENT,
  resolveConverterEfficiency,
} from '../../../lib/domain/converterEfficiency';
import { getSystemVoltage } from '../../../lib/vde-standards';
import {
  effectiveSurgeMultiplier,
  evaluateAcConverterContinuousOverload,
  isInverterLoadCategory,
  sizeInverter,
} from '../../../lib/inverterSizing';
import type { PlannerFlowNode } from '../../nodes/types';
import {
  type InspectorNode,
  type InspectorUpdate,
  AcSourceSelector,
  TransferSwitchAmpsField,
} from './shared';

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

  const continuousOverload = React.useMemo(
    () => evaluateAcConverterContinuousOverload(node, consumerNodes),
    [node, consumerNodes]
  );

  const selectedWatts = continuousOverload.selectedWatts;
  const validContinuousPower = continuousOverload.continuousPower;
  const continuousExceeded = continuousOverload.isOverloaded;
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
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const isPsDcOutPort = (nodeId: string, handleId: string | null | undefined): boolean =>
      nodeId === node.id && (handleId === 'dc_out_plus' || handleId === 'plus');
    const seenEdgeIds = new Set<string>();
    const dcOutEdges = edges.filter((edge) => {
      if (!(isPsDcOutPort(edge.source, edge.sourceHandle) || isPsDcOutPort(edge.target, edge.targetHandle))) {
        return false;
      }
      const edgeData = edge.data as CableEdgeData | undefined;
      const sourceNode = nodeById.get(edge.source);
      const targetNode = nodeById.get(edge.target);
      const domain =
        edgeData?.edgeDomain ??
        getEdgeDomain(sourceNode?.type, targetNode?.type, edge.sourceHandle, edge.targetHandle);
      if (domain === 'AC_230V') return false;
      if (seenEdgeIds.has(edge.id)) return false;
      seenEdgeIds.add(edge.id);
      return true;
    });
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
            rules={buildSchemaRules('powerstation', 'capacityWh', 'Wh', { strictlyPositive: true })}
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
            rules={buildSchemaRules('powerstation', 'maxPvIsc', 'A', { strictlyPositive: true })}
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
            rules={buildSchemaRules('powerstation', 'maxDcInAmps', 'A', { strictlyPositive: true })}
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
            rules={buildSchemaRules('powerstation', 'maxDcOutAmps', 'A', { strictlyPositive: true })}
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
            onValidChange={(val) => onUpdateNodeData?.(node.id, { continuousPower: val, watts: undefined })}
            rules={buildSchemaRules('powerstation', 'continuousPower', 'W', { strictlyPositive: true })}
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
            rules={buildSchemaRules('powerstation', 'surgePower', 'W', { strictlyPositive: true })}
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
            rules={buildSchemaRules('powerstation', 'idleWatts', 'W')}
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
            <span>Integrierter AC-Bypass / USV-Durchleitung</span>
          </label>

          {hasTransferSwitch && (
            <TransferSwitchAmpsField
              nodeId={node.id}
              nodeType="powerstation"
              value={data.transferSwitchAmps}
              label="Transferschalter-Nennstrom (A)"
              placeholder="optional (z. B. 10 oder 16)"
              help="Maximal zulässiger Durchleitungsstrom des integrierten AC-Bypass / USV-Umschalters."
              onUpdateNodeData={onUpdateNodeData}
            />
          )}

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
            rules={buildSchemaRules('powerstation', 'chargerEfficiency', '%')}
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
                    data-testid="powerstation-continuous-overload-warning"
                  >
                    <p>
                      Die gewählte Dauerlast ({Math.round(selectedWatts)} W) überschreitet die Dauerleistung
                      der Powerstation ({Math.round(validContinuousPower)} W).
                    </p>
                  </div>
                )}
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
