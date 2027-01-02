'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight } from 'lucide-react';

import { FilterStatusLiveRegion } from '@/components/ui/FilterStatusLiveRegion';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { InlineLink } from './InlineLink';
import type { ThumbnailEdgeDomain, ThumbnailNodeGroup, VorlagenThumbnail } from './vorlagenThumbnail';

export type BeispieleFilterId = 'all' | '12v' | '24v' | '48v' | '230v' | 'ebl' | 'powerstation';

export type BeispieleCardLink = {
  href: string;
  label: string;
};

export type BeispieleCardItem = {
  id: string;
  label: string;
  description: string;
  badge: string;
  href: string;
  detailPath: string;
  specStrip: string;
  systemVoltage: 12 | 24 | 48;
  batterySummary: string;
  solarWatts: number | null;
  inverterWatts: number | null;
  dailyEnergyWh: number;
  componentCount: number;
  cableCount: number;
  has230v: boolean;
  isEbl: boolean;
  isPowerstation: boolean;
  thumbnail: VorlagenThumbnail;
  guideLinks: readonly BeispieleCardLink[];
};

const EDGE_STROKE: Record<ThumbnailEdgeDomain, string> = {
  dc: 'var(--wire-dc)',
  'dc-minus': 'var(--wire-dc-minus)',
  ac: 'var(--wire-ac)',
  solar: 'var(--wire-solar)',
};

const NODE_FILL: Record<ThumbnailNodeGroup, string> = {
  source: 'var(--ok)',
  storage: 'var(--oxide)',
  distribution: 'var(--wire-ac)',
  load: 'var(--wire-solar)',
};

const GROUP_LEGEND: readonly { group: ThumbnailNodeGroup; label: string; swatchClass: string }[] = [
  { group: 'source', label: 'Quelle', swatchClass: 'bg-ok' },
  { group: 'storage', label: 'Speicher', swatchClass: 'bg-oxide' },
  { group: 'distribution', label: 'Verteilung', swatchClass: 'bg-wire-ac' },
  { group: 'load', label: 'Verbraucher', swatchClass: 'bg-wire-solar' },
];

function formatDe(value: number): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: 0 });
}

function formatSolar(solarWatts: number | null): string {
  return solarWatts !== null ? `${formatDe(solarWatts)} W` : 'Ohne Solar';
}

function formatAcInverter(item: Pick<BeispieleCardItem, 'inverterWatts' | 'has230v' | 'isEbl'>): string {
  if (item.inverterWatts !== null) return `${formatDe(item.inverterWatts)} W WR`;
  if (item.isEbl) return 'Landstrom (EBL)';
  if (item.has230v) return 'Landstrom';
  return 'Ohne 230 V';
}

function countNodeGroups(thumbnail: VorlagenThumbnail): Record<ThumbnailNodeGroup, number> {
  const counts: Record<ThumbnailNodeGroup, number> = {
    source: 0,
    storage: 0,
    distribution: 0,
    load: 0,
  };
  for (const node of thumbnail.nodes) {
    counts[node.group] += 1;
  }
  return counts;
}

