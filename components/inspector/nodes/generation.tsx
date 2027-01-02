import React from 'react';
import type { Edge } from '@xyflow/react';
import {
  resolveDcdcSideVoltages,
  type DcVoltageIslandModel,
} from '../../../lib/electricalGraph/dcVoltageIslands';
import { buildSchemaRules, COMMON_RULES, type ValidationRule } from '../../ui/ValidatingInput';
import { InspectorField, InspectorNumberField } from '../InspectorField';
import { InspectorSection } from '../InspectorSection';
import { RcdTypeSelectField } from '../ProtectionControls';
import {
  calculateBoosterInputCurrent,
  isDcdcControlSignal,
  recommendMinimumFuseAmps,
  type DcdcControlSignal,
} from '../../../lib/alternator';
import {
  buildSolarElectricPatch,
  SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET,
  solarTempCoefficientPerKelvin,
} from '../../../lib/solar';
import { UPSTREAM_IMPEDANCE_ASSUMPTION_OHM } from '../../../lib/acProtection';
import {
  DEFAULT_CONVERTER_EFFICIENCY_PERCENT,
  resolveConverterEfficiency,
} from '../../../lib/domain/converterEfficiency';
import { getSystemVoltage } from '../../../lib/vde-standards';
import type { PlannerFlowNode } from '../../nodes/types';
import { type InspectorNode, type InspectorUpdate, AcSourceSelector } from './shared';

const DCDC_CONTROL_SIGNAL_OPTIONS: ReadonlyArray<{ value: DcdcControlSignal; label: string }> = [
  { value: 'dplus', label: 'D+ Signal (Lichtmaschine)' },
  { value: 'ign', label: 'Zündplus (IGN / Klemme 15)' },
  { value: 'voltage', label: 'Spannungserkennung' },
  { value: 'none', label: 'Kein Steuersignal' },
];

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
  const dcdcOutputAmps =
    node.type === 'dcdcCharger' &&
    typeof node.data?.amps === 'number' &&
    Number.isFinite(node.data.amps) &&
    node.data.amps > 0
      ? node.data.amps
      : 0;

  const dcdcReadout = React.useMemo(() => {
    if (node.type !== 'dcdcCharger' || dcdcOutputAmps <= 0) return null;
    const systemVoltageV = nodes && nodes.length > 0 ? getSystemVoltage(nodes) : 12.8;
    const sideVoltages = resolveDcdcSideVoltages(node.id, nodes ?? [], edges, systemVoltageV, dcIslandModel);
    if (!sideVoltages) return null;
    const { vIn, vOut } = sideVoltages;
    const inputAmps = calculateBoosterInputCurrent({
      outputAmps: dcdcOutputAmps,
      efficiency: node.data?.efficiency,
      vIn,
      vOut,
    });
    return {
      vIn,
      vOut,
      inputAmps,
      outputAmps: dcdcOutputAmps,
      inputFuseA: recommendMinimumFuseAmps(inputAmps),
      outputFuseA: recommendMinimumFuseAmps(dcdcOutputAmps),
    };
  }, [node, nodes, edges, dcIslandModel, dcdcOutputAmps]);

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
            <>
              <InspectorNumberField
                id={`${node.id}-outputVoltageV`}
                label="Ausgangsspannung (V)"
                help="Optionale Nenn-Ausgangsspannung für batterielose Verbraucherkreise (z. B. 12 V oder 24 V). Bei variablen Lichtmaschinen-Ladern für Powerstations leer lassen."
                min="0"
                max="1000"
                step="0.1"
                isFloat={true}
                allowEmpty
                value={node.data?.outputVoltageV ?? ''}
                placeholder="optional (z. B. 12)"
                rules={buildSchemaRules('dcdcCharger', 'outputVoltageV', 'V')}
                onValidChange={(val) => onUpdateNodeData?.(node.id, { outputVoltageV: val })}
                onEmptyChange={() => onUpdateNodeData?.(node.id, { outputVoltageV: undefined })}
              />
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
            </>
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
                    <div className="text-xs text-ink-soft">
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
                    <div className="text-xs text-ink-soft">
                      Mindest-Sicherung:{' '}
                      <span className="font-mono font-semibold text-ink">{dcdcReadout.outputFuseA} A</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          {node.type === 'dcdcCharger' && dcdcOutputAmps > 0 && !dcdcReadout && (
            <div
              className="warn-card warn-card-info flex-col gap-1.5 p-3"
              data-testid="dcdc-readout-missing-hint"
            >
              <h4 className="kicker text-warn-info">Ein- &amp; Ausgangsstrom</h4>
              <p className="text-xs text-ink-soft">
                Spannung nicht eindeutig bestimmbar — bitte oben eine Ausgangsspannung (V) angeben oder die
                Batteriespannung an Eingang und Ausgang prüfen.
              </p>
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
            onValidChange={(val) =>
              onUpdateNodeData?.(node.id, buildSolarElectricPatch(node.data, 'watts', val))
            }
          />
          <InspectorNumberField
            id={`${node.id}-voltage`}
            label="Arbeitsspannung (V)"
            min="0"
            step="0.1"
            isFloat={true}
            value={node.data?.vmp ?? node.data?.voltage ?? 0}
            rules={buildSchemaRules('solar', 'vmp', 'V', { strictlyPositive: true })}
            onValidChange={(val) =>
              onUpdateNodeData?.(node.id, buildSolarElectricPatch(node.data, 'vmp', val))
            }
          />
          <InspectorNumberField
            id={`${node.id}-ampsSolar`}
            label="Strom (A)"
            min="0"
            step="0.1"
            isFloat={true}
            value={node.data?.amps || 0}
            rules={buildSchemaRules('solar', 'amps', 'A', { strictlyPositive: true })}
            onValidChange={(val) =>
              onUpdateNodeData?.(node.id, buildSolarElectricPatch(node.data, 'amps', val))
            }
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
