import Link from 'next/link';

/**
 * components/seo/Breadcrumbs.tsx — sichtbare Brotkrumenspur.
 *
 * Sie kommt aus dem Themenbaum (`lib/seo/topics.ts`) und nicht aus einem
 * zweiten Verzeichnis: Wer die Seite `lifepo4` unter `batterie` einordnet,
 * bekommt die Spur „Startseite → Camper-Elektrik → Batterie → LiFePO4" ohne
 * weitere Pflege. Die strukturierte Beschreibung benutzt dieselbe Liste
 * (`breadcrumbNode`), damit Anzeige und Markup nicht auseinanderlaufen können.
 *
 * Die letzte Station ist die aktuelle Seite: Sie wird als Text mit
 * `aria-current="page"` ausgegeben, nicht als Verweis auf sich selbst.
 */

export type Crumb = { name: string; path: string };

export function Breadcrumbs({ items }: { items: readonly Crumb[] }) {
  const parent = items.length > 1 ? items[items.length - 2] : undefined;

  return (
    <nav aria-label="Pfad">
      {parent && (
        <Link
          href={parent.path}
          className="inline-flex min-h-11 min-w-6 items-center gap-2 text-sm text-ink-soft transition-colors hover:text-ink sm:hidden"
        >
          <span aria-hidden="true">←</span>
          <span>{parent.name}</span>
        </Link>
      )}
      <ol className="hidden flex-wrap items-center gap-x-2 gap-y-0 text-sm text-ink-soft sm:flex">
        {items.map((item, index) => {
          const isCurrent = index === items.length - 1;
          return (
            <li key={item.path} className="flex items-center gap-2">
              {index > 0 && <span aria-hidden="true">/</span>}
              {isCurrent ? (
                <span aria-current="page" className="inline-flex min-h-9 items-center text-ink">
                  {item.name}
                </span>
              ) : (
                <Link
                  href={item.path}
                  className="inline-flex min-h-9 min-w-6 items-center underline-offset-2 hover:text-ink hover:underline"
                >
                  {item.name}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
