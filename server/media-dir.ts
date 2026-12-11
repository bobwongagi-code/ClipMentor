// Server-only asset storage. The renderer-facing URL always remains /media/uploads/<name>.
// The default profile preserves MEDIA_DIR → worktree default → R2 read-through semantics
// and legacy-copy behavior. Isolated development profiles use only their profile media
// directory: no legacy fallback, legacy copy, MEDIA_DIR override, or R2 read-through.
import { randomUUID } from 'node:crypto';
import { constants, createReadStream, existsSync } from 'node:fs';
import { copyFile, link, lstat, mkdir, readdir, rename, stat, unlink, writeFile, type FileHandle } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { getKey, type KeyName } from './keystore.ts';
import { getUploadObjectToFile, r2Config } from './r2.ts';
import {
  isIsolatedDevProfile,
  runtimeProfile,
  type RuntimeProfile,
} from './runtime-profile.ts';
import { resolveMediaReference } from './media-references.ts';
import { sha256File } from '../shared/node-content-hash.ts';
import { exportAttemptIdFromFilename } from '../shared/export-media-names.ts';
export { exportAttemptIdFromFilename } from '../shared/export-media-names.ts';

export const DEFAULT_UPLOAD_DIR = join(process.cwd(), 'public', 'media', 'uploads');

/** Security judgment of uploaded file name (shared by all readers and writers): single paragraph (no path separation), not starting with a dot (exclude
 * Traversal and .part/.sync intermediate state), no control characters. Allows Chinese and other Unicode names (actually existing in the asset library,
 * `\w` Whitelisting will leak them to SPA false 200). */
export function isSafeUploadName(name: string): boolean {
  if (!name || name.startsWith('.')) return false;
  if (name.includes('/') || name.includes('\\')) return false;
  if ([...name].some((ch) => {
    const code = ch.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  })) return false;
  return true;
}

const EXPORT_MEDIA_ID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const RESERVED_EXPORT_ASSET_ID = new RegExp(`^openchatcut-(?:derived|export-job)-${EXPORT_MEDIA_ID}$`, 'i');

export function isReservedExportAssetId(id: string): boolean {
  return RESERVED_EXPORT_ASSET_ID.test(id);
}

/** Expand ~/ and require an absolute path; illegal (relative path) returns null. */
export function expandMediaDir(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const expanded = t === '~' ? homedir() : t.replace(/^~(?=\/)/, homedir());
  if (!isAbsolute(expanded)) return null;
  return resolve(expanded);
}

/** Current writable asset directory. Isolated profiles never consult MEDIA_DIR. */
export function uploadDir(
  profile: RuntimeProfile = runtimeProfile(),
  configuredMediaDir?: string,
): string {
  if (isIsolatedDevProfile(profile)) return profile.mediaDir;
  return expandMediaDir(configuredMediaDir ?? getKey('MEDIA_DIR')) ?? profile.mediaDir;
}

/** Ordered local read roots. Isolated profiles can read only their own media directory. */
export function uploadReadDirs(
  profile: RuntimeProfile = runtimeProfile(),
  configuredMediaDir?: string,
): readonly string[] {
  const writable = uploadDir(profile, configuredMediaDir);
  if (isIsolatedDevProfile(profile) || writable === profile.mediaDir) return [writable];
  return [writable, profile.mediaDir];
}

export function isCustomUploadDir(profile: RuntimeProfile = runtimeProfile()): boolean {
  return uploadDir(profile) !== profile.mediaDir;
}

/** Resolve an upload only through the active profile's ordered local read roots. */
export function resolveUploadFile(
  name: string,
  profile: RuntimeProfile = runtimeProfile(),
  configuredMediaDir?: string,
): string | null {
  if (!isSafeUploadName(name) || exportAttemptIdFromFilename(name)) return null;
  for (const d of uploadReadDirs(profile, configuredMediaDir)) {
    const file = join(d, name);
    if (existsSync(file)) return file;
    const referenced = resolveMediaReference(d, name);
    if (referenced) return referenced;
  }
  return null;
}

