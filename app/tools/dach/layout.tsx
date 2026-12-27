import './dach.css';

import type { Metadata } from 'next';

import { metadataForPage } from '@/app/seoMetadata';
import { PageStructuredData } from '@/components/seo/PageStructuredData';
import { DACH_CRUMBS } from '@/components/seo/toolCrumbs';

import { DACH_FAQ } from './dachSeoTexte';

/**
 * Metadaten und strukturierte Beschreibung der Dachplaner-Route.
 * Die FAQ stammen aus derselben Quelle (`dachSeoTexte.ts`) wie die sichtbare
 * Aufklappliste in `DachSeoContent`.
 */
export const metadata: Metadata = metadataForPage('/tools/dach/');

export default function DachLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageStructuredData path="/tools/dach/" breadcrumbItems={DACH_CRUMBS} faqEntries={DACH_FAQ} />
      {children}
    </>
  );
}
