'use client';

import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Cable,
  GripHorizontal,
  Printer,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { VDE_SIZES } from '../../../lib/electrical';
import { usePlannerStore } from '../../../store/usePlannerStore';
import {
  formatCrossSectionDe,
  formatScheduleEndpoint,
  getMemoizedCableSchedule,
  type CableScheduleRow,
} from '../utils/bom';
import { requestBomModalOpen } from '../utils/modalEvents';
import { getDisplaySystemVoltage } from '../utils/systemVoltageLabel';

type KabelplanFilter = 'all' | 'DC_12V' | 'AC_230V' | 'Solar' | 'warnings';
type SortKey =
  | 'wireId'
  | 'fromLabel'
  | 'toLabel'
  | 'currentA'
  | 'lengthM'
  | 'crossSectionMm2'
  | 'voltageDropPercent'
  | 'fuseLabel';
type SortDir = 'asc' | 'desc';

const MIN_DRAWER_HEIGHT = 180;
const MAX_DRAWER_HEIGHT = 560;
const DEFAULT_DRAWER_HEIGHT = 280;
const MIN_CANVAS_HEIGHT = 220;
const FALLBACK_VIEWPORT_HEIGHT = 800;

export function computeMaxDrawerHeight(availableHeight: number, canvasRegionHeight?: number): number {
  const viewportCap = Math.min(
    MAX_DRAWER_HEIGHT,
    Math.max(MIN_DRAWER_HEIGHT, Math.floor(availableHeight * 0.4))
  );
  if (canvasRegionHeight !== undefined && canvasRegionHeight > 0) {
    const canvasSafeCap = Math.max(MIN_DRAWER_HEIGHT, canvasRegionHeight - MIN_CANVAS_HEIGHT);
    return Math.min(viewportCap, canvasSafeCap);
  }
  return viewportCap;
}

export interface KabelplanDrawerProps {
  /** Vollflächiges Blatt auf dem Handy (ohne Größenregler). */
  phoneSheet?: boolean;
  /** Optionaler Rückruf beim Auswählen einer Zeile im Handy-Blatt. */
  onSelectRowMobile?: () => void;
}

function formatNumberDe(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return '—';
  return value.toFixed(decimals).replace('.', ',');
}

function parseLengthInput(raw: string): number | null {
  const normalized = raw.trim().replace(/\s*m$/i, '').replace(',', '.');
  if (normalized === '') return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

function compareScheduleRows(a: CableScheduleRow, b: CableScheduleRow, key: SortKey, dir: SortDir): number {
  let cmp = 0;
  switch (key) {
    case 'wireId':
      cmp = a.wireId.localeCompare(b.wireId, 'de', { numeric: true });
      break;
    case 'fromLabel':
      cmp = a.fromLabel.localeCompare(b.fromLabel, 'de');
      break;
    case 'toLabel':
      cmp = a.toLabel.localeCompare(b.toLabel, 'de');
      break;
    case 'currentA':
      cmp = a.currentA - b.currentA;
      break;
    case 'lengthM':
      cmp = a.lengthM - b.lengthM;
      break;
    case 'crossSectionMm2':
      cmp = a.crossSectionMm2 - b.crossSectionMm2;
      break;
    case 'voltageDropPercent':
      cmp = a.voltageDropPercent - b.voltageDropPercent;
      break;
    case 'fuseLabel':
      cmp = (a.fuseSizeA ?? -1) - (b.fuseSizeA ?? -1);
      break;
  }
  if (cmp === 0) cmp = a.wireId.localeCompare(b.wireId, 'de', { numeric: true });
  return dir === 'asc' ? cmp : -cmp;
}

function domainIndicatorClass(domain: CableScheduleRow['domain']): string {
  if (domain === 'AC_230V') return 'bg-copper';
  if (domain === 'Solar') return 'bg-warn-warning';
  return 'bg-destructive';
}

function LengthCellInput({
  row,
  readOnly,
  onCommit,
}: {
  row: CableScheduleRow;
  readOnly: boolean;
  onCommit: (edgeId: string, length: number) => void;
}) {
  const formatted = formatNumberDe(row.lengthM, 1);
  const [draft, setDraft] = useState<string | null>(null);
  const displayValue = draft ?? formatted;

  const commitValue = (raw: string) => {
    const parsed = parseLengthInput(raw);
    if (parsed !== null) {
      onCommit(row.edgeId, parsed);
    }
    setDraft(null);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      data-testid={`kabelplan-length-${row.edgeId}`}
      aria-label={`Länge ${row.wireId} in Metern`}
      value={displayValue}
      disabled={readOnly}
      onClick={(event) => event.stopPropagation()}
      onFocus={(event) => {
        event.stopPropagation();
        setDraft(formatted);
      }}
      onChange={(event) => {
        const next = event.target.value;
        setDraft(next);
        const parsed = parseLengthInput(next);
        if (parsed !== null && !next.endsWith(',') && !next.endsWith('.')) {
          onCommit(row.edgeId, parsed);
        }
      }}
      onBlur={(event) => commitValue(event.target.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') {
          commitValue(event.currentTarget.value);
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          setDraft(null);
          event.currentTarget.blur();
        }
      }}
      className={`min-h-11 w-20 rounded border bg-background px-2 text-right font-mono text-xs text-foreground tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper disabled:cursor-not-allowed disabled:opacity-60 ${
        row.lengthIsAssumption || row.lengthSource === 'fallback'
          ? 'border-warn-warning'
          : 'border-control-border'
      }`}
    />
  );
}

