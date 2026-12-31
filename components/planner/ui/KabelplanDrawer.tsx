'use client';

import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Cable,
  ChevronDown,
  ChevronUp,
  GripHorizontal,
  Printer,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { VDE_SIZES } from '../../../lib/electrical';
import { getElectricalSnapshot } from '../../../store/slices/graphInternals';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { FilterStatusLiveRegion } from '../../ui/FilterStatusLiveRegion';
import { formatCrossSectionDe, getMemoizedCableSchedule, type CableScheduleRow } from '../utils/bom';
import { resolveKabelplanTriggerElement, restoreKabelplanTriggerFocus } from '../utils/kabelplanFocus';
import { requestBomModalOpen } from '../utils/modalEvents';
import { getDisplaySystemVoltage } from '../utils/systemVoltageLabel';
import { usePhoneSheetFocus } from './usePhoneSheetFocus';

type KabelplanFilter = 'all' | 'DC_12V' | 'AC_230V' | 'Solar' | 'warnings' | 'hints';
type SortKey =
  'wireId' | 'fromLabel' | 'currentA' | 'lengthM' | 'crossSectionMm2' | 'voltageDropPercent' | 'fuseLabel';
type SortDir = 'asc' | 'desc';

const MIN_DRAWER_HEIGHT = 180;
const MAX_DRAWER_HEIGHT = 560;
const DEFAULT_DRAWER_HEIGHT = 280;
const POINTER_RESIZE_STEP_PX = 48;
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
  /** Optionales Ziel für die Fokus-Rückkehr beim Schließen des Drawers. */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  /** Optionale erfasste Trigger-`data-testid` für die Fokus-Rückkehr nach Remount. */
  returnFocusTestIdRef?: React.RefObject<string | null>;
  /** Optionaler Rückruf beim expliziten Schließen über die Schließen-Schaltfläche. */
  onClose?: () => void;
}

export { restoreKabelplanTriggerFocus } from '../utils/kabelplanFocus';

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
      if (a.voltageDropPercent === null || b.voltageDropPercent === null) {
        if (a.voltageDropPercent === null && b.voltageDropPercent === null) {
          return a.wireId.localeCompare(b.wireId, 'de', { numeric: true });
        }
        return a.voltageDropPercent === null ? 1 : -1;
      }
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

function StatusBadge({ row }: { row: CableScheduleRow }) {
  if (row.hasWarning && row.warningReason) {
    return (
      <div className="flex flex-col items-start gap-0.5">
        <span
          data-testid={`kabelplan-status-${row.edgeId}`}
          className="inline-flex max-w-full items-center rounded border border-destructive bg-warn-critical-bg px-1.5 py-0.5 text-[11px] leading-tight font-semibold break-words whitespace-normal text-destructive"
        >
          {row.warningReason}
        </span>
        {row.hintReason && (
          <span className="text-[11px] leading-tight break-words whitespace-normal text-warn-warning">
            {row.hintReason}
          </span>
        )}
      </div>
    );
  }
  if (row.hasHint && row.hintReason) {
    return (
      <span
        data-testid={`kabelplan-status-${row.edgeId}`}
        className="inline-flex max-w-full items-center rounded border border-warn-warning-border bg-warn-warning-bg px-1.5 py-0.5 text-[11px] leading-tight font-medium break-words whitespace-normal text-warn-warning"
      >
        {row.hintReason}
      </span>
    );
  }
  return <span className="text-ink-soft">—</span>;
}

function LengthCellInput({
  row,
  readOnly,
  fullWidth = false,
  onCommit,
}: {
  row: CableScheduleRow;
  readOnly: boolean;
  fullWidth?: boolean;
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
          event.preventDefault();
          setDraft(null);
          event.currentTarget.blur();
        }
      }}
      className={`min-h-11 ${fullWidth ? 'w-full' : 'w-[70px]'} rounded border bg-background px-1.5 text-right font-mono text-xs text-foreground tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper disabled:cursor-not-allowed disabled:opacity-60 ${
        row.lengthIsAssumption || row.lengthSource === 'fallback'
          ? 'border-warn-warning'
          : 'border-control-border'
      }`}
    />
  );
}

