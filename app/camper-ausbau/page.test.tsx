import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AUSAUS_DOKUMENTATION_CONTENT } from '@/lib/seo/content/ausbau-dokumentation';
import { pageByPath } from '@/lib/seo/inventory';

import AusbauDokumentationPage from './page';

type GraphNode = Record<string, unknown>;

describe('Ausbau-Dokumentation /camper-ausbau/', () => {
  it('rendert genau ein Häufige-Fragen-Akkordeon und erzeugt daraus ein deckungsgleiches FAQPage-JSON-LD', () => {
    const { container } = render(<AusbauDokumentationPage />);

    const faqHeadings = screen.getAllByRole('heading', { level: 2, name: 'Häufige Fragen' });
    expect(faqHeadings).toHaveLength(1);

    const faqSection = faqHeadings[0]?.closest('section');
    expect(faqSection).not.toBeNull();
    const details = [...(faqSection?.querySelectorAll('details') ?? [])];
    expect(details).toHaveLength(3);

    const visibleFaqs = details.map((detail) => ({
      question: (detail.querySelector('summary')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      answer: (detail.querySelector('p')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    }));
    expect(visibleFaqs).toEqual(AUSAUS_DOKUMENTATION_CONTENT.faq);

    const script = container.querySelector('script[type="application/ld+json"]');
    expect(script).not.toBeNull();
    const parsed = JSON.parse(script?.textContent ?? '{}') as { '@graph'?: GraphNode[] };
    const faqNode = (parsed['@graph'] ?? []).find((node) => node['@type'] === 'FAQPage');
    expect(faqNode).toBeDefined();

    const mainEntity = (faqNode?.['mainEntity'] ?? []) as Array<{
      name: string;
      acceptedAnswer: { text: string };
    }>;
    expect(mainEntity.map((entry) => ({ question: entry.name, answer: entry.acceptedAnswer.text }))).toEqual(
      visibleFaqs
    );
  });

  it('kündigt FAQPage genau einmal im SEO-Inventar an', () => {
    const entry = pageByPath('/camper-ausbau/');
    expect(entry).toBeDefined();
    expect(entry?.structuredData.filter((type) => type === 'FAQPage')).toHaveLength(1);
  });
});
