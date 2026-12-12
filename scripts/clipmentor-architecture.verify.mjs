// ClipMentor architecture governance gate.
// Locks in the structural boundaries established across D1/D2/R1/R2/R3:
//   1. Zero runtime circular dependencies across server/clipmentor/*.ts
//   2. V2 blueprint runtime isolation (stage-v2-blueprint.ts static closure & forbidden edges)
//   3. Production panel layering (thin router + acyclic media/shared/get/actions)
//   4. Zero orphan production modules in server/clipmentor/*.ts
//   5. Ratcheted file-size ceiling (<= 650 lines default; grandfathered legacy caps)
//
// Run directly: node scripts/clipmentor-architecture.verify.mjs
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLIPMENTOR_ROOT = resolve(REPO_ROOT, 'server/clipmentor');

const DEFAULT_MAX_LINES = 650;
const ROUTER_MAX_LINES = new Map([
  ['production-panel.ts', 250],
]);

// Legacy modules already above DEFAULT_MAX_LINES before R4.
// Caps prevent further bloat; remove an entry once the module is split below DEFAULT_MAX_LINES.
const GRANDFATHERED_MAX_LINES = new Map([
  ['production-task.ts', 900],
  ['copy-review.ts', 880],
  ['teaching-baseline-validator.ts', 830],
  ['production-creator-quality.ts', 820],
]);

const V2_ENTRY = 'stage-v2-blueprint.ts';
const V2_MAX_RUNTIME_CLOSURE = 58;
const V2_FORBIDDEN_RUNTIME_DEPS = new Set([
  'blueprint-review-board.ts',
  'copy-review.ts',
  'headless-editor.ts',
  'preview-review.ts',
  'production-creator-quality.ts',
  'production-feedback.ts',
  'production-panel-actions.ts',
  'production-panel-get-views.ts',
  'production-panel-get.ts',
  'production-panel.ts',
  'production-task.ts',
  'source-video.ts',
]);

const PANEL_FORBIDDEN_RUNTIME_EDGES = new Map([
  ['production-panel-media.ts', new Set(['production-panel.ts', 'production-panel-get.ts', 'production-panel-get-views.ts', 'production-panel-actions.ts'])],
  ['production-panel-shared.ts', new Set(['production-panel.ts', 'production-panel-get.ts', 'production-panel-get-views.ts', 'production-panel-actions.ts'])],
  ['production-panel-get-views.ts', new Set(['production-panel.ts', 'production-panel-get.ts', 'production-panel-actions.ts'])],
  ['production-panel-get.ts', new Set(['production-panel.ts', 'production-panel-actions.ts'])],
  ['production-panel-actions.ts', new Set(['production-panel.ts', 'production-panel-get.ts', 'production-panel-get-views.ts'])],
]);

function isProdTsFile(name) {
  return name.endsWith('.ts') && !name.includes('.verify') && !name.includes('.check.');
}

function countLines(text) {
  return text.replace(/\r?\n$/u, '').split('\n').length;
}

function resolveClipmentorTs(fromFile, specifier) {
  if (!specifier.startsWith('.')) return null;
  const stripped = specifier.replace(/\.(?:[cm]?js|tsx?)$/u, '');
  const base = resolve(dirname(fromFile), stripped);
  for (const candidate of [base + '.ts', base + '/index.ts']) {
    if (existsSync(candidate) && candidate.startsWith(CLIPMENTOR_ROOT + '/')) {
      const rel = relative(CLIPMENTOR_ROOT, candidate).replaceAll('\\', '/');
      if (!rel.includes('/')) return rel;
    }
  }
  return null;
}

function extractModuleImports(filePath, sourceText) {
  const source = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);
  const staticRuntime = new Set();
  const allRefs = new Set();

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      allRefs.add(spec);
      const ic = node.importClause;
      const named = ic?.namedBindings;
      const isTypeOnly = Boolean(
        ic?.isTypeOnly ||
          (named &&
            ts.isNamedImports(named) &&
            named.elements.length > 0 &&
            named.elements.every((el) => el.isTypeOnly) &&
            !ic?.name),
      );
      if (!isTypeOnly) staticRuntime.add(spec);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      allRefs.add(spec);
      if (!node.isTypeOnly) staticRuntime.add(spec);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      allRefs.add(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return { staticRuntime: [...staticRuntime], allRefs: [...allRefs] };
}

