import { isHandoffStoreKey } from '../../shared/clipmentor-handoff.ts';
import { createHash, randomUUID } from 'node:crypto';
import { access, lstat, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  isProjectStoreEntries,
  isProjectStoreKey,
  isProjectStoreRecord,
  projectIdFromProjectStoreKey,
} from '../../shared/project-store-validation.ts';
import type { ProjectStoreMutationResponse } from '../../shared/project-store-transport.ts';
import { collectStoredUploadReferences, isUploadCleanupEntry } from '../../shared/upload-cleanup-references.ts';
import { assertCurrentStorageProfile, runtimeProfile } from '../runtime-profile.ts';
import { assertDataDirRelocationReady } from '../data-dir.ts';
import { legacyProjectBulkPendingPath } from '../project-store-paths.ts';
import {
  mergeProjectEntries,
  mergeProjectIndex,
  mergeAgentSidecar,
  withoutDeletedProjects,
} from './project-store-entries.ts';
import { createAgentRuntimeStoreOperations } from './project-store-agent-runtime.ts';
import {
  executeImmediateExportRecoveryMutation,
  executeStoredExportRecoveryMutation,
  type ExportRecoveryLeaseInput,
} from './project-store-export-recovery.ts';
import {
  assertAgentSessionMigrationSafe,
  createAgentSessionStoreOperation,
  prepareAgentSessionMigrationEntries,
} from './project-store-agent-session.ts';
import { createProjectDocumentStoreOperation } from './project-store-project-document.ts';
import {
  initializeSqliteProjectStore,
  sqliteDeleteEntry,
  sqliteDeleteProjectEntries,
  sqliteReadAll,
  sqliteReadEntry,
  sqliteStoreEnabled,
  sqliteImmediateTransaction,
  sqliteWriteAll,
  sqliteWriteEntry,
} from '../storage/sqlite-store.ts';
import { DELETED_PROJECTS_KV_KEY } from '../storage/sqlite-migration.ts';
import { indexStoreKey, removeStoreKey } from '../storage/fulltext-search.ts';
import {
  atomicWriteFile,
  atomicWriteJson,
  durableMkdir,
  durableRemove,
  durableRename,
} from './project-store-durable.ts';
import {
  createProjectStoreEntryAdapter,
  type LockedProjectStore,
  type StoredEntryValue,
} from './project-store-locked.ts';
import {
  commitLegacyProjectEdit,
  recoverLegacyProjectEdit,
  type CommitEditRows,
} from './project-store-edit-journal.ts';
import { withProjectStoreProcessLock } from './project-store-process-lock.ts';

export type {
  LockedProjectStore,
  StoredEntryValue,
} from './project-store-locked.ts';

const profile = runtimeProfile();
const {
  legacyStorePath: LEGACY_STORE_PATH,
  legacyBackupPath: LEGACY_BACKUP_PATH,
  directory: STORE_DIR,
  indexPath: INDEX_PATH,
  quarantineDir: QUARANTINE_DIR,
  readyPath: READY_PATH,
  tombstonePath: DELETED_PROJECTS_PATH,
} = profile.projectStore;
const PROJECT_DOCUMENT_KEY = /^project:(.+)$/;
const PROJECT_EDIT_OWNERSHIP_PREFIX = 'project-edit-ownership:';
const VALID_PROJECT_ID = /^[a-zA-Z0-9_-]{1,160}$/;

interface StoreFile {
  version: 1;
  entries: Record<string, unknown>;
}


async function readLegacyStore(): Promise<{ exists: boolean; store: StoreFile }> {
  try {
    const parsed: unknown = JSON.parse(await readFile(LEGACY_STORE_PATH, 'utf8'));
    if (!isProjectStoreRecord(parsed) || parsed.version !== 1 || !isProjectStoreEntries(parsed.entries)) {
      throw new Error('invalid legacy project store');
    }
    return { exists: true, store: { version: 1, entries: parsed.entries } };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { exists: false, store: { version: 1, entries: {} } };
    }
    throw error;
  }
}

const entryPath = (key: string) => key === 'projects'
  ? INDEX_PATH
  : join(STORE_DIR, `${encodeURIComponent(key)}.json`);

