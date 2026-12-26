/**
 * app/tools/heizung/heizungSeoTexte.ts — gemeinsame Text- und FAQ-Quelle für
 * `HeizungSeoContent` und das `FAQPage`-Schema in `app/tools/heizung/layout.tsx`.
 *
 * Eine einzige Quelle stellt sicher, dass sichtbare Fragen und Antworten auf
 * `/tools/heizung/` exakt mit dem ausgelieferten JSON-LD übereinstimmen.
 */

import type { FaqEntry } from '@/lib/seo/types';

export type { FaqEntry };
export { HEIZUNG_FAQ } from '@/lib/seo/staticContent/heizung';
