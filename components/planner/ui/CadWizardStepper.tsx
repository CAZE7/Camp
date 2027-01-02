'use client';

import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface CadWizardStepItem<TStep extends number = number> {
  step: TStep;
  title: string;
  shortTitle?: string;
  mobileLabel?: string;
}

export interface CadWizardStepperProps<TStep extends number = number> {
  steps: readonly CadWizardStepItem<TStep>[];
  activeStep: TStep;
  onSelectStep: (step: TStep) => void;
  ariaLabel: string;
  variant?: 'inline' | 'stacked-mobile';
  showProgressBar?: boolean;
  testId?: string;
  navClassName?: string;
  mobileTestId?: string;
  mobileLabelTestId?: string;
  stepButtonTestIdPrefix?: string;
  mobileStepButtonTestIdPrefix?: string;
}

function stepIndexClasses(isActive: boolean, isCompleted: boolean): string {
  if (isActive) {
    return 'bg-primary text-primary-foreground';
  }
  if (isCompleted) {
    return 'border border-moss/40 bg-moss/10 text-moss';
  }
  return 'bg-muted text-muted-foreground';
}

/**
 * Gemeinsamer CAD-Schrittanzeiger für Planer-Assistenten (Onboarding & EBL-Umrüstung).
 * Rendert quadratische 4-px-Schrittindizes (`rounded`), flache 1-px-Verbindungslinien
 * und einen flachen Fortschrittsbalken ohne Pillen-Optik.
 */
