'use client';

import * as React from 'react';
import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip';

import { cn } from '@/lib/utils';

export function TooltipProvider({
  delay = 250,
  closeDelay = 0,
  timeout = 400,
  ...props
}: TooltipPrimitive.Provider.Props) {
  return <TooltipPrimitive.Provider delay={delay} closeDelay={closeDelay} timeout={timeout} {...props} />;
}

interface TooltipTriggerChildProps {
  disabled?: boolean;
  className?: string;
  'aria-describedby'?: string;
}

interface TooltipProps {
  content?: React.ReactNode;
  children: React.ReactElement<TooltipTriggerChildProps>;
  side?: TooltipPrimitive.Positioner.Props['side'];
  sideOffset?: number;
  align?: TooltipPrimitive.Positioner.Props['align'];
  collisionPadding?: number;
  disabled?: boolean;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: TooltipPrimitive.Root.Props['onOpenChange'];
  delay?: number;
  closeDelay?: number;
  triggerWrapperClassName?: string;
  className?: string;
}

function mergeAriaDescribedBy(
  existing: string | undefined,
  tooltipId: string,
  isOpen: boolean
): string | undefined {
  if (!isOpen) {
    return existing;
  }
  const tokens = existing ? existing.trim().split(/\s+/).filter(Boolean) : [];
  if (tokens.includes(tooltipId)) {
    return existing;
  }
  return [...tokens, tooltipId].join(' ');
}

export function Tooltip({
  content,
  children,
  side = 'bottom',
  sideOffset = 6,
  align = 'center',
  collisionPadding = 8,
  disabled = false,
  open,
  defaultOpen,
  onOpenChange,
  delay,
  closeDelay,
  triggerWrapperClassName,
  className,
}: TooltipProps) {
  const tooltipId = React.useId();
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(Boolean(defaultOpen));
  const isControlled = open !== undefined;
  const isOpen = !disabled && (isControlled ? open : uncontrolledOpen);

  const handleOpenChange = React.useCallback<NonNullable<TooltipPrimitive.Root.Props['onOpenChange']>>(
    (nextOpen, eventDetails) => {
      onOpenChange?.(nextOpen, eventDetails);
      if (!isControlled && !eventDetails.isCanceled) {
        setUncontrolledOpen(nextOpen);
      }
    },
    [isControlled, onOpenChange]
  );

  if (content === undefined || content === null || content === '') {
    return children;
  }

  const isChildDisabled = Boolean(children.props.disabled);
  const describedBy = mergeAriaDescribedBy(children.props['aria-describedby'], tooltipId, isOpen);
  const triggerElement =
    describedBy !== children.props['aria-describedby']
      ? React.cloneElement(children, { 'aria-describedby': describedBy })
      : children;

  return (
    <TooltipPrimitive.Root
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={handleOpenChange}
      disabled={disabled}
      disableHoverablePopup={false}
    >
      {isChildDisabled ? (
        <TooltipPrimitive.Trigger
          key="disabled"
          delay={delay}
          closeDelay={closeDelay}
          aria-describedby={isOpen ? tooltipId : undefined}
          render={<span className={cn('inline-flex', triggerWrapperClassName)} />}
        >
          {children}
        </TooltipPrimitive.Trigger>
      ) : (
        <TooltipPrimitive.Trigger
          key="enabled"
          delay={delay}
          closeDelay={closeDelay}
          render={triggerElement}
        />
      )}
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Positioner
          side={side}
          sideOffset={sideOffset}
          align={align}
          collisionPadding={collisionPadding}
          className="z-popover"
        >
          <TooltipPrimitive.Popup
            id={tooltipId}
            role="tooltip"
            data-slot="tooltip-popup"
            className={cn(
              'max-w-[calc(100vw-16px)] rounded-[4px] border border-[var(--rule)] bg-[var(--surface-raised)] px-1.5 py-0.5 font-mono text-xs leading-4 whitespace-nowrap text-[var(--text-high)] shadow-sm transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-reduce:transition-none',
              className
            )}
          >
            {content}
          </TooltipPrimitive.Popup>
        </TooltipPrimitive.Positioner>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
