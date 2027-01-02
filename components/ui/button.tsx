import type * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded text-sm font-medium ring-offset-background transition-colors motion-safe:transition-[color,background-color,border-color,text-decoration-color,fill,stroke,opacity,box-shadow,scale] motion-safe:duration-[var(--motion-press)] motion-safe:ease-[var(--ease-out)] motion-safe:active:scale-[var(--press-scale)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-selected:ring-2 aria-selected:ring-ring aria-selected:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline:
          'border border-control-border bg-surface-raised text-ink hover:bg-surface-hover hover:text-ink',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost: 'text-ink hover:bg-accent hover:text-ink',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-11 px-4 py-2',
        sm: 'h-11 rounded px-3',
        lg: 'h-12 rounded px-8',
        icon: 'h-11 w-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export type ButtonProps = React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    busy?: boolean;
  };

function Button({
  className,
  variant,
  size,
  busy,
  disabled,
  onClick,
  'aria-disabled': ariaDisabled,
  'aria-busy': ariaBusy,
  ...props
}: ButtonProps) {
  const isBusy = Boolean(busy) && !disabled;

  return (
    <button
      className={cn(buttonVariants({ variant, size, className }))}
      disabled={disabled}
      aria-disabled={isBusy ? true : ariaDisabled}
      aria-busy={isBusy ? true : ariaBusy}
      onClick={busy || disabled ? (event) => event.preventDefault() : onClick}
      {...props}
    />
  );
}

export { Button, buttonVariants };
