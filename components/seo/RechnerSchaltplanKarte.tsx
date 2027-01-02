import { RECHNER_LEISTE, type RechnerEintrag } from '@/lib/seo/rechnerLeiste';

/**
 * components/seo/RechnerSchaltplanKarte.tsx — Statische, datengetriebene
 * SVG-Systemübersicht der 12-V-Camper-Elektrik für `/rechner/`.
 *
 * Reine Server-Komponente ohne Client-JavaScript: Jeder Knoten verlinkt über
 * native SVG-Anker (`<a href=...>`) direkt auf den zugehörigen Rechner aus
 * `lib/seo/rechnerLeiste.ts`, bleibt ohne Hydration bedienbar und ist für
 * Crawler im Roh-HTML sichtbar. Alle Farben kommen aus den CSS-Tokens in
 * `app/globals.css` (hell und dunkel kontrastgeprüft).
 */

type CircuitNodeSpec = {
  readonly id: string;
  readonly href: string;
  readonly title: string;
  readonly subtitle: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly accent?: boolean;
};

function requireRechner(href: string): RechnerEintrag {
  const entry = RECHNER_LEISTE.find((item) => item.href === href);
  if (!entry) {
    throw new Error(`Unbekannte Rechner-Route in RECHNER_LEISTE: ${href}`);
  }
  return entry;
}

const LADEBOOSTER = requireRechner('/rechner/ladebooster/');
const BATTERIE = requireRechner('/rechner/batteriekapazitaet/');
const SOLAR = requireRechner('/rechner/solaranlage/');
const KABEL = requireRechner('/camper-elektrik/kabelquerschnitt/');
const SPANNUNGSABFALL = requireRechner('/rechner/spannungsabfall-12v/');
const WECHSELRICHTER = requireRechner('/rechner/wechselrichter/');

export const CIRCUIT_MAP_NODES: readonly CircuitNodeSpec[] = [
  {
    id: 'lichtmaschine',
    href: LADEBOOSTER.href,
    title: 'Lichtmaschine',
    subtitle: '12 V · Fahrzeug',
    x: 16,
    y: 26,
    width: 148,
    height: 60,
  },
  {
    id: 'ladebooster',
    href: LADEBOOSTER.href,
    title: LADEBOOSTER.label,
    subtitle: 'DC-DC-Ladestrom',
    x: 204,
    y: 26,
    width: 152,
    height: 60,
  },
  {
    id: 'solaranlage',
    href: SOLAR.href,
    title: SOLAR.label,
    subtitle: 'PV · MPPT-Ertrag',
    x: 204,
    y: 134,
    width: 152,
    height: 60,
  },
  {
    id: 'batterie',
    href: BATTERIE.href,
    title: BATTERIE.label,
    subtitle: '12 V · Speicher',
    x: 404,
    y: 78,
    width: 156,
    height: 64,
    accent: true,
  },
  {
    id: 'kabelquerschnitt',
    href: KABEL.href,
    title: KABEL.label,
    subtitle: 'mm² & Sicherung',
    x: 608,
    y: 26,
    width: 156,
    height: 60,
  },
  {
    id: 'spannungsabfall',
    href: SPANNUNGSABFALL.href,
    title: SPANNUNGSABFALL.label,
    subtitle: 'ΔU · Leitung prüfen',
    x: 796,
    y: 26,
    width: 168,
    height: 60,
  },
  {
    id: 'wechselrichter',
    href: WECHSELRICHTER.href,
    title: WECHSELRICHTER.label,
    subtitle: '230 V · Spitze & DC',
    x: 608,
    y: 134,
    width: 184,
    height: 60,
  },
];

