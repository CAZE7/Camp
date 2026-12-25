import Link from 'next/link';

import { FaqAkkordeon } from '@/components/elektrik/FaqAkkordeon';
import { ContentRevisionStamp } from '@/components/seo/ContentRevisionStamp';
import { vehicleTemplates } from '@/lib/vehicleTemplates';

import { DACH_FAQ } from './dachSeoTexte';
import { SAFE_MARGINS } from './validation';

function formatCm(meters: number): string {
  return `${Math.round(meters * 100)} cm`;
}

function formatAreaM2(lengthM: number, widthM: number): string {
  return `${(lengthM * widthM).toFixed(2).replace('.', ',')} m²`;
}

const SAFE_MARGIN_ROWS = [
  {
    edge: 'Vorderkante (Fahrerhaus)',
    marginCm: SAFE_MARGINS.front,
    reason: 'Stärkere Dachwölbung am Übergang zur Windschutzscheibe, Windgeräusche und Fahrtwind-Auftrieb.',
  },
  {
    edge: 'Hinterkante (Heck)',
    marginCm: SAFE_MARGINS.rear,
    reason: 'Abstand zu Hecktür-Scharnieren, Regenrinne und rückwärtiger Dachkrümmung.',
  },
  {
    edge: 'Linke Seitenkante',
    marginCm: SAFE_MARGINS.left,
    reason: 'Freiraum für Dachsicken, Markisenhalter und seitliche Wasserableitung.',
  },
  {
    edge: 'Rechte Seitenkante',
    marginCm: SAFE_MARGINS.right,
    reason: 'Freiraum für Markise (Schiebetürseite), Dachreling und Kabeldurchführung.',
  },
] as const;

/**
 * Statische, serverseitig gerenderte Fachdokumentation unterhalb des
 * interaktiven Dachplaners auf `/tools/dach/`.
 *
 * Alle Maße kommen unmittelbar aus `lib/vehicleTemplates.ts` und
 * `app/tools/dach/validation.ts`, die FAQ aus `app/tools/dach/dachSeoTexte.ts`
 * (identisch zum `FAQPage`-JSON-LD).
 */
