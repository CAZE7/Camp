'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

interface MobileNavItem {
  readonly href: string;
  readonly label: string;
  readonly icon: string;
  readonly accent?: boolean;
  readonly matchPrefixes?: readonly string[];
}

const MOBILE_NAV_ITEMS: readonly MobileNavItem[] = [
  {
    href: '/',
    label: 'Start',
    icon: 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10',
  },
  {
    href: '/camper-elektrik',
    label: 'Elektrik',
    icon: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z',
  },
  {
    href: '/rechner',
    label: 'Rechner',
    icon: 'M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2m2 4h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h4',
    matchPrefixes: ['/rechner', '/tools'],
  },
  {
    href: '/guides',
    label: 'Guides',
    icon: 'M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2zM22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z',
    matchPrefixes: ['/guides', '/beispiele'],
  },
  {
    href: '/planer',
    label: 'Planer',
    icon: 'M3 7l2 2 4-4M3 17l2 2 4-4M13 6h8M13 12h8M13 18h8',
    accent: true,
  },
];

function matchesPrefix(pathname: string, prefix: string): boolean {
  if (prefix === '/') return pathname === '/';
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isActive(pathname: string | null, item: MobileNavItem): boolean {
  if (!pathname) return false;
  const prefixes = item.matchPrefixes ?? [item.href];
  return prefixes.some((prefix) => matchesPrefix(pathname, prefix));
}

/**
 * Gemeinsame feste Schnellnavigation am unteren Rand auf Mobilgeräten.
 * Wird über `PageShell` standardmäßig auf allen Inhalts- und Werkzeugseiten
 * eingeblendet (nicht in `variant="app"`, wo der Planer seine eigene
 * `PlannerPhoneNav` nutzt).
 *
 * Kompakte Inline-SVG-Pfade halten das Client-Bundle unter dem 700-KiB-Budget
 * aller statischen Seiten.
 */
export function MobileBottomNav() {
  const pathname = usePathname();

  return (
    <nav
      data-mobile-bottom-nav=""
      className="fixed inset-x-0 bottom-0 z-chrome border-t border-rule bg-surface-panel pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
      aria-label="Schnellnavigation"
    >
      <div className="mx-auto grid h-16 max-w-lg grid-cols-5">
        {MOBILE_NAV_ITEMS.map((item) => {
          const active = isActive(pathname, item);
          const linkToneClass = item.accent
            ? 'font-semibold text-oxide hover:text-oxide/80'
            : active
              ? 'font-semibold text-ink'
              : 'font-medium text-ink-soft hover:text-ink';

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`relative flex h-full flex-col items-center justify-center gap-1 px-1 text-xs leading-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-oxide ${linkToneClass}`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 h-0.5 w-10 -translate-x-1/2 bg-oxide"
                />
              )}
              <svg
                aria-hidden="true"
                className={active && !item.accent ? 'h-5 w-5 text-oxide' : 'h-5 w-5'}
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.75}
                viewBox="0 0 24 24"
              >
                <path d={item.icon} />
              </svg>
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
