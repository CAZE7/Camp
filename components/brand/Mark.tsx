import Link from 'next/link';
import { cn } from '@/lib/utils';

export function Mark({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <Link
      href="/"
      className={cn(
        'inline-flex min-h-11 items-center px-1 no-underline focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none',
        className
      )}
      aria-label="12V-Planer Startseite"
    >
      <span className={cn('wordmark', inverted ? 'text-ink-on-inverted' : 'text-ink')}>12V-Planer</span>
    </Link>
  );
}
