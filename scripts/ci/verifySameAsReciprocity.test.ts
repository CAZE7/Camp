import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  checkPinterestDomainVerify,
  classifyExternalHttpStatus,
  compareGithubRepoMetadata,
  decideSameAsReciprocity,
  fetchGithubRepoMetadata,
  isValidPinterestDomainVerifyToken,
  readCanonicalPackageMetadata,
  reciprocityGateModeFromEnv,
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

  it.each([
    ['komplettes meta-Tag', '<meta name="p:domain_verify" content="abc123token" />'],
    ['doppelte Anführungszeichen', '"abc123token"'],
    ['einfache Anführungszeichen', "'abc123token'"],
    ['Leerzeichen im Token', 'abc123 token'],
    ['führendes/nachgestelltes Leerzeichen', ' abc123token '],
    ['Zeilenumbruch im Token', 'abc123\ntoken'],
    ['content-Attributfragment', 'content=abc123token'],
  ])('lehnt ungültig formatiertes Token ab (%s)', (_label, malformed) => {
    expect(isValidPinterestDomainVerifyToken(malformed)).toBe(false);
    const result = checkPinterestDomainVerify({
      sameAs: ['https://www.pinterest.com/elektroplanercamper/'],
      verifyToken: malformed,
    });
    expect(result.status).toBe('warn');
    expect(result.warningTitle).toBe('Pinterest-Domain-Verifizierung ungültig');
    expect(result.warningMessage).toContain('NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY');
    expect(result.warningMessage).not.toContain(malformed);
  });

  it('block-Modus liefert Exit-Code 1 bei ungültig formatiertem NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY', async () => {
    const mockFetch: typeof fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            description: CANONICAL.description,
            homepage: CANONICAL.homepage,
            topics: CANONICAL.keywords,
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      );

    const decision = await runSameAsReciprocityCheck({
      canonical: CANONICAL,
      pinterestVerifyToken: '<meta name="p:domain_verify" content="abc123token" />',
      fetchImpl: mockFetch,
      mode: 'block',
    });

    expect(decision.exitCode).toBe(1);
    expect(decision.annotations).toHaveLength(1);
    expect(decision.annotations[0]).toMatch(/^::error title=Pinterest-Domain-Verifizierung ungültig::/);
    expect(decision.summary).toContain('Deploy gestoppt');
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
    expect(decision.mode).toBe('warn');
    expect(decision.annotations).toEqual([]);
    expect(decision.summary).toContain('✅ OK');
  });
});

describe('reciprocityGateModeFromEnv', () => {
  it('verwendet standardmäßig warn', () => {
    expect(reciprocityGateModeFromEnv({})).toEqual({ mode: 'warn', notice: null });
    expect(reciprocityGateModeFromEnv({ SAMEAS_RECIPROCITY_GATE: '' })).toEqual({
      mode: 'warn',
      notice: null,
    });
    expect(reciprocityGateModeFromEnv({ SAMEAS_RECIPROCITY_GATE: 'warn' })).toEqual({
      mode: 'warn',
      notice: null,
    });
  });

  it('erkennt block unabhängig von Groß-/Kleinschreibung und Leerzeichen', () => {
    expect(reciprocityGateModeFromEnv({ SAMEAS_RECIPROCITY_GATE: 'block' })).toEqual({
      mode: 'block',
      notice: null,
    });
    expect(reciprocityGateModeFromEnv({ SAMEAS_RECIPROCITY_GATE: ' BLOCK ' })).toEqual({
      mode: 'block',
      notice: null,
    });
  });

  it('fällt bei unbekanntem Gate-Wert auf warn zurück und gibt einen Hinweis aus', () => {
    const result = reciprocityGateModeFromEnv({ SAMEAS_RECIPROCITY_GATE: 'strict' });
    expect(result.mode).toBe('warn');
    expect(result.notice).toContain('SAMEAS_RECIPROCITY_GATE');
    expect(result.notice).toContain('strict');
    expect(result.notice).toContain('warn | block');
  });
});

