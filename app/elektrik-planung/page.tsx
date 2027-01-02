import type { Metadata } from 'next';
import Link from 'next/link';

import { FaqAkkordeon } from '@/components/elektrik/FaqAkkordeon';
import { KabelquerschnittRechner } from '@/components/elektrik/KabelquerschnittRechner';
import {
  APPLICATION_FEATURES,
  DOD_LABEL,
  ELEKTRIK_FAQ,
  NORMEN,
  PAGE_H1,
  PAGE_LEAD,
} from '@/components/elektrik/electricContent';
import { buildElektrikPlanungJsonLd, serializeJsonLd } from '@/components/elektrik/structuredData';
import { buttonVariants } from '@/components/ui/button';
import { metadataForPage } from '@/app/seoMetadata';
import { PageShell } from '@/components/brand/PageShell';
import { breadcrumbsFor } from '@/components/seo/breadcrumbsFor';
import { ContentRevisionStamp } from '@/components/seo/ContentRevisionStamp';
import { PinPreviewSection } from '@/components/seo/PinPreviewSection';
import { ResponsiveTableFrame } from '@/components/seo/ResponsiveTableFrame';
import { formatCrossSectionRange } from '@/lib/ampacityFormat';
import {
  FUSE_MAX_UNPROTECTED_LENGTH_M,
  FUSE_MAP,
  VDE_AMPACITY,
  VDE_SIZES,
  designAmpacity,
} from '@/lib/electrical';
import { COPPER_CONDUCTIVITY_70C_MS_PER_MM2, COPPER_OPERATING_TEMPERATURE_C } from '@/lib/materials';
import { pageByPath } from '@/lib/seo/inventory';
import { pinCardsForPath } from '@/lib/seo/pinCards';
import { cn } from '@/lib/utils';
import { VDE_BATTERY_DOD } from '@/lib/vde-standards';

/**
 * Seite „Elektrik-Planung".
 *
 * Zwei Aufgaben auf einer Adresse, in dieser Reihenfolge: zuerst die
 * Einzelfrage („welche Leitung, welche Sicherung?"), die als Rechner direkt
 * beantwortet wird, darunter die Herleitung und die Normgrenzen. Die
 * redaktionellen Abschnitte erklären die Rechenwege hinter dem Rechner — sie
 * sind Teil der Seite und keine Zierde: Ohne sie stünde der Rechner ohne
 * nachvollziehbare Herleitung da.
 *
 * Die zeichnende Anwendung für die gesamte Anlage liegt seit dem Umzug auf
 * `/planer/` (eigene Route, volles Browserfenster); diese Seite verweist im
 * Abschnitt `#planer` dorthin und bleibt selbst ein lesbares Dokument.
 *
 * Abschnittsführung: `main` → `section` mit eigener Überschrift und
 * `article` für die in sich abgeschlossenen Beiträge; Unterthemen sind `h3`.
 * `aria-labelledby` bindet jeden Abschnitt an seine Überschrift.
 */

export const metadata: Metadata = metadataForPage('/elektrik-planung/');

const ELEKTRIK_PAGE = pageByPath('/elektrik-planung/');
if (!ELEKTRIK_PAGE) throw new Error('Route "/elektrik-planung/" fehlt im SEO-Inventar.');
const ELEKTRIK_CRUMBS = breadcrumbsFor(ELEKTRIK_PAGE);

