'use client';

import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Calculator } from 'lucide-react';

import { BottomNav, SiteFooter, SiteHeader } from './chrome';

import {
  HOME_CALCULATORS,
  HOME_CTA,
  HOME_GUIDES,
  HOME_HERO,
  HOME_SECTIONS,
  HOME_TOOLS,
} from './home-content';
import { PLAN_SUMMARY } from './planner-data';
import { SheetPreview } from './sheet-preview';

/**
 * Startseite im DS 2.0 — beurteilbar: Titelfeld, Werkzeugzugriff, Rechner,
 * Leseempfehlungen, Planvorschau, Fuß und mobile Schnellnavigation.
 */
export function StartScreen() {
  return (
    <div className="d2-site">
      <SiteHeader />

      <div className="d2-doc">
        <header className="d2-titleblock">
          <div className="d2-titleblock__row">
            <span className="d2-eyebrow d2-eyebrow--signal">12V-Planer · Werkstatt</span>
            <span className="d2-micro d2-mono-id">Elektrik · Dach · Heizung</span>
            <span className="d2-micro d2-mono-id" style={{ marginLeft: 'auto' }}>
              Stand 12/2026
            </span>
          </div>
          <h1 className="d2-h1">{HOME_HERO.h1}</h1>
          <p className="d2-lead">{HOME_HERO.lead}</p>
          <p className="d2-caption" style={{ margin: 0 }}>
            {HOME_HERO.sub}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--d2-s-2)' }}>
            <Link className="d2-btn d2-btn--primary" href={HOME_HERO.primary.href}>
              {HOME_HERO.primary.label}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Link className="d2-btn d2-btn--secondary" href={HOME_HERO.secondary.href}>
              {HOME_HERO.secondary.label}
            </Link>
          </div>
          <p className="d2-micro" style={{ color: 'var(--d2-ink-3)', margin: 0 }}>
            {HOME_HERO.orderNote}
          </p>
        </header>

        <div className="d2-grid2 d2-grid2--flip" style={{ marginTop: 'var(--d2-s-8)' }}>
          <aside className="d2-aside">
            <nav className="d2-toc" aria-label="Auf dieser Seite">
              <div className="d2-eyebrow" style={{ padding: '2px 6px 6px' }}>
                Auf dieser Seite
              </div>
              {HOME_SECTIONS.map((section) => (
                <a key={section.no} href={`#s-${section.no}`}>
                  <b>{section.no}</b>
                  <span>{section.title}</span>
                </a>
              ))}
            </nav>

            <figure className="d2-figure" data-ds2="start-preview">
              <SheetPreview />
              <figcaption>
                <span className="d2-mono-id">Abb. 01</span>
                <span>
                  Referenzplan {PLAN_SUMMARY.title} · {PLAN_SUMMARY.nodes} Bauteile · {PLAN_SUMMARY.edges}{' '}
                  Leitungen — Ausschnitt aus dem Planer, nicht als Screenshot, sondern als Gerüst.
                </span>
              </figcaption>
            </figure>

            <div className="d2-sheet" style={{ padding: 'var(--d2-s-3)' }}>
              <div className="d2-eyebrow" style={{ marginBottom: 'var(--d2-s-2)' }}>
                Leitungen im Plan
              </div>
              <div className="d2-legend">
                <span style={{ color: 'var(--d2-wire-plus)' }}>
                  <i /> Plus
                </span>
                <span style={{ color: 'var(--d2-wire-minus)' }}>
                  <i /> Rückleiter
                </span>
                <span style={{ color: 'var(--d2-wire-solar)' }}>
                  <i /> Solar
                </span>
              </div>
              <p className="d2-micro" style={{ margin: 'var(--d2-s-2) 0 0', color: 'var(--d2-ink-3)' }}>
                Polarität über Form und Position, nicht über Farbe allein.
              </p>
            </div>
          </aside>

          <div className="d2-article">
            <section className="d2-article__section" id="s-01" aria-labelledby="h-01">
              <div className="d2-sec">
                <span className="d2-sec__no">01</span>
                <h2 className="d2-h2" id="h-01" style={{ margin: 0 }}>
                  Fokus-Themen
                </h2>
                <span className="d2-micro d2-mono-id" style={{ marginLeft: 'auto' }}>
                  Planen · Rechnen · Dokumentieren
                </span>
              </div>
              <div style={{ display: 'grid', gap: 'var(--d2-s-2)' }}>
                {HOME_TOOLS.map((tool) => (
                  <article className="d2-toolcard" key={tool.no} data-ds2="toolcard">
                    <span className="d2-toolcard__no">{tool.no}</span>
                    <div>
                      <h3 className="d2-h3" style={{ margin: 0 }}>
                        {tool.title}
                        {tool.badge ? (
                          <span className="d2-chip d2-chip--signal" style={{ marginLeft: 8 }}>
                            <span className="d2-chip__glyph" aria-hidden="true" />
                            {tool.badge}
                          </span>
                        ) : null}
                      </h3>
                      <p className="d2-caption" style={{ margin: '4px 0 0' }}>
                        {tool.body}
                      </p>
                    </div>
                    <div style={{ display: 'grid', gap: 6, alignContent: 'center', justifyItems: 'start' }}>
                      <span className="d2-micro d2-mono-id">{tool.meta}</span>
                      <Link className="d2-btn d2-btn--ghost d2-btn--sm" href={tool.href}>
                        {tool.cta}
                        <ArrowUpRight size={14} aria-hidden="true" />
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <section className="d2-article__section" id="s-02" aria-labelledby="h-02">
              <div className="d2-sec">
                <span className="d2-sec__no">02</span>
                <h2 className="d2-h2" id="h-02" style={{ margin: 0 }}>
                  Rechner
                </h2>
                <span className="d2-micro d2-mono-id" style={{ marginLeft: 'auto' }}>
                  3 Werkzeuge
                </span>
              </div>
              <div className="d2-scrollx">
                <table className="d2-table">
                  <caption>Tab. 01 — Einzelrechner</caption>
                  <thead>
                    <tr>
                      <th scope="col">Rechner</th>
                      <th scope="col">Was er liefert</th>
                      <th scope="col" className="th--num">
                        Route
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {HOME_CALCULATORS.map((calc) => (
                      <tr key={calc.title}>
                        <td>
                          <Link href={calc.href} style={{ fontWeight: 600 }}>
                            {calc.title}
                          </Link>
                        </td>
                        <td style={{ color: 'var(--d2-ink-2)' }}>{calc.note}</td>
                        <td className="td--num">
                          <Calculator size={14} aria-hidden="true" style={{ display: 'inline' }} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="d2-article__section" id="s-03" aria-labelledby="h-03">
              <div className="d2-sec">
                <span className="d2-sec__no">03</span>
                <h2 className="d2-h2" id="h-03" style={{ margin: 0 }}>
                  Wissen für den Ausbau
                </h2>
                <span className="d2-micro d2-mono-id" style={{ marginLeft: 'auto' }}>
                  {HOME_GUIDES.length} Beiträge
                </span>
              </div>
              <div style={{ display: 'grid', gap: 'var(--d2-s-2)' }}>
                {HOME_GUIDES.map((guide) => (
                  <Link className="d2-kv" key={guide.no} href={guide.href} style={{ textDecoration: 'none' }}>
                    <span style={{ display: 'flex', gap: 'var(--d2-s-3)', alignItems: 'baseline' }}>
                      <span className="d2-mono-id">{guide.no}</span>
                      <span style={{ display: 'grid', gap: 2 }}>
                        <b style={{ color: 'var(--d2-ink)', fontSize: 14, fontWeight: 600 }}>{guide.title}</b>
                        <span style={{ fontSize: 13 }}>{guide.body}</span>
                      </span>
                    </span>
                    <span style={{ display: 'flex', gap: 'var(--d2-s-2)', alignItems: 'center' }}>
                      <span className="d2-chip">{guide.meta}</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </span>
                  </Link>
                ))}
              </div>
            </section>

            <section className="d2-cta-band" aria-labelledby="h-cta">
              <div>
                <span className="d2-eyebrow" style={{ color: 'var(--d2-dc-ink-2)' }}>
                  {HOME_CTA.eyebrow}
                </span>
                <h2 id="h-cta" style={{ marginTop: 6 }}>
                  {HOME_CTA.title}
                </h2>
                <p>{HOME_CTA.body}</p>
              </div>
              <div>
                <Link className="d2-btn d2-btn--primary" href={HOME_CTA.href}>
                  {HOME_CTA.label}
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
            </section>

            <div className="d2-callout d2-callout--warn" data-ds2="scope-note">
              <div>
                <p className="d2-callout__title">{HOME_HERO.scopeNote.title}</p>
                <p style={{ margin: 0 }}>{HOME_HERO.scopeNote.body}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <SiteFooter />
      <BottomNav />
    </div>
  );
}
