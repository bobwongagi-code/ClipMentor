// A verify file that no script runs is not a test — it is a file that agrees
// with whatever the code does. 55 of the repo's tracked verifies had drifted
// into that state, including regression tests for data-loss bugs, and nothing
// reported it because the suite only ever ran what `test:serial` listed.
//
// This asserts every tracked *.verify.* file is reachable from an npm script.
// Start from named npm entry points and follow unconditional suite imports.
// Reading the syntax tree keeps the check independent of running those tests.
// node scripts/verify-registration.verify.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

/**
 * Verifies deliberately left out of the suite, each with the reason it cannot
 * run unattended (needs real credentials, hardware, or a human). Adding a name
 * here is a decision to stop testing it — say why.
 */
const EXCLUDED = new Map([]);
const PRODUCTION_MODULES = new Map([
  ['server/clipmentor/preview-director-audit.ts', 'server/clipmentor/production-preview-facts.ts'],
]);

const root = fileURLToPath(new URL('..', import.meta.url));
const allTracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  .split('\n');
const tracked = allTracked
  .filter((file) => /\.verify\.(ts|tsx|mjs)$/.test(file));

assert.ok(tracked.length > 100, `expected the repo to track many verifies, found ${tracked.length}`);

const scripts = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts;
const allCommands = Object.values(scripts).join(' && ');

// An exclusion for a file that no longer exists hides the next one behind it.
const staleExclusions = [...EXCLUDED.keys()].filter((file) => !tracked.includes(file));
assert.deepEqual(staleExclusions, [], `EXCLUDED names files that are not tracked verifies: ${staleExclusions.join(', ')}`);

// The reverse direction: every verify a script names must be a tracked file.
// .gitignore excludes /scripts/ wholesale, so a new scripts/*.verify.* can run
// locally, get registered, and still be silently absent from every commit —
// CI then dies with MODULE_NOT_FOUND on a file that exists on the author's
// machine. Existence on disk is not the bar; being tracked is.
// tsx before ts: alternation takes the first branch that matches, so `ts`
// listed first clips every `.verify.tsx` token to a nonexistent `.verify.ts`.
const registered = [...allCommands.matchAll(/\S+\.verify\.(?:tsx|mjs|ts)(?=\s|$)/g)].map((m) => m[0]);
const untracked = [...new Set(registered)].filter((file) => !tracked.includes(file));
assert.deepEqual(
  untracked,
  [],
  `package.json scripts run verify files git does not track (check .gitignore):\n  ${untracked.join('\n  ')}`,
);

// Only these two forms intentionally execute a child suite at module scope.
// Ignore type imports, comments, strings, conditionals and uncalled functions.
function suiteImports(file, source) {
  if (!source.includes('.verify')) return [];
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  const imports = [];
  for (const statement of ast.statements) {
    let specifier;
    if (ts.isImportDeclaration(statement) && !statement.importClause) {
      specifier = statement.moduleSpecifier;
    } else if (ts.isExpressionStatement(statement) && ts.isAwaitExpression(statement.expression)) {
      const call = statement.expression.expression;
      if (ts.isCallExpression(call) && call.expression.kind === ts.SyntaxKind.ImportKeyword) {
        specifier = call.arguments[0];
      }
    }
    if (specifier && ts.isStringLiteral(specifier) && /^\.{1,2}\/.*\.verify(?:\.(?:tsx?|mjs))?$/.test(specifier.text)) {
      imports.push(posix.join(posix.dirname(file), specifier.text));
    }
  }
  return imports;
}

// An example in a comment or a branch that never runs must not register an orphan.
assert.deepEqual(suiteImports('parent.verify.ts', `
  // import './orphan.verify';
  import type {} from './orphan.verify';
  const example = "await import('./orphan.verify')";
  if (false) await import('./orphan.verify');
`), []);

const trackedFiles = new Set(allTracked);
for (const [module, entrypoint] of PRODUCTION_MODULES) {
  assert.ok(trackedFiles.has(entrypoint), `${entrypoint} must remain tracked for ${module}`);
  const entrySource = readFileSync(posix.join(root, entrypoint), 'utf8');
  assert.match(entrySource, /preview-director-audit/u, `${module} is not registered from ${entrypoint}`);
}
const reachable = new Set(registered);
// Set iteration includes newly reached suites, and visits cyclic imports only once.
for (const file of reachable) {
  const source = readFileSync(posix.join(root, file), 'utf8');
  for (const target of suiteImports(file, source)) {
    const candidates = target.endsWith('.verify') ? [target + '.ts', target + '.tsx', target + '.mjs'] : [target];
    const matches = candidates.filter(path => trackedFiles.has(path));
    assert.equal(matches.length, 1, `${file}: expected one tracked suite for ${target}, found ${matches.length}`);
    reachable.add(matches[0]);
  }
}

const unregistered = tracked.filter((file) => !reachable.has(file) && !EXCLUDED.has(file));
assert.deepEqual(
  unregistered,
  [],
  `these verify files have no registered entry or suite import — register them, or add them to EXCLUDED in ${
    'scripts/verify-registration.verify.mjs'} with the reason they cannot run:\n  ${unregistered.join('\n  ')}`,
);

console.log(`verify-registration.verify: all ${tracked.length} tracked verify files are registered`);
