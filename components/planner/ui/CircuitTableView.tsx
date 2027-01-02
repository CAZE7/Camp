'use client';

import type React from 'react';
import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Download,
  LocateFixed,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlannerStore } from '../../../store/usePlannerStore';
import type { PlanView } from '../../../store/slices/types';
import { MOBILE_QUERY, useMediaQuery } from '../hooks/useMediaCapabilities';
import { PlanViewSwitch } from './PlanViewSwitch';
import { buildCircuitTableCsv, getMemoizedCircuitTable, type CircuitTableRow } from '../utils/circuitTable';
import { normalizeDisplayVoltage } from '../utils/systemVoltageLabel';

type SortKey = 'consumer' | 'fuse' | 'crossSection' | 'length' | 'dailyAh' | 'status';
type SortDir = 'asc' | 'desc';

const SORT_OPTIONS: readonly { key: SortKey; label: string }[] = [
  { key: 'consumer', label: 'Verbraucher' },
  { key: 'fuse', label: 'Sicherung' },
  { key: 'crossSection', label: 'Querschnitt' },
  { key: 'length', label: 'Länge / Adern' },
  { key: 'dailyAh', label: 'Tagesbedarf' },
  { key: 'status', label: 'Status' },
];

const STATUS_RANK: Record<CircuitTableRow['status'], number> = {
  error: 0,
  warning: 1,
  ok: 2,
};

function formatDe(value: number | null, decimals = 1): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(decimals).replace('.', ',');
}

function compareRows(a: CircuitTableRow, b: CircuitTableRow, key: SortKey, dir: SortDir): number {
  let cmp = 0;
  switch (key) {
    case 'consumer':
      cmp = a.consumerLabel.localeCompare(b.consumerLabel, 'de');
      break;
    case 'fuse':
      cmp = (a.fuseSizeA ?? -1) - (b.fuseSizeA ?? -1);
      break;
    case 'crossSection':
      cmp = (a.crossSectionMm2 ?? -1) - (b.crossSectionMm2 ?? -1);
      break;
    case 'length':
      cmp = (a.lengthM ?? -1) - (b.lengthM ?? -1);
      break;
    case 'dailyAh':
      cmp = a.dailyAh - b.dailyAh;
      break;
    case 'status':
      cmp = STATUS_RANK[a.status] - STATUS_RANK[b.status];
      break;
  }
  if (cmp === 0) cmp = a.consumerLabel.localeCompare(b.consumerLabel, 'de');
  return dir === 'asc' ? cmp : -cmp;
}

type CircuitTableViewProps = {
  /** Zielansicht für „Im Plan zeigen“ (Detailplan oder Einlinien). */
  returnCanvasView?: Exclude<PlanView, 'circuits'>;
  /** Optionaler Desktop-Header-Slot (PlanViewSwitch). */
  headerControls?: React.ReactNode;
};

