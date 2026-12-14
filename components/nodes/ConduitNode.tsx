'use client';
import React, { useContext, useMemo } from 'react';
import { Handle, Position, useEdges } from '@xyflow/react';
import type { ConduitNodeData } from './types';
import { type CableEdgeData } from '../edges/CableEdge';
import { conduitFillOutcome, type ConduitFillOutcome } from '@/lib/verify';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';

/**
 * Füllgrad-Anzeige — gerechnet von der Verifikations-Engine.
 *
 * Die Karte rechnet NICHTS selbst: Sie sammelt die Querschnitte der
 * zugeordneten Kabel (so, wie sie im Plan stehen) und lässt
 * `conduitFillOutcome` entscheiden, was daraus folgt. Damit zeigt die Karte
 * dieselbe Zahl wie die Warn-Zentrale und die Prüfung — eine Quelle.
 *
 * Vorher stand hier ein Ersatzwert: Fehlte `crossSection`, rechnete die Karte
 * stillschweigend mit 2,5 mm² weiter und zeigte einen Füllgrad, den niemand
 * gemessen hatte. Ist der Rohrtyp unbekannt oder fehlt einem zugeordneten
 * Kabel der Querschnitt, steht jetzt „nicht bewertet“ mit Begründung statt
 * einer erfundenen Prozentzahl (Regel M — keine stille Annahme).
 */