/** Return the external source only when the winning upload entry is a reference. */
export function resolveUploadReference(
  name: string,
  profile: RuntimeProfile = runtimeProfile(),
  configuredMediaDir?: string,
): string | null {
  if (!isSafeUploadName(name) || exportAttemptIdFromFilename(name)) return null;
  for (const directory of uploadReadDirs(profile, configuredMediaDir)) {
    if (existsSync(join(directory, name))) return null;
    const referenced = resolveMediaReference(directory, name);
    if (referenced) return referenced;
  }
  return null;
}

export interface ResolvedUploadFile {
  file: string;
  contentType: string;
  bytes: number;
  cached: boolean;
}

export interface UploadHydrationDependencies {
  resolveLocal: (name: string) => string | null;
  cloudAvailable: () => boolean;
  uploadDirectory: () => string;
  downloadToFile: typeof getUploadObjectToFile;
}

const defaultUploadHydrationDependencies: UploadHydrationDependencies = {
  resolveLocal: resolveUploadFile,
  cloudAvailable: () => r2Config() !== null,
  uploadDirectory: uploadDir,
  downloadToFile: getUploadObjectToFile,
};
const uploadHydrations = new Map<string, Promise<ResolvedUploadFile | null>>();
const uploadMutationQueues = new Map<string, Promise<void>>();

/** Serialize every local/cloud publication for one upload object identity. */
export function enqueueUploadMutation<T>(name: string, work: () => Promise<T>): Promise<T> {
  const previous = uploadMutationQueues.get(name) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(work);
  const settled = run.then(() => undefined, () => undefined);
  uploadMutationQueues.set(name, settled);
  void settled.finally(() => {
    if (uploadMutationQueues.get(name) === settled) uploadMutationQueues.delete(name);
  });
  return run;
}

async function resolveOrHydrateUploadFileOnce(
  name: string,
  dependencies: UploadHydrationDependencies,
  signal?: AbortSignal,
  onHydrationPaths?: (partPath: string, finalPath: string) => void,
): Promise<ResolvedUploadFile | null> {
  signal?.throwIfAborted();
  const local = dependencies.resolveLocal(name);
  if (local) {
    try {
      const info = await stat(local);
      signal?.throwIfAborted();
      if (info.isFile()) {
        return { file: local, contentType: mimeFor(name), bytes: info.size, cached: true };
      }
    } catch {
      signal?.throwIfAborted();
      // A concurrent removal is a cache miss; let the R2 read-through restore it.
    }
  }

  if (!dependencies.cloudAvailable()) return null;
  const directory = dependencies.uploadDirectory();
  await mkdir(directory, { recursive: true });
  signal?.throwIfAborted();
  const partPath = join(directory, `.${name}.part`);
  const finalPath = join(directory, name);
  onHydrationPaths?.(partPath, finalPath);
  let published = false;
  try {
    const object = await dependencies.downloadToFile(name, partPath, { signal });
    signal?.throwIfAborted();
    if (!object) return null;
    const contentType = object.contentType.split(';', 1)[0]?.trim().toLowerCase();
    if (contentType === 'text/html') return null;
    await rename(partPath, finalPath);
    signal?.throwIfAborted();
    published = true;
    return {
      file: finalPath,
      contentType: object.contentType,
      bytes: object.bytes,
      cached: false,
    };
  } finally {
    await unlink(partPath).catch(() => undefined);
    if (!published && signal?.aborted) await unlink(finalPath).catch(() => undefined);
  }
}

