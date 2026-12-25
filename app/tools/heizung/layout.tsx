import type { Metadata } from 'next';

import { metadataForPage } from '@/app/seoMetadata';
import { PageStructuredData } from '@/components/seo/PageStructuredData';
import { HEIZUNG_CRUMBS } from '@/components/seo/toolCrumbs';

import { HEIZUNG_FAQ } from './heizungSeoTexte';

/**
 * Kopfdaten und strukturierte Beschreibung der Heizlast-Route.
 * Die FAQ stammen aus derselben Quelle (`heizungSeoTexte.ts`) wie die sichtbare
 * Aufklappliste in `HeizungSeoContent`.
 */
export const metadata: Metadata = metadataForPage('/tools/heizung/');

export default function HeizungLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageStructuredData path="/tools/heizung/" breadcrumbItems={HEIZUNG_CRUMBS} faqEntries={HEIZUNG_FAQ} />
      {children}
    </>
  );
}
