'use client';

import {
  type FocusEvent,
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
import type { PlannerState } from '../../../store/slices/types';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { useRevisionGatedSnapshot } from '../hooks/useRevisionGatedSnapshot';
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
export type CanvasSearchSessionState = {
  open: boolean;
  query: string;
  activeIndex: number;
  hasFocusedCurrent: boolean;
  previousFocus: HTMLElement | null;
  restoreInputFocus: boolean;
};

export type CanvasSearchSession = {
  getState: () => Readonly<CanvasSearchSessionState>;
  patch: (partial: Partial<CanvasSearchSessionState>) => void;
};

export function createCanvasSearchSession(): CanvasSearchSession {
  let state: CanvasSearchSessionState = {
    open: false,
    query: '',
    activeIndex: 0,
    hasFocusedCurrent: false,
    previousFocus: null,
    restoreInputFocus: false,
  };
  return {
    getState: () => state,
    patch: (partial) => {
      state = { ...state, ...partial };
    },
  };
}

type CanvasSearchBarProps = {
  /**
   * `slot`: sitzt im koordinierten oberen Canvas-HUD-Raster linksbündig
   * (kein absolutes Überdecken anderer Panels).
   * `floating` (Standard): oben links verankert (z. B. in der
   * Stromkreise-Ansicht oder im isolierten Komponententest).
   */
  variant?: 'floating' | 'slot';
  /**
   * Optionale Sitzung des übergeordneten Canvas-Containers, damit
   * Suchzustand und Fokus beim Wechsel zwischen Stromkreise-Tabelle und
   * ReactFlow-Ansicht erhalten bleiben, ohne Re-Renders im Parent auszulösen.
   */
  session?: CanvasSearchSession;
};

type CanvasSearchPanelProps = {
  variant: 'floating' | 'slot';
  query: string;
  onQueryChange: (nextQuery: string) => void;
  onClose: () => void;
  containerRef: RefObject<HTMLDivElement | null>;
  inputRef: RefObject<HTMLInputElement | null>;
  session?: CanvasSearchSession;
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

function readSearchGraphSnapshot(state: PlannerState) {
  return {
    nodes: state.nodes,
    edges: state.edges,
    waterNodes: state.waterNodes,
    waterEdges: state.waterEdges,
  };
}

function selectSearchGraphInvalidationKey(state: PlannerState): string {
  const isWater = state.viewMode === 'water';
  const planNodeCount = isWater ? (state.waterNodes?.length ?? 0) : (state.nodes?.length ?? 0);
  const planEdgeCount = isWater ? (state.waterEdges?.length ?? 0) : (state.edges?.length ?? 0);
  return `${state.viewMode}:${state.planView}:${state.electricalRevision ?? 0}:${planNodeCount}:${planEdgeCount}`;
}

function CanvasSearchPanel({
  variant,
  query,
  onQueryChange,
  onClose,
  containerRef,
  inputRef,
  session,
}: CanvasSearchPanelProps) {
  const instanceId = useId();
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, session?.getState().activeIndex ?? 0));
  const hasFocusedCurrentRef = useRef(session?.getState().hasFocusedCurrent ?? false);

  const { viewMode, planView, electricalRevision } = usePlannerStore(
    useShallow((state) => ({
      viewMode: state.viewMode,
      planView: state.planView,
      electricalRevision: state.electricalRevision,
    }))
  );

  const { snapshot: graphArrays } = useRevisionGatedSnapshot(
    'contentRevision',
    readSearchGraphSnapshot,
    selectSearchGraphInvalidationKey
  );

  const graphSource = useMemo(() => {
    const singleLineProjection =
      viewMode === 'electric' && planView === 'single-line'
        ? getMemoizedSingleLineProjection(graphArrays.nodes, graphArrays.edges, electricalRevision ?? 0)
        : null;
    return {
      viewMode,
      planView,
      singleLineProjection,
      nodes: graphArrays.nodes,
      edges: graphArrays.edges,
      waterNodes: graphArrays.waterNodes,
      waterEdges: graphArrays.waterEdges,
    };
  }, [viewMode, planView, electricalRevision, graphArrays]);

  const totalElements = useMemo(() => countSearchableElements(graphSource), [graphSource]);

  const matches = useMemo(() => searchCanvasElements(query, graphSource), [query, graphSource]);

  const safeActiveIndex = matches.length === 0 ? -1 : Math.max(0, Math.min(activeIndex, matches.length - 1));

  useEffect(() => {
    if (!session) return;
    if (safeActiveIndex >= 0 && session.getState().activeIndex !== safeActiveIndex) {
      session.patch({ activeIndex: safeActiveIndex });
    }
  }, [safeActiveIndex, session]);

  const focusMatch = useCallback(
    (match: CanvasSearchMatch | undefined, index: number) => {
      if (!match) return;
      setActiveIndex(index);
      hasFocusedCurrentRef.current = true;
      session?.patch({ activeIndex: index, hasFocusedCurrent: true });
      usePlannerStore.getState().focusElement(match.id, match.elementType);
    },
    [session]
  );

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
    session?.patch({ activeIndex: 0, hasFocusedCurrent: false });
  };

  const handleContainerFocus = () => {
    session?.patch({ restoreInputFocus: true });
  };

  const handleContainerBlur = (event: FocusEvent<HTMLDivElement>) => {
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && containerRef.current?.contains(nextTarget)) {
      return;
    }
    session?.patch({ restoreInputFocus: false });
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
      ? 'pointer-events-auto relative z-popover w-full max-w-full rounded border border-rule-strong bg-surface-panel shadow-[var(--cad-shadow-overlay)] md:w-80'
      : 'pointer-events-auto absolute top-3 inset-x-3 z-popover max-w-[calc(100%-1.5rem)] rounded border border-rule-strong bg-surface-panel shadow-[var(--cad-shadow-overlay)] md:right-auto md:left-3 md:w-80';

  return (
    <div
      ref={containerRef}
      data-testid="canvas-search-bar"
      role="search"
      aria-label="Im Plan suchen"
      onFocus={handleContainerFocus}
      onBlur={handleContainerBlur}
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
                        className="shrink-0 rounded border border-rule bg-surface-raised px-1.5 py-0.5 text-xs font-medium text-muted-foreground"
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

export function CanvasSearchBar({ variant = 'floating', session }: CanvasSearchBarProps = {}) {
  const [open, setOpen] = useState(() => session?.getState().open ?? false);
  const [query, setQuery] = useState(() => session?.getState().query ?? '');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(session?.getState().previousFocus ?? null);
  const pendingFocusModeRef = useRef<'none' | 'select' | 'focus'>(
    session?.getState().open && session.getState().restoreInputFocus ? 'focus' : 'none'
  );
  const openRef = useRef(open);

  const setPreviousFocus = useCallback(
    (element: HTMLElement | null) => {
      previousFocusRef.current = element;
      session?.patch({ previousFocus: element });
    },
    [session]
  );

  const handleQueryChange = useCallback(
    (nextQuery: string) => {
      session?.patch({ query: nextQuery });
      setQuery(nextQuery);
    },
    [session]
  );

  const focusInputAndSelect = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  useEffect(() => {
    openRef.current = open;
    session?.patch({ open });
    usePlannerStore.getState().setCanvasSearchOpen?.(open);
    window.dispatchEvent(new CustomEvent(CANVAS_SEARCH_STATE_EVENT, { detail: { open } }));
  }, [open, session]);

  useEffect(() => {
    if (!open) return;
    const mode = pendingFocusModeRef.current;
    if (mode === 'none') return;
    pendingFocusModeRef.current = 'none';
    if (mode === 'select') {
      focusInputAndSelect();
      return;
    }
    const active = document.activeElement;
    const focusMovedOutside =
      active instanceof HTMLElement &&
      active !== document.body &&
      active !== document.documentElement &&
      !(containerRef.current?.contains(active) ?? false);
    if (focusMovedOutside) {
      session?.patch({ restoreInputFocus: false });
      return;
    }
    inputRef.current?.focus({ preventScroll: true });
  }, [focusInputAndSelect, open, session]);

  useEffect(() => {
    return () => {
      pendingFocusModeRef.current = 'none';
      if (!session && openRef.current) {
        usePlannerStore.getState().setCanvasSearchOpen?.(false);
        window.dispatchEvent(new CustomEvent(CANVAS_SEARCH_STATE_EVENT, { detail: { open: false } }));
      }
    };
  }, [session]);

  const restorePreviousFocus = useCallback(() => {
    const previous = previousFocusRef.current;
    setPreviousFocus(null);
    if (
      previous &&
      document.body.contains(previous) &&
      previous !== document.body &&
      previous !== document.documentElement &&
      isFocusableVisible(previous)
    ) {
      previous.focus({ preventScroll: true });
    }
  }, [setPreviousFocus]);

  const resetClosedSession = useCallback(() => {
    session?.patch({
      open: false,
      activeIndex: 0,
      hasFocusedCurrent: false,
      restoreInputFocus: false,
    });
  }, [session]);

  useEffect(() => {
    const handleOpen = () => {
      if (openRef.current) {
        session?.patch({ restoreInputFocus: true });
        focusInputAndSelect();
        return;
      }
      const active = document.activeElement;
      setPreviousFocus(
        active instanceof HTMLElement && active !== document.body && active !== document.documentElement
          ? active
          : null
      );
      openRef.current = true;
      session?.patch({ open: true, restoreInputFocus: true });
      pendingFocusModeRef.current = 'select';
      setOpen(true);
    };
    const handleCloseEvent = () => {
      if (!openRef.current) return;
      pendingFocusModeRef.current = 'none';
      const active = document.activeElement;
      const focusMovedOutside =
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement &&
        !(containerRef.current?.contains(active) ?? false);
      if (focusMovedOutside) {
        setPreviousFocus(null);
      } else {
        restorePreviousFocus();
      }
      openRef.current = false;
      resetClosedSession();
      setOpen(false);
    };
    window.addEventListener(OPEN_CANVAS_SEARCH_EVENT, handleOpen);
    window.addEventListener(CLOSE_CANVAS_SEARCH_EVENT, handleCloseEvent);
    return () => {
      window.removeEventListener(OPEN_CANVAS_SEARCH_EVENT, handleOpen);
      window.removeEventListener(CLOSE_CANVAS_SEARCH_EVENT, handleCloseEvent);
    };
  }, [focusInputAndSelect, resetClosedSession, restorePreviousFocus, session, setPreviousFocus]);

  const handleClose = useCallback(() => {
    pendingFocusModeRef.current = 'none';
    restorePreviousFocus();
    openRef.current = false;
    resetClosedSession();
    setOpen(false);
  }, [resetClosedSession, restorePreviousFocus]);

  if (!open) return null;

  return (
    <CanvasSearchPanel
      variant={variant}
      query={query}
      onQueryChange={handleQueryChange}
      onClose={handleClose}
      containerRef={containerRef}
      inputRef={inputRef}
      session={session}
    />
  );
}
