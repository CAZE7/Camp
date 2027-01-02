import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

// Nur diese Route lädt das Stylesheet; vorher hing es global in app/layout.tsx.
import '@/app/ladebooster-vergleich.css';

import { CalculatorRenderer } from '@/components/rechner/CalculatorRenderer';
import { buttonVariants } from '@/components/ui/button';
import {
  ATTRIBUTE,
  EINSATZFAELLE,
  GERAETE,
  KLASSEN,
  PREISSTAND_LABEL,
  geraetAnker,
} from '@/lib/seo/ladeboosterGeraete';
import { cn } from '@/lib/utils';

import { LadeboosterDeviceHandoffLink } from './LadeboosterDeviceHandoffLink';
import { LadeboosterVergleichBehavior } from './LadeboosterVergleichBehavior';

const CARD_HANDOFF_LINK_CLASS = cn(
  buttonVariants({ size: 'sm' }),
  'h-auto min-h-11 max-w-full gap-1.5 py-2 text-left whitespace-normal no-underline! text-primary-foreground! hover:text-primary-foreground!'
);

const CARD_RECHNER_LINK_CLASS = cn(
  buttonVariants({ variant: 'outline', size: 'sm' }),
  'h-auto min-h-11 max-w-full py-2 text-left whitespace-normal no-underline! text-ink! hover:text-ink!'
);

