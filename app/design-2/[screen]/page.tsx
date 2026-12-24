import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import Design2Prototype from '../prototype';
import { DESIGN_2_SCREENS, isDesign2Screen } from '../model';

export const dynamicParams = false;

/** Die vier Seiten; die Systemtafel selbst liegt unter /design-2/. */
export function generateStaticParams(): Array<{ screen: string }> {
  return DESIGN_2_SCREENS.map((screen) => ({ screen: screen.id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ screen: string }>;
}): Promise<Metadata> {
  const { screen: screenId } = await params;
  const screen = DESIGN_2_SCREENS.find((item) => item.id === screenId);
  if (!screen) return {};
  return {
    title: `DS 2.0 Werkbank · ${screen.label}`,
    description: `Isolierter Designprototyp von Camp — ${screen.purpose}. Vorschlag, keine Produktfreigabe.`,
    robots: { index: false, follow: false },
  };
}

export default async function Design2ScreenPage({ params }: { params: Promise<{ screen: string }> }) {
  const { screen: screenId } = await params;
  if (!isDesign2Screen(screenId) || screenId === 'system') notFound();
  return <Design2Prototype screen={screenId} />;
}
