import { Bookmark, Download } from 'lucide-react';

import { PinImage } from '@/components/brand/ContentImage';
import { buttonVariants } from '@/components/ui/button';
import { buildPinterestSaveUrl, PIN_HEIGHT, PIN_WIDTH, type PinCard } from '@/lib/seo/pinCards';
import { SITE_BASE_PATH } from '@/lib/site';
import { cn } from '@/lib/utils';

/**
 * Zeigt eine oder mehrere generierte 1000×1500-Merkkarten (`public/pins/`) als
 * leichtgewichtige, responsive Vorschau über `PinImage` auf zugeordneten
 * Ratgeber-, Beispiel- und Rechnerseiten an.
 *
 * Explizite Maße (`width`/`height`) und `loading="lazy"` verhindern
 * Layout-Shift und halten den Erstaufbau schlank; `data-pin-description`
 * liefert Pinterest-Browser-Erweiterungen direkt die passende Beschreibung,
 * und die beiden Aktionslinks ermöglichen cookiefreies Merken auf Pinterest
 * (ohne externes `pinit.js`) sowie den direkten PNG-Download.
 */
export function PinPreviewSection({
  pins,
  className,
  headingAs = 'h2',
}: {
  pins: readonly PinCard[];
  className?: string;
  headingAs?: 'h2' | 'h3' | 'p';
}) {
  if (pins.length === 0) return null;

  const isMulti = pins.length > 1;
  const heading = isMulti ? 'Merkkarten zum Speichern' : 'Merkkarte zum Speichern';
  const HeadingTag = headingAs;

  return (
    <section aria-labelledby="merkkarte-titel" className={cn('scroll-mt-20 print:hidden', className)}>
      <HeadingTag id="merkkarte-titel" className="h2 border-b border-rule pb-3">
        {heading}
      </HeadingTag>
      <div className={isMulti ? 'mt-5 grid gap-6 sm:grid-cols-2 lg:max-w-2xl' : 'mt-5'}>
        {pins.map((pin) => {
          const pinSrc = `${SITE_BASE_PATH}/pins/${pin.filename}`;
          const pinterestUrl = buildPinterestSaveUrl(pin);
          const actionLayoutClass = isMulti ? 'flex-1 gap-1.5' : 'gap-1.5';

          return (
            <PinImage
              key={pin.id}
              src={pinSrc}
              alt={pin.alt}
              width={PIN_WIDTH}
              height={PIN_HEIGHT}
              layout={isMulti ? 'vertical' : 'split'}
              eyebrow={isMulti ? undefined : pin.eyebrow}
              title={isMulti ? undefined : pin.title}
              subtitle={isMulti ? undefined : pin.subtitle}
              meta={isMulti ? undefined : `${PIN_WIDTH} × ${PIN_HEIGHT} px PNG`}
              caption={pin.caption}
              pinDescription={pin.pinDescription}
              actions={
                <>
                  <a
                    href={pinterestUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Auf Pinterest merken: ${pin.title}`}
                    className={cn(buttonVariants({ variant: 'default', size: 'sm' }), actionLayoutClass)}
                  >
                    <Bookmark className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Auf Pinterest merken
                  </a>
                  <a
                    href={pinSrc}
                    download={pin.filename}
                    aria-label={`PNG herunterladen: ${pin.title}`}
                    className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), actionLayoutClass)}
                  >
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                    PNG herunterladen
                  </a>
                </>
              }
            />
          );
        })}
      </div>
    </section>
  );
}
