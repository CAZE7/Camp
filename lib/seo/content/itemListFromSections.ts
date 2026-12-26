import type { ContentLink, ContentSection } from '../types';

/**
 * Leitet eine deduplizierte, geordnete `ItemList` direkt aus den sichtbaren
 * Abschnitts-Links (`sections[].links`) einer Hub-Seite ab. Dadurch bleibt
 * das JSON-LD-Markup streng an tatsächlich gerenderte Erstpartei-Links gebunden.
 */
export function itemListFromSections(
  sections: readonly ContentSection[],
  predicate?: (link: ContentLink) => boolean
): readonly { name: string; path: string }[] {
  const seen = new Set<string>();
  const items: { name: string; path: string }[] = [];
  for (const section of sections) {
    if (!section.links) continue;
    for (const link of section.links) {
      if (!link.href.startsWith('/')) continue;
      if (predicate && !predicate(link)) continue;
      if (seen.has(link.href)) continue;
      seen.add(link.href);
      items.push({ name: link.label, path: link.href });
    }
  }
  return items;
}
