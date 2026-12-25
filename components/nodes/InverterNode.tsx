'use client';
import React, { useContext, useMemo } from 'react';
import { Handle, Position, useNodes, type Node } from '@xyflow/react';
import { type InverterNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { type CommonNodeData } from './types';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { formatNumberDe } from './formatNumber';
import { getDisplaySystemVoltage } from '../planner/utils/systemVoltageLabel';

const InverterNode = function ({ id, data, isConnectable, selected }: PlannerNodeProps<InverterNodeData>) {
  const { editingField, tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);

  // v12: `useNodes` ist über den NODE-Typ generisch, nicht über die Datenform.
  const nodes = useNodes<Node<CommonNodeData>>();
  const dcInputVoltage = useMemo(() => getDisplaySystemVoltage(nodes), [nodes]);

  const overloadStats = useMemo(() => {
    const concurrentDevices = data.concurrentDevices || [];
    const continuousPower = data.continuousPower || 0;

    let totalWatts = 0;
    const deviceSet = new Set(concurrentDevices);
    nodes.forEach((n) => {
      if (n.type === 'consumer230v' && deviceSet.has(n.id)) {
        totalWatts += n.data?.watts || 0;
      }
    });

    return {
      isOverloaded: continuousPower > 0 && totalWatts > continuousPower,
      totalWatts,
      continuousPower,
    };
  }, [nodes, data.concurrentDevices, data.continuousPower]);

  const chargerAmps =
    typeof data.chargerAmps === 'number' && Number.isFinite(data.chargerAmps) && data.chargerAmps > 0
      ? data.chargerAmps
      : 0;
  const transferSwitchAmps =
    typeof data.transferSwitchAmps === 'number' &&
    Number.isFinite(data.transferSwitchAmps) &&
    data.transferSwitchAmps > 0
      ? data.transferSwitchAmps
      : 0;
  const isCombi = chargerAmps > 0 || data.hasTransferSwitch === true;

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-48 p-3 ${overloadStats.isOverloaded ? 'node-card--error' : ''} ${overloadStats.isOverloaded ? 'de-node-card--error bg-warn-critical-bg' : ''} ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="inverter" dinCode={resolvedDesignator(designators, id, data)} />
      {editingField === 'label' ? (
        <input
          autoFocus
          className="mb-2 min-h-11 w-full rounded border border-border px-1 text-center text-sm font-bold"
          value={tempValue}
          onChange={(e) => setTempValue(e.target.value)}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
      ) : (
        <div
          className="mb-2 cursor-text text-center text-sm font-bold"
          onDoubleClick={() => handleDoubleClick('label', data.label || 'Wechselrichter')}
          title={data.label || 'Wechselrichter'}
        >
          {data.label || 'Wechselrichter'}
        </div>
      )}
      {isCombi && (
        <div
          data-testid="inverter-combi-badge"
          className="mb-2 rounded border border-border bg-secondary px-1.5 py-0.5 text-center text-[11px] font-semibold text-foreground"
        >
          Kombi
          {chargerAmps > 0 ? ` · ${formatNumberDe(chargerAmps)} A Lader` : ''}
          {data.hasTransferSwitch
            ? transferSwitchAmps > 0
              ? ` · ${formatNumberDe(transferSwitchAmps)} A ATS`
              : ' · ATS'
            : ''}
        </div>
      )}
      <div className="measure flex flex-col gap-1 text-xs text-muted-foreground">
        <div>{dcInputVoltage} V Eingang / 230 V Ausgang</div>
        <div className="measure text-xs text-muted-foreground">230-V-Eingang oben</div>
        <div>Effizienz: 85%</div>
        {overloadStats.continuousPower > 0 && (
          <div>Leistung: {formatNumberDe(overloadStats.continuousPower)} W</div>
        )}
      </div>

      {overloadStats.isOverloaded && (
        // AUD-005: Der Badge rechnete mit der AUSWAHL „gleichzeitige Nutzung",
        // sprach aber von „angeschlossenen" Geräten. Kabel und Schutz werden
        // für die volle Insel ausgelegt — der Text trennt das jetzt sauber.
        <div
          className="mt-2 rounded bg-destructive p-1 text-center text-xs leading-tight font-bold text-on-signal"
          title={`Gleichzeitig ausgewählt: ${overloadStats.totalWatts} W · Dauerleistung: ${overloadStats.continuousPower} W`}
        >
          Überlastung! Zu schwach für die gleichzeitig ausgewählten Geräte.
        </div>
      )}

      <Handle
        type="target"
        position={Position.Top}
        id="ac_in"
        isConnectable={isConnectable}
        style={{
          background: 'transparent',
          border: 'none',
          width: '24px',
          height: '24px',
          zIndex: 10,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <div
          style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: 'var(--wire-ac)',
            pointerEvents: 'none',
          }}
        />
      </Handle>
      <Handle
        type="target"
        position={Position.Left}
        id="plus"
        isConnectable={isConnectable}
        style={{
          background: 'transparent',
          border: 'none',
          width: '24px',
          height: '24px',
          zIndex: 10,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          top: '30%',
        }}
      >
        <div
          style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: 'var(--wire-dc)',
            pointerEvents: 'none',
          }}
        />
      </Handle>
      <Handle
        type="target"
        position={Position.Left}
        id="minus"
        isConnectable={isConnectable}
        style={{
          background: 'transparent',
          border: 'none',
          width: '24px',
          height: '24px',
          zIndex: 10,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          top: '70%',
        }}
      >
        <div
          style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: 'var(--wire-dc-minus)',
            pointerEvents: 'none',
          }}
        />
      </Handle>
      <Handle
        type="source"
        position={Position.Right}
        id="plus"
        isConnectable={isConnectable}
        style={{
          background: 'transparent',
          border: 'none',
          width: '24px',
          height: '24px',
          zIndex: 10,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          top: '50%',
        }}
      >
        <div
          style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: 'var(--wire-dc)',
            pointerEvents: 'none',
          }}
        />
      </Handle>
    </div>
  );
};
export default React.memo(InverterNode);