export function LadeboosterVergleich() {
  return (
    <section id="vergleich" aria-labelledby="vergleich-titel" className="lb-compare scroll-mt-20">
      <div className="space-y-10">
        <header className="lb-intro">
          <p className="lb-eyebrow">Vergleich: 30 bis 120 A</p>
          <h2 id="vergleich-titel" className="mt-2 font-display text-xl font-semibold text-ink">
            Ladebooster im Vergleich: 30, 60 oder 90 A?
          </h2>
          <div className="mt-3 space-y-3 text-md leading-relaxed text-ink-soft">
            <p>
              30 A, 60 A, 90 A oder zwei Geräte parallel? Die Amperezahl ist nur die halbe Entscheidung. Die
              andere Hälfte ist die Frage, ob deine Lichtmaschine den Eingangsstrom dauerhaft liefert, ob dein
              Fahrzeug ein D+-Signal hat und ob du bereit bist, die Leitungen neu zu dimensionieren.
            </p>
            <p>
              Ich habe meinen eigenen Ausbau von 30 A auf 90 A umgestellt und dabei sieben Konzepte
              verglichen. Dieser Abschnitt ist keine Kaufberatung und keine Messreihe. Er ist meine Rechnung —
              mit Herstellerdaten, Preis-Momentaufnahmen und dem, was in Foren tatsächlich berichtet wird. Die
              Geräte habe ich nicht alle selbst getestet; ich fahre den Votronic. Wo die Datenlage dünn ist,
              steht das dabei.
            </p>
          </div>
          <nav className="lb-anchor-nav mt-5" aria-label="Im Vergleich springen" data-lb-nav>
            <a href="#vergleich-kurz">Kurzentscheidung</a>
            <a href="#vergleich-geraete">Rangliste &amp; Geräte</a>
            <a href="#vergleich-rechner">Rechner</a>
            <a href="#vergleich-fragen">Fünf Fragen</a>
            <a href="#vergleich-konzepte">Konzepte</a>
            <a href="#vergleich-foren">Forenwissen</a>
            <a href="#vergleich-rechnung">Meine Rechnung</a>
            <a href="#vergleich-quellen">Quellen</a>
          </nav>
        </header>

        <section id="vergleich-kurz" aria-labelledby="vergleich-kurz-titel" className="scroll-mt-20">
          <h3 id="vergleich-kurz-titel">Die Kurzentscheidung</h3>
          <div className="lb-verdict-grid mt-4">
            {EINSATZFAELLE.map((u) => (
              <article className="lb-verdict" key={u.id}>
                <span className="lb-verdict__index">{u.index}</span>
                <span className="lb-verdict__amp">{u.amp}</span>
                <p>
                  <strong>{u.titel}</strong> {u.situation}
                </p>
                <p className="lb-verdict__limit">{u.grenze}</p>
                <a className="lb-verdict__link" href={`#${geraetAnker(u.geraetId)}`}>
                  Zum Gerät in der Rangliste
                </a>
              </article>
            ))}
          </div>
        </section>

        <details className="lb-vertiefung" id="vergleich-konzepte" data-lb-vertiefung="konzepte">
          <summary className="press-scale">
            <span>Sieben Wege zum höheren Ladestrom</span>
            <span className="caption-xs text-ink-soft">Konzepte und Aufwand · aufklappen</span>
          </summary>
          <section aria-labelledby="vergleich-konzepte-titel" className="scroll-mt-20">
            <h3 id="vergleich-konzepte-titel">Sieben Wege zum höheren Ladestrom</h3>
            <div className="prose-measure mt-3 space-y-3 text-md leading-relaxed text-ink-soft">
              <p>
                Die Wege unterscheiden sich nicht nur im Ladestrom. Sie unterscheiden sich darin, wie viel
                Verkabelung, Abstimmung und Reserve sie mitbringen. Die Preise sind Straßenpreise oder
                Herstellerpreise, Stand 23.10.2026, inklusive MwSt. Es sind Momentaufnahmen, keine
                Live-Preise.
              </p>
            </div>
            <div className="lb-ladder mt-4">
              <article className="lb-step">
                <span className="lb-step__num">30 A</span>
                <div className="lb-step__body">
                  <h4>Ein Gerät, eine Zuleitung</h4>
                  <p>
                    Victron Orion-Tr Smart 12/12-30, Schaudt WA 121525, ECTIVE BB30 oder Votronic VCC 1212-30.
                    Der Orion ist der flexibelste Einstieg: Bluetooth, kein D+ nötig, parallel schaltbar.
                    Seine Klemmen enden bei 16 mm².
                  </p>
                </div>
                <div className="lb-step__meta">
                  <strong>ab ca. 168 €</strong>geringer Aufwand
                </div>
              </article>
              <article className="lb-step">
                <span className="lb-step__num">2 × 30 A</span>
                <div className="lb-step__body">
                  <h4>Zwei Orion parallel</h4>
                  <p>
                    Victron erlaubt den Parallelbetrieb ausdrücklich. In der Praxis verteilt sich die Last
                    aber nicht von selbst. Gleiche Leitungslängen, ein gemeinsamer Abgreifpunkt und eine
                    stillgelegte EBL-Ladung sind Pflicht; die Lichtmaschine muss den doppelten Eingangsstrom
                    tragen.
                  </p>
                </div>
                <div className="lb-step__meta">
                  <strong>ca. 300–450 €</strong>plus Kabel und Sicherungen
                </div>
              </article>
              <article className="lb-step">
                <span className="lb-step__num">60 A</span>
                <div className="lb-step__body">
                  <h4>Ein Gerät mit 60 A</h4>
                  <p>
                    Der ECTIVE BB 60 ist der Preis-Leistungs-Kandidat: 90–560 Ah, D+, vier LiFePO4-Spannungen,
                    ECE R10. Für 200–400 Ah ohne großen Wechselrichter eine runde Sache. Darüber fehlt die
                    Reserve.
                  </p>
                </div>
                <div className="lb-step__meta">
                  <strong>260–292 €</strong>mittlerer Aufwand
                </div>
              </article>
              <article className="lb-step">
                <span className="lb-step__num">45–70 A</span>
                <div className="lb-step__body">
                  <h4>Einstellbar statt gestückelt</h4>
                  <p>
                    Der Schaudt WA 121545 kann 45, 55, 63 oder 70 A. 80–700 Ah, 93 % Wirkungsgrad,
                    Temperaturfühler im Lieferumfang. Lithium lädt er mit festen 14,4 V. Das ist sicher, aber
                    weniger flexibel als 13,9–14,6 V.
                  </p>
                </div>
                <div className="lb-step__meta">
                  <strong>575 €</strong>OEM-nah, teuer pro Ampere
                </div>
              </article>
              <article className="lb-step">
                <span className="lb-step__num">90 A</span>
                <div className="lb-step__body">
                  <h4>Ein Gerät mit Reserve</h4>
                  <p>
                    Der Votronic VCC 1212-90 liefert 90 A, lässt sich auf 75 A drosseln und deckt 150–600 Ah
                    ab. Vier LiFePO4-Programme, Temperaturfühler im Lieferumfang, D+ oder Spannungserkennung.
                    Braucht 25/35 mm² und Luft.
                  </p>
                </div>
                <div className="lb-step__meta">
                  <strong>500–555 €</strong>mein Kaufpreis: 380 €
                </div>
              </article>
              <article className="lb-step">
                <span className="lb-step__num">100–120 A</span>
                <div className="lb-step__body">
                  <h4>Die große Lösung</h4>
                  <p>
                    Sterling Saturn BB12120 oder Victron Buck-Boost 100 A. Der Sterling nennt 120 A und 1.620
                    W; im Handbuch stehen 110 A bei 14,41 V. Der Buck-Boost ist programmierbar und für
                    gewachsene Victron-Systeme gedacht. Beide verlangen dicke Kabel und eine starke
                    Lichtmaschine.
                  </p>
                </div>
                <div className="lb-step__meta">
                  <strong>711–795 €</strong>hoher Aufwand
                </div>
              </article>
              <article className="lb-step">
                <span className="lb-step__num">Kombi</span>
                <div className="lb-step__body">
                  <h4>Ladegerät und Booster in einem Gehäuse</h4>
                  <p>
                    Büttner MT BCB (30/30/20 bis 60/40/40: Booster plus 230-V-Lader) oder Renogy DC/DC mit
                    MPPT (50 A gesamt). Platzsparend und aufgeräumt, aber mit eigenen Grenzen: Büttner endet
                    bei 60 A, Renogy teilt die 50 A zwischen Solar und Lichtmaschine auf.
                  </p>
                </div>
                <div className="lb-step__meta">
                  <strong>169–1.289 €</strong>je nach Funktion
                </div>
              </article>
            </div>
          </section>
        </details>

        <section id="vergleich-geraete" aria-labelledby="vergleich-geraete-titel" className="scroll-mt-20">
          <h3 id="vergleich-geraete-titel">Die Geräte im Detail</h3>
          <div className="prose-measure mt-3 space-y-3 text-md leading-relaxed text-ink-soft">
            <p>
              Die Tabelle ist der schnelle Überblick. Die Karten darunter erklären die vier Geräte, die für
              mein Setup wirklich in Frage kamen. Weitere Konzepte folgen kompakt. Alle Preise sind inklusive
              MwSt. und ohne Anspruch auf Vollständigkeit.
            </p>
          </div>

          <figure className="lb-schematic mt-5" aria-labelledby="lb-diagram-caption">
            <div className="lb-schematic__head">
              <span className="lb-schematic__eyebrow">Schaltprinzip: B2B-Ladekreis (12 V)</span>
              <span className="lb-schematic__tag">DIN / VDE-Prinzipskizze</span>
            </div>
            <div
              className="lb-schematic__scroll"
              role="group"
              aria-label="Prinzipschaltbild: B2B-Ladekreis mit Sicherungen, D+-Steuerleitung und Masse"
              tabIndex={0}
            >
              <svg viewBox="0 0 920 224" role="img" aria-labelledby="lb-diagram-title lb-diagram-desc">
                <title id="lb-diagram-title">B2B-Ladebooster Prinzipschaltbild</title>
                <desc id="lb-diagram-desc">
                  Starterbatterie mit Lichtmaschine über eine Sicherung am Pol zum Ladebooster, weiter über
                  eine Sicherung am Pol zur Bordbatterie, mit gestrichelter D+- oder Klemme-15-Steuerleitung
                  oben und durchgehender Masseleitung in gleichem Querschnitt unten.
                </desc>
                {/* Gestrichelte Steuerleitung: D+ / Klemme 15 */}
                <path
                  d="M 102.5 72 L 102.5 34 L 460 34 L 460 65"
                  fill="none"
                  stroke="var(--lb-accent)"
                  strokeDasharray="6 4"
                  strokeWidth="2"
                />
                <circle cx="102.5" cy="72" r="3.5" fill="var(--lb-accent)" />
                <polygon points="455,63 465,63 460,72" fill="var(--lb-accent)" />
                <text
                  x="281"
                  y="24"
                  textAnchor="middle"
                  fontSize={13}
                  fontWeight={600}
                  fontFamily="var(--font-mono), ui-monospace, monospace"
                  fill="var(--lb-accent)"
                >
                  D+ / Klemme 15 (Steuersignal)
                </text>

                {/* Hauptladepfad Plus: Starterbatterie -> Sicherung -> Ladebooster -> Sicherung -> Bordbatterie */}
                <line x1="190" y1="108" x2="245" y2="108" stroke="var(--lb-ink)" strokeWidth="2.2" />
                <line x1="297" y1="108" x2="365" y2="108" stroke="var(--lb-ink)" strokeWidth="2.2" />
                <line x1="555" y1="108" x2="623" y2="108" stroke="var(--lb-ink)" strokeWidth="2.2" />
                <line x1="675" y1="108" x2="730" y2="108" stroke="var(--lb-ink)" strokeWidth="2.2" />
                <polygon points="357,103 367,108 357,113" fill="var(--lb-ink)" />
                <polygon points="722,103 732,108 722,113" fill="var(--lb-ink)" />

                {/* Block 1: Starterbatterie */}
                <rect
                  x="15"
                  y="72"
                  width="175"
                  height="72"
                  fill="var(--lb-paper)"
                  stroke="var(--lb-ink)"
                  strokeWidth="2"
                />
                <text
                  x="102.5"
                  y="101"
                  textAnchor="middle"
                  fontSize={14}
                  fontWeight={700}
                  fontFamily="var(--font-mono), ui-monospace, monospace"
                  fill="var(--lb-ink)"
                >
                  Starterbatterie
                </text>
                <text
                  x="102.5"
                  y="123"
                  textAnchor="middle"
                  fontSize={13}
                  fontFamily="var(--font-mono), ui-monospace, monospace"
                  fill="var(--lb-muted)"
                >
                  12 V, Lichtmaschine
                </text>

                {/* Sicherung 1 am Starterbatterie-Pol (DIN/VDE-Symbol) */}
                <g data-lb-fuse="starter">
                  <rect
                    x="245"
                    y="97"
                    width="52"
                    height="22"
                    fill="var(--lb-paper)"
                    stroke="var(--lb-ink)"
                    strokeWidth="2"
                  />
                  <line x1="245" y1="108" x2="297" y2="108" stroke="var(--lb-ink)" strokeWidth="1.6" />
                </g>
                <text
                  x="271"
                  y="86"
                  textAnchor="middle"
                  fontSize={13}
                  fontFamily="var(--font-mono), ui-monospace, monospace"
                  fill="var(--lb-ink)"
                >
                  Sicherung am Pol
                </text>

                {/* Block 2: Ladebooster */}
                <rect
                  x="365"
                  y="72"
                  width="190"
                  height="72"
                  fill="var(--lb-paper)"
                  stroke="var(--lb-accent)"
                  strokeWidth="2.2"
                />
                <text
                  x="460"
                  y="101"
                  textAnchor="middle"
                  fontSize={14}
                  fontWeight={700}
                  fontFamily="var(--font-mono), ui-monospace, monospace"
                  fill="var(--lb-ink)"
                >
                  Ladebooster
                </text>
                <text
                  x="460"
                  y="123"
                  textAnchor="middle"
                  fontSize={13}
                  fontFamily="var(--font-mono), ui-monospace, monospace"
                  fill="var(--lb-accent)"
                >
                  Eingang &gt; Ausgang
                </text>

                {/* Sicherung 2 am Bordbatterie-Pol (DIN/VDE-Symbol) */}
                <g data-lb-fuse="bord">
                  <rect
                    x="623"
                    y="97"
                    width="52"
                    height="22"
                    fill="var(--lb-paper)"
                    stroke="var(--lb-ink)"
                    strokeWidth="2"
                  />
                  <line x1="623" y1="108" x2="675" y2="108" stroke="var(--lb-ink)" strokeWidth="1.6" />
                </g>
                <text
                  x="649"
                  y="86"
                  textAnchor="middle"
                  fontSize={13}
                  fontFamily="var(--font-mono), ui-monospace, monospace"
                  fill="var(--lb-ink)"
                >
                  Sicherung am Pol
                </text>

                {/* Block 3: Bordbatterie */}
                <rect
                  x="730"
                  y="72"
                  width="175"
                  height="72"
                  fill="var(--lb-paper)"
                  stroke="var(--lb-ink)"
                  strokeWidth="2"
                />
                <text
                  x="817.5"
                  y="101"
                  textAnchor="middle"
                  fontSize={14}
                  fontWeight={700}
                  fontFamily="var(--font-mono), ui-monospace, monospace"
                  fill="var(--lb-ink)"
                >
                  Bordbatterie
                </text>
                <text
                  x="817.5"
                  y="123"
                  textAnchor="middle"
                  fontSize={13}
                  fontFamily="var(--font-mono), ui-monospace, monospace"
                  fill="var(--lb-muted)"
                >
                  LiFePO4
                </text>

                {/* Rückleitung: Masse in gleichem Querschnitt */}
                <line x1="102.5" y1="144" x2="102.5" y2="184" stroke="var(--lb-ink)" strokeWidth="2.2" />
                <line x1="460" y1="144" x2="460" y2="184" stroke="var(--lb-ink)" strokeWidth="2.2" />
                <line x1="817.5" y1="144" x2="817.5" y2="184" stroke="var(--lb-ink)" strokeWidth="2.2" />
                <line x1="102.5" y1="184" x2="817.5" y2="184" stroke="var(--lb-ink)" strokeWidth="2.2" />
                <circle cx="460" cy="184" r="3.5" fill="var(--lb-ink)" />
                <text
                  x="460"
                  y="207"
                  textAnchor="middle"
                  fontSize={13}
                  fontWeight={600}
                  fontFamily="var(--font-mono), ui-monospace, monospace"
                  fill="var(--lb-ink)"
                >
                  Masse in gleichem Querschnitt
                </text>
              </svg>
            </div>
            <figcaption id="lb-diagram-caption">
              Hinweis: Beide Plusleitungen direkt am jeweiligen Batteriepol absichern; Masseverbindung
              zwischen Starterbatterie, Ladebooster und Bordbatterie im identischen Kabelquerschnitt
              ausführen. Da der Eingangsstrom höher ist als der Ausgangsstrom, bemisst er die Zuleitung.
              Prinzipskizze — ersetzt keine Einbauanleitung.
            </figcaption>
          </figure>

          <div className="lb-table-wrap mt-4" role="group" aria-label="Tabelle: Geräteüberblick" tabIndex={0}>
            <table>
              <caption>
                Geräteüberblick, Preisstand 23.10.2026. Auf dem Handy seitlich scrollbar; die Karten unten
                erklären die Details.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Gerät</th>
                  <th scope="col">Ladestrom</th>
                  <th scope="col">D+</th>
                  <th scope="col">Preis ab</th>
                  <th scope="col">Was auffällt</th>
                </tr>
              </thead>
              <tbody data-lb-tbody>
                {GERAETE.map((g) => (
                  <tr
                    key={g.id}
                    data-lb-class={g.klasse}
                    data-lb-strom={g.stromA ?? ''}
                    data-lb-preis={g.preisEur ?? ''}
                  >
                    <th scope="row">
                      <a href={`#${geraetAnker(g.id)}`}>
                        {g.brand} {g.name}
                      </a>
                    </th>
                    <td>{g.stromLabel}</td>
                    <td>{g.dplus}</td>
                    <td>{g.preisLabel}</td>
                    <td>{g.auffaellig}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="lb-table-note">
            Die Tabelle bewertet keine Geräte mit Sternen. Sie nennt Daten, Preise und die Punkte, an denen
            ich hängen geblieben bin. Für die Preise gilt: Händlerpreise schwanken, Aktionen sind
            eingerechnet, UVP ist nicht gleich Straßenpreis.
          </p>

          <div className="lb-device-tools mt-6" data-lb-toolbar>
            <div className="lb-filter" role="group" aria-label="Geräte nach Klasse filtern">
              <button type="button" data-lb-filter="all" aria-pressed="true">
                Alle
              </button>
              {KLASSEN.map((k) => (
                <button
                  type="button"
                  key={k.id}
                  data-lb-filter={k.id}
                  aria-pressed="false"
                  title={k.beschreibung}
                >
                  {k.label}
                </button>
              ))}
            </div>
            <div className="lb-sort" role="group" aria-label="Rangliste sortieren">
              <button type="button" data-lb-sort="rang" aria-pressed="true">
                Rangfolge
              </button>
              <button type="button" data-lb-sort="strom" aria-pressed="false">
                Nach Strom
              </button>
              <button type="button" data-lb-sort="preis" aria-pressed="false">
                Nach Preis
              </button>
            </div>
            <span className="caption-xs text-ink-soft" data-lb-count aria-live="polite">
              {GERAETE.length} von {GERAETE.length} Geräten
            </span>
          </div>
          <div className="lb-legend caption-xs text-ink-soft">
            <span>
              <i className="lb-legend__dot" aria-hidden="true" /> Hervorgehoben heißt: im Original
              akzentuiert. Es ist keine Bewertung, kein Sieger und keine Empfehlung.
            </span>
            <span>
              Preisstand {PREISSTAND_LABEL}, Momentaufnahmen inkl. MwSt. — keine Live-Preise, keine
              Affiliate-Links.
            </span>
          </div>
          <details className="lb-attribut-legende">
            <summary className="press-scale">Was die acht Attribute bedeuten</summary>
            <dl className="lb-attribut-legende__liste">
              {ATTRIBUTE.map((a) => (
                <div key={a.id}>
                  <dt>{a.label}</dt>
                  <dd>{a.legende}</dd>
                </div>
              ))}
            </dl>
          </details>

          <div className="lb-device-grid" id="geraete-karten">
            {GERAETE.map((g) => (
              <article
                className="lb-device scroll-mt-20"
                id={geraetAnker(g.id)}
                key={g.id}
                data-lb-class={g.klasse}
                data-lb-strom={g.stromA ?? ''}
                data-lb-preis={g.preisEur ?? ''}
              >
                <div className="lb-device__identity">
                  <div className="lb-device__head">
                    <p className="lb-device__brand">{g.brand}</p>
                    <h4>{g.name}</h4>
                  </div>
                  <div className="lb-device__rating">
                    <span className={g.hervorgehoben ? 'lb-pill lb-pill--accent' : 'lb-pill'}>
                      {g.stromLabel}
                    </span>
                  </div>
                  <p className="lb-device__fit">
                    <strong>Passt für:</strong> {g.passtFuer}
                  </p>
                </div>
                <div className="lb-device__details">
                  <dl className="lb-specs">
                    {ATTRIBUTE.map((a) => (
                      <div key={a.id}>
                        <dt>{a.label}</dt>
                        <dd>{g.specs[a.id] ?? <span className="lb-unbekannt">nicht belegt</span>}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="lb-device__copy">{g.einordnung}</p>
                  <p className="lb-device__note">
                    <strong>Einwand:</strong> {g.haken}
                  </p>
                  {g.links.length > 0 && (
                    <div className="lb-device__links">
                      {g.links.map((l) => (
                        <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer">
                          {l.label}
                        </a>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2 border-t border-rule pt-3">
                    {g.stromA !== null && (
                      <LadeboosterDeviceHandoffLink stromA={g.stromA} className={CARD_HANDOFF_LINK_CLASS}>
                        Im Schaltplan nutzen
                        <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                      </LadeboosterDeviceHandoffLink>
                    )}
                    <a href="#vergleich-rechner" className={CARD_RECHNER_LINK_CLASS}>
                      Im Rechner prüfen
                    </a>
                  </div>
                </div>
              </article>
            ))}
          </div>

          <nav className="lb-weiter mt-5" aria-label="Weiterrechnen und vertiefen">
            <span className="caption-xs text-ink-soft">Bevor du bestellst:</span>
            <a href="#vergleich-rechner">Ladestrom-Rechner</a>
            <Link href="/planer/">Im Schaltplan planen</Link>
            <Link href="/camper-elektrik/kabelquerschnitt/">Kabelquerschnitt</Link>
            <Link href="/camper-elektrik/sicherungen/">Sicherungen</Link>
            <Link href="/camper-elektrik/lifepo4/">LiFePO4</Link>
            <Link href="/camper-elektrik/laden/">Laden unterwegs</Link>
          </nav>

          <div className="lb-callout mt-5">
            <p>
              <strong>Der 180-€-Fund, den ich nicht genommen habe.</strong> Ich habe Angebote gesehen, die
              äußerlich und laut Datenblatt einem 110–120-A-Wandler entsprechen, für rund 180 €. Rechnerisch
              war das das günstigste Angebot im ganzen Vergleich.
            </p>
            <p>
              Ich habe es trotzdem nicht genommen. Ich konnte Datenblatt, Firmware und Dauerleistung nicht
              prüfen, hatte keinen Ansprechpartner und im Fehlerfall keine realistische Rücksendung. Das war
              eine Risikoentscheidung, keine technische. Einen unabhängigen Test zu diesen Geräten habe ich
              nicht gefunden; die Aussage bleibt deshalb meine Beobachtung, kein Messergebnis.
            </p>
          </div>
        </section>

        <details className="lb-vertiefung" id="vergleich-foren" data-lb-vertiefung="foren">
          <summary className="press-scale">
            <span>Was in Foren wirklich steht</span>
            <span className="caption-xs text-ink-soft">Sechs wiederkehrende Fälle · aufklappen</span>
          </summary>
          <section aria-labelledby="vergleich-foren-titel" className="scroll-mt-20">
            <div className="lb-dark">
              <p className="lb-eyebrow">Forenwissen</p>
              <h3 id="vergleich-foren-titel" className="mt-2">
                Was in Foren wirklich steht
              </h3>
              <div className="prose-measure mt-3 text-md leading-relaxed">
                <p>
                  Foren sind keine Messlabore. Aber sie zeigen Fälle, die in keinem Datenblatt stehen: zwei
                  Geräte, die sich die Last nicht teilen; ein Booster, der bei Euro 6 immer wieder abschaltet;
                  eine Lichtmaschine, die bei 90 A an ihre Temperaturgrenze kommt. Ich habe die Threads
                  gelesen und auf das reduziert, was sich wiederholt.
                </p>
              </div>
              <div className="lb-insights">
                <article className="lb-insight">
                  <span className="lb-insight__num">01</span>
                  <div>
                    <h4>Parallel ist erlaubt — aber nicht automatisch verteilt</h4>
                    <p>
                      Victron schreibt im Datenblatt, dass sich beliebig viele Orion parallel schalten lassen.
                      In der Praxis berichten Nutzer, dass im Teillastbetrieb nur ein Gerät die Arbeit macht.
                      Die Erklärung im Victron-Forum: Der Booster regelt seine Ausgangsspannung; kleine
                      Toleranzen entscheiden, welches Gerät zuerst in die Strombegrenzung läuft. Abhilfe sind
                      gleiche Leitungslängen, ein anderer Abgreifpunkt und ausreichender Querschnitt — keine
                      Einstellung.{' '}
                      <a
                        href="https://communityarchive.victronenergy.com/questions/78315/warum-arbeitet-nur-eins-der-beiden-parallel-gescha.html"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Thread
                      </a>
                      ,{' '}
                      <a
                        href="https://www.wohnmobilforum.de/w-t157920.html"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Einbaubericht
                      </a>
                      .
                    </p>
                  </div>
                </article>
                <article className="lb-insight">
                  <span className="lb-insight__num">02</span>
                  <div>
                    <h4>D+ ist bei Euro 6 oft der Unterschied</h4>
                    <p>
                      Intelligente Lichtmaschinen regeln die Spannung fahrzustandsabhängig. Reine
                      Spannungserkennung kann den Booster abschalten lassen, obwohl der Motor läuft. Der Orion
                      hat keinen D+-Eingang; Schaudt und ECTIVE verlangen D+; Votronic kann D+, Zündung oder
                      Spannung. Wer Euro 6 fährt, sollte die Steuerleitung genauso planen wie den Querschnitt.{' '}
                      <a
                        href="https://www.vanovizen.de/ladebooster-bei-euro-6-ducato-baujahr-2022-mit-intelligenter-lichtmaschine/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Fallbericht Ducato
                      </a>
                      ,{' '}
                      <a
                        href="https://www.sprinter-forum.de/viewtopic.php?t=27536&amp;start=30"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Sprinter-Forum
                      </a>
                      .
                    </p>
                  </div>
                </article>
                <article className="lb-insight">
                  <span className="lb-insight__num">03</span>
                  <div>
                    <h4>Die Lichtmaschine ist die Grenze, nicht das Gerät</h4>
                    <p>
                      Ein 90-A-Booster zieht eingangsseitig rund 100 A, plus Fahrzeuglast. In einem Segelforum
                      drosseln Nutzer einen VCC 1212-90 an einer 90-A-Lichtmaschine bewusst auf 60–65 A, weil
                      die Lima bis 100 °C warm wird. Ein 70-A-Votronic an einer 180-A-Lima läuft seit zwei
                      Jahren mit 71 A. Die Kombination muss zur Lichtmaschine passen, nicht nur zur Batterie.{' '}
                      <a
                        href="https://www.segeln-forum.de/thread/83239-votronic-ladebooster-vcc-1212-70-an-115a-lichtmaschine-z-b-vp-d1-20-oder-d1-30/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Segeln-Forum
                      </a>
                      ,{' '}
                      <a
                        href="https://www.sprinter-forum.de/viewtopic.php?t=23955"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Sprinter-Forum
                      </a>
                      .
                    </p>
                  </div>
                </article>
                <article className="lb-insight">
                  <span className="lb-insight__num">04</span>
                  <div>
                    <h4>Renogys 50 A sind geteilt, nicht additiv</h4>
                    <p>
                      Das Handbuch ist eindeutig: Im Hybridbetrieb liefert jede Quelle maximal 25 A, die
                      Gesamtleistung bleibt bei 50 A. Ein Nutzer im DIY-Solarforum beschreibt genau das: Bei
                      Solarertrag kommen aus der Lichtmaschine keine vollen 50 A. Wer beides gleichzeitig
                      braucht, muss die Aufteilung verstehen, bevor er kauft.{' '}
                      <a
                        href="https://de.renogy.com/cdn/shop/files/RBC30D1S-G3_G4_RBC50D1S-G6_DC-DC_with_MPPT_EN__UM_B4.pdf"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Handbuch
                      </a>
                      ,{' '}
                      <a
                        href="https://diysolarforum.com/threads/renogy-50a-dc-dc-mppt-charging-profile-w-engine-on.65496/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Thread
                      </a>
                      .
                    </p>
                  </div>
                </article>
                <article className="lb-insight">
                  <span className="lb-insight__num">05</span>
                  <div>
                    <h4>Votronic 90: gute Marke, dünne 90-A-Langzeitdaten</h4>
                    <p>
                      Die Marke hat in deutschen Foren einen guten Ruf. Der belastbarste Langzeitbericht, den
                      ich fand, betrifft aber den 1212-70 an einer 180-A-Lima und 260 Ah LiFeYPO4: zwei Jahre,
                      71 A, 35 mm². Zum 90er gibt es Kurzberichte und viele Fragen, aber keine unabhängige
                      Messreihe. Das ist kein Warnsignal — nur eine ehrliche Datenlage.{' '}
                      <a
                        href="https://www.sprinter-forum.de/viewtopic.php?t=23955"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Langzeitbericht 70 A
                      </a>
                      ,{' '}
                      <a
                        href="https://www.wohnmobilforum.de/w-t126938.html"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Kurzbericht 90 A
                      </a>
                      .
                    </p>
                  </div>
                </article>
                <article className="lb-insight">
                  <span className="lb-insight__num">06</span>
                  <div>
                    <h4>Sterling BB12120: stark, aber die Angaben widersprechen sich</h4>
                    <p>
                      Die Produktseite nennt 120 A und 1.620 W; das Handbuch nennt 110 A bei 14,41 V. Für die
                      Praxis ist beides viel Leistung, für den Vergleich ist die Abweichung relevant. In
                      Deutschland kostet das Gerät rund 711–747 €. Einen deutschen BB12120-Einbaubericht habe
                      ich nicht gefunden — die Erfahrungsdecke ist dünn.{' '}
                      <a
                        href="https://sterling-power.com/products/bb12120-reverse-charging-jump-start-assistance"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Herstellerseite
                      </a>
                      ,{' '}
                      <a
                        href="https://www.yachtbatterie.de/de/sterling-power-batterie-batterie-lader-bidirektional.html"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Preis
                      </a>
                      .
                    </p>
                  </div>
                </article>
              </div>
            </div>
          </section>
        </details>

        <details className="lb-vertiefung" id="vergleich-rechnung" data-lb-vertiefung="rechnung">
          <summary className="press-scale">
            <span>Meine Rechnung: warum 90 A und nicht 60</span>
            <span className="caption-xs text-ink-soft">C-Rate, Eckdaten, Annahmen · aufklappen</span>
          </summary>
          <section aria-labelledby="vergleich-rechnung-titel" className="scroll-mt-20">
            <h3 id="vergleich-rechnung-titel">Meine Rechnung: warum 90 A und nicht 60</h3>
            <div className="lb-setup mt-4">
              <div>
                <div className="prose-measure space-y-3 text-md leading-relaxed text-ink-soft">
                  <p>
                    Mein Ausbau hat 330 Ah LiFePO4, ein Induktionskochfeld über Wechselrichter, Solar auf dem
                    Dach und ein Euro-6-Basisfahrzeug mit geregelter Lichtmaschine. Angefangen habe ich mit
                    einem Victron Orion-Tr Smart 12/12-30. Der lief einwandfrei. Die Rechnung ging trotzdem
                    nicht auf.
                  </p>
                  <p>
                    30 A an 330 Ah sind 0,09 C. Zwei Stunden Fahrt bringen damit grob 0,8 kWh in die Batterie;
                    ein Induktionskochfeld braucht je nach Nutzung 1–2 kWh am Tag. Abends kochen, zwei Stunden
                    fahren, morgens kaum höher — das war keine Einbildung, sondern Mathematik.
                  </p>
                  <p>
                    Die Alternativen habe ich ehrlich gerechnet. Zwei Orion parallel hätten 60 A gebracht,
                    aber zwei Geräte, zwei Kabelwege, zwei Sicherungen und die Lastverteilung gekostet. Der
                    ECTIVE BB 60 war der härteste Konkurrent: 60 A für 260–292 €, 0,18 C an meiner Batterie.
                    Der Schaudt WA 121545 hätte mit 70 A fast gereicht, kostet aber 575 € und lädt Lithium mit
                    festen 14,4 V. Der Sterling BB12120 wäre mit 110–120 A die stärkste Option gewesen, aber
                    die Herstellerangaben sind nicht konsistent und die deutsche Erfahrungslage für genau
                    dieses Modell ist dünn.
                  </p>
                  <p>
                    Geworden ist es der Votronic VCC 1212-90. Mein Kaufpreis lag bei 380 €, der Straßenpreis
                    aktuell bei 500–555 €. 90 A an 330 Ah sind 0,27 C; mit der Drosselung auf 75 A bleiben
                    0,23 C. Ich wollte die Reserve für den Winter, aber nicht dauerhaft am Limit der
                    Lichtmaschine fahren. Genau dafür ist die Drosselung da.
                  </p>
                </div>
                <dl className="lb-setup__facts">
                  <div className="lb-fact">
                    <dt>Batterie</dt>
                    <dd>330 Ah LiFePO4</dd>
                  </div>
                  <div className="lb-fact">
                    <dt>Fahrzeug</dt>
                    <dd>Euro 6, geregelte Lichtmaschine</dd>
                  </div>
                  <div className="lb-fact">
                    <dt>Verbraucher</dt>
                    <dd>Induktion, Solar, Heizung, Licht</dd>
                  </div>
                  <div className="lb-fact">
                    <dt>Booster</dt>
                    <dd>Votronic VCC 1212-90 (Art. 3329)</dd>
                  </div>
                  <div className="lb-fact">
                    <dt>Kaufpreis</dt>
                    <dd>380 € (10/2026)</dd>
                  </div>
                  <div className="lb-fact">
                    <dt>Straßenpreis</dt>
                    <dd>500–555 € (10/2026)</dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="lb-crate mt-5">
              <div className="lb-crate__head">
                <h4>C-Rate: 90 A an 330 Ah sind 0,27 C</h4>
                <div className="lb-crate__legend">
                  <span>
                    <i></i>LiFePO4-Fenster 0,2–0,5 C
                  </span>
                </div>
              </div>
              <div className="lb-bars" aria-label="C-Rate verschiedener Ladeströme an 330 Ah">
                <div className="lb-bar-row">
                  <span className="lb-bar-row__label">30 A</span>
                  <div className="lb-track">
                    <span className="lb-track__band"></span>
                    <span className="lb-track__fill" style={{ width: '18%' }}></span>
                  </div>
                  <span className="lb-bar-row__value">0,09 C</span>
                </div>
                <div className="lb-bar-row">
                  <span className="lb-bar-row__label">60 A</span>
                  <div className="lb-track">
                    <span className="lb-track__band"></span>
                    <span className="lb-track__fill" style={{ width: '36%' }}></span>
                  </div>
                  <span className="lb-bar-row__value">0,18 C</span>
                </div>
                <div className="lb-bar-row">
                  <span className="lb-bar-row__label">70 A</span>
                  <div className="lb-track">
                    <span className="lb-track__band"></span>
                    <span className="lb-track__fill" style={{ width: '42%' }}></span>
                  </div>
                  <span className="lb-bar-row__value">0,21 C</span>
                </div>
                <div className="lb-bar-row is-strong">
                  <span className="lb-bar-row__label">90 A</span>
                  <div className="lb-track">
                    <span className="lb-track__band"></span>
                    <span className="lb-track__fill" style={{ width: '54%' }}></span>
                  </div>
                  <span className="lb-bar-row__value">0,27 C</span>
                </div>
                <div className="lb-bar-row">
                  <span className="lb-bar-row__label">120 A</span>
                  <div className="lb-track">
                    <span className="lb-track__band"></span>
                    <span className="lb-track__fill" style={{ width: '72%' }}></span>
                  </div>
                  <span className="lb-bar-row__value">0,36 C</span>
                </div>
              </div>
              <div className="lb-scale">
                <span>0</span>
                <span>0,1</span>
                <span>0,2</span>
                <span>0,3</span>
                <span>0,4</span>
                <span>0,5 C</span>
              </div>
              <p className="caption-xs mt-2 text-ink-soft">
                C-Rate = Ladestrom geteilt durch Kapazität. Die Bänder sind Herstellerangaben, keine Norm. Das
                Datenblatt und das BMS deiner Batterie gelten.
              </p>
            </div>

            {/* Früher standen hier zwei Kacheln mit „Eigenes Foto folgt". Eine
              sichtbare Unfertigkeit kostet Vertrauen; die Aussage bleibt als
              Text und mit einem internen Verweis erhalten. Echte Bilder werden
              erst eingesetzt, wenn die eigenen Aufnahmen vorliegen
              (Designkonzept 2026-11, BILDRECHTE.md Regel 5). */}
            <p className="caption-xs mt-5 text-ink-soft">
              Der Booster sitzt nahe der Aufbaubatterie. Die Leitung zum Batteriepol wird über den{' '}
              <Link href="/camper-elektrik/kabelquerschnitt/">Kabelquerschnitt-Rechner</Link> dimensioniert
              und am Pol abgesichert; der Schaltplan oben zeigt den Verlauf.
            </p>
            <p className="lb-note mt-2">
              Ich habe den Ladestrom nicht mit einer Stromzange gemessen. Die Zahlen in diesem Abschnitt sind
              Herstellerangaben und Rechnung. Wer nachmisst, sieht häufig weniger, weil Temperatur,
              Spannungsfall und Batteriezustand dazwischenkommen. Genau deshalb stehen die Annahmen hier
              offen.
            </p>
          </section>
        </details>

        <section id="vergleich-rechner" aria-labelledby="vergleich-rechner-titel" className="scroll-mt-20">
          <h3 id="vergleich-rechner-titel">Ladestrom-Rechner: Welche Klasse passt?</h3>
          <div className="prose-measure mt-3 space-y-3 text-md leading-relaxed text-ink-soft">
            <p>
              Der Rechner ist eine Faustregel, keine Auslegung. Er zeigt dir, in welchem C-Fenster deine
              Batterie liegt, welche Geräteklasse daraus folgt und wie stark die Lichtmaschine dabei belastet
              wird. Er empfiehlt kein Produkt und verkauft nichts.
            </p>
          </div>
          <div className="lb-rechner-host mt-4">
            <CalculatorRenderer calculator="ladebooster" />
          </div>
          <p className="lb-note mt-2">
            Der Rechner ist bewusst konservativ. Er ersetzt weder das Datenblatt deiner Batterie noch die
            Prüfung der Lichtmaschine. Wenn die Last über 80 % liegt, ist das ein Prüfauftrag, keine Freigabe.
          </p>
        </section>

        <section id="vergleich-fragen" aria-labelledby="vergleich-fragen-titel" className="scroll-mt-20">
          <h3 id="vergleich-fragen-titel">Die Entscheidung in fünf Fragen</h3>
          <ol className="lb-decision">
            <li>
              <div>
                <strong>Wie groß ist deine Batterie, und was zieht daran?</strong>
                <p>
                  Rechne mit 0,2–0,3 C bei Blei und 0,3–0,5 C bei LiFePO4. 330 Ah LiFePO4 vertragen 99–165 A;
                  90 A liegen mit 0,27 C mitten im Fenster. Große Verbraucher verschieben die Entscheidung
                  nach oben, Solar nach unten.
                </p>
              </div>
            </li>
            <li>
              <div>
                <strong>Wie viel Strom liefert deine Lichtmaschine dauerhaft?</strong>
                <p>
                  Ein 90-A-Booster zieht rund 100 A Eingangsstrom plus Fahrzeuglast. Eine 180-A-Lima hat
                  Reserve; eine 90-A-Lima nicht. Prüfe Nennstrom, Leerlaufdrehzahl und die bestehende
                  Verkabelung, bevor du bestellst.
                </p>
              </div>
            </li>
            <li>
              <div>
                <strong>Hat dein Fahrzeug D+ oder eine intelligente Lichtmaschine?</strong>
                <p>
                  Bei Euro 6 ist D+ oder ein Zündsignal die zuverlässigere Steuerung. Der Orion kommt ohne D+
                  aus, Schaudt und ECTIVE verlangen es, Votronic kann beides. Reine Spannungserkennung ist
                  kein Ausschlusskriterium, aber ein Risiko.
                </p>
              </div>
            </li>
            <li>
              <div>
                <strong>Wie lang ist der Weg von der Starterbatterie zum Booster?</strong>
                <p>
                  Der Querschnitt folgt der Leitung, nicht dem Gerät. Beim Votronic 90 sind 25 mm² bis 6 m und
                  35 mm² bis 9 m vorgesehen; der Orion endet bei 16 mm². Sicherungen gehören an den
                  Batteriepol, nicht an den Booster.
                </p>
              </div>
            </li>
            <li>
              <div>
                <strong>Willst du ein Gerät oder ein Projekt?</strong>
                <p>
                  Ein einzelner 60–90-A-Booster ist ein Gerät. Zwei parallel, ein Kombigerät mit EBL oder ein
                  Import ohne Support sind Projekte. Der Aufwand ist kein Argument gegen das Projekt — aber er
                  gehört in die Rechnung.
                </p>
              </div>
            </li>
          </ol>
        </section>

        <details className="lb-vertiefung" id="vergleich-quellen" data-lb-vertiefung="quellen">
          <summary className="press-scale">
            <span>Quellen, Preise und Transparenz</span>
            <span className="caption-xs text-ink-soft">Alle Belege · aufklappen</span>
          </summary>
          <section aria-labelledby="vergleich-quellen-titel" className="scroll-mt-20">
            <h3 id="vergleich-quellen-titel">Quellen, Preise und Transparenz</h3>
            <div className="prose-measure mt-3 space-y-3 text-md leading-relaxed text-ink-soft">
              <p>
                Preisstand: 23.10.2026. Alle Preise inklusive MwSt., sofern der Händler nichts anderes angibt.
                Es sind Momentaufnahmen, keine Live-Preise. Diese Seite enthält keine Affiliate-Links und
                keine Shop-Empfehlung. Herstellerdaten stammen aus den verlinkten Handbüchern; Forenstimmen
                sind als solche gekennzeichnet und keine Messwerte.
              </p>
            </div>
            <div className="lb-sources mt-4">
              <div>
                <h4>Hersteller</h4>
                <ol>
                  <li>
                    <a
                      href="https://www.victronenergy.de/upload/documents/Datasheet-Orion-Tr-Smart-DC-DC-chargers-non-isolated-360-400W-DE.pdf"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Victron Orion-Tr Smart, Datenblatt
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.offgridtec.com/media/product_attachements/Votronic_VCC_3326-3328-3329_Bedienungsanleitung.pdf"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Votronic VCC 1212-50/70/90, Montageanleitung
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.ective.de/mediafiles/Datenblatt/ective/ladebooster/ECTIVE-BB%2BSBB-Bedienungsanleitung-DE-2026-02-27.pdf"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      ECTIVE BB/SBB, Bedienungsanleitung
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.ivt-hirschau.de/media/products/920000_Bedienungsanleitung_Ladebooster-SCHAUDT-WA121545.pdf"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Schaudt WA 121545, Bedienungsanleitung
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.ivt-hirschau.de/de/Ladebooster-SCHAUDT-WA-121525::1216.html"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Schaudt WA 121525, Produktseite
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.buettner-elektronik.de/produkte/lade-booster/produkt/show/mt-bcb-30-40-60.html"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Büttner MT BCB 30/40/60, Produktseite
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://de.renogy.com/cdn/shop/files/RBC30D1S-G3_G4_RBC50D1S-G6_DC-DC_with_MPPT_EN__UM_B4.pdf"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Renogy RBC30/50, Handbuch
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://sterling-power.com/products/bb12120-reverse-charging-jump-start-assistance"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Sterling BB12120, Produktseite
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://cdn.shopify.com/s/files/1/0658/7343/files/Collated_manual_6fe055ef-bac9-46fd-bb51-662f1bfe0d15.pdf"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Sterling Saturn, Handbuch
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.victronenergy.com/dc-dc-converters/buck-boost-dc-dc-converter-25a-50a"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Victron Buck-Boost 25/50/100 A, Produktseite
                    </a>
                  </li>
                </ol>
              </div>
              <div>
                <h4>Foren &amp; Praxis</h4>
                <ol start={11}>
                  <li>
                    <a
                      href="https://communityarchive.victronenergy.com/questions/78315/warum-arbeitet-nur-eins-der-beiden-parallel-gescha.html"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Victron Community: zwei Orion parallel
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.wohnmobilforum.de/w-t157920.html"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Wohnmobilforum: zwei Orion einbauen
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://diysolarforum.com/threads/victron-orion-tr-smart-12-12-30-chargers-hooked-in-parallel.36336/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      DIY Solar: Orion parallel, keine 60 A
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.vanovizen.de/ladebooster-bei-euro-6-ducato-baujahr-2022-mit-intelligenter-lichtmaschine/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Vanovizen: Euro-6-Ducato und D+
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.sprinter-forum.de/viewtopic.php?t=27536&amp;start=30"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Sprinter-Forum: D+ abgreifen
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.wohnmobilforum.de/w-t141571.html"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Wohnmobilforum: Schaudt WA 121525 und LiFePO4
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://diysolarforum.com/threads/renogy-50a-dc-dc-mppt-charging-profile-w-engine-on.65496/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      DIY Solar: Renogy 50 A geteilt
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.segeln-forum.de/thread/83239-votronic-ladebooster-vcc-1212-70-an-115a-lichtmaschine-z-b-vp-d1-20-oder-d1-30/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Segeln-Forum: Votronic 90 an 90-A-Lima
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.sprinter-forum.de/viewtopic.php?t=23955"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Sprinter-Forum: Votronic 70, zwei Jahre
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.wohnmobilforum.de/w-t126938.html"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Wohnmobilforum: Votronic 90 im Ducato
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.digicamper.com/forum/index.php?thread/42674-ladebooster-sterling-power-bbw12120/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Digicamper: Sterling BB12120 ohne Antwort
                    </a>
                  </li>
                </ol>
              </div>
              <div>
                <h4>Preise</h4>
                <ol start={22}>
                  <li>
                    <a
                      href="https://www.camping-factory.com/votronic-ladewandler-vcc-1212-90"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Camping-Factory: Votronic 90, 500,59 €
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://voltimax.de/en/Votronic-3329-VCC-1212-90-12V-to-12V-90A-charging-booster-charging-converter/V3363"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      VoltiMax: Votronic 90, 555,50 €
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.ivt-hirschau.de/de/Ladebooster-SCHAUDT-WA-121545-inkl-Anschluss-und-Temperaturfuehler-Set::1217.html"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      IVT: Schaudt 121545, 575 €
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.ivt-hirschau.de/de/Ladebooster-SCHAUDT-WA-121525::1216.html"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      IVT: Schaudt 121525, 232,35 €
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.ective.de/ladetechnik/ladebooster/bb-60-12v-auf-12v-ladebooster-60a"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      ECTIVE: BB 60, 292 €
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.idealo.de/preisvergleich/OffersOfProduct/201945849_-bb-60-tn4545-ective-batteries.html"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      idealo: ECTIVE BB 60 ab 260,30 €
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.campingwagner.de/de/p/buettner-elektronik-bcb-iuou-lader-booster-kombination-batterie-control-booster_m7469"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      CampingWagner: Büttner 25/20, 702 € (nicht die MT-BCB-Baureihe 30/30/20–60/40/40)
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://de.renogy.com/products/dc-zu-dc-laderegler-mppt-12v-50a-fur-batterie"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Renogy: 50 A, 209,99 €
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.yachtbatterie.de/de/sterling-power-batterie-batterie-lader-bidirektional.html"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Yachtbatterie: Sterling BB12120, 710,91 €
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://lepper-marine.de/Sterling-Hochleistungs-B2B-Ladegeraet-Typ-BB12120-Batterie-zu-Batterie/7170-9"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Lepper Marine: Sterling BB12120, 746,90 €
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://shop4akku.de/hersteller/victron-energy/dc-dc-wandler/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      shop4akku: Victron Buck-Boost 100 A, 794,99 €
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://geizhals.de/victron-energy-orion-tr-smart-dc-dc-ladebooster-isoliert-12-12-30-ori121236120-a2523163.html"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Geizhals: Orion 30 A isoliert
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://www.idealo.at/preisvergleich/OffersOfProduct/202088593_-orion-tr-smart-12-12-30a-360-w-victron.html"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      idealo.at: Orion 30 A nicht isoliert
                    </a>
                  </li>
                </ol>
              </div>
            </div>
            <p className="lb-note mt-4">
              Hinweis zur Datenlage: Die Geräte wurden nicht unter identischen Bedingungen gemessen. Die
              Preisvergleiche sind keine Angebote, die Forenzitate sind keine Tests. Wer eine Kaufentscheidung
              trifft, sollte Datenblatt, BMS, Lichtmaschine und die eigene Verkabelung prüfen — nicht nur
              diese Seite.
            </p>
          </section>
        </details>
      </div>
      <LadeboosterVergleichBehavior />
    </section>
  );
}
