/**
 * lib/site.ts — Herkunft und Basis-Pfad der Auslieferung an genau einer Stelle.
 *
 * Die Anwendung wird als statischer Export über GitHub Pages ausgeliefert,
 * öffentlich aber unter der eigenen Domain `12v-planer.de` an der
 * Wurzel (`public/CNAME`, Deploy baut ohne Basis-Pfad). Die frühere Herkunft
 * `caze7.github.io` darf hier NICHT wieder auftauchen: Als Canonical hätte sie
 * Google ausdrücklich gesagt, die eigene Domain sei nur die Kopie — genau
 * dadurch fiel die Domain aus dem Index. Absolute Adressen entstehen an
 * mehreren Stellen: Canonical-Verweis, Open-Graph-URL, Sitemap-Eintrag und
 * der Sitemap-Verweis in `robots.txt`. Wären das vier eigene
 * Zeichenketten-Verkettungen, würde ein geänderter Basis-Pfad an genau einer
 * davon hängen bleiben — und eine Sitemap, die auf nicht ausgelieferte
 * Adressen zeigt, ist schlimmer als keine.
 *
 * Der Basis-Pfad kommt aus derselben Umgebungsvariablen, die
 * `next.config.mjs` als `basePath` setzt; ohne gesetzte Variable ist er leer
 * (Entwicklung, Prüfbau und die Auslieferung unter der eigenen Domain).
 */

/** Öffentlicher Hostname der Auslieferung, ohne Schema und ohne Pfad. */
export const SITE_HOST = '12v-planer.de';

/**
 * Frühere Hostnamen, die nicht mehr als kanonische Identitätsziele in
 * `Organization.sameAs` verwendet werden dürfen.
 */
export const DEPRECATED_SITE_HOSTS = ['elektroplaner-camper.de'] as const;

/**
 * Offizielle externe Profil-URLs der Organisation (`Organization.sameAs` im JSON-LD).
 *
 * Einzige Quelle für `app/layout.tsx` und den Deploy-Reziprozitätswächter
 * (`scripts/ci/verifySameAsReciprocity.ts`).
 */
export const ORGANIZATION_SAME_AS = [
  'https://github.com/CAZE7/Camp',
  'https://www.reddit.com/user/12V-Planer/',
  'https://www.pinterest.com/elektroplanercamper/',
] as const;

/** Öffentliche Herkunft der Auslieferung, ohne abschließenden Schrägstrich. */
export const SITE_ORIGIN = `https://${SITE_HOST}`;

/**
 * Anzeigename der Seite (Open Graph, Sitemap-Kontext, JSON-LD, Titelvorlage).
 *
 * „12V-Planer" ist der Produktname, unter dem die Seite beworben wird und
 * nach dem gesucht wird. Der frühere Name „Werft" tritt nur noch dort auf, wo
 * er zur Sache gehört: in der Umleitung der alten Vertrauensadresse, in den
 * Schlüsseln übernommener Browser-Stände und in datierten Berichten. In
 * Kopfdaten, Fußzeile, Menüleiste und strukturierter Beschreibung darf er
 * NICHT mehr stehen, weil er in Ergebnislisten als Marke neben den
 * Wettbewerbern gelesen wird.
 */
export const SITE_NAME = '12V-Planer';

/** Kanonischer Profilpfad des benannten Autors (JSON-LD `Person.url` und Open Graph `article:author`). */
export const SITE_AUTHOR_PROFILE_PATH = '/ueber-12v-planer/#autor';

/** Basis-Pfad des Exports, z. B. `/Camp`; leer bei Auslieferung unter `/`. */
export const SITE_BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? '').replace(/\/+$/, '');

/**
 * Kennung eines Knotens der strukturierten Beschreibung (`@id`). Der Wert
 * steht hier, weil Wurzel-Layout und Seiten ihn gemeinsam benutzen: Der
 * Wurzel-Layout beschreibt Website und Organisation, die Seiten verweisen mit
 * derselben Kennung darauf — statt die Adresse ein zweites Mal zu bilden.
 */
export const siteNodeId = (fragment: string, basePath: string = SITE_BASE_PATH): string =>
  `${siteUrl('/', basePath)}#${fragment}`;

/**
 * Setzt eine absolute Adresse aus Herkunft, Basis-Pfad und Seitenpfad
 * zusammen. Der Seitenpfad darf mit oder ohne führenden Schrägstrich
 * übergeben werden; der Basis-Pfad ist als Parameter überschreibbar, damit
 * die Zusammensetzung ohne Umbau der Umgebung prüfbar bleibt.
 */
export const siteUrl = (path = '/', basePath: string = SITE_BASE_PATH): string => {
  const origin = SITE_ORIGIN.replace(/\/+$/, '');
  const base = basePath.replace(/\/+$/, '');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${origin}${base}${suffix}`;
};
