import { cn } from '@/lib/utils';

/**
 * components/brand/ContentImage.tsx — die EINE Stelle für Inhaltsbilder
 * (Designkonzept 2026-11 §4, P1).
 *
 * Warum eine Komponente und nicht `<img>` an jeder Seite: Ein statischer
 * Export mit `images.unoptimized: true` erzeugt keine Bildvarianten zur
 * Laufzeit. AVIF und der JPEG-Fallback sind Build-Artefakte und müssen für
 * jedes Motiv in derselben Form ausgegeben werden — `srcset`/`sizes`, feste
 * Maße (CLS), Alt-Text und eine Bildunterschrift, die ihrerseits indexierbarer
 * Text und interner Verweis ist. Fünf handgeschriebene `<img>`-Tags wären fünf
 * Gelegenheiten, eines davon zu vergessen.
 *
 * Der Wächter in `ContentImage.test.tsx` verbietet rohe `<img>`-Tags in
 * `app/` und `components/` außerhalb dieser Datei.
 *
 * Bewusst noch nicht auf einer Seite verdrahtet: Die Motive aus
 * `docs/design-2026-11/FOTOMOTIV-KATALOG.pdf` sind eigene Fotografie. Die
 * sechs Bilder im Konzept-Prototyp sind KI-Platzhalter und werden laut
 * `BILDRECHTE.md` nicht in `public/bilder/` übernommen. P2 setzt das
 * Hero-Foto ein, sobald die Aufnahmen vorliegen.
 */
export interface ContentImageProps {
  /** Pfad ohne Endung, z. B. `/bilder/a-01-kabelverlegung`. */
  name: string;
  /** Beschreibt das Sichtbare, ≤ 125 Zeichen; dekorativ → leerer String. */
  alt: string;
  /** Intrinsische Breite des Masters in px — Pflicht gegen Layout-Shift. */
  width: number;
  /** Intrinsische Höhe des Masters in px — Pflicht gegen Layout-Shift. */
  height: number;
  /** Sichtbare Bildunterschrift mit einer Aussage und ggf. internem Verweis. */
  caption: React.ReactNode;
  /** true = LCP-Bild: sofort laden und mit hoher Priorität anfordern. */
  priority?: boolean;
  /** `sizes` für `srcset`; Standard ist die Lesespalte bzw. volle Breite mobil. */
  sizes?: string;
  className?: string;
  imageClassName?: string;
}

const DEFAULT_SIZES = '(max-width: 768px) 100vw, 42rem';

export interface PinImageProps {
  /** Vollständiger öffentlicher Pfad der generierten Pin-PNG-Datei, z. B. `/pins/kabelquerschnitt-12v.png`. */
  src: string;
  /** Beschreibender deutscher Alt-Text. */
  alt: string;
  /** Intrinsische Breite in px (1000 für 2:3-Pinterest-Pins). */
  width: number;
  /** Intrinsische Höhe in px (1500 für 2:3-Pinterest-Pins). */
  height: number;
  /** Sichtbare Bildunterschrift. */
  caption: React.ReactNode;
  /** Beschreibung für Pinterest-Browser-Erweiterungen (`data-pin-description`). */
  pinDescription: string;
  /** Darstellungsvariante: gestapelte Karte (Standard) oder zweispaltiger Desktop-Split für Einzel-Pins. */
  layout?: 'vertical' | 'split';
  /** Kurze Rubrikzeile oberhalb des Pin-Titels im Split-Layout. */
  eyebrow?: string;
  /** Titel der Merkkarte im Split-Layout. */
  title?: string;
  /** Untertitel der Merkkarte im Split-Layout. */
  subtitle?: string;
  /** Format-Metadaten (z. B. `1000 × 1500 px PNG`) im Split-Layout. */
  meta?: string;
  /** Optionale Aktionslinks unterhalb der Bildunterschrift (z. B. Pinterest-Merken, PNG-Download). */
  actions?: React.ReactNode;
  className?: string;
  imageClassName?: string;
}

/**
 * Einzelne generierte PNG-Merkkarte (`public/pins/*.png`) — ohne AVIF-Srcset,
 * aber mit denselben Pflichtfeldern gegen Layout-Shift und für Barrierefreiheit.
 */
export function PinImage({
  src,
  alt,
  width,
  height,
  caption,
  pinDescription,
  layout = 'vertical',
  eyebrow,
  title,
  subtitle,
  meta,
  actions,
  className,
  imageClassName,
}: PinImageProps) {
  if (layout === 'split') {
    return (
      <figure
        className={cn(
          'node-card grid gap-5 bg-bone p-4 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:items-center md:gap-8 md:p-6',
          className
        )}
      >
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          loading="lazy"
          decoding="async"
          data-pin-description={pinDescription}
          className={cn(
            'mx-auto aspect-[2/3] h-auto w-full max-w-60 border border-rule bg-paper md:mx-0 md:max-w-none',
            imageClassName
          )}
        />
        <div className="flex min-w-0 flex-col gap-4">
          <figcaption className="space-y-2">
            {eyebrow && (
              <p className="caption-xs font-mono tracking-wider text-ink-soft uppercase">{eyebrow}</p>
            )}
            {title && <p className="text-lg leading-snug font-semibold text-ink md:text-xl">{title}</p>}
            {subtitle && <p className="text-base leading-relaxed text-ink">{subtitle}</p>}
            <p className="text-sm leading-relaxed text-ink-soft">{caption}</p>
          </figcaption>
          {meta && <p className="caption-xs font-mono text-ink-soft tabular-nums">{meta}</p>}
          {actions && <div className="flex flex-wrap items-center gap-3 pt-1">{actions}</div>}
        </div>
      </figure>
    );
  }

  return (
    <figure className={cn('node-card flex flex-col gap-3 p-3', className)}>
      <img
        src={src}
        alt={alt}
        width={width}
        height={height}
        loading="lazy"
        decoding="async"
        data-pin-description={pinDescription}
        className={cn('aspect-[2/3] h-auto w-full border border-rule bg-bone', imageClassName)}
      />
      <figcaption className="caption-xs leading-relaxed text-ink-soft">{caption}</figcaption>
      {actions && <div className="mt-auto flex flex-wrap gap-2 pt-1">{actions}</div>}
    </figure>
  );
}

export function ContentImage({
  name,
  alt,
  width,
  height,
  caption,
  priority = false,
  sizes = DEFAULT_SIZES,
  className,
  imageClassName,
}: ContentImageProps) {
  return (
    <figure className={cn('content-figure', className)}>
      <picture>
        <source type="image/avif" srcSet={`${name}-640.avif 640w, ${name}-1200.avif 1200w`} sizes={sizes} />
        {/* `src` ist der JPEG-Fallback; ohne AVIF-Unstützung bleibt das Bild sichtbar. */}
        <img
          src={`${name}.jpg`}
          alt={alt}
          width={width}
          height={height}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : 'auto'}
          className={cn('content-image', imageClassName)}
        />
      </picture>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
