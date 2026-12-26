/**
 * lib/seo/datasetMeta.ts — gemeinsame Metadaten für die maschinenlesbaren
 * JSON-Referenzdatensätze (`/data/*.json`) und den `DataCatalog`-Knoten.
 *
 * Eine einzige Quelle für Schema-Version, redaktionellen Datenstand und
 * kanonische SPDX-Lizenz-URL (entsprechend `LICENSE` im Repository-Wurzelverzeichnis),
 * genutzt von `scripts/data/datasets.ts`, `lib/seo/jsonLd.ts` und `scripts/seo/checks.ts`.
 *
 * Kein React, keine App- oder Skript-Importe — erfüllt ARCHITECTURE-RULES Rule A.
 */

/** Version des JSON-Schemas aller veröffentlichten Referenzdatensätze. */
export const DATA_SCHEMA_VERSION = '1.1.0';

/** Redaktioneller Stand der veröffentlichten Referenzdatensätze (`YYYY-MM` oder `YYYY-MM-DD`). */
export const DATA_CATALOG_REVISION = '2026-12';

/** Kanonische SPDX-Lizenz-URL passend zur ISC-Lizenz in `LICENSE`. */
export const DATA_CATALOG_LICENSE_URL = 'https://spdx.org/licenses/ISC.html';

/**
 * Kuratierte Lizenz-Origins für `DataCatalog.license` und `Dataset.license`
 * in `json-ld-adresse`. Abgeleitet aus `DATA_CATALOG_LICENSE_URL`, damit
 * Allowlist und Katalog nicht auseinanderlaufen.
 */
export const LICENSE_ALLOWED_ORIGINS: readonly string[] = [new URL(DATA_CATALOG_LICENSE_URL).origin];
