'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CircleAlert, Info, Printer } from 'lucide-react';

import { RichText } from '@/components/seo/RichText';
import {
  VOLTAGE_DROP_PCT_CRITICAL,
  VOLTAGE_DROP_PCT_PLAN_LIMIT,
  VOLTAGE_DROP_PCT_TARGET,
} from '@/lib/electrical';
import { SPANNUNGSABFALL_CONTENT } from '@/lib/seo/content/spannungsabfall';
import type { ContentSection, ContentTableCell } from '@/lib/seo/types';

import { BottomNav, Crumbs, SiteFooter, SiteHeader } from './chrome';

/**
 * Ratgeber im DS 2.0 — identischer Inhalt aus `lib/seo/content/spannungsabfall.ts`,
 * beurteilbar: Titelfeld, Gliederungsschiene, §§-Nummerierung, Formelblock,
 * Tabellen mit Fluchtlinien, Hinweis, Grenzen, Quellen und verwandte Seiten.
 */
export function RatgeberScreen() {
  const content = SPANNUNGSABFALL_CONTENT;
  const [activeSection, setActiveSection] = useState<string>(content.sections[0]?.id ?? '');

  return (
    <div className="d2-site">
      <SiteHeader active="Elektrik" />
      <Crumbs
        items={[
          { label: 'Startseite', href: '/design-2/start/' },
          { label: 'Camper-Elektrik', href: '/camper-elektrik/' },
          { label: content.h1 },
        ]}
      />

      <div className="d2-doc">
        <header className="d2-titleblock">
          <div className="d2-titleblock__row">
            <span className="d2-eyebrow d2-eyebrow--signal">Cluster · 12 V Elektrik</span>
            <dl>
              <dt>Stand</dt>
              <dd className="d2-mono-id">{content.contentRevision}</dd>
            </dl>
            <dl>
              <dt>Abschnitte</dt>
              <dd className="d2-mono-id">{String(content.sections.length).padStart(2, '0')}</dd>
            </dl>
            <dl>
              <dt>Rechner</dt>
              <dd>
                <Link href="/design-2/rechner/" style={{ color: 'var(--d2-oxide)' }}>
                  Spannungsfall 12 V
                </Link>
              </dd>
            </dl>
          </div>
          <h1 className="d2-h1">{content.h1}</h1>
          <p className="d2-lead">{content.lead}</p>
        </header>

        <div className="d2-grid2 d2-grid2--flip" style={{ marginTop: 'var(--d2-s-8)' }}>
          <aside className="d2-aside">
            <nav className="d2-toc" aria-label="Inhaltsverzeichnis">
              <div className="d2-eyebrow" style={{ padding: '2px 6px 6px' }}>
                Inhalt
              </div>
              {content.sections.map((section, index) => (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  aria-current={activeSection === section.id ? 'true' : undefined}
                  onClick={() => setActiveSection(section.id)}
                >
                  <b>{String(index + 1).padStart(2, '0')}</b>
                  <span>{section.heading}</span>
                </a>
              ))}
            </nav>

            <div className="d2-sheet" style={{ padding: 'var(--d2-s-3)' }}>
              <div className="d2-eyebrow" style={{ marginBottom: 'var(--d2-s-2)' }}>
                Kennwerte
              </div>
              <div className="d2-kv">
                <b>κ Kupfer</b>
                <span>58 m/(Ω·mm²)</span>
              </div>
              <div className="d2-kv">
                <b>Zielbereich</b>
                <span>≤ {VOLTAGE_DROP_PCT_TARGET} % · 0,12 V</span>
              </div>
              <div className="d2-kv">
                <b>Planungsgrenze</b>
                <span>{VOLTAGE_DROP_PCT_PLAN_LIMIT} % · 0,36 V</span>
              </div>
              <div className="d2-kv">
                <b>Kritisch</b>
                <span>&gt; {VOLTAGE_DROP_PCT_CRITICAL} %</span>
              </div>
              <p className="d2-micro" style={{ margin: 'var(--d2-s-2) 0 0', color: 'var(--d2-ink-3)' }}>
                Grenzen aus lib/electrical.ts — dieselbe Quelle wie Rechner und Planer, hier nur angezeigt.
              </p>
            </div>
          </aside>

          <article className="d2-article">
            {content.sections.map((section, index) => (
              <SectionBlock key={section.id} section={section} index={index} />
            ))}

            {content.assumptions?.length ? (
              <section className="d2-article__section" id="annahmen">
                <div className="d2-sec">
                  <span className="d2-sec__no">{String(content.sections.length + 1).padStart(2, '0')}</span>
                  <h2 className="d2-h2" style={{ margin: 0 }}>
                    Annahmen
                  </h2>
                </div>
                <div className="d2-callout">
                  <Info size={18} aria-hidden="true" style={{ color: 'var(--d2-ink-3)', flexShrink: 0 }} />
                  <ul style={{ paddingLeft: 'var(--d2-s-4)', margin: 0 }}>
                    {content.assumptions.map((assumption) => (
                      <li key={assumption}>
                        <RichText text={assumption} />
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            ) : null}

            {content.limits?.length ? (
              <section className="d2-article__section" id="grenzen-modell">
                <div className="d2-sec">
                  <span className="d2-sec__no">{String(content.sections.length + 2).padStart(2, '0')}</span>
                  <h2 className="d2-h2" style={{ margin: 0 }}>
                    Grenzen dieses Modells
                  </h2>
                </div>
                <ul style={{ paddingLeft: 'var(--d2-s-4)', margin: 0 }}>
                  {content.limits.map((limit) => (
                    <li key={limit}>
                      <RichText text={limit} />
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {content.faq?.length ? (
              <section className="d2-article__section" id="faq">
                <div className="d2-sec">
                  <span className="d2-sec__no">{String(content.sections.length + 3).padStart(2, '0')}</span>
                  <h2 className="d2-h2" style={{ margin: 0 }}>
                    Häufige Fragen
                  </h2>
                </div>
                <div className="d2-faq">
                  {content.faq.map((entry) => (
                    <details key={entry.question}>
                      <summary>{entry.question}</summary>
                      <p>
                        <RichText text={entry.answer} />
                      </p>
                    </details>
                  ))}
                </div>
              </section>
            ) : null}

            {content.sources?.length ? (
              <section className="d2-article__section" id="quellen">
                <div className="d2-sec">
                  <span className="d2-sec__no">{String(content.sections.length + 4).padStart(2, '0')}</span>
                  <h2 className="d2-h2" style={{ margin: 0 }}>
                    Quellen
                  </h2>
                </div>
                <div className="d2-facts">
                  {content.sources.map((source) => (
                    <div className="d2-fact" key={source.label}>
                      <b>{source.label}</b>
                      <span className="d2-caption">
                        <RichText text={source.detail} />
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {content.related?.length ? (
              <section className="d2-article__section" id="verwandt">
                <div className="d2-sec">
                  <span className="d2-sec__no">{String(content.sections.length + 5).padStart(2, '0')}</span>
                  <h2 className="d2-h2" style={{ margin: 0 }}>
                    Verwandte Seiten
                  </h2>
                  <span className="d2-micro d2-mono-id" style={{ marginLeft: 'auto' }}>
                    {content.related.length} Ziele
                  </span>
                </div>
                <div style={{ display: 'grid', gap: 'var(--d2-s-2)' }}>
                  {content.related.map((link) => (
                    <Link
                      className="d2-kv"
                      key={link.href}
                      href={link.href}
                      style={{ textDecoration: 'none' }}
                    >
                      <span>
                        <b style={{ color: 'var(--d2-oxide)', fontSize: 14, fontWeight: 600 }}>
                          {link.label}
                        </b>
                        {link.description ? (
                          <span style={{ display: 'block', fontSize: 13 }}>
                            <RichText text={link.description} />
                          </span>
                        ) : null}
                      </span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  ))}
                </div>
              </section>
            ) : null}

            <div style={{ display: 'flex', gap: 'var(--d2-s-2)', flexWrap: 'wrap' }}>
              <Link className="d2-btn d2-btn--primary" href="/design-2/rechner/">
                Rechner öffnen
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <button type="button" className="d2-btn d2-btn--secondary">
                <Printer size={15} aria-hidden="true" />
                Als Plan ausdrucken
              </button>
            </div>
          </article>
        </div>
      </div>

      <SiteFooter />
      <BottomNav />
    </div>
  );
}

function SectionBlock({ section, index }: { section: ContentSection; index: number }) {
  const no = String(index + 1).padStart(2, '0');
  return (
    <section className="d2-article__section" id={section.id} aria-labelledby={`${section.id}-h`}>
      <div className="d2-sec">
        <span className="d2-sec__no">{no}</span>
        <h2 className="d2-h2" id={`${section.id}-h`} style={{ margin: 0 }}>
          {section.heading}
        </h2>
      </div>

      {section.anchors?.length ? (
        <div className="d2-anchors">
          {section.anchors.map((anchor) => (
            <a key={anchor.id} href={`#${anchor.id}`}>
              {anchor.label}
            </a>
          ))}
        </div>
      ) : null}

      {section.body?.map((paragraph) => (
        <p key={paragraph}>
          <RichText text={paragraph} />
        </p>
      ))}

      {section.formula ? (
        <div className="d2-formula">
          <span className="d2-formula__expr">{section.formula.expression}</span>
          {section.formula.caption ? (
            <span className="d2-formula__caption">
              <RichText text={section.formula.caption} />
            </span>
          ) : null}
        </div>
      ) : null}

      {section.list ? (
        <ul style={{ paddingLeft: 'var(--d2-s-4)', margin: 0 }}>
          {section.list.items.map((item) => (
            <li key={item}>
              <RichText text={item} />
            </li>
          ))}
        </ul>
      ) : null}

      {section.definitions ? (
        <dl className="d2-dl">
          {section.definitions.map((entry) => (
            <div key={entry.term} style={{ display: 'contents' }}>
              <dt>{entry.term}</dt>
              <dd>
                <RichText text={entry.description} />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {section.table ? <ContentTable table={section.table} index={index} /> : null}

      {section.subsections?.map((sub) => (
        <div key={sub.heading}>
          <h3 className="d2-h3">{sub.heading}</h3>
          {sub.body.map((paragraph) => (
            <p key={paragraph}>
              <RichText text={paragraph} />
            </p>
          ))}
        </div>
      ))}

      {section.callout ? (
        <aside className={`d2-callout ${section.callout.tone === 'warning' ? 'd2-callout--warn' : ''}`}>
          {section.callout.tone === 'warning' ? (
            <CircleAlert size={18} aria-hidden="true" style={{ color: 'var(--d2-caution)', flexShrink: 0 }} />
          ) : (
            <Info size={18} aria-hidden="true" style={{ color: 'var(--d2-ink-3)', flexShrink: 0 }} />
          )}
          <div>
            <p className="d2-callout__title">{section.callout.tone === 'warning' ? 'Achtung' : 'Hinweis'}</p>
            <RichText text={section.callout.text} />
          </div>
        </aside>
      ) : null}

      {section.links ? (
        <div className="d2-legend" style={{ gap: 'var(--d2-s-3)' }}>
          {section.links.map((link) => (
            <Link key={link.href} href={link.href} style={{ color: 'var(--d2-oxide)' }}>
              {link.label}
            </Link>
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** Zahlen spaltenweise rechtsbündig, Einheiten in Mono — die Lesekante der Tabelle. */
function ContentTable({ table, index }: { table: NonNullable<ContentSection['table']>; index: number }) {
  const numeric = table.head.map((_, column) =>
    table.rows.some((row) => {
      const cell = row[column];
      if (cell === undefined) return false;
      const text = typeof cell === 'string' ? cell : cell.text;
      return /\d/.test(text) && !/[A-Za-z]{4,}/.test(text.replace(/[\d,.%²mm]/g, ''));
    })
  );

  return (
    <figure className="d2-figure">
      <div className="d2-scrollx">
        <table className="d2-table">
          <caption>
            Tab. {String(index + 1).padStart(2, '0')} — {table.caption ?? ''}
          </caption>
          <thead>
            <tr>
              {table.head.map((head, column) => (
                <th key={head} scope="col" className={numeric[column] ? 'td--num' : undefined}>
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, rowIndex) => (
              <tr
                key={
                  row
                    .map((cell) => cellText(cell))
                    .join('|')
                    .slice(0, 48) || rowIndex
                }
              >
                {row.map((cell, column) => (
                  <Cell key={column} cell={cell} numeric={numeric[column] === true} first={column === 0} />
                ))}
              </tr>
            ))}
          </tbody>
          {table.note ? (
            <tfoot>
              <tr>
                <td colSpan={table.head.length}>
                  <RichText text={table.note} />
                </td>
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      <figcaption>
        <span className="d2-mono-id">Abb. {String(index + 1).padStart(2, '0')}</span>
        <span>
          Gerechnet mit `voltageDropFor` aus `lib/cableSizing.ts` — dieselbe Funktion wie im Rechner und im
          Planer.
        </span>
      </figcaption>
    </figure>
  );
}

function Cell({ cell, numeric, first }: { cell: ContentTableCell; numeric: boolean; first: boolean }) {
  const text = cellText(cell);
  const colSpan = typeof cell === 'string' ? undefined : cell.colSpan;
  if (first) {
    return (
      <th scope="row" style={{ fontWeight: 600, color: 'var(--d2-ink)' }} colSpan={colSpan}>
        {text}
      </th>
    );
  }
  return (
    <td className={numeric ? 'td--num' : undefined} colSpan={colSpan}>
      {text}
    </td>
  );
}

function cellText(cell: ContentTableCell | undefined): string {
  if (cell === undefined) return '';
  return typeof cell === 'string' ? cell : cell.text;
}
