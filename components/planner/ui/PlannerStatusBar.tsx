'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useReactFlow, useStore as useFlowStore } from '@xyflow/react';
import { useShallow } from 'zustand/react/shallow';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { PLANNER_SNAP_GRID } from '../constants';
import { usePlannerFindingCounts } from '../hooks/usePlannerValidation';
import { getSystemVoltage } from '../utils/voltage';
import { classifySystemVoltage } from '../../../lib/electricalGraph/powerSystem';
import { verifyWaterPlan } from '../../../lib/water';

export interface PlannerStatusBarProps {
  /** Optionaler Canvas-Zoomfaktor (1 = 100 %) für isolierte Tests; ohne Angabe live aus React Flow. */
  zoom?: number;
}

function LiveZoomReadout() {
  const zoom = useFlowStore((state) => state.transform[2] ?? 1);
  return <span>Zoom {Math.round(zoom * 100)} %</span>;
}

/**
 * Statuszeile des Planers — der technische Zustand in einer Zeile.
 *
 * Aufbau wie in Konstruktionswerkzeugen: links der Planumfang und die Domäne,
 * in der Mitte Raster/Zoom/Snap, rechts der Prüfstatus; ganz rechts der Cursor.
 * Die Koordinaten werden bewusst per `textContent` direkt in den DOM
 * geschrieben statt über React-State: Ein `mousemove`-State würde bei jeder
 * Mausbewegung den gesamten Canvas neu rendern.
 *
 * `aria-hidden`: Alles, was hier steht, ist redundant — Prüfstatus kommt aus der
 * Warnzentrale (Live-Region), Umfang und Speicherzustand aus der Menüleiste.
 * Rollende Koordinaten und doppelte Ansagen wären für Screenreader-Rauschen.
 */
