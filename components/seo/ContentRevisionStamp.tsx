import { STATIC_CONTENT_REVISIONS, type StaticCanonicalPath } from '@/lib/seo/staticRevisions';
import { cn } from '@/lib/utils';

/**
 * Sichtbarer redaktioneller Stand (`<time dateTime="...">`) für statische
 * kanonische Routen, angelehnt an `TrustBlock` in `SeoPage.tsx`.
 */
export function ContentRevisionStamp({ path, className }: { path: StaticCanonicalPath; className?: string }) {
  const revision = STATIC_CONTENT_REVISIONS[path];
  return (
    <p className={cn('caption-xs text-ink-soft', className)}>
      Inhaltlicher Stand: <time dateTime={revision}>{revision}</time>.
    </p>
  );
}
