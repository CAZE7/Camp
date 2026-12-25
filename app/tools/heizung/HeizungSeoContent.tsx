import Link from 'next/link';

import { FaqAkkordeon } from '@/components/elektrik/FaqAkkordeon';
import { ContentRevisionStamp } from '@/components/seo/ContentRevisionStamp';
import { HEATER_CATALOG } from '@/lib/heaterCatalog';
import { HEIZLAST_CONSTANTS } from '@/lib/heizlast';

import { HEIZUNG_FAQ } from './heizungSeoTexte';

function formatDe(value: number, digits: number): string {
  return value.toFixed(digits).replace('.', ',');
}

const THERMO_CONSTANT_ROWS = [
  {
    symbol: 'U_Fenster',
    value: `${formatDe(HEIZLAST_CONSTANTS.U_FENSTER, 1)} W/(m²·K)`,
    meaning: 'Wärmedurchgangskoeffizient der Glasflächen (Einfachverglasung im Kastenwagen-Ausbau).',
  },
  {
    symbol: 'U_blank',
    value: `${formatDe(HEIZLAST_CONSTANTS.U_BLANK, 2)} W/(m²·K)`,
    meaning: 'Wärmedurchgangskoeffizient ungedämmter Blech- und GFK-Flächen (Holme, Rahmen).',
  },
  {
    symbol: 'λ_Armaflex',
    value: `${formatDe(HEIZLAST_CONSTANTS.K_ARMAFLEX, 3)} W/(m·K)`,
    meaning: 'Wärmeleitfähigkeit geschlossenzelliger Kautschukdämmung (z. B. Armaflex XG).',
  },
  {
    symbol: 'R_si + R_se',
    value: `${formatDe(HEIZLAST_CONSTANTS.R_OBERFLAECHEN, 2)} m²·K/W`,
    meaning: 'Summe der Wärmeübergangswiderstände an Innen- und Außenfläche.',
  },
  {
    symbol: 'c_Luft',
    value: `${formatDe(HEIZLAST_CONSTANTS.LUFTWAERME_KAPAZIT, 2)} Wh/(m³·h·K)`,
    meaning: 'Volumetrische Wärmekapazität der Raumluft für den Lüftungswärmeverlust.',
  },
  {
    symbol: 'n_Basis / n_Fenster',
    value: `${formatDe(HEIZLAST_CONSTANTS.LUFTWECHSEL_BASIS, 1)} /h + ${formatDe(HEIZLAST_CONSTANTS.LUFTWECHSEL_PRO_FENSTER, 1)} /h je m² (max. +${formatDe(HEIZLAST_CONSTANTS.LUFTWECHSEL_ZUSATZ_MAX, 1)} /h)`,
    meaning: 'Grundluftwechsel zuzüglich fensterabhängigem Infiltrationszuschlag.',
  },
  {
    symbol: 'Aufheizzuschlag',
    value: `× ${formatDe(HEIZLAST_CONSTANTS.AUFHEIZZUSCHLAG, 1)} (+30 %)`,
    meaning: 'Optionaler Leistungsfaktor für schnelles Aufheizen eines ausgekühlten Fahrzeugs.',
  },
  {
    symbol: 'T_Referenz',
    value: `${HEIZLAST_CONSTANTS.REFERENZ_AUSSENTEMPERATUR_C} °C`,
    meaning: 'Referenz-Außentemperatur zur Prüfung gegen die minimale Modulationsgrenze (Takten).',
  },
] as const;

/**
 * Statische, serverseitig gerenderte Fachdokumentation unterhalb des
 * interaktiven Heizlast-Rechners auf `/tools/heizung/`.
 *
 * Alle thermodynamischen Konstanten stammen aus `lib/heizlast.ts`, alle sechs
 * Heizgeräte aus `lib/heaterCatalog.ts`, die FAQ aus
 * `app/tools/heizung/heizungSeoTexte.ts` (identisch zum `FAQPage`-JSON-LD).
 */