/** Resolve locally or share one atomic R2 hydration among all concurrent readers of the same safe name. */
export function resolveOrHydrateUploadFile(
  name: string,
  dependencies: UploadHydrationDependencies = defaultUploadHydrationDependencies,
  signal?: AbortSignal,
): Promise<ResolvedUploadFile | null> {
  if (!isSafeUploadName(name) || exportAttemptIdFromFilename(name)) return Promise.resolve(null);
  signal?.throwIfAborted();
  if (signal) {
    let hydrationPaths: { partPath: string; finalPath: string } | null = null;
    const queued = enqueueUploadMutation(
      name,
      () => resolveOrHydrateUploadFileOnce(
        name,
        dependencies,
        signal,
        (partPath, finalPath) => {
          hydrationPaths = { partPath, finalPath };
        },
      ),
    );
    const deferred = Promise.withResolvers<ResolvedUploadFile | null>();
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    const rejectAfterAbortCleanup = async () => {
      try {
        const paths = hydrationPaths as { partPath: string; finalPath: string } | null;
        if (paths) {
          await Promise.all([
            unlink(paths.partPath).catch(() => undefined),
            unlink(paths.finalPath).catch(() => undefined),
          ]);
        }
      } finally {
        deferred.reject(signal.reason);
      }
    };
    const onAbort = () => {
      cleanup();
      void rejectAfterAbortCleanup();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    queued.then(
      (value) => {
        cleanup();
        deferred.resolve(value);
      },
      (error: unknown) => {
        cleanup();
        deferred.reject(error);
      },
    );
    return deferred.promise;
  }
  const inFlight = uploadHydrations.get(name);
  if (inFlight) return inFlight;

  const shared = enqueueUploadMutation(
    name,
    () => resolveOrHydrateUploadFileOnce(name, dependencies),
  ).finally(() => {
    uploadHydrations.delete(name);
  });
  uploadHydrations.set(name, shared);
  return shared;
}

// ── Directly stream disk files (the custom directory is outside public/ and cannot be reached by Vite static service) ──────────

const MIME: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac',
  ogg: 'audio/ogg', opus: 'audio/opus', flac: 'audio/flac',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
  webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif',
  srt: 'application/x-subrip', vtt: 'text/vtt', txt: 'text/plain', json: 'application/json',
};

export function mimeFor(name: string): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return MIME[ext] ?? 'application/octet-stream';
}

