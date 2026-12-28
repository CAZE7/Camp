'use client';

import { useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';

const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)';
const MOTION_ALLOWED_MEDIA_QUERY = '(prefers-reduced-motion: no-preference)';

function RoadTripPlaceholder() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed top-0 left-0 z-10 h-screen w-24 md:w-32 lg:w-48"
    />
  );
}

/**
 * Lädt die GSAP-Reiseanimation erst im Browser nach — und nur auf Desktop-
 * Viewports (>= 1024 px) ohne aktivierte Bewegungsminderung.
 *
 * Warum das hier steht: Die Animation ist reine Dekoration (der Container ist
 * `aria-hidden`, die Strecke dient als Hintergrund und unter `lg` unsichtbar).
 * GSAP und seine Plugins wiegen rund 136 KB — auf Mobilgeräten oder bei
 * `prefers-reduced-motion: reduce` werden sie gar nicht erst geladen. Das
 * Platzhalter-Element hält dieselbe feste Fläche, damit beim Nachladen nichts
 * springt (CLS = 0).
 */
const RoadTripAnimation = dynamic(() => import('./RoadTripAnimation'), {
  ssr: false,
  loading: () => <RoadTripPlaceholder />,
});

function subscribeAnimationEligibility(onStoreChange: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }

  const desktopQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);
  const motionQuery = window.matchMedia(MOTION_ALLOWED_MEDIA_QUERY);

  desktopQuery.addEventListener('change', onStoreChange);
  motionQuery.addEventListener('change', onStoreChange);

  return () => {
    desktopQuery.removeEventListener('change', onStoreChange);
    motionQuery.removeEventListener('change', onStoreChange);
  };
}

function getAnimationEligibilitySnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }

  return (
    window.matchMedia(DESKTOP_MEDIA_QUERY).matches && window.matchMedia(MOTION_ALLOWED_MEDIA_QUERY).matches
  );
}

function getServerSnapshot(): boolean {
  return false;
}

export default function RoadTripAnimationLazy() {
  const shouldLoadAnimation = useSyncExternalStore(
    subscribeAnimationEligibility,
    getAnimationEligibilitySnapshot,
    getServerSnapshot
  );

  if (!shouldLoadAnimation) {
    return <RoadTripPlaceholder />;
  }

  return <RoadTripAnimation />;
}
