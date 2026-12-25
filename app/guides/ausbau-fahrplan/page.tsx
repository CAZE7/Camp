import type { Metadata } from 'next';

import { metadataForPage } from '@/app/seoMetadata';
import Link from 'next/link';
import { PageShell } from '@/components/brand/PageShell';
import { ContentRevisionStamp } from '@/components/seo/ContentRevisionStamp';
import { PageStructuredData } from '@/components/seo/PageStructuredData';
import { breadcrumbsFor } from '@/components/seo/Breadcrumbs';
import { pageByPath } from '@/lib/seo/inventory';
import { siteUrl } from '@/lib/site';

export const metadata: Metadata = metadataForPage('/guides/ausbau-fahrplan/');

/** Hauptüberschrift und Brotkrumen kommen aus dem Inventar. */
const PAGE = pageByPath('/guides/ausbau-fahrplan/');

interface StepData {
  id: string;
  title: string;
  ziel: string;
  warumJetzt: string;
  werkzeugMaterial: string[];
  schrittFuerSchritt: string[];
  typischeFehler: string;
  kaufhilfe?: string;
  zusatzInfo?: string;
  comparison?: {
    title: string;
    items: {
      name: string;
      description: string;
    }[];
  };
}

const StepModule = ({ step }: { step: StepData }) => (
  <section id={step.id} className="scroll-mt-24 border-t border-rule py-12 first:border-t-0 first:pt-0">
    <h2 className="h2 mb-6 border-b border-rule pb-3">{step.title}</h2>

    <div className="mb-8 grid grid-cols-1 gap-8 md:grid-cols-2">
      <div>
        <h3 className="kicker mb-2 text-copper">Ziel</h3>
        <p className="leading-relaxed text-ink-soft">{step.ziel}</p>
      </div>
      <div>
        <h3 className="kicker mb-2 text-moss">Warum jetzt?</h3>
        <p className="leading-relaxed text-ink-soft">{step.warumJetzt}</p>
      </div>
    </div>

    <div className="mb-8">
      <h3 className="kicker mb-3 text-ink">Werkzeug & Material</h3>
      <ul className="list-disc space-y-1 pl-5 text-ink-soft">
        {step.werkzeugMaterial.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </div>

    <div className="mb-8">
      <h3 className="kicker mb-3 text-ink">Schritt für Schritt</h3>
      <ol className="list-decimal space-y-2 pl-5 text-ink-soft marker:font-medium marker:text-ink">
        {step.schrittFuerSchritt.map((item, index) => (
          <li key={index} className="pl-1">
            {item}
          </li>
        ))}
      </ol>
    </div>

    {step.zusatzInfo && (
      <div className="mb-8 border-l-2 border-copper bg-bone p-4">
        <h3 className="kicker mb-1 text-copper">Zusatzinfo</h3>
        <p className="text-sm leading-relaxed text-ink-soft">{step.zusatzInfo}</p>
      </div>
    )}

    {step.comparison && (
      <div className="mb-8">
        <h3 className="kicker mb-4 text-ink">{step.comparison.title}</h3>
        <div className="grid grid-cols-1 gap-px border border-rule bg-rule sm:grid-cols-2 lg:grid-cols-3">
          {step.comparison.items.map((item, index) => (
            <div key={index} className="bg-paper p-5">
              <h4 className="mb-2 font-display text-lg tracking-[-0.02em] text-ink">{item.name}</h4>
              <p className="text-sm leading-relaxed text-ink-soft">{item.description}</p>
            </div>
          ))}
        </div>
      </div>
    )}

    <div className="mb-8 rounded-r-lg border-l-2 border-signal bg-copper/10 p-5">
      <h3 className="mb-2 flex items-center text-sm font-medium text-signal">
        <svg className="mr-2 h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
          <path
            fillRule="evenodd"
            d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
            clipRule="evenodd"
          />
        </svg>
        Typische Fehler
      </h3>
      <p className="text-ink-soft">{step.typischeFehler}</p>
    </div>

    {step.kaufhilfe && (
      <div className="border border-rule bg-bone p-5">
        <h3 className="kicker mb-2 text-ink">Kaufhilfe</h3>
        <p className="text-sm text-ink-soft">{step.kaufhilfe}</p>
      </div>
    )}
  </section>
);

const stepsData: StepData[] = [
  {
    id: 'planung',
    title: '1. Planung',
    ziel: 'Einen detaillierten Grundriss und eine realistische Budgetkalkulation erstellen.',
    warumJetzt:
      'Fehler in der Planung sind später teuer und schwer zu korrigieren. Die Basis für jeden Ausbau.',
    werkzeugMaterial: ['Papier & Stift', 'Maßband', 'Klebeband (um den Grundriss im Transporter abzukleben)'],
    schrittFuerSchritt: [
      'Ausmessen des leeren Kastenwagens',
      'Erstellen eines Grundrisses',
      'Festlegen der wichtigsten Komponenten (Bett, Küche, Bad)',
      'Budgetplan aufstellen',
    ],
    typischeFehler:
      'Zu eng kalkuliert! Das Bett ist zu kurz oder wichtige Komponenten passen nicht nebeneinander.',
    kaufhilfe: 'Nutze eine 3D-Software oder Online-Planer für präzise Skizzen.',
  },
  {
    id: 'rostschutz',
    title: '2. Rostschutz & Hohlraumversiegelung',
    ziel: 'Das Blech vor zukünftigem Rost schützen, besonders an schwer zugänglichen Stellen.',
    warumJetzt: 'Später sind die Hohlräume von der Dämmung und Verkleidung verdeckt.',
    werkzeugMaterial: [
      'Rostumwandler',
      'Hohlraumversiegelung (z.B. Fluid Film)',
      'Schleifpapier',
      'Bremsenreiniger',
    ],
    schrittFuerSchritt: [
      'Komplette Reinigung des Innenraums',
      'Abschleifen von vorhandenem Rost',
      'Rostumwandler auftragen',
      'Hohlräume großzügig versiegeln',
    ],
    typischeFehler: 'Schlechte Vorreinigung, sodass die Versiegelung nicht richtig haftet.',
    kaufhilfe: 'Fluid Film oder Mike Sanders sind bewährte Produkte für den Camper-Ausbau.',
  },
  {
    id: 'fenster',
    title: '3. Fenster & Dachluken',
    ziel: 'Mehr Licht und Luft in den Camper bringen, ohne dass Feuchtigkeit eindringt.',
    warumJetzt: 'Metallspäne fallen an, die man vor der Dämmung leichter wegsaugen kann.',
    werkzeugMaterial: [
      'Stichsäge mit feinem Metallblatt',
      'Sikaflex/Dekaseal',
      'Rostschutzgrundierung',
      'Feile',
    ],
    schrittFuerSchritt: [
      'Position anzeichnen und abkleben',
      'Ausschnitt sägen (Schutzbrille tragen!)',
      'Schnittkante entgratet, gereinigt und mit Rostschutz behandelt werden',
      'Holzrahmen innen anfertigen',
      'Fenster/Dachluke lückenlos abdichten und einsetzen',
    ],
    typischeFehler:
      'Falsches Dichtmittel: Dekaseal 8936 bleibt dauerelastisch; Sikaflex 252 ist ein Kleber und für eine lösbare Fensterdichtung nicht gedacht.',
    zusatzInfo:
      'Beim Fenstereinbau muss die Schnittkante entgratet, gereinigt und mit Rostschutz behandelt werden. Die Dichtung muss lückenlos sitzen, damit weder Zugluft noch Feuchtigkeit eindringen.',
    comparison: {
      title: 'Vergleich: Fenster & Lüftung',
      items: [
        {
          name: 'Fenster',
          description:
            'Doppelt verglaste Camperfenster mit sauberer Rahmenmontage; Schnittkanten rostschützen und vollständig abdichten.',
        },
        {
          name: 'Lüftung',
          description:
            'Fenstergrößen und Positionen so planen, dass Durchzug möglich ist; über der Kochstelle ist eine Dachluke sinnvoll (häufige Größe: 40 × 40 cm).',
        },
      ],
    },
  },
  {
    id: 'elektrik',
    title: '4. Elektrik-Vorbereitung',
    ziel: 'Alle Kabel und Leerrohre an die richtigen Stellen im Camper legen.',
    warumJetzt: 'Vor der Dämmung und der Wandverkleidung; danach ist das unsichtbare Verlegen unmöglich.',
    werkzeugMaterial: ['Wellrohre', 'Kabelzange', 'Kabel in passenden Querschnitten', 'Kabelbinder'],
    schrittFuerSchritt: [
      'Verbraucher-Positionen festlegen (Licht, USB, Kühlschrank)',
      'Leerrohre verlegen',
      'Kabel einziehen',
      'Ausreichend Kabellänge als Reserve lassen',
    ],
    typischeFehler:
      'Zu dünne Kabelquerschnitte gewählt: Der Spannungsfall steigt, und eine unzureichend geschützte Leitung kann sich erwärmen. Querschnitt nach Strom und Länge dimensionieren und die Sicherung auf die Leitung abstimmen.',
    kaufhilfe:
      'Nutze den 12V-Planer, um Kabelquerschnitte und Komponenten für deine Verbraucher zu bestimmen.',
  },
  {
    id: 'daemmung',
    title: '5. Dämmung',
    ziel: 'Kondenswasser vermeiden und angenehme Temperaturen im Sommer sowie Winter schaffen.',
    warumJetzt: 'Nachdem Kabel und Leerrohre liegen, wird das Blech gedämmt.',
    werkzeugMaterial: [
      'Armaflex/Kautschuk',
      'Schere/Cutter',
      'Bremsenreiniger zum Entfetten',
      'Alubutyl (optional zur Schalldämmung)',
    ],
    schrittFuerSchritt: [
      'Blech entfetten',
      'Optional: Alubutyl gegen Dröhnen kleben',
      'Dämmung vollflächig aufkleben',
      'Stöße und Kanten abkleben',
    ],
    typischeFehler: 'Luftblasen unter der Dämmung, wo sich Kondenswasser sammeln und Rost bilden kann.',
    comparison: {
      title: 'Vergleich: Dämmstoffe',
      items: [
        {
          name: 'Armaflex/Kautschuk',
          description:
            'Standardempfehlung für Wände und Dach. Leicht zu verarbeiten und geschlossenzellig (nimmt keine Feuchtigkeit auf).',
        },
        {
          name: 'Mineralwolle',
          description:
            'Nur mit luftdicht ausgeführter Dampfbremse verwenden; sonst kann Feuchte im Aufbau kondensieren.',
        },
        {
          name: 'Schafwolle',
          description:
            'Naturmaterial, das Feuchtigkeit aufnehmen und wieder abgeben kann. Es braucht eine trockene Konstruktion und sorgfältige Verarbeitung.',
        },
      ],
    },
  },
  {
    id: 'boden',
    title: '6. Boden',
    ziel: 'Einen geraden, stabilen und isolierten Untergrund für Möbel schaffen.',
    warumJetzt: 'Die Basis für den restlichen Aufbau; Möbel müssen gerade stehen.',
    werkzeugMaterial: [
      'XPS/EPS Platten',
      'OSB oder Siebdruckplatten',
      'Bodenbelag (z.B. PVC)',
      'Holzleisten',
    ],
    schrittFuerSchritt: [
      'Lattengerüst auf das Bodenblech kleben',
      'Zwischenräume dämmen',
      'Bodenplatte zuschneiden und verschrauben',
      'Bodenbelag verlegen',
    ],
    typischeFehler:
      'Bodenplatte knarrt, weil die Unterkonstruktion nicht ordentlich verklebt/verschraubt ist.',
  },
  {
    id: 'wand-decke',
    title: '7. Wand- und Deckenverkleidung',
    ziel: 'Den Wohnraum optisch ansprechend und wohnlich gestalten.',
    warumJetzt: 'Der Rohbau ist abgeschlossen, jetzt wird es gemütlich.',
    werkzeugMaterial: ['Profilholz/Sperrholz', 'Akkuschrauber', 'Stichsäge', 'Holzlasur'],
    schrittFuerSchritt: [
      'Unterkonstruktion (Latten) anbringen',
      'Kabeldurchführungen markieren',
      'Holzpaneele zuschneiden und anschrauben/nageln',
      'Holz behandeln (Ölen/Lasieren)',
    ],
    typischeFehler:
      'Keine Dehnungsfugen gelassen! Holz arbeitet und kann sich wellen, wenn es zu eng verlegt wird.',
  },
  {
    id: 'moebelbau',
    title: '8. Möbelbau',
    ziel: 'Stauraum, Bett und Küche nach den eigenen Bedürfnissen bauen.',
    warumJetzt: 'Die Hülle ist fertig, jetzt kommt die Einrichtung.',
    werkzeugMaterial: ['Pappelsperrholz (leicht!)', 'Scharniere/Auszüge', 'Holzleim', 'Winkel'],
    schrittFuerSchritt: [
      'Gerüst aus Konstruktionsholz bauen',
      'Verkleidung mit leichtem Holz',
      'Türen und Schubladen einpassen',
      'Möbel fest mit der Karosserie (Unterkonstruktion) verschrauben',
    ],
    typischeFehler: 'Möbel aus schwerem MDF oder Spanplatten gebaut – das kostet viel Zuladung.',
    kaufhilfe: 'Pappelsperrholz (12–15 mm) ist der Standard im Camperbau, da es leicht ist.',
  },
  {
    id: 'kueche-kuehlschrank',
    title: '9. Küche & Kühlschrank',
    ziel: 'Lebensmittel kühlen und kochen können.',
    warumJetzt: 'Der letzte große Schritt, bevor es an die Details geht.',
    werkzeugMaterial: ['Wasserkanister', 'Spülbecken', 'Kühlschrank', 'Gaskocher/Induktion'],
    schrittFuerSchritt: [
      'Spülbecken in Arbeitsplatte einlassen',
      'Frisch- und Abwasserkanister anschließen',
      'Kühlschrank anschließen',
      'Kochfeld installieren',
    ],
    typischeFehler:
      'Kühlschrank ohne ausreichende Hinterlüftung eingebaut, was zu Hitzestau und hohem Stromverbrauch führt.',
    comparison: {
      title: 'Vergleich: Kühlschrank-Systeme',
      items: [
        {
          name: 'Kompressor',
          description:
            'Beste Allround-Lösung für starke Kühlung ohne Karosserie-Lüftungsöffnungen. Benötigt meist 12 V Strom.',
        },
        {
          name: 'Absorber',
          description:
            'Gute Budget-/Gas-Lösung mit 230 V, 12 V und Gasbetrieb. Kühlt aber bei hohen Außentemperaturen schlechter.',
        },
      ],
    },
  },
];

export default function AusbauFahrplanPage() {
  if (!PAGE) throw new Error('SEO-Inventar: /guides/ausbau-fahrplan/ fehlt.');
  const crumbs = breadcrumbsFor(PAGE);
  const howToSteps = stepsData.map((step) => ({
    name: step.title,
    text: `${step.ziel} ${step.schrittFuerSchritt.join('; ')}.`,
    url: `${siteUrl('/guides/ausbau-fahrplan/')}#${step.id}`,
  }));

  return (
    // Dieselbe Basis wie alle Inhaltsseiten (PageShell): Kopf, Brotkrumen,
    // Fuß aus einem Stück. Vorher baute die Seite ihr Gerüst selbst und
    // trug damit einen eigenen Fuß und eine eigene Breite.
    <PageShell variant="article" breadcrumbs={crumbs} mainClassName="flex flex-col">
      <PageStructuredData path="/guides/ausbau-fahrplan/" breadcrumbItems={crumbs} howToSteps={howToSteps} />
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-5 py-8 md:flex-row md:gap-10 md:px-5 md:py-10">
        <aside
          className="w-full flex-shrink-0 border-b border-rule md:w-56 md:border-r md:border-b-0"
          aria-label="Kapitel"
        >
          {/* 48 px = Höhe des klebenden Website-Kopfs. Mit `top-0` verschwand
              die Überschrift „Inhalt“ beim Scrollen hinter dem Kopf
              (Designkonzept 2026-10, Befund Ausbau-Fahrplan). */}
          <div className="sticky top-12 md:pt-1 md:pr-5">
            <h2 className="text-sm font-medium">Inhalt</h2>
            <nav className="mt-3 space-y-1" aria-label="Sprungmarken">
              {stepsData.map((step) => (
                <a
                  key={step.id}
                  href={`#${step.id}`}
                  className="flex min-h-11 items-center py-1 text-sm text-ink-soft hover:text-ink"
                >
                  {step.title}
                </a>
              ))}
            </nav>
            <Link href="/guides/" className="mt-6 inline-flex min-h-11 items-center text-sm text-copper">
              Alle Guides
            </Link>
            <Link href="/guides/holzausbau/" className="mt-2 flex min-h-11 items-center text-sm text-copper">
              Holzausbau →
            </Link>
            <Link href="/planer/" className="mt-2 flex min-h-11 items-center text-sm text-copper">
              Schaltplan zeichnen →
            </Link>
          </div>
        </aside>

        <div className="min-w-0 flex-1 md:pl-5">
          <header className="border-b border-rule pb-6">
            <p className="kicker">LEITFADEN // REIHENFOLGE</p>
            <h1 className="h1 mt-4">{PAGE.h1}</h1>
            <p className="prose-measure mt-5 text-base leading-relaxed text-ink-soft md:text-lg">
              Planung, Rostschutz, Fenster, Kabel, Dämmung, Boden, Wände, Möbel, Küche.
            </p>
          </header>
          <div className="mt-8">
            {stepsData.map((step) => (
              <StepModule key={step.id} step={step} />
            ))}
          </div>
          <ContentRevisionStamp path="/guides/ausbau-fahrplan/" className="mt-8 border-t border-rule pt-4" />
        </div>
      </div>
    </PageShell>
  );
}
