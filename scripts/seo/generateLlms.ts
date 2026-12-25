/**
 * scripts/seo/generateLlms.ts — Schreibt `public/llms.txt`, `public/llms-full.txt`,
 * `public/.well-known/llms.txt`, `public/rss.xml` sowie eine statische `.md`-Datei
 * je kanonischer Route deterministisch aus dem SEO-Inventar und `CONTENT_PAGES`.
 *
 * Aufruf: `npm run seo:llms` (läuft außerdem automatisch am Anfang von `npm run build`).
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { generateLlmsFullTxt, generateLlmsTxt, generatePageMarkdownFiles } from '../../lib/seo/llms';
import { generateRssXml } from '../../lib/seo/rss';

const PUBLIC_DIR = 'public';

function main(): void {
  mkdirSync(PUBLIC_DIR, { recursive: true });

  const llmsTxt = generateLlmsTxt();
  const llmsFullTxt = generateLlmsFullTxt();
  const rssXml = generateRssXml();
  const markdownFiles = generatePageMarkdownFiles();

  const indexPath = join(PUBLIC_DIR, 'llms.txt');
  const fullPath = join(PUBLIC_DIR, 'llms-full.txt');
  const wellKnownPath = join(PUBLIC_DIR, '.well-known', 'llms.txt');
  const rssPath = join(PUBLIC_DIR, 'rss.xml');

  writeFileSync(indexPath, llmsTxt, 'utf8');
  writeFileSync(fullPath, llmsFullTxt, 'utf8');

  mkdirSync(dirname(wellKnownPath), { recursive: true });
  writeFileSync(wellKnownPath, llmsTxt, 'utf8');
  writeFileSync(rssPath, rssXml, 'utf8');

  for (const entry of markdownFiles) {
    const targetPath = join(PUBLIC_DIR, entry.markdownPath.replace(/^\/+/, ''));
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, entry.content, 'utf8');
  }

  process.stdout.write(
    `llms: ${indexPath} (${Buffer.byteLength(llmsTxt, 'utf8')} B), ${wellKnownPath} (byte-identisch), ${fullPath} (${Buffer.byteLength(llmsFullTxt, 'utf8')} B), ${rssPath} (${Buffer.byteLength(rssXml, 'utf8')} B), ${markdownFiles.length} Markdown-Seiten\n`
  );
}

main();
