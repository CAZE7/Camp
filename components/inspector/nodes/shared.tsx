import React from 'react';
import type { Edge } from '@xyflow/react';
import { buildSchemaRules } from '../../ui/ValidatingInput';
import { InspectorField, InspectorNumberField } from '../InspectorField';
import { FUSE_TYPE_LABELS, maxVoltageVOfFuseType, type FuseType } from '../../../lib/shortCircuit';
import type { NodeDataPatch, PlannerFlowNode, PlannerNodeType, TypedNode } from '../../nodes/types';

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

export function underRatedFuseWarningMessage(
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

export function AcSourceSelector({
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

export function TransferSwitchAmpsField({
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
