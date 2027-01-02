'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { cn } from '@/lib/utils';

export interface ResponsiveTableFrameProps {
  children: ReactNode;
  /** Optionale Tabellenüberschrift oberhalb des Rahmens. */
  caption?: ReactNode;
  /** Semantisches Element für die Überschrift (`figcaption` innerhalb von `<figure>`, sonst `p`). */
  captionAs?: 'figcaption' | 'p';
  /** ARIA-Rolle des fokussierbaren Scroll-Containers (WCAG 2.1.1 / `scrollable-region-focusable`). */
  role?: 'group' | 'region';
  /** Barrierefreier Name, falls keine sichtbare Überschrift über `ariaLabelledBy` verknüpft ist. */
  ariaLabel?: string;
  /** ID einer sichtbaren Überschrift, die den Scroll-Container benennt. */
  ariaLabelledBy?: string;
  /** Zusätzliche Klassen für den äußeren Wrapper. */
  className?: string;
}

interface ScrollState {
  hasOverflow: boolean;
  canScrollRight: boolean;
}

/**
 * Gemeinsamer Rahmen für breite Datentabellen auf SEO- und Wissensseiten.
 *
 * - Erhält Tastatur-Fokussierbarkeit (`tabIndex={0}`, sichtbarer Fokusring,
 *   ARIA-Rolle + Name) gegen `scrollable-region-focusable` (WCAG 2.1.1).
 * - Zeigt auf schmalen Viewports (und bei erkanntem Horizontal-Überlauf) einen
 *   kompakten deutschen Wisch-Hinweis (`Wischen für alle Spalten`).
 * - Blendet eine dezente rechte Verlaufskante innerhalb des Rahmens ein,
 *   solange rechts weitere Spalten liegen.
 */
export function ResponsiveTableFrame({
  children,
  caption,
  captionAs = 'p',
  role = 'group',
  ariaLabel,
  ariaLabelledBy,
  className,
}: ResponsiveTableFrameProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollState, setScrollState] = useState<ScrollState>({
    hasOverflow: false,
    canScrollRight: false,
  });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const update = () => {
      const overflowPx = el.scrollWidth - el.clientWidth;
      const hasOverflow = overflowPx > 1;
      const canScrollRight = overflowPx - el.scrollLeft > 1;
      setScrollState((prev) =>
        prev.hasOverflow === hasOverflow && prev.canScrollRight === canScrollRight
          ? prev
          : { hasOverflow, canScrollRight }
      );
    };

    update();
    el.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(update);
      observer.observe(el);
      const firstChild = el.firstElementChild;
      if (firstChild) observer.observe(firstChild);
    }

    return () => {
      el.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      observer?.disconnect();
    };
  }, []);

  const CaptionTag = captionAs;
  const scrollHintVisibility = scrollState.hasOverflow ? 'inline-flex' : 'inline-flex md:hidden';

  return (
    <div className={className}>
      {caption ? (
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <CaptionTag className="caption-xs text-ink-soft">{caption}</CaptionTag>
          <span
            className={cn(
              'caption-xs items-center gap-1 whitespace-nowrap text-ink-soft',
              scrollHintVisibility
            )}
          >
            Wischen für alle Spalten
            <span aria-hidden="true">→</span>
          </span>
        </div>
      ) : (
        <div className={cn('mb-2 justify-end', scrollState.hasOverflow ? 'flex' : 'flex md:hidden')}>
          <span className="caption-xs inline-flex items-center gap-1 whitespace-nowrap text-ink-soft">
            Wischen für alle Spalten
            <span aria-hidden="true">→</span>
          </span>
        </div>
      )}

      <div className="relative">
        <div
          ref={scrollRef}
          role={role}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          tabIndex={0}
          className="overflow-x-auto border border-rule bg-bone focus-visible:ring-2 focus-visible:ring-oxide focus-visible:outline-none focus-visible:ring-inset"
        >
          {children}
        </div>
        <div
          aria-hidden="true"
          data-scroll-fade={scrollState.canScrollRight ? 'visible' : 'hidden'}
          className={cn(
            'pointer-events-none absolute inset-y-px right-px w-8 bg-linear-to-r from-transparent to-bone transition-opacity duration-150',
            scrollState.canScrollRight ? 'opacity-100' : 'opacity-0'
          )}
        />
      </div>
    </div>
  );
}
