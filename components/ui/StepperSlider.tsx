'use client';

import type React from 'react';
import { Minus, Plus } from 'lucide-react';
import { formatFixedDe } from '@/components/nodes/formatNumber';
import { cn } from '@/lib/utils';

interface StepperSliderProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  className?: string;
  unit?: string;
  ariaLabel: string;
}

export function StepperSlider({
  min,
  max,
  step = 1,
  value,
  onChange,
  className,
  unit = '',
  ariaLabel,
}: StepperSliderProps) {
  const normalizedLabel = ariaLabel.trim();
  const sliderAriaLabel = normalizedLabel ? `${normalizedLabel} Schieberegler` : 'Wert anpassen';
  const decrementAriaLabel = normalizedLabel ? `${normalizedLabel} verringern` : 'Wert verringern';
  const incrementAriaLabel = normalizedLabel ? `${normalizedLabel} erhöhen` : 'Wert erhöhen';

  const handleDecrement = () => {
    const newValue = Math.max(min, value - step);
    onChange(newValue);
  };

  const handleIncrement = () => {
    const newValue = Math.min(max, value + step);
    onChange(newValue);
  };

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChange(Number(e.target.value));
  };

  return (
    // Designkonzept 2026-10 (Touch & Knöpfe): offene, rahmenlose Zeile ohne
    // Karte-in-Karte-Kasten; 44-px-Trefferflächen für Tasten und Regler.
    <div className={cn('flex w-full items-center gap-3 py-1', className)}>
      <button
        type="button"
        onClick={handleDecrement}
        disabled={value <= min}
        className="flex h-11 min-h-11 w-11 min-w-11 touch-manipulation items-center justify-center rounded border border-control-border bg-surface-raised text-ink-soft transition-colors hover:bg-oxide/10 hover:text-oxide active:scale-95 disabled:opacity-40 disabled:hover:bg-surface-raised disabled:hover:text-ink-soft"
        aria-label={decrementAriaLabel}
      >
        <Minus size={18} aria-hidden="true" />
      </button>

      <div className="flex flex-1 flex-col items-center justify-center gap-0.5 px-1">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={handleSliderChange}
          aria-label={sliderAriaLabel}
          className="range-slider w-full"
        />
        <span className="caption-xs font-mono font-medium text-ink-soft tabular-nums select-none">
          {formatFixedDe(value, step < 1 ? 1 : 0)}
          {unit}
        </span>
      </div>

      <button
        type="button"
        onClick={handleIncrement}
        disabled={value >= max}
        className="flex h-11 min-h-11 w-11 min-w-11 touch-manipulation items-center justify-center rounded border border-control-border bg-surface-raised text-ink-soft transition-colors hover:bg-oxide/10 hover:text-oxide active:scale-95 disabled:opacity-40 disabled:hover:bg-surface-raised disabled:hover:text-ink-soft"
        aria-label={incrementAriaLabel}
      >
        <Plus size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