async function writeStoredEntry(key: string, value: unknown): Promise<void> {
  if (sqliteStoreEnabled()) {
    await sqliteWriteEntry(key, value);
    indexStoreKey(key, value);
    return;
  }
  await atomicWriteJson(entryPath(key), value);
}
interface QuarantinedEntry {
  version: 1;
  kind: 'quarantined-project-store-entry';
  key: string;
  quarantinedAt: number;
  quarantineFile: string;
}

async function quarantineUnknownEntryFile(file: string): Promise<void> {
  await durableMkdir(QUARANTINE_DIR, true);
  await durableRename(
    join(STORE_DIR, file),
    join(QUARANTINE_DIR, `${file}.${randomUUID()}.corrupt`),
  );
}

async function quarantineEntryFile(file: string, key: string): Promise<QuarantinedEntry> {
  const quarantineFile = `${file}.${Date.now()}.${randomUUID()}.corrupt`;
  await durableMkdir(QUARANTINE_DIR, true);
  await durableRename(join(STORE_DIR, file), join(QUARANTINE_DIR, quarantineFile));
  const marker: QuarantinedEntry = {
    version: 1,
    kind: 'quarantined-project-store-entry',
    key,
    quarantinedAt: Date.now(),
    quarantineFile,
  };
  await atomicWriteJson(entryPath(key), marker);
  return marker;
}

