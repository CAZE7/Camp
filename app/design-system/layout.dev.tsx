import type { Metadata } from 'next';

import '../dark-engineering.css';

/**
 * Lokale Entwicklungsansicht des Dark-Engineering-Design-Systems.
 *
 * Wird im Produktions-Export über `pageExtensions` in `next.config.mjs`
 * ausgeschlossen und lädt `dark-engineering.css` nur noch lokal für diese Route.
 */
export const metadata: Metadata = {
  title: 'Design-System',
  description: 'Interne Übersicht der Bausteine, Zustände und Typografiestufen des Planers.',
  robots: { index: false, follow: false },
};

export default function DesignSystemLayout({ children }: { children: React.ReactNode }) {
  return children;
}
