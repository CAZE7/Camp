import { topicTrail } from '@/lib/seo/topics';

import type { Crumb } from './Breadcrumbs';

/**
 * Themenweg mit Seiten. Themen ohne eigene Seite (etwa „Ausbau") werden
 * ausgelassen — eine Brotkrume ohne Ziel wäre ein toter Verweis.
 */
function topicTrailWithPaths(topicId: string): Crumb[] {
  return topicTrail(topicId)
    .filter((topic) => typeof topic.path === 'string')
    .map((topic) => ({ name: topic.label, path: topic.path as string }));
}

/**
 * Baut die Spur einer Seite: Themenweg, danach die Seite selbst (falls sie
 * nicht schon die letzte Station ist). Die Startseite steht immer am Anfang.
 */
export function breadcrumbsFor(page: { path: string; h1: string; topicId: string }): Crumb[] {
  const items: Crumb[] = topicTrailWithPaths(page.topicId);

  if (items.length === 0 || items[items.length - 1]!.path !== page.path) {
    items.push({ name: page.h1, path: page.path });
  }
  if (items[0]?.path !== '/') items.unshift({ name: 'Startseite', path: '/' });

  // Doppelte Stationen (Thema und Seite mit gleichem Pfad) fallen zusammen.
  return items.filter((item, index) => items.findIndex((other) => other.path === item.path) === index);
}