async function readDeletedProjects(): Promise<Record<string, number>> {
  if (sqliteStoreEnabled()) {
    const row = await sqliteReadEntry(DELETED_PROJECTS_KV_KEY);
    if (!row.found) return {};
    const parsed = row.value;
    if (!isProjectStoreRecord(parsed)) throw new Error('invalid deleted project registry');
    const entries = Object.entries(parsed);
    if (!entries.every(([id, deletedAt]) => VALID_PROJECT_ID.test(id) && typeof deletedAt === 'number')) {
      throw new Error('invalid deleted project registry');
    }
    return Object.fromEntries(entries) as Record<string, number>;
  }
  try {
    const parsed: unknown = JSON.parse(await readFile(DELETED_PROJECTS_PATH, 'utf8'));
    if (!isProjectStoreRecord(parsed)) throw new Error('invalid deleted project registry');
    const entries = Object.entries(parsed);
    if (!entries.every(([id, deletedAt]) => VALID_PROJECT_ID.test(id) && typeof deletedAt === 'number')) {
      throw new Error('invalid deleted project registry');
    }
    return Object.fromEntries(entries) as Record<string, number>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

async function writeDeletedProjects(projects: Record<string, number>): Promise<void> {
  if (sqliteStoreEnabled()) {
    await sqliteWriteEntry(DELETED_PROJECTS_KV_KEY, projects);
    return;
  }
  await atomicWriteJson(DELETED_PROJECTS_PATH, projects);
}

async function writeEntries(entries: Record<string, unknown>): Promise<void> {
  if (sqliteStoreEnabled()) {
    await sqliteWriteAll(entries);
    return;
  }
  await durableMkdir(STORE_DIR, true);
  const ordered = Object.entries(entries).sort(([left], [right]) => {
    if (left === 'projects') return 1;
    if (right === 'projects') return -1;
    return left.localeCompare(right);
  });
  for (const [key, value] of ordered) await writeStoredEntry(key, value);
}

async function readDirectoryEntries(mediaCleanupOnly = false): Promise<Record<string, unknown>> {
  if (sqliteStoreEnabled()) return sqliteReadAll(mediaCleanupOnly);
  const entries: Record<string, unknown> = {};
  for (const file of await readdir(STORE_DIR)) {
    if (!file.endsWith('.json')) continue;
    const encodedKey = file.slice(0, -'.json'.length);
    // Store keys contain only ASCII identifiers and colons; avoid parsing unrelated rows.
    if (mediaCleanupOnly && !isUploadCleanupEntry(encodedKey.replace(/%3a/ig, ':'))) continue;
    let key: string;
    try {
      key = decodeURIComponent(encodedKey);
    } catch {
      if (mediaCleanupOnly) throw new Error('Project media references could not be verified');
      await quarantineUnknownEntryFile(file);
      continue;
    }
    if (!isProjectStoreKey(key)) {
      if (mediaCleanupOnly) throw new Error('Project media references could not be verified');
      await quarantineUnknownEntryFile(file);
      continue;
    }
    if (mediaCleanupOnly && !isUploadCleanupEntry(key)) continue;
    const raw = await readFile(join(STORE_DIR, file), 'utf8');
    try {
      entries[key] = JSON.parse(raw);
    } catch {
      if (mediaCleanupOnly) throw new Error('Project media references could not be verified');
      entries[key] = await quarantineEntryFile(file, key);
    }
  }
  return entries;
}

async function readyExists(): Promise<boolean> {
  try {
    await access(READY_PATH);
    return true;
  } catch {
    return false;
  }
}

async function migrateLegacyStore(): Promise<void> {
  if (await readyExists()) return;
  const legacy = await readLegacyStore();
  await writeEntries(legacy.store.entries);
  await atomicWriteFile(READY_PATH, '1\n');
  if (!legacy.exists) return;
  await durableRemove(LEGACY_BACKUP_PATH);
  await durableRename(LEGACY_STORE_PATH, LEGACY_BACKUP_PATH);
}

let legacyStoreReady: Promise<void> | undefined;
async function ensureStoreReady(): Promise<void> {
  // SQLite backend: no JSON dir / .ready / legacy-file migration needed; the
  // database self-creates its directory and schema (phase 1 adds import).
  if (sqliteStoreEnabled()) return;
  if (await readyExists()) return;
  legacyStoreReady ??= migrateLegacyStore();
  try {
    await legacyStoreReady;
  } catch (error) {
    legacyStoreReady = undefined;
    throw error;
  }
}

export async function readStore(): Promise<StoreFile> {
  return serializeProjectStore(async () => {
    await ensureStoreReady();
    const deletedIds = new Set(Object.keys(await readDeletedProjects()));
    const entries = withoutDeletedProjects(await readDirectoryEntries(), deletedIds);
    if (!isProjectStoreEntries(entries)) throw new Error('invalid project store entries');
    return { version: 1, entries };
  });
}

/** Verify stable, persisted references under the same lock as project edits
 * and version writes. Keep it held through the local unlink callback. */
export async function withUploadCleanupReferences<T>(work: (refs: ReadonlySet<string>) => Promise<T>): Promise<T> {
  return serializeProjectStore(async () => {
    await ensureStoreReady();
    const deletedIds = new Set(Object.keys(await readDeletedProjects()));
    const entries = await readDirectoryEntries(true);
    if (entries.projects !== undefined && !Array.isArray(entries.projects)) {
      throw new Error('Project index references could not be verified');
    }
    return work(collectStoredUploadReferences(withoutDeletedProjects(entries, deletedIds)));
  });
}

export async function mergeStoredEntries(incoming: Record<string, unknown>): Promise<StoreFile> {
  if (!isProjectStoreEntries(incoming)) throw new Error('invalid project store entries');
  return serializeProjectStore(async () => {
    await ensureStoreReady();
    const deletedIds = new Set(Object.keys(await readDeletedProjects()));
    const current = await readDirectoryEntries();
    await assertAgentSessionMigrationSafe(createLockedProjectStore(deletedIds), current, incoming);
    const prepared = prepareAgentSessionMigrationEntries(current, incoming);
    const next: StoreFile = {
      version: 1,
      entries: mergeProjectEntries(current, prepared, deletedIds),
    };
    if (sqliteStoreEnabled()) await writeEntries(next.entries);
    else await writeLegacyMergedEntries(incoming, next.entries);
    for (const [key, value] of Object.entries(next.entries)) {
      if (key.startsWith('chat:') || key.startsWith('project:')) indexStoreKey(key, value);
    }
    return next;
  });
}

async function writeLegacyMergedEntries(
  incoming: Record<string, unknown>,
  entries: Record<string, unknown>,
): Promise<void> {
  const path = legacyProjectBulkPendingPath(profile.rootDir);
  const sha256 = createHash('sha256').update(JSON.stringify(incoming)).digest('hex');
  let pending: unknown;
  try { pending = JSON.parse(await readFile(path, 'utf8')) as unknown; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new Error('could not verify the pending project bulk write', { cause: error });
    }
  }
  if (pending === undefined) await atomicWriteJson(path, { version: 1, sha256 });
  else if (!isProjectStoreRecord(pending) || pending.version !== 1 || pending.sha256 !== sha256) {
    throw new Error('a different legacy project bulk write is incomplete; retry the original import');
  }
  await writeEntries(entries);
  try { await durableRemove(path); }
  catch (error) {
    try { await lstat(path); }
    catch (readError) {
      if ((readError as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw readError;
    }
    throw error;
  }
}

export async function setStoredEntry(key: string, value: unknown): Promise<void> {
  if (!isProjectStoreKey(key)) throw new Error('invalid project store entry key');
  if (isHandoffStoreKey(key) || key.startsWith(PROJECT_EDIT_OWNERSHIP_PREFIX)
    || key.startsWith('agent-session-generation:') || key.startsWith('clipmentor-blueprint-pause:')) {
    throw new Error('project store entry is server-managed');
  }
  await serializeProjectStore(async () => {
    await ensureStoreReady();
    const deletedIds = new Set(Object.keys(await readDeletedProjects()));
    const projectId = projectIdFromProjectStoreKey(key);
    if (projectId && deletedIds.has(projectId)) return;
    if (key === 'projects') {
      const current = await readEntryFile('projects');
      const safeCurrent = withoutDeletedProjects(
        { projects: current.found ? current.value : [] },
        deletedIds,
      ).projects;
      const safe = withoutDeletedProjects({ projects: value }, deletedIds).projects;
      const merged = mergeProjectIndex(safeCurrent, safe);
      const existing: unknown[] = [];
      for (const item of merged) {
        if (!isProjectStoreRecord(item) || typeof item.id !== 'string') continue;
        try {
          // SQLite mode: documents live in the kv table, not the JSON dir.
          const projectKey = `project:${item.id}`;
          const present = sqliteStoreEnabled()
            ? (await sqliteReadEntry(projectKey)).found
            : await access(entryPath(projectKey)).then(() => true);
          if (present) existing.push(item);
        } catch {
          // purgeProject deletes its document before updating the index.
        }
      }
      await writeStoredEntry(key, existing);
      return;
    }
    if (key.startsWith('agent-runtime:') || key.startsWith('agent-session-runtime:')
      || key.startsWith('agent-artifact:') || key.startsWith('agent-session-artifact:')) {
      const current = await readEntryFile(key);
      const sidecar = mergeAgentSidecar(key, current.value, value, current.found);
      if (sidecar.accepted) await writeStoredEntry(key, sidecar.value);
      return;
    }
    await writeStoredEntry(key, value);
  });
}

async function purgeProjectEntryFilesDurably(projectId: string): Promise<void> {
  if (sqliteStoreEnabled()) {
    await sqliteDeleteProjectEntries(projectId);
    return;
  }
  for (const file of await readdir(STORE_DIR)) {
    if (!file.endsWith('.json')) continue;
    let key: string;
    try {
      key = decodeURIComponent(file.slice(0, -'.json'.length));
    } catch {
      await quarantineUnknownEntryFile(file);
      continue;
    }
    if (!isProjectStoreKey(key)) {
      await quarantineUnknownEntryFile(file);
      continue;
    }
    if (projectIdFromProjectStoreKey(key) === projectId) {
      await durableRemove(join(STORE_DIR, file));
    }
  }
}

async function purgeProjectLocked(id: string): Promise<void> {
  const deleted = await readDeletedProjects();
  await writeDeletedProjects({ ...deleted, [id]: Date.now() });
  await purgeProjectEntryFilesDurably(id);
  const current = await readEntryFile('projects');
  const projects = Array.isArray(current.value)
    ? current.value.filter((item) => !isProjectStoreRecord(item) || item.id !== id)
    : [];
  await writeStoredEntry('projects', projects);
}

export async function deleteStoredEntry(key: string): Promise<void> {
  if (isHandoffStoreKey(key)) throw new Error('handoff entry is server-managed');
  if (!isProjectStoreKey(key)) throw new Error('invalid project store entry key');
  if (isHandoffStoreKey(key) || key.startsWith(PROJECT_EDIT_OWNERSHIP_PREFIX)
    || key.startsWith('agent-session-generation:') || key.startsWith('clipmentor-blueprint-pause:')) {
    throw new Error('project store entry is server-managed');
  }
  await serializeProjectStore(async () => {
    await ensureStoreReady();
    const projectId = PROJECT_DOCUMENT_KEY.exec(key)?.[1];
    if (projectId) {
      if (!VALID_PROJECT_ID.test(projectId)) throw new Error('invalid project id');
      await purgeProjectLocked(projectId);
      removeStoreKey(`chat:${projectId}`);
      removeStoreKey(`project:${projectId}`);
    } else if (sqliteStoreEnabled()) {
      await sqliteDeleteEntry(key);
      removeStoreKey(key);
    } else {
      await durableRemove(entryPath(key));
    }
  });
}

const { createLockedProjectStore, readEntryFile } = createProjectStoreEntryAdapter({
  entryPath,
  quarantineEntryFile,
  writeStoredEntry,
});

export async function getStoredEntry(key: string): Promise<StoredEntryValue> {
  if (!isProjectStoreKey(key)) throw new Error('invalid project store entry key');
  // A project write can still roll back after its filesystem awaits. Readers
  // must share its boundary rather than expose an uncommitted intermediate file.
  return serializeProjectStore(async () => {
    await ensureStoreReady();
    const projectId = projectIdFromProjectStoreKey(key);
    if (projectId && Object.hasOwn(await readDeletedProjects(), projectId)) return { found: false };
    return readEntryFile(key);
  });
}

export async function isStoredProjectDeleted(projectId: string): Promise<boolean> {
  return serializeProjectStore(async () => {
    await ensureStoreReady();
    return Object.hasOwn(await readDeletedProjects(), projectId);
  });
}


let projectStoreTail = Promise.resolve();
function serializeProjectStore<T>(task: () => Promise<T>): Promise<T> {
  const run = async () => {
    assertCurrentStorageProfile(profile);
    // Migration uses the same process lock and must run before we acquire it.
    await initializeSqliteProjectStore();
    return withProjectStoreProcessLock(profile.rootDir, async () => {
      assertCurrentStorageProfile(profile);
      await assertDataDirRelocationReady(profile.rootDir);
      if (!sqliteStoreEnabled()) await recoverLegacyProjectEdit(profile.rootDir);
      return task();
    });
  };
  const result = projectStoreTail.then(run, run);
  projectStoreTail = result.then(() => undefined, () => undefined);
  return result;
}

const editCancelled = Symbol('project edit cancelled');
const commitSqliteProjectEdit: CommitEditRows = async (changes, _originals, canCommit) => {
  try {
    sqliteImmediateTransaction((store) => {
      for (const [key, entry] of Object.entries(changes)) {
        if (!canCommit()) throw editCancelled;
        if (entry.found) store.writeEntry(key, entry.value);
        else store.deleteEntry(key);
      }
      if (!canCommit()) throw editCancelled;
    });
  } catch (error) {
    if (error === editCancelled) return false;
    throw error;
  }
  for (const [key, entry] of Object.entries(changes)) {
    try {
      if (entry.found) indexStoreKey(key, entry.value);
      else removeStoreKey(key);
    } catch {
      process.emitWarning('Could not update the search index after a committed project edit.');
    }
  }
  return true;
};

export async function withSerializedProjectStore<T>(
  work: (store: LockedProjectStore) => Promise<T>,
): Promise<T> {
  return serializeProjectStore(async () => {
    await ensureStoreReady();
    const deletedIds = new Set(Object.keys(await readDeletedProjects()));
    const store = createLockedProjectStore(deletedIds);
    store.commitEditRows = (changes, originals, canCommit) => {
      for (const key of Object.keys(changes)) {
        if (!isProjectStoreKey(key)) throw new Error('invalid project edit key');
        const projectId = projectIdFromProjectStoreKey(key);
        if (projectId && deletedIds.has(projectId)) throw new Error('project was deleted');
      }
      return sqliteStoreEnabled()
        ? commitSqliteProjectEdit(changes, originals, canCommit)
        : commitLegacyProjectEdit(profile.rootDir, store, changes, originals, canCommit);
    };
    return work(store);
  });
}

export const {
  writeAgentRuntime,
  updateStoredAgentRunLease,
} = createAgentRuntimeStoreOperations(withSerializedProjectStore);
export async function updateExportRecoveryLease(
  input: ExportRecoveryLeaseInput,
): Promise<ProjectStoreMutationResponse> {
  return withSerializedProjectStore(async (store) => sqliteStoreEnabled()
    ? sqliteImmediateTransaction((db) => executeImmediateExportRecoveryMutation(db, input))
    : executeStoredExportRecoveryMutation(store, input));
}

export const writeProjectDocument =
  createProjectDocumentStoreOperation(withSerializedProjectStore);

export const rotateAgentSession = createAgentSessionStoreOperation(withSerializedProjectStore);
