import { vorlagenKennwerte, type BeispielVorlageId } from './beispielAusVorlage';
import {
  buildBeispielSchaltplan,
  SCHALTPLAN_DOMAENEN,
  type SchaltplanDomaine,
} from './beispielSchaltplanGeometrie';

/**
 * Serverseitige Schaltplan-Vorschau und Kennwerte-Leiste für die acht
 * Beispielseiten (`/beispiele/[slug]/`), eingebunden im `afterHeader`-Slot
 * von `SeoPage`.
 *
 * Bewusst reine Server-Komponente (kein `'use client'`, kein React Flow,
 * kein dagre/elkjs): Das Skriptbudget bleibt unter 660 KiB und die
 * Topologie entspricht direkt `TEMPLATES_DICT`.
 */

function formatIntDe(value: number): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: 0 });
}

function buildSpecItems(templateId: BeispielVorlageId): readonly { label: string; value: string }[] {
  const k = vorlagenKennwerte(templateId);
  const acSummary =
    k.inverterWatts !== null
      ? `${formatIntDe(k.inverterWatts)} W WR`
      : k.has230v
        ? 'Landstrom (230 V)'
        : 'Ohne 230 V';

  return [
    { label: 'Systemspannung', value: `${k.systemVoltage} V` },
    { label: k.isPowerstation ? 'Speicher' : 'Bordbatterie', value: k.batterySummary },
    { label: 'Solar', value: k.solarWatts !== null ? `${formatIntDe(k.solarWatts)} Wp` : 'Ohne Solar' },
    { label: '230 V / WR', value: acSummary },
    { label: 'Tagesbedarf', value: `${formatIntDe(k.dailyEnergyWh)} Wh/Tag` },
    { label: 'Bauteile', value: `${k.componentCount}` },
    { label: 'Leitungen', value: `${k.cableCount}` },
  ];
}

function domainLegendText(domains: readonly SchaltplanDomaine[]): string {
  return domains.map((domain) => SCHALTPLAN_DOMAENEN[domain].label).join(', ');
}

