'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  Battery,
  BookOpen,
  Calculator,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FileText,
  Info,
  Menu,
  Minus,
  Plus,
  Sun,
  TriangleAlert,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

import { RichText } from '@/components/seo/RichText';
import { voltageDropFor } from '@/lib/cableSizing';
import { VDE_SIZES, VOLTAGE_DROP_PCT_CRITICAL, VOLTAGE_DROP_PCT_PLAN_LIMIT } from '@/lib/electrical';
import { SPANNUNGSABFALL_12V_CONTENT } from '@/lib/seo/content/spannungsabfall-12v';
import { SPANNUNGSABFALL_CONTENT } from '@/lib/seo/content/spannungsabfall';
import type { ContentSection, ContentTableCell } from '@/lib/seo/types';

import {
  HOME_GUIDES,
  HOME_TOOLS,
  VISUAL_SCREENS,
  VISUAL_VARIANTS,
  type VisualScreenId,
  type VisualVariantId,
} from './model';
import { explorationHref } from './route-map';
import {
  REFERENCE_EDGES,
  REFERENCE_NODES,
  REFERENCE_PLAN_SUMMARY,
  REFERENCE_WIRE_PATHS,
} from './planner-data';
import type { ReferenceEdge, ReferenceNode } from './planner-data';

type VisualLabPrototypeProps = {
  variant: VisualVariantId;
  screen: VisualScreenId;
};