export function HeizungSeoContent() {
  return (
    <div className="border-t border-rule bg-paper text-ink">
      <div className="mx-auto w-full max-w-5xl space-y-12 px-5 py-12">
        <section aria-labelledby="heizung-methodik-titel">
          <h2 id="heizung-methodik-titel" className="h2 border-b border-rule pb-3">
            Thermodynamische Berechnungsgrundlage und Modellannahmen
          </h2>
          <div className="prose-measure mt-4 space-y-3 text-md leading-relaxed text-ink-soft">
            <p>
              Der Rechner ermittelt die Heizlast eines Camper-Ausbaus aus zwei physikalischen Anteilen: dem
              Transmissionswärmeverlust über die Fahrzeughülle (Wände, Dach, Boden und Glasflächen) und dem
              Lüftungswärmeverlust durch Luftaustausch. Aus den Innenmaßen des gewählten Fahrzeugs (Länge,
              Breite, Höhe) entstehen Hüllfläche A und Raumvolumen V.
            </p>
            <p>
              Die nicht verglaste Hüllfläche wird entsprechend dem Abdeckungsgrad in gedämmte Fläche (U-Wert
              aus Oberflächenwiderstand R = {formatDe(HEIZLAST_CONSTANTS.R_OBERFLAECHEN, 2)} m²·K/W plus
              Dämmschicht d / λ mit λ = {formatDe(HEIZLAST_CONSTANTS.K_ARMAFLEX, 3)} W/(m·K)) und ungedämmte
              Blechfläche (U = {formatDe(HEIZLAST_CONSTANTS.U_BLANK, 2)} W/(m²·K)) aufgeteilt; Fenster gehen
              pauschal mit U = {formatDe(HEIZLAST_CONSTANTS.U_FENSTER, 1)} W/(m²·K) ein. Die Gesamtheizlast
              folgt der Beziehung{' '}
              <span className="font-mono text-ink">Q_total = (Q_trans + Q_luft) · Zuschlag</span> mit{' '}
              <span className="font-mono text-ink">Q_trans = (Σ U_i · A_i) · ΔT</span> und{' '}
              <span className="font-mono text-ink">
                Q_luft = {formatDe(HEIZLAST_CONSTANTS.LUFTWAERME_KAPAZIT, 2)} · V · n · ΔT
              </span>
              .
            </p>
            <p>
              Zusätzlich prüft das Modell die Referenzlast bei{' '}
              {HEIZLAST_CONSTANTS.REFERENZ_AUSSENTEMPERATUR_C} °C gegen die minimale Modulationsleistung des
              gewählten Geräts, um überdimensionierte Heizungen mit häufigem Takten frühzeitig zu erkennen.
              Vertiefende Praxiswerte zu Dämmung und Verbrauch stehen im{' '}
              <Link href="/heizung-daemmung/" className="font-medium text-ink underline underline-offset-2">
                Ratgeber Heizung &amp; Dämmung
              </Link>{' '}
              sowie im Beitrag zur{' '}
              <Link
                href="/heizung-daemmung/diesel-standheizung/"
                className="font-medium text-ink underline underline-offset-2"
              >
                Diesel-Standheizung im Camper
              </Link>
              .
            </p>
          </div>

          <figure className="mt-6 max-w-4xl">
            <figcaption className="caption-xs mb-2 text-ink-soft">
              Verwendete thermodynamische Konstanten des Berechnungsmodells (`lib/heizlast.ts`).
            </figcaption>
            <div
              role="group"
              aria-label="Tabelle: Thermodynamische Modellkonstanten"
              tabIndex={0}
              className="overflow-x-auto border border-rule bg-bone focus-visible:ring-2 focus-visible:ring-oxide focus-visible:outline-none focus-visible:ring-inset"
            >
              <table className="w-full text-base">
                <thead>
                  <tr className="border-b border-rule">
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Größe
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Wert im Modell
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Bedeutung
                    </th>
                  </tr>
                </thead>
                <tbody className="text-ink-soft">
                  {THERMO_CONSTANT_ROWS.map((row) => (
                    <tr key={row.symbol} className="border-b border-rule last:border-b-0">
                      <td className="px-3 py-2 font-mono text-ink">{row.symbol}</td>
                      <td className="px-3 py-2 font-mono">{row.value}</td>
                      <td className="px-3 py-2">{row.meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </figure>
        </section>

        <section aria-labelledby="heizung-katalog-titel">
          <h2 id="heizung-katalog-titel" className="h2 border-b border-rule pb-3">
            Heizgeräte-Vergleich: Leistungsbereiche aller sechs Katalogmodelle
          </h2>
          <p className="prose-measure mt-3 text-md leading-relaxed text-ink-soft">
            Für die automatische Empfehlung vergleicht der Rechner deine berechnete Heizlast und die
            Referenzlast bei {HEIZLAST_CONSTANTS.REFERENZ_AUSSENTEMPERATUR_C} °C mit den Modulationsbereichen
            aller sechs hinterlegten Standheizungen (Diesel und Gas).
          </p>
          <figure className="mt-4">
            <figcaption className="caption-xs mb-2 text-ink-soft">
              Vollständiger Heizgeräte-Katalog mit minimaler und maximaler Heizleistung in Watt.
            </figcaption>
            <div
              role="group"
              aria-label="Tabelle: Heizgeräte-Katalog"
              tabIndex={0}
              className="overflow-x-auto border border-rule bg-bone focus-visible:ring-2 focus-visible:ring-oxide focus-visible:outline-none focus-visible:ring-inset"
            >
              <table className="w-full text-base">
                <thead>
                  <tr className="border-b border-rule">
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Modell
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Energieträger
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Min. Leistung
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Max. Leistung
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Einsatzbereich
                    </th>
                  </tr>
                </thead>
                <tbody className="text-ink-soft">
                  {HEATER_CATALOG.map((heater) => (
                    <tr key={heater.id} className="border-b border-rule last:border-b-0">
                      <td className="px-3 py-2 font-medium text-ink">{heater.name}</td>
                      <td className="px-3 py-2">{heater.type}</td>
                      <td className="px-3 py-2 font-mono">{heater.minPower} W</td>
                      <td className="px-3 py-2 font-mono">{heater.maxPower} W</td>
                      <td className="px-3 py-2">{heater.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </figure>
        </section>

        <section aria-labelledby="heizung-faq-titel">
          <h2 id="heizung-faq-titel" className="h2 border-b border-rule pb-3">
            Häufige Fragen zur Heizlast-Berechnung
          </h2>
          <div className="mt-5 max-w-3xl">
            <FaqAkkordeon entries={HEIZUNG_FAQ} />
          </div>
        </section>

        <ContentRevisionStamp path="/tools/heizung/" className="border-t border-rule pt-4" />
      </div>
    </div>
  );
}
