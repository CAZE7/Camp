import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FilterStatusLiveRegion, formatPoliteLiveRegionMessage } from './FilterStatusLiveRegion';

describe('formatPoliteLiveRegionMessage', () => {
  it('returns empty string unchanged for empty base messages', () => {
    expect(formatPoliteLiveRegionMessage('', '')).toBe('');
    expect(formatPoliteLiveRegionMessage('', null)).toBe('');
  });

  it('alternates a non-breaking space marker when the same message repeats', () => {
    const base = 'Filter 24 V: 1 Vorlage angezeigt.';
    const first = formatPoliteLiveRegionMessage(base, '');
    const second = formatPoliteLiveRegionMessage(base, first);
    const third = formatPoliteLiveRegionMessage(base, second);

    expect(first).toBe(base);
    expect(second).toBe(`${base}\u00A0`);
    expect(third).toBe(base);
  });
});

describe('FilterStatusLiveRegion', () => {
  it('mounts a persistent sr-only polite status region with empty text on initial render', () => {
    render(<FilterStatusLiveRegion message="Filter Alle: 8 Vorlagen angezeigt." testId="filter-status" />);

    const region = screen.getByTestId('filter-status');
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveAttribute('aria-atomic', 'true');
    expect(region).toHaveClass('sr-only');
    expect(region).toHaveTextContent('');
  });

  it('announces updated messages after initial mount', () => {
    const { rerender } = render(
      <FilterStatusLiveRegion message="Filter Alle: 8 Vorlagen angezeigt." testId="filter-status" />
    );

    const region = screen.getByTestId('filter-status');
    expect(region.textContent).toBe('');

    rerender(<FilterStatusLiveRegion message="Filter 24 V: 1 Vorlage angezeigt." testId="filter-status" />);
    expect(region.textContent).toBe('Filter 24 V: 1 Vorlage angezeigt.');
  });

  it('triggers a DOM text update on repeated identical messages when announcementKey changes', () => {
    const { rerender } = render(
      <FilterStatusLiveRegion message="" announcementKey={0} testId="filter-status" />
    );

    const region = screen.getByTestId('filter-status');
    expect(region.textContent).toBe('');

    rerender(
      <FilterStatusLiveRegion
        message="Filter Warnungen: 0 Leitungen angezeigt."
        announcementKey={1}
        testId="filter-status"
      />
    );
    expect(region.textContent).toBe('Filter Warnungen: 0 Leitungen angezeigt.');

    rerender(
      <FilterStatusLiveRegion
        message="Filter Warnungen: 0 Leitungen angezeigt."
        announcementKey={2}
        testId="filter-status"
      />
    );
    expect(region.textContent).toBe('Filter Warnungen: 0 Leitungen angezeigt.\u00A0');

    rerender(
      <FilterStatusLiveRegion
        message="Filter Warnungen: 0 Leitungen angezeigt."
        announcementKey={3}
        testId="filter-status"
      />
    );
    expect(region.textContent).toBe('Filter Warnungen: 0 Leitungen angezeigt.');
  });

  it('merges custom className while preserving sr-only', () => {
    render(<FilterStatusLiveRegion message="" testId="filter-status" className="custom-status" />);
    const region = screen.getByTestId('filter-status');
    expect(region).toHaveClass('sr-only', 'custom-status');
  });
});
