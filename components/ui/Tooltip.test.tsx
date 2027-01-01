import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Tooltip, TooltipProvider } from './Tooltip';

describe('Tooltip', () => {
  it('rendert das Popup im Portal auf document.body bei Fokus, verknüpft aria-describedby und schließt es mit Escape ohne Fokusverlust', () => {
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

    expect(trigger).not.toHaveAttribute('aria-describedby');

    fireEvent.focus(trigger);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Rückgängig (Strg+Z)');
    expect(tooltip.id).not.toBe('');
    expect(trigger).toHaveAttribute('aria-describedby', tooltip.id);
    expect(container.contains(tooltip)).toBe(false);
    expect(document.body.contains(tooltip)).toBe(true);

    trigger.focus();
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(trigger).not.toHaveAttribute('aria-describedby');
    expect(trigger).toHaveFocus();
  });

  it('entfernt aria-describedby beim Blur und behält bestehende aria-describedby-Tokens bei', async () => {
    render(
      <TooltipProvider delay={0}>
        <p id="helper-hint">Hilfetext</p>
        <Tooltip content="Tastenkürzel Strg+S">
          <button type="button" data-testid="merged-btn" aria-describedby="helper-hint">
            Speichern
          </button>
        </Tooltip>
      </TooltipProvider>
    );

    const trigger = screen.getByTestId('merged-btn');
    expect(trigger).toHaveAttribute('aria-describedby', 'helper-hint');

    fireEvent.focus(trigger);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.id).not.toBe('');
    expect(trigger).toHaveAttribute('aria-describedby', `helper-hint ${tooltip.id}`);

    fireEvent.blur(trigger);

    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
    expect(trigger).toHaveAttribute('aria-describedby', 'helper-hint');
  });

  it('synchronisiert aria-describedby im kontrollierten Modus und bei disabled={true}', () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <TooltipProvider delay={0}>
        <Tooltip content="Kontrollierter Hinweis" open={false} onOpenChange={onOpenChange}>
          <button type="button" data-testid="controlled-btn">
            Aktion
          </button>
        </Tooltip>
      </TooltipProvider>
    );

    const trigger = screen.getByTestId('controlled-btn');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(trigger).not.toHaveAttribute('aria-describedby');

    fireEvent.focus(trigger);
    expect(onOpenChange).toHaveBeenCalledWith(true, expect.anything());
    expect(trigger).not.toHaveAttribute('aria-describedby');

    rerender(
      <TooltipProvider delay={0}>
        <Tooltip content="Kontrollierter Hinweis" open onOpenChange={onOpenChange}>
          <button type="button" data-testid="controlled-btn">
            Aktion
          </button>
        </Tooltip>
      </TooltipProvider>
    );

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.id).not.toBe('');
    expect(trigger).toHaveAttribute('aria-describedby', tooltip.id);

    rerender(
      <TooltipProvider delay={0}>
        <Tooltip content="Kontrollierter Hinweis" open disabled onOpenChange={onOpenChange}>
          <button type="button" data-testid="controlled-btn">
            Aktion
          </button>
        </Tooltip>
      </TooltipProvider>
    );

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(trigger).not.toHaveAttribute('aria-describedby');
  });

  it('unterstützt defaultOpen und räumt aria-describedby bei Wechsel auf disabled={true} auf', () => {
    const { rerender } = render(
      <TooltipProvider delay={0}>
        <Tooltip content="Standardmäßig offen" defaultOpen>
          <button type="button" data-testid="default-open-btn">
            Hinweis
          </button>
        </Tooltip>
      </TooltipProvider>
    );

    const trigger = screen.getByTestId('default-open-btn');
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.id).not.toBe('');
    expect(trigger).toHaveAttribute('aria-describedby', tooltip.id);

    rerender(
      <TooltipProvider delay={0}>
        <Tooltip content="Standardmäßig offen" defaultOpen disabled>
          <button type="button" data-testid="default-open-btn">
            Hinweis
          </button>
        </Tooltip>
      </TooltipProvider>
    );

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(trigger).not.toHaveAttribute('aria-describedby');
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

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Nur im Elektrikplan verfügbar');
    expect(tooltip.id).not.toBe('');
    expect(wrapper).toHaveAttribute('aria-describedby', tooltip.id);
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
