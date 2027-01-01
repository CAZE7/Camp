'use client';

import { lazy, Suspense, useSyncExternalStore, type ReactNode } from 'react';
import { ToolChunkErrorBoundary } from '@/components/ToolChunkErrorBoundary';

const LazyPlannerInner = lazy(() => import('./PlannerInner'));

const emptySubscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

/**
 * components/Planner.tsx — dünner Client-Loader für die Zeichenanwendung.
 *
 * Der Planer ist eine reine Client-Anwendung (React Flow, Zustand, lokale
 * Persistenz) und wird erst im Browser geladen. Der statische Startbildschirm
 * (`PlannerStartScreen`) wird serverseitig gerendert und als `fallback`-Prop
 * übergeben, damit sein Markup nicht das initiale Client-JS-Budget von
 * `/planer/` belastet.
 */
export default function Planner({ fallback = null }: { fallback?: ReactNode }) {
  const isClient = useSyncExternalStore(emptySubscribe, getClientSnapshot, getServerSnapshot);

  if (!isClient) {
    return <>{fallback}</>;
  }

  return (
    <ToolChunkErrorBoundary toolName="12V-Planer" variant="planner" preservePlanNotice>
      <Suspense fallback={fallback}>
        <LazyPlannerInner />
      </Suspense>
    </ToolChunkErrorBoundary>
  );
}
