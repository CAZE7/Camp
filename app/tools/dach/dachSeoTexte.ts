/**
 * app/tools/dach/dachSeoTexte.ts — gemeinsame Text- und FAQ-Quelle für
 * `DachSeoContent` und das `FAQPage`-Schema in `app/tools/dach/layout.tsx`.
 *
 * Eine einzige Quelle stellt sicher, dass sichtbare Fragen und Antworten auf
 * `/tools/dach/` exakt mit dem ausgelieferten JSON-LD übereinstimmen.
 */

import type { FaqEntry } from '@/lib/seo/types';

export type { FaqEntry };
export { DACH_FAQ } from '@/lib/seo/staticContent/dach';
