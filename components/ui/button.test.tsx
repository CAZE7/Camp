import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Button, buttonVariants } from './button';

describe('Button component', () => {
  it('renders correctly with default variant and size', () => {
    render(<Button>Click me</Button>);
    const button = screen.getByRole('button', { name: /click me/i });
    expect(button).toBeInTheDocument();
    expect(button.tagName.toLowerCase()).toBe('button');
    // Default variant & size classes
    expect(button).toHaveClass('bg-primary', 'text-primary-foreground', 'h-11', 'px-4', 'py-2');
  });

  it.each([
    ['default', 'bg-primary text-primary-foreground hover:bg-primary/90'],
    ['destructive', 'bg-destructive text-destructive-foreground hover:bg-destructive/90'],
    ['outline', 'border border-control-border bg-surface-raised text-ink'],
    ['secondary', 'bg-secondary text-secondary-foreground hover:bg-secondary/80'],
    ['ghost', 'text-ink hover:bg-accent hover:text-ink'],
    ['link', 'text-primary underline-offset-4 hover:underline'],
  ] as const)("applies correct classes for variant '%s'", (variant, expectedClasses) => {
    render(<Button variant={variant}>{variant} button</Button>);
    const button = screen.getByRole('button', { name: new RegExp(`${variant} button`, 'i') });
    const expectedClassList = expectedClasses.split(' ');
    expectedClassList.forEach((className) => {
      expect(button).toHaveClass(className);
    });
  });

  it.each([
    ['default', 'h-11 px-4 py-2'],
    ['sm', 'h-11 rounded px-3'],
    ['lg', 'h-12 rounded px-8'],
    ['icon', 'h-11 w-11'],
  ] as const)("applies correct classes for size '%s'", (size, expectedClasses) => {
    render(<Button size={size}>Size {size}</Button>);
    const button = screen.getByRole('button', { name: new RegExp(`size ${size}`, 'i') });
    const expectedClassList = expectedClasses.split(' ');
    expectedClassList.forEach((className) => {
      expect(button).toHaveClass(className);
    });
  });

  it('trägt Aktiv-, Fokus-, Sperr- und Auswahlzustand aus demselben Vertrag (B11)', () => {
    render(
      <Button aria-selected="true" aria-disabled="true">
        Zustände
      </Button>
    );
    const button = screen.getByRole('button', { name: 'Zustände' });

    expect(button).toHaveClass(
      'motion-safe:active:scale-[var(--press-scale)]',
      'motion-safe:duration-[var(--motion-press)]',
      'motion-safe:ease-[var(--ease-out)]',
      'focus-visible:ring-2',
      'aria-selected:ring-2',
      'disabled:opacity-50',
      'aria-disabled:opacity-50'
    );
  });

  it('merges custom className correctly', () => {
    render(<Button className="custom-class my-custom-style">Custom</Button>);
    const button = screen.getByRole('button', { name: /custom/i });
    expect(button).toHaveClass('custom-class', 'my-custom-style', 'bg-primary');
  });

  it('forwards ref correctly to the button element', () => {
    const ref = createRef<HTMLButtonElement>();
    render(<Button ref={ref}>Ref test</Button>);
    expect(ref.current).not.toBeNull();
    expect(ref.current?.tagName.toLowerCase()).toBe('button');
  });

  it('passes additional HTML attributes', () => {
    render(
      <Button data-testid="custom-button" disabled aria-label="Custom Label">
        Disabled
      </Button>
    );
    const button = screen.getByTestId('custom-button');
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-label', 'Custom Label');
  });

  it('omits native disabled, exposes aria-disabled/aria-busy, keeps focus, and suppresses onClick when busy', () => {
    const onClick = vi.fn();
    render(
      <Button busy onClick={onClick}>
        Exportieren
      </Button>
    );
    const button = screen.getByRole('button', { name: 'Exportieren' });

    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAttribute('aria-busy', 'true');

    button.focus();
    expect(document.activeElement).toBe(button);

    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button);
  });

  it('prevents form submission when busy is true on a button without explicit type="button"', () => {
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button busy>Speichern</Button>
      </form>
    );
    const button = screen.getByRole('button', { name: 'Speichern' });

    fireEvent.click(button);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps native disabled and suppresses onClick when both disabled and busy are true', () => {
    const onClick = vi.fn();
    render(
      <Button disabled busy onClick={onClick}>
        Gesperrt
      </Button>
    );
    const button = screen.getByRole('button', { name: 'Gesperrt' });

    expect(button).toBeDisabled();
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(button).not.toHaveAttribute('aria-busy');

    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('preserves explicit aria-disabled and aria-busy attributes when busy is false', () => {
    render(
      <Button busy={false} aria-disabled="true" aria-busy="true">
        Explizit
      </Button>
    );
    const button = screen.getByRole('button', { name: 'Explizit' });

    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAttribute('aria-busy', 'true');
  });
});

describe('buttonVariants function helper', () => {
  it('returns default variant and size classes when called with no options', () => {
    const classes = buttonVariants();
    expect(classes).toContain('bg-primary');
    expect(classes).toContain('h-11');
    expect(classes).toContain('gap-2');
  });

  it('returns specified variant and size classes', () => {
    const classes = buttonVariants({ variant: 'destructive', size: 'lg' });
    expect(classes).toContain('bg-destructive');
    expect(classes).toContain('h-12');
  });
});
