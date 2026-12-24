/**
 * scripts/seo/generateLlms.ts — Schreibt `public/llms.txt` und `public/llms-full.txt`
 * deterministisch aus dem SEO-Inventar und den strukturierten Inhaltsseiten.
 *
 * Aufruf: `npm run seo:llms` (läuft außerdem automatisch am Anfang von `npm run build`).
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { generateLlmsFullTxt, generateLlmsTxt } from '../../lib/seo/llms';

const PUBLIC_DIR = 'public';

function main(): void {
  mkdirSync(PUBLIC_DIR, { recursive: true });

  const llmsTxt = generateLlmsTxt();
  const llmsFullTxt = generateLlmsFullTxt();

  const indexPath = join(PUBLIC_DIR, 'llms.txt');
  const fullPath = join(PUBLIC_DIR, 'llms-full.txt');

  writeFileSync(indexPath, llmsTxt, 'utf8');
  writeFileSync(fullPath, llmsFullTxt, 'utf8');

  process.stdout.write(
    `llms: ${indexPath} (${Buffer.byteLength(llmsTxt, 'utf8')} B), ${fullPath} (${Buffer.byteLength(llmsFullTxt, 'utf8')} B)\n`
  );
}

main();
