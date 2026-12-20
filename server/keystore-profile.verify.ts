import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {mock} from 'node:test';
import {createServer} from 'node:http';
import {once} from 'node:events';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const profileId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const fixture = await mkdtemp(join(tmpdir(), 'openchatcut-keystore-profile-'));
const checkout = join(fixture, 'checkout');
const home = join(fixture, 'home');
const profileRoot = join(home, '.openchatcut', 'dev-profiles', profileId);
const checkoutEnv = join(checkout, '.env.local');
const profileEnv = join(profileRoot, 'settings.env');
const previousCwd = process.cwd();
const previousHome = process.env.HOME;
const previousProfile = process.env.OPENCHATCUT_DEV_PROFILE_ID;

try {
  await Promise.all([
    mkdir(checkout, { recursive: true }),
    mkdir(profileRoot, { recursive: true, mode: 0o700 }),
  ]);
  await writeFile(checkoutEnv, 'OPENAI_API_KEY=checkout-secret\n', 'utf8');
  process.chdir(checkout);
  process.env.HOME = home;
  process.env.OPENCHATCUT_DEV_PROFILE_ID = profileId;
  // Intentional module-boundary test: cwd, HOME, and profile ID must be set before initialization.
  const { setKeys } = await import('./keystore.ts');
  await setKeys({ OPENAI_API_KEY: 'isolated-secret', LLM_MODEL: 'isolated-model' });

  assert.equal(await readFile(checkoutEnv, 'utf8'), 'OPENAI_API_KEY=checkout-secret\n');
  assert.match(await readFile(profileEnv, 'utf8'), /OPENAI_API_KEY=isolated-secret/);
  assert.match(await readFile(profileEnv, 'utf8'), /LLM_MODEL=isolated-model/);
  await verifyAstra();
  await setKeys({ OPENAI_API_KEY: '' });
  assert.match(await readFile(profileEnv, 'utf8'), /^OPENAI_API_KEY=$/m);
  if (process.platform !== 'win32') assert.equal((await stat(profileEnv)).mode & 0o777, 0o600);
} finally {
  process.chdir(previousCwd);
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
  if (previousProfile === undefined) delete process.env.OPENCHATCUT_DEV_PROFILE_ID;
  else process.env.OPENCHATCUT_DEV_PROFILE_ID = previousProfile;
  await rm(fixture, { recursive: true, force: true });
}