/** GET/HEAD A disk file, supports single segment Range (206/416, video seek dependent). */
export async function serveDiskFile(req: IncomingMessage, res: ServerResponse, file: string, opened?: FileHandle): Promise<void> {
  const info = await (opened ? opened.stat() : stat(file));
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  let start = 0;
  let end = info.size - 1;
  let status = 200;
  if (range && (range[1] !== '' || range[2] !== '')) {
    if (range[1] === '') start = Math.max(0, info.size - Number(range[2]));  // bytes=-N suffix segment
    else {
      start = Number(range[1]);
      if (range[2] !== '') end = Math.min(end, Number(range[2]));
    }
    if (start > end || start >= info.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
      res.end();
      return;
    }
    status = 206;
  }
  const contentType = mimeFor(file);
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
    'Content-Length': String(end - start + 1),
  };
  if (contentType === 'image/svg+xml') {
    headers['Content-Security-Policy'] = 'sandbox';
    if (req.headers['sec-fetch-dest'] === 'document') {
      headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(basename(file))}`;
    }
  }
  if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
  res.writeHead(status, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  if (opened) {
    // Headers were sent. A failed stream terminates the response instead of
    // asking its caller to write a second response on the same socket.
    await pipeline(opened.createReadStream({ start, end, autoClose: false }), res).catch(() => res.destroy());
    return;
  }
  await pipeline(createReadStream(file, { start, end }), res).catch(() => res.destroy());
}

// ── Start synchronization ────────────────────────────────────────────────────────

async function compareUpload(source: string, target: string) {
  const existing = await lstat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (!existing) return 'missing';
  return existing.isFile() && await sha256File(source) === await sha256File(target) ? 'equal' : 'conflict';
}

async function publishMissingUpload(part: string, target: string) {
  try {
    await link(part, target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (!code || !['EPERM', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP'].includes(code)) throw error;
    await copyFile(part, target, constants.COPYFILE_EXCL);
  }
}

/** Copy the missing assets in the old directory (the original files are retained;.sync transfer atoms are dropped).
 * Idempotent, skip existing files by file name; return the number of successful copies.*/
export async function syncUploadDirectories(
  source: string,
  target: string,
  log: (msg: string) => void,
  verifyExisting = false,
  include: (name: string, sourceFile: string) => boolean | Promise<boolean> = () => true,
): Promise<number> {
  if (resolve(source) === resolve(target)) return 0;
  await mkdir(target, { recursive: true });
  const entries = await readdir(source, { withFileTypes: true }).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return [];
    throw err;
  });
  const missing: string[] = [];
  const conflicts: string[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !isSafeUploadName(entry.name)) continue;
    const sourceFile = join(source, entry.name);
    if (!await include(entry.name, sourceFile)) continue;
    const targetFile = join(target, entry.name);
    if (verifyExisting) {
      const match = await compareUpload(sourceFile, targetFile);
      if (match === 'conflict') conflicts.push(entry.name);
      if (match !== 'missing') continue;
    } else if (existsSync(targetFile)) continue;
    missing.push(entry.name);
  }
  if (conflicts.length) throw new Error('the target contains a different upload with the same name: ' + conflicts.join(', '));
  let copied = 0;
  for (const name of missing) {
    const sourceFile = join(source, name);
    const targetFile = join(target, name);
    const part = join(target, `.${name}${verifyExisting ? `.${randomUUID()}` : ''}.sync`);
    try {
      await copyFile(sourceFile, part);
      if (verifyExisting) {
        try { await publishMissingUpload(part, targetFile); }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
          if (await compareUpload(part, targetFile) !== 'equal') throw new Error('conflicting upload: ' + name);
          continue;
        }
      } else {
        await rename(part, targetFile);
      }
      copied += 1;
    } finally {
      await unlink(part).catch(() => undefined);
    }
  }
  if (copied > 0) log(`[media-dir] 已迁移 ${copied} 个素材:${source} → ${target}`);
  return copied;
}

/** Copy legacy default assets only for the ordinary configurable-media profile. */
export async function syncLegacyUploads(
  log: (msg: string) => void,
  profile: RuntimeProfile = runtimeProfile(),
  includeExport?: (name: string, file: string) => boolean | Promise<boolean>,
): Promise<void> {
  if (isIsolatedDevProfile(profile) || !isCustomUploadDir(profile)) return;
  try {
    await syncUploadDirectories(profile.mediaDir, uploadDir(profile), log, false,
      (name, file) => !exportAttemptIdFromFilename(name) || (includeExport?.(name, file) ?? false));
  } catch (err) {
    log(`[media-dir] 老素材同步失败:${err instanceof Error ? err.message : String(err)}`);
  }
}

// ── Test connection probe ────────────────────────────────────────────────────

interface DirProbeBody { ok: boolean; note?: string; error?: string; }

/** Local save directory probe: Heng 200 + JSON {ok,note|error} (not a network request, you should not leave if it fails
 * HTTP copy of classifyStatus) - postCheck takes error, okText takes note.*/
export async function mediaDirProbe(get: (name: KeyName) => string): Promise<Response> {
  const body = await checkMediaDir(get('MEDIA_DIR'));
  return new Response(JSON.stringify(body), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
}

export async function checkMediaDir(
  raw: string,
  profile: RuntimeProfile = runtimeProfile(),
): Promise<DirProbeBody> {
  if (isIsolatedDevProfile(profile)) {
    return { ok: false, error: '隔离开发配置固定使用独立素材目录，不能修改 MEDIA_DIR' };
  }
  if (!raw.trim()) return { ok: true, note: `未设置 · 使用默认目录 ${profile.mediaDir}` };
  const dir = expandMediaDir(raw);
  if (!dir) return { ok: false, error: '必须是绝对路径（可用 ~/ 开头）' };
  try {
    await mkdir(dir, { recursive: true });
    const probe = join(dir, `.cc-dir-probe-${process.pid}`);
    await writeFile(probe, 'ok');
    await unlink(probe);
    return { ok: true, note: `目录可写 · ${dir}` };
  } catch (err) {
    return { ok: false, error: `目录不可写 · ${err instanceof Error ? err.message : String(err)}` };
  }
}

export function mediaDirPostCheck(bodyText: string): string | null {
  try {
    const body = JSON.parse(bodyText) as DirProbeBody;
    return body.ok ? null : (body.error ?? '目录检查失败');
  } catch {
    return null;
  }
}

export function mediaDirOkText(bodyText: string): string | null {
  try {
    return (JSON.parse(bodyText) as DirProbeBody).note ?? null;
  } catch {
    return null;
  }
}
