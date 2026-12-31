import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Tooltip, TooltipProvider } from './Tooltip';

describe('Tooltip', () => {
  it('rendert das Popup im Portal auf document.body bei Fokus und schließt es mit Escape ohne Fokusverlust', () => {
    render(
      <TooltipProvider delay={0}>
        <div data-testid="clipping-container" style={{ overflow: 'hidden' }}>
          <Tooltip content="Rückgängig (Strg+Z)">
            <button type="button" data-testid="trigger-btn">
              Rückgängig
            </button>
          </Tooltip>
        </div>
      </TooltipProvider>
    );

    const trigger = screen.getByTestId('trigger-btn');
    const container = screen.getByTestId('clipping-container');

    fireEvent.focus(trigger);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Rückgängig (Strg+Z)');
    expect(container.contains(tooltip)).toBe(false);
    expect(document.body.contains(tooltip)).toBe(true);

    trigger.focus();
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('bleibt beim Wechsel des Zeigers vom Auslöser auf das Tooltip-Popup geöffnet', () => {
    render(
      <TooltipProvider delay={0} closeDelay={0}>
        <Tooltip content="Weitere Aktionen" delay={0}>
          <button type="button" data-testid="hover-btn">
            Mehr
          </button>
        </Tooltip>
      </TooltipProvider>
    );

    const trigger = screen.getByTestId('hover-btn');
    fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
    fireEvent.mouseEnter(trigger);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Weitere Aktionen');

    fireEvent.mouseLeave(trigger, { relatedTarget: tooltip });
    fireEvent.mouseEnter(tooltip);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
  });

  it('zeigt den Tooltip auch für nativ deaktivierte Knöpfe über den Wrapper an', () => {
    render(
      <TooltipProvider delay={0}>
        <Tooltip content="Nur im Elektrikplan verfügbar" delay={0}>
          <button type="button" disabled data-testid="disabled-btn">
            Kabelplan
          </button>
        </Tooltip>
      </TooltipProvider>
    );

    const button = screen.getByTestId('disabled-btn');
    expect(button).toBeDisabled();
    const wrapper = button.parentElement;
    expect(wrapper?.tagName).toBe('SPAN');

    if (wrapper) {
      fireEvent.pointerEnter(wrapper, { pointerType: 'mouse' });
      fireEvent.mouseEnter(wrapper);
    }

    expect(screen.getByRole('tooltip')).toHaveTextContent('Nur im Elektrikplan verfügbar');
  });

  it('registriert den Hover-Wrapper neu, wenn ein Knopf dynamisch von aktiv auf deaktiviert wechselt', () => {
    const { rerender } = render(
      <TooltipProvider delay={0}>
        <Tooltip content="Aktiv" delay={0}>
          <button type="button" data-testid="dynamic-btn">
            Aktion
          </button>
        </Tooltip>
      </TooltipProvider>
    );

    rerender(
      <TooltipProvider delay={0}>
        <Tooltip content="Nur im Elektrikplan verfügbar" delay={0}>
          <button type="button" disabled data-testid="dynamic-btn">
            Aktion
          </button>
        </Tooltip>
      </TooltipProvider>
    );

    const button = screen.getByTestId('dynamic-btn');
    expect(button).toBeDisabled();
    const wrapper = button.parentElement;
    expect(wrapper?.tagName).toBe('SPAN');

    if (wrapper) {
      fireEvent.pointerEnter(wrapper, { pointerType: 'mouse' });
      fireEvent.mouseEnter(wrapper);
    }

    expect(screen.getByRole('tooltip')).toHaveTextContent('Nur im Elektrikplan verfügbar');
  });

  it('rendert das Kind unverändert, wenn kein Tooltip-Text übergeben wird', () => {
    render(
      <TooltipProvider>
        <Tooltip content="">
          <button type="button" data-testid="plain-btn">
            Ohne Hinweis
          </button>
        </Tooltip>
      </TooltipProvider>
    );

    const button = screen.getByTestId('plain-btn');
    fireEvent.focus(button);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });
});
