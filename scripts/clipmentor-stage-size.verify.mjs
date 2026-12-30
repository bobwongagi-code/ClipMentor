import {readdirSync, readFileSync} from 'node:fs';

const directory = new URL('../server/clipmentor/', import.meta.url);
const stageFiles = readdirSync(directory).filter(name => /^stage-[\w-]+\.ts$/u.test(name));
const limits = new Map([
  ['production-worker.ts', 150],
  ['preview-director-audit.ts', 500],
  ...stageFiles.map(name => [name, 500]),
]);

for (const [name, limit] of limits) {
  const source = readFileSync(new URL(name, directory), 'utf8');
  const lineCount = source.replace(/\r?\n$/u, '').split('\n').length;
  if (lineCount > limit) {
    throw new Error(`${name} has ${lineCount} lines (limit ${limit}). Move phase logic to its owning module.`);
  }
}

console.log(`ClipMentor dispatcher and ${stageFiles.length} stage modules pass their size limits.`);
