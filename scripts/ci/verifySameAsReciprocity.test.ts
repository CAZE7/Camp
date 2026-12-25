import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  checkPinterestDomainVerify,
  classifyExternalHttpStatus,
  compareGithubRepoMetadata,
  decideSameAsReciprocity,
  fetchGithubRepoMetadata,
  readCanonicalPackageMetadata,
  runSameAsReciprocityCheck,
  type CanonicalPackageMetadata,
} from './verifySameAsReciprocity';

const CANONICAL: CanonicalPackageMetadata = {
  repo: 'CAZE7/Camp',
  description:
    '12V-Planer: Kostenloser Schaltplan- und Elektrik-Planer für den Camper-Ausbau (12v-planer.de)',
  homepage: 'https://12v-planer.de/',
  keywords: ['12v-planer', 'camper-elektrik', 'nextjs', 'schaltplan', 'vanlife', 'vde', 'wohnmobil'],
};

describe('checkPinterestDomainVerify', () => {
  it('warnt, wenn NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY leer ist und Pinterest in sameAs steht', () => {
    const result = checkPinterestDomainVerify({
      sameAs: ['https://github.com/CAZE7/Camp', 'https://www.pinterest.com/elektroplanercamper/'],
      verifyToken: '',
    });
    expect(result.status).toBe('warn');
    expect(result.warningTitle).toContain('Pinterest');
    expect(result.warningMessage).toContain('NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY');
  });

  it('meldet OK, wenn NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY gesetzt ist', () => {
    const result = checkPinterestDomainVerify({
      sameAs: ['https://www.pinterest.com/elektroplanercamper/'],
      verifyToken: 'abc123token',
    });
    expect(result.status).toBe('ok');
    expect(result.warningMessage).toBeUndefined();
  });

  it('meldet OK, wenn kein Pinterest-Profil in sameAs steht', () => {
    const result = checkPinterestDomainVerify({
      sameAs: ['https://github.com/CAZE7/Camp'],
      verifyToken: '',
    });
    expect(result.status).toBe('ok');
  });
});

describe('compareGithubRepoMetadata', () => {
  it('meldet OK bei vollständiger Übereinstimmung von description, homepage und topics', () => {
    const result = compareGithubRepoMetadata({
      canonical: CANONICAL,
      live: {
        description: CANONICAL.description,
        homepage: CANONICAL.homepage,
        topics: [...CANONICAL.keywords].reverse(),
      },
    });
    expect(result.status).toBe('ok');
  });

  it('warnt bei fehlender oder abweichender description, homepage und topics', () => {
    const result = compareGithubRepoMetadata({
      canonical: CANONICAL,
      live: {
        description: '',
        homepage: null,
        topics: ['12v-planer', 'veraltet'],
      },
    });
    expect(result.status).toBe('warn');
    expect(result.warningTitle).toContain('CAZE7/Camp');
    expect(result.warningMessage).toContain('description');
    expect(result.warningMessage).toContain('homepage');
    expect(result.warningMessage).toContain('topics');
    expect(result.warningMessage).toContain('npm run maintenance:sync-github-metadata -- --execute');
  });
});

describe('classifyExternalHttpStatus', () => {
  it('wertet HTTP 403 (z. B. Reddit) und HTTP 429 (Rate-Limit) als inconclusive statt Fehler', () => {
    const reddit403 = classifyExternalHttpStatus(403, 'Reddit');
    expect(reddit403.status).toBe('inconclusive');
    expect(reddit403.reason).toContain('403');

    const rateLimit429 = classifyExternalHttpStatus(429, 'GitHub API');
    expect(rateLimit429.status).toBe('inconclusive');
    expect(rateLimit429.reason).toContain('429');
  });
});

describe('fetchGithubRepoMetadata & runSameAsReciprocityCheck', () => {
  it('liefert Exit-Code 0, ::warning::-Annotationen und Markdown-Tabelle bei fehlendem Token und GitHub-Drift', async () => {
    const mockFetch: typeof fetch = () =>
      Promise.resolve(
        new Response(JSON.stringify({ description: '', homepage: '', topics: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const decision = await runSameAsReciprocityCheck({
      canonical: CANONICAL,
      pinterestVerifyToken: '',
      githubToken: 'read-only-token',
      fetchImpl: mockFetch,
    });

    expect(decision.exitCode).toBe(0);
    expect(decision.annotations).toHaveLength(2);
    expect(decision.annotations[0]).toMatch(/^::warning title=/);
    expect(decision.annotations[1]).toMatch(/^::warning title=/);
    expect(decision.summary).toContain('### Organization.sameAs Reziprozität');
    expect(decision.summary).toContain('| Prüfung | Status | Details |');
    expect(decision.summary).toContain('⚠️ Warnung');
    expect(decision.summary).toContain('CAZE7/Camp');
  });

  it('behandelt HTTP 403 / Rate-Limit der GitHub-API als inconclusive mit Exit-Code 0', async () => {
    const mockFetch: typeof fetch = () => Promise.resolve(new Response('Forbidden', { status: 403 }));

    const fetched = await fetchGithubRepoMetadata({
      repo: 'CAZE7/Camp',
      fetchImpl: mockFetch,
    });
    expect(fetched.kind).toBe('inconclusive');

    const decision = await runSameAsReciprocityCheck({
      canonical: CANONICAL,
      pinterestVerifyToken: 'valid-token',
      fetchImpl: mockFetch,
    });
    expect(decision.exitCode).toBe(0);
    expect(decision.annotations).toEqual([]);
    expect(decision.summary).toContain('ℹ️ Nicht prüfbar');
    expect(decision.summary).toContain('403');
  });

  it('behandelt Netzwerkfehler ohne Abbruch als inconclusive mit Exit-Code 0', async () => {
    const mockFetch: typeof fetch = () => Promise.reject(new Error('ECONNREFUSED'));

    const decision = await runSameAsReciprocityCheck({
      canonical: CANONICAL,
      pinterestVerifyToken: 'valid-token',
      fetchImpl: mockFetch,
    });
    expect(decision.exitCode).toBe(0);
    expect(decision.annotations).toEqual([]);
    expect(decision.summary).toContain('ECONNREFUSED');
  });

  it('liest die echten kanonischen Metadaten aus package.json', () => {
    const repoRoot = resolve(__dirname, '..', '..');
    const canonical = readCanonicalPackageMetadata(join(repoRoot, 'package.json'));
    expect(canonical.repo).toBe('CAZE7/Camp');
    expect(canonical.homepage).toBe('https://12v-planer.de/');
    expect(canonical.description).toContain('12V-Planer');
    expect(canonical.keywords).toHaveLength(7);
  });

  it('erzeugt keine Annotationen, wenn alle Prüfungen grün sind', () => {
    const decision = decideSameAsReciprocity([
      { id: 'pinterest-domain-verify', label: 'Pinterest', status: 'ok', summary: 'OK' },
      { id: 'github-repo-metadata', label: 'GitHub', status: 'ok', summary: 'OK' },
    ]);
    expect(decision.exitCode).toBe(0);
    expect(decision.annotations).toEqual([]);
    expect(decision.summary).toContain('✅ OK');
  });
});