export function RechnerSchaltplanKarte() {
  return (
    <section
      aria-labelledby="rechner-schaltplan-titel"
      className="border-y border-rule bg-bone py-5"
      data-testid="rechner-circuit-map"
    >
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 px-4 md:px-6">
        <div>
          <h2 id="rechner-schaltplan-titel" className="panel-title">
            12-V-Systemübersicht
          </h2>
          <p className="caption-xs mt-1 text-ink-soft">
            Bauteil im Schaltschema wählen, um direkt den passenden Elektro-Rechner zu öffnen.
          </p>
        </div>
        <span className="font-mono text-xs text-ink-soft tabular-nums">12 V DC · Solar · 230 V AC</span>
      </div>

      <div className="overflow-x-auto px-4 pb-1 md:px-6">
        <svg
          viewBox="0 0 980 220"
          className="block h-auto w-full min-w-[720px]"
          aria-labelledby="rechner-schaltplan-titel"
        >
          <defs>
            <marker
              id="circuit-arrow"
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M 0 1 L 7 4 L 0 7 z" fill="var(--rule-strong)" />
            </marker>
          </defs>

          {/* Leitungsverbindungen */}
          <g fill="none" strokeWidth="1.5" strokeLinecap="square" strokeLinejoin="miter">
            {/* Lichtmaschine -> Ladebooster */}
            <path d="M 164 56 H 201" stroke="var(--wire-dc)" markerEnd="url(#circuit-arrow)" />
            {/* Ladebooster -> Batterie */}
            <path d="M 356 56 H 380 V 100 H 401" stroke="var(--wire-dc)" markerEnd="url(#circuit-arrow)" />
            {/* Solaranlage -> Batterie */}
            <path
              d="M 356 164 H 380 V 120 H 401"
              stroke="var(--wire-solar)"
              markerEnd="url(#circuit-arrow)"
            />
            {/* Batterie -> Kabelquerschnitt */}
            <path d="M 560 100 H 584 V 56 H 605" stroke="var(--wire-dc)" markerEnd="url(#circuit-arrow)" />
            {/* Kabelquerschnitt -> Spannungsabfall */}
            <path d="M 764 56 H 793" stroke="var(--wire-dc)" markerEnd="url(#circuit-arrow)" />
            {/* Batterie -> Wechselrichter */}
            <path d="M 560 120 H 584 V 164 H 605" stroke="var(--wire-ac)" markerEnd="url(#circuit-arrow)" />
          </g>

          {/* Anschluss-Knotenpunkte */}
          <g fill="var(--rule-strong)">
            <circle cx="380" cy="100" r="2.5" />
            <circle cx="380" cy="120" r="2.5" />
            <circle cx="584" cy="100" r="2.5" />
            <circle cx="584" cy="120" r="2.5" />
          </g>

          {/* Leitungsbeschriftungen */}
          <g fontFamily="var(--font-mono)" fontSize="12" fill="var(--text-med)">
            <text x="16" y="18">
              Fahrtstrom (DC)
            </text>
            <text x="204" y="210">
              Solar-Ladung (PV)
            </text>
            <text x="608" y="18">
              12-V-Verteilung
            </text>
            <text x="608" y="210">
              230-V-Wechselrichter
            </text>
          </g>

          {/* Interaktive Bauteil-Knoten */}
          {CIRCUIT_MAP_NODES.map((block) => (
            <a key={block.id} href={block.href} className="group cursor-pointer focus:outline-none">
              <rect
                x={block.x}
                y={block.y}
                width={block.width}
                height={block.height}
                rx="2"
                fill="var(--surface-raised)"
                stroke={block.accent ? 'var(--oxide)' : 'var(--rule-strong)'}
                strokeWidth={block.accent ? '1.75' : '1.25'}
                className="transition-colors group-hover:stroke-oxide group-focus-visible:stroke-oxide group-focus-visible:stroke-[2.5]"
              />
              <text
                x={block.x + 12}
                y={block.y + 26}
                fontFamily="var(--font-sans)"
                fontSize="13"
                fontWeight="600"
                fill="var(--text-high)"
                className="transition-colors group-hover:fill-oxide"
              >
                {block.title}
              </text>
              <text
                x={block.x + 12}
                y={block.y + 45}
                fontFamily="var(--font-mono)"
                fontSize="12"
                fill="var(--text-med)"
              >
                {block.subtitle}
              </text>
            </a>
          ))}
        </svg>
      </div>
    </section>
  );
}
