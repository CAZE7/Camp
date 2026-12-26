import { breadcrumbsFor } from './breadcrumbsFor';

/**
 * Sichtbare Brotkrumen der Werkzeugseiten — dieselbe Spur, die das
 * Server-Layout in die BreadcrumbList schreibt. Bewusst ohne das
 * Seiteninventar: Die Client-Seiten sollen nicht den ganzen Inhalt
 * mitziehen, und `breadcrumbsFor` hängt hier nur am Themenbaum.
 */
export const HEIZUNG_CRUMBS = breadcrumbsFor({
  path: '/tools/heizung/',
  h1: 'Heizlast-Rechner',
  topicId: 'heizlast',
});

export const DACH_CRUMBS = breadcrumbsFor({
  path: '/tools/dach/',
  h1: 'Dach-Planer',
  topicId: 'dachplanung',
});