export default function ElektrikPlanung() {
  const jsonLd = buildElektrikPlanungJsonLd();
  const pinCards = pinCardsForPath('/elektrik-planung/');

  return (
    <PageShell variant="article" breadcrumbs={ELEKTRIK_CRUMBS} mainClassName="container-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <div className="space-y-16">
        <section
          aria-labelledby="seite-titel"
          className="grid gap-6 border-b border-rule pb-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(18rem,0.8fr)] lg:items-start lg:gap-10"
        >
          <div>
            <p className="kicker">Elektroplanung</p>
            <h1 id="seite-titel" className="h1 mt-3">
              {PAGE_H1}
            </h1>
            <p className="mt-4 max-w-3xl text-md leading-relaxed text-ink-soft">{PAGE_LEAD}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="#rechner" className={buttonVariants({ size: 'lg' })}>
                Zum Rechner
              </Link>
              <Link href="/planer/" className={buttonVariants({ size: 'lg', variant: 'outline' })}>
                Schaltplan zeichnen
              </Link>
            </div>
          </div>
          <ul className="divide-y divide-rule border-t border-rule text-sm leading-relaxed text-ink-soft lg:border-t-0 lg:border-l lg:pl-6">
            {APPLICATION_FEATURES.map((feature) => (
              <li key={feature} className="py-2 first:pt-0 lg:first:pt-0">
                {feature}
              </li>
            ))}
          </ul>
        </section>

        <section id="rechner" aria-labelledby="rechner-titel" className="scroll-mt-20">
          <h2 id="rechner-titel" className="h2 border-b border-rule pb-3">
            Kabelquerschnitt und Absicherung berechnen
          </h2>
          <p className="mt-2 max-w-3xl text-md text-ink-soft">
            Der Rechner dimensioniert eine 12-V-Leitung nach Spannungsfall und Strombelastbarkeit und nennt
            die Sicherung, die am Batteriepol sitzt. Das Ergebnis ist immer eine Normgröße aus der Reihe{' '}
            {formatCrossSectionRange()}.
          </p>
          <div className="mt-6">
            <KabelquerschnittRechner />
          </div>
          <p className="mt-3 text-base text-ink-soft">
            Gerechnet wird mit 3 % zulässigem Spannungsfall, κ ≈{' '}
            {COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2).replace('.', ',')} m/(Ω·mm²) für Kupfer bei{' '}
            {COPPER_OPERATING_TEMPERATURE_C} °C Betriebstemperatur und einem Derating von 0,7 auf die
            Tabellenwerte der DIN VDE 0298-4. Herleitung und Grenzwerte stehen im Abschnitt{' '}
            <Link href="#grundlagen" className="underline hover:text-ink">
              physikalische Grundlagen
            </Link>
            .
          </p>
        </section>

        <section id="grundlagen" aria-labelledby="grundlagen-titel" className="scroll-mt-20">
          <h2 id="grundlagen-titel" className="h2 border-b border-rule pb-3">
            Physikalische Grundlagen
          </h2>

          <article aria-labelledby="formel-titel" className="mt-6 max-w-3xl">
            <h3 id="formel-titel" className="text-lg font-semibold text-ink">
              Leitungsquerschnitt über den Spannungsfall
            </h3>
            <p className="mt-2 text-md leading-relaxed text-ink-soft">
              Jede Leitung hat einen Widerstand. Bei Hin- und Rückleitung fällt über beiden Leitern Spannung
              ab — das ist der Spannungsfall ΔU. Der Widerstand sinkt mit größerem Querschnitt, deshalb ergibt
              sich der kleinste zulässige Querschnitt, indem die Formel nach A aufgelöst wird:
            </p>
            <figure className="mt-4 border border-rule bg-bone px-5 py-4">
              <p className="font-mono text-md text-ink">A = (2 · L · I) / (κ · ΔU)</p>
              <figcaption className="mt-2 text-base text-ink-soft">
                Kleinster Leitungsquerschnitt, damit bei Strom I über die Länge L höchstens ΔU abfällt.
              </figcaption>
            </figure>
            <dl className="mt-4 grid gap-x-8 gap-y-2 text-md md:grid-cols-2">
              <div className="border-t border-rule pt-2">
                <dt className="font-mono text-ink">A</dt>
                <dd className="text-ink-soft">Leitungsquerschnitt in mm²</dd>
              </div>
              <div className="border-t border-rule pt-2">
                <dt className="font-mono text-ink">L</dt>
                <dd className="text-ink-soft">
                  einfache Leitungslänge in Metern (der Faktor 2 steht für Hin- und Rückleitung)
                </dd>
              </div>
              <div className="border-t border-rule pt-2">
                <dt className="font-mono text-ink">I</dt>
                <dd className="text-ink-soft">Betriebsstrom in Ampere</dd>
              </div>
              <div className="border-t border-rule pt-2">
                <dt className="font-mono text-ink">κ</dt>
                <dd className="text-ink-soft">
                  Leitfähigkeit des Leiters, für Kupfer ca.{' '}
                  {COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2).replace('.', ',')} m/(Ω·mm²) bei{' '}
                  {COPPER_OPERATING_TEMPERATURE_C} °C
                </dd>
              </div>
              <div className="border-t border-rule pt-2 md:col-span-2">
                <dt className="font-mono text-ink">ΔU</dt>
                <dd className="text-ink-soft">zulässiger Spannungsfall in Volt</dd>
              </div>
            </dl>
            <p className="mt-4 text-md leading-relaxed text-ink-soft">
              Für das 12-V-Bordnetz rechnet der Planer mit 3 % von 12 V, also 0,36 V. Für empfindliche
              Verbraucher — Kompressor-Kühlschrank, Funkgerät, Laderegler — ist die 2-%-Grenze die bessere
              Zielmarke; sie liegt bei 0,24 V und wird in Tabellenwerken häufig auf 0,25 V gerundet. Der
              Unterschied ist erheblich: 10 A über 5 m ergeben mit 3 % einen Querschnitt von 5,82 mm²
              (gewählt: 6 mm²), mit 2 % von 8,72 mm² (gewählt: 10 mm²).
            </p>
            <p className="mt-3 text-md leading-relaxed text-ink-soft">
              Zur Leitfähigkeit: Bei 20 °C Kaltleiter-Temperatur liegt Kupfer bei κ = 58 m/(Ω·mm²) bzw. ρ =
              0,0175 Ω·mm²/m. Unter Last erwärmt sich die Leitung; bei der konservativen
              PVC-Grenzleitertemperatur von 70 °C steigt der Widerstand um knapp 20 % auf ρ ≈ 0,02094 Ω·mm²/m
              (κ ≈ 47,76 m/(Ω·mm²)). Der Planer rechnet alle Spannungsfälle einheitlich auf dieser 70-°C-Basis
              — damit liegen die Empfehlungen auf der sicheren Seite.
            </p>
          </article>

          <article aria-labelledby="belastbarkeit-titel" className="mt-10 max-w-3xl">
            <h3 id="belastbarkeit-titel" className="text-lg font-semibold text-ink">
              Strombelastbarkeit der Normquerschnitte
            </h3>
            <p className="mt-2 text-md leading-relaxed text-ink-soft">
              Der Spannungsfall bestimmt nur, wie viel Spannung am Verbraucher ankommt. Zusätzlich muss der
              Leiter den Strom thermisch tragen. Die Tabelle nennt die Werte des Modells für Kupfer,
              Verlegeart B2, 30 °C und zwei belastete Adern — ohne Häufung mehrerer Leitungen.
            </p>
            <ResponsiveTableFrame
              className="mt-4"
              role="region"
              ariaLabelledBy="belastbarkeit-titel"
              caption="Normquerschnitte nach DIN VDE 0298-4 (Verlegeart B2)"
            >
              <table className="w-full border-collapse text-md">
                <caption className="sr-only">
                  Strombelastbarkeit, Design-Belastbarkeit und größte Normsicherung je Querschnitt
                </caption>
                <thead>
                  <tr className="border-b border-rule-strong text-left">
                    <th
                      scope="col"
                      className="sticky left-0 z-1 border-r border-rule bg-bone px-3 py-2 font-medium text-ink md:static md:border-r-0"
                    >
                      Querschnitt
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium text-ink">
                      Belastbarkeit (Tabelle)
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium text-ink">
                      Design-Belastbarkeit (0,7 ×)
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium text-ink">
                      Größte Sicherung
                    </th>
                  </tr>
                </thead>
                <tbody className="text-ink-soft">
                  {VDE_SIZES.map((size) => (
                    <tr key={size} className="border-b border-rule last:border-b-0">
                      <th
                        scope="row"
                        className="sticky left-0 z-1 border-r border-rule bg-bone px-3 py-2 text-left font-mono font-normal whitespace-nowrap text-ink tabular-nums md:static md:border-r-0"
                      >
                        {size.toFixed(1).replace('.', ',')} mm²
                      </th>
                      <td className="px-3 py-2 font-mono whitespace-nowrap tabular-nums">
                        {VDE_AMPACITY[size] ?? '—'} A
                      </td>
                      <td className="px-3 py-2 font-mono whitespace-nowrap tabular-nums">
                        {designAmpacity(size).toFixed(1).replace('.', ',')} A
                      </td>
                      <td className="px-3 py-2 font-mono whitespace-nowrap tabular-nums">
                        {FUSE_MAP[size] ?? '—'} A
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTableFrame>
            <p className="mt-3 text-base text-ink-soft">
              Die Design-Belastbarkeit ist der Tabellenwert mit dem Derating 0,7; sie deckt
              Umgebungstemperaturen über 30 °C und Bündelung pauschal ab. Die letzte Spalte ist die größte
              Sicherung, die den Leiter nach diesem Modell noch schützt — nicht die Sicherung, die zu einem
              Verbraucher passt.
            </p>
          </article>

          <article aria-labelledby="kapazitaet-titel" className="mt-10 max-w-3xl">
            <h3 id="kapazitaet-titel" className="text-lg font-semibold text-ink">
              Nutzbare Batteriekapazität
            </h3>
            <p className="mt-2 text-md leading-relaxed text-ink-soft">
              Die Nennkapazität einer Batterie ist nicht die Kapazität, die du entnehmen kannst. Nutzbar ist
              nur der Anteil bis zur zulässigen Entladetiefe (Depth of Discharge, DoD):
            </p>
            <figure className="mt-4 border border-rule bg-bone px-5 py-4">
              <p className="font-mono text-md text-ink">C_nutz = C_nenn · DoD</p>
              <figcaption className="mt-2 text-base text-ink-soft">
                Nutzbare Kapazität als Produkt aus Nennkapazität und Entladetiefe.
              </figcaption>
            </figure>
            <dl className="mt-4 grid gap-x-8 gap-y-2 text-md md:grid-cols-2">
              {Object.entries(VDE_BATTERY_DOD).map(([chemie, dod]) => (
                <div
                  key={chemie}
                  className="flex items-baseline justify-between gap-4 border-t border-rule pt-2"
                >
                  <dt className="text-ink">{DOD_LABEL[chemie] ?? chemie}</dt>
                  <dd className="font-mono text-ink-soft tabular-nums">{Math.round(dod * 100)} %</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-md leading-relaxed text-ink-soft">
              Beispiel: Eine 100-Ah-LiFePO4-Batterie liefert 90 Ah, eine 100-Ah-AGM-Batterie dagegen nur 50
              Ah. Bei hohen Entladeströmen kommt der Peukert-Effekt hinzu — die entnehmbare Kapazität sinkt
              weiter, weil der Innenwiderstand mit dem Strom steigt. Der Planer rechnet ihn für die
              Batteriebilanz mit.
            </p>
          </article>
        </section>

        <section id="absicherung" aria-labelledby="absicherung-titel" className="scroll-mt-20">
          <h2 id="absicherung-titel" className="h2 border-b border-rule pb-3">
            Absicherung und Normen
          </h2>

          <article aria-labelledby="sicherung-titel" className="mt-6 max-w-3xl">
            <h3 id="sicherung-titel" className="text-lg font-semibold text-ink">
              Die Sicherung sitzt am Batteriepol — und schützt die Leitung
            </h3>
            <p className="mt-2 text-md leading-relaxed text-ink-soft">
              Ein Kurzschluss in einer ungeschützten Leitung wird zur Heizung: Der Strom einer 100-Ah-LiFePO4
              ist hoch genug, um eine 2,5-mm²-Leitung in Sekunden in Brand zu setzen. Deshalb sitzt das
              Schutzorgan unmittelbar am Pluspol der Batterie, bevor die erste Leitung ungeschützt geführt
              wird. Der Planer prüft dafür {FUSE_MAX_UNPROTECTED_LENGTH_M * 100} cm ab der Quelle — eine
              planerinterne Planungsvorgabe. ISO 13297:2020 Clause 12.1 (175 mm, Small Craft; Amd 1:2022);
              historisch ISO 10133:2000 §8.1 (200 mm, zurückgezogen); 0,2 m ist eine planerinterne
              Planungsvorgabe. Die Anwendbarkeit auf Camper ist nicht nachgewiesen. DIN VDE 0100-721 verlangt
              den Überstromschutz ebenfalls nahe der Batterie, nennt aber keine Länge.
            </p>
            <p className="mt-3 text-md leading-relaxed text-ink-soft">
              Bemessen wird die Sicherung nicht nach dem Gerät, sondern nach dem Kabel. Maßgeblich ist die
              Kette I<sub>B</sub> ≤ I<sub>n</sub> ≤ I<sub>z</sub>: Der Betriebsstrom I<sub>B</sub> darf die
              Nennstromstärke der Sicherung I<sub>n</sub> nicht überschreiten, und die Sicherung darf die
              Belastbarkeit des Leiters I<sub>z</sub> nicht überschreiten. Ein zu dünnes Kabel ist daher kein
              „Puffer", sondern bestimmt die Obergrenze der Sicherung — dickere Leitung ist der günstigere Weg
              zu einer größeren Sicherung als eine Sicherung, die im Kurzschlussfall nicht mehr schützt.
            </p>
            <p className="mt-3 text-md leading-relaxed text-ink-soft">
              Schritt für Schritt mit Tabelle:{' '}
              <Link className="underline underline-offset-2" href="/camper-elektrik/sicherungen/">
                Sicherung berechnen (12 V)
              </Link>
              , vom Betriebsstrom über die Leitungsgrenze bis zur Bauform.
            </p>
            <div className="warn-card warn-card-info mt-4">
              <p className="text-md">
                Die 230-V-Seite des Fahrzeugs ist ein eigener Fall: Für Landstromanschlüsse gilt die Prüfung
                nach DIN VDE 0100-721 durch eine Elektrofachkraft. Der Planer hilft beim Aufbau, er ersetzt
                keine Abnahme.
              </p>
            </div>
          </article>

          <article aria-labelledby="normen-titel" className="mt-10 max-w-3xl">
            <h3 id="normen-titel" className="text-lg font-semibold text-ink">
              Normen, auf die sich das Modell bezieht
            </h3>
            <dl className="mt-4 space-y-2 text-md">
              {NORMEN.map((entry) => (
                <div key={entry.norm} className="border-t border-rule pt-2">
                  <dt className="font-mono text-ink">{entry.norm}</dt>
                  <dd className="text-ink-soft">{entry.bereich}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-md leading-relaxed text-ink-soft">
              Die Tabellen des Planers folgen DIN VDE 0298-4, Verlegeart B2. Leitungen im Fahrzeug werden
              überwiegend nach ISO 6722 (FLRY) ausgeführt — dieser Nachweis wird hier nicht getrennt geführt;
              die Werte der verwendeten Spalte liegen damit auf der konservativen Seite. Normaussagen dieses
              Abschnitts sind Referenzen auf den Geltungsbereich der genannten Regelwerke, keine
              Rechtsprüfung.
            </p>
          </article>
        </section>

        <section aria-labelledby="wissen-vertiefen-titel" className="prose-measure">
          <h2 id="wissen-vertiefen-titel" className="h2 border-b border-rule pb-3">
            Auslegung und Grundlagen vertiefen
          </h2>
          <p className="mt-2 text-md text-ink-soft">
            Der Planer rechnet die Anlage als Ganzes. Wenn du einen einzelnen Zusammenhang nachschlagen
            möchtest, findest du hier die Herleitung und Grenzen des jeweiligen Modells.
          </p>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            <li>
              <Link href="/camper-elektrik/kabelquerschnitt/" className="font-medium text-ink underline">
                Kabelquerschnitt für 12 V bemessen
              </Link>
            </li>
            <li>
              <Link href="/camper-elektrik/spannungsabfall/" className="font-medium text-ink underline">
                Spannungsabfall einer Leitung verstehen
              </Link>
            </li>
            <li>
              <Link href="/camper-elektrik/sicherungen/" className="font-medium text-ink underline">
                Sicherungen passend zur Leitung auswählen
              </Link>
            </li>
            <li>
              <Link href="/camper-elektrik/batterie/" className="font-medium text-ink underline">
                Batterie, Verbrauch und Autarkie dimensionieren
              </Link>
            </li>
          </ul>
        </section>

        {/* Der Planer ist auf eine eigene Route umgezogen (`/planer/`) und
              füllt dort das ganze Browserfenster. Vorher stand er hier als
              `h-dvh`-Block zwischen Rechner, Normtext und Fragen: Die
              Kopfleiste der Website nahm ihm 48 px Fensterhöhe, und wer
              zeichnen wollte, musste erst an einem Artikel vorbei. Was bleibt,
              ist der Weg dorthin — als Abschnitt mit eigener Überschrift und
              derselben Zusage wie vorher, damit `#planer`-Verweise aus den
              Themenseiten weiterhin ein Ziel haben. */}
        <section id="planer" aria-labelledby="planer-titel" className="scroll-mt-20">
          <h2 id="planer-titel" className="h2 border-b border-rule pb-3">
            Schaltplan zeichnen und automatisch verdrahten
          </h2>
          <p className="mt-2 max-w-3xl text-md text-ink-soft">
            Der Planer nimmt dir die Rechnung auf der ganzen Anlage ab: Bauteile setzen, verbinden lassen —
            Querschnitt, Sicherung und Längen landen gleichzeitig in der Stückliste. Der Plan liegt lokal im
            Browser, du kannst ihn also unterbrechen und später weiterführen.
          </p>
          <div className="mt-5 max-w-3xl border-y border-rule bg-bone px-5 py-5 md:px-6">
            <p className="panel-title">12V-Planer</p>
            <p className="mt-2 text-md text-ink-soft">
              Die Zeichenfläche öffnet als eigene Seite im ganzen Browserfenster: Bauteilkatalog links,
              Schaltplan in der Mitte, Eigenschaften rechts — ohne Textspalte drumherum.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link href="/planer/" className={buttonVariants({ variant: 'default' })}>
                Planer im Vollbild öffnen
              </Link>
              <Link
                href="/planer/?template=ladebooster-solar"
                className={cn(
                  buttonVariants({ variant: 'outline' }),
                  'h-auto min-h-11 text-left whitespace-normal'
                )}
              >
                Beispiel: LiFePO4 mit Ladebooster und Solar öffnen
              </Link>
              <Link
                href="/planer/?template=wochenende"
                className={cn(
                  buttonVariants({ variant: 'outline' }),
                  'h-auto min-h-11 text-left whitespace-normal'
                )}
              >
                Beispiel: Wochenend-Camper ohne 230V öffnen
              </Link>
              <Link
                href="/camper-elektrik/schaltplan/"
                className={cn(
                  buttonVariants({ variant: 'outline' }),
                  'h-auto min-h-11 text-left whitespace-normal'
                )}
              >
                Aufbau eines Schaltplans lesen
              </Link>
            </div>
          </div>
        </section>

        <section id="faq" aria-labelledby="faq-titel" className="scroll-mt-20">
          <h2 id="faq-titel" className="h2 border-b border-rule pb-3">
            Häufige Fragen zur Wohnmobil-Elektrik
          </h2>
          <div className="mt-6 max-w-3xl">
            <FaqAkkordeon entries={ELEKTRIK_FAQ} />
          </div>
          <nav aria-label="Weiterführende Themen" className="mt-6">
            <ul className="flex flex-wrap gap-x-6 gap-y-2 text-md">
              <li>
                <Link href="/camper-elektrik/" className="underline hover:text-ink">
                  Camper-Elektrik im Überblick
                </Link>
              </li>
              <li>
                <Link href="/guides/camper-ausbauguide/" className="underline hover:text-ink">
                  Elektrik im Ausbau-Guide
                </Link>
              </li>
              <li>
                <Link href="/tools/heizung/" className="underline hover:text-ink">
                  Heizlast berechnen
                </Link>
              </li>
              <li>
                <Link href="/tools/dach/" className="underline hover:text-ink">
                  Dachfläche belegen
                </Link>
              </li>
            </ul>
          </nav>
        </section>

        <PinPreviewSection pins={pinCards} />

        <ContentRevisionStamp path="/elektrik-planung/" className="border-t border-rule pt-4" />
      </div>
    </PageShell>
  );
}
