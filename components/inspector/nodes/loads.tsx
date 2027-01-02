import { buildSchemaRules, COMMON_RULES, type ValidationRule } from '../../ui/ValidatingInput';
import { InspectorField, InspectorNumberField } from '../InspectorField';
import { InspectorSection } from '../InspectorSection';
import { QUALIFIED_PERSONNEL_NOTICE } from '../../../lib/verify/acScope';
import type { LoadClass } from '../../../lib/verify/types';
import {
  INVERTER_LOAD_CATEGORIES,
  INVERTER_SURGE_MULTIPLIER_MAX,
  INVERTER_SURGE_MULTIPLIER_MIN,
  isInverterLoadCategory,
  LOAD_CATEGORY_LABELS,
  LOAD_CATEGORY_SURGE_MULTIPLIERS,
  type InverterLoadCategory,
} from '../../../lib/inverterSizing';
import type { PlannerFlowNode } from '../../nodes/types';
import { type InspectorNode, type InspectorUpdate, AcSourceSelector } from './shared';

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
