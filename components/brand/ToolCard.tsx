import Link from 'next/link';
import { ArrowRight, type LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

/**
 * components/brand/ToolCard.tsx — eine Karte für ein Werkzeug.
 *
 * Ein Werkzeug bekommt eine Karte mit eigenem Titel (`h3`), weil die Karte
 * unter einer H2 steht: Die Ebene sagt, was zusammengehört, nicht die
 * Schriftgröße. Vorher trug der Titel ein `span` — für Screenreader war die
 * Kartenzeile damit nur ein langer Verweistext ohne Gliederung.
 *
 * Der Akzent bleibt knapp: nur das Werkzeug, mit dem ein Plan beginnt, trägt
 * die Akzentkante. Würden alle vier Karten Akzent tragen, wäre keine mehr
 * hervorgehoben (Designkonzept 2026-10, „der eine Akzent“).
 */
export interface ToolCardProps {
  href: string;
  title: string;
  body: string;
  cta: string;
  icon: LucideIcon;
  /** Der Einstieg: Kante und Symbol tragen den Akzent. */
  primary?: boolean;
  /** Etikett oben rechts, z. B. „Starte hier“. */
  badge?: string;
  className?: string;
}

export function ToolCard({
  href,
  title,
  body,
  cta,
  icon: Icon,
  primary = false,
  badge,
  className,
}: ToolCardProps) {
  return (
    <Link
      href={href}
      data-recommended={badge ? 'true' : undefined}
      className={cn(
        'group flex h-full flex-col justify-between gap-4 border-t pt-4 pb-3 transition-colors',
        'hover:bg-surface-panel/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide',
        primary ? 'border-t-2 border-oxide' : 'border-control-border',
        className
      )}
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Icon
              className={cn('h-4 w-4 shrink-0', primary ? 'text-oxide' : 'text-ink')}
              aria-hidden="true"
            />
            <h3 className="font-display text-md leading-snug font-semibold text-ink">{title}</h3>
          </div>
        </div>
        {badge ? <p className="mt-1.5 font-mono text-xs font-medium text-oxide">{badge}</p> : null}
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">{body}</p>
      </div>
      <span className="inline-flex items-center gap-1 text-sm font-semibold text-copper">
        {cta}
        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </Link>
  );
}
