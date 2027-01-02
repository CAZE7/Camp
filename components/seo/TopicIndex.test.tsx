import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TopicIndex } from './TopicIndex';

describe('TopicIndex', () => {
  it('stapelt Themengruppen vertikal und ordnet mehrzeilige Linklisten in zwei Spalten an', () => {
    render(<TopicIndex topicId="camper-elektrik" />);

    const heading = screen.getByRole('heading', { level: 2, name: 'Alle Themen dieser Übersicht' });
    const groupWrapper = heading.nextElementSibling;
    expect(groupWrapper).not.toBeNull();
    expect(groupWrapper).toHaveClass('space-y-6');
    expect(groupWrapper).not.toHaveClass('md:grid-cols-2');

    const lists = screen.getAllByRole('list');
    expect(lists.length).toBeGreaterThanOrEqual(2);
    for (const list of lists) {
      const items = list.querySelectorAll('li');
      if (items.length > 1) {
        expect(list).toHaveClass('md:grid-cols-2');
        for (const item of items) {
          expect(item).toHaveClass('md:last:odd:col-span-2');
        }
      } else {
        expect(list).not.toHaveClass('md:grid-cols-2');
        for (const item of items) {
          expect(item).not.toHaveClass('md:last:odd:col-span-2');
        }
      }
    }
  });
});
