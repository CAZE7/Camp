import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

let child: ChildProcess | undefined;
let tempRoot: string | undefined;

interface HttpResult {
  statusCode: number;
  headers: IncomingHttpHeaders;
}

async function unusedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolveListen);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No ephemeral port allocated');
  const { port } = address;
  await new Promise<void>((resolveClose, reject) =>
    server.close((error) => (error ? reject(error) : resolveClose()))
  );
  return port;
}

function getResponse(port: number, path: string): Promise<HttpResult> {
  return new Promise((resolveResult, reject) => {
    const request = httpRequest({ hostname: '127.0.0.1', port, path }, (response) => {
      response.resume();
      response.once('end', () =>
        resolveResult({ statusCode: response.statusCode ?? 0, headers: response.headers })
      );
    });
    request.once('error', reject);
    request.end();
  });
}

async function waitForServer(port: number): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    try {
      await getResponse(port, '/');
      return;
    } catch {
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 25));
    }
  }
  throw new Error('Static E2E server did not start');
}

afterEach(async () => {
  child?.kill('SIGTERM');
  child = undefined;
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
  tempRoot = undefined;
});

describe('E2E static server URL path handling', () => {
  it('answers malformed percent-encoding with 400 and stays available', async () => {
    const port = await unusedPort();
    tempRoot = await mkdtemp(join(tmpdir(), 'camp-static-server-'));
    await writeFile(join(tempRoot, 'index.html'), '<h1>ok</h1>');
    child = spawn(process.execPath, [resolve('scripts/e2e/static-server.mjs'), String(port), tempRoot], {
      stdio: 'ignore',
    });

    await waitForServer(port);
    expect((await getResponse(port, '/%E0%A4%A')).statusCode).toBe(400);
    expect((await getResponse(port, '/')).statusCode).toBe(200);
    expect(child.exitCode).toBeNull();
  });

  it('answers invalid URL request targets with 400 and stays available', async () => {
    const port = await unusedPort();
    tempRoot = await mkdtemp(join(tmpdir(), 'camp-static-server-'));
    await writeFile(join(tempRoot, 'index.html'), '<h1>ok</h1>');
    child = spawn(process.execPath, [resolve('scripts/e2e/static-server.mjs'), String(port), tempRoot], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });

    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    await waitForServer(port);
    expect((await getResponse(port, '//:80')).statusCode).toBe(400);
    expect((await getResponse(port, '//[::1')).statusCode).toBe(400);
    expect((await getResponse(port, '/')).statusCode).toBe(200);
    expect(child.exitCode).toBeNull();
    expect(stderr).not.toContain('ERR_INVALID_URL');
  });

  it('canonicalizes directory redirects and blocks protocol-relative open redirects', async () => {
    const port = await unusedPort();
    tempRoot = await mkdtemp(join(tmpdir(), 'camp-static-server-'));
    await writeFile(join(tempRoot, 'index.html'), '<h1>root</h1>');
    await mkdir(join(tempRoot, 'planer'), { recursive: true });
    await writeFile(join(tempRoot, 'planer', 'index.html'), '<h1>planer</h1>');
    await mkdir(join(tempRoot, 'my dir', 'übung'), { recursive: true });
    await writeFile(join(tempRoot, 'my dir', 'übung', 'index.html'), '<h1>unicode</h1>');

    child = spawn(process.execPath, [resolve('scripts/e2e/static-server.mjs'), String(port), tempRoot], {
      stdio: 'ignore',
    });

    await waitForServer(port);

    const openRedirectRoot = await getResponse(port, '/%2fexample.invalid%2f..');
    expect(openRedirectRoot.statusCode).toBe(308);
    expect(openRedirectRoot.headers.location).toBe('/');
    expect(openRedirectRoot.headers.location).not.toMatch(/^\/\//);
    expect(openRedirectRoot.headers.location).not.toContain('example.invalid');

    const openRedirectSubdir = await getResponse(port, '/%2fplaner');
    expect(openRedirectSubdir.statusCode).toBe(308);
    expect(openRedirectSubdir.headers.location).toBe('/planer/');
    expect(openRedirectSubdir.headers.location).not.toMatch(/^\/\//);

    const normalDir = await getResponse(port, '/planer');
    expect(normalDir.statusCode).toBe(308);
    expect(normalDir.headers.location).toBe('/planer/');

    const normalDirWithQuery = await getResponse(port, '/planer?foo=1');
    expect(normalDirWithQuery.statusCode).toBe(308);
    expect(normalDirWithQuery.headers.location).toBe('/planer/?foo=1');

    const encodedDir = await getResponse(port, '/my%20dir/%C3%BCbung');
    expect(encodedDir.statusCode).toBe(308);
    expect(encodedDir.headers.location).toBe('/my%20dir/%C3%BCbung/');
  });

  it('binds to 127.0.0.1 by default and honors HOST override', async () => {
    const waitForBanner = (proc: ChildProcess): Promise<string> =>
      new Promise((resolveBanner, rejectBanner) => {
        let output = '';
        const timer = setTimeout(
          () => rejectBanner(new Error('Timed out waiting for startup banner')),
          5_000
        );
        proc.stdout?.on('data', (chunk: Buffer) => {
          output += chunk.toString('utf8');
          if (output.includes('\n')) {
            clearTimeout(timer);
            resolveBanner(output);
          }
        });
        proc.once('exit', (code) => {
          clearTimeout(timer);
          rejectBanner(new Error(`Server exited early with code ${String(code)}`));
        });
      });

    const port = await unusedPort();
    tempRoot = await mkdtemp(join(tmpdir(), 'camp-static-server-'));
    await writeFile(join(tempRoot, 'index.html'), '<h1>ok</h1>');

    const defaultEnv: NodeJS.ProcessEnv = { ...process.env };
    delete defaultEnv.HOST;
    child = spawn(process.execPath, [resolve('scripts/e2e/static-server.mjs'), String(port), tempRoot], {
      env: defaultEnv,
      stdio: ['ignore', 'pipe', 'ignore'],
    });

    const defaultStdout = await waitForBanner(child);
    await waitForServer(port);
    expect(defaultStdout).toContain(`http://127.0.0.1:${port}`);

    child.kill('SIGTERM');
    child = undefined;

    const overridePort = await unusedPort();
    child = spawn(
      process.execPath,
      [resolve('scripts/e2e/static-server.mjs'), String(overridePort), tempRoot],
      {
        env: { ...process.env, HOST: '0.0.0.0' },
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    );

    const overrideStdout = await waitForBanner(child);
    await waitForServer(overridePort);
    expect(overrideStdout).toContain(`http://0.0.0.0:${overridePort}`);
  });
});
