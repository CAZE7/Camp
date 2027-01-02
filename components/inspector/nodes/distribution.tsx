import {
  ELECTROBLOCK_DEFAULTS,
  normalizeElectroblockShuntRouting,
  normalizeElectroblockTrennrelaisMode,
  type ElectroblockShuntRouting,
  type ElectroblockTrennrelaisMode,
} from '../../../lib/domain/electroblock';
import {
  FUSED_BUSBAR_SLOTS,
  readFusedBusbarSlot,
  type FusedBusbarSlotNumber,
} from '../../../lib/domain/fusedBusbar';
import { buildSchemaRules, COMMON_RULES } from '../../ui/ValidatingInput';
import { InspectorField, InspectorNumberField } from '../InspectorField';
import { InspectorSection } from '../InspectorSection';
import { formatFuseTypeOption } from '../ProtectionControls';
import { getNumericFieldBounds } from '../../../lib/nodeSchema';
import {
  FUSE_TYPE_LABELS,
  FUSE_TYPES,
  isFuseType,
  maxVoltageVOfFuseType,
  type FuseType,
} from '../../../lib/shortCircuit';
import type { PlannerFlowNode } from '../../nodes/types';
import {
  type InspectorNode,
  type InspectorUpdate,
  underRatedFuseWarningMessage,
  AcSourceSelector,
  TransferSwitchAmpsField,
} from './shared';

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

  const railRatingValue =
    typeof node.data?.rating === 'number' && Number.isFinite(node.data.rating) && node.data.rating > 0
      ? node.data.rating
      : '';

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
            allowEmpty
            value={railRatingValue}
            placeholder="z. B. 1000 (Datenblatt)"
            rules={buildSchemaRules('fusedBusbar', 'rating', 'A', { strictlyPositive: true })}
            onValidChange={(value) => onUpdateNodeData?.(node.id, { rating: value })}
            onEmptyChange={() => onUpdateNodeData?.(node.id, { rating: undefined })}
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
            help="DC-Spannungsfestigkeit und Abschaltvermögen der Bauform nach Hersteller-Datenblatt (Standard-ATO/MIDI/MEGA/ANL bis 32 V DC; MRBF bis 58 V; Class T bis 160 V; gPV 10×38 mm bis 1 000 V DC / 10 kA für PV-Stränge 1–30 A). Ohne Bauform oder Datenblattwert bleibt die Kurzschluss-Prüfung offen."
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
            help="Konventioneller Auslösestrom I₂ laut Produktdatenblatt (IEC 60364-4-43). Leer = Produktnorm der Bauform (ATO, gPV und Class T belegt)."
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
      <InspectorSection title="Elektroblock (EBL)" defaultOpen>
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
