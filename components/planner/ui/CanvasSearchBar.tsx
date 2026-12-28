'use client';

import {
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { getMemoizedSingleLineProjection } from '../utils/singleLineProjection';
import {
  CANVAS_SEARCH_STATE_EVENT,
  CLOSE_CANVAS_SEARCH_EVENT,
  countSearchableElements,
  OPEN_CANVAS_SEARCH_EVENT,
  searchCanvasElements,
  type CanvasSearchMatch,
} from '../utils/canvasSearch';

/**
 * Schwebende Canvas-Suche (Strg+F / Bearbeiten → Im Plan suchen).
 *
 * Durchsucht platzierte Bauteile und Leitungen im aktiven Planmodus (Elektrik
 * oder Wasser) und springt per `focusElement` direkt auf den gewählten Treffer.
 */
type CanvasSearchBarProps = {
  /**
   * `slot`: sitzt im koordinierten oberen Canvas-HUD-Raster linksbündig
   * (kein absolutes Überdecken anderer Panels).
   * `floating` (Standard): oben links verankert (z. B. in der
   * Stromkreise-Ansicht oder im isolierten Komponententest).
   */
  variant?: 'floating' | 'slot';
};

type CanvasSearchPanelProps = {
  variant: 'floating' | 'slot';
  query: string;
  onQueryChange: (nextQuery: string) => void;
  onClose: () => void;
  containerRef: RefObject<HTMLDivElement | null>;
  inputRef: RefObject<HTMLInputElement | null>;
};

function isFocusableVisible(element: HTMLElement): boolean {
  if (element.closest('[inert], [hidden], [aria-hidden="true"]')) return false;
  if ('disabled' in element && Boolean((element as HTMLButtonElement).disabled)) return false;

  if (typeof element.checkVisibility === 'function') {
    return element.checkVisibility({ checkVisibilityCSS: true });
  }

  let current: HTMLElement | null = element;
  while (current) {
    const style = window.getComputedStyle(current);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (current === document.body) break;
    current = current.parentElement;
  }
  return true;
}

function CanvasSearchPanel({
  variant,
  query,
  onQueryChange,
  onClose,
  containerRef,
  inputRef,
}: CanvasSearchPanelProps) {
  const instanceId = useId();
  const [activeIndex, setActiveIndex] = useState(0);
  const hasFocusedCurrentRef = useRef(false);

  const {
    viewMode,
    planView,
    electricalRevision,
    contentRevision,
    planNodeCount,
    planEdgeCount,
    fallbackNodes,
    fallbackEdges,
    fallbackWaterNodes,
    fallbackWaterEdges,
  } = usePlannerStore(
    useShallow((state) => {
      const isWater = state.viewMode === 'water';
      const hasContentRev = typeof state.contentRevision === 'number';
      return {
        viewMode: state.viewMode,
        planView: state.planView,
        electricalRevision: state.electricalRevision,
        contentRevision: state.contentRevision,
        planNodeCount: isWater ? (state.waterNodes?.length ?? 0) : (state.nodes?.length ?? 0),
        planEdgeCount: isWater ? (state.waterEdges?.length ?? 0) : (state.edges?.length ?? 0),
        fallbackNodes: hasContentRev ? null : state.nodes,
        fallbackEdges: hasContentRev ? null : state.edges,
        fallbackWaterNodes: hasContentRev ? null : state.waterNodes,
        fallbackWaterEdges: hasContentRev ? null : state.waterEdges,
      };
    })
  );

  const graphSource = useMemo(() => {
    const state = usePlannerStore.getState();
    const resolvedNodes = fallbackNodes ?? state.nodes;
    const resolvedEdges = fallbackEdges ?? state.edges;
    const singleLineProjection =
      viewMode === 'electric' && planView === 'single-line'
        ? getMemoizedSingleLineProjection(resolvedNodes, resolvedEdges, electricalRevision ?? 0)
        : null;
    return {
      viewMode,
      planView,
      singleLineProjection,
      nodes: resolvedNodes,
      edges: resolvedEdges,
      waterNodes: fallbackWaterNodes ?? state.waterNodes,
      waterEdges: fallbackWaterEdges ?? state.waterEdges,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Graph-Arrays werden gezielt bei Änderungen von viewMode, planView, electricalRevision, contentRevision oder Elementanzahl (bzw. Fallback-Arrays in Teil-Mocks) über getState() gelesen.
  }, [
    viewMode,
    planView,
    electricalRevision,
    contentRevision,
    planNodeCount,
    planEdgeCount,
    fallbackNodes,
    fallbackEdges,
    fallbackWaterNodes,
    fallbackWaterEdges,
  ]);

  const totalElements = useMemo(() => countSearchableElements(graphSource), [graphSource]);

  const matches = useMemo(() => searchCanvasElements(query, graphSource), [query, graphSource]);

  const safeActiveIndex = matches.length === 0 ? -1 : Math.min(activeIndex, matches.length - 1);

  const focusMatch = useCallback((match: CanvasSearchMatch | undefined, index: number) => {
    if (!match) return;
    setActiveIndex(index);
    hasFocusedCurrentRef.current = true;
    usePlannerStore.getState().focusElement(match.id, match.elementType);
  }, []);

  const stepMatch = useCallback(
    (direction: 1 | -1, fromKeyboard: boolean) => {
      if (matches.length === 0) return;
      let nextIndex: number;
      if (fromKeyboard && !hasFocusedCurrentRef.current) {
        nextIndex = direction === 1 ? 0 : matches.length - 1;
      } else {
        const base = safeActiveIndex < 0 ? 0 : safeActiveIndex;
        nextIndex = (base + direction + matches.length) % matches.length;
      }
      focusMatch(matches[nextIndex], nextIndex);
    },
    [matches, safeActiveIndex, focusMatch]
  );

  const handleQueryChange = (nextQuery: string) => {
    onQueryChange(nextQuery);
    setActiveIndex(0);
    hasFocusedCurrentRef.current = false;
  };

  const handleContainerKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      onClose();
    }
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      stepMatch(event.shiftKey ? -1 : 1, true);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      stepMatch(1, false);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      stepMatch(-1, false);
    }
  };

  const trimmedQuery = query.trim();
  const isEmptyPlanWithoutQuery = totalElements === 0 && trimmedQuery.length === 0;
  const isNoMatchQuery = trimmedQuery.length > 0 && matches.length === 0;
  const showEmptyState = isEmptyPlanWithoutQuery || isNoMatchQuery;
  const emptyStateMessage = isEmptyPlanWithoutQuery ? 'Noch keine Bauteile im Plan' : 'Keine Treffer im Plan';
  const showResults = trimmedQuery.length > 0 && matches.length > 0;
  const listboxId = `${instanceId}-listbox`;
  const getOptionId = (index: number) => `${instanceId}-option-${index}`;
  const activeOptionId = showResults && safeActiveIndex >= 0 ? getOptionId(safeActiveIndex) : undefined;
  const counterText =
    matches.length > 0
      ? `${safeActiveIndex + 1} / ${matches.length}`
      : trimmedQuery.length > 0
        ? '0 / 0'
        : '';

  const positionClass =
    variant === 'slot'
      ? 'pointer-events-auto relative z-popover w-full max-w-full rounded border border-rule-strong bg-surface-panel shadow-md md:w-80'
      : 'pointer-events-auto absolute top-3 inset-x-3 z-popover max-w-[calc(100%-1.5rem)] rounded border border-rule-strong bg-surface-panel shadow-md md:right-auto md:left-3 md:w-80';

  return (
    <div
      ref={containerRef}
      data-testid="canvas-search-bar"
      role="search"
      aria-label="Im Plan suchen"
      onKeyDown={handleContainerKeyDown}
      className={positionClass}
    >
      <div className="flex items-center gap-1 border-b border-rule p-2">
        <div className="relative flex min-w-0 flex-1 items-center">
          <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-oxide" aria-hidden="true" />
          <input
            ref={inputRef}
            data-testid="canvas-search-input"
            type="text"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showResults}
            aria-controls={showResults ? listboxId : undefined}
            aria-activedescendant={activeOptionId}
            value={query}
            onChange={(event) => handleQueryChange(event.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Im Plan suchen…"
            aria-label="Im Plan suchen"
            className="h-8 w-full rounded border border-oxide bg-surface-raised pr-2 pl-7 text-xs text-ink placeholder:text-muted-foreground focus:ring-2 focus:ring-ring focus:outline-none"
          />
        </div>

        {counterText && (
          <span
            data-testid="canvas-search-counter"
            aria-live={showEmptyState ? 'off' : 'polite'}
            className="shrink-0 px-1 font-mono text-xs text-muted-foreground tabular-nums"
          >
            {counterText}
          </span>
        )}

        <button
          type="button"
          data-testid="canvas-search-prev"
          onClick={() => stepMatch(-1, false)}
          disabled={matches.length === 0}
          aria-label="Vorheriger Treffer"
          title="Vorheriger Treffer (Shift+Enter)"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronUp className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          data-testid="canvas-search-next"
          onClick={() => stepMatch(1, false)}
          disabled={matches.length === 0}
          aria-label="Nächster Treffer"
          title="Nächster Treffer (Enter)"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          data-testid="canvas-search-close"
          onClick={onClose}
          aria-label="Suche schließen"
          title="Schließen (Esc)"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {showResults && (
        <div
          id={listboxId}
          data-testid="canvas-search-results"
          role="listbox"
          aria-label="Suchergebnisse im Plan"
          className="max-h-48 divide-y divide-rule overflow-y-auto md:max-h-32 2xl:max-h-64"
        >
          {matches.map((match, index) => {
            const isActive = index === safeActiveIndex;
            const badgeText = match.designator ?? (match.elementType === 'edge' ? 'Ltg' : '—');
            return (
              <button
                key={`${match.elementType}:${match.id}`}
                id={getOptionId(index)}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={isActive}
                data-testid={`canvas-search-result-${index}`}
                onClick={() => focusMatch(match, index)}
                className={`flex w-full items-start gap-2.5 px-2.5 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset ${
                  isActive
                    ? 'border-l-2 border-oxide bg-oxide/10'
                    : 'border-l-2 border-transparent hover:bg-surface-hover'
                }`}
              >
                <span
                  className={`shrink-0 rounded border border-rule bg-surface-raised px-1.5 py-0.5 font-mono text-xs tabular-nums ${
                    isActive ? 'text-oxide' : 'text-muted-foreground'
                  }`}
                >
                  {badgeText}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-ink">
                      {match.title}
                    </span>
                    {match.viewHint && (
                      <span
                        data-testid={`canvas-search-result-hint-${index}`}
                        className="shrink-0 rounded border border-rule bg-surface-raised px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                      >
                        {match.viewHint}
                      </span>
                    )}
                  </span>
                  <span className="block truncate font-mono text-xs text-muted-foreground">
                    {match.subtitle}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div role="status" aria-live="polite" aria-atomic="true">
        {showEmptyState && (
          <div data-testid="canvas-search-empty" className="px-3 py-2.5 text-xs text-muted-foreground">
            {emptyStateMessage}
          </div>
        )}
      </div>
    </div>
  );
}

export function CanvasSearchBar({ variant = 'floating' }: CanvasSearchBarProps = {}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const openRafRef = useRef<number | null>(null);
  const openRef = useRef(open);

  useEffect(() => {
    openRef.current = open;
    usePlannerStore.getState().setCanvasSearchOpen?.(open);
    window.dispatchEvent(new CustomEvent(CANVAS_SEARCH_STATE_EVENT, { detail: { open } }));
  }, [open]);

  useEffect(() => {
    return () => {
      if (openRafRef.current !== null) {
        window.cancelAnimationFrame(openRafRef.current);
        openRafRef.current = null;
      }
      if (openRef.current) {
        usePlannerStore.getState().setCanvasSearchOpen?.(false);
        window.dispatchEvent(new CustomEvent(CANVAS_SEARCH_STATE_EVENT, { detail: { open: false } }));
      }
    };
  }, []);

  const focusInputAndSelect = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  const restorePreviousFocus = useCallback(() => {
    const previous = previousFocusRef.current;
    previousFocusRef.current = null;
    if (
      previous &&
      document.body.contains(previous) &&
      previous !== document.body &&
      previous !== document.documentElement &&
      isFocusableVisible(previous)
    ) {
      previous.focus({ preventScroll: true });
    }
  }, []);

  const cancelPendingOpenFocus = useCallback(() => {
    if (openRafRef.current !== null) {
      window.cancelAnimationFrame(openRafRef.current);
      openRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    const handleOpen = () => {
      if (openRef.current) {
        focusInputAndSelect();
        return;
      }
      const active = document.activeElement;
      previousFocusRef.current =
        active instanceof HTMLElement && active !== document.body && active !== document.documentElement
          ? active
          : null;
      openRef.current = true;
      setOpen(true);
      cancelPendingOpenFocus();
      openRafRef.current = window.requestAnimationFrame(() => {
        openRafRef.current = null;
        focusInputAndSelect();
      });
    };
    const handleCloseEvent = () => {
      if (!openRef.current) return;
      cancelPendingOpenFocus();
      const active = document.activeElement;
      const focusMovedOutside =
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement &&
        !(containerRef.current?.contains(active) ?? false);
      if (focusMovedOutside) {
        previousFocusRef.current = null;
      } else {
        restorePreviousFocus();
      }
      openRef.current = false;
      setOpen(false);
    };
    window.addEventListener(OPEN_CANVAS_SEARCH_EVENT, handleOpen);
    window.addEventListener(CLOSE_CANVAS_SEARCH_EVENT, handleCloseEvent);
    return () => {
      window.removeEventListener(OPEN_CANVAS_SEARCH_EVENT, handleOpen);
      window.removeEventListener(CLOSE_CANVAS_SEARCH_EVENT, handleCloseEvent);
    };
  }, [cancelPendingOpenFocus, focusInputAndSelect, restorePreviousFocus]);

  const handleClose = useCallback(() => {
    cancelPendingOpenFocus();
    restorePreviousFocus();
    openRef.current = false;
    setOpen(false);
  }, [cancelPendingOpenFocus, restorePreviousFocus]);

  if (!open) return null;

  return (
    <CanvasSearchPanel
      variant={variant}
      query={query}
      onQueryChange={setQuery}
      onClose={handleClose}
      containerRef={containerRef}
      inputRef={inputRef}
    />
  );
}
