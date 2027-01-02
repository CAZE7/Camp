'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Panel, type Node } from '@xyflow/react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { DecimalInput } from '@/components/ui/DecimalInput';
import { COMMON_RULES, ValidatingInput, type ValidationRule } from '@/components/ui/ValidatingInput';
import { type RoofNodeData } from '@/components/nodes/types';
import { cn } from '@/lib/utils';
import { evaluateRoofSolarTarget } from '@/lib/roofSolarTarget';
import { useAppStore } from '@/lib/store';
import { listQueuedNonSolarHandoffs, readPersistedSchematicSolarWatts } from '@/lib/sizingHandoff';
import { track } from '@/components/analytics/Analytics';
import { MIN_ROOF_DIMENSION_CM } from '../hooks/useDachNodes';
import {
  Sun,
  Home,
  Check,
  AlertTriangle,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Trash2,
} from 'lucide-react';

const NUDGE_STEP_CM = 5;

const VALIDATING_INPUT_BASE_CLASS =
  'h-11 w-full min-w-0 rounded border border-control-border bg-surface-raised px-2.5 py-1 text-base text-ink transition-colors outline-none placeholder:text-ink-soft focus-visible:border-oxide focus-visible:ring-2 focus-visible:ring-oxide disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm';

const WATTS_RULES: ValidationRule[] = [COMMON_RULES.positive];
const MIN_DIMENSION_RULES: ValidationRule[] = [
  {
    validate: (v: number) => v >= MIN_ROOF_DIMENSION_CM,
    message: `Wert muss mindestens ${MIN_ROOF_DIMENSION_CM} cm betragen.`,
  },
];

function trackDachUsed(): void {
  if (typeof window === 'undefined') return;
  track('calc_used', { calc_name: 'dach', page_path: window.location.pathname });
}

export interface DachSelectedNodeEditorProps {
  selectedNode: Node<RoofNodeData>;
  updateSelectedNodeWatts: (watts: number) => void;
  updateSelectedNodeWidth: (widthCm: number) => void;
  updateSelectedNodeHeight: (heightCm: number) => void;
  updateSelectedNodePosition: (axis: 'x' | 'y', valueCm: number) => void;
  nudgeSelectedNode: (dxCm: number, dyCm: number) => void;
  deleteSelectedNode?: () => void;
  className?: string;
}

