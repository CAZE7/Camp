'use client';

import type React from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ReactFlow, Background, Controls, ReactFlowProvider, useReactFlow, type Node } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Button, buttonVariants } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/lib/store';
import { readSavedVehicleTemplateId } from '@/lib/onboardingPlan';
import { vehicleTemplates, DEFAULT_VEHICLE_TEMPLATE } from '@/lib/vehicleTemplates';
import { useDachNodes } from './hooks/useDachNodes';
import { DachPanel } from './components/DachPanel';
import RoofBackgroundNode from '@/components/nodes/RoofBackgroundNode';
import RoofSolarNode from '@/components/nodes/RoofSolarNode';
import RoofWindowNode from '@/components/nodes/RoofWindowNode';
import { type RoofNodeData } from '@/components/nodes/types';
import { SAFE_MARGINS } from './validation';
import { withBauteilAria } from '@/components/planner/utils/bauteilAria';
import { PageShell } from '@/components/brand/PageShell';
import { track } from '@/components/analytics/Analytics';
import { ContentRevisionStamp } from '@/components/seo/ContentRevisionStamp';
import { DACH_CRUMBS } from '@/components/seo/toolCrumbs';
import { Plus, AlertTriangle, CheckCircle2, ArrowRight, Info, X as XIcon } from 'lucide-react';

// Outfit wird lokal über @fontsource-variable/outfit gebündelt.
const outfit = { className: 'font-outfit' };

const nodeTypes = {
  roofBackground: RoofBackgroundNode,
  roofSolar: RoofSolarNode,
  roofWindow: RoofWindowNode,
};

/** Berechnet einen laienverständlichen Text, wenn ein Node außerhalb der Safe
 *  Zone liegt. Rein anzeigend – die Regel-Logik in validation.ts bleibt
 *  unverändert. */
function describeOverrun(node: Node<RoofNodeData>, roofWidthCm: number, roofHeightCm: number): string | null {
  if (!node.data?.isInvalid) return null;
  if (node.type !== 'roofSolar' && node.type !== 'roofWindow') return null;

  const xCm = Math.round(node.position.x / 2);
  const yCm = Math.round(node.position.y / 2);
  const widthCm = Math.round(node.data.width ?? 0);
  const heightCm = Math.round(node.data.height ?? 0);

  const overruns: string[] = [];
  const overFront = SAFE_MARGINS.front - yCm;
  if (overFront > 0)
    overruns.push(`${overFront} cm über die vordere Kante (min. ${SAFE_MARGINS.front} cm Abstand)`);
  const overRear = yCm + heightCm - (roofHeightCm - SAFE_MARGINS.rear);
  if (overRear > 0) overruns.push(`${overRear} cm über die hintere Kante (min. ${SAFE_MARGINS.rear} cm)`);
  const overLeft = SAFE_MARGINS.left - xCm;
  if (overLeft > 0) overruns.push(`${overLeft} cm über die linke Kante (min. ${SAFE_MARGINS.left} cm)`);
  const overRight = xCm + widthCm - (roofWidthCm - SAFE_MARGINS.right);
  if (overRight > 0) overruns.push(`${overRight} cm über die rechte Kante (min. ${SAFE_MARGINS.right} cm)`);

  if (overruns.length === 0) return 'liegt außerhalb der Safe Zone';
  const label = node.data.label || (node.type === 'roofSolar' ? 'Solarpanel' : 'Dachfenster');
  return `${label} ragt ${overruns.join(', ')}.`;
}

function trackDachUsed(): void {
  if (typeof window === 'undefined') return;
  track('calc_used', { calc_name: 'dach', page_path: window.location.pathname });
}

function resolveInitialVehicleId(): string {
  if (typeof window !== 'undefined') {
    const param = new URLSearchParams(window.location.search).get('vehicle');
    if (param && vehicleTemplates.some((v) => v.id === param)) return param;
  }
  const saved = readSavedVehicleTemplateId();
  if (saved) return saved;
  return DEFAULT_VEHICLE_TEMPLATE.id;
}

