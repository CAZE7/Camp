'use client';

import type { KeyboardEvent } from 'react';
import { useEffect, useId, useRef } from 'react';
import { Droplets, Zap } from 'lucide-react';

export type PlannerDomain = 'electric' | 'water';
export type PlannerDomainTablistVariant = 'toolbar' | 'phone-parts' | 'phone-canvas';

export interface PlannerDomainTablistProps {
  viewMode: PlannerDomain;
  onSelectViewMode: (mode: PlannerDomain) => void;
  variant: PlannerDomainTablistVariant;
  /** ID des zugehörigen `role="tabpanel"`-Containers (`aria-controls`). */
  panelId?: string;
  /** Optionales ID-Präfix; ohne Angabe erzeugt `useId()` eindeutige Tab-IDs. */
  idPrefix?: string;
  /** Meldet die DOM-ID des aktiven Tabs (oder `null` beim Aushängen) für `aria-labelledby`. */
  onActiveTabIdChange?: (tabId: string | null) => void;
}

const DOMAIN_ORDER: readonly PlannerDomain[] = ['electric', 'water'];

interface DomainTabConfig {
  mode: PlannerDomain;
  label: string;
  testId: string;
  ariaLabel?: string;
  title?: string;
}

interface VariantConfig {
  tablistLabel: string;
  tablistClassName: string;
  tablistTestId?: string;
  iconSize?: number;
  iconClassName?: string;
  labelClassName?: string;
  showLabel: boolean;
  tabBaseClassName: string;
  inactiveTabClassName: string;
  tabs: readonly [DomainTabConfig, DomainTabConfig];
}

const VARIANT_CONFIG: Record<PlannerDomainTablistVariant, VariantConfig> = {
  toolbar: {
    tablistLabel: 'Planbereich wählen',
    tablistClassName: 'cad-toolbar__views hidden items-center gap-0.5 md:flex',
    iconClassName: 'h-4 w-4',
    labelClassName: 'hidden lg:inline',
    showLabel: true,
    tabBaseClassName: 'cad-btn',
    inactiveTabClassName: '',
    tabs: [
      {
        mode: 'electric',
        label: 'Elektrik',
        testId: 'viewmode-electric',
        ariaLabel: 'Elektrik: Elektrikplan anzeigen',
        title: 'Elektrikplan anzeigen',
      },
      {
        mode: 'water',
        label: 'Wasser',
        testId: 'viewmode-water',
        ariaLabel: 'Wasser: Wasserplan anzeigen',
        title: 'Wasserplan anzeigen',
      },
    ],
  },
  'phone-parts': {
    tablistLabel: 'Planbereich',
    tablistClassName: 'flex shrink-0 items-center gap-1 border-b border-border px-3 py-1.5',
    tablistTestId: 'phone-parts-domain-switch',
    iconSize: 16,
    showLabel: true,
    tabBaseClassName: 'cad-btn min-h-11 flex-1 justify-center gap-1.5',
    inactiveTabClassName: 'cad-btn--line',
    tabs: [
      {
        mode: 'electric',
        label: 'Elektrik',
        testId: 'phone-parts-viewmode-electric',
      },
      {
        mode: 'water',
        label: 'Wasser',
        testId: 'phone-parts-viewmode-water',
      },
    ],
  },
  'phone-canvas': {
    tablistLabel: 'Bereich',
    tablistClassName: 'flex shrink-0 items-center gap-1',
    iconSize: 16,
    showLabel: false,
    tabBaseClassName: 'cad-btn min-h-11 min-w-11 shrink-0 justify-center',
    inactiveTabClassName: 'cad-btn--line',
    tabs: [
      {
        mode: 'electric',
        label: 'Elektrik',
        testId: 'phone-viewmode-electric',
        ariaLabel: 'Elektrikplan anzeigen',
      },
      {
        mode: 'water',
        label: 'Wasser',
        testId: 'phone-viewmode-water',
        ariaLabel: 'Wasserplan anzeigen',
      },
    ],
  },
};

/**
 * Gemeinsamer Planbereich-Umschalter (Elektrik / Wasser) nach WAI-ARIA-Tabs-Muster:
 * Roving `tabIndex`, Pfeiltasten- sowie Pos1/Ende-Navigation mit direkter Aktivierung,
 * eindeutige Tab-IDs via `useId()` und `aria-controls`-Verknüpfung zum zugehörigen `tabpanel`.
 */
export function PlannerDomainTablist({
  viewMode,
  onSelectViewMode,
  variant,
  panelId,
  idPrefix,
  onActiveTabIdChange,
}: PlannerDomainTablistProps) {
  const generatedId = useId();
  const prefix = idPrefix ?? generatedId;
  const tabRefs = useRef<Partial<Record<PlannerDomain, HTMLButtonElement | null>>>({});
  const config = VARIANT_CONFIG[variant];
  const activeTabId = `${prefix}-${viewMode}`;

  useEffect(() => {
    if (!onActiveTabIdChange) return;
    onActiveTabIdChange(activeTabId);
    return () => {
      onActiveTabIdChange(null);
    };
  }, [activeTabId, onActiveTabIdChange]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = (currentIndex + 1) % DOMAIN_ORDER.length;
        break;
      case 'ArrowLeft':
        nextIndex = (currentIndex - 1 + DOMAIN_ORDER.length) % DOMAIN_ORDER.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = DOMAIN_ORDER.length - 1;
        break;
      default:
        return;
    }

    const nextMode = DOMAIN_ORDER[nextIndex];
    if (!nextMode) return;
    event.preventDefault();
    onSelectViewMode(nextMode);
    tabRefs.current[nextMode]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={config.tablistLabel}
      {...(config.tablistTestId ? { 'data-testid': config.tablistTestId } : {})}
      className={config.tablistClassName}
    >
      {config.tabs.map((tab, index) => {
        const isActive = viewMode === tab.mode;
        const tabId = `${prefix}-${tab.mode}`;
        const stateClassName = isActive ? 'cad-btn--active' : config.inactiveTabClassName;
        const className = stateClassName
          ? `${config.tabBaseClassName} ${stateClassName}`
          : config.tabBaseClassName;
        const Icon = tab.mode === 'electric' ? Zap : Droplets;

        return (
          <button
            key={tab.mode}
            ref={(element) => {
              tabRefs.current[tab.mode] = element;
            }}
            id={tabId}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-controls={panelId}
            aria-label={tab.ariaLabel}
            title={tab.title}
            tabIndex={isActive ? 0 : -1}
            data-testid={tab.testId}
            onClick={() => onSelectViewMode(tab.mode)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={className}
          >
            <Icon
              {...(config.iconSize ? { size: config.iconSize } : {})}
              className={config.iconClassName}
              aria-hidden="true"
            />
            {config.showLabel && <span className={config.labelClassName}>{tab.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
