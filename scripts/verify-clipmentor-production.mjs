import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run this check with npm run verify:clipmentor-production');

const {
  OPENCHATCUT_DEV_PROFILE_ID: _profile,
  OPENCHATCUT_PROJECT_STORE_AUTH_DIR: _auth,
  OPENCHATCUT_GENERATION_JOB_STORE: _jobs,
  OPENCHATCUT_SQLITE_STORE: _store,
  ...env
} = process.env;
const root = await mkdtemp(join(tmpdir(), 'clipmentor-production-verify-'));
try {
  const result = spawnSync(process.execPath, [npm, 'run', 'verify:clipmentor-production:checks'], {
    env: { ...env, OPENCHATCUT_DATA_DIR: root },
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rm(root, { recursive: true, force: true });
}
