'use client';

import React from 'react';
import type { PlannerMenuGroup } from '../hooks/usePlannerActions';

export interface PlannerMenuGroupListProps {
  groups: PlannerMenuGroup[];
  onClose: (restoreFocus?: boolean) => void;
}

/**
 * Renders grouped planner menu actions with separators, presentational group
 * headings, `menuitem` / `menuitemcheckbox` roles, checkmarks, and shortcut hints.
 */
export function PlannerMenuGroupList({ groups, onClose }: PlannerMenuGroupListProps) {
  const visibleGroups = groups.filter((group) => group.items.length > 0);
  return (
    <>
      {visibleGroups.map((group, index) => (
        <React.Fragment key={group.label ?? `g${index}`}>
          {index > 0 && <div className="cad-menu__sep" role="separator" />}
          {group.label && (
            <p className="cad-menu__label" role="presentation">
              {group.label}
            </p>
          )}
          {group.items.map((item) => {
            const Icon = item.icon;
            const checkable = item.checked !== undefined;
            return (
              <button
                key={item.label}
                type="button"
                role={checkable ? 'menuitemcheckbox' : 'menuitem'}
                tabIndex={-1}
                aria-checked={checkable ? item.checked : undefined}
                {...(item.testId ? { 'data-testid': item.testId } : {})}
                disabled={item.disabled}
                title={item.title}
                onClick={() => {
                  item.run();
                  onClose(true);
                }}
                className={`cad-menu__item ${item.danger ? 'text-destructive' : ''}`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-left whitespace-normal">{item.label}</span>
                {item.checked && (
                  <span className="cad-menu__check" aria-hidden="true">
                    ◆
                  </span>
                )}
                {item.hint && <span className="cad-menu__hint">{item.hint}</span>}
              </button>
            );
          })}
        </React.Fragment>
      ))}
    </>
  );
}
