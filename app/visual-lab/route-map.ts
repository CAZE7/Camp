import type { VisualVariantId } from './model';

/** Paths inside the exploration; other Camp links remain normal product routes. */
export function explorationHref(href: string, variant: VisualVariantId): string {
  if (href === '/planer/' || href === '/planer') return `/visual-lab/${variant}/planer/`;
  if (href === '/rechner/spannungsabfall-12v/' || href === '/rechner/spannungsabfall-12v') {
    return `/visual-lab/${variant}/rechner/`;
  }
  if (href === '/camper-elektrik/spannungsabfall/' || href === '/camper-elektrik/spannungsabfall') {
    return `/visual-lab/${variant}/ratgeber/`;
  }
  return href;
}
