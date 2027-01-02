import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HeizungSeoContent } from './HeizungSeoContent';

describe('HeizungSeoContent', () => {
  it('omits raw source paths, applies tabular-nums to numeric cells, and provides mobile scroll cues', () => {
    const { container } = render(<HeizungSeoContent />);

    // No raw source code path leaked into visible DOM
    expect(container.textContent).not.toContain('lib/heizlast.ts');
    expect(
      screen.getByText('Verwendete thermodynamische Konstanten des Berechnungsmodells.')
    ).toBeInTheDocument();

    // Numeric cells in both tables use tabular-nums
    const tables = container.querySelectorAll('table');
    expect(tables).toHaveLength(2);

    const constantValueCells = tables[0]!.querySelectorAll('tbody tr td:nth-child(2)');
    expect(constantValueCells.length).toBeGreaterThan(0);
    for (const cell of constantValueCells) {
      expect(cell.className).toContain('tabular-nums');
    }

    const catalogMinCells = tables[1]!.querySelectorAll('tbody tr td:nth-child(3)');
    const catalogMaxCells = tables[1]!.querySelectorAll('tbody tr td:nth-child(4)');
    expect(catalogMinCells.length).toBeGreaterThan(0);
    for (const cell of [...catalogMinCells, ...catalogMaxCells]) {
      expect(cell.className).toContain('tabular-nums');
    }

    // Mobile horizontal scroll cues exist for both tables
    const cueConstants = screen.getByTestId('heizung-table-scroll-cue-constants');
    const cueCatalog = screen.getByTestId('heizung-table-scroll-cue-catalog');
    expect(cueConstants.className).toContain('sm:hidden');
    expect(cueCatalog.className).toContain('sm:hidden');
  });
});