export function KabelplanDrawer({
  phoneSheet = false,
  onSelectRowMobile,
  returnFocusRef,
  returnFocusTestIdRef,
  onClose,
}: KabelplanDrawerProps = {}) {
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
  const isAtMaxHeight = effectiveHeight >= maxDrawerHeight;
  const isAtMinHeight = effectiveHeight <= MIN_DRAWER_HEIGHT;
  const [filter, setFilter] = useState<KabelplanFilter>('all');
  const [filterAnnouncementSeq, setFilterAnnouncementSeq] = useState(0);
  const [sortKey, setSortKey] = useState<SortKey>('wireId');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const drawerRef = useRef<HTMLElement>(null);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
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
    const snapshot = getElectricalSnapshot(state);
    return {
      scheduleRows: getMemoizedCableSchedule(state.nodes, state.edges, electricalRevision, plannerErrors, {
        dcVoltageIslands: snapshot.dcVoltageIslands,
        currentModel: snapshot.currentModel,
      }),
      displaySystemVoltage: getDisplaySystemVoltage(state.nodes),
    };
  }, [electricalRevision, plannerErrors]);

  const selectedEdgeId = selectedEdges.at(0)?.id ?? null;

  const warningCount = useMemo(() => scheduleRows.filter((row) => row.hasWarning).length, [scheduleRows]);
  const hintCount = useMemo(
    () => scheduleRows.filter((row) => !row.hasWarning && Boolean(row.hasHint)).length,
    [scheduleRows]
  );

  const filteredAndSortedRows = useMemo(() => {
    const filtered = scheduleRows.filter((row) => {
      if (filter === 'all') return true;
      if (filter === 'warnings') return row.hasWarning;
      if (filter === 'hints') return !row.hasWarning && Boolean(row.hasHint);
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

  const adjustDrawerHeight = (deltaPx: number) => {
    setDrawerHeight((prev) => {
      const clampedCurrent = Math.min(maxDrawerHeight, Math.max(MIN_DRAWER_HEIGHT, prev));
      return Math.min(maxDrawerHeight, Math.max(MIN_DRAWER_HEIGHT, clampedCurrent + deltaPx));
    });
  };

  const handleResizeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      adjustDrawerHeight(24);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      adjustDrawerHeight(-24);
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

  const handleClose = useCallback(() => {
    if (phoneSheet) {
      onClose?.();
      setKabelplanOpen(false);
      return;
    }
    const restored = restoreKabelplanTriggerFocus(returnFocusRef, returnFocusTestIdRef?.current);
    if (!restored) {
      onClose?.();
    }
    setKabelplanOpen(false);
  }, [onClose, phoneSheet, returnFocusRef, returnFocusTestIdRef, setKabelplanOpen]);

  usePhoneSheetFocus({
    open: phoneSheet,
    sheetRef: drawerRef,
    escapeCapture: false,
    onClose: handleClose,
    returnFocusTo: () => resolveKabelplanTriggerElement(returnFocusRef, returnFocusTestIdRef?.current),
  });

  const filterOptions: ReadonlyArray<{
    id: KabelplanFilter;
    label: string;
    announcementLabel: string;
    isWarn?: boolean;
  }> = [
    { id: 'all', label: 'Alle', announcementLabel: 'Alle' },
    {
      id: 'DC_12V',
      label: `${displaySystemVoltage} V DC`,
      announcementLabel: `${displaySystemVoltage} V DC`,
    },
    { id: 'AC_230V', label: '230 V AC', announcementLabel: '230 V AC' },
    { id: 'Solar', label: 'Solar', announcementLabel: 'Solar' },
    { id: 'warnings', label: `Warnungen (${warningCount})`, announcementLabel: 'Warnungen', isWarn: true },
    { id: 'hints', label: `Hinweise (${hintCount})`, announcementLabel: 'Hinweise' },
  ];

  const activeFilterLabel = filterOptions.find((opt) => opt.id === filter)?.announcementLabel ?? 'Alle';
  const filterStatusMessage =
    filterAnnouncementSeq > 0
      ? `Filter ${activeFilterLabel}: ${filteredAndSortedRows.length === 1 ? '1 Leitung' : `${filteredAndSortedRows.length} Leitungen`} angezeigt.`
      : '';

  const handleSelectFilter = (nextFilter: KabelplanFilter) => {
    setFilter(nextFilter);
    setFilterAnnouncementSeq((seq) => seq + 1);
  };

  return (
    <section
      ref={drawerRef}
      tabIndex={phoneSheet ? -1 : undefined}
      data-testid="kabelplan-drawer"
      data-phone-sheet={phoneSheet ? 'true' : 'false'}
      aria-label="Kabelplan"
      style={phoneSheet ? undefined : { height: `${effectiveHeight}px`, maxHeight: `${maxDrawerHeight}px` }}
      className={
        phoneSheet
          ? 'absolute inset-0 z-sheet flex h-full flex-col overflow-x-hidden bg-surface-panel'
          : 'flex max-h-[max(180px,40dvh)] shrink-0 flex-col border-t border-rule-strong bg-surface-panel'
      }
    >
      <FilterStatusLiveRegion
        message={filterStatusMessage}
        announcementKey={filterAnnouncementSeq}
        testId="kabelplan-filter-status"
      />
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
          className="group flex h-6 shrink-0 cursor-ns-resize items-center justify-center border-b border-rule bg-surface-raised/60 text-ink-soft hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
        >
          <span className="inline-flex h-3.5 items-center rounded-full px-2 transition-colors group-hover:bg-surface-panel/80">
            <GripHorizontal size={14} aria-hidden="true" />
          </span>
        </div>
      )}

      {/* Kopfzeile mit Filtern und Druckbericht-Zugang */}
      {phoneSheet ? (
        <div className="flex shrink-0 flex-col gap-1.5 border-b border-rule bg-surface-panel px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Cable size={16} aria-hidden="true" className="shrink-0 text-copper" />
              <h2 className="truncate text-sm font-semibold text-foreground" data-testid="kabelplan-heading">
                Kabelplan ({scheduleRows.length} {scheduleRows.length === 1 ? 'Leitung' : 'Leitungen'})
              </h2>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                data-testid="kabelplan-print-report"
                onClick={() => requestBomModalOpen()}
                aria-label="Druckbericht und Kabelmarker öffnen"
                className="cad-btn cad-btn--line min-h-11 min-w-11 justify-center gap-1.5 px-2.5 text-xs"
                title="Stückliste, Druckbericht und Kabelmarker öffnen"
              >
                <Printer size={15} aria-hidden="true" />
                <span className="sr-only">Druckbericht &amp; Kabelmarker</span>
              </button>
              <button
                type="button"
                data-testid="kabelplan-close"
                onClick={handleClose}
                aria-label="Kabelplan schließen"
                title="Kabelplan schließen"
                className="cad-btn cad-btn--line min-h-11 min-w-11 justify-center"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div
            role="group"
            aria-label="Kabelplan filtern"
            data-testid="kabelplan-mobile-filters"
            className="-mx-3 flex flex-nowrap items-center gap-1.5 overflow-x-auto px-3 pb-0.5"
          >
            {filterOptions.map((opt) => {
              const active = filter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`kabelplan-filter-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => handleSelectFilter(opt.id)}
                  className={`min-h-11 shrink-0 rounded border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper ${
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
      ) : (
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
                    onClick={() => handleSelectFilter(opt.id)}
                    className={`min-h-11 rounded border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper ${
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
            <div role="group" aria-label="Höhe des Kabelplans" className="flex items-center gap-1">
              <button
                type="button"
                data-testid="kabelplan-height-increase"
                aria-label="Kabelplan vergrößern"
                title="Kabelplan vergrößern"
                aria-disabled={isAtMaxHeight ? 'true' : undefined}
                onClick={() => {
                  if (isAtMaxHeight) return;
                  adjustDrawerHeight(POINTER_RESIZE_STEP_PX);
                }}
                className="cad-btn cad-btn--line min-h-11 min-w-11 justify-center aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
              >
                <ChevronUp size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="kabelplan-height-decrease"
                aria-label="Kabelplan verkleinern"
                title="Kabelplan verkleinern"
                aria-disabled={isAtMinHeight ? 'true' : undefined}
                onClick={() => {
                  if (isAtMinHeight) return;
                  adjustDrawerHeight(-POINTER_RESIZE_STEP_PX);
                }}
                className="cad-btn cad-btn--line min-h-11 min-w-11 justify-center aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
              >
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            </div>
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
              onClick={handleClose}
              aria-label="Kabelplan schließen"
              title="Kabelplan schließen"
              className="cad-btn cad-btn--line min-h-11 min-w-11 justify-center"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Interaktive Tabelle (Desktop) / Gestapelte Kartenliste (Handy) */}
      <div
        data-testid="kabelplan-scroll-container"
        className={
          phoneSheet
            ? 'min-h-0 flex-1 overflow-x-hidden overflow-y-auto bg-background'
            : 'min-h-0 flex-1 overflow-auto bg-background'
        }
      >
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
        ) : phoneSheet ? (
          <ul aria-label="Kabelplan" data-testid="kabelplan-card-list" className="flex flex-col gap-2.5 p-3">
            {filteredAndSortedRows.map((row) => {
              const isSelected = selectedEdgeId === row.edgeId;
              const crossSectionOptions = VDE_SIZES.includes(row.crossSectionMm2)
                ? VDE_SIZES
                : [...VDE_SIZES, row.crossSectionMm2].sort((a, b) => a - b);

              return (
                <li
                  key={row.edgeId}
                  ref={(el) => {
                    if (el) rowRefs.current.set(row.edgeId, el);
                    else rowRefs.current.delete(row.edgeId);
                  }}
                  data-testid={`kabelplan-row-${row.edgeId}`}
                  data-wire-id={row.wireId}
                  data-selected={isSelected ? 'true' : 'false'}
                  onClick={() => handleSelectRow(row.edgeId)}
                  className={`flex min-w-0 cursor-pointer flex-col gap-2 rounded border p-3 text-xs transition-colors ${
                    isSelected
                      ? 'border-copper bg-copper/10'
                      : row.hasWarning
                        ? 'border-destructive/40 bg-warn-critical-bg/20'
                        : 'border-rule bg-surface-panel'
                  }`}
                >
                  {/* Kopf: Kabel-ID + Status-Badge */}
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <button
                      type="button"
                      data-testid={`kabelplan-select-${row.edgeId}`}
                      aria-pressed={isSelected}
                      aria-label={`Leitung ${row.wireId} auswählen`}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleSelectRow(row.edgeId);
                      }}
                      className="inline-flex min-h-11 shrink-0 items-center rounded px-1.5 font-mono font-semibold whitespace-nowrap tabular-nums transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                    >
                      <span
                        className={`mr-1.5 inline-block h-2 w-2 shrink-0 rounded-full ${domainIndicatorClass(row.domain)}`}
                        aria-hidden="true"
                      />
                      <span className={isSelected ? 'text-copper' : 'text-foreground'}>{row.wireId}</span>
                    </button>
                    <div className="min-w-0">
                      <StatusBadge row={row} />
                    </div>
                  </div>

                  {/* Verbindung: Von -> Nach */}
                  <div className="min-w-0 leading-snug">
                    <div className="font-medium break-words whitespace-normal text-foreground">
                      {row.fromDesignator && (
                        <span className="mr-1 font-mono text-ink-soft">{row.fromDesignator}</span>
                      )}
                      <span>{row.fromLabel}</span>
                      {row.fromPolarity && (
                        <span className="ml-1 font-mono font-semibold text-ink-soft">
                          ({row.fromPolarity})
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] break-words whitespace-normal text-ink-soft">
                      <span aria-hidden="true" className="mr-1">
                        →
                      </span>
                      {row.toDesignator && <span className="mr-1 font-mono">{row.toDesignator}</span>}
                      <span>{row.toLabel}</span>
                      {row.toPolarity && (
                        <span className="ml-1 font-mono font-semibold">({row.toPolarity})</span>
                      )}
                    </div>
                  </div>

                  {/* Inline-Bearbeitung: Länge + Querschnitt */}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex min-w-0 flex-col gap-1">
                      <span className="text-[11px] font-medium text-ink-soft">Länge (m)</span>
                      <LengthCellInput
                        row={row}
                        readOnly={readOnlyShare}
                        fullWidth
                        onCommit={handleChangeLength}
                      />
                    </label>
                    <label className="flex min-w-0 flex-col gap-1">
                      <span className="text-[11px] font-medium text-ink-soft">Querschnitt</span>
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
                        className={`min-h-11 w-full rounded border bg-background px-2 font-mono text-xs text-foreground tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper disabled:cursor-not-allowed disabled:opacity-60 ${
                          row.undersized ? 'border-destructive' : 'border-control-border'
                        }`}
                      >
                        {crossSectionOptions.map((size) => (
                          <option key={size} value={String(size)}>
                            {formatCrossSectionDe(size)} mm²
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Elektrische Kennwerte: Strom, ΔU (%), Sicherung */}
                  <div className="grid grid-cols-3 gap-2 border-t border-rule pt-2">
                    <div className="min-w-0">
                      <div className="text-[11px] text-ink-soft">Strom</div>
                      <div className="font-mono font-medium text-foreground tabular-nums">
                        {formatNumberDe(row.currentA, 1)} A
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-ink-soft">ΔU (%)</div>
                      <div
                        className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                          row.hasDropError ? 'font-semibold text-destructive' : 'font-medium text-foreground'
                        }`}
                      >
                        <span>
                          {row.voltageDropPercent === null
                            ? '—'
                            : `${formatNumberDe(row.voltageDropPercent, 2)} %`}
                        </span>
                        {row.hasDropError && (
                          <AlertTriangle size={13} role="img" aria-label="Spannungsfall überschritten" />
                        )}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-ink-soft">Sicherung</div>
                      <div className="font-mono font-medium break-words whitespace-normal text-foreground tabular-nums">
                        {row.fuseLabel}
                      </div>
                    </div>
                  </div>

                  {/* Anschluss */}
                  <div className="border-t border-rule pt-1.5 text-[11px] break-words whitespace-normal text-ink-soft">
                    <span className="font-medium">Anschluss:</span> {row.terminationSummary}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <table
            aria-label="Kabelplan"
            className="w-full min-w-[960px] table-fixed border-collapse text-left text-xs"
          >
            <thead className="sticky top-0 z-10 border-b border-rule bg-surface-panel">
              <tr>
                <th scope="col" aria-sort={ariaSortFor('wireId')} className="w-[80px] px-2 py-0">
                  <button
                    type="button"
                    onClick={() => toggleSort('wireId')}
                    className="inline-flex min-h-11 items-center gap-1 font-semibold whitespace-nowrap text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>Kabel-ID</span>
                    {renderSortIcon('wireId')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('fromLabel')} className="min-w-[172px] px-2 py-0">
                  <button
                    type="button"
                    onClick={() => toggleSort('fromLabel')}
                    className="inline-flex min-h-11 items-center gap-1 font-semibold whitespace-nowrap text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>Verbindung</span>
                    {renderSortIcon('fromLabel')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('currentA')} className="w-[70px] px-2 py-0 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('currentA')}
                    className="ml-auto inline-flex min-h-11 items-center gap-1 font-semibold whitespace-nowrap text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>Strom</span>
                    {renderSortIcon('currentA')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('lengthM')} className="w-[86px] px-2 py-0 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('lengthM')}
                    className="ml-auto inline-flex min-h-11 items-center gap-1 font-semibold whitespace-nowrap text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>Länge (m)</span>
                    {renderSortIcon('lengthM')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('crossSectionMm2')} className="w-[96px] px-2 py-0">
                  <button
                    type="button"
                    onClick={() => toggleSort('crossSectionMm2')}
                    className="inline-flex min-h-11 items-center gap-1 font-semibold whitespace-nowrap text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>Querschnitt</span>
                    {renderSortIcon('crossSectionMm2')}
                  </button>
                </th>
                <th
                  scope="col"
                  aria-sort={ariaSortFor('voltageDropPercent')}
                  className="w-[76px] px-2 py-0 text-right"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort('voltageDropPercent')}
                    className="ml-auto inline-flex min-h-11 items-center gap-1 font-semibold whitespace-nowrap text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>ΔU (%)</span>
                    {renderSortIcon('voltageDropPercent')}
                  </button>
                </th>
                <th scope="col" aria-sort={ariaSortFor('fuseLabel')} className="w-[84px] px-2 py-0">
                  <button
                    type="button"
                    onClick={() => toggleSort('fuseLabel')}
                    className="inline-flex min-h-11 items-center gap-1 font-semibold whitespace-nowrap text-ink-soft hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                  >
                    <span>Sicherung</span>
                    {renderSortIcon('fuseLabel')}
                  </button>
                </th>
                <th
                  scope="col"
                  className="w-[168px] px-2 py-2.5 font-semibold whitespace-nowrap text-ink-soft"
                >
                  Status
                </th>
                <th
                  scope="col"
                  className="w-[128px] px-2 py-2.5 font-semibold whitespace-nowrap text-ink-soft"
                >
                  Anschluss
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
                    onClick={() => handleSelectRow(row.edgeId)}
                    onMouseEnter={() => setHighlightedEdgeId(row.edgeId)}
                    onMouseLeave={() => setHighlightedEdgeId(null)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-l-2 border-l-copper bg-copper/10'
                        : row.hasWarning
                          ? 'bg-warn-critical-bg/20 hover:bg-warn-critical-bg/35'
                          : 'hover:bg-surface-hover'
                    }`}
                  >
                    <td className="px-1 py-0.5 font-mono font-semibold whitespace-nowrap tabular-nums">
                      <button
                        type="button"
                        data-testid={`kabelplan-select-${row.edgeId}`}
                        aria-pressed={isSelected}
                        aria-label={`Leitung ${row.wireId} auswählen`}
                        onClick={(event) => {
                          event.stopPropagation();
                          handleSelectRow(row.edgeId);
                        }}
                        className="inline-flex min-h-11 w-full items-center rounded px-1.5 text-left whitespace-nowrap transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper"
                      >
                        <span
                          className={`mr-1.5 inline-block h-2 w-2 shrink-0 rounded-full ${domainIndicatorClass(row.domain)}`}
                          aria-hidden="true"
                        />
                        <span className={isSelected ? 'text-copper' : 'text-foreground'}>{row.wireId}</span>
                      </button>
                    </td>
                    <td className="px-2 py-1 leading-tight">
                      <div className="font-medium break-words whitespace-normal text-foreground">
                        {row.fromDesignator && (
                          <span className="mr-1 font-mono text-ink-soft">{row.fromDesignator}</span>
                        )}
                        <span>{row.fromLabel}</span>
                        {row.fromPolarity && (
                          <span className="ml-1 font-mono font-semibold text-ink-soft">
                            ({row.fromPolarity})
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] break-words whitespace-normal text-ink-soft">
                        <span aria-hidden="true" className="mr-1">
                          →
                        </span>
                        {row.toDesignator && <span className="mr-1 font-mono">{row.toDesignator}</span>}
                        <span>{row.toLabel}</span>
                        {row.toPolarity && (
                          <span className="ml-1 font-mono font-semibold">({row.toPolarity})</span>
                        )}
                      </div>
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
                        className={`min-h-11 w-full rounded border bg-background px-1.5 font-mono text-xs text-foreground tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper disabled:cursor-not-allowed disabled:opacity-60 ${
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
                    >
                      <span className="inline-flex items-center justify-end gap-1">
                        <span>
                          {row.voltageDropPercent === null
                            ? '—'
                            : `${formatNumberDe(row.voltageDropPercent, 2)} %`}
                        </span>
                        {row.hasDropError && (
                          <AlertTriangle size={13} role="img" aria-label="Spannungsfall überschritten" />
                        )}
                      </span>
                    </td>
                    <td className="px-2 py-1 font-mono break-words whitespace-normal text-foreground tabular-nums">
                      {row.fuseLabel}
                    </td>
                    <td className="px-2 py-1">
                      <StatusBadge row={row} />
                    </td>
                    <td className="px-2 py-1 break-words whitespace-normal text-ink-soft">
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
