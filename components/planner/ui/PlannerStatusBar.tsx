'use client';

import { useEffect, useRef } from 'react';
import { useReactFlow, useStore as useFlowStore } from '@xyflow/react';
import { useShallow } from 'zustand/react/shallow';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { PLANNER_SNAP_GRID } from '../constants';
import { usePlannerFindingCounts } from '../hooks/usePlannerValidation';
import { getSystemVoltage } from '../utils/voltage';
import { classifySystemVoltage } from '../../../lib/electricalGraph/powerSystem';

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
  const { nodeCount, edgeCount, viewMode, planView, dcLabel } = usePlannerStore(
    useShallow((state) => {
      const vClass = classifySystemVoltage(getSystemVoltage(state.nodes));
      const resolvedDcLabel = vClass === '24V' ? '24 V' : vClass === '48V' ? '48 V' : '12 V';
      return {
        nodeCount: state.viewMode === 'water' ? state.waterNodes.length : state.nodes.length,
        edgeCount: state.viewMode === 'water' ? state.waterEdges.length : state.edges.length,
        viewMode: state.viewMode,
        planView: state.planView ?? 'detail',
        dcLabel: `${resolvedDcLabel} / 230 V`,
      };
    })
  );
  const isCircuitsView = viewMode === 'electric' && planView === 'circuits';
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
      {/* AUD-019: Im Wassermodus zeigte die Leiste „Keine Fehler" — aus den
          ELEKTRIK-Warnungen. Das ist eine positive Sicherheitsaussage über
          einen Bereich, den die Engine nicht prüft (nur TOPO-005, die
          Brücke zwischen Elektrik und Fluidik). Der Wasserplan ist eine
          reine Zeichenfläche; die Leiste sagt das jetzt statt zu beruhigen. */}
      {viewMode === 'water' ? (
        <span
          className="cad-statusbar__note"
          data-testid="statusbar-water-no-check"
          title="Der Wasserplan wird nicht fachlich geprüft. Druck, Durchfluss und Querschnitte musst du selbst auslegen; die Prüfregeln gelten für die Elektrik."
        >
          Wasser: keine Prüfung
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
