import type * as React from 'react';
import Link from 'next/link';

import { cn } from '@/lib/utils';

export type InlineLinkVariant = 'neutral' | 'accent';

export type InlineLinkProps = Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  href: string;
  children: React.ReactNode;
  variant?: InlineLinkVariant;
  external?: boolean;
};

const BASE_CLASSES = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide';

const VARIANT_CLASSES: Record<InlineLinkVariant, string> = {
  neutral: 'underline underline-offset-2 hover:text-ink',
  accent: 'text-copper underline underline-offset-4',
};

/**
 * Gemeinsamer Fließtext-Link mit dauerhafter Unterstreichung (WCAG 2.2 SC 1.4.1 / G182)
 * und einheitlichem Tastatur-Fokusring (`outline-oxide`).
 *
 * Interne Ziele nutzen `next/link`; externe `https://`-/`http://`-Ziele rendern
 * ein natives `<a>` mit `rel="nofollow noopener noreferrer"` und `target="_blank"`.
 */
export function InlineLink({
  href,
  children,
  variant = 'neutral',
  className,
  external,
  rel,
  target,
  ...rest
}: InlineLinkProps) {
  const classes = cn(BASE_CLASSES, VARIANT_CLASSES[variant], className);
  const isExternal = external ?? (href.startsWith('https://') || href.startsWith('http://'));

  if (isExternal) {
    return (
      <a
        href={href}
        rel={rel ?? 'nofollow noopener noreferrer'}
        target={target ?? '_blank'}
        className={classes}
        {...rest}
      >
        {children}
      </a>
    );
  }

  return (
    <Link href={href} className={classes} rel={rel} target={target} {...rest}>
      {children}
    </Link>
  );
}
