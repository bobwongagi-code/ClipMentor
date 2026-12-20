import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {getKey} from './keystore.ts';
import {assertCurrentStorageProfile, runtimeProfile} from './runtime-profile.ts';

const model = 'gpt-6.3-astra';
const base = 'https://rootifyaiapi.rootifyglobal.com/v1';
const profile = runtimeProfile();
// A different profile (including a new data directory with the same id) gets its own entry.
const account = createHash('sha256').update(JSON.stringify([profile.id, profile.rootDir, base])).digest('hex');
const service = 'com.rootify.clipmentor.astra';
const match = ['-s', service, '-a', account];
const unavailable = () => Error('astra_keychain_unavailable');

// security -i reads commands from a pipe. Keep secrets out of argv, env and child process errors.
function security(args: string[], input?: string): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const child = execFile('/usr/bin/security', args, {timeout: 5000, env: {}, maxBuffer: 16384}, (error, stdout) => {
      if (error?.code === 44 && ['find-generic-password', 'delete-generic-password'].includes(args[0])) {
        return resolve(undefined);
      }
      if (error) return reject(unavailable());
      resolve(stdout.trim());
    });
    child.stdin?.on('error', () => reject(unavailable()));
    child.stdin?.end(input);
  });
}

// The interactive command must be exactly one line and one literal password argument.
export function validAstraKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._~+/=-]{1,768}$/.test(value);
}

export const astraKeychain = {
  supported: process.platform === 'darwin',
  async read() {
    const value = await security(['find-generic-password', ...match, '-w']);
    if (value !== undefined && !validAstraKey(value)) throw unavailable();
    return value;
  },
  async update(key: string | null) {
    assertCurrentStorageProfile(profile);
    if (!this.supported || (key !== null && !validAstraKey(key))) throw unavailable();
    if (key === null) await security(['delete-generic-password', ...match]);
    else await security(['-i'], `add-generic-password -U ${match.join(' ')} -w "${key}"\n`);
    // Interactive security can exit successfully even if the command failed.
    if ((await this.read() ?? null) !== key) throw unavailable();
  },
};

export type AstraConfig = {base: string; model: string; key: string};

export function serverAstra() {
  return {key: getKey('CLIPMENTOR_ASTRA_API_KEY'), base: getKey('CLIPMENTOR_ASTRA_BASE_URL'),
    model: getKey('CLIPMENTOR_ASTRA_MODEL') || model};
}

// Resolve once per blueprint so an unreadable standby cannot enter the route table.
export async function productAstra(vault = astraKeychain): Promise<AstraConfig> {
  const server = serverAstra();
  if (server.key || server.base || !vault.supported) return server;
  try {
    const key = await vault.read();
    return key ? {base, model, key} : server;
  } catch {
    console.warn('ClipMentor Astra standby unavailable', 'astra_keychain_unavailable');
    return server;
  }
}