const ConduitNode = function ({
  id,
  data,
  selected,
}: {
  id: string;
  data: ConduitNodeData;
  selected?: boolean;
}) {
  const designators = useContext(DesignatorContext);
  const edges = useEdges();

  /** Rohrtyp, wie er im Plan steht — fehlt er, wird NICHTS angenommen. */
  const declaredType =
    typeof data.conduitType === 'string' && data.conduitType.trim() !== '' ? data.conduitType : null;
  // Referenzstabil über Renders mit gleichem data.assignedEdges — ohne dieses
  // Memo wäre das Füllgrad-Memo bei jedem Render invalidiert (neues []-Array).
  const assignedEdgeIds: readonly unknown[] = useMemo(
    () => (Array.isArray(data.assignedEdges) ? data.assignedEdges : []),
    [data.assignedEdges]
  );

  const fill: ConduitFillOutcome = useMemo(() => {
    const validEdgeIds = assignedEdgeIds.filter(
      (edgeId): edgeId is string => typeof edgeId === 'string' && edgeId.trim().length > 0
    );
    const uniqueEdgeIds = new Set(validEdgeIds);
    const duplicateReferenceCount = validEdgeIds.length - uniqueEdgeIds.size;
    const invalidEntryCount = assignedEdgeIds.length - validEdgeIds.length;
    const presentEdgeIds = new Set(edges.map((edge) => edge.id));
    const unresolvedAssignmentCount = [...uniqueEdgeIds].filter(
      (edgeId) => !presentEdgeIds.has(edgeId)
    ).length;
    const assignedEdgeIdsSet = uniqueEdgeIds;
    // Persistenzgrenze: `crossSection` kommt aus dem Store. Fehlt oder taugt
    // der Wert nicht, wird er als FEHLEND übergeben — nicht ersetzt.
    const crossSections: Array<number | null> = edges
      .filter((e) => assignedEdgeIdsSet.has(e.id))
      .map((edge) => {
        const raw = (edge.data as CableEdgeData | undefined)?.crossSection;
        return typeof raw === 'number' ? raw : null;
      });

    return conduitFillOutcome(
      declaredType,
      crossSections,
      unresolvedAssignmentCount,
      duplicateReferenceCount + invalidEntryCount
    );
  }, [declaredType, assignedEdgeIds, edges]);

  const overfilled = fill.kind === 'known' && fill.overfilled;
  const percentage = fill.kind === 'known' ? fill.percent : null;

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-64 p-3 ${overfilled ? 'node-card--error' : ''} ${overfilled ? 'de-node-card--error bg-warn-critical-bg' : ''} ${
        selected ? 'node-card--selected' : ''
      } ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="conduit" dinCode={resolvedDesignator(designators, id, data)} />

      <div
        className="mb-2 text-center text-sm font-bold text-foreground"
        title={`${data.label || 'Leerrohr'} (${declaredType ?? 'Typ nicht angegeben'})`}
      >
        {data.label || 'Leerrohr'} ({declaredType ?? 'Typ nicht angegeben'})
      </div>

      <div className="measure mb-2 text-xs text-muted-foreground">
        Zugewiesene Kabel: {assignedEdgeIds.length}
      </div>

      <div className="mb-2 h-2.5 w-full overflow-hidden rounded-full border border-border bg-accent">
        <div
          className={`h-2.5 rounded-full transition-all duration-300 ${overfilled ? 'bg-warn-critical' : 'bg-moss'}`}
          style={{ width: `${percentage === null ? 0 : Math.min(percentage, 100)}%` }}
        />
      </div>

      <div className="mb-2 text-right font-mono text-xs">
        {percentage === null
          ? 'Füllgrad: nicht bewertet'
          : `Füllgrad: ${percentage.toFixed(1).replace('.', ',')}%`}
      </div>

      {overfilled && (
        <div className="mt-2 rounded bg-warn-critical p-2 text-xs leading-tight font-bold text-on-signal">
          Kanal überfüllt! Gefahr durch Hitzestau in der Kabelbündelung.
          {fill.kind === 'known' && fill.recommendedType ? (
            <span className="mt-1 block">Bitte mindestens {fill.recommendedType} Rohr verwenden.</span>
          ) : (
            <span className="mt-1 block">Bitte ein größeres Leerrohr verwenden.</span>
          )}
        </div>
      )}

      {fill.kind === 'unknown-type' && (
        <div className="mt-2 rounded border border-border bg-accent p-2 text-xs leading-tight text-muted-foreground">
          {declaredType === null
            ? 'Für dieses Leerrohr ist kein Typ hinterlegt — der Füllgrad lässt sich nicht bestimmen.'
            : `Für den Typ „${declaredType}“ gibt es keinen Innendurchmesser in der Tabelle (EN 20, EN 25, EN 32, EN 40, EN 50) — der Füllgrad lässt sich nicht bestimmen.`}
        </div>
      )}

      {fill.kind === 'missing-assignment' && (
        <div className="mt-2 rounded border border-border bg-accent p-2 text-xs leading-tight text-muted-foreground">
          Keine vorhandenen Kabel zugeordnet — der Füllgrad wird deshalb nicht bewertet.
        </div>
      )}

      {fill.kind === 'invalid-assignment' && (
        <div className="mt-2 rounded border border-border bg-accent p-2 text-xs leading-tight text-muted-foreground">
          {fill.count} doppelte oder leere/ungültige Kabelzuordnung(en) — Zuordnung prüfen, Füllgrad nicht
          bewertet.
          {fill.unresolvedCount > 0 &&
            ` ${fill.unresolvedCount} weitere eindeutige ID(s) verweisen auf keine vorhandene Kante.`}
        </div>
      )}

      {fill.kind === 'unresolved-assignment' && (
        <div className="mt-2 rounded border border-border bg-accent p-2 text-xs leading-tight text-muted-foreground">
          Mindestens eine Kabelzuordnung verweist auf eine fehlende Kante — Zuordnung prüfen, Füllgrad nicht
          bewertet.
        </div>
      )}

      {fill.kind === 'unknown-cross-section' && (
        <div className="mt-2 rounded border border-border bg-accent p-2 text-xs leading-tight text-muted-foreground">
          Für diesen Querschnitt ist kein Außendurchmesser hinterlegt — der Füllgrad wird nicht geschätzt.
        </div>
      )}

      {fill.kind === 'missing-cross-section' && (
        <div className="mt-2 rounded border border-border bg-accent p-2 text-xs leading-tight text-muted-foreground">
          Einem zugeordneten Kabel fehlt der Querschnitt — der Füllgrad wäre geraten und wird deshalb nicht
          angezeigt.
        </div>
      )}

      {/* Handles are required by ReactFlow even if we don't connect them explicitly */}
      <Handle type="source" position={Position.Right} id="out" style={{ opacity: 0 }} isConnectable={false} />
      <Handle type="target" position={Position.Left} id="in" style={{ opacity: 0 }} isConnectable={false} />
    </div>
  );
};

export default React.memo(ConduitNode);
