import type * as React from 'react';
import { ChevronDownIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

type NativeSelectProps = React.ComponentProps<'select'> & {
  wrapperClassName?: string;
};

/**
 * Schlanke, token-konforme Hülle um das native `<select>`-Element.
 *
 * Ersetzt `@base-ui/react/select` auf statischen Auswahlfeldern ohne
 * Portal-Overhead, behält native `combobox`-Semantik, Tastaturbedienung,
 * mobile System-Picker und mindestens 44 px Trefferhöhe (`min-h-11`).
 */
export function NativeSelect({ className, wrapperClassName, children, ...props }: NativeSelectProps) {
  return (
    <div className={cn('relative w-full', wrapperClassName)}>
      <select
        data-slot="native-select"
        className={cn(
          'min-h-11 w-full cursor-pointer appearance-none rounded-none border border-control-border bg-bone py-2 pr-9 pl-2.5 text-sm text-ink transition-colors outline-none hover:border-rule-strong hover:bg-surface-hover focus-visible:border-ink focus-visible:ring-2 focus-visible:ring-ink disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive',
          className
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDownIcon
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
    </div>
  );
}