function VorlagenThumbnailSvg({ item }: { item: BeispieleCardItem }) {
  const { thumbnail } = item;
  const label = `Schaltplan-Vorschau ${item.label}: ${item.componentCount} Bauteile und ${item.cableCount} Leitungen`;
  const groupCounts = countNodeGroups(thumbnail);

  return (
    <div className="flex flex-col justify-center">
      <svg
        viewBox={`0 0 ${thumbnail.width} ${thumbnail.height}`}
        role="img"
        aria-label={label}
        className="block h-auto w-full"
      >
        <g aria-hidden="true">
          {thumbnail.edges.map((edge) => (
            <path
              key={edge.id}
              d={edge.d}
              fill="none"
              stroke={EDGE_STROKE[edge.domain]}
              strokeWidth={edge.domain === 'dc-minus' ? 1.25 : 1.75}
              strokeDasharray={edge.domain === 'dc-minus' ? '3 2' : undefined}
              strokeLinecap="square"
              strokeLinejoin="miter"
            />
          ))}
          {thumbnail.nodes.map((node) => (
            <rect
              key={node.id}
              x={node.x}
              y={node.y}
              width={node.w}
              height={node.h}
              rx={2}
              fill={NODE_FILL[node.group]}
            />
          ))}
        </g>
      </svg>
      <div
        aria-label="Legende Schaltplan-Gruppen"
        className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-medium text-ink-soft"
      >
        {GROUP_LEGEND.map((entry) => {
          const count = groupCounts[entry.group];
          return (
            <span key={entry.group} className="inline-flex items-center gap-1.5">
              <span
                className={cn('h-2.5 w-2.5 shrink-0 rounded-[2px]', entry.swatchClass)}
                aria-hidden="true"
              />
              <span>
                {entry.label}
                {count > 0 && (
                  <>
                    {' '}
                    <span className="font-mono tabular-nums">({count})</span>
                  </>
                )}
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

function matchesFilter(item: BeispieleCardItem, filter: BeispieleFilterId): boolean {
  switch (filter) {
    case 'all':
      return true;
    case '12v':
      return item.systemVoltage === 12;
    case '24v':
      return item.systemVoltage === 24;
    case '48v':
      return item.systemVoltage === 48;
    case '230v':
      return item.has230v;
    case 'ebl':
      return item.isEbl;
    case 'powerstation':
      return item.isPowerstation;
  }
}

export function BeispieleGalleryClient({ items }: { items: readonly BeispieleCardItem[] }) {
  const [activeFilter, setActiveFilter] = useState<BeispieleFilterId>('all');
  const [filterAnnouncementSeq, setFilterAnnouncementSeq] = useState(0);

  const filters: readonly { id: BeispieleFilterId; label: string; announcementLabel: string }[] = [
    { id: 'all', label: `Alle (${items.length})`, announcementLabel: 'Alle' },
    { id: '12v', label: '12 V', announcementLabel: '12 V' },
    { id: '24v', label: '24 V', announcementLabel: '24 V' },
    { id: '48v', label: '48 V', announcementLabel: '48 V' },
    { id: '230v', label: 'Mit 230 V', announcementLabel: 'Mit 230 V' },
    { id: 'ebl', label: 'EBL-Nachrüstung', announcementLabel: 'EBL-Nachrüstung' },
    { id: 'powerstation', label: 'Powerstation', announcementLabel: 'Powerstation' },
  ];

  const visibleItems = items.filter((item) => matchesFilter(item, activeFilter));
  const activeFilterLabel = filters.find((filter) => filter.id === activeFilter)?.announcementLabel ?? 'Alle';
  const filterStatusMessage =
    filterAnnouncementSeq > 0
      ? `Filter ${activeFilterLabel}: ${visibleItems.length === 1 ? '1 Vorlage' : `${visibleItems.length} Vorlagen`} angezeigt.`
      : '';

  const handleSelectFilter = (filterId: BeispieleFilterId) => {
    setActiveFilter(filterId);
    setFilterAnnouncementSeq((seq) => seq + 1);
  };

  return (
    <div className="space-y-6 md:space-y-8">
      <FilterStatusLiveRegion
        message={filterStatusMessage}
        announcementKey={filterAnnouncementSeq}
        testId="beispiele-filter-status"
      />
      <div
        role="group"
        aria-label="Vorlagen filtern"
        className="flex flex-wrap items-center gap-1.5 md:gap-2"
      >
        {filters.map((filter) => {
          const active = activeFilter === filter.id;
          return (
            <button
              key={filter.id}
              type="button"
              aria-pressed={active}
              onClick={() => handleSelectFilter(filter.id)}
              className={cn(
                'inline-flex min-h-11 items-center rounded border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide md:px-3.5 md:py-2',
                active
                  ? 'border-ink bg-ink text-paper'
                  : 'border-control-border bg-surface-raised text-ink hover:border-ink'
              )}
            >
              {filter.label}
            </button>
          );
        })}
      </div>

      <div className="divide-y divide-rule border-t border-rule">
        {visibleItems.length === 0 ? (
          <p className="py-8 text-sm text-ink-soft">Keine Vorlage für diesen Filter.</p>
        ) : (
          visibleItems.map((item) => (
            <article
              key={item.id}
              className="grid grid-cols-1 items-start gap-6 py-7 md:py-9 lg:grid-cols-12 lg:gap-10"
            >
              <div className="flex flex-col lg:col-span-7">
                <p className="font-mono text-xs text-ink-soft tabular-nums">
                  <span>{item.badge}</span>
                  <span aria-hidden="true"> · </span>
                  <span>
                    {item.componentCount} Bauteile · {item.cableCount} Leitungen
                  </span>
                </p>
                <h3 className="mt-1.5 text-md font-bold tracking-tight text-ink md:text-lg">{item.label}</h3>
                <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-soft">{item.description}</p>

                <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-5">
                  <div>
                    <dt className="text-xs font-medium text-ink-soft">Spannung</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">
                      {item.systemVoltage} V
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-ink-soft">Batterie</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">
                      {item.batterySummary}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-ink-soft">Solar</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">
                      {formatSolar(item.solarWatts)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-ink-soft">230 V / WR</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">
                      {formatAcInverter(item)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-ink-soft">Tagesbedarf</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">
                      {formatDe(item.dailyEnergyWh)} Wh/Tag
                    </dd>
                  </div>
                </dl>

                {item.guideLinks.length > 0 && (
                  <p className="mt-4 text-xs leading-relaxed text-ink-soft">
                    Passend dazu:{' '}
                    {item.guideLinks.map((guide, idx) => (
                      <span key={guide.href}>
                        {idx > 0 && ' · '}
                        <InlineLink href={guide.href} variant="accent" className="font-medium">
                          {guide.label}
                        </InlineLink>
                      </span>
                    ))}
                  </p>
                )}

                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
                  <Link
                    href={item.href}
                    className={cn(
                      buttonVariants({ variant: 'default', size: 'sm' }),
                      'min-h-11 px-4 text-sm'
                    )}
                  >
                    Im Planer öffnen
                    <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link
                    href={item.detailPath}
                    className="inline-flex min-h-11 items-center text-sm font-semibold text-ink underline underline-offset-4 transition-colors hover:text-copper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
                  >
                    Details &amp; Stückliste
                  </Link>
                </div>
              </div>

              <div className="lg:col-span-5">
                <VorlagenThumbnailSvg item={item} />
              </div>
            </article>
          ))
        )}
      </div>

      <div
        role="region"
        aria-label="Vorlagen im Direktvergleich"
        tabIndex={0}
        className="overflow-x-auto border-t border-rule pt-6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide md:pt-8"
      >
        <table className="w-full min-w-[660px] border-collapse text-left text-xs sm:text-sm">
          <caption className="pb-4 text-left text-md font-bold tracking-tight text-ink">
            Direktvergleich ({visibleItems.length === 1 ? '1 Vorlage' : `${visibleItems.length} Vorlagen`})
          </caption>
          <thead>
            <tr className="border-b border-rule-strong text-xs text-ink-soft">
              <th scope="col" className="py-2.5 pr-4 font-semibold whitespace-nowrap">
                Vorlage
              </th>
              <th scope="col" className="px-3 py-2.5 font-semibold whitespace-nowrap">
                Spannung
              </th>
              <th scope="col" className="px-3 py-2.5 font-semibold whitespace-nowrap">
                Batterie
              </th>
              <th scope="col" className="px-3 py-2.5 font-semibold whitespace-nowrap">
                Solar
              </th>
              <th scope="col" className="px-3 py-2.5 font-semibold whitespace-nowrap">
                230 V / WR
              </th>
              <th scope="col" className="px-3 py-2.5 font-semibold whitespace-nowrap">
                Tagesbedarf
              </th>
              <th scope="col" className="py-2.5 pl-3 text-right font-semibold whitespace-nowrap">
                Planer
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule text-ink-soft">
            {visibleItems.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-4 text-center text-ink-soft">
                  Keine Vorlage für diesen Filter.
                </td>
              </tr>
            ) : (
              visibleItems.map((item) => (
                <tr key={item.id} className="transition-colors hover:bg-surface-panel/60">
                  <th scope="row" className="py-2.5 pr-4 font-semibold whitespace-nowrap text-ink">
                    <Link
                      href={item.detailPath}
                      className="inline-flex min-h-8 items-center underline underline-offset-4 transition-colors hover:text-copper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
                    >
                      {item.label}
                    </Link>
                  </th>
                  <td className="px-3 py-2.5 font-mono whitespace-nowrap text-ink tabular-nums">
                    {item.systemVoltage} V
                  </td>
                  <td className="px-3 py-2.5 font-mono whitespace-nowrap tabular-nums">
                    {item.batterySummary}
                  </td>
                  <td className="px-3 py-2.5 font-mono whitespace-nowrap tabular-nums">
                    {formatSolar(item.solarWatts)}
                  </td>
                  <td className="px-3 py-2.5 font-mono whitespace-nowrap tabular-nums">
                    {formatAcInverter(item)}
                  </td>
                  <td className="px-3 py-2.5 font-mono whitespace-nowrap tabular-nums">
                    {formatDe(item.dailyEnergyWh)} Wh/Tag
                  </td>
                  <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                    <InlineLink
                      href={item.href}
                      variant="accent"
                      className="inline-flex min-h-8 items-center font-semibold"
                    >
                      Öffnen
                    </InlineLink>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
