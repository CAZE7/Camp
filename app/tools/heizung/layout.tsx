import type { Metadata } from 'next';

import { metadataForPage } from '@/app/seoMetadata';
import { PageStructuredData } from '@/components/seo/PageStructuredData';
import { HEIZUNG_CRUMBS } from '@/components/seo/toolCrumbs';

/** Kopfdaten und strukturierte Beschreibung der Client-Route. */
export const metadata: Metadata = metadataForPage('/tools/heizung/');

export default function HeizungLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageStructuredData path="/tools/heizung/" breadcrumbItems={HEIZUNG_CRUMBS} />
      {children}
    </>
  );
}