async function verifyAstra() {
  const {setKeys, seedKeystore, keyStatus} = await import('./keystore.ts');
  const {productAstra, serverAstra, astraKeychain} = await import('./astra-credentials.ts');
  const {createAstraSettingsHandler} = await import('./plugins/clipmentor-astra-settings.ts');
  const before = await readFile(profileEnv, 'utf8');
  let stored: string | undefined;
  let reads = 0;
  const vault = {
    supported: true,
    async read() { reads++; return stored; },
    async update(value: string | null) { stored = value ?? undefined; },
  };
  const server = createServer(createAstraSettingsHandler(vault));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  const origin = `http://127.0.0.1:${address.port}`;
  const sample = 'fixture-product-only';
  async function call(status: number, body?: unknown, site = 'same-origin', path = '/') {
    const response = await fetch(origin + path, {method: body ? 'POST' : 'GET',
      headers: {Origin: origin, 'Sec-Fetch-Site': site, 'Content-Type': 'application/json'},
      body: typeof body === 'string' ? body : JSON.stringify(body)});
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const text = await response.text();
    assert.ok(!text.includes(sample));
    const data = JSON.parse(text);
    assert.deepEqual(Object.keys(data), ['state']);
    return data.state;
  }
  try {
    seedKeystore({CLIPMENTOR_ASTRA_API_KEY: '', CLIPMENTOR_ASTRA_BASE_URL: ''});
    await setKeys({CLIPMENTOR_ASTRA_API_KEY: sample});
    assert.equal(await call(200), 'empty');
    await call(403, {apiKey:sample}, 'cross-site');
    await call(400, {apiKey:sample}, 'same-origin', '/?url=x');
    await call(400, {apiKey:sample, base:'https://example.invalid'});
    await call(400, {apiKey:sample+'\nsecond'});
    await call(400, {apiKey:'abc"'});
    await call(400, {apiKey:'a'.repeat(2100)});
    await call(400, '{'+sample);
    assert.equal(stored, undefined);
    assert.equal(await call(200, {apiKey:sample}), 'saved');
    assert.equal(await call(200), 'saved');
    const beforeRoute = reads;
    const config = await productAstra(vault);
    assert.equal(config.base, 'https://rootifyaiapi.rootifyglobal.com/v1');
    assert.equal(config.model, 'gpt-6.3-astra');
    assert.equal(reads, beforeRoute + 1, 'resolve the key once before choosing routes');
    assert.equal(config.key, sample);
    await call(200, {apiKey:sample+'-replacement'});
    assert.equal((await productAstra(vault)).key, sample+'-replacement');
    seedKeystore({CLIPMENTOR_ASTRA_API_KEY:'', CLIPMENTOR_ASTRA_BASE_URL:'https://managed.invalid'});
    assert.equal(await call(200), 'incomplete');
    assert.equal((await productAstra(vault)).key, '');
    seedKeystore({CLIPMENTOR_ASTRA_API_KEY:'managed-only', CLIPMENTOR_ASTRA_BASE_URL:'https://managed.invalid'});
    assert.equal(await call(200), 'managed');
    await call(409, {remove:true});
    assert.equal((await productAstra(vault)).key, 'managed-only');
    seedKeystore({CLIPMENTOR_ASTRA_API_KEY:'', CLIPMENTOR_ASTRA_BASE_URL:''});
    assert.equal(await call(200, {remove:true}), 'empty');
    assert.deepEqual(await productAstra(vault), serverAstra());
    const broken = {...vault, read: async () => {
      throw Object.assign(Error('astra_keychain_unavailable'), {stderr:sample});
    }};
    const warn = mock.method(console, 'warn', () => {});
    try {
      assert.deepEqual(await productAstra(broken), serverAstra());
      assert.deepEqual(warn.mock.calls.map(c => c.arguments), [
        ['ClipMentor Astra standby unavailable', 'astra_keychain_unavailable'],
      ]);
    } finally {
      warn.mock.restore();
    }

    // Exercise the real exit-code mapping and HTTP readback without launching security.
    let exitCode = 44;
    const commands: string[] = [];
    const runner = mock.method(childProcess, 'execFile', (file: string, args: string[], _options: unknown,
      done: (error: {code:number}, output: string) => void) => {
      assert.equal(file, '/usr/bin/security');
      commands.push(args[0]);
      done({code:exitCode}, '');
      return {};
    });
    syncBuiltinESMExports();
    const error = mock.method(console, 'error', () => {});
    try {
      Object.assign(vault, astraKeychain, {supported:true});
      assert.equal(await call(200, {remove:true}), 'empty');
      assert.deepEqual(commands, ['delete-generic-password', 'find-generic-password']);
      assert.equal(error.mock.callCount(), 0);
      assert.equal(await call(503, {apiKey:sample}), 'unavailable', '44 must not mask a write error');
      exitCode = 1;
      await assert.rejects(vault.read(), /astra_keychain_unavailable/);
      assert.equal(await call(503), 'unavailable');
      assert.equal(await call(503, {remove:true}), 'unavailable');
    } finally {
      error.mock.restore();
      runner.mock.restore();
      syncBuiltinESMExports();
    }
    vault.supported = false;
    await call(409, {apiKey:sample});
    assert.equal(stored, undefined);
    assert.equal(await readFile(profileEnv, 'utf8'), before);
    assert.ok(!JSON.stringify(keyStatus()).includes(sample));
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