export function CadWizardStepper<TStep extends number = number>({
  steps,
  activeStep,
  onSelectStep,
  ariaLabel,
  variant = 'inline',
  showProgressBar = variant === 'stacked-mobile',
  testId,
  navClassName,
  mobileTestId,
  mobileLabelTestId,
  stepButtonTestIdPrefix,
  mobileStepButtonTestIdPrefix,
}: CadWizardStepperProps<TStep>) {
  const activeStepIndex = Math.max(
    0,
    steps.findIndex((entry) => entry.step === activeStep)
  );
  const activeStepMeta = steps[activeStepIndex] ?? steps[0];
  const progressPercent = steps.length > 0 ? ((activeStepIndex + 1) / steps.length) * 100 : 0;

  if (variant === 'stacked-mobile') {
    return (
      <nav aria-label={ariaLabel} data-testid={testId} className={navClassName}>
        {/* Mobile (< 640px): Kompakter Fortschrittskopf mit vollem Schrittnamen */}
        <div className="flex flex-col gap-2 sm:hidden" data-testid={mobileTestId}>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            {activeStepMeta && (
              <span
                data-testid={mobileLabelTestId}
                className="min-w-0 flex-1 text-xs leading-tight font-semibold text-foreground"
              >
                Schritt {activeStep} von {steps.length} ·{' '}
                {activeStepMeta.mobileLabel ?? activeStepMeta.shortTitle ?? activeStepMeta.title}
              </span>
            )}
            <div className="flex shrink-0 items-center gap-1">
              {steps.map((entry) => {
                const isActive = activeStep === entry.step;
                const isCompleted = activeStep > entry.step;
                const label = entry.mobileLabel ?? entry.shortTitle ?? entry.title;
                return (
                  <button
                    key={entry.step}
                    type="button"
                    data-testid={
                      mobileStepButtonTestIdPrefix
                        ? `${mobileStepButtonTestIdPrefix}-${entry.step}`
                        : undefined
                    }
                    onClick={() => onSelectStep(entry.step)}
                    aria-label={`Schritt ${entry.step}: ${label}${isCompleted ? ' (abgeschlossen)' : ''}`}
                    aria-current={isActive ? 'step' : undefined}
                    className="flex min-h-11 min-w-11 items-center justify-center rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span
                      className={cn(
                        'flex h-6 w-6 items-center justify-center rounded font-mono text-xs font-semibold transition-colors',
                        stepIndexClasses(isActive, isCompleted)
                      )}
                    >
                      {isCompleted ? <Check className="h-3 w-3" aria-hidden="true" /> : entry.step}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          {showProgressBar && (
            <div className="h-1.5 w-full overflow-hidden rounded-none bg-muted" aria-hidden="true">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          )}
        </div>

        {/* Desktop (>= 640px): Vollständige Schritt-Leiste mit Haarlinien-Verbindern */}
        <div className="hidden items-center justify-between gap-3 sm:flex">
          {steps.map((entry, idx) => {
            const isActive = activeStep === entry.step;
            const isCompleted = activeStep > entry.step;
            return (
              <div key={entry.step} className="flex min-w-0 flex-1 items-center gap-2 last:flex-none">
                <button
                  type="button"
                  data-testid={stepButtonTestIdPrefix ? `${stepButtonTestIdPrefix}-${entry.step}` : undefined}
                  onClick={() => onSelectStep(entry.step)}
                  aria-current={isActive ? 'step' : undefined}
                  className="flex min-h-11 min-w-0 items-center gap-2 rounded px-1 py-1 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex h-6 w-6 shrink-0 items-center justify-center rounded font-mono text-xs font-semibold',
                      stepIndexClasses(isActive, isCompleted)
                    )}
                  >
                    {isCompleted ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : entry.step}
                  </span>
                  <span
                    className={cn(
                      'truncate text-sm font-medium',
                      isActive ? 'font-semibold text-foreground' : 'text-muted-foreground'
                    )}
                  >
                    {entry.title}
                  </span>
                  {isCompleted && <span className="sr-only"> (abgeschlossen)</span>}
                </button>
                {idx < steps.length - 1 && <div className="h-px flex-1 bg-border" aria-hidden="true" />}
              </div>
            );
          })}
        </div>
      </nav>
    );
  }

  const inlineStepNodes = steps.map((entry, index) => {
    const isActive = activeStep === entry.step;
    const isCompleted = activeStep > entry.step;
    return (
      <div key={entry.step} className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3 sm:last:flex-none">
        <button
          type="button"
          data-testid={stepButtonTestIdPrefix ? `${stepButtonTestIdPrefix}-${entry.step}` : undefined}
          onClick={() => onSelectStep(entry.step)}
          aria-current={isActive ? 'step' : undefined}
          className="flex min-h-11 min-w-0 items-center gap-1.5 rounded px-1 py-1 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:gap-2"
        >
          <span
            aria-hidden="true"
            className={cn(
              'flex h-6 w-6 shrink-0 items-center justify-center rounded font-mono text-xs font-semibold',
              stepIndexClasses(isActive, isCompleted)
            )}
          >
            {isCompleted ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : entry.step}
          </span>
          <span
            className={cn(
              'truncate text-xs sm:text-sm',
              isActive ? 'font-semibold text-foreground' : 'text-muted-foreground'
            )}
          >
            {entry.shortTitle ? (
              <>
                <span className="sm:hidden">
                  <span className="sr-only">{entry.step}. </span>
                  {entry.shortTitle}
                </span>
                <span className="hidden sm:inline">{entry.title}</span>
              </>
            ) : (
              entry.title
            )}
          </span>
          {isCompleted && <span className="sr-only"> (abgeschlossen)</span>}
        </button>
        {index < steps.length - 1 && (
          <div className="hidden h-px flex-1 bg-border sm:block" aria-hidden="true" />
        )}
      </div>
    );
  });

  if (!showProgressBar) {
    return (
      <nav
        aria-label={ariaLabel}
        data-testid={testId}
        className={cn(
          'flex w-full min-w-0 items-center justify-between gap-1.5 sm:w-auto sm:flex-1 sm:gap-4',
          navClassName
        )}
      >
        {inlineStepNodes}
      </nav>
    );
  }

  return (
    <nav
      aria-label={ariaLabel}
      data-testid={testId}
      className={cn('flex w-full min-w-0 flex-col gap-1.5 sm:w-auto sm:flex-1', navClassName)}
    >
      <div className="flex w-full min-w-0 items-center justify-between gap-1.5 sm:gap-4">
        {inlineStepNodes}
      </div>
      <div className="h-1 w-full overflow-hidden rounded-none bg-muted" aria-hidden="true">
        <div
          className="h-full bg-primary transition-all duration-300"
          style={{ width: `${progressPercent}%` }}
        />
      </div>
    </nav>
  );
}
