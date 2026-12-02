import assert from 'node:assert/strict';
import { DerivativeQueue } from '../derivative-queue.ts';
import {
  selectMultipartGcVictims,
  type MultipartGcLimits,
  type MultipartSessionInfo,
} from './upload-multipart.ts';
import {
  previewFingerprint,
  selectPreviewEvictions,
  type PreviewCacheEntry,
} from './media-preview.ts';

const now = 100_000;

// A disconnected viewer can immediately reopen the same media while the old writer drains.
{
  const queue = new DerivativeQueue(2);
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const old = queue.acquire('frame', async signal => {
    started.resolve();
    await finish.promise;
    signal.throwIfAborted();
  });
  await started.promise;
  old.release();
  let writes = 0;
  const reopened = queue.acquire('frame', async () => ++writes);
  const secondViewer = queue.acquire('frame', async () => ++writes);
  assert.notEqual(reopened.promise, old.promise);
  assert.equal(secondViewer.promise, reopened.promise);
  const unrelated = queue.acquire('other', async () => 'ready');
  assert.equal(await unrelated.promise, 'ready');
  assert.equal(writes, 0, 'the replacement waits until the old writer exits');
  const aborted = assert.rejects(old.promise, { name: 'AbortError' });
  finish.resolve();
  await aborted;
  assert.equal(await reopened.promise, 1);
  assert.equal(await secondViewer.promise, 1);
  unrelated.release(); reopened.release(); secondViewer.release();
}
const limits: MultipartGcLimits = {
  idleTtlMs: 10_000,
  absoluteTtlMs: 60_000,
  activeGraceMs: 1_000,
  maxSessions: 3,
  maxBytes: 100,
};
const sessions: MultipartSessionInfo[] = [
  { uploadId: 'expired1', createdAt: 1, updatedAt: 1, bytes: 40 },
  { uploadId: 'active01', createdAt: 1, updatedAt: 1, bytes: 40, active: true },
  { uploadId: 'recent01', createdAt: 1, updatedAt: now - 100, bytes: 40 },
];
const ttlVictims = selectMultipartGcVictims(sessions, limits, now);
assert.equal(ttlVictims.has('expired1'), true, 'expired inactive multipart sessions are collected');
assert.equal(ttlVictims.has('active01'), false, 'an in-flight multipart session is never collected');
assert.equal(ttlVictims.has('recent01'), false, 'recent activity protects a multipart session');

const byteVictims = selectMultipartGcVictims([
  { uploadId: 'oldbytes', createdAt: now - 5_000, updatedAt: now - 2_000, bytes: 70 },
  { uploadId: 'newbytes', createdAt: now - 5_000, updatedAt: now - 1_500, bytes: 50 },
], limits, now);
assert.deepEqual([...byteVictims], ['oldbytes'], 'byte pressure evicts the least-recent inactive session');

const source = { size: 4_096, mtimeMs: 1_234.5 };
assert.notEqual(
  previewFingerprint(source),
  previewFingerprint({ ...source, mtimeMs: source.mtimeMs + 1 }),
  'preview cache invalidates when source mtime changes',
);
assert.match(previewFingerprint(source), /^preview-v3-/, 'preview cache identity includes the transform version');
assert.notEqual(
  previewFingerprint(source),
  previewFingerprint({ ...source, size: source.size + 1 }),
  'preview cache invalidates when source size changes',
);

const previewEntries: PreviewCacheEntry[] = [
  { path: 'old.jpg', bytes: 70, lastAccessedAt: 1 },
  { path: 'new.jpg', bytes: 50, lastAccessedAt: 2 },
];
assert.deepEqual(
  selectPreviewEvictions(previewEntries, 80),
  ['old.jpg'],
  'preview LRU enforces an aggregate byte budget',
);