export function DachSeoContent() {
  return (
    <div className="border-t border-rule bg-paper text-ink">
      <div className="mx-auto w-full max-w-5xl space-y-12 px-5 py-12">
        <section aria-labelledby="dach-methodik-titel">
          <h2 id="dach-methodik-titel" className="h2 border-b border-rule pb-3">
            Methodik der Dachplanung: Safe Zone, Belegung und Solarleistung
          </h2>
          <div className="prose-measure mt-4 space-y-3 text-md leading-relaxed text-ink-soft">
            <p>
              Eine saubere Dachbelegung entscheidet darüber, wie viel Solarleistung ohne Verschattung auf den
              Kastenwagen passt und ob Dachluken, Lüfter und Kabeldurchführungen kollisionsfrei montiert
              werden können. Das interaktive Werkzeug bildet die nutzbare, ebene Dachfläche gängiger
              Kastenwagen im Maßstab ab (2 px pro Zentimeter) und prüft jede platzierte Fläche live gegen
              Randabstände und gegenseitige Überlappungen.
            </p>
            <p>
              Standard-Solarmodule starten im Raster mit 100 × 60 cm (200 Wp), Dachfenster mit 40 × 40 cm;
              beide lassen sich in Länge, Breite, Leistung und Position in 5-cm-Schritten oder per Koordinaten
              anpassen. Nur vollständig innerhalb der Safe Zone liegende Solarmodule fließen in die
              Gesamtleistung ein, die anschließend direkt an den{' '}
              <Link href="/planer/" className="font-medium text-ink underline underline-offset-2">
                12V-Schaltplan
              </Link>{' '}
              übergeben werden kann. Zur Ermittlung des nötigen Solarertrags hilft ergänzend der{' '}
              <Link
                href="/rechner/solaranlage/"
                className="font-medium text-ink underline underline-offset-2"
              >
                Solaranlage-Rechner
              </Link>
              .
            </p>
          </div>
        </section>

        <section aria-labelledby="dach-abstaende-titel">
          <h2 id="dach-abstaende-titel" className="h2 border-b border-rule pb-3">
            Safe-Zone-Randabstände (SAFE_MARGINS)
          </h2>
          <p className="prose-measure mt-3 text-md leading-relaxed text-ink-soft">
            Die Validierung zieht an allen vier Dachkanten feste Sicherheitsabstände von der nutzbaren Fläche
            ab. Elemente, die diese Grenzen überschreiten, werden als ungültig markiert und aus der
            Solar-Gesamtleistung ausgeschlossen.
          </p>
          <figure className="mt-4 max-w-3xl">
            <figcaption className="caption-xs mb-2 text-ink-soft">
              Verbindliche Mindestabstände der Safe-Zone-Prüfung auf allen Fahrzeugvorlagen.
            </figcaption>
            <div
              role="group"
              aria-label="Tabelle: Safe-Zone-Randabstände"
              tabIndex={0}
              className="overflow-x-auto border border-rule bg-bone focus-visible:ring-2 focus-visible:ring-oxide focus-visible:outline-none focus-visible:ring-inset"
            >
              <table className="w-full text-base">
                <thead>
                  <tr className="border-b border-rule">
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Dachkante
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Mindestabstand
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Technischer Grund
                    </th>
                  </tr>
                </thead>
                <tbody className="text-ink-soft">
                  {SAFE_MARGIN_ROWS.map((row) => (
                    <tr key={row.edge} className="border-b border-rule last:border-b-0">
                      <td className="px-3 py-2 font-medium text-ink">{row.edge}</td>
                      <td className="px-3 py-2 font-mono text-ink">{row.marginCm} cm</td>
                      <td className="px-3 py-2">{row.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </figure>
        </section>

        <section aria-labelledby="dach-fahrzeuge-titel">
          <h2 id="dach-fahrzeuge-titel" className="h2 border-b border-rule pb-3">
            Fahrzeug-Dachmaße im Überblick
          </h2>
          <p className="prose-measure mt-3 text-md leading-relaxed text-ink-soft">
            Alle zwölf hinterlegten Fahrzeug-Vorlagen mit nutzbarer Dachlänge, Dachbreite, resultierender Safe
            Zone (nach Abzug von {SAFE_MARGINS.front} cm vorne, {SAFE_MARGINS.rear} cm hinten sowie jeweils{' '}
            {SAFE_MARGINS.left} cm links und rechts) und Dachfläche.
          </p>
          <figure className="mt-4">
            <figcaption className="caption-xs mb-2 text-ink-soft">
              Referenzmaße aus dem Fahrzeugkatalog (Fiat Ducato / PSA, Mercedes-Benz Sprinter, Ford Transit,
              VW T6/T6.1).
            </figcaption>
            <div
              role="group"
              aria-label="Tabelle: Fahrzeug-Dachmaße"
              tabIndex={0}
              className="overflow-x-auto border border-rule bg-bone focus-visible:ring-2 focus-visible:ring-oxide focus-visible:outline-none focus-visible:ring-inset"
            >
              <table className="w-full text-base">
                <thead>
                  <tr className="border-b border-rule">
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Fahrzeug
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Variante
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Dachlänge
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Dachbreite
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Safe Zone (L × B)
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-ink">
                      Dachfläche
                    </th>
                  </tr>
                </thead>
                <tbody className="text-ink-soft">
                  {vehicleTemplates.map((vehicle) => {
                    const safeLengthCm =
                      Math.round(vehicle.roofLength * 100) - SAFE_MARGINS.front - SAFE_MARGINS.rear;
                    const safeWidthCm =
                      Math.round(vehicle.roofWidth * 100) - SAFE_MARGINS.left - SAFE_MARGINS.right;
                    return (
                      <tr key={vehicle.id} className="border-b border-rule last:border-b-0">
                        <td className="px-3 py-2 font-medium text-ink">
                          {vehicle.brand} {vehicle.model}
                        </td>
                        <td className="px-3 py-2">{vehicle.version}</td>
                        <td className="px-3 py-2 font-mono">{formatCm(vehicle.roofLength)}</td>
                        <td className="px-3 py-2 font-mono">{formatCm(vehicle.roofWidth)}</td>
                        <td className="px-3 py-2 font-mono">
                          {safeLengthCm} × {safeWidthCm} cm
                        </td>
                        <td className="px-3 py-2 font-mono">
                          {formatAreaM2(vehicle.roofLength, vehicle.roofWidth)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </figure>
        </section>

        <section aria-labelledby="dach-faq-titel">
          <h2 id="dach-faq-titel" className="h2 border-b border-rule pb-3">
            Häufige Fragen zur Dachplanung
          </h2>
          <div className="mt-5 max-w-3xl">
            <FaqAkkordeon entries={DACH_FAQ} />
          </div>
        </section>

        <ContentRevisionStamp path="/tools/dach/" className="border-t border-rule pt-4" />
      </div>
    </div>
  );
}