export default function VisualLabPrototype({ variant, screen }: VisualLabPrototypeProps) {
  const [viewport, setViewport] = useState('');
  const variantData = VISUAL_VARIANTS.find((entry) => entry.id === variant);
  const screenData = VISUAL_SCREENS.find((entry) => entry.id === screen);

  useEffect(() => {
    const updateViewport = () => setViewport(`${window.innerWidth} × ${window.innerHeight}`);
    updateViewport();
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  return (
    <main id="main" className="cp-lab-shell cp-prototype-shell">
      <header className="cp-studybar">
        <Link href="/visual-lab/" className="cp-study-brand" aria-label="Zur Visual-Lab-Übersicht">
          <span className="cp-study-brand__mark" aria-hidden="true">
            C
          </span>
          <span>
            Camp <span className="cp-study-brand__slash">/</span> Visual Lab
          </span>
        </Link>
        <nav className="cp-variant-switcher" aria-label="Designvariante">
          {VISUAL_VARIANTS.map((entry) => (
            <Link
              href={`/visual-lab/${entry.id}/${screen}/`}
              key={entry.id}
              aria-current={entry.id === variant ? 'page' : undefined}
              className="cp-variant-switcher__item"
            >
              <span className="cp-variant-switcher__letter">{entry.label}</span>
              <span>{entry.name}</span>
            </Link>
          ))}
        </nav>
        <span className="cp-exploration-flag">Nicht freigegeben</span>
      </header>

      <div className="cp-study-subbar">
        <nav className="cp-screen-switcher" aria-label="Repräsentative Camp-Seiten">
          {VISUAL_SCREENS.map((entry) => (
            <Link
              href={`/visual-lab/${variant}/${entry.id}/`}
              key={entry.id}
              aria-current={entry.id === screen ? 'page' : undefined}
              className="cp-screen-switcher__item"
            >
              <span>{entry.label}</span>
              <ChevronRight aria-hidden="true" />
            </Link>
          ))}
        </nav>
        <p className="cp-viewport-label" aria-live="off">
          {viewport ? `Viewport ${viewport}` : 'Viewport wird ermittelt'}
        </p>
      </div>

      <div
        className={`cp-preview cp-preview--${variant} cp-preview--screen-${screen}`}
        data-prototype-screen={screen}
        data-prototype-variant={variant}
        data-preview-ready="true"
      >
        <ProductHeader variant={variant} screen={screen} />
        <div className="cp-preview-context">
          <span className="cp-context-label">
            VIS-PR-01 · {variantData?.label} / {variantData?.name}
          </span>
          <span>{screenData?.label} · Vergleichszustand 01</span>
        </div>

        {screen === 'start' && <HomePage variant={variant} />}
        {screen === 'ratgeber' && <ArticlePage variant={variant} />}
        {screen === 'rechner' && <CalculatorPage variant={variant} />}
        {screen === 'planer' && <PlannerPage variant={variant} />}

        <footer className="cp-preview-disclaimer">
          <span>Camp · Industrial Premium</span>
          <span>Isolierter Prototyp · keine Produktfreigabe</span>
        </footer>
      </div>

      <footer className="cp-review-prompt">
        <p>
          <strong>Vergleichelemente:</strong> Navigation, Flächen, Typografie, Formularzustände, Zeichenfläche
          und Inspector sind getrennt benennbar.
        </p>
        <p>
          Für Feedback: Variante + Seite + Element nennen. Kombinationen aus A, B und C sind ausdrücklich
          möglich.
        </p>
      </footer>
    </main>
  );
}

function ProductHeader({ variant, screen }: { variant: VisualVariantId; screen: VisualScreenId }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const links = [
    { id: 'start', label: 'Start', icon: BookOpen },
    { id: 'ratgeber', label: 'Wissen', icon: FileText },
    { id: 'rechner', label: 'Rechner', icon: Calculator },
    { id: 'planer', label: '12V-Planer', icon: Zap },
  ] as const;

  return (
    <header className={`cp-product-header cp-product-header--${variant}`}>
      <div className="cp-product-brand-block">
        <Link href={`/visual-lab/${variant}/start/`} className="cp-product-brand">
          <span className="cp-product-brand__symbol" aria-hidden="true">
            C
          </span>
          <span className="cp-product-brand__name">Camp</span>
        </Link>
        {variant === 'b' && <span className="cp-product-brand__descriptor">12V-PLANUNG · WERKSTATT</span>}
        {variant === 'c' && <span className="cp-product-brand__descriptor">Planen, bevor gebaut wird.</span>}
      </div>

      <nav className={`cp-product-nav${mobileOpen ? 'is-open' : ''}`} aria-label="Camp Produktnavigation">
        {links.map(({ id, label, icon: Icon }) => (
          <Link
            href={`/visual-lab/${variant}/${id}/`}
            key={id}
            aria-current={screen === id ? 'page' : undefined}
            onClick={() => setMobileOpen(false)}
          >
            {variant === 'b' && (
              <span className="cp-product-nav__index">
                0{links.findIndex((entry) => entry.id === id) + 1}
              </span>
            )}
            <Icon aria-hidden="true" />
            <span>{label}</span>
          </Link>
        ))}
      </nav>

      <div className="cp-product-header-actions">
        <span className="cp-local-badge">
          <span aria-hidden="true" /> Im Browser
        </span>
        <button
          type="button"
          className="cp-mobile-menu-button"
          aria-label={mobileOpen ? 'Navigation schließen' : 'Navigation öffnen'}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((open) => !open)}
        >
          {mobileOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        </button>
        <Link href={`/visual-lab/${variant}/planer/`} className="cp-header-cta">
          Planer öffnen <ArrowUpRight aria-hidden="true" />
        </Link>
      </div>
    </header>
  );
}

function HomePage({ variant }: { variant: VisualVariantId }) {
  return (
    <div className={`cp-home cp-home--${variant}`}>
      <div className="cp-home-layout">
        <aside className="cp-home-index-rail" aria-label="Seitenfolge">
          <span>01</span>
          <span className="cp-home-index-rail__line" aria-hidden="true" />
          <span>04</span>
          <span className="cp-home-index-rail__caption">EINSTIEG</span>
        </aside>

        <section className="cp-home-copy" aria-labelledby="cp-home-title">
          <p className="cp-eyebrow">
            <span>Camper-Ausbau</span>
            <span className="cp-eyebrow__rule" aria-hidden="true" />
            <span>Werkstatt</span>
          </p>
          <h1 id="cp-home-title">Camper planen — erst der Plan, dann das Blech.</h1>
          <p className="cp-home-lead">
            Dach, Elektrik, Heizung und Sicherheit an einem Ort. Werkzeuge und Guides helfen dir, den
            Camper-Ausbau strukturiert vorzubereiten.
          </p>
          <p className="cp-home-scope">
            Rechnerwerte unterstützen die Vorbereitung; fachliche Prüfung und Abnahme bleiben separat.
          </p>
          <div className="cp-action-row">
            <Link href={`/visual-lab/${variant}/planer/`} className="cp-button cp-button--primary">
              Schaltplan starten <ArrowRight aria-hidden="true" />
            </Link>
            <Link href={`/visual-lab/${variant}/ratgeber/`} className="cp-button cp-button--secondary">
              Erst den Fahrplan lesen <ArrowRight aria-hidden="true" />
            </Link>
          </div>
          <p className="cp-home-sequence">
            Empfohlene Reihenfolge: Fahrplan lesen → Dach planen → Schaltplan zeichnen → Heizlast prüfen.
          </p>
        </section>

        <aside className="cp-home-visual" aria-label="Planvorschau aus dem Camp-Referenzplan">
          <CampPlanFigure variant={variant} />
          <p className="cp-visual-caption">
            Referenzplan: 200 W Solar · MPPT 20 A · 100 Ah LiFePO₄ · Kühlschrank 60 W. Längen der Vorlage sind
            Annahmen, keine Empfehlung.
          </p>
        </aside>
      </div>

      <section className="cp-home-tools" aria-labelledby="cp-tools-title">
        <div className="cp-section-heading">
          <div>
            <p className="cp-eyebrow">01 — Werkzeuge</p>
            <h2 id="cp-tools-title">Fokus-Themen</h2>
          </div>
          <p>Planen · rechnen · dokumentieren</p>
        </div>
        <ol className="cp-tool-list">
          {HOME_TOOLS.map((tool) => {
            const href = tool.type === 'study' ? `/visual-lab/${variant}/${tool.href}/` : tool.href;
            return (
              <li key={tool.number}>
                <Link href={href} className="cp-tool-row">
                  <span className="cp-tool-number">{tool.number}</span>
                  <span className="cp-tool-title">{tool.title}</span>
                  <span className="cp-tool-copy">{tool.copy}</span>
                  <ArrowUpRight aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="cp-home-guides" aria-labelledby="cp-guides-title">
        <div className="cp-section-heading">
          <div>
            <p className="cp-eyebrow">02 — Anleitungen</p>
            <h2 id="cp-guides-title">Wissen für den Ausbau</h2>
          </div>
          <Link href={`/visual-lab/${variant}/ratgeber/`} className="cp-text-link">
            Ratgeber öffnen <ArrowRight aria-hidden="true" />
          </Link>
        </div>
        <ul className="cp-guide-list">
          {HOME_GUIDES.map((guide, index) => (
            <li key={guide.title}>
              <span className="cp-guide-index">0{index + 1}</span>
              <span className="cp-guide-title">{guide.title}</span>
              <span className="cp-guide-meta">{guide.meta}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function CampPlanFigure({ variant }: { variant: VisualVariantId }) {
  return (
    <figure className={`cp-camp-figure cp-camp-figure--${variant}`}>
      <div className="cp-figure-heading">
        <span>Referenzplan · Solar</span>
        <span className="cp-mono">12,8 V</span>
      </div>
      <svg viewBox="0 0 600 270" role="img" aria-labelledby="cp-home-plan-title cp-home-plan-desc">
        <title id="cp-home-plan-title">Schematische Ansicht einer Camper-Solaranlage</title>
        <desc id="cp-home-plan-desc">
          Solarpanel, MPPT-Regler, Batterie, Sicherungskasten und Kühlschrank sind mit Plus- und Rückleitungen
          verbunden.
        </desc>
        <path
          className="cp-diagram-wire cp-diagram-wire--plus"
          d="M 152 76 H 250 V 78 H 340 M 340 110 V 164 H 448 M 340 164 H 448"
        />
        <path
          className="cp-diagram-wire cp-diagram-wire--return"
          d="M 152 126 H 224 V 222 H 340 M 340 222 H 448 V 198"
        />
        <path className="cp-diagram-wire cp-diagram-wire--return" d="M 340 126 V 222" />
        <g className="cp-diagram-node">
          <rect x="26" y="48" width="126" height="86" rx="2" />
          <text x="42" y="75" className="cp-svg-kicker">
            PV-QUELLE
          </text>
          <text x="42" y="102" className="cp-svg-label">
            200 W Solar
          </text>
          <text x="42" y="122" className="cp-svg-meta">
            solar-1
          </text>
        </g>
        <g className="cp-diagram-node">
          <rect x="250" y="48" width="180" height="86" rx="2" />
          <text x="266" y="75" className="cp-svg-kicker">
            LADEREGLER
          </text>
          <text x="266" y="102" className="cp-svg-label">
            MPPT · 20 A
          </text>
          <text x="266" y="122" className="cp-svg-meta">
            mppt-1
          </text>
        </g>
        <g className="cp-diagram-node">
          <rect x="250" y="164" width="180" height="86" rx="2" />
          <text x="266" y="191" className="cp-svg-kicker">
            SPEICHER
          </text>
          <text x="266" y="218" className="cp-svg-label">
            100 Ah LiFePO₄
          </text>
          <text x="266" y="238" className="cp-svg-meta">
            battery-1
          </text>
        </g>
        <g className="cp-diagram-node">
          <rect x="448" y="164" width="126" height="86" rx="2" />
          <text x="460" y="191" className="cp-svg-kicker">
            LAST
          </text>
          <text x="460" y="218" className="cp-svg-label">
            60 W · Kühlung
          </text>
          <text x="460" y="238" className="cp-svg-meta">
            cons-fridge
          </text>
        </g>
        <circle className="cp-diagram-terminal cp-diagram-terminal--plus" cx="152" cy="76" r="5" />
        <circle className="cp-diagram-terminal cp-diagram-terminal--return" cx="152" cy="126" r="5" />
      </svg>
      <figcaption>
        Vereinfachte Darstellung des eingefrorenen Referenzplans <code>solar.json</code>. Keine Live-Prüfung.
      </figcaption>
    </figure>
  );
}

function ArticlePage({ variant }: { variant: VisualVariantId }) {
  const page = SPANNUNGSABFALL_CONTENT;
  const toc = page.sections.map((section, index) => ({
    id: section.id,
    heading: section.heading,
    number: String(index + 1).padStart(2, '0'),
  }));

  return (
    <div className={`cp-article-page cp-article-page--${variant}`}>
      <header className="cp-article-header">
        <p className="cp-eyebrow">
          <span>Camper-Elektrik</span>
          <span className="cp-eyebrow__rule" aria-hidden="true" />
          <span>Ratgeber · 12 V</span>
        </p>
        <h1>{page.h1}</h1>
        <p className="cp-article-lead">
          <RichText text={page.lead} />
        </p>
        <div className="cp-article-facts" aria-label="Modelldaten">
          <span>
            <b>κ</b> 58 m/(Ω·mm²)
          </span>
          <span>Kupfer · 20 °C</span>
          <span>3 % Planungsgrenze</span>
        </div>
      </header>

      <div className="cp-article-layout">
        <aside className="cp-article-toc">
          <nav aria-label="Inhaltsverzeichnis">
            <p className="cp-toc-heading">Auf dieser Seite</p>
            <ol>
              {toc.map((entry) => (
                <li key={entry.id}>
                  <a href={`#${entry.id}`}>
                    <span>{entry.number}</span>
                    {entry.heading}
                  </a>
                </li>
              ))}
              <li>
                <a href="#quellen">
                  <span>07</span>Quellen &amp; Grenzen
                </a>
              </li>
            </ol>
          </nav>
          <div className="cp-toc-note">
            <span className="cp-toc-note__mark" aria-hidden="true">
              κ
            </span>
            <p>Beide Leiter zählen: der Faktor 2 steht für Hin- und Rückweg.</p>
          </div>
        </aside>

        <article className="cp-article-body">
          {page.sections.map((section, index) => (
            <ArticleSection
              key={section.id}
              section={section}
              number={String(index + 1).padStart(2, '0')}
              variant={variant}
            />
          ))}

          <section className="cp-article-source-block" id="quellen" aria-labelledby="cp-source-title">
            <p className="cp-eyebrow">Quellen · Annahmen · Modellgrenzen</p>
            <h2 id="cp-source-title">Woraus die Aussage besteht</h2>
            <div className="cp-source-grid">
              <div>
                <h3>Quellen</h3>
                <ul>
                  {page.sources?.map((source) => (
                    <li key={source.label}>
                      <strong>{source.label}</strong>
                      <span>{source.detail}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3>Gilt unter diesen Annahmen</h3>
                <ul>
                  {page.assumptions?.map((entry) => (
                    <li key={entry}>{entry}</li>
                  ))}
                </ul>
                <h3>Außerhalb des Modells</h3>
                <ul>
                  {page.limits?.map((entry) => (
                    <li key={entry}>{entry}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          <section className="cp-article-faq" aria-labelledby="cp-faq-title">
            <h2 id="cp-faq-title">Häufige Fragen</h2>
            {page.faq?.map((entry) => (
              <details key={entry.question}>
                <summary>
                  {entry.question}
                  <ChevronDown aria-hidden="true" />
                </summary>
                <p>
                  <RichText text={entry.answer} />
                </p>
              </details>
            ))}
          </section>

          <section className="cp-article-related" aria-labelledby="cp-related-title">
            <h2 id="cp-related-title">Weiter im Thema</h2>
            <ul>
              {page.related.slice(0, 4).map((entry) => (
                <li key={entry.href}>
                  <Link href={explorationHref(entry.href, variant)}>
                    <span>{entry.label}</span>
                    <ArrowUpRight aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
            <Link href={`/visual-lab/${variant}/rechner/`} className="cp-button cp-button--primary">
              Eigene Leitung berechnen <ArrowRight aria-hidden="true" />
            </Link>
          </section>
        </article>

        <aside className="cp-article-margin-note" aria-label="Rechenbeispiel">
          <p className="cp-margin-label">Rechenbeispiel</p>
          <strong>10 A</strong>
          <span>5 m · 2,5 mm²</span>
          <hr />
          <strong>0,69 V</strong>
          <span>5,75 % von 12 V</span>
          <p>Mit 6 mm² sind es 0,29 V (2,39 %).</p>
        </aside>
      </div>
    </div>
  );
}

function ArticleSection({
  section,
  number,
  variant,
}: {
  section: ContentSection;
  number: string;
  variant: VisualVariantId;
}) {
  return (
    <section className="cp-article-section" id={section.id} aria-labelledby={`${section.id}-title`}>
      <header className="cp-article-section__heading">
        <span>{number}</span>
        <h2 id={`${section.id}-title`}>{section.heading}</h2>
      </header>

      {section.formula && (
        <div className="cp-formula-block">
          <p className="cp-formula-label">Formel · Spannungsfall</p>
          <code>{section.formula.expression}</code>
          {section.formula.caption && <p>{section.formula.caption}</p>}
        </div>
      )}

      {section.body?.map((paragraph, index) => (
        <p className="cp-article-paragraph" key={`${section.id}-body-${index}`}>
          <RichText text={paragraph} />
        </p>
      ))}

      {section.id === 'formel' && <PowerLoopDiagram variant={variant} />}

      {section.definitions && (
        <dl className="cp-definitions">
          {section.definitions.map((definition) => (
            <div key={definition.term}>
              <dt>{definition.term}</dt>
              <dd>
                <RichText text={definition.description} />
              </dd>
            </div>
          ))}
        </dl>
      )}

      {section.list && (
        <ol className={section.list.ordered ? 'cp-article-list cp-article-list--ordered' : 'cp-article-list'}>
          {section.list.items.map((item) => (
            <li key={item}>
              <RichText text={item} />
            </li>
          ))}
        </ol>
      )}

      {section.table && <ArticleTable section={section} />}

      {section.callout && (
        <aside className={`cp-callout cp-callout--${section.callout.tone}`} role="note">
          {section.callout.tone === 'warning' ? (
            <TriangleAlert aria-hidden="true" />
          ) : (
            <Info aria-hidden="true" />
          )}
          <p>
            <RichText text={section.callout.text} />
          </p>
        </aside>
      )}

      {section.links && section.links.length > 0 && (
        <ul className="cp-inline-links">
          {section.links.map((entry) => (
            <li key={entry.href}>
              <Link href={explorationHref(entry.href, variant)}>
                {entry.label}
                <ArrowUpRight aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ArticleTable({ section }: { section: ContentSection }) {
  const table = section.table;
  if (!table) return null;

  return (
    <figure className="cp-article-table-figure">
      {table.caption && <figcaption>{table.caption}</figcaption>}
      <div className="cp-table-scroll" role="group" aria-label={`Tabelle: ${section.heading}`} tabIndex={0}>
        <table>
          <thead>
            <tr>
              {table.head.map((cell) => (
                <th key={cell} scope="col">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, rowIndex) => (
              <tr key={table.rowIds?.[rowIndex] ?? `${section.id}-${rowIndex}`}>
                {row.map((cell, cellIndex) => (
                  <TableCell cell={cell} key={`${rowIndex}-${cellIndex}`} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.note && (
        <p className="cp-table-note">
          <Info aria-hidden="true" />
          <RichText text={table.note} />
        </p>
      )}
    </figure>
  );
}

function TableCell({ cell }: { cell: ContentTableCell }) {
  if (typeof cell === 'string') return <td>{cell}</td>;
  return <td colSpan={cell.colSpan}>{cell.text}</td>;
}

function PowerLoopDiagram({ variant }: { variant: VisualVariantId }) {
  return (
    <figure className={`cp-power-loop cp-power-loop--${variant}`}>
      <div className="cp-power-loop__heading">
        <span>Skizze 01 · Stromweg</span>
        <span>12 V DC</span>
      </div>
      <svg viewBox="0 0 760 230" role="img" aria-labelledby="cp-loop-title cp-loop-desc">
        <title id="cp-loop-title">Hin- und Rückweg einer 12-Volt-Leitung</title>
        <desc id="cp-loop-desc">
          Der Strom fließt von der Batterie über die Sicherung zum Verbraucher und über den Rückleiter zurück.
          Die einfache Länge L wird in der Spannungsfallformel verdoppelt.
        </desc>
        <path className="cp-loop-wire cp-loop-wire--plus" d="M 170 86 H 270 M 430 86 H 590" />
        <path className="cp-loop-wire cp-loop-wire--return" d="M 590 166 H 430 M 270 166 H 170" />
        <path className="cp-loop-wire cp-loop-wire--measure" d="M 174 202 H 586" />
        <path className="cp-loop-measure-tick" d="M 174 194 V 210 M 586 194 V 210" />
        <g className="cp-loop-node">
          <rect x="24" y="54" width="146" height="66" rx="2" />
          <text x="42" y="81" className="cp-svg-kicker">
            QUELLE
          </text>
          <text x="42" y="104" className="cp-svg-label">
            Batterie 12 V
          </text>
        </g>
        <g className="cp-loop-node">
          <rect x="270" y="54" width="160" height="66" rx="2" />
          <text x="288" y="81" className="cp-svg-kicker">
            SCHUTZ
          </text>
          <text x="288" y="104" className="cp-svg-label">
            Sicherung
          </text>
        </g>
        <g className="cp-loop-node">
          <rect x="590" y="54" width="146" height="66" rx="2" />
          <text x="608" y="81" className="cp-svg-kicker">
            VERBRAUCHER
          </text>
          <text x="608" y="104" className="cp-svg-label">
            Kühlschrank
          </text>
        </g>
        <text x="350" y="74" className="cp-svg-line-label">
          Hinleiter (+)
        </text>
        <text x="350" y="158" className="cp-svg-line-label">
          Rückleiter (−)
        </text>
        <text x="362" y="222" className="cp-svg-measure-label">
          L · Faktor 2 in der Formel
        </text>
      </svg>
      <figcaption>
        Prinzipdarstellung aus dem Camp-12-V-Modell. Die Sicherungsauslegung ist eine eigene Prüfung.
      </figcaption>
    </figure>
  );
}

type ParsedInput = { value: number | null; error: string | null };

function parsePositiveInput(raw: string, label: string, maximum: number): ParsedInput {
  if (raw.trim() === '') return { value: null, error: null };
  const value = Number(raw.trim().replace(',', '.'));
  if (!Number.isFinite(value)) return { value: null, error: `${label}: bitte eine Zahl eingeben.` };
  if (value <= 0) return { value: null, error: `${label}: der Wert muss größer als null sein.` };
  if (value > maximum)
    return { value: null, error: `${label}: der Wert darf höchstens ${maximum} betragen.` };
  return { value, error: null };
}

function formatGerman(value: number, digits: number): string {
  return value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function CalculatorPage({ variant }: { variant: VisualVariantId }) {
  const [currentRaw, setCurrentRaw] = useState('8');
  const [lengthRaw, setLengthRaw] = useState('4');
  const [crossSectionRaw, setCrossSectionRaw] = useState('2.5');
  const [submitted, setSubmitted] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);

  const current = parsePositiveInput(currentRaw, 'Strom', 500);
  const length = parsePositiveInput(lengthRaw, 'Länge', 100);
  const empty = currentRaw.trim() === '' && lengthRaw.trim() === '';
  const partial = (currentRaw.trim() === '') !== (lengthRaw.trim() === '');
  const validationError =
    current.error ??
    length.error ??
    (submitted && partial ? 'Bitte sowohl Strom als auch Länge eintragen.' : null);
  const section = Number(crossSectionRaw);
  let result: ReturnType<typeof voltageDropFor> | null = null;

  if (!empty && !partial && !validationError && current.value !== null && length.value !== null) {
    try {
      result = voltageDropFor(current.value, length.value, section);
    } catch {
      result = null;
    }
  }

  function loadExample() {
    setCurrentRaw('8');
    setLengthRaw('4');
    setCrossSectionRaw('2.5');
    setSubmitted(false);
  }

  function clearFields() {
    setCurrentRaw('');
    setLengthRaw('');
    setCrossSectionRaw('2.5');
    setSubmitted(false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
  }

  const verdict = result
    ? result.verdict === 'ziel'
      ? 'Zielbereich (≤ 1 %)'
      : result.verdict === 'planungsgrenze'
        ? `Planungsgrenze (≤ ${VOLTAGE_DROP_PCT_PLAN_LIMIT} %)`
        : result.verdict === 'verstoss'
          ? `Über der Planungsgrenze (> ${VOLTAGE_DROP_PCT_PLAN_LIMIT} %)`
          : `Kritisch (> ${VOLTAGE_DROP_PCT_CRITICAL} %)`
    : '';

  return (
    <div className={`cp-calculator-page cp-calculator-page--${variant}`}>
      <header className="cp-calculator-header">
        <p className="cp-eyebrow">
          <span>Werkzeug · 12 V</span>
          <span className="cp-eyebrow__rule" aria-hidden="true" />
          <span>Leitung bewerten</span>
        </p>
        <h1>{SPANNUNGSABFALL_12V_CONTENT.h1}</h1>
        <p>
          <RichText text={SPANNUNGSABFALL_12V_CONTENT.lead} />
        </p>
      </header>

      <div className="cp-calculator-grid">
        <form className="cp-calculator-form" onSubmit={submit} noValidate>
          <div className="cp-form-panel-heading">
            <div>
              <span className="cp-form-panel-index">01</span>
              <h2>Eingaben</h2>
            </div>
            <span className="cp-model-label">Modell · 12 V</span>
          </div>

          <CalculatorField
            id="cp-current"
            label="Betriebsstrom I"
            unit="A"
            hint="Nennstrom des Verbrauchers oder Summe eines Strangs."
            value={currentRaw}
            error={current.error}
            required={submitted && partial && currentRaw.trim() === ''}
            onChange={setCurrentRaw}
          />
          <CalculatorField
            id="cp-length"
            label="Einfache Leitungslänge L"
            unit="m"
            hint="Weg von der Batterie bis zum Verbraucher. Hin- und Rückweg stecken im Faktor 2."
            value={lengthRaw}
            error={length.error}
            required={submitted && partial && lengthRaw.trim() === ''}
            onChange={setLengthRaw}
          />

          <div className="cp-form-field">
            <label htmlFor="cp-cross-section">Vorhandener Querschnitt A</label>
            <div className="cp-select-wrap">
              <select
                id="cp-cross-section"
                value={crossSectionRaw}
                onChange={(event) => setCrossSectionRaw(event.target.value)}
              >
                {VDE_SIZES.map((size) => (
                  <option key={size} value={String(size)}>
                    {formatGerman(size, 1)} mm²
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" />
            </div>
            <p className="cp-field-hint">Aus der Normreihe — Zwischengrößen gibt es nicht.</p>
          </div>

          <div className="cp-calculator-actions">
            <button type="submit" className="cp-button cp-button--primary">
              Berechnung prüfen <ArrowRight aria-hidden="true" />
            </button>
            <button type="button" className="cp-button cp-button--text" onClick={loadExample}>
              Beispiel laden
            </button>
            <button type="button" className="cp-button cp-button--text" onClick={clearFields}>
              Leeren
            </button>
          </div>
          <button type="button" className="cp-model-help" onClick={() => setDialogOpen(true)}>
            <CircleHelp aria-hidden="true" /> Formel und Modellgrenzen ansehen
          </button>
        </form>

        <section
          className="cp-result-panel"
          aria-labelledby="cp-result-title"
          aria-live="polite"
          data-testid="calculator-result"
        >
          <div className="cp-result-panel__heading">
            <div>
              <span className="cp-form-panel-index">02</span>
              <h2 id="cp-result-title">Ergebnis</h2>
            </div>
            {result && (
              <span className={`cp-result-status cp-result-status--${result.verdict}`}>
                <span aria-hidden="true" />
                {result.verdict}
              </span>
            )}
          </div>

          {empty && (
            <div className="cp-empty-result" data-testid="calculator-empty">
              <span className="cp-empty-result__symbol" aria-hidden="true">
                ΔU
              </span>
              <h3>Leitung bewerten</h3>
              <p>
                Strom, Länge und Querschnitt eintragen. Der Rechner ordnet den Verlust ein und nennt eine
                Empfehlung.
              </p>
            </div>
          )}

          {validationError && !empty && (
            <div className="cp-calculator-error" role="alert" data-testid="calculator-error">
              <TriangleAlert aria-hidden="true" />
              <div>
                <h3>Eingabe prüfen</h3>
                <p>{validationError}</p>
              </div>
            </div>
          )}

          {result && (
            <div className="cp-result-content" data-testid="calculator-filled">
              <p className="cp-result-kicker">Spannungsfall der Leitung</p>
              <div className="cp-result-main-values">
                <p>
                  <strong>{formatGerman(result.dropV, 2)}</strong>
                  <span>V</span>
                </p>
                <p>
                  <strong>{formatGerman(result.dropPercent, 2)}</strong>
                  <span>%</span>
                </p>
              </div>
              <p className="cp-verdict-line">
                <span aria-hidden="true" />
                {verdict}
              </p>

              <div
                className="cp-threshold"
                aria-label={`Spannungsfall ${formatGerman(result.dropPercent, 2)} Prozent; Planungsgrenze ${VOLTAGE_DROP_PCT_PLAN_LIMIT} Prozent, kritische Stufe ${VOLTAGE_DROP_PCT_CRITICAL} Prozent`}
              >
                <div className="cp-threshold__track">
                  <span style={{ width: `${Math.min((result.dropPercent / 6) * 100, 100)}%` }} />
                </div>
                <span
                  className="cp-threshold__marker cp-threshold__marker--plan"
                  style={{ left: `${(VOLTAGE_DROP_PCT_PLAN_LIMIT / 6) * 100}%` }}
                >
                  <i />3 %
                </span>
                <span
                  className="cp-threshold__marker cp-threshold__marker--critical"
                  style={{ left: `${(VOLTAGE_DROP_PCT_CRITICAL / 6) * 100}%` }}
                >
                  <i />4 %
                </span>
                <div className="cp-threshold__labels">
                  <span>0 %</span>
                  <span>Modellgrenze 3 %</span>
                  <span>6 % +</span>
                </div>
              </div>

              <dl className="cp-result-details">
                <div>
                  <dt>Empfohlener Querschnitt</dt>
                  <dd>
                    {result.recommendedCrossSectionMm2 === null
                      ? result.voltageDropRequiresBeyondStandard
                        ? 'außerhalb der Normreihe'
                        : 'außerhalb der Belastbarkeitstabelle'
                      : `${formatGerman(result.recommendedCrossSectionMm2, 1)} mm²`}
                  </dd>
                </div>
                <div>
                  <dt>Planungsgrenze bei 12 V</dt>
                  <dd>0,36 V · {VOLTAGE_DROP_PCT_PLAN_LIMIT} %</dd>
                </div>
                <div>
                  <dt>Modell</dt>
                  <dd>Kupfer · 20 °C</dd>
                </div>
              </dl>
              {result.exceedsPlanLimit && (
                <p className="cp-result-warning">
                  <TriangleAlert aria-hidden="true" />
                  {result.recommendedCrossSectionMm2 === null
                    ? ' Der gewählte Querschnitt liegt über der Planungsgrenze. Auch die größte modellierte Normgröße reicht für diese Strecke nicht aus: Leitung teilen, Strecke verkürzen oder eine höhere Systemspannung prüfen.'
                    : ' Der gewählte Querschnitt liegt über der Planungsgrenze. Nächste Normgröße wählen oder Strecke verkürzen.'}
                </p>
              )}
            </div>
          )}

          <p className="cp-result-disclaimer">
            <Info aria-hidden="true" /> Die 1 / 3 / 4-%-Stufen sind Modellwerte, keine Normgrenze für
            12-V-Bordnetze.
          </p>
        </section>
      </div>

      <div className="cp-calculator-lower">
        <div className="cp-calculator-guidance">
          <p className="cp-eyebrow">Eingabehilfe</p>
          <p>
            Für ein praxisnahes Beispiel: <strong>8 A · 4 m · 2,5 mm²</strong>. Das ergibt rund 0,44 V / 3,68
            %; die Modell-Empfehlung liegt bei 4,0 mm².
          </p>
        </div>
        <button
          type="button"
          className="cp-button cp-button--disabled"
          disabled
          aria-describedby="cp-disabled-help"
        >
          Ergebnis in Bericht übernehmen <ArrowRight aria-hidden="true" />
        </button>
        <span id="cp-disabled-help" className="cp-disabled-help">
          Im isolierten Prototyp nicht aktiv.
        </span>
      </div>

      <StudyDialog open={dialogOpen} onClose={() => setDialogOpen(false)} title="Formel und Modellgrenzen">
        <p>
          <strong>{SPANNUNGSABFALL_CONTENT.sections[0]?.formula?.expression}</strong>
        </p>
        <p>
          κ = 58 m/(Ω·mm²) für Kupfer bei 20 °C. Die einfache Leitungslänge wird verdoppelt, weil Hin- und
          Rückleitung zum Spannungsfall beitragen.
        </p>
        <div className="cp-dialog-note">
          <TriangleAlert aria-hidden="true" />
          <p>
            Die Planungsstufen 1 / 3 / 4 % sind Modellannahmen. Für 12-V-Bordnetze in Fahrzeugen ist damit
            keine allgemeine Normgrenze behauptet.
          </p>
        </div>
        <p>
          Übergangswiderstände von Klemmen, Schaltern und Steckverbindern kommen zum gerechneten Wert hinzu.
          Anlaufströme sind nicht modelliert.
        </p>
      </StudyDialog>
    </div>
  );
}

function CalculatorField({
  id,
  label,
  unit,
  hint,
  value,
  error,
  required,
  onChange,
}: {
  id: string;
  label: string;
  unit: string;
  hint: string;
  value: string;
  error: string | null;
  required: boolean;
  onChange: (value: string) => void;
}) {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [hintId, error || required ? errorId : null].filter(Boolean).join(' ');

  return (
    <div className={`cp-form-field${error || required ? 'has-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <div className="cp-unit-input">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error || required)}
          aria-describedby={describedBy}
          placeholder={unit === 'A' ? 'z. B. 10' : 'z. B. 5'}
          data-testid={id}
        />
        <span>{unit}</span>
      </div>
      <p id={hintId} className="cp-field-hint">
        {hint}
      </p>
      {(error || required) && (
        <p id={errorId} className="cp-field-error">
          {error ?? 'Bitte einen Wert eintragen.'}
        </p>
      )}
    </div>
  );
}

function StudyDialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={dialogRef} className="cp-dialog" onClose={onClose} onCancel={onClose}>
      <div className="cp-dialog-header">
        <div>
          <p className="cp-eyebrow">Camp · Modellhinweis</p>
          <h2>{title}</h2>
        </div>
        <button type="button" className="cp-icon-button" onClick={onClose} aria-label="Dialog schließen">
          <X aria-hidden="true" />
        </button>
      </div>
      <div className="cp-dialog-content">{children}</div>
      <div className="cp-dialog-actions">
        <button type="button" className="cp-button cp-button--primary" onClick={onClose}>
          Verstanden
        </button>
      </div>
    </dialog>
  );
}

const MOBILE_PRIMARY_PATH = [
  'solar-1',
  'mppt-1',
  'auto:0:plus-schiene',
  'auto:2:12v-sicherungskasten',
  'cons-fridge',
] as const;
const MOBILE_RETURN_PATH = [
  'cons-fridge',
  'auto:1:minus-schiene',
  'auto:3:smart-shunt',
  'battery-1',
] as const;

function PlannerPage({ variant }: { variant: VisualVariantId }) {
  const [selection, setSelection] = useState<{ kind: 'node' | 'edge'; id: string } | null>({
    kind: 'node',
    id: 'battery-1',
  });
  const [activeTool, setActiveTool] = useState<'select' | 'wires'>('select');
  const [mobilePane, setMobilePane] = useState<'canvas' | 'parts' | 'details' | 'checks'>('canvas');
  const [emptyPlan, setEmptyPlan] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(true);
  const [warningOpen, setWarningOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [zoom, setZoom] = useState(100);

  const selectedNode =
    selection?.kind === 'node' ? REFERENCE_NODES.find((node) => node.id === selection.id) : undefined;
  const selectedEdge =
    selection?.kind === 'edge' ? REFERENCE_EDGES.find((edge) => edge.id === selection.id) : undefined;
  const relatedEdges = selectedNode
    ? REFERENCE_EDGES.filter((edge) => edge.source === selectedNode.id || edge.target === selectedNode.id)
    : [];

  function chooseNode(nodeId: string) {
    setSelection({ kind: 'node', id: nodeId });
    setEmptyPlan(false);
  }

  function chooseEdge(edgeId: string) {
    setSelection({ kind: 'edge', id: edgeId });
    setActiveTool('wires');
    setEmptyPlan(false);
  }

  function restorePlan() {
    setEmptyPlan(false);
    setSelection({ kind: 'node', id: 'battery-1' });
  }

  return (
    <section className={`cp-planner-page cp-planner-page--${variant}`} aria-labelledby="cp-planner-title">
      <header className="cp-planner-app-header">
        <div className="cp-planner-project">
          <div className="cp-planner-app-mark" aria-hidden="true">
            C
          </div>
          <div>
            <p className="cp-planner-project__eyebrow">Projekt · Referenzplan</p>
            <h1 id="cp-planner-title">{REFERENCE_PLAN_SUMMARY.title}</h1>
          </div>
          <span className="cp-project-state">
            <span aria-hidden="true" /> Lesemodus
          </span>
        </div>
        <nav className="cp-planner-app-nav" aria-label="Planer-Anwendung">
          <button type="button" className="is-active" aria-current="page">
            Plan
          </button>
          <button type="button" onClick={() => setMobilePane('parts')}>
            Bauteile
          </button>
          <button
            type="button"
            onClick={() => {
              setWarningOpen((open) => !open);
              setMobilePane('checks');
            }}
          >
            Prüfung <span className="cp-nav-count">01</span>
          </button>
          <button type="button" onClick={() => setDialogOpen(true)}>
            Projektinfo
          </button>
        </nav>
        <div className="cp-planner-header-actions">
          <button
            type="button"
            className="cp-icon-button"
            aria-label="Hilfe zum Planer"
            onClick={() => setDialogOpen(true)}
          >
            <CircleHelp aria-hidden="true" />
          </button>
          <button
            type="button"
            className="cp-button cp-button--disabled"
            disabled
            title="Speichern ist in dieser UI-Studie deaktiviert"
          >
            Speichern
          </button>
        </div>
      </header>

      <div className="cp-planner-toolbar" role="toolbar" aria-label="Werkzeugleiste">
        <div className="cp-tool-group">
          <button
            type="button"
            className={activeTool === 'select' ? 'is-selected' : ''}
            aria-pressed={activeTool === 'select'}
            onClick={() => setActiveTool('select')}
          >
            <span className="cp-tool-glyph" aria-hidden="true">
              ↖
            </span>
            <span>Auswahl</span>
          </button>
          <button
            type="button"
            className={activeTool === 'wires' ? 'is-selected' : ''}
            aria-pressed={activeTool === 'wires'}
            onClick={() => setActiveTool('wires')}
          >
            <span className="cp-tool-glyph cp-tool-glyph--wire" aria-hidden="true">
              ⌁
            </span>
            <span>Leitungen</span>
          </button>
          <button
            type="button"
            className={catalogOpen ? 'is-selected' : ''}
            aria-pressed={catalogOpen}
            onClick={() => {
              setCatalogOpen((open) => !open);
              setMobilePane('parts');
            }}
          >
            <Plus aria-hidden="true" />
            <span>Bauteile</span>
          </button>
        </div>
        <div className="cp-tool-group cp-tool-group--secondary">
          <button
            type="button"
            className={warningOpen ? 'is-selected' : ''}
            aria-pressed={warningOpen}
            onClick={() => {
              setWarningOpen((open) => !open);
              setMobilePane('checks');
            }}
          >
            <TriangleAlert aria-hidden="true" />
            <span>1 Modellhinweis</span>
          </button>
          <button
            type="button"
            aria-pressed={emptyPlan}
            onClick={() => {
              if (emptyPlan) restorePlan();
              else {
                setEmptyPlan(true);
                setSelection(null);
              }
            }}
          >
            {emptyPlan ? <Plus aria-hidden="true" /> : <Minus aria-hidden="true" />}
            <span>{emptyPlan ? 'Plan laden' : 'Leeren'}</span>
          </button>
          <button type="button" onClick={() => setDialogOpen(true)}>
            <CircleHelp aria-hidden="true" />
            <span>Hilfe</span>
          </button>
        </div>
        <div className="cp-zoom-tools" aria-label="Zeichenfläche skalieren">
          <button
            type="button"
            aria-label="Verkleinern"
            onClick={() => setZoom((value) => Math.max(70, value - 10))}
          >
            <ZoomOut aria-hidden="true" />
          </button>
          <span aria-live="polite">{zoom} %</span>
          <button
            type="button"
            aria-label="Vergrößern"
            onClick={() => setZoom((value) => Math.min(130, value + 10))}
          >
            <ZoomIn aria-hidden="true" />
          </button>
          <button type="button" className="cp-fit-button" onClick={() => setZoom(100)}>
            Einpassen
          </button>
        </div>
      </div>

      <div className="cp-planner-workspace" data-mobile-pane={mobilePane} data-catalog-open={catalogOpen}>
        <aside className="cp-planner-catalog" aria-label="Bauteilkatalog">
          <div className="cp-panel-heading">
            <div>
              <p>KATALOG · REFERENZPLAN</p>
              <h2>Bauteile</h2>
            </div>
            <span>{REFERENCE_NODES.length}</span>
          </div>
          <div className="cp-catalog-search">
            <span aria-hidden="true">⌕</span>
            <span>Bauteil suchen</span>
            <kbd>⌘ K</kbd>
          </div>
          <p className="cp-catalog-group-label">ENERGIE · 12 V</p>
          <ul>
            {REFERENCE_NODES.map((node) => (
              <li key={node.id}>
                <button
                  type="button"
                  aria-pressed={selection?.kind === 'node' && selection.id === node.id}
                  onClick={() => chooseNode(node.id)}
                >
                  <NodeGlyph kind={node.kind} />
                  <span>
                    <strong>{node.label}</strong>
                    <small>{node.values.join(' · ') || node.kind}</small>
                  </span>
                  <ChevronRight aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <p className="cp-catalog-footnote">Anzeige aus dem eingefrorenen Solar-Referenzplan.</p>
        </aside>

        <div className="cp-planner-canvas-area">
          <div className="cp-canvas-topline">
            <div>
              <p className="cp-canvas-breadcrumb">PLAN / CAMPER-SOLARSYSTEM</p>
              <h2>12-V-Hauptstromkreis</h2>
            </div>
            <span className="cp-canvas-mode">
              {activeTool === 'select' ? 'Auswahl aktiv' : 'Leitungen im Fokus'}
            </span>
          </div>
          <div className="cp-canvas-stage-wrap">
            <div className="cp-canvas-coordinate-rail" aria-hidden="true">
              <span>Y 0</span>
              <span>280</span>
              <span>560</span>
            </div>
            {!emptyPlan ? (
              <>
                <div className="cp-diagram-overflow" aria-label="Schematische Zeichenfläche">
                  <div className="cp-diagram-stage">
                    <svg
                      className="cp-diagram-wires"
                      viewBox="0 0 900 560"
                      aria-hidden="true"
                      focusable="false"
                    >
                      {REFERENCE_WIRE_PATHS.map((wire) => {
                        const edge = REFERENCE_EDGES.find((entry) => entry.id === wire.edgeId);
                        const selected = selection?.kind === 'edge' && selection.id === wire.edgeId;
                        return (
                          <path
                            key={wire.edgeId}
                            d={wire.path}
                            className={`cp-wire cp-wire--${wire.kind}${selected ? 'is-selected' : ''}`}
                            data-edge-id={wire.edgeId}
                            strokeDasharray={wire.kind === 'return' ? 'none' : undefined}
                            vectorEffect="non-scaling-stroke"
                          >
                            <title>{edge ? `${edge.sourceLabel} → ${edge.targetLabel}` : wire.edgeId}</title>
                          </path>
                        );
                      })}
                    </svg>
                    {REFERENCE_NODES.map((node) => (
                      <button
                        type="button"
                        key={node.id}
                        className={`cp-plan-node cp-plan-node--${node.kind}${selection?.kind === 'node' && selection.id === node.id ? 'is-selected' : ''}`}
                        style={{
                          left: `${(node.position.left / 900) * 100}%`,
                          top: `${(node.position.top / 560) * 100}%`,
                        }}
                        onClick={() => chooseNode(node.id)}
                        aria-pressed={selection?.kind === 'node' && selection.id === node.id}
                        aria-label={`${node.label}${node.values.length > 0 ? `, ${node.values.join(', ')}` : ''}`}
                        data-testid={`plan-node-${node.id.replaceAll(':', '-')}`}
                      >
                        <span className="cp-plan-node__header">
                          <NodeGlyph kind={node.kind} />
                          <span>{node.kind}</span>
                          <i aria-hidden="true" />
                        </span>
                        <strong>{node.label}</strong>
                        <span className="cp-plan-node__values">{node.values.join(' · ') || 'Bauteil'}</span>
                        <span className="cp-plan-node__ports" aria-hidden="true">
                          <i />
                          <i />
                        </span>
                      </button>
                    ))}
                    {selection?.kind === 'edge' && (
                      <div className="cp-selected-edge-label" role="status">
                        Leitung ausgewählt · Eigenschaften im Inspector
                      </div>
                    )}
                  </div>
                </div>

                <div className="cp-mobile-schematic" aria-label="Mobile Planansicht">
                  <div className="cp-mobile-path-group">
                    <p>Plus- und Verbrauchspfad</p>
                    {MOBILE_PRIMARY_PATH.map((nodeId, index) => {
                      const node = nodeById(nodeId);
                      const edge =
                        index < MOBILE_PRIMARY_PATH.length - 1
                          ? (REFERENCE_EDGES.find(
                              (entry) =>
                                entry.source === nodeId && entry.target === MOBILE_PRIMARY_PATH[index + 1]
                            ) ??
                            REFERENCE_EDGES.find(
                              (entry) =>
                                entry.target === nodeId && entry.source === MOBILE_PRIMARY_PATH[index + 1]
                            ))
                          : undefined;
                      if (!node) return null;
                      return (
                        <div className="cp-mobile-path-step" key={node.id}>
                          <button
                            type="button"
                            className={
                              selection?.kind === 'node' && selection.id === node.id ? 'is-selected' : ''
                            }
                            onClick={() => chooseNode(node.id)}
                            aria-pressed={selection?.kind === 'node' && selection.id === node.id}
                          >
                            <NodeGlyph kind={node.kind} />
                            <span>
                              <strong>{node.label}</strong>
                              <small>{node.values.join(' · ')}</small>
                            </span>
                          </button>
                          {edge && (
                            <button
                              type="button"
                              className="cp-mobile-wire-link"
                              onClick={() => chooseEdge(edge.id)}
                              aria-label={`Leitung ${edge.sourceLabel} nach ${edge.targetLabel}`}
                            >
                              <span>
                                {edge.crossSection
                                  ? `${formatGerman(edge.crossSection, 1)} mm²`
                                  : 'Rückleitung'}{' '}
                                ·{' '}
                                {edge.length === undefined
                                  ? 'Länge offen'
                                  : `${formatGerman(edge.length, 1)} m${edge.assumedLength ? ' · Annahme' : ''}`}
                              </span>
                              <ChevronDown aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="cp-mobile-return-group">
                    <p>Rückweg · Minus-Schiene und Shunt</p>
                    <div className="cp-mobile-return-nodes">
                      {MOBILE_RETURN_PATH.map((nodeId) => {
                        const node = nodeById(nodeId);
                        if (!node) return null;
                        return (
                          <button
                            type="button"
                            key={node.id}
                            onClick={() => chooseNode(node.id)}
                            aria-pressed={selection?.kind === 'node' && selection.id === node.id}
                          >
                            <NodeGlyph kind={node.kind} />
                            <span>{node.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="cp-plan-empty" data-testid="planner-empty">
                <span className="cp-plan-empty__symbol" aria-hidden="true">
                  ⌁
                </span>
                <h3>Zeichenfläche leer</h3>
                <p>
                  Der Referenzplan wurde in diesem Prototyp ausgeblendet. Die Produktlogik ist davon nicht
                  betroffen.
                </p>
                <button type="button" className="cp-button cp-button--primary" onClick={restorePlan}>
                  Referenzplan laden <ArrowRight aria-hidden="true" />
                </button>
              </div>
            )}

            <div className="cp-canvas-warning" role="note">
              <TriangleAlert aria-hidden="true" />
              <span>
                {REFERENCE_PLAN_SUMMARY.assumedLengthCount} Leitungslängen sind in der Vorlage Annahmen.
              </span>
              <button
                type="button"
                onClick={() => {
                  setWarningOpen(true);
                  setMobilePane('checks');
                }}
              >
                Hinweis ansehen <ArrowRight aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="cp-canvas-lowerbar">
            <span>
              <span className="cp-wire-key cp-wire-key--plus" aria-hidden="true" /> Plusleitung
            </span>
            <span>
              <span className="cp-wire-key cp-wire-key--return" aria-hidden="true" /> Rückleitung
            </span>
            <span>
              Leitungen: <strong>{REFERENCE_PLAN_SUMMARY.edges}</strong>
            </span>
            <span className="cp-canvas-selection" id="cp-canvas-selection" role="status">
              {selection?.kind === 'node'
                ? `Ausgewählt: ${selectedNode?.label ?? ''}`
                : selectedEdge
                  ? `Leitung: ${selectedEdge.sourceLabel} → ${selectedEdge.targetLabel}`
                  : 'Keine Auswahl'}
            </span>
          </div>

          {warningOpen && (
            <aside className="cp-warning-panel" aria-label="Modellhinweis" data-testid="planner-warning">
              <button
                type="button"
                className="cp-warning-close"
                aria-label="Hinweis schließen"
                onClick={() => setWarningOpen(false)}
              >
                <X aria-hidden="true" />
              </button>
              <p className="cp-warning-panel__eyebrow">
                <TriangleAlert aria-hidden="true" /> Modellhinweis · Annahme
              </p>
              <h3>Leitungslängen aus der Vorlage</h3>
              <p>
                Alle {REFERENCE_PLAN_SUMMARY.assumedLengthCount} Leitungslängen sind in{' '}
                <code>knownPlans/solar.json</code> als Annahmen markiert. Vor der Ausführung am Fahrzeug
                messen und fachlich prüfen.
              </p>
              <button type="button" className="cp-text-link" onClick={() => chooseEdge('e-auto-6')}>
                Beispielverbindung auswählen <ArrowRight aria-hidden="true" />
              </button>
            </aside>
          )}
        </div>

        <InspectorPanel
          selectedNode={selectedNode}
          selectedEdge={selectedEdge}
          relatedEdges={relatedEdges}
          onSelectEdge={chooseEdge}
          onSelectNode={chooseNode}
          onOpenChecks={() => {
            setWarningOpen(true);
            setMobilePane('checks');
          }}
        />

        {mobilePane === 'checks' && (
          <div className="cp-mobile-checks" aria-label="Prüfung und Hinweise">
            <div className="cp-mobile-panel-title">
              <div>
                <p>STATUS · REFERENZPLAN</p>
                <h2>Modellhinweise</h2>
              </div>
              <span>01</span>
            </div>
            <div className="cp-warning-card">
              <TriangleAlert aria-hidden="true" />
              <div>
                <strong>Leitungslängen sind Annahmen</strong>
                <p>
                  {REFERENCE_PLAN_SUMMARY.assumedLengthCount} Werte stammen aus der Referenzvorlage. Vor
                  Einbau messen; diese Vorschau führt keine elektrische Prüfung aus.
                </p>
              </div>
            </div>
            <button
              type="button"
              className="cp-button cp-button--secondary"
              onClick={() => chooseEdge('e-auto-6')}
            >
              Beispielverbindung ansehen <ArrowRight aria-hidden="true" />
            </button>
          </div>
        )}

        {mobilePane === 'parts' && (
          <div className="cp-mobile-parts" aria-label="Bauteile">
            <div className="cp-mobile-panel-title">
              <div>
                <p>KATALOG · 12 V</p>
                <h2>Bauteile im Plan</h2>
              </div>
              <span>{REFERENCE_NODES.length}</span>
            </div>
            {REFERENCE_NODES.map((node) => (
              <button
                type="button"
                key={node.id}
                onClick={() => chooseNode(node.id)}
                aria-pressed={selection?.kind === 'node' && selection.id === node.id}
              >
                <NodeGlyph kind={node.kind} />
                <span>
                  <strong>{node.label}</strong>
                  <small>{node.values.join(' · ')}</small>
                </span>
                <ChevronRight aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>

      <nav className="cp-planner-phone-nav" aria-label="Planerbereiche">
        {(
          [
            ['parts', 'Bauteile', Plus],
            ['canvas', 'Plan', Zap],
            ['details', 'Inspector', Battery],
            ['checks', 'Prüfung', TriangleAlert],
          ] as const
        ).map(([pane, label, Icon]) => (
          <button
            type="button"
            key={pane}
            aria-pressed={mobilePane === pane}
            onClick={() => setMobilePane(pane)}
          >
            <Icon aria-hidden="true" />
            <span>{label}</span>
            {pane === 'checks' && <i>1</i>}
          </button>
        ))}
      </nav>

      <footer className="cp-planner-statusbar" role="status">
        <span>
          <i className="cp-status-dot" aria-hidden="true" /> {REFERENCE_PLAN_SUMMARY.nodes} Bauteile
        </span>
        <span>{REFERENCE_PLAN_SUMMARY.edges} Verbindungen</span>
        <span>{REFERENCE_PLAN_SUMMARY.systemVoltage.toLocaleString('de-DE')} V · Referenzplan</span>
        <span className="cp-planner-readonly">UI-Studie · keine elektrische Validierung</span>
      </footer>

      <StudyDialog open={dialogOpen} onClose={() => setDialogOpen(false)} title="Planansicht · Referenzdaten">
        <p>
          Diese Oberfläche ist eine isolierte Gestaltungsstudie. Sie zeigt eine lesende, schematische Ansicht
          des Camp-Referenzplans <code>knownPlans/solar.json</code>.
        </p>
        <p>
          Planer-Store, Routing, Berechnung und elektrische Validierung werden hier nicht aufgerufen oder
          verändert. Auswahl, Leeren und Werkzeugzustände betreffen ausschließlich diese Vorschau.
        </p>
        <div className="cp-dialog-note">
          <Info aria-hidden="true" />
          <p>
            Die in der Vorlage gespeicherten Leitungslängen sind Annahmen. Die Studie stellt sie sichtbar dar
            und trifft keine Aussage zur fachlichen Freigabe einer realen Installation.
          </p>
        </div>
      </StudyDialog>
    </section>
  );
}

function InspectorPanel({
  selectedNode,
  selectedEdge,
  relatedEdges,
  onSelectEdge,
  onSelectNode,
  onOpenChecks,
}: {
  selectedNode: ReferenceNode | undefined;
  selectedEdge: ReferenceEdge | undefined;
  relatedEdges: ReferenceEdge[];
  onSelectEdge: (edgeId: string) => void;
  onSelectNode: (nodeId: string) => void;
  onOpenChecks: () => void;
}) {
  return (
    <aside className="cp-planner-inspector" aria-label="Inspector · Eigenschaften">
      <div className="cp-panel-heading">
        <div>
          <p>INSPECTOR · AUSWAHL</p>
          <h2>Eigenschaften</h2>
        </div>
        <span>{selectedEdge ? 'LEITUNG' : selectedNode ? 'BAUTEIL' : '—'}</span>
      </div>
      {selectedNode && (
        <div className="cp-inspector-selection">
          <div className="cp-inspector-object">
            <NodeGlyph kind={selectedNode.kind} />
            <div>
              <p>{selectedNode.kind}</p>
              <h3>{selectedNode.label}</h3>
            </div>
          </div>
          <dl className="cp-inspector-properties">
            <div>
              <dt>Bezeichnung</dt>
              <dd>{selectedNode.label}</dd>
            </div>
            {selectedNode.values.map((value, index) => (
              <div key={`${selectedNode.id}-${value}`}>
                <dt>{index === 0 ? 'Planwert' : 'Daten'}</dt>
                <dd>{value}</dd>
              </div>
            ))}
            <div>
              <dt>Quelle</dt>
              <dd>Referenzplan · solar.json</dd>
            </div>
          </dl>
          <div className="cp-inspector-connections">
            <p>
              Verbindungen <span>{relatedEdges.length}</span>
            </p>
            {relatedEdges.map((edge) => (
              <EdgeButton edge={edge} key={edge.id} onSelect={onSelectEdge} />
            ))}
            {relatedEdges.length === 0 && (
              <p className="cp-inspector-empty">Keine Verbindungen im Referenzplan.</p>
            )}
          </div>
        </div>
      )}
      {selectedEdge && (
        <div className="cp-inspector-selection">
          <div className="cp-inspector-object cp-inspector-object--edge">
            <span className="cp-edge-mark" aria-hidden="true" />
            <div>
              <p>VERBINDUNG · {selectedEdge.id}</p>
              <h3>
                {selectedEdge.sourceLabel} → {selectedEdge.targetLabel}
              </h3>
            </div>
          </div>
          <dl className="cp-inspector-properties">
            <div>
              <dt>Querschnitt</dt>
              <dd>
                {selectedEdge.crossSection
                  ? `${formatGerman(selectedEdge.crossSection, 1)} mm²`
                  : 'Nicht angegeben'}
              </dd>
            </div>
            <div>
              <dt>Länge</dt>
              <dd>
                {selectedEdge.length === undefined
                  ? 'Nicht angegeben'
                  : `${formatGerman(selectedEdge.length, 1)} m`}
              </dd>
            </div>
            <div>
              <dt>Leitungssystem</dt>
              <dd>{selectedEdge.domain}</dd>
            </div>
            <div>
              <dt>Längenstatus</dt>
              <dd>{selectedEdge.assumedLength ? 'Annahme · vor Ort messen' : 'Im Datensatz angegeben'}</dd>
            </div>
          </dl>
          {selectedEdge.assumedLength && (
            <p className="cp-inspector-warning">
              <TriangleAlert aria-hidden="true" /> Länge aus der Vorlage ist eine Annahme.
            </p>
          )}
          <button type="button" className="cp-text-link" onClick={() => onSelectNode(selectedEdge.source)}>
            Quellbauteil öffnen <ArrowRight aria-hidden="true" />
          </button>
        </div>
      )}
      {!selectedNode && !selectedEdge && (
        <div className="cp-inspector-empty-state">
          <span aria-hidden="true">＋</span>
          <h3>Nichts ausgewählt</h3>
          <p>Ein Bauteil oder eine Verbindung auswählen, um die Eigenschaften zu sehen.</p>
        </div>
      )}
      <button type="button" className="cp-inspector-check-link" onClick={onOpenChecks}>
        <TriangleAlert aria-hidden="true" />
        <span>1 Modellhinweis ansehen</span>
        <ArrowRight aria-hidden="true" />
      </button>
    </aside>
  );
}

function EdgeButton({ edge, onSelect }: { edge: ReferenceEdge; onSelect: (edgeId: string) => void }) {
  const detail = [
    edge.crossSection ? `${formatGerman(edge.crossSection, 1)} mm²` : null,
    edge.length === undefined ? null : `${formatGerman(edge.length, 1)} m`,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <button type="button" className="cp-edge-row" onClick={() => onSelect(edge.id)}>
      <span
        className={`cp-edge-mark cp-edge-mark--${edge.domain === 'Solar' ? 'solar' : 'dc'}`}
        aria-hidden="true"
      />
      <span>
        <strong>
          {edge.sourceLabel} → {edge.targetLabel}
        </strong>
        <small>
          {detail || 'Leitungsdaten offen'}
          {edge.assumedLength ? ' · Annahme' : ''}
        </small>
      </span>
      <ChevronRight aria-hidden="true" />
    </button>
  );
}

function NodeGlyph({ kind }: { kind: string }) {
  if (kind === 'battery')
    return (
      <span className="cp-node-glyph cp-node-glyph--battery">
        <Battery aria-hidden="true" />
      </span>
    );
  if (kind === 'solar')
    return (
      <span className="cp-node-glyph cp-node-glyph--solar">
        <Sun aria-hidden="true" />
      </span>
    );
  if (kind === 'mpptController')
    return (
      <span className="cp-node-glyph cp-node-glyph--controller">
        <Zap aria-hidden="true" />
      </span>
    );
  if (kind === 'consumer')
    return (
      <span className="cp-node-glyph cp-node-glyph--consumer">
        <span aria-hidden="true">L</span>
      </span>
    );
  if (kind === 'fuse')
    return (
      <span className="cp-node-glyph cp-node-glyph--fuse">
        <span aria-hidden="true">F</span>
      </span>
    );
  if (kind === 'shunt')
    return (
      <span className="cp-node-glyph cp-node-glyph--shunt">
        <span aria-hidden="true">Ω</span>
      </span>
    );
  return (
    <span className={`cp-node-glyph ${kind === 'busbar' ? 'cp-node-glyph--busbar' : ''}`}>
      <Minus aria-hidden="true" />
    </span>
  );
}

function nodeById(id: string): ReferenceNode | undefined {
  return REFERENCE_NODES.find((node) => node.id === id);
}
