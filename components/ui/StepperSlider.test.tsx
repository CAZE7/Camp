import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { StepperSlider } from './StepperSlider';

describe('StepperSlider', () => {
  it('renders slider and decrement/increment buttons with derived accessible names', () => {
    const handleChange = vi.fn();
    render(
      <StepperSlider
        min={5}
        max={30}
        step={0.5}
        value={20}
        onChange={handleChange}
        unit="°C"
        ariaLabel="Innentemperatur"
      />
    );

    expect(screen.getByRole('button', { name: 'Innentemperatur verringern' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Innentemperatur erhöhen' })).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Innentemperatur Schieberegler' })).toBeInTheDocument();
    expect(screen.getByText('20,0°C')).toBeInTheDocument();
  });

  it('formats fractional and thousands values with German locale separators', () => {
    const handleChange = vi.fn();
    const { rerender } = render(
      <StepperSlider
        min={0}
        max={5}
        step={0.1}
        value={1}
        onChange={handleChange}
        unit=" m²"
        ariaLabel="Fensterfläche"
      />
    );
    expect(screen.getByText('1,0 m²')).toBeInTheDocument();

    rerender(
      <StepperSlider
        min={0}
        max={5000}
        step={100}
        value={1500}
        onChange={handleChange}
        unit=" W"
        ariaLabel="Leistung"
      />
    );
    expect(screen.getByText('1.500 W')).toBeInTheDocument();
  });

  it('calls onChange with decremented value when minus button is clicked', () => {
    const handleChange = vi.fn();
    render(
      <StepperSlider
        min={5}
        max={30}
        step={0.5}
        value={20}
        onChange={handleChange}
        ariaLabel="Innentemperatur"
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Innentemperatur verringern' }));
    expect(handleChange).toHaveBeenCalledWith(19.5);
  });

  it('calls onChange with incremented value when plus button is clicked', () => {
    const handleChange = vi.fn();
    render(
      <StepperSlider
        min={5}
        max={30}
        step={0.5}
        value={20}
        onChange={handleChange}
        ariaLabel="Innentemperatur"
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Innentemperatur erhöhen' }));
    expect(handleChange).toHaveBeenCalledWith(20.5);
  });

  it('disables the decrement button when value is equal to min', () => {
    const handleChange = vi.fn();
    render(
      <StepperSlider
        min={5}
        max={30}
        step={1}
        value={5}
        onChange={handleChange}
        ariaLabel="Innentemperatur"
      />
    );

    const decBtn = screen.getByRole('button', { name: 'Innentemperatur verringern' });
    expect(decBtn).toBeDisabled();

    fireEvent.click(decBtn);
    expect(handleChange).not.toHaveBeenCalled();
  });

  it('disables the increment button when value is equal to max', () => {
    const handleChange = vi.fn();
    render(
      <StepperSlider
        min={5}
        max={30}
        step={1}
        value={30}
        onChange={handleChange}
        ariaLabel="Innentemperatur"
      />
    );

    const incBtn = screen.getByRole('button', { name: 'Innentemperatur erhöhen' });
    expect(incBtn).toBeDisabled();

    fireEvent.click(incBtn);
    expect(handleChange).not.toHaveBeenCalled();
  });

  it('calls onChange when range slider is dragged or changed', () => {
    const handleChange = vi.fn();
    render(
      <StepperSlider
        min={5}
        max={30}
        step={1}
        value={15}
        onChange={handleChange}
        ariaLabel="Innentemperatur"
      />
    );

    const slider = screen.getByRole('slider', { name: 'Innentemperatur Schieberegler' });
    fireEvent.change(slider, { target: { value: '25' } });

    expect(handleChange).toHaveBeenCalledWith(25);
  });

  it('trims whitespace in ariaLabel and falls back cleanly for blank strings', () => {
    const handleChange = vi.fn();
    const { rerender } = render(
      <StepperSlider
        min={0}
        max={10}
        step={1}
        value={5}
        onChange={handleChange}
        ariaLabel="  Fensterfläche  "
      />
    );

    expect(screen.getByRole('slider', { name: 'Fensterfläche Schieberegler' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fensterfläche verringern' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fensterfläche erhöhen' })).toBeInTheDocument();

    rerender(<StepperSlider min={0} max={10} step={1} value={5} onChange={handleChange} ariaLabel="   " />);

    expect(screen.getByRole('slider', { name: 'Wert anpassen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Wert verringern' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Wert erhöhen' })).toBeInTheDocument();
  });

  it('marks decorative minus and plus SVG icons as aria-hidden', () => {
    const handleChange = vi.fn();
    const { rerender } = render(
      <StepperSlider
        min={5}
        max={30}
        step={1}
        value={15}
        onChange={handleChange}
        ariaLabel="Innentemperatur"
      />
    );

    const decBtn = screen.getByRole('button', { name: 'Innentemperatur verringern' });
    const incBtn = screen.getByRole('button', { name: 'Innentemperatur erhöhen' });
    const decIcon = decBtn.querySelector('svg');
    const incIcon = incBtn.querySelector('svg');

    expect(decIcon).not.toBeNull();
    expect(decIcon).toHaveAttribute('aria-hidden', 'true');
    expect(incIcon).not.toBeNull();
    expect(incIcon).toHaveAttribute('aria-hidden', 'true');

    rerender(<StepperSlider min={0} max={10} step={1} value={5} onChange={handleChange} ariaLabel="   " />);

    const fallbackDecIcon = screen.getByRole('button', { name: 'Wert verringern' }).querySelector('svg');
    const fallbackIncIcon = screen.getByRole('button', { name: 'Wert erhöhen' }).querySelector('svg');

    expect(fallbackDecIcon).toHaveAttribute('aria-hidden', 'true');
    expect(fallbackIncIcon).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders as a borderless row without a bordered value badge while keeping 44px touch targets', () => {
    const handleChange = vi.fn();
    const { container } = render(
      <StepperSlider
        min={5}
        max={30}
        step={0.5}
        value={20}
        onChange={handleChange}
        unit="°C"
        ariaLabel="Innentemperatur"
      />
    );

    const root = container.firstElementChild as HTMLElement;
    expect(root.className).not.toContain('border-control-border');
    expect(root.className).not.toContain('bg-surface-panel');

    const valueReadout = screen.getByText('20,0°C');
    expect(valueReadout.className).not.toContain('border');
    expect(valueReadout.className).toContain('tabular-nums');

    expect(screen.getByRole('button', { name: 'Innentemperatur verringern' }).className).toContain(
      'min-h-11'
    );
    expect(screen.getByRole('button', { name: 'Innentemperatur erhöhen' }).className).toContain('min-h-11');
  });
});
