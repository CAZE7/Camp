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

const NODE_ACCENT: Record<ThumbnailNodeGroup, string> = {
  source: 'var(--wire-solar)',
  storage: 'var(--oxide)',
  distribution: 'var(--rule-strong)',
  load: 'var(--ok)',
};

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

function VorlagenThumbnailSvg({ item }: { item: BeispieleCardItem }) {
  const { thumbnail } = item;
  const label = `Schaltplan-Vorschau ${item.label}: ${item.componentCount} Bauteile und ${item.cableCount} Leitungen`;

  return (
    <div className="mt-1.5 overflow-hidden rounded border border-rule bg-surface-sheet md:mt-3">
      <svg
        viewBox={`0 0 ${thumbnail.width} ${thumbnail.height}`}
        role="img"
        aria-label={label}
        className="block h-[72px] w-full sm:h-28"
      >
        <g aria-hidden="true">
          {thumbnail.edges.map((edge) => (
            <path
              key={edge.id}
              d={edge.d}
              fill="none"
              stroke={EDGE_STROKE[edge.domain]}
              strokeWidth={edge.domain === 'dc-minus' ? 1.15 : 1.5}
              strokeDasharray={edge.domain === 'dc-minus' ? '3 2' : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {thumbnail.nodes.map((node) => (
            <g key={node.id}>
              <rect
                x={node.x}
                y={node.y}
                width={node.w}
                height={node.h}
                rx={2}
                fill="var(--surface-raised)"
                stroke={node.group === 'storage' ? 'var(--oxide)' : 'var(--rule-strong)'}
                strokeWidth={node.group === 'storage' ? 1.2 : 0.9}
              />
              <rect x={node.x} y={node.y} width={2.5} height={node.h} rx={1} fill={NODE_ACCENT[node.group]} />
              <text
                x={node.x + node.w / 2 + 1}
                y={node.y + node.h / 2 + 2.2}
                textAnchor="middle"
                fontFamily="var(--font-mono)"
                fontSize={6.5}
                fontWeight={600}
                fill="var(--text-high)"
              >
                {node.tag}
              </text>
            </g>
          ))}
        </g>
      </svg>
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
    <div className="space-y-3.5 md:space-y-6">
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

      <div
        role="region"
        aria-label="Vorlagen im Direktvergleich"
        tabIndex={0}
        className="overflow-x-auto rounded border border-rule bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
      >
        <table className="w-full min-w-[660px] border-collapse text-left text-xs sm:text-sm">
          <caption className="border-b border-rule bg-surface-panel px-2.5 py-1.5 text-left font-mono text-xs text-ink-soft sm:px-3 sm:py-2">
            Direktvergleich ({visibleItems.length === 1 ? '1 Vorlage' : `${visibleItems.length} Vorlagen`})
          </caption>
          <thead>
            <tr className="border-b border-rule bg-surface-panel text-ink">
              <th scope="col" className="px-2.5 py-1.5 font-semibold whitespace-nowrap sm:px-3 sm:py-2">
                Vorlage
              </th>
              <th scope="col" className="px-2.5 py-1.5 font-semibold whitespace-nowrap sm:px-3 sm:py-2">
                Spannung
              </th>
              <th scope="col" className="px-2.5 py-1.5 font-semibold whitespace-nowrap sm:px-3 sm:py-2">
                Batterie
              </th>
              <th scope="col" className="px-2.5 py-1.5 font-semibold whitespace-nowrap sm:px-3 sm:py-2">
                Solar
              </th>
              <th scope="col" className="px-2.5 py-1.5 font-semibold whitespace-nowrap sm:px-3 sm:py-2">
                230 V / WR
              </th>
              <th scope="col" className="px-2.5 py-1.5 font-semibold whitespace-nowrap sm:px-3 sm:py-2">
                Tagesbedarf
              </th>
              <th scope="col" className="px-2.5 py-1.5 font-semibold whitespace-nowrap sm:px-3 sm:py-2">
                Planer
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule text-ink-soft">
            {visibleItems.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-3 text-center text-ink-soft">
                  Keine Vorlage für diesen Filter.
                </td>
              </tr>
            ) : (
              visibleItems.map((item) => (
                <tr key={item.id} className="hover:bg-surface-panel">
                  <th
                    scope="row"
                    className="px-2.5 py-1 font-medium whitespace-nowrap text-ink sm:px-3 sm:py-1.5"
                  >
                    <Link
                      href={item.detailPath}
                      className="inline-flex min-h-7 items-center underline underline-offset-4 transition-colors hover:text-copper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
                    >
                      {item.label}
                    </Link>
                  </th>
                  <td className="px-2.5 py-1 font-mono whitespace-nowrap text-ink tabular-nums sm:px-3 sm:py-1.5">
                    {item.systemVoltage} V
                  </td>
                  <td className="px-2.5 py-1 font-mono whitespace-nowrap tabular-nums sm:px-3 sm:py-1.5">
                    {item.batterySummary}
                  </td>
                  <td className="px-2.5 py-1 font-mono whitespace-nowrap tabular-nums sm:px-3 sm:py-1.5">
                    {formatSolar(item.solarWatts)}
                  </td>
                  <td className="px-2.5 py-1 font-mono whitespace-nowrap tabular-nums sm:px-3 sm:py-1.5">
                    {formatAcInverter(item)}
                  </td>
                  <td className="px-2.5 py-1 font-mono whitespace-nowrap tabular-nums sm:px-3 sm:py-1.5">
                    {formatDe(item.dailyEnergyWh)} Wh/Tag
                  </td>
                  <td className="px-2.5 py-1 whitespace-nowrap sm:px-3 sm:py-1.5">
                    <InlineLink
                      href={item.href}
                      variant="accent"
                      className="inline-flex min-h-7 items-center font-medium"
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

      <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-5">
        {visibleItems.map((item) => (
          <article
            key={item.id}
            className="flex flex-col justify-between rounded border border-rule bg-surface-raised p-2.5 sm:p-4 md:p-5"
          >
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 font-mono text-xs text-ink-soft tabular-nums">
                <span>{item.badge}</span>
                <span>
                  {item.componentCount} Bauteile · {item.cableCount} Leitungen
                </span>
              </div>
              <h3 className="mt-0.5 text-base font-bold text-ink md:mt-1 md:text-lg">{item.label}</h3>
              <p className="mt-0.5 text-xs leading-snug text-ink-soft sm:mt-1 sm:text-sm sm:leading-relaxed">
                {item.description}
              </p>

              <VorlagenThumbnailSvg item={item} />

              <dl className="mt-1.5 grid grid-cols-3 gap-x-2 gap-y-0.5 rounded border border-rule bg-surface-panel px-2 py-1.5 text-xs leading-tight md:mt-3 md:gap-x-3 md:gap-y-2 md:p-2.5">
                <div>
                  <dt className="text-ink-soft">Spannung</dt>
                  <dd className="font-mono font-medium text-ink tabular-nums">{item.systemVoltage} V</dd>
                </div>
                <div>
                  <dt className="text-ink-soft">Batterie</dt>
                  <dd className="font-mono font-medium text-ink tabular-nums">{item.batterySummary}</dd>
                </div>
                <div>
                  <dt className="text-ink-soft">Solar</dt>
                  <dd className="font-mono font-medium text-ink tabular-nums">
                    {formatSolar(item.solarWatts)}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-soft">230 V / WR</dt>
                  <dd className="font-mono font-medium text-ink tabular-nums">{formatAcInverter(item)}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-ink-soft">Tagesbedarf</dt>
                  <dd className="font-mono font-medium text-ink tabular-nums">
                    {formatDe(item.dailyEnergyWh)} Wh/Tag
                  </dd>
                </div>
              </dl>

              {item.guideLinks.length > 0 && (
                <p className="mt-1.5 text-xs leading-snug text-ink-soft md:mt-2.5">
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
            </div>

            <div className="mt-2 flex items-center justify-between gap-2 border-t border-rule pt-2 md:mt-3.5 md:pt-3">
              <Link
                href={item.href}
                className={cn(
                  buttonVariants({ variant: 'default', size: 'sm' }),
                  'h-9 px-2.5 text-xs sm:h-11 sm:px-3 sm:text-sm'
                )}
              >
                Im Planer öffnen
                <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href={item.detailPath}
                className="inline-flex min-h-9 items-center text-xs font-medium text-ink-soft underline underline-offset-4 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide sm:min-h-11 sm:text-sm"
              >
                Details &amp; Stückliste
              </Link>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