export function CircuitTableView({ returnCanvasView = 'detail', headerControls }: CircuitTableViewProps) {
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const {
    electricalRevision,
    season,
    plannerErrors,
    selectedNodes,
    selectedEdges,
    setSelectedNodes,
    setSelectedEdges,
    planView,
    setPlanView,
    focusMode,
    focusElement,
  } = usePlannerStore(
    useShallow((state) => ({
      electricalRevision: state.electricalRevision ?? 0,
      season: state.season,
      plannerErrors: state.plannerErrors ?? [],
      selectedNodes: state.selectedNodes ?? [],
      selectedEdges: state.selectedEdges ?? [],
      setSelectedNodes: state.setSelectedNodes,
      setSelectedEdges: state.setSelectedEdges,
      planView: state.planView ?? 'detail',
      setPlanView: state.setPlanView,
      focusMode: state.focusMode ?? false,
      focusElement: state.focusElement,
    }))
  );

  const [sortKey, setSortKey] = useState<SortKey>('consumer');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  // Liest kanonische Arrays erst beim Wechsel von electricalRevision/season/plannerErrors,
  // damit reine Positions-Drags keine Neuberechnung auslösen.
  const tableData = useMemo(() => {
    const state = usePlannerStore.getState();
    return getMemoizedCircuitTable(state.nodes, state.edges, electricalRevision, season, plannerErrors);
  }, [electricalRevision, season, plannerErrors]);

  const sortedRows = useMemo(
    () => [...tableData.rows].sort((a, b) => compareRows(a, b, sortKey, sortDir)),
    [tableData.rows, sortKey, sortDir]
  );

  const selectedNodeIds = useMemo(() => new Set(selectedNodes.map((node) => node.id)), [selectedNodes]);
  const selectedEdgeIds = useMemo(() => new Set(selectedEdges.map((edge) => edge.id)), [selectedEdges]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const selectCircuitRow = (row: CircuitTableRow) => {
    const state = usePlannerStore.getState();
    const nodeById = new Map(state.nodes.map((node) => [node.id, node]));
    const edgeById = new Map(state.edges.map((edge) => [edge.id, edge]));

    const orderedNodeIds = [
      row.consumerNodeId,
      ...row.circuitNodeIds.filter((id) => id !== row.consumerNodeId),
    ];
    const nextNodes = orderedNodeIds
      .map((id) => nodeById.get(id))
      .filter((node): node is NonNullable<typeof node> => Boolean(node));

    const orderedEdgeIds = row.primaryEdgeId
      ? [row.primaryEdgeId, ...row.circuitEdgeIds.filter((id) => id !== row.primaryEdgeId)]
      : [...row.circuitEdgeIds];
    const nextEdges = orderedEdgeIds
      .map((id) => edgeById.get(id))
      .filter((edge): edge is NonNullable<typeof edge> => Boolean(edge));

    setSelectedNodes(nextNodes);
    setSelectedEdges(nextEdges);
  };

  const handleJumpToCanvas = (event: React.MouseEvent, row: CircuitTableRow) => {
    event.stopPropagation();
    setPlanView(returnCanvasView);
    focusElement(row.consumerNodeId, 'node');
  };

  const handleExportCsv = () => {
    const csv = buildCircuitTableCsv(sortedRows, tableData.totals, tableData.systemVoltageV);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'stromkreise.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown size={14} aria-hidden="true" className="opacity-50" />;
    return sortDir === 'asc' ? (
      <ArrowUp size={14} aria-hidden="true" className="text-copper" />
    ) : (
      <ArrowDown size={14} aria-hidden="true" className="text-copper" />
    );
  };

  const ariaSortFor = (key: SortKey): 'ascending' | 'descending' | 'none' => {
    if (sortKey !== key) return 'none';
    return sortDir === 'asc' ? 'ascending' : 'descending';
  };

  const renderStatusBadge = (row: CircuitTableRow, compact = false) => {
    if (row.status === 'error') {
      return (
        <span
          className={
            compact
              ? 'flex w-full items-start gap-1.5 rounded bg-warn-critical-bg px-2.5 py-1.5 text-xs font-semibold text-destructive'
              : 'inline-flex items-start gap-1 rounded text-xs font-medium text-destructive'
          }
        >
          <AlertCircle size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span className="min-w-0 break-words whitespace-normal">{row.statusMessage}</span>
        </span>
      );
    }
    if (row.status === 'warning') {
      return (
        <span
          className={
            compact
              ? 'flex w-full items-start gap-1.5 rounded bg-warn-warning-bg px-2.5 py-1.5 text-xs font-semibold text-warn-warning'
              : 'inline-flex items-start gap-1 rounded text-xs font-medium text-warn-warning'
          }
        >
          <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span className="min-w-0 break-words whitespace-normal">{row.statusMessage}</span>
        </span>
      );
    }
    return (
      <span
        className={`inline-flex shrink-0 items-center gap-1 rounded text-xs font-medium text-ok ${
          compact ? 'border border-rule bg-surface-panel px-2 py-0.5 font-semibold' : ''
        }`}
      >
        <CheckCircle2 size={14} aria-hidden="true" className="shrink-0" />
        <span>OK</span>
      </span>
    );
  };

  const resolvedHeaderControls =
    headerControls ??
    (isMobile && focusMode ? <PlanViewSwitch view={planView} onSelect={setPlanView} /> : undefined);

  return (
    <section
      data-testid="circuit-table-view"
      aria-label="Stromkreistabelle"
      className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-background"
    >
      {resolvedHeaderControls && (
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 border-b border-rule bg-surface-panel/80 px-3 py-2">
          {resolvedHeaderControls}
        </div>
      )}

      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-rule bg-surface-panel px-3 py-2.5 md:px-8 xl:pr-14">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-foreground">Stromkreise</h2>
          <p className="font-mono text-xs text-ink-soft tabular-nums">
            {tableData.totals.circuitCount}{' '}
            {tableData.totals.circuitCount === 1 ? 'Stromkreis' : 'Stromkreise'} · System{' '}
            {formatDe(tableData.systemVoltageV, 1)} V DC · {season === 'winter' ? 'Winter' : 'Sommer'}
          </p>
        </div>

        <button
          type="button"
          data-testid="circuit-table-export-csv"
          onClick={handleExportCsv}
          disabled={sortedRows.length === 0}
          className="cad-btn cad-btn--line min-h-11 shrink-0 gap-1.5 px-3 text-xs sm:text-sm"
        >
          <Download size={16} aria-hidden="true" />
          <span>CSV exportieren</span>
        </button>
      </div>

      {sortedRows.length === 0 ? (
        <div
          data-testid="circuit-table-empty"
          className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
        >
          <p className="text-sm font-medium text-foreground">Noch keine Verbraucher-Stromkreise</p>
          <p className="max-w-md text-xs text-ink-soft">
            Füge im Detailplan 12-V- oder 230-V-Verbraucher hinzu und verbinde sie mit Sicherungen, um hier
            alle Stromkreise, Kabelquerschnitte und Tagesverbräuche zu prüfen.
          </p>
        </div>
      ) : isMobile ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:hidden">
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
            <div className="flex items-center gap-2 rounded border border-rule bg-surface-panel px-2.5 py-1.5">
              <label htmlFor="circuit-mobile-sort-key" className="shrink-0 text-xs text-ink-soft">
                Sortierung:
              </label>
              <select
                id="circuit-mobile-sort-key"
                data-testid="circuit-mobile-sort-key"
                value={sortKey}
                onChange={(event) => setSortKey(event.target.value as SortKey)}
                className="min-h-11 min-w-0 flex-1 rounded border border-control-border bg-background px-2 text-xs font-medium text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                data-testid="circuit-mobile-sort-dir"
                onClick={() => setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                aria-label={
                  sortDir === 'asc'
                    ? 'Sortierrichtung: aufsteigend, auf absteigend umstellen'
                    : 'Sortierrichtung: absteigend, auf aufsteigend umstellen'
                }
                className="cad-btn cad-btn--line min-h-11 min-w-11 shrink-0 justify-center"
              >
                {sortDir === 'asc' ? (
                  <ArrowUp size={16} aria-hidden="true" className="text-copper" />
                ) : (
                  <ArrowDown size={16} aria-hidden="true" className="text-copper" />
                )}
              </button>
            </div>

            <div className="space-y-2.5">
              {sortedRows.map((row) => {
                const isSelected =
                  selectedNodeIds.has(row.consumerNodeId) ||
                  (row.primaryEdgeId !== null && selectedEdgeIds.has(row.primaryEdgeId));

                return (
                  <article
                    key={row.id}
                    data-testid={`circuit-row-${row.id}`}
                    data-selected={isSelected ? 'true' : 'false'}
                    onClick={() => selectCircuitRow(row)}
                    className={`cursor-pointer space-y-2.5 rounded border p-3 transition-colors ${
                      isSelected ? 'border-copper bg-copper/10' : 'border-rule bg-surface-panel'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2">
                        {row.designator && (
                          <span className="mt-2.5 shrink-0 rounded border border-rule bg-background px-1.5 py-0.5 font-mono text-xs font-semibold text-ink-soft">
                            {row.designator}
                          </span>
                        )}
                        <div className="min-w-0">
                          <h3 className="min-w-0 text-sm font-semibold text-foreground">
                            <button
                              type="button"
                              aria-pressed={isSelected}
                              onClick={(event) => {
                                event.stopPropagation();
                                selectCircuitRow(row);
                              }}
                              className="block max-w-full truncate rounded text-left font-semibold text-foreground hover:text-copper focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-copper"
                            >
                              {row.consumerLabel}
                            </button>
                          </h3>
                          <p className="mt-0.5 font-mono text-xs text-ink-soft tabular-nums">
                            {row.domain === 'AC_230V'
                              ? '230 V AC'
                              : `${normalizeDisplayVoltage(tableData.systemVoltageV)} V DC`}{' '}
                            · {formatDe(row.watts, 0)} W
                            {row.hoursPerDay > 0 ? ` · ${formatDe(row.hoursPerDay, 1)} h/Tag` : ''}
                          </p>
                        </div>
                      </div>
                      {row.status === 'ok' && renderStatusBadge(row, true)}
                    </div>

                    {row.status !== 'ok' && renderStatusBadge(row, true)}

                    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-rule pt-2">
                      <div className="min-w-0">
                        <dt className="text-xs text-ink-soft">Sicherung</dt>
                        <dd className="mt-0.5 truncate font-mono text-xs font-semibold text-foreground tabular-nums">
                          {row.fuseLabel}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-ink-soft">Querschnitt</dt>
                        <dd className="mt-0.5 truncate font-mono text-xs font-semibold text-foreground tabular-nums">
                          {row.crossSectionMm2 !== null ? `${formatDe(row.crossSectionMm2, 1)} mm²` : '—'}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-ink-soft">Länge / Adern</dt>
                        <dd className="mt-0.5 truncate font-mono text-xs font-semibold text-foreground tabular-nums">
                          {row.lengthM !== null ? `${formatDe(row.lengthM, 1)} m` : '—'} ·{' '}
                          {row.conductorCount}×
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-ink-soft">Tagesbedarf</dt>
                        <dd className="mt-0.5 truncate font-mono text-xs font-semibold text-foreground tabular-nums">
                          {formatDe(row.dailyAh, 1)} Ah/Tag
                        </dd>
                      </div>
                    </dl>

                    <div className="flex justify-end pt-0.5">
                      <button
                        type="button"
                        data-testid={`circuit-jump-${row.id}`}
                        onClick={(event) => handleJumpToCanvas(event, row)}
                        aria-label={`${row.consumerLabel} im Plan zeigen`}
                        className="cad-btn cad-btn--line min-h-11 gap-1.5 px-3 text-xs"
                      >
                        <LocateFixed size={14} aria-hidden="true" className="text-copper" />
                        <span>Im Plan</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>

          <div
            data-testid="circuit-table-totals"
            className="shrink-0 border-t border-rule-strong bg-surface-panel px-3 py-2 font-mono text-xs font-medium text-foreground tabular-nums"
          >
            <div className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-center">
              <span className="font-semibold">
                Summe ({tableData.totals.circuitCount}{' '}
                {tableData.totals.circuitCount === 1 ? 'Kreis' : 'Kreise'})
              </span>
              <span aria-hidden="true" className="text-ink-soft">
                ·
              </span>
              <span>{formatDe(tableData.totals.totalWatts, 0)} W</span>
              <span aria-hidden="true" className="text-ink-soft">
                ·
              </span>
              <span>{formatDe(tableData.totals.totalLengthM, 1)} m</span>
              <span aria-hidden="true" className="text-ink-soft">
                ·
              </span>
              <span className="font-semibold text-copper">
                {formatDe(tableData.totals.totalDailyAh, 1)} Ah/Tag
              </span>
              <span aria-hidden="true" className="text-ink-soft">
                ·
              </span>
              <span className="font-semibold text-ok">{tableData.totals.okCount} OK</span>
              {tableData.totals.warningCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-ink-soft">
                    ·
                  </span>
                  <span className="font-semibold text-warn-warning">
                    {tableData.totals.warningCount} Warn.
                  </span>
                </>
              )}
              {tableData.totals.errorCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-ink-soft">
                    ·
                  </span>
                  <span className="font-semibold text-destructive">{tableData.totals.errorCount} Fehler</span>
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="hidden min-h-0 flex-1 overflow-auto md:block md:px-6 xl:pr-14">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs sm:text-sm">
            <thead className="sticky top-0 z-10 border-b border-rule-strong bg-surface-panel text-xs text-ink-soft">
              <tr>
                <th scope="col" aria-sort={ariaSortFor('consumer')} className="px-3 py-1 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('consumer')}
                    className="inline-flex min-h-11 items-center gap-1 hover:text-foreground"
                  >
                    <span>Verbraucher</span>
                    {renderSortIcon('consumer')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('fuse')} className="px-3 py-1 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('fuse')}
                    className="inline-flex min-h-11 items-center gap-1 hover:text-foreground"
                  >
                    <span>Sicherung</span>
                    {renderSortIcon('fuse')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('crossSection')} className="px-3 py-1 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('crossSection')}
                    className="inline-flex min-h-11 items-center gap-1 hover:text-foreground"
                  >
                    <span>Querschnitt</span>
                    {renderSortIcon('crossSection')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('length')} className="px-3 py-1 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('length')}
                    className="inline-flex min-h-11 items-center gap-1 hover:text-foreground"
                  >
                    <span>Länge / Adern</span>
                    {renderSortIcon('length')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('dailyAh')} className="px-3 py-1 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('dailyAh')}
                    className="inline-flex min-h-11 items-center gap-1 hover:text-foreground"
                  >
                    <span>Tagesbedarf</span>
                    {renderSortIcon('dailyAh')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('status')} className="px-3 py-1 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('status')}
                    className="inline-flex min-h-11 items-center gap-1 hover:text-foreground"
                  >
                    <span>Status</span>
                    {renderSortIcon('status')}
                  </button>
                </th>
                <th scope="col" className="px-3 py-1 text-right font-medium">
                  Plan
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {sortedRows.map((row) => {
                const isSelected =
                  selectedNodeIds.has(row.consumerNodeId) ||
                  (row.primaryEdgeId !== null && selectedEdgeIds.has(row.primaryEdgeId));

                return (
                  <tr
                    key={row.id}
                    data-testid={`circuit-row-${row.id}`}
                    data-selected={isSelected ? 'true' : 'false'}
                    onClick={() => selectCircuitRow(row)}
                    className={`cursor-pointer transition-colors hover:bg-surface-panel/70 ${
                      isSelected ? 'bg-copper/10' : ''
                    }`}
                  >
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        {row.designator && (
                          <span className="border border-rule bg-surface-panel px-1.5 py-0.5 font-mono text-xs text-ink-soft">
                            {row.designator}
                          </span>
                        )}
                        <div className="min-w-0">
                          <div>
                            <button
                              type="button"
                              aria-pressed={isSelected}
                              onClick={(event) => {
                                event.stopPropagation();
                                selectCircuitRow(row);
                              }}
                              className="rounded text-left font-medium text-foreground hover:text-copper focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-copper"
                            >
                              {row.consumerLabel}
                            </button>
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-ink-soft tabular-nums">
                            {row.domain === 'AC_230V'
                              ? '230 V AC'
                              : `${normalizeDisplayVoltage(tableData.systemVoltageV)} V DC`}{' '}
                            · {formatDe(row.watts, 0)} W
                            {row.hoursPerDay > 0 ? ` · ${formatDe(row.hoursPerDay, 1)} h/Tag` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-foreground tabular-nums">{row.fuseLabel}</td>
                    <td className="px-3 py-2 font-mono text-foreground tabular-nums">
                      {row.crossSectionMm2 !== null ? `${formatDe(row.crossSectionMm2, 1)} mm²` : '—'}
                    </td>
                    <td className="px-3 py-2 font-mono text-foreground tabular-nums">
                      {row.lengthM !== null ? `${formatDe(row.lengthM, 1)} m` : '—'} · {row.conductorCount}×
                    </td>
                    <td className="px-3 py-2 font-mono font-medium text-foreground tabular-nums">
                      {formatDe(row.dailyAh, 1)} Ah/Tag
                    </td>
                    <td className="px-3 py-2">{renderStatusBadge(row)}</td>
                    <td className="px-3 py-1 text-right">
                      <button
                        type="button"
                        data-testid={`circuit-jump-${row.id}`}
                        onClick={(event) => handleJumpToCanvas(event, row)}
                        aria-label={`${row.consumerLabel} im Plan zeigen`}
                        className="cad-btn cad-btn--line min-h-11 gap-1 px-2.5 text-xs"
                      >
                        <LocateFixed size={14} aria-hidden="true" />
                        <span>Im Plan</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot
              data-testid="circuit-table-totals"
              className="border-t-2 border-rule-strong bg-surface-panel font-mono text-xs font-semibold text-foreground tabular-nums"
            >
              <tr>
                <td className="px-3 py-2.5">
                  Summe ({tableData.totals.circuitCount}{' '}
                  {tableData.totals.circuitCount === 1 ? 'Kreis' : 'Kreise'})
                </td>
                <td className="px-3 py-2.5 text-ink-soft">{formatDe(tableData.totals.totalWatts, 0)} W</td>
                <td className="px-3 py-2.5">—</td>
                <td className="px-3 py-2.5">{formatDe(tableData.totals.totalLengthM, 1)} m</td>
                <td className="px-3 py-2.5 text-copper">
                  {formatDe(tableData.totals.totalDailyAh, 1)} Ah/Tag
                </td>
                <td className="px-3 py-2.5" colSpan={2}>
                  {tableData.totals.okCount} OK
                  {tableData.totals.warningCount > 0 ? ` · ${tableData.totals.warningCount} Warn.` : ''}
                  {tableData.totals.errorCount > 0 ? ` · ${tableData.totals.errorCount} Fehler` : ''}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
