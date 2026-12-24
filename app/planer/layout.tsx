import '../dark-engineering.css';
import './planner.css';

import type { ReactNode } from 'react';

/**
 * Route-scoped layout for `/planer/`.
 *
 * Loads `dark-engineering.css` and `planner.css` only on the planner route
 * (in exact original cascade order after the root `globals.css`) so the 60
 * non-planner marketing, guide, and calculator pages do not download or parse
 * planner-only CSS.
 */
export default function PlanerLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