export function DachSelectedNodeEditor({
  selectedNode,
  updateSelectedNodeWatts,
  updateSelectedNodeWidth,
  updateSelectedNodeHeight,
  updateSelectedNodePosition,
  nudgeSelectedNode,
  deleteSelectedNode,
  className,
}: DachSelectedNodeEditorProps) {
  const isSolar = selectedNode.type === 'roofSolar';
  const isWindow = selectedNode.type === 'roofWindow';
  if (!isSolar && !isWindow) return null;

  return (
    <Card className={cn('w-72 max-w-full rounded-none border border-rule-strong bg-bone ring-0', className)}>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold text-ink">
          {isSolar ? (
            <Sun className="h-4 w-4 shrink-0 text-copper" aria-hidden="true" />
          ) : (
            <Home className="h-4 w-4 shrink-0 text-warn-info" aria-hidden="true" />
          )}
          {isSolar ? 'Solarpanel anpassen' : 'Dachfenster anpassen'}
        </CardTitle>
        <CardDescription className="text-xs text-ink-soft">
          Änderungen gelten sofort für die Dachfläche.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {isSolar && (
          <div className="space-y-1.5">
            <Label htmlFor="dach-watts-input" className="text-xs font-semibold text-ink-soft">
              Leistung (Wp)
            </Label>
            <div className="relative">
              <ValidatingInput
                key={`${selectedNode.id}-watts`}
                id="dach-watts-input"
                value={selectedNode.data.watts ?? 0}
                onValidChange={(val) => {
                  updateSelectedNodeWatts(val);
                  trackDachUsed();
                }}
                rules={WATTS_RULES}
                className={cn(VALIDATING_INPUT_BASE_CLASS, 'pr-8')}
                aria-describedby="watts-unit"
              />
              <span
                id="watts-unit"
                className="pointer-events-none absolute top-0 right-3 flex h-11 items-center text-xs font-semibold text-ink-soft"
              >
                W
              </span>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="dach-width-input" className="text-xs font-semibold text-ink-soft">
              Breite (cm)
            </Label>
            <div className="relative">
              <ValidatingInput
                key={`${selectedNode.id}-width`}
                id="dach-width-input"
                value={Math.round(selectedNode.data.width || (isSolar ? 100 : 40))}
                onValidChange={(val) => {
                  updateSelectedNodeWidth(val);
                  trackDachUsed();
                }}
                rules={MIN_DIMENSION_RULES}
                className={cn(VALIDATING_INPUT_BASE_CLASS, 'pr-9')}
                aria-describedby="width-unit"
              />
              <span
                id="width-unit"
                className="caption-xs pointer-events-none absolute top-0 right-2.5 flex h-11 items-center font-semibold text-ink-soft"
              >
                cm
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="dach-height-input" className="text-xs font-semibold text-ink-soft">
              Länge (cm)
            </Label>
            <div className="relative">
              <ValidatingInput
                key={`${selectedNode.id}-height`}
                id="dach-height-input"
                value={Math.round(selectedNode.data.height || (isSolar ? 60 : 40))}
                onValidChange={(val) => {
                  updateSelectedNodeHeight(val);
                  trackDachUsed();
                }}
                rules={MIN_DIMENSION_RULES}
                className={cn(VALIDATING_INPUT_BASE_CLASS, 'pr-9')}
                aria-describedby="height-unit"
              />
              <span
                id="height-unit"
                className="caption-xs pointer-events-none absolute top-0 right-2.5 flex h-11 items-center font-semibold text-ink-soft"
              >
                cm
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="dach-pos-x-input" className="text-xs font-semibold text-ink-soft">
              Position X (cm)
            </Label>
            <div className="relative">
              <DecimalInput
                id="dach-pos-x-input"
                value={Math.round(selectedNode.position.x / 2)}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (raw === '') return;
                  const parsed = Number(raw);
                  if (!Number.isFinite(parsed)) return;
                  updateSelectedNodePosition('x', parsed);
                  trackDachUsed();
                }}
                className="h-11 pr-9"
                aria-describedby="pos-x-unit"
              />
              <span
                id="pos-x-unit"
                className="caption-xs pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 font-semibold text-ink-soft"
              >
                cm
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="dach-pos-y-input" className="text-xs font-semibold text-ink-soft">
              Position Y (cm)
            </Label>
            <div className="relative">
              <DecimalInput
                id="dach-pos-y-input"
                value={Math.round(selectedNode.position.y / 2)}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (raw === '') return;
                  const parsed = Number(raw);
                  if (!Number.isFinite(parsed)) return;
                  updateSelectedNodePosition('y', parsed);
                  trackDachUsed();
                }}
                className="h-11 pr-9"
                aria-describedby="pos-y-unit"
              />
              <span
                id="pos-y-unit"
                className="caption-xs pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 font-semibold text-ink-soft"
              >
                cm
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-ink-soft">Verschieben ({NUDGE_STEP_CM} cm)</p>
          <div
            className="flex items-center justify-between gap-2"
            role="group"
            aria-label="Position schrittweise verschieben"
          >
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => {
                nudgeSelectedNode(-NUDGE_STEP_CM, 0);
                trackDachUsed();
              }}
              aria-label={`${NUDGE_STEP_CM} cm nach links verschieben`}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => {
                nudgeSelectedNode(0, -NUDGE_STEP_CM);
                trackDachUsed();
              }}
              aria-label={`${NUDGE_STEP_CM} cm nach oben verschieben`}
            >
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => {
                nudgeSelectedNode(0, NUDGE_STEP_CM);
                trackDachUsed();
              }}
              aria-label={`${NUDGE_STEP_CM} cm nach unten verschieben`}
            >
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => {
                nudgeSelectedNode(NUDGE_STEP_CM, 0);
                trackDachUsed();
              }}
              aria-label={`${NUDGE_STEP_CM} cm nach rechts verschieben`}
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        {deleteSelectedNode && (
          <div className="border-t border-rule pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={deleteSelectedNode}
              className="min-h-11 w-full gap-2 border-destructive text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              {isSolar ? 'Solarpanel entfernen' : 'Dachfenster entfernen'}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export interface DachHandoffCardProps {
  totalRoofSolarWatts: number;
  solarPanelCount?: number;
  vehicleId?: string;
  className?: string;
}

export function DachHandoffCard({
  totalRoofSolarWatts,
  solarPanelCount = 0,
  vehicleId,
  className,
}: DachHandoffCardProps) {
  const sizingHandoff = useAppStore((state) => state.sizingHandoff);

  const [schematicSolarWatts, setSchematicSolarWatts] = useState<number | null>(null);
  useEffect(() => {
    const refresh = () => setSchematicSolarWatts(readPersistedSchematicSolarWatts());
    refresh();
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  const isSynced =
    schematicSolarWatts !== null && totalRoofSolarWatts > 0 && schematicSolarWatts === totalRoofSolarWatts;

  const queuedItems = useMemo(() => listQueuedNonSolarHandoffs(sizingHandoff), [sizingHandoff]);
  const solarTarget = sizingHandoff?.solar;
  const solarTargetProgress = useMemo(
    () => (solarTarget ? evaluateRoofSolarTarget(solarTarget, totalRoofSolarWatts) : null),
    [solarTarget, totalRoofSolarWatts]
  );
  const isBelowSolarTarget = Boolean(
    solarTargetProgress && totalRoofSolarWatts < solarTargetProgress.targetWatts
  );

  const totalValuesToTransfer = queuedItems.length + (totalRoofSolarWatts > 0 ? 1 : 0);

  const saveRoofHandoff = () => {
    const store = useAppStore.getState();
    store.setCalculatedSolarWatts(totalRoofSolarWatts);
    if (totalRoofSolarWatts > 0) {
      store.setSizingHandoff('roofSolar', {
        totalWatts: totalRoofSolarWatts,
        panelCount: solarPanelCount,
        ...(vehicleId ? { vehicleId } : {}),
        updatedAt: Date.now(),
      });
    }
  };

  const handleTransferAll = () => {
    saveRoofHandoff();
    if (totalValuesToTransfer > 0) {
      useAppStore.getState().markSizingHandoffArrival();
    }
  };

  const handleOpenWithSolarTarget = () => {
    const store = useAppStore.getState();
    if (store.sizingHandoff.roofSolar) {
      store.clearSizingHandoff('roofSolar');
    }
    store.markSizingHandoffArrival();
  };

  const handleTransferRoofOnly = () => {
    const store = useAppStore.getState();
    store.clearSizingHandoff();
    saveRoofHandoff();
    if (totalRoofSolarWatts > 0) {
      store.markSizingHandoffArrival();
    }
  };

  const barDenominator = solarTargetProgress
    ? Math.max(1, solarTargetProgress.targetWatts)
    : Math.max(400, schematicSolarWatts ?? 0, totalRoofSolarWatts);

  const barRatio = totalRoofSolarWatts <= 0 ? 0 : Math.min(100, (totalRoofSolarWatts / barDenominator) * 100);

  return (
    <Card
      data-testid="dach-handoff-card"
      className={cn(
        'w-72 max-w-full rounded-none border border-rule-strong bg-surface-inverted text-ink-on-inverted ring-0',
        className
      )}
    >
      <CardHeader className="pb-2">
        <CardDescription className="kicker text-ink-on-inverted-muted">Schaltplan-Übergabe</CardDescription>
        <CardTitle className="flex items-baseline justify-between text-base font-semibold text-ink-on-inverted">
          <span>Solarleistung</span>
          <span className="measure font-mono text-ink-on-inverted" aria-live="polite">
            {totalRoofSolarWatts} W
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1.5 border-t border-ink-on-inverted/15 pt-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-ink-on-inverted-muted">Im Schaltplan:</span>
            <span className="measure font-mono text-ink-on-inverted">
              {schematicSolarWatts !== null ? `${schematicSolarWatts} W` : 'Kein Modul'}
            </span>
          </div>
          {solarTargetProgress && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-ink-on-inverted-muted">Ziel Solarrechner:</span>
              <span
                data-testid="dach-handoff-solar-target"
                className="measure font-mono text-ink-on-inverted"
              >
                {solarTargetProgress.targetWatts} Wp
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-ink-on-inverted-muted">
              {solarTargetProgress ? 'Aktuell auf dem Dach:' : 'Neuer Wert vom Dach:'}
            </span>
            <span
              className={`measure font-mono font-semibold ${
                isBelowSolarTarget
                  ? 'text-warn-on-inverted'
                  : isSynced || solarTargetProgress?.isMet
                    ? 'text-ok-on-inverted'
                    : 'text-warn-on-inverted'
              }`}
            >
              {totalRoofSolarWatts} <span>W</span>
            </span>
          </div>
          {isBelowSolarTarget && solarTargetProgress && (
            <div
              role="alert"
              data-testid="dach-handoff-shortfall-warning"
              className="mt-1.5 flex items-start gap-2 border border-warn-on-inverted/40 bg-warn-on-inverted/10 px-2.5 py-1.5 text-xs text-warn-on-inverted"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{solarTargetProgress.shortfallWatts} W unter dem Solarziel</span>
            </div>
          )}
          {!isBelowSolarTarget && solarTargetProgress?.isMet && (
            <p className="flex items-center gap-1.5 pt-0.5 text-xs text-ok-on-inverted">
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Solarziel auf dem Dach erreicht</span>
            </p>
          )}
          {isSynced && (
            <p className="flex items-center gap-1.5 pt-0.5 text-xs text-ok-on-inverted">
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Synchron mit Schaltplan</span>
            </p>
          )}
          <div
            className="mt-2 h-1.5 w-full overflow-hidden bg-ink-on-inverted/15"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(barRatio)}
            aria-label="Solarleistung Dachbelegung"
          >
            <div
              className="h-full bg-copper transition-[width] duration-300"
              style={{ width: `${barRatio}%` }}
            />
          </div>
        </div>

        {queuedItems.length > 0 && (
          <div className="border-t border-ink-on-inverted/15 pt-3">
            <p className="kicker mb-2 text-ink-on-inverted-muted">Vorgemerkte Rechner-Werte</p>
            <ul className="space-y-1.5 text-xs text-ink-on-inverted">
              {queuedItems.map((item) => (
                <li key={item.key} className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 text-ok-on-inverted" aria-hidden="true" />
                  <span>{item.label}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="pt-1">
          <Link
            href="/planer/"
            onClick={handleTransferAll}
            data-testid="dach-handoff-transfer-roof"
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 bg-copper px-3 py-2 text-xs font-medium text-on-signal transition-colors hover:bg-copper/90 focus-visible:ring-2 focus-visible:ring-ink-on-inverted focus-visible:outline-none"
          >
            {queuedItems.length > 0 && totalRoofSolarWatts > 0
              ? `Alle ${totalValuesToTransfer} Werte in Schaltplan übernehmen`
              : totalRoofSolarWatts > 0
                ? 'Dach in Schaltplan übernehmen'
                : 'Schaltplan öffnen'}
            <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </Link>

          {isBelowSolarTarget && solarTargetProgress && totalRoofSolarWatts > 0 && (
            <Link
              href="/planer/"
              onClick={handleOpenWithSolarTarget}
              data-testid="dach-handoff-keep-solar-target"
              className="mt-1.5 inline-flex min-h-11 w-full items-center justify-center text-center text-xs text-ink-on-inverted underline underline-offset-4 transition-colors hover:text-ink-on-inverted-muted focus-visible:ring-2 focus-visible:ring-ink-on-inverted focus-visible:outline-none"
            >
              Mit Solarziel ({solarTargetProgress.targetWatts} Wp) zum Schaltplan
            </Link>
          )}

          {queuedItems.length > 0 && totalRoofSolarWatts > 0 && (
            <Link
              href="/planer/"
              onClick={handleTransferRoofOnly}
              className="mt-1.5 inline-flex min-h-11 w-full items-center justify-center text-xs text-ink-on-inverted-muted transition-colors hover:text-ink-on-inverted focus-visible:ring-2 focus-visible:ring-ink-on-inverted focus-visible:outline-none"
            >
              Nur Dach übernehmen
            </Link>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function DachPanel({
  selectedNode,
  updateSelectedNodeWatts,
  updateSelectedNodeWidth,
  updateSelectedNodeHeight,
  updateSelectedNodePosition,
  nudgeSelectedNode,
  deleteSelectedNode,
  totalRoofSolarWatts,
  solarPanelCount = 0,
  vehicleId,
}: {
  selectedNode: Node<RoofNodeData> | undefined;
  updateSelectedNodeWatts: (watts: number) => void;
  updateSelectedNodeWidth: (widthCm: number) => void;
  updateSelectedNodeHeight: (heightCm: number) => void;
  updateSelectedNodePosition: (axis: 'x' | 'y', valueCm: number) => void;
  nudgeSelectedNode: (dxCm: number, dyCm: number) => void;
  deleteSelectedNode?: () => void;
  totalRoofSolarWatts: number;
  solarPanelCount?: number;
  vehicleId?: string;
}) {
  const isSolar = selectedNode?.type === 'roofSolar';
  const isWindow = selectedNode?.type === 'roofWindow';
  const hasSelectedPanel = Boolean(selectedNode && (isSolar || isWindow));

  return (
    <Panel
      position="top-right"
      className={cn(
        'pointer-events-auto m-3 hidden max-w-[calc(100vw-1.5rem)] flex-col gap-3 lg:flex',
        hasSelectedPanel && 'max-h-[calc(100%-1.5rem)] overflow-y-auto'
      )}
    >
      {selectedNode && (isSolar || isWindow) && (
        <DachSelectedNodeEditor
          selectedNode={selectedNode}
          updateSelectedNodeWatts={updateSelectedNodeWatts}
          updateSelectedNodeWidth={updateSelectedNodeWidth}
          updateSelectedNodeHeight={updateSelectedNodeHeight}
          updateSelectedNodePosition={updateSelectedNodePosition}
          nudgeSelectedNode={nudgeSelectedNode}
          deleteSelectedNode={deleteSelectedNode}
        />
      )}

      <DachHandoffCard
        totalRoofSolarWatts={totalRoofSolarWatts}
        solarPanelCount={solarPanelCount}
        vehicleId={vehicleId}
      />
    </Panel>
  );
}
