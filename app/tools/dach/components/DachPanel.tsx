'use client';

import React from 'react';
import { Panel, type Node } from '@xyflow/react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { DecimalInput } from '@/components/ui/DecimalInput';
import { type RoofNodeData } from '@/components/nodes/types';
import { cn } from '@/lib/utils';
import { Sun, Home, ArrowUp, ArrowDown, ArrowLeft, ArrowRight } from 'lucide-react';

const NUDGE_STEP_CM = 5;

export function DachPanel({
  selectedNode,
  updateSelectedNodeWatts,
  updateSelectedNodeWidth,
  updateSelectedNodeHeight,
  updateSelectedNodePosition,
  nudgeSelectedNode,
  totalRoofSolarWatts,
}: {
  selectedNode: Node<RoofNodeData> | undefined;
  updateSelectedNodeWatts: (watts: number) => void;
  updateSelectedNodeWidth: (widthCm: number) => void;
  updateSelectedNodeHeight: (heightCm: number) => void;
  updateSelectedNodePosition: (axis: 'x' | 'y', valueCm: number) => void;
  nudgeSelectedNode: (dxCm: number, dyCm: number) => void;
  totalRoofSolarWatts: number;
}) {
  const isSolar = selectedNode?.type === 'roofSolar';
  const isWindow = selectedNode?.type === 'roofWindow';
  const hasSelectedPanel = Boolean(selectedNode && (isSolar || isWindow));

  return (
    <Panel
      position="top-right"
      className={cn(
        'pointer-events-auto m-3 flex max-w-[calc(100vw-1.5rem)] flex-col gap-3',
        hasSelectedPanel && 'max-h-[calc(100%-1.5rem)] overflow-y-auto'
      )}
    >
      {selectedNode && (isSolar || isWindow) && (
        <Card className="w-72 max-w-full rounded-none border border-rule bg-bone shadow-xl ring-0">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-ink">
              {isSolar ? (
                <Sun className="h-4 w-4 text-copper" aria-hidden="true" />
              ) : (
                <Home className="h-4 w-4 text-warn-info" aria-hidden="true" />
              )}
              {isSolar ? 'Solarpanel anpassen' : 'Dachfenster anpassen'}
            </CardTitle>
            <CardDescription className="text-xs text-ink-soft">
              Werte werden sofort übernommen.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {isSolar && (
              <div className="space-y-1.5">
                <Label htmlFor="watts-input" className="text-xs font-semibold text-ink-soft">
                  Leistung (Wp)
                </Label>
                <div className="relative">
                  <DecimalInput
                    id="watts-input"
                    value={selectedNode.data.watts ?? 0}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') return; // beim Editieren nicht auf 0 zwingen
                      updateSelectedNodeWatts(Number(raw));
                    }}
                    className="h-11 pr-8"
                    min={0}
                    aria-describedby="watts-unit"
                  />
                  <span
                    id="watts-unit"
                    className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs font-semibold text-ink-soft"
                  >
                    W
                  </span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="width-input" className="text-xs font-semibold text-ink-soft">
                  Breite (cm)
                </Label>
                <div className="relative">
                  <DecimalInput
                    id="width-input"
                    value={Math.round(selectedNode.data.width || (isSolar ? 100 : 40))}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') return;
                      updateSelectedNodeWidth(Number(raw));
                    }}
                    className="h-11 pr-9"
                    min={10}
                    aria-describedby="width-unit"
                  />
                  <span
                    id="width-unit"
                    className="caption-xs pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 font-semibold text-ink-soft"
                  >
                    cm
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="height-input" className="text-xs font-semibold text-ink-soft">
                  Länge (cm)
                </Label>
                <div className="relative">
                  <DecimalInput
                    id="height-input"
                    value={Math.round(selectedNode.data.height || (isSolar ? 60 : 40))}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') return;
                      updateSelectedNodeHeight(Number(raw));
                    }}
                    className="h-11 pr-9"
                    min={10}
                    aria-describedby="height-unit"
                  />
                  <span
                    id="height-unit"
                    className="caption-xs pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 font-semibold text-ink-soft"
                  >
                    cm
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pos-x-input" className="text-xs font-semibold text-ink-soft">
                  Position X (cm)
                </Label>
                <div className="relative">
                  <DecimalInput
                    id="pos-x-input"
                    value={Math.round(selectedNode.position.x / 2)}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (raw === '') return;
                      const parsed = Number(raw);
                      if (!Number.isFinite(parsed)) return;
                      updateSelectedNodePosition('x', parsed);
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
                <Label htmlFor="pos-y-input" className="text-xs font-semibold text-ink-soft">
                  Position Y (cm)
                </Label>
                <div className="relative">
                  <DecimalInput
                    id="pos-y-input"
                    value={Math.round(selectedNode.position.y / 2)}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (raw === '') return;
                      const parsed = Number(raw);
                      if (!Number.isFinite(parsed)) return;
                      updateSelectedNodePosition('y', parsed);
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
                  onClick={() => nudgeSelectedNode(-NUDGE_STEP_CM, 0)}
                  aria-label={`${NUDGE_STEP_CM} cm nach links verschieben`}
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => nudgeSelectedNode(0, -NUDGE_STEP_CM)}
                  aria-label={`${NUDGE_STEP_CM} cm nach oben verschieben`}
                >
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => nudgeSelectedNode(0, NUDGE_STEP_CM)}
                  aria-label={`${NUDGE_STEP_CM} cm nach unten verschieben`}
                >
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => nudgeSelectedNode(NUDGE_STEP_CM, 0)}
                  aria-label={`${NUDGE_STEP_CM} cm nach rechts verschieben`}
                >
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="w-72 max-w-full rounded-none border border-rule bg-soot text-paper shadow-xl ring-0">
        <CardHeader className="pb-2">
          <CardDescription className="kicker text-paper/70">Live-Sync</CardDescription>
          <CardTitle className="flex items-center justify-between text-lg font-semibold text-paper">
            <span>Solarleistung</span>
            <span className="measure text-warn" aria-live="polite">
              {totalRoofSolarWatts} W
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div
            className="h-1.5 w-full overflow-hidden bg-card/10"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={1000}
            aria-valuenow={Math.min(1000, totalRoofSolarWatts)}
            aria-label="Solarleistung von 1000 W"
          >
            <div
              className="h-full bg-copper transition-[width] duration-300"
              style={{ width: `${Math.min(100, (totalRoofSolarWatts / 1000) * 100)}%` }}
            />
          </div>
          <p className="caption-xs mt-3 text-paper/70">Wird in Echtzeit an den Schaltplan übergeben.</p>
        </CardContent>
      </Card>
    </Panel>
  );
}