describe('SAMEAS_RECIPROCITY_GATE (warn vs. block)', () => {
  it('warn-Modus belässt bestätigte Drift bei Exit-Code 0 mit ::warning::-Annotationen', () => {
    const decision = decideSameAsReciprocity(
      [
        {
          id: 'pinterest-domain-verify',
          label: 'Pinterest',
          status: 'warn',
          summary: 'Token fehlt',
          warningTitle: 'Pinterest-Domain-Verifizierung fehlt',
          warningMessage: 'NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY ist leer.',
        },
        { id: 'github-repo-metadata', label: 'GitHub', status: 'ok', summary: 'OK' },
      ],
      'warn'
    );
    expect(decision.exitCode).toBe(0);
    expect(decision.mode).toBe('warn');
    expect(decision.annotations).toEqual([
      '::warning title=Pinterest-Domain-Verifizierung fehlt::NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY ist leer.',
    ]);
    expect(decision.summary).toContain('SAMEAS_RECIPROCITY_GATE=warn');
  });

  it('block-Modus liefert Exit-Code 1 bei bestätigter GitHub-Metadaten-Drift', async () => {
    const mockFetch: typeof fetch = () =>
      Promise.resolve(
        new Response(JSON.stringify({ description: '', homepage: '', topics: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const decision = await runSameAsReciprocityCheck({
      canonical: CANONICAL,
      pinterestVerifyToken: 'valid-token',
      fetchImpl: mockFetch,
      mode: 'block',
    });

    expect(decision.exitCode).toBe(1);
    expect(decision.mode).toBe('block');
    expect(decision.annotations).toHaveLength(1);
    expect(decision.annotations[0]).toMatch(/^::error title=GitHub-Metadaten-Drift/);
    expect(decision.summary).toContain('Deploy gestoppt');
    expect(decision.summary).toContain('SAMEAS_RECIPROCITY_GATE=block');
  });

  it('block-Modus liefert Exit-Code 1 bei leerem NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY', async () => {
    const mockFetch: typeof fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            description: CANONICAL.description,
            homepage: CANONICAL.homepage,
            topics: CANONICAL.keywords,
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      );

    const decision = await runSameAsReciprocityCheck({
      canonical: CANONICAL,
      pinterestVerifyToken: '',
      fetchImpl: mockFetch,
      mode: 'block',
    });

    expect(decision.exitCode).toBe(1);
    expect(decision.annotations).toHaveLength(1);
    expect(decision.annotations[0]).toMatch(/^::error title=Pinterest-Domain-Verifizierung fehlt::/);
    expect(decision.summary).toContain('Deploy gestoppt');
  });

  it('block-Modus liefert Exit-Code 0, wenn alle Prüfungen OK sind (trotz manuellem external-profiles-Hinweis)', async () => {
    const mockFetch: typeof fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            description: CANONICAL.description,
            homepage: CANONICAL.homepage,
            topics: CANONICAL.keywords,
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      );

    const decision = await runSameAsReciprocityCheck({
      canonical: CANONICAL,
      pinterestVerifyToken: 'valid-token',
      fetchImpl: mockFetch,
      mode: 'block',
    });

    expect(decision.exitCode).toBe(0);
    expect(decision.annotations).toEqual([]);
    expect(decision.summary).not.toContain('Deploy gestoppt');
  });

  it('block-Modus bleibt bei Exit-Code 0 bei HTTP 403, HTTP 429 und Netzwerkfehlern (inconclusive)', async () => {
    const responses: Array<typeof fetch> = [
      () => Promise.resolve(new Response('Forbidden', { status: 403 })),
      () => Promise.resolve(new Response('Too Many Requests', { status: 429 })),
      () => Promise.reject(new Error('ETIMEDOUT')),
    ];

    for (const fetchImpl of responses) {
      const decision = await runSameAsReciprocityCheck({
        canonical: CANONICAL,
        pinterestVerifyToken: 'valid-token',
        fetchImpl,
        mode: 'block',
      });
      expect(decision.exitCode).toBe(0);
      expect(decision.annotations).toEqual([]);
      expect(decision.summary).toContain('ℹ️ Nicht prüfbar');
      expect(decision.summary).not.toContain('Deploy gestoppt');
    }
  });
});