export function KabelplanDrawer({ phoneSheet = false, onSelectRowMobile }: KabelplanDrawerProps = {}) {
  const {
    electricalRevision,
    plannerErrors,
    selectedEdges,
    readOnlyShare,
    setKabelplanOpen,
    focusElement,
    setHighlightedEdgeId,
    handleChangeLength,
    handleChangeCrossSection,
  } = usePlannerStore(
    useShallow((state) => ({
      electricalRevision: state.electricalRevision ?? 0,
      plannerErrors: state.plannerErrors ?? [],
      selectedEdges: state.selectedEdges ?? [],
      readOnlyShare: state.readOnlyShare ?? false,
      setKabelplanOpen: state.setKabelplanOpen,
      focusElement: state.focusElement,
      setHighlightedEdgeId: state.setHighlightedEdgeId,
      handleChangeLength: state.handleChangeLength,
      handleChangeCrossSection: state.handleChangeCrossSection,
    }))
  );

  const [maxDrawerHeight, setMaxDrawerHeight] = useState(() =>
    computeMaxDrawerHeight(typeof window !== 'undefined' ? window.innerHeight : FALLBACK_VIEWPORT_HEIGHT)
  );
  const [drawerHeight, setDrawerHeight] = useState(() =>
    Math.min(
      DEFAULT_DRAWER_HEIGHT,
      computeMaxDrawerHeight(typeof window !== 'undefined' ? window.innerHeight : FALLBACK_VIEWPORT_HEIGHT)
    )
  );
  const effectiveHeight = Math.min(maxDrawerHeight, Math.max(MIN_DRAWER_HEIGHT, drawerHeight));
  const [filter, setFilter] = useState<KabelplanFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('wireId');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const drawerRef = useRef<HTMLElement>(null);
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const dragStateRef = useRef<{ startY: number; startHeight: number } | null>(null);

  useEffect(() => {
    if (phoneSheet || typeof window === 'undefined') return;
    const measureCap = () => {
      const parentEl = drawerRef.current?.parentElement;
      const parentHeight = parentEl?.clientHeight ?? 0;
      let canvasRegionHeight: number | undefined;
      if (parentHeight > 0 && parentEl) {
        const statusBarEl = parentEl.querySelector<HTMLElement>('.planner-statusbar');
        const statusBarHeight = statusBarEl?.offsetHeight ?? 0;
        canvasRegionHeight = Math.max(0, parentHeight - statusBarHeight);
      }
      const nextMax = computeMaxDrawerHeight(window.innerHeight, canvasRegionHeight);
      setMaxDrawerHeight(nextMax);
      setDrawerHeight((prev) => Math.min(nextMax, Math.max(MIN_DRAWER_HEIGHT, prev)));
    };
    window.addEventListener('resize', measureCap);
    const parentEl = drawerRef.current?.parentElement;
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function' && parentEl) {
      observer = new ResizeObserver(measureCap);
      observer.observe(parentEl);
    }
    return () => {
      window.removeEventListener('resize', measureCap);
      observer?.disconnect();
    };
  }, [phoneSheet]);

  // Memoisierte Ableitung über `electricalRevision`: Positions-Drags auf dem Canvas
  // lösen keine Neuberechnung des Kabelplans aus (Befund B15).
  const { scheduleRows, displaySystemVoltage } = useMemo(() => {
    const state = usePlannerStore.getState();
    return {
      scheduleRows: getMemoizedCableSchedule(state.nodes, state.edges, electricalRevision, plannerErrors),
      displaySystemVoltage: getDisplaySystemVoltage(state.nodes),
    };
  }, [electricalRevision, plannerErrors]);

  const selectedEdgeId = selectedEdges.at(0)?.id ?? null;

  const warningCount = useMemo(() => scheduleRows.filter((row) => row.hasWarning).length, [scheduleRows]);

  const filteredAndSortedRows = useMemo(() => {
    const filtered = scheduleRows.filter((row) => {
      if (filter === 'all') return true;
      if (filter === 'warnings') return row.hasWarning;
      return row.domain === filter;
    });
    return [...filtered].sort((a, b) => compareScheduleRows(a, b, sortKey, sortDir));
  }, [scheduleRows, filter, sortKey, sortDir]);

  useEffect(() => {
    if (!selectedEdgeId) return;
    const rowEl = rowRefs.current.get(selectedEdgeId);
    if (rowEl && typeof rowEl.scrollIntoView === 'function') {
      rowEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [selectedEdgeId]);

  const toggleSort = useCallback(
    (key: SortKey) => {
      if (sortKey === key) {
        setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortKey(key);
        setSortDir('asc');
      }
    },
    [sortKey]
  );

  const ariaSortFor = (key: SortKey): 'ascending' | 'descending' | 'none' => {
    if (sortKey !== key) return 'none';
    return sortDir === 'asc' ? 'ascending' : 'descending';
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown size={13} aria-hidden="true" className="opacity-50" />;
    return sortDir === 'asc' ? (
      <ArrowUp size={13} aria-hidden="true" className="text-copper" />
    ) : (
      <ArrowDown size={13} aria-hidden="true" className="text-copper" />
    );
  };

  const handleResizePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragStateRef.current = { startY: event.clientY, startHeight: effectiveHeight };
    const onPointerMove = (moveEvent: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      const deltaY = drag.startY - moveEvent.clientY;
      const clamped = Math.min(maxDrawerHeight, Math.max(MIN_DRAWER_HEIGHT, drag.startHeight + deltaY));
      setDrawerHeight(clamped);
    };
    const onPointerUp = () => {
      dragStateRef.current = null;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  const handleResizeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setDrawerHeight(Math.min(maxDrawerHeight, effectiveHeight + 24));
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setDrawerHeight(Math.max(MIN_DRAWER_HEIGHT, effectiveHeight - 24));
    }
  };

  const handleSelectRow = (edgeId: string) => {
    const state = usePlannerStore.getState();
    if (state.planView === 'circuits') {
      state.setPlanView?.(state.lastCanvasView ?? 'detail');
    }
    focusElement(edgeId, 'edge');
    setHighlightedEdgeId(edgeId);
    onSelectRowMobile?.();
  };

  const filterOptions: ReadonlyArray<{ id: KabelplanFilter; label: string; isWarn?: boolean }> = [
    { id: 'all', label: 'Alle' },
    { id: 'DC_12V', label: `${displaySystemVoltage} V DC` },
    { id: 'AC_230V', label: '230 V AC' },
    { id: 'Solar', label: 'Solar' },
    { id: 'warnings', label: `Warnungen (${warningCount})`, isWarn: true },
  ];

  return (
    <section
      ref={drawerRef}
      data-testid="kabelplan-drawer"
      data-phone-sheet={phoneSheet ? 'true' : 'false'}
      aria-label="Kabelplan"
      style={phoneSheet ? undefined : { height: `${effectiveHeight}px`, maxHeight: `${maxDrawerHeight}px` }}
      className={
        phoneSheet
          ? 'absolute inset-0 z-sheet flex h-full flex-col bg-surface-panel'
          : 'flex max-h-[max(180px,40dvh)] shrink-0 flex-col border-t border-rule-strong bg-surface-panel'
      }
    >
      {/* Größenregler */}
      {!phoneSheet && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Höhe des Kabelplans anpassen"
          aria-valuemin={MIN_DRAWER_HEIGHT}
          aria-valuemax={maxDrawerHeight}
          aria-valuenow={effectiveHeight}
          tabIndex={0}
          data-testid="kabelplan-resize-handle"
          onPointerDown={handleResizePointerDown}
          onKeyDown={handleResizeKeyDown}
          className="flex h-3 shrink-0 cursor-ns-resize items-center justify-center border-b border-rule bg-surface-raised/60 text-ink-soft hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
        >
          <GripHorizontal size={14} aria-hidden="true" />
        </div>
      )}

      {/* Kopfzeile mit Filtern und Druckbericht-Zugang */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-rule bg-surface-panel px-3 py-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Cable size={16} aria-hidden="true" className="shrink-0 text-copper" />
            <h2 className="text-sm font-semibold text-foreground" data-testid="kabelplan-heading">
              Kabelplan ({scheduleRows.length} {scheduleRows.length === 1 ? 'Leitung' : 'Leitungen'})
            </h2>
          </div>

          <div role="group" aria-label="Kabelplan filtern" className="flex flex-wrap items-center gap-1">
            {filterOptions.map((opt) => {
              const active = filter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`kabelplan-filter-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => setFilter(opt.id)}
                  className={`min-h-11 rounded border px-2.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper ${
                    active
                      ? opt.isWarn
                        ? 'border-destructive bg-warn-critical-bg text-destructive'
                        : 'border-copper bg-copper/10 text-copper'
                      : opt.isWarn && warningCount > 0
                        ? 'border-destructive/40 bg-warn-critical-bg/60 text-destructive hover:bg-warn-critical-bg'
                        : 'border-control-border bg-background text-ink-soft hover:bg-surface-hover hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="kabelplan-print-report"
            onClick={() => requestBomModalOpen()}
            className="cad-btn cad-btn--line min-h-11 gap-1.5 px-3 text-xs"
            title="Stückliste, Druckbericht und Kabelmarker öffnen"
          >
            <Printer size={15} aria-hidden="true" />
            <span>Druckbericht &amp; Kabelmarker</span>
          </button>
          <button
            type="button"
            data-testid="kabelplan-close"
            onClick={() => setKabelplanOpen(false)}
            aria-label="Kabelplan schließen"
            title="Kabelplan schließen"
            className="cad-btn cad-btn--line min-h-11 min-w-11 justify-center"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Interaktive Tabelle */}
      <div className="min-h-0 flex-1 overflow-auto bg-background">
        {filteredAndSortedRows.length === 0 ? (
          <div
            data-testid="kabelplan-empty"
            className="flex h-full min-h-24 flex-col items-center justify-center gap-1 px-4 py-6 text-center"
          >
            <p className="text-sm font-medium text-foreground">
              {scheduleRows.length === 0
                ? 'Noch keine elektrischen Leitungen im Plan.'
                : 'Keine Leitungen für diesen Filter gefunden.'}
            </p>
            <p className="text-xs text-ink-soft">
              {scheduleRows.length === 0
                ? 'Verbinde Bauteile oder nutze „Automatisch verbinden“, um den Kabelplan zu füllen.'
                : 'Wähle „Alle“, um wieder alle Leitungen anzuzeigen.'}
            </p>
          </div>
        ) : (
          <table aria-label="Kabelplan" className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-rule bg-surface-panel">
              <tr>
                <th scope="col" aria-sort={ariaSortFor('wireId')} className="px-2 py-0">
                  <button
                    type="button"
                    onClick={() => toggleSort('wireId')}
                    className="inline-flex min-h-11 items-center gap-1 font-semibold text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>Kabel-ID</span>
                    {renderSortIcon('wireId')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('fromLabel')} className="px-2 py-0">
                  <button
                    type="button"
                    onClick={() => toggleSort('fromLabel')}
                    className="inline-flex min-h-11 items-center gap-1 font-semibold text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>Von</span>
                    {renderSortIcon('fromLabel')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('toLabel')} className="px-2 py-0">
                  <button
                    type="button"
                    onClick={() => toggleSort('toLabel')}
                    className="inline-flex min-h-11 items-center gap-1 font-semibold text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>Nach</span>
                    {renderSortIcon('toLabel')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('currentA')} className="px-2 py-0 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('currentA')}
                    className="ml-auto inline-flex min-h-11 items-center gap-1 font-semibold text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>Strom</span>
                    {renderSortIcon('currentA')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('lengthM')} className="px-2 py-0 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('lengthM')}
                    className="ml-auto inline-flex min-h-11 items-center gap-1 font-semibold text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>Länge (m)</span>
                    {renderSortIcon('lengthM')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('crossSectionMm2')} className="px-2 py-0">
                  <button
                    type="button"
                    onClick={() => toggleSort('crossSectionMm2')}
                    className="inline-flex min-h-11 items-center gap-1 font-semibold text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>Querschnitt</span>
                    {renderSortIcon('crossSectionMm2')}
                  </button>
                </th>
                <th
                  scope="col"
                  aria-sort={ariaSortFor('voltageDropPercent')}
                  className="px-2 py-0 text-right"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort('voltageDropPercent')}
                    className="ml-auto inline-flex min-h-11 items-center gap-1 font-semibold text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>ΔU (%)</span>
                    {renderSortIcon('voltageDropPercent')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('fuseLabel')} className="px-2 py-0">
                  <button
                    type="button"
                    onClick={() => toggleSort('fuseLabel')}
                    className="inline-flex min-h-11 items-center gap-1 font-semibold text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>Sicherung</span>
                    {renderSortIcon('fuseLabel')}
                  </button>
                </th>
                <th scope="col" className="px-2 py-2.5 font-semibold text-ink-soft">
                  Anschluss (Von / Nach)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {filteredAndSortedRows.map((row) => {
                const isSelected = selectedEdgeId === row.edgeId;
                const crossSectionOptions = VDE_SIZES.includes(row.crossSectionMm2)
                  ? VDE_SIZES
                  : [...VDE_SIZES, row.crossSectionMm2].sort((a, b) => a - b);

                return (
                  <tr
                    key={row.edgeId}
                    ref={(el) => {
                      if (el) rowRefs.current.set(row.edgeId, el);
                      else rowRefs.current.delete(row.edgeId);
                    }}
                    data-testid={`kabelplan-row-${row.edgeId}`}
                    data-wire-id={row.wireId}
                    data-selected={isSelected ? 'true' : 'false'}
                    aria-selected={isSelected}
                    tabIndex={0}
                    onClick={() => handleSelectRow(row.edgeId)}
                    onMouseEnter={() => setHighlightedEdgeId(row.edgeId)}
                    onMouseLeave={() => setHighlightedEdgeId(null)}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        handleSelectRow(row.edgeId);
                      }
                    }}
                    className={`cursor-pointer transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper ${
                      isSelected ? 'border-l-2 border-l-copper bg-copper/10' : 'hover:bg-surface-hover'
                    }`}
                  >
                    <td className="px-2 py-1 font-mono font-semibold whitespace-nowrap tabular-nums">
                      <span
                        className={`mr-1.5 inline-block h-2 w-2 rounded-full ${domainIndicatorClass(row.domain)}`}
                        aria-hidden="true"
                      />
                      <span className={isSelected ? 'text-copper' : 'text-foreground'}>{row.wireId}</span>
                    </td>
                    <td
                      className="max-w-[14rem] truncate px-2 py-1 text-foreground"
                      title={formatScheduleEndpoint(row.fromLabel, row.fromDesignator, row.fromPolarity)}
                    >
                      {row.fromDesignator && (
                        <span className="mr-1 font-mono text-ink-soft">{row.fromDesignator}</span>
                      )}
                      <span>{row.fromLabel}</span>
                      {row.fromPolarity && (
                        <span className="ml-1 font-mono font-semibold text-ink-soft">
                          ({row.fromPolarity})
                        </span>
                      )}
                    </td>
                    <td
                      className="max-w-[14rem] truncate px-2 py-1 text-foreground"
                      title={formatScheduleEndpoint(row.toLabel, row.toDesignator, row.toPolarity)}
                    >
                      {row.toDesignator && (
                        <span className="mr-1 font-mono text-ink-soft">{row.toDesignator}</span>
                      )}
                      <span>{row.toLabel}</span>
                      {row.toPolarity && (
                        <span className="ml-1 font-mono font-semibold text-ink-soft">({row.toPolarity})</span>
                      )}
                    </td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-foreground tabular-nums">
                      {formatNumberDe(row.currentA, 1)} A
                    </td>
                    <td className="px-2 py-1 text-right">
                      <LengthCellInput row={row} readOnly={readOnlyShare} onCommit={handleChangeLength} />
                    </td>
                    <td className="px-2 py-1">
                      <select
                        data-testid={`kabelplan-cross-section-${row.edgeId}`}
                        aria-label={`Querschnitt ${row.wireId} in mm²`}
                        value={String(row.crossSectionMm2)}
                        disabled={readOnlyShare}
                        onClick={(event) => event.stopPropagation()}
                        onKeyDown={(event) => event.stopPropagation()}
                        onChange={(event) => {
                          const parsed = Number(event.target.value);
                          if (Number.isFinite(parsed) && parsed > 0) {
                            handleChangeCrossSection(row.edgeId, parsed);
                          }
                        }}
                        className={`min-h-11 rounded border bg-background px-2 font-mono text-xs text-foreground tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper disabled:cursor-not-allowed disabled:opacity-60 ${
                          row.undersized ? 'border-destructive' : 'border-control-border'
                        }`}
                      >
                        {crossSectionOptions.map((size) => (
                          <option key={size} value={String(size)}>
                            {formatCrossSectionDe(size)} mm²
                          </option>
                        ))}
                      </select>
                    </td>
                    <td
                      className={`px-2 py-1 text-right font-mono whitespace-nowrap tabular-nums ${
                        row.hasDropError ? 'font-semibold text-destructive' : 'text-foreground'
                      }`}
                      title={row.warningReason}
                    >
                      <span className="inline-flex items-center justify-end gap-1">
                        <span>{formatNumberDe(row.voltageDropPercent, 2)} %</span>
                        {row.hasDropError && (
                          <AlertTriangle size={13} aria-label="Spannungsfall überschritten" />
                        )}
                      </span>
                    </td>
                    <td className="px-2 py-1 font-mono whitespace-nowrap text-foreground tabular-nums">
                      {row.fuseLabel}
                    </td>
                    <td
                      className="max-w-[18rem] truncate px-2 py-1 text-ink-soft"
                      title={row.terminationSummary}
                    >
                      {row.terminationSummary}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