export function BeispielSchaltplanVorschau({
  templateId,
  title,
}: {
  templateId: BeispielVorlageId;
  title: string;
}) {
  const geometry = buildBeispielSchaltplan(templateId);
  const specItems = buildSpecItems(templateId);
  const kennwerte = vorlagenKennwerte(templateId);

  const headingId = 'schaltplan-vorschau-titel';
  const svgTitleId = `schaltplan-svg-titel-${templateId}`;
  const svgDescId = `schaltplan-svg-beschreibung-${templateId}`;
  const minSvgWidthPx = geometry.nodes.length >= 12 ? 760 : 600;

  const svgDescription = [
    `Schematische Übersicht der Vorlage „${title}“ mit ${kennwerte.systemVoltage}-V-Bordnetz (${kennwerte.batterySummary}),`,
    `${kennwerte.componentCount} Bauteilen und ${kennwerte.cableCount} Leitungen`,
    `in den Bereichen ${domainLegendText(geometry.activeDomains)}.`,
    'Alle Einzelwerte zu Querschnitten, Längen und Sicherungen stehen in den Tabellen darunter.',
  ].join(' ');

  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div>
          <p className="kicker">Schaltplan und Kennwerte</p>
          <h2 id={headingId} className="h2 mt-1">
            Schaltplan-Vorschau und Eckdaten
          </h2>
        </div>
        <p className="caption-xs font-mono text-ink-soft">
          {kennwerte.systemVoltage} V · {kennwerte.componentCount} Bauteile · {kennwerte.cableCount} Leitungen
        </p>
      </div>

      {/* Kompakte Werkstatt-Kennwerte-Leiste (Schriftfeld) */}
      <dl
        aria-label="Technische Eckdaten der Vorlage"
        className="grid grid-cols-2 gap-px overflow-hidden rounded border border-rule bg-rule sm:grid-cols-3 lg:grid-cols-7"
      >
        {specItems.map((item) => (
          <div
            key={item.label}
            className="bg-surface-panel px-3 py-2.5 last:col-span-2 sm:last:col-span-3 lg:last:col-span-1"
          >
            <dt className="text-xs font-medium text-ink-soft">{item.label}</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold text-ink">{item.value}</dd>
          </div>
        ))}
      </dl>

      {/* Koordinatenbasierte SVG-Schaltplan-Vorschau im tastaturfokussierbaren Scrollrahmen */}
      <figure className="space-y-2.5">
        <div
          role="group"
          aria-label={`Schaltplan-Vorschau: ${title} (horizontal scrollbar)`}
          tabIndex={0}
          className="overflow-x-auto rounded border border-rule bg-surface-canvas p-2 focus-visible:ring-2 focus-visible:ring-oxide focus-visible:outline-none focus-visible:ring-inset md:p-3"
        >
          <svg
            role="img"
            aria-labelledby={svgTitleId}
            aria-describedby={svgDescId}
            viewBox={geometry.viewBox}
            width={geometry.width}
            height={geometry.height}
            style={{ minWidth: `${minSvgWidthPx}px` }}
            className="block h-auto w-full"
          >
            <title id={svgTitleId}>Schaltplan-Vorschau: {title}</title>
            <desc id={svgDescId}>{svgDescription}</desc>

            {/* Orthogonale Leitungen nach Domäne (Farb-Token + Strichmuster) */}
            <g fill="none" strokeLinecap="square" strokeLinejoin="miter">
              {geometry.edges.map((edge) => {
                const style = SCHALTPLAN_DOMAENEN[edge.domain];
                const start = edge.points[0];
                const end = edge.points[edge.points.length - 1];
                return (
                  <g key={edge.id} data-edge-id={edge.id} data-wire-domain={edge.domain}>
                    <path
                      d={edge.path}
                      stroke={style.strokeToken}
                      strokeWidth={2.25}
                      strokeDasharray={style.dashArray}
                    />
                    {start && <circle cx={start.x} cy={start.y} r={3} fill={style.strokeToken} />}
                    {end && <circle cx={end.x} cy={end.y} r={3} fill={style.strokeToken} />}
                  </g>
                );
              })}
            </g>

            {/* Technische Bauteil-Blöcke */}
            <g>
              {geometry.nodes.map((block) => (
                <g key={block.id} data-node-id={block.id}>
                  <rect
                    x={block.x}
                    y={block.y}
                    width={block.width}
                    height={block.height}
                    rx={3}
                    ry={3}
                    fill="var(--surface-raised)"
                    stroke="var(--rule-strong)"
                    strokeWidth={1.25}
                  />
                  <line
                    x1={block.x + 1}
                    y1={block.y + 26}
                    x2={block.x + block.width - 1}
                    y2={block.y + 26}
                    stroke="var(--rule)"
                    strokeWidth={1}
                  />
                  <text
                    x={block.x + 10}
                    y={block.y + 18}
                    fill="var(--text-high)"
                    fontSize={12}
                    fontWeight={600}
                    fontFamily="var(--font-sans)"
                  >
                    {block.label}
                  </text>
                  <text
                    x={block.x + 10}
                    y={block.y + 43}
                    fill="var(--text-med)"
                    fontSize={12}
                    fontFamily="var(--font-mono)"
                  >
                    {block.rating}
                  </text>
                </g>
              ))}
            </g>
          </svg>
        </div>

        {/* Kompakte Leitungs-Legende und Sprunglinks zu den Tabellen */}
        <figcaption className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-rule pt-2.5 text-xs text-ink-soft">
          <ul
            aria-label="Legende der Leitungsbereiche"
            className="flex flex-wrap items-center gap-x-4 gap-y-1.5"
          >
            {geometry.activeDomains.map((domain) => {
              const style = SCHALTPLAN_DOMAENEN[domain];
              return (
                <li key={domain} className="inline-flex items-center gap-2">
                  <svg width="26" height="8" viewBox="0 0 26 8" aria-hidden="true" className="shrink-0">
                    <line
                      x1="1"
                      y1="4"
                      x2="25"
                      y2="4"
                      stroke={style.strokeToken}
                      strokeWidth="2.5"
                      strokeDasharray={style.dashArray}
                    />
                  </svg>
                  <span className="font-medium text-ink">{style.label}</span>
                </li>
              );
            })}
          </ul>

          <nav aria-label="Direkt zu den Tabellen" className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a
              href="#bauteile"
              className="font-medium text-ink underline decoration-rule-strong underline-offset-4 hover:decoration-oxide focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
            >
              Zur Bauteilliste
            </a>
            <a
              href="#verkabelung"
              className="font-medium text-ink underline decoration-rule-strong underline-offset-4 hover:decoration-oxide focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
            >
              Zur Leitungsliste
            </a>
          </nav>
        </figcaption>
      </figure>
    </section>
  );
}
