'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight } from 'lucide-react';

import { FilterStatusLiveRegion } from '@/components/ui/FilterStatusLiveRegion';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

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
  has230v: boolean;
  isEbl: boolean;
  isPowerstation: boolean;
  guideLinks: readonly BeispieleCardLink[];
};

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
    <div>
      <FilterStatusLiveRegion
        message={filterStatusMessage}
        announcementKey={filterAnnouncementSeq}
        testId="beispiele-filter-status"
      />
      <div role="group" aria-label="Vorlagen filtern" className="mb-6 flex flex-wrap items-center gap-2">
        {filters.map((filter) => {
          const active = activeFilter === filter.id;
          return (
            <button
              key={filter.id}
              type="button"
              aria-pressed={active}
              onClick={() => handleSelectFilter(filter.id)}
              className={cn(
                'inline-flex min-h-11 items-center rounded border px-3.5 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide',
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

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {visibleItems.map((item) => (
          <article
            key={item.id}
            className="flex flex-col justify-between rounded border border-rule bg-surface-raised p-6"
          >
            <div>
              <p className="font-mono text-xs text-ink-soft tabular-nums">{item.badge}</p>
              <h3 className="mt-2 text-lg font-bold text-ink">{item.label}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">{item.description}</p>

              <div className="mt-4 rounded border border-rule bg-surface-panel px-3 py-2 font-mono text-xs text-ink tabular-nums">
                {item.specStrip}
              </div>

              {item.guideLinks.length > 0 && (
                <p className="mt-3 text-xs leading-relaxed text-ink-soft">
                  Passend dazu:{' '}
                  {item.guideLinks.map((guide, idx) => (
                    <span key={guide.href}>
                      {idx > 0 && ' · '}
                      <Link
                        href={guide.href}
                        className="font-medium text-copper underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
                      >
                        {guide.label}
                      </Link>
                    </span>
                  ))}
                </p>
              )}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4">
              <Link href={item.href} className={buttonVariants({ variant: 'default', size: 'sm' })}>
                Im Planer öffnen
                <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href={item.detailPath}
                className="inline-flex min-h-11 items-center text-sm font-medium text-ink-soft underline underline-offset-4 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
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
