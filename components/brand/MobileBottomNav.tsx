'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const MOBILE_NAV_ITEMS = [
  {
    href: '/',
    label: 'Start',
    icon: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z',
  },
  {
    href: '/camper-elektrik',
    label: 'Elektrik',
    icon: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z',
  },
  {
    href: '/tools/dach',
    label: 'Dach',
    icon: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8m0-6v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41',
  },
  {
    href: '/rechner',
    label: 'Rechner',
    icon: 'M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2m2 4h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h4',
  },
] as const;

function isActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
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
      className="fixed inset-x-0 bottom-0 z-chrome border-t border-rule bg-surface-panel md:hidden"
      aria-label="Schnellnavigation"
    >
      <div className="mx-auto grid h-16 max-w-lg grid-cols-4">
        {MOBILE_NAV_ITEMS.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`relative flex h-full flex-col items-center justify-center gap-1 px-1 text-xs leading-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-oxide ${
                active ? 'font-semibold text-ink' : 'font-medium text-ink-soft hover:text-ink'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 h-0.5 w-10 -translate-x-1/2 bg-oxide"
                />
              )}
              <svg
                aria-hidden="true"
                className="h-5 w-5"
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
