/**
 * Statisches, responsives Inline-SVG-Abhängigkeitsdiagramm für `/guides/ausbau-fahrplan/`.
 *
 * Bewusst reine Server-Komponente ohne Client-JavaScript (kompatibel mit
 * `output: 'export'` und strenger CSP ohne `'unsafe-eval'`).
 * Alle Farben kommen aus den vorhandenen Werkstatt-Tokens in `app/globals.css`.
 */

const DIAGRAM_TITLE = 'Ausbau-Reihenfolge und Abhängigkeiten in 9 Gewerken';
const DIAGRAM_DESCRIPTION =
  'Drei Werkstatt-Abschnitte: Rohbau und Hülle (1 Planung, 2 Rostschutz, 3 Fenster), Technik und Dämmung (4 Elektrik, 5 Dämmung) sowie Innenausbau (6 Boden, 7 Wände, 8 Möbel, 9 Küche). Kritische Abhängigkeiten: Fenster vor Dämmung wegen Metallspänen, Elektrik vor Dämmung und Wänden für unsichtbare Kabelführung.';

export function AusbauFahrplanDiagram() {
  return (
    <section
      aria-labelledby="ausbau-reihenfolge-titel"
      className="mt-5 border border-rule bg-bone p-3.5 sm:p-5 print:break-inside-avoid"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule pb-2.5">
        <h2 id="ausbau-reihenfolge-titel" className="text-sm font-semibold text-ink">
          Ausbau-Reihenfolge &amp; Abhängigkeiten
        </h2>
        <p className="font-mono text-xs text-ink-soft tabular-nums">3 Abschnitte · 9 Gewerke</p>
      </div>

      <figure className="mt-3 space-y-2.5">
        {/* Kompakte Mobil-Ansicht (< sm): 312px ViewBox hält alle Beschriftungen >= 12px */}
        <svg
          role="img"
          aria-labelledby="af-diagram-title-mobile"
          aria-describedby="af-diagram-desc-mobile"
          viewBox="0 0 312 292"
          className="block h-auto w-full sm:hidden"
        >
          <title id="af-diagram-title-mobile">{DIAGRAM_TITLE}</title>
          <desc id="af-diagram-desc-mobile">{DIAGRAM_DESCRIPTION}</desc>

          <defs>
            <marker
              id="af-arrow-seq-m"
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M0 1L7 4L0 7Z" fill="var(--ink-soft)" />
            </marker>
            <marker
              id="af-arrow-dep-m"
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M0 1L7 4L0 7Z" fill="var(--oxide)" />
            </marker>
          </defs>

          {/* Abschnitt 1: Rohbau & Hülle */}
          <text x="4" y="16" fontSize="12.5" fontFamily="var(--font-mono)" fill="var(--ink-soft)">
            Rohbau &amp; Hülle
          </text>

          <g>
            <rect
              x="4"
              y="26"
              width="86"
              height="34"
              fill="var(--paper)"
              stroke="var(--ink)"
              strokeWidth="1"
            />
            <text
              x="47"
              y="47"
              textAnchor="middle"
              fontSize="12.5"
              fontWeight="600"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              1 Planung
            </text>

            <line
              x1="90"
              y1="43"
              x2="103"
              y2="43"
              stroke="var(--ink-soft)"
              strokeWidth="1"
              markerEnd="url(#af-arrow-seq-m)"
            />

            <rect
              x="104"
              y="26"
              width="104"
              height="34"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="156"
              y="47"
              textAnchor="middle"
              fontSize="12.5"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              2 Rostschutz
            </text>

            <line
              x1="208"
              y1="43"
              x2="221"
              y2="43"
              stroke="var(--ink-soft)"
              strokeWidth="1"
              markerEnd="url(#af-arrow-seq-m)"
            />

            <rect
              x="222"
              y="26"
              width="86"
              height="34"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="265"
              y="47"
              textAnchor="middle"
              fontSize="12.5"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              3 Fenster
            </text>
          </g>

          {/* Trennlinie 1 -> 2 */}
          <line x1="4" y1="88" x2="308" y2="88" stroke="var(--rule)" strokeWidth="1" />

          {/* Abhängigkeit: 3 Fenster -> 5 Dämmung */}
          <path
            d="M 265 60 L 265 139 L 233 139"
            fill="none"
            stroke="var(--oxide)"
            strokeWidth="1"
            markerEnd="url(#af-arrow-dep-m)"
          />

          {/* Abschnitt 2: Technik & Dämmung */}
          <text x="4" y="110" fontSize="12.5" fontFamily="var(--font-mono)" fill="var(--ink-soft)">
            Technik &amp; Dämmung
          </text>

          <g>
            <rect
              x="4"
              y="122"
              width="94"
              height="34"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="51"
              y="143"
              textAnchor="middle"
              fontSize="12.5"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              4 Elektrik
            </text>

            {/* Abhängigkeit: 4 Elektrik -> 5 Dämmung */}
            <line
              x1="98"
              y1="139"
              x2="122"
              y2="139"
              stroke="var(--oxide)"
              strokeWidth="1"
              markerEnd="url(#af-arrow-dep-m)"
            />

            <rect
              x="124"
              y="122"
              width="108"
              height="34"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="178"
              y="143"
              textAnchor="middle"
              fontSize="12.5"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              5 Dämmung
            </text>
          </g>

          {/* Trennlinie 2 -> 3 */}
          <line x1="4" y1="184" x2="308" y2="184" stroke="var(--rule)" strokeWidth="1" />

          {/* Abhängigkeit: 4 Elektrik -> 7 Wände */}
          <path
            d="M 51 156 L 51 174 L 119 174 L 119 216"
            fill="none"
            stroke="var(--oxide)"
            strokeWidth="1"
            markerEnd="url(#af-arrow-dep-m)"
          />

          {/* Abschnitt 3: Innenausbau */}
          <text x="4" y="206" fontSize="12.5" fontFamily="var(--font-mono)" fill="var(--ink-soft)">
            Innenausbau
          </text>

          <g>
            <rect
              x="4"
              y="218"
              width="68"
              height="34"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="38"
              y="239"
              textAnchor="middle"
              fontSize="12.5"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              6 Boden
            </text>

            <line
              x1="72"
              y1="235"
              x2="81"
              y2="235"
              stroke="var(--ink-soft)"
              strokeWidth="1"
              markerEnd="url(#af-arrow-seq-m)"
            />

            <rect
              x="82"
              y="218"
              width="74"
              height="34"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="119"
              y="239"
              textAnchor="middle"
              fontSize="12.5"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              7 Wände
            </text>

            <line
              x1="156"
              y1="235"
              x2="165"
              y2="235"
              stroke="var(--ink-soft)"
              strokeWidth="1"
              markerEnd="url(#af-arrow-seq-m)"
            />

            <rect
              x="166"
              y="218"
              width="68"
              height="34"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="200"
              y="239"
              textAnchor="middle"
              fontSize="12.5"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              8 Möbel
            </text>

            <line
              x1="234"
              y1="235"
              x2="243"
              y2="235"
              stroke="var(--ink-soft)"
              strokeWidth="1"
              markerEnd="url(#af-arrow-seq-m)"
            />

            <rect
              x="244"
              y="218"
              width="64"
              height="34"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="276"
              y="239"
              textAnchor="middle"
              fontSize="12.5"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              9 Küche
            </text>
          </g>

          {/* Legende unten im SVG */}
          <line
            x1="4"
            y1="274"
            x2="22"
            y2="274"
            stroke="var(--oxide)"
            strokeWidth="1"
            markerEnd="url(#af-arrow-dep-m)"
          />
          <text
            x="28"
            y="278"
            fontSize="12.5"
            fontWeight="500"
            fontFamily="var(--font-sans)"
            fill="var(--copper)"
          >
            Späne &amp; Kabel vor Dämmung &amp; Wänden
          </text>
        </svg>

        {/* Desktop-/Tablet-Ansicht (>= sm): 680px ViewBox mit direkter Abhängigkeits-Beschriftung */}
        <svg
          role="img"
          aria-labelledby="af-diagram-title-desktop"
          aria-describedby="af-diagram-desc-desktop"
          viewBox="0 0 680 264"
          className="hidden h-auto w-full sm:block"
        >
          <title id="af-diagram-title-desktop">{DIAGRAM_TITLE}</title>
          <desc id="af-diagram-desc-desktop">{DIAGRAM_DESCRIPTION}</desc>

          <defs>
            <marker
              id="af-arrow-seq-d"
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M0 1L7 4L0 7Z" fill="var(--ink-soft)" />
            </marker>
            <marker
              id="af-arrow-dep-d"
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M0 1L7 4L0 7Z" fill="var(--oxide)" />
            </marker>
          </defs>

          {/* Abschnitt 1: Rohbau & Hülle */}
          <text x="4" y="16" fontSize="12.5" fontFamily="var(--font-mono)" fill="var(--ink-soft)">
            Rohbau &amp; Hülle
          </text>

          <g>
            <rect
              x="4"
              y="26"
              width="124"
              height="38"
              fill="var(--paper)"
              stroke="var(--ink)"
              strokeWidth="1"
            />
            <text
              x="66"
              y="49"
              textAnchor="middle"
              fontSize="13"
              fontWeight="600"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              1 Planung
            </text>

            <line
              x1="128"
              y1="45"
              x2="156"
              y2="45"
              stroke="var(--ink-soft)"
              strokeWidth="1"
              markerEnd="url(#af-arrow-seq-d)"
            />

            <rect
              x="158"
              y="26"
              width="136"
              height="38"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="226"
              y="49"
              textAnchor="middle"
              fontSize="13"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              2 Rostschutz
            </text>

            <line
              x1="294"
              y1="45"
              x2="322"
              y2="45"
              stroke="var(--ink-soft)"
              strokeWidth="1"
              markerEnd="url(#af-arrow-seq-d)"
            />

            <rect
              x="324"
              y="26"
              width="124"
              height="38"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="386"
              y="49"
              textAnchor="middle"
              fontSize="13"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              3 Fenster
            </text>
          </g>

          {/* Trennlinie 1 -> 2 */}
          <line x1="4" y1="88" x2="676" y2="88" stroke="var(--rule)" strokeWidth="1" />

          {/* Abhängigkeit: 3 Fenster -> 5 Dämmung */}
          <path
            d="M 386 64 L 386 139 L 336 139"
            fill="none"
            stroke="var(--oxide)"
            strokeWidth="1"
            markerEnd="url(#af-arrow-dep-d)"
          />
          <text
            x="398"
            y="143"
            fontSize="12.5"
            fontWeight="500"
            fontFamily="var(--font-sans)"
            fill="var(--copper)"
          >
            Späne vor Dämmung
          </text>

          {/* Abschnitt 2: Technik & Dämmung */}
          <text x="4" y="110" fontSize="12.5" fontFamily="var(--font-mono)" fill="var(--ink-soft)">
            Technik &amp; Dämmung
          </text>

          <g>
            <rect
              x="4"
              y="120"
              width="130"
              height="38"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="69"
              y="143"
              textAnchor="middle"
              fontSize="13"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              4 Elektrik
            </text>

            {/* Abhängigkeit: 4 Elektrik -> 5 Dämmung */}
            <line
              x1="134"
              y1="139"
              x2="192"
              y2="139"
              stroke="var(--oxide)"
              strokeWidth="1"
              markerEnd="url(#af-arrow-dep-d)"
            />

            <rect
              x="194"
              y="120"
              width="140"
              height="38"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="264"
              y="143"
              textAnchor="middle"
              fontSize="13"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              5 Dämmung
            </text>
          </g>

          {/* Trennlinie 2 -> 3 */}
          <line x1="4" y1="184" x2="676" y2="184" stroke="var(--rule)" strokeWidth="1" />

          {/* Abhängigkeit: 4 Elektrik -> 7 Wände */}
          <path
            d="M 69 158 L 69 174 L 222 174 L 222 214"
            fill="none"
            stroke="var(--oxide)"
            strokeWidth="1"
            markerEnd="url(#af-arrow-dep-d)"
          />
          <text
            x="234"
            y="177"
            fontSize="12.5"
            fontWeight="500"
            fontFamily="var(--font-sans)"
            fill="var(--copper)"
          >
            Kabel vor Dämmung &amp; Wänden
          </text>

          {/* Abschnitt 3: Innenausbau */}
          <text x="4" y="206" fontSize="12.5" fontFamily="var(--font-mono)" fill="var(--ink-soft)">
            Innenausbau
          </text>

          <g>
            <rect
              x="4"
              y="216"
              width="124"
              height="38"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="66"
              y="239"
              textAnchor="middle"
              fontSize="13"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              6 Boden
            </text>

            <line
              x1="128"
              y1="235"
              x2="156"
              y2="235"
              stroke="var(--ink-soft)"
              strokeWidth="1"
              markerEnd="url(#af-arrow-seq-d)"
            />

            <rect
              x="158"
              y="216"
              width="128"
              height="38"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="222"
              y="239"
              textAnchor="middle"
              fontSize="13"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              7 Wände
            </text>

            <line
              x1="286"
              y1="235"
              x2="314"
              y2="235"
              stroke="var(--ink-soft)"
              strokeWidth="1"
              markerEnd="url(#af-arrow-seq-d)"
            />

            <rect
              x="316"
              y="216"
              width="124"
              height="38"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="378"
              y="239"
              textAnchor="middle"
              fontSize="13"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              8 Möbel
            </text>

            <line
              x1="440"
              y1="235"
              x2="468"
              y2="235"
              stroke="var(--ink-soft)"
              strokeWidth="1"
              markerEnd="url(#af-arrow-seq-d)"
            />

            <rect
              x="470"
              y="216"
              width="124"
              height="38"
              fill="var(--paper)"
              stroke="var(--rule-strong)"
              strokeWidth="1"
            />
            <text
              x="532"
              y="239"
              textAnchor="middle"
              fontSize="13"
              fontFamily="var(--font-sans)"
              fill="var(--ink)"
            >
              9 Küche
            </text>
          </g>
        </svg>

        <figcaption className="border-t border-rule pt-2 text-xs text-ink-soft">
          <span className="font-medium text-copper">Warum die Reihenfolge zählt:</span> Fenster-Ausschnitte
          erzeugen Metallspäne und Leerrohre müssen liegen, bevor Dämmung und Verkleidung den Rohbau
          schließen.
        </figcaption>
      </figure>
    </section>
  );
}
