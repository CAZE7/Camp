import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ResponsiveTableFrame } from './ResponsiveTableFrame';

describe('ResponsiveTableFrame', () => {
  it('erhält Rolle, zugänglichen Namen, tabIndex=0 und zeigt Überschrift samt Wisch-Hinweis', () => {
    const { container } = render(
      <figure>
        <ResponsiveTableFrame
          role="group"
          ariaLabel="Tabelle: Strombelastbarkeit"
          caption="Normquerschnitte nach DIN VDE 0298-4"
          captionAs="figcaption"
        >
          <table>
            <tbody>
              <tr>
                <td>1,5 mm²</td>
                <td>10 A</td>
              </tr>
            </tbody>
          </table>
        </ResponsiveTableFrame>
      </figure>
    );

    const region = screen.getByRole('group', { name: 'Tabelle: Strombelastbarkeit' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region.querySelector('table')).not.toBeNull();
    expect(container.querySelector('figcaption')).toHaveTextContent('Normquerschnitte nach DIN VDE 0298-4');
    expect(screen.getByText('Wischen für alle Spalten')).toBeInTheDocument();
  });

  it('unterstützt role="region" mit aria-labelledby auch ohne sichtbare Überschrift', () => {
    render(
      <div>
        <h3 id="tabelle-titel">Belastbarkeit</h3>
        <ResponsiveTableFrame role="region" ariaLabelledBy="tabelle-titel">
          <table>
            <tbody>
              <tr>
                <td>2,5 mm²</td>
              </tr>
            </tbody>
          </table>
        </ResponsiveTableFrame>
      </div>
    );

    const region = screen.getByRole('region', { name: 'Belastbarkeit' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(screen.getByText('Wischen für alle Spalten')).toBeInTheDocument();
  });

  it('blendet die rechte Verlaufskante bei horizontalem Überlauf ein und am Scroll-Ende aus', () => {
    const { container } = render(
      <ResponsiveTableFrame role="group" ariaLabel="Tabelle: Breit">
        <table>
          <tbody>
            <tr>
              <td>A</td>
              <td>B</td>
              <td>C</td>
              <td>D</td>
            </tr>
          </tbody>
        </table>
      </ResponsiveTableFrame>
    );

    const region = screen.getByRole('group', { name: 'Tabelle: Breit' });
    const fade = container.querySelector('[data-scroll-fade]');
    expect(fade).not.toBeNull();
    expect(fade).toHaveAttribute('aria-hidden', 'true');

    Object.defineProperty(region, 'scrollWidth', { configurable: true, value: 640 });
    Object.defineProperty(region, 'clientWidth', { configurable: true, value: 320 });
    Object.defineProperty(region, 'scrollLeft', { configurable: true, writable: true, value: 0 });

    fireEvent(window, new Event('resize'));
    expect(fade).toHaveAttribute('data-scroll-fade', 'visible');

    region.scrollLeft = 320;
    fireEvent.scroll(region);
    expect(fade).toHaveAttribute('data-scroll-fade', 'hidden');
  });
});