function findStronglyConnectedComponents(graph) {
  let nextIndex = 0;
  const indices = new Map();
  const lowlink = new Map();
  const onStack = new Set();
  const stack = [];
  const cycles = [];

  function strongConnect(v) {
    indices.set(v, nextIndex);
    lowlink.set(v, nextIndex);
    nextIndex += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of graph.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v), lowlink.get(w)));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const component = [];
      while (true) {
        const w = stack.pop();
        onStack.delete(w);
        component.push(w);
        if (w === v) break;
      }
      if (component.length > 1) cycles.push(component.sort());
    }
  }

  for (const node of graph.keys()) {
    if (!indices.has(node)) strongConnect(node);
  }
  return cycles;
}

function computeClosure(graph, entry) {
  const visited = new Set();
  const queue = [entry];
  while (queue.length > 0) {
    const current = queue.shift();
    if (visited.has(current)) continue;
    visited.add(current);
    for (const dep of graph.get(current) ?? []) {
      if (!visited.has(dep)) queue.push(dep);
    }
  }
  return visited;
}

function walkProductionCode(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      walkProductionCode(full, out);
    } else if (/\.(?:ts|tsx|mts|mjs|js)$/u.test(entry.name) && !entry.name.includes('.verify') && !entry.name.includes('.check.')) {
      out.push(full);
    }
  }
  return out;
}

function findUnreachableModules(nodes, edges, roots) {
  const visited = new Set();
  const queue = [...roots];
  while (queue.length > 0) {
    const current = queue.shift();
    if (visited.has(current)) continue;
    visited.add(current);
    for (const next of edges.get(current) ?? []) {
      if (!visited.has(next)) queue.push(next);
    }
  }
  return nodes.filter((node) => !visited.has(node));
}

// Inline self-test: prove the analyzer detects runtime cycles, ignores type-only imports,
// resolves .js -> .ts specifiers, and catches mutually-importing dead islands.
{
  const sample = extractModuleImports(
    'sample.ts',
    `import type { A } from './a';
     import { type B } from './b';
     import { c } from './c';
     export { d } from './d';
     async function load() { return await import('./e'); }`,
  );
  assert.deepEqual(sample.staticRuntime.sort(), ['./c', './d']);
  assert.deepEqual(sample.allRefs.sort(), ['./a', './b', './c', './d', './e']);
  assert.equal(
    resolveClipmentorTs(resolve(CLIPMENTOR_ROOT, 'production-panel.ts'), './production-panel-shared.js'),
    'production-panel-shared.ts',
  );
  const cyclic = findStronglyConnectedComponents(
    new Map([
      ['a.ts', ['b.ts']],
      ['b.ts', ['a.ts']],
      ['c.ts', []],
    ]),
  );
  assert.deepEqual(cyclic, [['a.ts', 'b.ts']]);
  const unreachable = findUnreachableModules(
    ['entry.ts', 'used.ts', 'dead-a.ts', 'dead-b.ts'],
    new Map([
      ['entry.ts', ['used.ts']],
      ['used.ts', []],
      ['dead-a.ts', ['dead-b.ts']],
      ['dead-b.ts', ['dead-a.ts']],
    ]),
    ['entry.ts'],
  );
  assert.deepEqual(unreachable, ['dead-a.ts', 'dead-b.ts']);
}

const prodFiles = readdirSync(CLIPMENTOR_ROOT).filter(isProdTsFile).sort();
const prodSet = new Set(prodFiles);
const runtimeGraph = new Map();
const findings = [];

