import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

let child: ChildProcess | undefined;
let tempRoot: string | undefined;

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

function getStatus(port: number, path: string): Promise<number> {
  return new Promise((resolveStatus, reject) => {
    const request = httpRequest({ hostname: '127.0.0.1', port, path }, (response) => {
      response.resume();
      response.once('end', () => resolveStatus(response.statusCode ?? 0));
    });
    request.once('error', reject);
    request.end();
  });
}

async function waitForServer(port: number): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    try {
      await getStatus(port, '/');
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
    expect(await getStatus(port, '/%E0%A4%A')).toBe(400);
    expect(await getStatus(port, '/')).toBe(200);
    expect(child.exitCode).toBeNull();
  });
});