function DachPlanerInner() {
  const [selectedVehicleId, setSelectedVehicleId] = useState(resolveInitialVehicleId);
  const [onboardingOpen, setOnboardingOpen] = useState(true);
  const sizingHandoff = useAppStore((state) => state.sizingHandoff);
  const selectedVehicle = useMemo(
    () => vehicleTemplates.find((v) => v.id === selectedVehicleId) ?? DEFAULT_VEHICLE_TEMPLATE,
    [selectedVehicleId]
  );

  const {
    nodes,
    setNodes,
    onNodesChange,
    selectedNode,
    updateSelectedNodeWatts,
    updateSelectedNodeWidth,
    updateSelectedNodeHeight,
    updateSelectedNodePosition,
    nudgeSelectedNode,
    totalRoofSolarWatts,
    validateNodes,
    onNodeResize,
    resetToDefaults,
  } = useDachNodes(selectedVehicle, setSelectedVehicleId);

  const { screenToFlowPosition } = useReactFlow();
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const nextNodeSeqRef = useRef(0);

  const roofWidthCm = selectedVehicle.roofWidth * 100;
  const roofHeightCm = selectedVehicle.roofLength * 100;

  const invalidNodes = useMemo(
    () => nodes.filter((n) => n.data?.isInvalid && (n.type === 'roofSolar' || n.type === 'roofWindow')),
    [nodes]
  );

  const overlappingNodes = useMemo(
    () => nodes.filter((n) => n.data?.isOverlapping && (n.type === 'roofSolar' || n.type === 'roofWindow')),
    [nodes]
  );

  const placementCount = useMemo(
    () => nodes.filter((n) => n.type === 'roofSolar' || n.type === 'roofWindow').length,
    [nodes]
  );

  const validSolarPanelCount = useMemo(
    () => nodes.filter((n) => n.type === 'roofSolar' && !n.data?.isInvalid).length,
    [nodes]
  );

  const queuedOtherCount = useMemo(() => {
    let count = 0;
    if (sizingHandoff.battery) count += 1;
    if (sizingHandoff.heater) count += 1;
    if (sizingHandoff.cable) count += 1;
    if (sizingHandoff.voltageDrop) count += 1;
    return count;
  }, [sizingHandoff]);

  const totalHandoffCount = queuedOtherCount + (totalRoofSolarWatts > 0 ? 1 : 0);

  const handleOpenPlannerWithHandoff = useCallback(() => {
    const store = useAppStore.getState();
    store.setCalculatedSolarWatts(totalRoofSolarWatts);
    if (totalRoofSolarWatts > 0) {
      store.setSizingHandoff('roofSolar', {
        totalWatts: totalRoofSolarWatts,
        panelCount: validSolarPanelCount,
        vehicleId: selectedVehicleId,
        updatedAt: Date.now(),
      });
    }
  }, [selectedVehicleId, totalRoofSolarWatts, validSolarPanelCount]);

  // §3.6: Auch der Dachplaner malt React-Flow-Knoten — Name und
  // Rollenbeschreibung gehören an den Knoten, nicht an die Karte.
  const benannteNodes = useMemo(() => nodes.map((node) => withBauteilAria(node)), [nodes]);

  // Onboarding schließt automatisch, sobald der Nutzer platziert hat.
  // AUDIT T1 (react-hooks/set-state-in-effect): Der Abgleich läuft zur
  // Render-Zeit — ein setState im Effekt erzwingt einen zweiten Commit.
  const [syncedPlacementCount, setSyncedPlacementCount] = useState(placementCount);
  if (syncedPlacementCount !== placementCount) {
    setSyncedPlacementCount(placementCount);
    if (placementCount > 0) setOnboardingOpen(false);
  }

  const addNode = useCallback(
    (type: 'roofSolar' | 'roofWindow') => {
      const isSolar = type === 'roofSolar';
      const widthPx = isSolar ? 200 : 80;
      const heightPx = isSolar ? 120 : 80;
      // Freie Position innerhalb der Safe Zone finden — einfacher Offset pro
      // vorhandenem Node vermeidet Übereinanderplatzierung.
      const existing = nodes.filter((n) => n.type === type).length;
      const offset = existing * 20;
      const startX = SAFE_MARGINS.left * 2 + 10 + offset;
      const startY = SAFE_MARGINS.front * 2 + 10 + offset;

      const newNode: Node<RoofNodeData> = {
        id: `${type}-${Date.now()}-${nextNodeSeqRef.current++}`,
        type,
        position: { x: startX, y: startY },
        width: widthPx,
        height: heightPx,
        style: { width: widthPx, height: heightPx },
        data: {
          label: isSolar ? 'Solarpanel' : 'Dachfenster',
          watts: isSolar ? 200 : undefined,
          width: isSolar ? 100 : 40,
          height: isSolar ? 60 : 40,
          onNodeResize,
        },
      };
      setNodes((nds) => validateNodes([...nds, newNode]));
      trackDachUsed();
    },
    [nodes, onNodeResize, setNodes, validateNodes]
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const type = event.dataTransfer.getData('application/reactflow');
      if (type !== 'roofSolar' && type !== 'roofWindow') return;

      const isSolar = type === 'roofSolar';
      const widthPx = isSolar ? 200 : 80;
      const heightPx = isSolar ? 120 : 80;
      const flowPosition = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      const position = {
        x: flowPosition.x - widthPx / 2,
        y: flowPosition.y - heightPx / 2,
      };

      const newNode: Node<RoofNodeData> = {
        id: `${type}-${Date.now()}-${nextNodeSeqRef.current++}`,
        type,
        position,
        width: widthPx,
        height: heightPx,
        style: { width: widthPx, height: heightPx },
        data: {
          label: isSolar ? 'Solarpanel' : 'Dachfenster',
          watts: isSolar ? 200 : undefined,
          width: isSolar ? 100 : 40,
          height: isSolar ? 60 : 40,
          onNodeResize,
        },
      };

      setNodes((nds) => validateNodes([...nds, newNode]));
      trackDachUsed();
    },
    [onNodeResize, screenToFlowPosition, setNodes, validateNodes]
  );

  const handleResetCanvas = useCallback(
    (resetBoundary: () => void) => {
      setSelectedVehicleId(DEFAULT_VEHICLE_TEMPLATE.id);
      resetToDefaults(DEFAULT_VEHICLE_TEMPLATE);
      resetBoundary();
    },
    [resetToDefaults]
  );

  const onDragStart = (event: React.DragEvent, nodeType: string) => {
    event.dataTransfer.setData('application/reactflow', nodeType);
    event.dataTransfer.effectAllowed = 'move';
  };

  return (
    <PageShell variant="tool" breadcrumbs={DACH_CRUMBS}>
      {/* Sub-Header mit Titel + Watt-KPI */}
      <div className="border-b border-rule bg-bone px-5 py-3">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/" className="inline-flex min-h-11 items-center text-sm text-ink-soft hover:text-ink">
              ← Zurück
            </Link>
            <span aria-hidden="true" className="h-6 w-px bg-rule" />
            <h1 className={cn('font-display text-xl font-semibold text-ink md:text-2xl', outfit.className)}>
              Dach-Planer
            </h1>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <p className="kicker text-ink-soft">Solarleistung gesamt</p>
              <p className="measure text-xl font-semibold text-ink" aria-live="polite">
                {totalRoofSolarWatts} <span className="caption-xs font-semibold text-ink-soft">W</span>
              </p>
            </div>
            <Link
              href="/planer/"
              onClick={handleOpenPlannerWithHandoff}
              className={cn(buttonVariants({ variant: 'default' }), 'hidden sm:inline-flex')}
            >
              {totalHandoffCount > 1
                ? `${totalHandoffCount} Werte im Schaltplan öffnen`
                : 'Im Schaltplan öffnen'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>

      {/* Onboarding */}
      {onboardingOpen && placementCount === 0 && (
        <div className="border-b border-rule bg-warn-info-bg px-5 py-3">
          <div className="mx-auto flex max-w-5xl items-start justify-between gap-3">
            <div className="flex items-start gap-3 text-sm text-warn-info">
              <Info className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">So planst du dein Dach in 3 Schritten:</p>
                <ol className="mt-1 list-decimal pl-5">
                  <li>Fahrzeug links auswählen.</li>
                  <li>
                    Solarpanel oder Dachfenster hinzufügen (Button „+ Aufs Dach") oder auf die Fläche ziehen.
                  </li>
                  <li>
                    Position, Größe und Watt rechts anpassen — über „In Schaltplan übernehmen“ übergibst du
                    die Gesamtleistung gezielt an den Schaltplan.
                  </li>
                </ol>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOnboardingOpen(false)}
              className="flex h-11 w-11 items-center justify-center text-warn-info hover:bg-surface-raised/60 focus-visible:ring-2 focus-visible:ring-warn-info focus-visible:outline-none"
              aria-label="Anleitung schließen"
            >
              <XIcon className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Sidebar */}
        <aside
          tabIndex={0}
          aria-label="Dach-Planer Werkzeuge"
          className="w-full shrink-0 overflow-y-auto border-b border-rule bg-bone p-5 lg:w-72 lg:border-r lg:border-b-0"
        >
          <div className="space-y-3">
            <Label htmlFor="dach-vehicle-select" className="kicker text-ink-soft">
              Fahrzeug Modell
            </Label>
            <Select
              value={selectedVehicleId}
              items={Object.fromEntries(
                vehicleTemplates.map((vehicle) => [
                  vehicle.id,
                  `${vehicle.brand} ${vehicle.model} ${vehicle.version}`,
                ])
              )}
              onValueChange={(val) => {
                if (!val) return;
                setSelectedVehicleId(val);
                trackDachUsed();
              }}
            >
              <SelectTrigger
                id="dach-vehicle-select"
                aria-label="Fahrzeug Modell"
                className="h-12 border-control-border bg-bone text-sm font-medium"
              >
                <SelectValue placeholder="Fahrzeug auswählen" />
              </SelectTrigger>
              <SelectContent className="border-rule">
                {vehicleTemplates.map((vehicle) => (
                  <SelectItem key={vehicle.id} value={vehicle.id}>
                    {vehicle.brand} {vehicle.model} {vehicle.version}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="caption-xs text-ink-soft">
              Nutzbare Dachfläche:{' '}
              <strong className="text-ink">
                {roofWidthCm} × {roofHeightCm} cm
              </strong>
            </p>
          </div>

          <div className="mt-6 space-y-3">
            <h2 className="kicker flex items-center gap-2 text-sm leading-none font-medium text-ink-soft">
              Komponenten
            </h2>

            {/* Solarpanel-Karte: Drag + Tap-to-place-Button */}
            <div
              className="cursor-grab border border-rule bg-paper p-3 text-sm font-medium text-ink transition-colors hover:border-copper"
              draggable
              onDragStart={(e) => onDragStart(e, 'roofSolar')}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div>Solarpanel</div>
                  <div className="caption-xs measure text-copper">200 W · 100 × 60 cm</div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => addNode('roofSolar')}
                  aria-label="Solarpanel aufs Dach setzen"
                  className="min-h-11 gap-1 border-copper text-copper hover:bg-paper"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Aufs Dach
                </Button>
              </div>
              <p className="caption-xs mt-2 text-ink-soft">
                Ziehen oder tippen — auf Mobilgeräten nur der Button.
              </p>
            </div>

            {/* Dachfenster-Karte */}
            <div
              className="cursor-grab border border-rule bg-paper p-3 text-sm font-medium text-ink transition-colors hover:border-warn-info"
              draggable
              onDragStart={(e) => onDragStart(e, 'roofWindow')}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div>Dachfenster</div>
                  <div className="caption-xs measure text-warn-info">40 × 40 cm</div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => addNode('roofWindow')}
                  aria-label="Dachfenster aufs Dach setzen"
                  className="min-h-11 gap-1 border-warn-info text-warn-info hover:bg-paper"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Aufs Dach
                </Button>
              </div>
            </div>
          </div>

          {/* Validierungsliste */}
          {invalidNodes.length > 0 && (
            <div className="mt-6 space-y-2">
              <h2 className="kicker flex items-center gap-2 text-sm leading-none font-medium text-warn-critical">
                Hinweise
              </h2>
              <ul className="space-y-2" role="alert">
                {invalidNodes.map((n) => {
                  const text = describeOverrun(n, roofWidthCm, roofHeightCm);
                  if (!text) return null;
                  return (
                    <li key={n.id} className="warn-card warn-card-critical text-sm">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                      <span>{text}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Überlappungswarnung */}
          {overlappingNodes.length > 0 && (
            <div className="mt-4 space-y-2">
              <h2 className="kicker flex items-center gap-2 text-sm leading-none font-medium text-warn-warning">
                Überlappung
              </h2>
              <ul className="space-y-2" role="alert">
                {overlappingNodes.map((n) => (
                  <li key={n.id} className="warn-card warn-card-warning text-sm">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                    <span>
                      {n.data.label || (n.type === 'roofSolar' ? 'Solarpanel' : 'Dachfenster')} überlappt sich
                      mit einem anderen Element. Verschiebe es, damit keine Abschattung oder Kollision
                      entsteht.
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Empfehlungshinweis */}
          {placementCount > 0 && invalidNodes.length === 0 && overlappingNodes.length === 0 && (
            <div className="warn-card warn-card-ok mt-6 text-sm" role="status" aria-live="polite">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <span>Alle Elemente liegen sicher und ohne Überlappung in der Safe Zone.</span>
            </div>
          )}

          {/* Mobile CTA */}
          <Link
            href="/planer/"
            onClick={handleOpenPlannerWithHandoff}
            className={cn(buttonVariants({ variant: 'default' }), 'mt-6 flex w-full sm:hidden')}
          >
            {totalHandoffCount > 1
              ? `${totalHandoffCount} Werte im Schaltplan öffnen`
              : 'Im Schaltplan öffnen'}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>

          <ContentRevisionStamp path="/tools/dach/" className="mt-6 border-t border-rule pt-3" />
        </aside>

        {/* Canvas */}
        <div
          className="react-flow-wrapper relative min-h-[60vh] flex-1"
          ref={reactFlowWrapper}
          onDrop={onDrop}
          onDragOver={onDragOver}
        >
          <ErrorBoundary
            fallback={(reset) => (
              <div
                role="alert"
                data-testid="dach-canvas-error-fallback"
                className="flex min-h-[320px] w-full flex-1 flex-col items-center justify-center gap-4 bg-bone p-6 text-center"
              >
                <p className="kicker text-ink-soft">Fehlerschutz</p>
                <p className="text-base font-semibold text-ink">
                  Die Dachansicht konnte nicht dargestellt werden.
                </p>
                <p className="max-w-lg text-sm text-ink-soft">
                  Ein unerwarteter Fehler oder ungültige gespeicherte Dachdaten haben die Ansicht
                  unterbrochen. Du kannst es erneut versuchen oder den Dach-Planer auf die Standardwerte
                  zurücksetzen.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="dach-error-retry"
                    onClick={reset}
                    className="min-h-11"
                  >
                    Erneut versuchen
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    data-testid="dach-error-reset"
                    onClick={() => handleResetCanvas(reset)}
                    className="min-h-11"
                  >
                    Auf Standard zurücksetzen
                  </Button>
                </div>
              </div>
            )}
          >
            <ReactFlow
              nodes={benannteNodes}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              fitView
              minZoom={0.2}
              maxZoom={2}
            >
              <Background />
              <Controls />
              <DachPanel
                selectedNode={selectedNode}
                updateSelectedNodeWatts={updateSelectedNodeWatts}
                updateSelectedNodeWidth={updateSelectedNodeWidth}
                updateSelectedNodeHeight={updateSelectedNodeHeight}
                updateSelectedNodePosition={updateSelectedNodePosition}
                nudgeSelectedNode={nudgeSelectedNode}
                totalRoofSolarWatts={totalRoofSolarWatts}
                solarPanelCount={validSolarPanelCount}
                vehicleId={selectedVehicleId}
              />
            </ReactFlow>
          </ErrorBoundary>
        </div>
      </div>
    </PageShell>
  );
}

export default function DachPlanerPage() {
  return (
    <ReactFlowProvider>
      <DachPlanerInner />
    </ReactFlowProvider>
  );
}
