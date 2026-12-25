import { PinImage } from '@/components/brand/ContentImage';
import { PIN_HEIGHT, PIN_WIDTH, type PinCard } from '@/lib/seo/pinCards';
import { SITE_BASE_PATH } from '@/lib/site';

/**
 * Zeigt eine oder mehrere generierte 1000×1500-Merkkarten (`public/pins/`) als
 * leichtgewichtige, responsive Vorschau über `PinImage` auf zugeordneten
 * Ratgeber-, Beispiel- und Rechnerseiten an.
 *
 * Explizite Maße (`width`/`height`) und `loading="lazy"` verhindern
 * Layout-Shift und halten den Erstaufbau schlank; `data-pin-description`
 * liefert Pinterest-Browser-Erweiterungen direkt die passende Beschreibung.
 */
export function PinPreviewSection({ pins }: { pins: readonly PinCard[] }) {
  if (pins.length === 0) return null;

  const isMulti = pins.length > 1;
  const heading = isMulti ? 'Merkkarten zum Speichern' : 'Merkkarte zum Speichern';

  return (
    <section aria-labelledby="merkkarte-titel" className="scroll-mt-20">
      <h2 id="merkkarte-titel" className="h2 border-b border-rule pb-3">
        {heading}
      </h2>
      <div className={isMulti ? 'mt-5 grid gap-6 sm:grid-cols-2 lg:max-w-2xl' : 'mt-5 max-w-xs'}>
        {pins.map((pin) => (
          <PinImage
            key={pin.id}
            src={`${SITE_BASE_PATH}/pins/${pin.filename}`}
            alt={pin.alt}
            width={PIN_WIDTH}
            height={PIN_HEIGHT}
            caption={pin.caption}
            pinDescription={pin.pinDescription}
          />
        ))}
      </div>
    </section>
  );
}
