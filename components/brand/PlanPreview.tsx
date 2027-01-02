import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

import { TEMPLATES_DICT } from '@/components/planner/templates';
import { leitungsTabelle, vorlagenKennwerte } from '@/components/seo/beispielAusVorlage';
import { cn } from '@/lib/utils';

/**
 * components/brand/PlanPreview.tsx — datengetriebene Schaltplan-Vorschau aus
 * der Vorlage „Autarker Kastenwagen“ (`TEMPLATES_DICT.kastenwagen`).
 *
 * Bewusst als Zero-JS-Server-Komponente mit Inline-SVG (kein Rasterbild,
 * kompatibel mit `ContentImage.test.tsx` und Static Export `./out`). Alle
 * Kennwerte, Querschnitte, Längen und Sicherungen stammen direkt aus dem
 * Vorlagen-Graphen und `beispielAusVorlage.ts`.
 *
 * Farbgrenze (`canvasColourGuard.test.ts`): Verwendet ausschließlich
 * semantische Oberflächen- und Text-Tokens aus `app/globals.css` — keine
 * Canvas-Leiterfarben (`--wire-*` / `--de-wire-*`).
 */

function de(value: number): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: 1 });
}

function cellText(cell: string | { text: string } | undefined): string | undefined {
  if (typeof cell === 'string') return cell;
  if (cell && typeof cell.text === 'string') return cell.text;
  return undefined;
}

function getKastenwagenTemplate() {
  const template = TEMPLATES_DICT.kastenwagen;
  if (!template) {
    throw new Error('PlanPreview: Vorlage "kastenwagen" fehlt in TEMPLATES_DICT.');
  }
  return template;
}

function getNodeNumber(nodeId: string, key: string): number {
  const node = getKastenwagenTemplate().nodes.find((item) => item.id === nodeId);
  const data = (node?.data ?? {}) as Record<string, unknown>;
  const value = data[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`PlanPreview: Knoten "${nodeId}" hat kein Zahlenfeld "${key}".`);
  }
  return value;
}

function getEdgeCallout(edgeId: string): {
  crossSection: string;
  length: string;
  fuse: string;
  fuseShort: string;
} {
  const template = getKastenwagenTemplate();
  const index = template.edges.findIndex((item) => item.id === edgeId);
  const edge = index >= 0 ? template.edges[index] : undefined;
  const tableRow = index >= 0 ? leitungsTabelle('kastenwagen').rows[index] : undefined;
  if (!edge?.data || !tableRow) {
    throw new Error(`PlanPreview: Kante "${edgeId}" fehlt in TEMPLATES_DICT.kastenwagen.`);
  }
  return {
    length: cellText(tableRow[1]) ?? `${de(edge.data.length ?? 0)} m`,
    crossSection: cellText(tableRow[2]) ?? `${de(edge.data.crossSection ?? 0)} mm²`,
    fuse: cellText(tableRow[3]) ?? '–',
    fuseShort: edge.data.fuseSize !== undefined ? `${de(edge.data.fuseSize)} A` : '–',
  };
}

