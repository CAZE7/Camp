import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { DACH_BOARDS } from '@/lib/pinterest/dachCatalog';
import { INDEXNOW_KEY, INDEXNOW_KEY_FILE, INDEXNOW_KEY_PATH } from '@/lib/seo/indexnow';
import { LLMS_TOPIC_BUNDLE_PATHS } from '@/lib/seo/llms';
import {
  AI_CRAWLER_USER_AGENTS,
  ROBOTS_ALLOW,
  ROBOTS_DISALLOW,
  robotsAllows,
  robotsExportViolations,
} from '@/lib/seo/robotsPolicy';
import { siteUrl } from '@/lib/site';

import robots from './robots';

const PINS_BOARD_RSS_PATHS = DACH_BOARDS.map((board) => `/pins/rss/${board.slug}.xml`);

describe('robots', () => {
  const rules = robots().rules;
  const first = Array.isArray(rules) ? rules[0] : rules;

  it('erlaubt Seiten, llms.txt und den IndexNow-Schlüssel und sperrt die RSC-Nutzlast', () => {
    expect(first?.userAgent).toBe('*');
    expect(first?.allow).toEqual([...ROBOTS_ALLOW]);
    expect(first?.disallow).toEqual([...ROBOTS_DISALLOW]);
    expect(first?.allow).toContain('/llms.txt');
    expect(first?.allow).toContain('/llms-full.txt');
    for (const bundlePath of LLMS_TOPIC_BUNDLE_PATHS) {
      expect(first?.allow).toContain(bundlePath);
    }
    expect(first?.allow).toContain('/.well-known/llms.txt');
    expect(first?.allow).toContain('/robots.txt');
    expect(first?.allow).toContain(INDEXNOW_KEY_PATH);
    expect(first?.allow).not.toContain('/');
  });

  it('verweist auf die Sitemap unter demselben Basis-Pfad', () => {
    expect(robots().sitemap).toBe(siteUrl('/sitemap.xml'));
  });

  it('enthält explizite Allow-Regeln für relevante KI-Crawler ohne pauschales Allow: /', () => {
    const ruleList = Array.isArray(rules) ? rules : [rules];
    const aiRule = ruleList.find(
      (entry) => Array.isArray(entry?.userAgent) && entry.userAgent.includes('GPTBot')
    );
    expect(aiRule).toBeDefined();
    expect(aiRule?.userAgent).toEqual([...AI_CRAWLER_USER_AGENTS]);
    expect(aiRule?.allow).toEqual([...ROBOTS_ALLOW]);
    expect(aiRule?.disallow).toEqual([...ROBOTS_DISALLOW]);
    expect(aiRule?.allow).not.toContain('/');
  });

  it('liefert den IndexNow-Schlüssel unter dem erlaubten Pfad', () => {
    expect(readFileSync(`public/${INDEXNOW_KEY_FILE}`, 'utf8').trim()).toBe(INDEXNOW_KEY);
  });

  it('lässt Seiten und Render-Assets zu und sperrt txt-Nutzlast sowie _rsc-Queries', () => {
    expect(robotsAllows('/camper-elektrik/kabelquerschnitt/')).toBe(true);
    expect(robotsAllows('/camper-elektrik/kabelquerschnitt.md')).toBe(true);
    expect(robotsAllows('/index.md')).toBe(true);
    expect(robotsAllows('/llms.txt')).toBe(true);
    expect(robotsAllows('/llms-full.txt')).toBe(true);
    for (const bundlePath of LLMS_TOPIC_BUNDLE_PATHS) {
      expect(robotsAllows(bundlePath)).toBe(true);
    }
    expect(robotsAllows('/.well-known/llms.txt')).toBe(true);
    expect(robotsAllows('/rss.xml')).toBe(true);
    expect(robotsAllows('/pins/rss.xml')).toBe(true);
    for (const boardRssPath of PINS_BOARD_RSS_PATHS) {
      expect(robotsAllows(boardRssPath)).toBe(true);
    }
    expect(robotsAllows('/robots.txt')).toBe(true);
    expect(robotsAllows(INDEXNOW_KEY_PATH)).toBe(true);
    expect(robotsAllows('/sitemap.xml')).toBe(true);
    expect(robotsAllows('/_next/static/chunks/app.js')).toBe(true);
    expect(robotsAllows('/_next/static/chunks/app.css')).toBe(true);
    expect(robotsAllows('/og/12v-planer.png')).toBe(true);
    expect(robotsAllows('/data/capabilities.json')).toBe(true);
    expect(robotsAllows('/data/templates.json')).toBe(true);
    expect(robotsAllows('/manifest.webmanifest')).toBe(true);
    expect(robotsAllows('/favicon.ico')).toBe(true);
    expect(robotsAllows('/index.txt')).toBe(false);
    expect(robotsAllows('/camper-elektrik/kabelquerschnitt/index.txt')).toBe(false);
    expect(robotsAllows('/__next._tree.txt')).toBe(false);
    expect(robotsAllows('/tools/heizung/__next._full.txt')).toBe(false);
    expect(robotsAllows('/?_rsc=abc')).toBe(false);
    expect(robotsAllows('/planer/?_rsc')).toBe(false);
    expect(robotsAllows('/tools/dach/?x=1&_rsc=1')).toBe(false);
    expect(
      robotsExportViolations([
        '/index.txt',
        '/tools/heizung/index.txt',
        '/__next._tree.txt',
        '/llms.txt',
        '/llms-full.txt',
        ...LLMS_TOPIC_BUNDLE_PATHS,
        '/.well-known/llms.txt',
        '/rss.xml',
        '/pins/rss.xml',
        ...PINS_BOARD_RSS_PATHS,
        '/index.md',
        '/camper-elektrik/kabelquerschnitt.md',
        '/robots.txt',
        INDEXNOW_KEY_PATH,
        '/sitemap.xml',
        '/index.html',
        '/data/capabilities.json',
        '/data/templates.json',
        '/_next/static/chunks/main.js',
      ])
    ).toEqual([]);
  });

  it('meldet eine Verletzung, wenn /data/*.json durch eine Regel gesperrt wäre', () => {
    const violations = robotsExportViolations(
      ['/data/capabilities.json', '/data/templates.json'],
      [{ kind: 'disallow', pattern: '/data/' }]
    );
    expect(violations.some((v) => v.path === '/data/capabilities.json')).toBe(true);
    expect(violations.some((v) => v.path === '/data/templates.json')).toBe(true);
  });
});
