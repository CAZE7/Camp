import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Calculator, Sun, Thermometer, Workflow } from 'lucide-react';

import { metadataForPage } from '@/app/seoMetadata';
import { PageShell } from '@/components/brand/PageShell';
import { SiteSection } from '@/components/brand/SiteSection';
import { buttonVariants } from '@/components/ui/button';
import { SYSTEM_VOLTAGES } from '@/lib/cableSizing';
import { pageByPath } from '@/lib/seo/inventory';
import { SITE_BASE_PATH } from '@/lib/site';
import { cn } from '@/lib/utils';
import { formatHyphenatedVoltageList } from '@/lib/voltageFormat';

/**
 * Statische Einstiegsseite für frühere `/ki-assistent/`-Lesezeichen.
 *
 * Statt eines deaktivierten Chat-Dialogs führt die Ansicht direkt zu den
 * produktiven Planungswerkzeugen und Praxis-Guides im Browser. Die URL bleibt
 * mit `noindex` erhalten, damit bestehende Lesezeichen keinen 404 liefern.
 */
export const metadata: Metadata = metadataForPage('/ki-assistent/');

const PAGE = pageByPath('/ki-assistent/');
const ALL_SYSTEM_HYPHEN_UND = formatHyphenatedVoltageList([...SYSTEM_VOLTAGES, 230], 'und');

const TOOLS = [
  {
    href: '/planer/',
    title: 'Schaltplan-Planer',
    description: `${ALL_SYSTEM_HYPHEN_UND}Anlage zeichnen, Kabelquerschnitte und Sicherungen prüfen.`,
    cta: 'Schaltplan starten',
    icon: Workflow,
    primary: true,
  },
  {
    href: '/rechner/',
    title: 'Elektro-Rechner',
    description:
      'Kabelquerschnitt, Spannungsabfall, Batteriekapazität, Solaranlage, Wechselrichter und Ladebooster direkt berechnen.',
    cta: 'Rechner öffnen',
    icon: Calculator,
    primary: false,
  },
  {
    href: '/tools/dach/',
    title: 'Dach-Planer',
    description: 'Solarmodule und Dachluken maßstabsgetreu auf dem Fahrzeugdach anordnen.',
    cta: 'Dach planen',
    icon: Sun,
    primary: false,
  },
  {
    href: '/tools/heizung/',
    title: 'Heizlast-Rechner',
    description: 'Wärmebedarf für Dämmung und Winterbetrieb abschätzen.',
    cta: 'Heizlast prüfen',
    icon: Thermometer,
    primary: false,
  },
] as const;

const QUICK_LINKS = [
  {
    href: '/guides/ausbau-fahrplan/',
    label: 'Reihenfolge der Gewerke (Fahrplan)',
  },
  {
    href: '/camper-elektrik/kabelquerschnitt/',
    label: 'Kabelquerschnitt richtig bestimmen',
  },
  {
    href: '/beispiele/',
    label: 'Schaltplan-Beispiele ansehen',
  },
  {
    href: '/guides/',
    label: 'Alle Guides & Leitfäden',
  },
  {
    href: '/ueber-12v-planer/',
    label: 'Über 12V-Planer & Methodik',
  },
] as const;

export default function KiAssistent() {
  const heading = PAGE?.h1 ?? 'Planungshilfe & Werkzeuge';

  return (
    <PageShell variant="article" mainClassName="container-page w-full px-5 py-10 md:py-16">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10">
        <header className="grid gap-6 border-b border-rule pb-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(15rem,0.75fr)] lg:items-end lg:gap-10">
          <div className="max-w-2xl">
            <p className="kicker">Planungshilfe</p>
            <h1 className="h1 mt-3">{heading}</h1>
            <p className="mt-4 text-base leading-relaxed text-ink-soft">
              Die Planung deines Camper-Ausbaus läuft direkt im Browser — ohne Konto und ohne Chat-Bot. Wähle
              das passende Werkzeug für deinen nächsten Schritt.
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 border-t border-rule pt-4 text-xs lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
            <div>
              <dt className="panel-title">Werkzeuge</dt>
              <dd className="mt-0.5 font-mono text-ink tabular-nums">{TOOLS.length} direkt im Browser</dd>
            </div>
            <div>
              <dt className="panel-title">Speicherung</dt>
              <dd className="mt-0.5 text-ink">Lokal, ohne Konto</dd>
            </div>
          </dl>
        </header>

        <SiteSection
          id="werkzeuge"
          kicker="Direktzugriff"
          title="Planungswerkzeuge"
          aside={<span className="panel-title tabular-nums">{TOOLS.length} Werkzeuge</span>}
          bodyClassName="mt-0"
        >
          <ul className="border-b border-rule">
            {TOOLS.map((tool) => {
              const Icon = tool.icon;
              return (
                <li
                  key={tool.href}
                  className="flex flex-col gap-4 border-t border-rule py-5 first:border-t-0 sm:flex-row sm:items-center sm:justify-between sm:gap-8"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0 text-oxide" aria-hidden="true" />
                      <h3 className="text-lg font-semibold text-ink">{tool.title}</h3>
                    </div>
                    <p className="prose-measure mt-1.5 text-sm leading-relaxed text-ink-soft">
                      {tool.description}
                    </p>
                  </div>
                  <div className="shrink-0">
                    {tool.primary ? (
                      <Link
                        href={tool.href}
                        className={cn(buttonVariants({ variant: 'default' }), 'min-h-11 gap-2 px-4')}
                      >
                        <span>{tool.cta}</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    ) : (
                      <Link
                        href={tool.href}
                        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink transition-colors hover:text-oxide"
                      >
                        <span>{tool.cta}</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </SiteSection>

        <section
          aria-labelledby="einstiegsfragen-titel"
          className="grid gap-4 border-t border-rule pt-6 lg:grid-cols-[minmax(0,0.34fr)_minmax(0,0.66fr)] lg:items-start lg:gap-10"
        >
          <h2 id="einstiegsfragen-titel" className="panel-title lg:pt-2.5">
            Häufige Einstiegsfragen
          </h2>
          <div className="grid gap-x-8 border-t border-rule sm:grid-cols-2 lg:border-t-0">
            {QUICK_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="group inline-flex min-h-11 items-center justify-between gap-2 border-b border-rule py-2.5 text-sm font-medium text-ink transition-colors hover:text-oxide"
              >
                <span>{item.label}</span>
                <ArrowRight
                  className="h-3.5 w-3.5 shrink-0 text-copper transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            ))}
            <a
              href={`${SITE_BASE_PATH}/llms.txt`}
              className="group inline-flex min-h-11 items-center justify-between gap-2 border-b border-rule py-2.5 text-sm font-medium text-ink transition-colors hover:text-oxide"
            >
              <span>Maschinenlesbare Übersicht (llms.txt)</span>
              <ArrowRight
                className="h-3.5 w-3.5 shrink-0 text-copper transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </a>
          </div>
        </section>
      </div>
    </PageShell>
  );
}
