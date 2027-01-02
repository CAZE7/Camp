import type { MetadataRoute } from 'next';

import { AI_CRAWLER_USER_AGENTS, ROBOTS_ALLOW, ROBOTS_DISALLOW } from '@/lib/seo/robotsPolicy';
import { siteUrl } from '@/lib/site';

/**
 * Crawler-Anweisung. Als Route statt als Datei in `public/`, damit der
 * Basis-Pfad der Auslieferung aus derselben Quelle kommt wie Canonical-Verweis
 * und Sitemap (`lib/site.ts`) — eine handgepflegte Textdatei würde bei einem
 * anderen Auslieferungspfad auf die falsche Sitemap zeigen.
 *
 * `force-static` erzwingt die Vorabberechnung beim Export; ohne das würde die
 * Route zur Laufzeit erzeugt, die es in einem statischen Export nicht gibt.
 *
 * Was gesperrt ist, steht in `lib/seo/robotsPolicy.ts`: Next-RSC-Dateien
 * (`index.txt`, `__next*.txt`, `*.rsc`) und `?_rsc`/`&_rsc`. Seiten, llms.txt,
 * der IndexNow-Schlüssel, die Sitemap und die Render-Assets bleiben erlaubt.
 * Relevante KI-Crawler erhalten zusätzlich explizite Allow-Regeln.
 */
export const dynamic = 'force-static';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: [...ROBOTS_ALLOW],
        disallow: [...ROBOTS_DISALLOW],
      },
      {
        userAgent: [...AI_CRAWLER_USER_AGENTS],
        allow: [...ROBOTS_ALLOW],
        disallow: [...ROBOTS_DISALLOW],
      },
    ],
    sitemap: siteUrl('/sitemap.xml'),
  };
}