for (const file of prodFiles) {
  const fullPath = resolve(CLIPMENTOR_ROOT, file);
  const text = readFileSync(fullPath, 'utf8');
  const lineCount = countLines(text);

  const cap = ROUTER_MAX_LINES.get(file) ?? GRANDFATHERED_MAX_LINES.get(file) ?? DEFAULT_MAX_LINES;
  if (lineCount > cap) {
    findings.push(`[size] ${file} has ${lineCount} lines (limit ${cap}). Split cohesive responsibilities into dedicated modules.`);
  }
  if (GRANDFATHERED_MAX_LINES.has(file) && lineCount <= DEFAULT_MAX_LINES) {
    findings.push(`[size-ratchet] ${file} is now ${lineCount} lines (<= ${DEFAULT_MAX_LINES}); remove it from GRANDFATHERED_MAX_LINES.`);
  }

  const { staticRuntime } = extractModuleImports(fullPath, text);
  const deps = new Set();
  for (const spec of staticRuntime) {
    const target = resolveClipmentorTs(fullPath, spec);
    if (target && prodSet.has(target)) deps.add(target);
  }
  runtimeGraph.set(file, [...deps].sort());
}

for (const file of GRANDFATHERED_MAX_LINES.keys()) {
  if (!prodSet.has(file)) {
    findings.push(`[size-ratchet] GRANDFATHERED_MAX_LINES references missing file ${file}; remove it.`);
  }
}

// 1. Zero runtime circular dependencies.
const runtimeCycles = findStronglyConnectedComponents(runtimeGraph);
for (const cycle of runtimeCycles) {
  findings.push(`[cycle] Runtime circular dependency in server/clipmentor: ${cycle.join(' <-> ')}`);
}

// 2. V2 runtime isolation.
assert.ok(prodSet.has(V2_ENTRY), `Missing V2 entry module ${V2_ENTRY}`);
const v2Closure = computeClosure(runtimeGraph, V2_ENTRY);
if (v2Closure.size > V2_MAX_RUNTIME_CLOSURE) {
  findings.push(
    `[v2-isolation] ${V2_ENTRY} static runtime closure grew to ${v2Closure.size} server/clipmentor/*.ts modules (limit ${V2_MAX_RUNTIME_CLOSURE}).`,
  );
}
for (const forbidden of V2_FORBIDDEN_RUNTIME_DEPS) {
  if (v2Closure.has(forbidden)) {
    findings.push(
      `[v2-isolation] ${V2_ENTRY} statically reaches forbidden runtime module ${forbidden}. Keep V2 decoupled via shared leaf helpers or dynamic import.`,
    );
  }
}

// 3. Production panel layering.
for (const [file, forbiddenDeps] of PANEL_FORBIDDEN_RUNTIME_EDGES) {
  for (const dep of runtimeGraph.get(file) ?? []) {
    if (forbiddenDeps.has(dep)) {
      findings.push(`[panel-layering] ${file} must not statically import ${dep} at runtime.`);
    }
  }
}

// 4. Zero orphan or unreachable dead-island production modules.
const refAdj = new Map(prodFiles.map((file) => [file, new Set()]));
const externalRoots = new Set();
const scanDirs = ['server', 'src', 'shared', 'desktop', 'scripts', 'web'];
for (const dir of scanDirs) {
  for (const file of walkProductionCode(resolve(REPO_ROOT, dir))) {
    const text = readFileSync(file, 'utf8');
    if (!text.includes('import') && !text.includes('export')) continue;
    const relFromCm = file.startsWith(CLIPMENTOR_ROOT + '/')
      ? relative(CLIPMENTOR_ROOT, file).replaceAll('\\', '/')
      : null;
    const isInternalProd = Boolean(relFromCm && !relFromCm.includes('/') && prodSet.has(relFromCm));
    const { allRefs } = extractModuleImports(file, text);
    for (const spec of allRefs) {
      const target = resolveClipmentorTs(file, spec);
      if (!target || !prodSet.has(target)) continue;
      if (isInternalProd) refAdj.get(relFromCm).add(target);
      else externalRoots.add(target);
    }
  }
}
const orphans = findUnreachableModules(prodFiles, refAdj, externalRoots);
if (orphans.length > 0) {
  findings.push(`[orphan] Production modules unreachable from non-verify entrypoints: ${orphans.join(', ')}`);
}

if (findings.length > 0) {
  throw new Error(`ClipMentor architecture governance failed (${findings.length} issue(s)):\n${findings.join('\n')}`);
}

console.log(
  `ClipMentor architecture governance passed: ${prodFiles.length} modules, 0 runtime cycles, 0 orphans, V2 closure ${v2Closure.size}/${V2_MAX_RUNTIME_CLOSURE}.`,
);
