import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import VisualLabPrototype from '../../prototype';
import { isVisualScreen, isVisualVariant, VISUAL_SCREENS, VISUAL_VARIANTS } from '../../model';
import type { VisualScreenId, VisualVariantId } from '../../model';

export const dynamicParams = false;

export function generateStaticParams(): Array<{ variant: VisualVariantId; screen: VisualScreenId }> {
  return VISUAL_VARIANTS.flatMap((variant) =>
    VISUAL_SCREENS.map((screen) => ({ variant: variant.id, screen: screen.id }))
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ variant: string; screen: string }>;
}): Promise<Metadata> {
  const { variant: variantId, screen: screenId } = await params;
  if (!isVisualVariant(variantId) || !isVisualScreen(screenId)) return {};

  const variant = VISUAL_VARIANTS.find((entry) => entry.id === variantId);
  const screen = VISUAL_SCREENS.find((entry) => entry.id === screenId);
  return {
    title: `${variant?.label} · ${variant?.name} · ${screen?.label}`,
    description:
      'Isolierter Designprototyp für Camp. Gleiche Inhalte und Zustände im Variantenvergleich; keine Produktfreigabe.',
    robots: { index: false, follow: false },
  };
}

export default async function VisualPrototypePage({
  params,
}: {
  params: Promise<{ variant: string; screen: string }>;
}) {
  const { variant: variantId, screen: screenId } = await params;
  if (!isVisualVariant(variantId) || !isVisualScreen(screenId)) notFound();

  return <VisualLabPrototype variant={variantId} screen={screenId} />;
}
