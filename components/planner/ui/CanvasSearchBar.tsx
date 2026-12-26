'use client';

import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlannerStore } from '../../../store/usePlannerStore';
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

export function CanvasSearchBar({ variant = 'floating' }: CanvasSearchBarProps = {}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const hasFocusedCurrentRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const openRef = useRef(open);

  useEffect(() => {
    openRef.current = open;
    usePlannerStore.getState().setCanvasSearchOpen?.(open);
    window.dispatchEvent(new CustomEvent(CANVAS_SEARCH_STATE_EVENT, { detail: { open } }));
  }, [open]);

  useEffect(() => {
    return () => {
      if (openRef.current) {
        usePlannerStore.getState().setCanvasSearchOpen?.(false);
        window.dispatchEvent(new CustomEvent(CANVAS_SEARCH_STATE_EVENT, { detail: { open: false } }));
      }
    };
  }, []);

  const { viewMode, nodes, edges, waterNodes, waterEdges } = usePlannerStore(
    useShallow((state) => ({
      viewMode: state.viewMode,
      nodes: state.nodes,
      edges: state.edges,
      waterNodes: state.waterNodes,
      waterEdges: state.waterEdges,
    }))
  );

  const totalElements = useMemo(
    () => countSearchableElements({ viewMode, nodes, edges, waterNodes, waterEdges }),
    [viewMode, nodes, edges, waterNodes, waterEdges]
  );

  const matches = useMemo(
    () => searchCanvasElements(query, { viewMode, nodes, edges, waterNodes, waterEdges }),
    [query, viewMode, nodes, edges, waterNodes, waterEdges]
  );

  const safeActiveIndex = matches.length === 0 ? -1 : Math.min(activeIndex, matches.length - 1);

  const focusInputAndSelect = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  useEffect(() => {
    const handleOpen = () => {
      if (openRef.current) {
        focusInputAndSelect();
        return;
      }
      setOpen(true);
      window.requestAnimationFrame(() => {
        focusInputAndSelect();
      });
    };
    const handleCloseEvent = () => {
      setOpen(false);
    };
    window.addEventListener(OPEN_CANVAS_SEARCH_EVENT, handleOpen);
    window.addEventListener(CLOSE_CANVAS_SEARCH_EVENT, handleCloseEvent);
    return () => {
      window.removeEventListener(OPEN_CANVAS_SEARCH_EVENT, handleOpen);
      window.removeEventListener(CLOSE_CANVAS_SEARCH_EVENT, handleCloseEvent);
    };
  }, [focusInputAndSelect]);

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
    setQuery(nextQuery);
    setActiveIndex(0);
    hasFocusedCurrentRef.current = false;
  };

  const handleClose = useCallback(() => {
    setOpen(false);
  }, []);

  const handleContainerKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      handleClose();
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

  if (!open) return null;

  const trimmedQuery = query.trim();
  const isEmptyPlanWithoutQuery = totalElements === 0 && trimmedQuery.length === 0;
  const isNoMatchQuery = trimmedQuery.length > 0 && matches.length === 0;
  const showEmptyState = isEmptyPlanWithoutQuery || isNoMatchQuery;
  const emptyStateMessage = isEmptyPlanWithoutQuery ? 'Noch keine Bauteile im Plan' : 'Keine Treffer im Plan';
  const showResults = trimmedQuery.length > 0 && matches.length > 0;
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
            aria-live="polite"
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
          onClick={handleClose}
          aria-label="Suche schließen"
          title="Schließen (Esc)"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {showResults && (
        <div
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
                type="button"
                role="option"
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
                  <span className="block truncate text-xs font-semibold text-ink">{match.title}</span>
                  <span className="block truncate font-mono text-xs text-muted-foreground">
                    {match.subtitle}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {showEmptyState && (
        <div data-testid="canvas-search-empty" className="px-3 py-2.5 text-xs text-muted-foreground">
          {emptyStateMessage}
        </div>
      )}
    </div>
  );
}