export function PlannerStatusBar({ zoom }: PlannerStatusBarProps) {
  const coordsRef = useRef<HTMLSpanElement>(null);
  const { screenToFlowPosition } = useReactFlow();
  const {
    viewMode,
    planView,
    nodeCount,
    edgeCount,
    electricalRevision,
    contentRevision,
    fallbackNodes,
    fallbackWaterNodes,
    fallbackWaterEdges,
  } = usePlannerStore(
    useShallow((state) => {
      const isWater = state.viewMode === 'water';
      const hasElectricalRev = typeof state.electricalRevision === 'number';
      const hasContentRev = typeof state.contentRevision === 'number';
      return {
        viewMode: state.viewMode,
        planView: state.planView ?? 'detail',
        nodeCount: isWater ? (state.waterNodes?.length ?? 0) : (state.nodes?.length ?? 0),
        edgeCount: isWater ? (state.waterEdges?.length ?? 0) : (state.edges?.length ?? 0),
        electricalRevision: state.electricalRevision,
        contentRevision: state.contentRevision,
        fallbackNodes: hasElectricalRev ? null : (state.nodes ?? []),
        fallbackWaterNodes: hasContentRev ? null : (state.waterNodes ?? []),
        fallbackWaterEdges: hasContentRev ? null : (state.waterEdges ?? []),
      };
    })
  );
  const isCircuitsView = viewMode === 'electric' && planView === 'circuits';
  const sysVoltage = useMemo(() => {
    const nodes = fallbackNodes ?? usePlannerStore.getState().nodes ?? [];
    return getSystemVoltage(nodes);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Systemspannung wird gezielt bei Änderungen von electricalRevision (bzw. fallbackNodes in Teil-Mocks) neu abgeleitet.
  }, [electricalRevision, fallbackNodes]);
  const dcLabel = useMemo(() => {
    const vClass = classifySystemVoltage(sysVoltage);
    const resolvedDcLabel = vClass === '24V' ? '24 V' : vClass === '48V' ? '48 V' : '12 V';
    return `${resolvedDcLabel} / 230 V`;
  }, [sysVoltage]);
  const waterSummary = useMemo(() => {
    if (viewMode !== 'water') return null;
    const state = usePlannerStore.getState();
    return verifyWaterPlan({
      waterNodes: fallbackWaterNodes ?? state.waterNodes ?? [],
      waterEdges: fallbackWaterEdges ?? state.waterEdges ?? [],
      electricNodes: fallbackNodes ?? state.nodes ?? [],
      systemVoltage: sysVoltage,
    }).summary;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Hydraulik-Zusammenfassung wird gezielt bei Änderungen von contentRevision / viewMode / sysVoltage neu berechnet.
  }, [
    viewMode,
    contentRevision,
    nodeCount,
    edgeCount,
    fallbackWaterNodes,
    fallbackWaterEdges,
    fallbackNodes,
    sysVoltage,
  ]);
  const {
    critical: criticalCount,
    warning: warningCount,
    info: hintCount,
    routingFindings,
    hasRoutingFinding,
  } = usePlannerFindingCounts({ includeRouting: viewMode !== 'water' });

  useEffect(() => {
    if (isCircuitsView) return;
    const onPointerMove = (event: PointerEvent) => {
      const el = coordsRef.current;
      if (!el || typeof screenToFlowPosition !== 'function') return;
      const { x, y } = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      el.textContent = `x ${Math.round(x)} · y ${Math.round(y)}`;
    };
    window.addEventListener('pointermove', onPointerMove);
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, [isCircuitsView, screenToFlowPosition]);

  const gridMm = PLANNER_SNAP_GRID[0];

  return (
    <div
      data-testid="planner-statusbar"
      className="planner-statusbar cad-statusbar"
      aria-hidden="true"
      role="presentation"
    >
      {/* Erstes Kind bleibt der Koordinaten-Span (Vertrag des Komponententests
          und der Ort, an dem der Zeigerwert ohne Re-render landet). */}
      {/* Die Zeigerkoordinaten gibt es erst ab 1024 px: Die Zeile hatte sonst
          539 px Inhalt in einem 375-px-Fenster (gemessen 2026-10-14) und war
          zusätzlich eine waagerechte Scroll-Fläche mit versteckter Leiste —
          der Prüfstand am rechten Rand lag außerhalb des Bildes. */}
      {!isCircuitsView && (
        <>
          <span
            ref={coordsRef}
            data-testid="statusbar-coords"
            className="cad-statusbar__opt cad-statusbar__opt--coords"
          >
            x — · y —
          </span>
          <span className="cad-statusbar__sep cad-statusbar__opt cad-statusbar__opt--coords" />
        </>
      )}
      <span>
        {/* Unter 360 px ist „15 Bauteile · 23 Leitungen“ 150 px Text in einer
            Zeile, die nur 320 px hat (gemessen: Zeile 355 px, rechter Rand
            abgeschnitten). Dann steht dort die Kurzform. Beide Fassungen
            liegen im DOM — die lange bleibt der Vertrag von
            `PlannerStatusBar.test.tsx` (Testing Library findet auch
            ausgeblendete Elemente), die kurze ist eine Anzeige-Variante. */}
        <span className="cad-statusbar__long">
          {nodeCount} {nodeCount === 1 ? 'Bauteil' : 'Bauteile'} · {edgeCount}{' '}
          {edgeCount === 1 ? 'Leitung' : 'Leitungen'}
        </span>{' '}
        <span className="cad-statusbar__short">
          {nodeCount} Bt · {edgeCount} Lt
        </span>
      </span>
      {/* Eine Rangfolge statt waagerechtem Scrollen: Der Planumfang und die
          Zoomstufe stehen immer, der Prüfstand am rechten Rand ebenfalls (er
          ist die sicherheitsrelevante Aussage). Domäne, Raster und Snap kommen
          erst ab 1280 px dazu — dort ist die Zeile 1032 px breit und passt
          (gemessen), darunter bliebe der Prüfstand unsichtbar. */}
      <span className="cad-statusbar__sep cad-statusbar__opt cad-statusbar__opt--facts" />
      <span className="cad-statusbar__opt cad-statusbar__opt--facts">
        {viewMode === 'water' ? 'Brauch-/Grauwasser' : dcLabel}
      </span>
      {!isCircuitsView && (
        <>
          <span className="cad-statusbar__sep cad-statusbar__opt cad-statusbar__opt--facts" />
          <span className="cad-statusbar__opt cad-statusbar__opt--facts">Raster {gridMm} mm</span>
          <span className="cad-statusbar__sep cad-statusbar__opt cad-statusbar__opt--facts" />
          {zoom !== undefined ? <span>Zoom {Math.round(zoom * 100)} %</span> : <LiveZoomReadout />}
          <span className="cad-statusbar__sep cad-statusbar__opt cad-statusbar__opt--facts" />
          <span className="cad-statusbar__opt cad-statusbar__opt--facts">Snap aktiv</span>
        </>
      )}
      <span className="cad-statusbar__sep" />
      {viewMode === 'water' ? (
        <span className="inline-flex items-center gap-1.5" data-testid="statusbar-water-summary">
          {waterSummary?.tankRatioPercent !== null && waterSummary?.tankRatioPercent !== undefined && (
            <span className={waterSummary.tankRatioOk ? 'cad-statusbar__ok' : 'text-warning'}>
              Tankverhältnis {waterSummary.tankRatioPercent} % ({waterSummary.tankRatioOk ? 'OK' : '< 70 %'})
            </span>
          )}
          {waterSummary?.frostDrainRequired && (
            <span className={waterSummary.hasFrostDrain ? 'cad-statusbar__ok' : 'text-warning'}>
              · {waterSummary.hasFrostDrain ? 'Frostschutzventil OK' : 'Frostschutz fehlt'}
            </span>
          )}
          {waterSummary?.boilerPressureMismatch && (
            <span className="cad-statusbar__signal">
              · {waterSummary.boilerPressureMismatch.pumpBar.toFixed(1).replace('.', ',')} bar &gt; Boiler{' '}
              {waterSummary.boilerPressureMismatch.boilerMaxBar.toFixed(1).replace('.', ',')} bar
            </span>
          )}
          {!waterSummary?.boilerPressureMismatch &&
            (criticalCount > 0 ? (
              <span className="cad-statusbar__signal">· {criticalCount} kritisch</span>
            ) : warningCount > 0 ? (
              <span className="text-warning">
                · {warningCount} {warningCount === 1 ? 'Warnung' : 'Warnungen'}
              </span>
            ) : hintCount > 0 ? (
              <span className="text-ink-soft">
                · {hintCount} {hintCount === 1 ? 'Hinweis' : 'Hinweise'}
              </span>
            ) : (
              <span className="cad-statusbar__ok">· Hydraulik OK</span>
            ))}
          {waterSummary && waterSummary.syncedLoadAhPerDay > 0 && (
            <span className="hidden font-mono text-ink-soft xl:inline" data-testid="statusbar-water-sync">
              · +{waterSummary.syncedLoadAhPerDay.toFixed(1).replace('.', ',')} Ah/Tag
            </span>
          )}
        </span>
      ) : criticalCount > 0 ? (
        <span className="cad-statusbar__signal">
          {criticalCount} kritisch
          <span className="hidden md:inline">
            {' '}
            · {warningCount} {warningCount === 1 ? 'Warnung' : 'Warnungen'}
            {hintCount > 0 ? ` · ${hintCount} ${hintCount === 1 ? 'Hinweis' : 'Hinweise'}` : ''}
          </span>
        </span>
      ) : warningCount > 0 ? (
        <span className="text-warning">
          {warningCount} {warningCount === 1 ? 'Warnung' : 'Warnungen'}
          <span className="hidden md:inline">
            {hintCount > 0 ? ` · ${hintCount} ${hintCount === 1 ? 'Hinweis' : 'Hinweise'}` : ''} · kein
            kritischer Fehler
          </span>
        </span>
      ) : hintCount > 0 ? (
        <span className="text-ink-soft">
          Keine Fehler
          <span className="hidden md:inline">
            {' '}
            · {hintCount} {hintCount === 1 ? 'Hinweis' : 'Hinweise'}
          </span>
        </span>
      ) : (
        <span className="cad-statusbar__ok">Keine Fehler</span>
      )}
      {viewMode !== 'water' && hasRoutingFinding && (
        <span className="hidden text-ink-soft md:inline" data-testid="statusbar-routing-count">
          {' '}
          · {routingFindings} im Kabelrouting
        </span>
      )}
    </div>
  );
}