export function PlanPreview({ className }: { className?: string }) {
  const specs = vorlagenKennwerte('kastenwagen');
  const solarWatts = getNodeNumber('solar-1', 'watts');
  const starterAh = getNodeNumber('starter-1', 'capacity');
  const batteryVoltage = getNodeNumber('battery-1', 'nominalVoltage');
  const mpptAmps = getNodeNumber('charger-1', 'amps');
  const dcdcAmps = getNodeNumber('charger-2', 'amps');
  const busbarRating = getNodeNumber('busbar-plus', 'rating');
  const fuseboxRating = getNodeNumber('fusebox-1', 'rating');
  const fridgeWatts = getNodeNumber('cons-fridge', 'watts');
  const inverterWatts = getNodeNumber('inverter-1', 'continuousPower');

  const solarEdge = getEdgeCallout('e-solar-charger');
  const starterEdge = getEdgeCallout('e-starter-dcdc');
  const dcdcBusbarEdge = getEdgeCallout('e-dcdc-busbar');
  const battPlusEdge = getEdgeCallout('e-batt-plus');
  const busbarFuseEdge = getEdgeCallout('e-busbar-fuse');
  const fridgeEdge = getEdgeCallout('e-fuse-fridge');
  const inverterEdge = getEdgeCallout('e-busbar-inv-plus');

  return (
    <figure className={cn('flex flex-col gap-2.5', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-rule pt-2.5 text-xs">
        <span className="font-mono font-medium text-ink">Vorlage: Autarker Kastenwagen</span>
        <span className="font-mono text-ink-soft tabular-nums">
          {specs.systemVoltage} V · {specs.batterySummary} · {de(solarWatts)} W Solar
        </span>
      </div>

      <svg
        viewBox="0 0 420 236"
        role="img"
        aria-labelledby="plan-preview-title plan-preview-desc"
        className="block h-auto w-full rounded border border-rule"
      >
        <title id="plan-preview-title">Schaltplan-Vorschau: Autarker Kastenwagen</title>
        <desc id="plan-preview-desc">
          Auszug aus der Planer-Vorlage Autarker Kastenwagen ({specs.componentCount} Bauteile,{' '}
          {specs.cableCount} Leitungen) mit {specs.batterySummary}-Bordbatterie, {de(solarWatts)} W Solar,{' '}
          {de(dcdcAmps)} A Ladebooster, {de(inverterWatts)} W Wechselrichter sowie berechneten
          Kabelquerschnitten und Sicherungen.
        </desc>

        {/* Zeichenblatt-Hintergrund & dezentes Hilfsraster */}
        <rect x="0" y="0" width="420" height="236" fill="var(--surface-sheet)" />
        <line x1="0" y1="68" x2="420" y2="68" stroke="var(--sheet-rule)" strokeWidth="0.6" />
        <line x1="0" y1="138" x2="420" y2="138" stroke="var(--sheet-rule)" strokeWidth="0.6" />
        <line x1="134" y1="0" x2="134" y2="210" stroke="var(--sheet-rule)" strokeWidth="0.6" />
        <line x1="286" y1="0" x2="286" y2="210" stroke="var(--sheet-rule)" strokeWidth="0.6" />

        {/* Leitungen (orthogonale Trassen aus dem Vorlagen-Graphen) */}
        {/* Solar -> MPPT */}
        <line x1="106" y1="35" x2="162" y2="35" stroke="var(--text-med)" strokeWidth="1.5" />
        {/* Starter -> Ladebooster */}
        <line x1="106" y1="103" x2="162" y2="103" stroke="var(--text-med)" strokeWidth="1.5" />
        {/* MPPT -> Plus-Busbar */}
        <polyline
          points="258,35 270,35 270,162 258,162"
          fill="none"
          stroke="var(--text-med)"
          strokeWidth="1.4"
        />
        {/* Ladebooster -> Plus-Busbar */}
        <line x1="210" y1="124" x2="210" y2="154" stroke="var(--text-med)" strokeWidth="1.5" />
        {/* Bordbatterie -> Plus-Busbar (Hauptleitung) */}
        <line x1="106" y1="178" x2="162" y2="178" stroke="var(--oxide)" strokeWidth="2.2" />
        {/* Plus-Busbar -> Sicherungskasten */}
        <polyline
          points="258,172 292,172 292,35 314,35"
          fill="none"
          stroke="var(--text-med)"
          strokeWidth="1.5"
        />
        {/* Sicherungskasten -> 12V Verbraucher */}
        <line x1="336" y1="56" x2="336" y2="82" stroke="var(--text-med)" strokeWidth="1.5" />
        {/* Plus-Busbar -> Wechselrichter */}
        <line x1="258" y1="186" x2="314" y2="186" stroke="var(--oxide)" strokeWidth="1.8" />

        {/* Anschlusspunkte */}
        <circle cx="106" cy="35" r="2.2" fill="var(--text-med)" />
        <circle cx="162" cy="35" r="2.2" fill="var(--text-med)" />
        <circle cx="106" cy="103" r="2.2" fill="var(--text-med)" />
        <circle cx="162" cy="103" r="2.2" fill="var(--text-med)" />
        <circle cx="106" cy="178" r="2.5" fill="var(--oxide)" />
        <circle cx="162" cy="178" r="2.5" fill="var(--oxide)" />
        <circle cx="258" cy="186" r="2.5" fill="var(--oxide)" />
        <circle cx="314" cy="186" r="2.5" fill="var(--oxide)" />
        <circle cx="314" cy="35" r="2.2" fill="var(--text-med)" />

        {/* Spalte 1: Quellen & Bordbatterie */}
        <g>
          <rect
            x="8"
            y="14"
            width="98"
            height="42"
            rx="3"
            fill="var(--surface-raised)"
            stroke="var(--rule-strong)"
            strokeWidth="1"
          />
          <text
            x="16"
            y="31"
            fontSize="9.5"
            fontWeight="600"
            fontFamily="var(--font-sans)"
            fill="var(--text-high)"
          >
            Solarmodul
          </text>
          <text x="16" y="45" fontSize="8.5" fontFamily="var(--font-mono)" fill="var(--text-med)">
            {de(solarWatts)} W PV
          </text>
        </g>

        <g>
          <rect
            x="8"
            y="82"
            width="98"
            height="42"
            rx="3"
            fill="var(--surface-raised)"
            stroke="var(--rule-strong)"
            strokeWidth="1"
          />
          <text
            x="16"
            y="99"
            fontSize="9.5"
            fontWeight="600"
            fontFamily="var(--font-sans)"
            fill="var(--text-high)"
          >
            Starterbatterie
          </text>
          <text x="16" y="113" fontSize="8.5" fontFamily="var(--font-mono)" fill="var(--text-med)">
            {de(starterAh)} Ah AGM
          </text>
        </g>

        <g>
          <rect
            x="8"
            y="154"
            width="98"
            height="48"
            rx="3"
            fill="var(--surface-raised)"
            stroke="var(--control-border)"
            strokeWidth="1.2"
          />
          <rect x="8" y="154" width="3.5" height="48" rx="1" fill="var(--oxide)" />
          <text
            x="18"
            y="171"
            fontSize="9.5"
            fontWeight="600"
            fontFamily="var(--font-sans)"
            fill="var(--text-high)"
          >
            Bordbatterie
          </text>
          <text x="18" y="185" fontSize="8.5" fontFamily="var(--font-mono)" fill="var(--text-high)">
            {specs.batterySummary}
          </text>
          <text x="18" y="196" fontSize="7.5" fontFamily="var(--font-mono)" fill="var(--text-med)">
            {de(batteryVoltage)} V · BMS
          </text>
        </g>

        {/* Spalte 2: Ladetechnik & Sammelschiene */}
        <g>
          <rect
            x="162"
            y="14"
            width="96"
            height="42"
            rx="3"
            fill="var(--surface-raised)"
            stroke="var(--rule-strong)"
            strokeWidth="1"
          />
          <text
            x="170"
            y="31"
            fontSize="9.5"
            fontWeight="600"
            fontFamily="var(--font-sans)"
            fill="var(--text-high)"
          >
            MPPT-Regler
          </text>
          <text x="170" y="45" fontSize="8.5" fontFamily="var(--font-mono)" fill="var(--text-med)">
            {de(mpptAmps)} A Ladestrom
          </text>
        </g>

        <g>
          <rect
            x="162"
            y="82"
            width="96"
            height="42"
            rx="3"
            fill="var(--surface-raised)"
            stroke="var(--rule-strong)"
            strokeWidth="1"
          />
          <text
            x="170"
            y="99"
            fontSize="9.5"
            fontWeight="600"
            fontFamily="var(--font-sans)"
            fill="var(--text-high)"
          >
            Ladebooster
          </text>
          <text x="170" y="113" fontSize="8.5" fontFamily="var(--font-mono)" fill="var(--text-med)">
            {de(dcdcAmps)} A DC-DC
          </text>
        </g>

        <g>
          <rect
            x="162"
            y="154"
            width="96"
            height="48"
            rx="3"
            fill="var(--surface-raised)"
            stroke="var(--control-border)"
            strokeWidth="1.2"
          />
          <text
            x="170"
            y="173"
            fontSize="9.5"
            fontWeight="600"
            fontFamily="var(--font-sans)"
            fill="var(--text-high)"
          >
            Plus-Busbar
          </text>
          <text x="170" y="188" fontSize="8.5" fontFamily="var(--font-mono)" fill="var(--text-med)">
            {de(busbarRating)} A Verteiler
          </text>
        </g>

        {/* Spalte 3: Absicherung & Verbraucher */}
        <g>
          <rect
            x="314"
            y="14"
            width="98"
            height="42"
            rx="3"
            fill="var(--surface-raised)"
            stroke="var(--rule-strong)"
            strokeWidth="1"
          />
          <text
            x="322"
            y="31"
            fontSize="9.5"
            fontWeight="600"
            fontFamily="var(--font-sans)"
            fill="var(--text-high)"
          >
            Sicherungskasten
          </text>
          <text x="322" y="45" fontSize="8.5" fontFamily="var(--font-mono)" fill="var(--text-med)">
            {de(fuseboxRating)} A MIDI
          </text>
        </g>

        <g>
          <rect
            x="314"
            y="82"
            width="98"
            height="42"
            rx="3"
            fill="var(--surface-raised)"
            stroke="var(--rule-strong)"
            strokeWidth="1"
          />
          <text
            x="322"
            y="99"
            fontSize="9.5"
            fontWeight="600"
            fontFamily="var(--font-sans)"
            fill="var(--text-high)"
          >
            12-V-Kreise
          </text>
          <text x="322" y="113" fontSize="8.5" fontFamily="var(--font-mono)" fill="var(--text-med)">
            Kühlschrank {de(fridgeWatts)} W
          </text>
        </g>

        <g>
          <rect
            x="314"
            y="154"
            width="98"
            height="48"
            rx="3"
            fill="var(--surface-raised)"
            stroke="var(--rule-strong)"
            strokeWidth="1"
          />
          <text
            x="322"
            y="173"
            fontSize="9.5"
            fontWeight="600"
            fontFamily="var(--font-sans)"
            fill="var(--text-high)"
          >
            Wechselrichter
          </text>
          <text x="322" y="188" fontSize="8.5" fontFamily="var(--font-mono)" fill="var(--text-med)">
            {de(inverterWatts)} W · 230 V
          </text>
        </g>

        {/* Berechnete Leitungsbeschriftungen aus leitungsTabelle('kastenwagen') */}
        {/* Solar -> MPPT */}
        <text
          x="134"
          y="28"
          textAnchor="middle"
          fontSize="8"
          fontWeight="600"
          fontFamily="var(--font-mono)"
          fill="var(--text-high)"
        >
          {solarEdge.crossSection}
        </text>
        <text
          x="134"
          y="47"
          textAnchor="middle"
          fontSize="7.5"
          fontFamily="var(--font-mono)"
          fill="var(--text-med)"
        >
          {solarEdge.length} · {solarEdge.fuseShort}
        </text>

        {/* Starter -> Ladebooster */}
        <text
          x="134"
          y="96"
          textAnchor="middle"
          fontSize="8"
          fontWeight="600"
          fontFamily="var(--font-mono)"
          fill="var(--text-high)"
        >
          {starterEdge.crossSection}
        </text>
        <text
          x="134"
          y="115"
          textAnchor="middle"
          fontSize="7.5"
          fontFamily="var(--font-mono)"
          fill="var(--text-med)"
        >
          {starterEdge.length} · {starterEdge.fuseShort}
        </text>

        {/* Ladebooster -> Busbar */}
        <text x="215" y="142" fontSize="7.5" fontFamily="var(--font-mono)" fill="var(--text-med)">
          {dcdcBusbarEdge.crossSection}
        </text>

        {/* Bordbatterie -> Busbar */}
        <text
          x="134"
          y="171"
          textAnchor="middle"
          fontSize="8"
          fontWeight="600"
          fontFamily="var(--font-mono)"
          fill="var(--oxide)"
        >
          {battPlusEdge.crossSection}
        </text>
        <text
          x="134"
          y="191"
          textAnchor="middle"
          fontSize="7.5"
          fontFamily="var(--font-mono)"
          fill="var(--text-high)"
        >
          {battPlusEdge.fuse}
        </text>

        {/* Busbar -> Sicherungskasten (Pill auf vertikaler Trasse) */}
        <rect
          x="266"
          y="88"
          width="46"
          height="26"
          rx="2"
          fill="var(--surface-panel)"
          stroke="var(--rule)"
          strokeWidth="0.8"
        />
        <text
          x="289"
          y="99"
          textAnchor="middle"
          fontSize="7.5"
          fontWeight="600"
          fontFamily="var(--font-mono)"
          fill="var(--text-high)"
        >
          {busbarFuseEdge.crossSection}
        </text>
        <text
          x="289"
          y="110"
          textAnchor="middle"
          fontSize="7"
          fontFamily="var(--font-mono)"
          fill="var(--text-med)"
        >
          {busbarFuseEdge.fuse}
        </text>

        {/* Sicherungskasten -> 12V Verbraucher */}
        <text x="342" y="72" fontSize="7.5" fontFamily="var(--font-mono)" fill="var(--text-med)">
          {fridgeEdge.crossSection} · {fridgeEdge.length}
        </text>

        {/* Busbar -> Wechselrichter */}
        <text
          x="286"
          y="179"
          textAnchor="middle"
          fontSize="8"
          fontWeight="600"
          fontFamily="var(--font-mono)"
          fill="var(--oxide)"
        >
          {inverterEdge.crossSection}
        </text>
        <text
          x="286"
          y="199"
          textAnchor="middle"
          fontSize="7.5"
          fontFamily="var(--font-mono)"
          fill="var(--text-high)"
        >
          {inverterEdge.fuse}
        </text>

        {/* Fußzeile im Schaltplanblatt */}
        <line x1="0" y1="212" x2="420" y2="212" stroke="var(--rule)" strokeWidth="1" />
        <text x="10" y="227" fontSize="8" fontFamily="var(--font-mono)" fill="var(--text-med)">
          Tagesbedarf: {de(specs.dailyEnergyWh)} Wh/Tag
        </text>
        <text
          x="410"
          y="227"
          textAnchor="end"
          fontSize="8"
          fontFamily="var(--font-mono)"
          fill="var(--text-med)"
        >
          {specs.componentCount} Bauteile · {specs.cableCount} Leitungen
        </text>
      </svg>

      <figcaption className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs leading-relaxed text-ink-soft">
        <span>
          Beispielvorlage <strong className="font-semibold text-ink">Autarker Kastenwagen</strong> —
          Querschnitt, Länge und Absicherung direkt aus dem Plan.
        </span>
        <Link
          href="/planer/?template=kastenwagen"
          className="inline-flex items-center gap-1 font-medium text-oxide underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
        >
          Vorlage im Planer öffnen
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </figcaption>
    </figure>
  );
}
