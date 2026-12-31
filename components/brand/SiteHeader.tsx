'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type FocusEvent, useEffect, useRef, useState } from 'react';
import { Mark } from './Mark';
import { cn } from '@/lib/utils';

/**
 * Hauptnavigation. „Elektrik" führt bewusst auf den Pillar
 * (`/camper-elektrik/`) und nicht direkt auf den Planer: Der Planer ist das
 * Ziel innerhalb des Themas, das Thema ist der Einstieg — und der Pillar
 * verteilt die Verweise in alle Unterthemen (siehe §11, interne Verlinkung).
 */
const NAV = [
  { href: '/camper-elektrik', label: 'Elektrik' },
  { href: '/beispiele', label: 'Beispiele' },
  { href: '/rechner', label: 'Rechner' },
  { href: '/tools/dach', label: 'Dach' },
  { href: '/tools/heizung', label: 'Heizlast' },
  // Die Übersicht statt eines einzelnen Leitfadens: „Guides" führte vorher
  // auf /guides/ausbau-fahrplan und behauptete damit, dieser EINE Leitfaden
  // sei die ganze Rubrik. Der Tab ist für alle /guides/*-Pfade aktiv.
  { href: '/guides', label: 'Guides' },
];

function isActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  // Guides-Tab ist aktiv für alle /guides/*-Pfade
  if (href === '/guides') {
    return pathname.startsWith('/guides');
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * D-3 App-Shell: schmale sticky Top-Bar (h-12) — Mark + Nav links mit
 * aktivem Unterstrich in Akzentfarbe, Aktionen rechts. Auf dem Handy
 * klappt die Navigation hinter dem Burger auf.
 */
export function SiteHeader({ tone = 'paper' }: { tone?: 'paper' | 'soot' }) {
  const pathname = usePathname();
  const currentPath = pathname ?? '';
  // Offenzustand an den aktuellen Pfad koppeln, damit ein Routenwechsel
  // `#site-mobile-nav` sofort schließt (ohne nachgelagertes setState im Effect).
  const [openForPath, setOpenForPath] = useState<string | null>(null);
  const open = openForPath === currentPath;
  const inverted = tone === 'soot';
  const headerRef = useRef<HTMLElement>(null);
  const toggleButtonRef = useRef<HTMLButtonElement>(null);
  const close = () => setOpenForPath(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpenForPath(null);
        toggleButtonRef.current?.focus();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !headerRef.current?.contains(e.target)) {
        setOpenForPath(null);
      }
    };
    const mq = window.matchMedia?.('(min-width: 768px)');
    const onMedia = (e: MediaQueryListEvent) => {
      if (e.matches) setOpenForPath(null);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    mq?.addEventListener('change', onMedia);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
      mq?.removeEventListener('change', onMedia);
    };
  }, [open]);

  const onHeaderBlur = (e: FocusEvent<HTMLElement>) => {
    if (open && e.relatedTarget instanceof Node && !headerRef.current?.contains(e.relatedTarget)) {
      close();
    }
  };

  const barClass = cn('block h-px w-6', inverted ? 'bg-ink-on-inverted' : 'bg-ink');

  return (
    <header
      ref={headerRef}
      onBlur={onHeaderBlur}
      className={cn(
        // Ebene 20 = Website-Chrome (Designkonzept 2026-10, Planer-Regel 6).
        'sticky top-0 z-chrome border-b print:hidden',
        inverted
          ? 'border-ink-on-inverted/10 bg-surface-inverted text-ink-on-inverted'
          : 'border-rule bg-surface-canvas text-ink'
      )}
    >
      <div className="mx-auto flex h-12 max-w-5xl items-center justify-between gap-4 px-5">
        <div className="flex items-center gap-2">
          <Mark inverted={inverted} />
          <nav className="hidden items-center md:flex" aria-label="Hauptnavigation">
            {NAV.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative inline-flex h-12 items-center px-3 text-sm transition-colors',
                    inverted
                      ? active
                        ? 'font-medium text-ink-on-inverted after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:bg-oxide after:content-[""]'
                        : 'text-ink-on-inverted-muted hover:text-ink-on-inverted'
                      : active
                        ? 'font-medium text-ink after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:bg-oxide after:content-[""]'
                        : 'text-ink-soft hover:text-ink'
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-1">
          <Link
            href="/planer"
            className="hidden min-h-11 items-center bg-oxide px-3 py-2 text-sm font-medium text-on-signal transition-colors hover:bg-oxide/90 md:inline-flex"
          >
            Planer öffnen
          </Link>
          <button
            ref={toggleButtonRef}
            type="button"
            className={cn(
              'inline-flex h-12 min-w-11 flex-col items-center justify-center gap-1 p-2 md:hidden',
              inverted ? 'text-ink-on-inverted' : 'text-ink'
            )}
            aria-label={open ? 'Menü schließen' : 'Menü öffnen'}
            aria-expanded={open}
            aria-controls="site-mobile-nav"
            onClick={() => setOpenForPath((prev) => (prev === currentPath ? null : currentPath))}
          >
            <span className={barClass} />
            <span className={barClass} />
            <span className={barClass} />
          </button>
        </div>
      </div>

      {open && (
        <nav
          id="site-mobile-nav"
          className={cn(
            'border-t md:hidden',
            inverted ? 'border-ink-on-inverted/10 bg-surface-inverted' : 'border-rule bg-surface-canvas'
          )}
          aria-label="Mobilnavigation"
        >
          <ul className="flex flex-col px-3 py-2">
            {NAV.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={close}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex min-h-11 items-center px-3 py-3 text-sm',
                      inverted
                        ? active
                          ? 'bg-ink-on-inverted/10 font-medium text-ink-on-inverted'
                          : 'text-ink-on-inverted-muted hover:bg-ink-on-inverted/5 hover:text-ink-on-inverted'
                        : active
                          ? 'bg-surface-panel font-medium text-ink'
                          : 'text-ink-soft hover:bg-surface-panel hover:text-ink'
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
            <li className="md:hidden">
              <Link
                href="/planer"
                onClick={close}
                className="mt-2 flex min-h-11 items-center justify-center bg-oxide px-3 py-2 text-sm font-medium text-on-signal"
              >
                Planer öffnen
              </Link>
            </li>
          </ul>
        </nav>
      )}
    </header>
  );
}
