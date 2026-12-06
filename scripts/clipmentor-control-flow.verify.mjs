import {readFileSync} from 'node:fs';
import ts from 'typescript';

const directory = new URL('../server/clipmentor/', import.meta.url);
const files = [
  'production-worker.ts',
  'production-task.ts',
  'production-task-store.ts',
  'production-stage-effects.ts',
  'production-task-transition.ts',
  'production-review-requirements.ts',
  'teaching-review-router.ts',
  'production-teaching-baseline.ts',
  'teaching-baseline-validator.ts',
  'blueprint-review-board-maintenance.ts',
];

const findings = [];
for (const file of files) {
  const text = readFileSync(new URL(file, directory), 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const line = (position) => source.getLineAndCharacterOfPosition(position).line + 1;

  function inspect(node) {
    if (ts.isBlock(node) || ts.isCaseClause(node) || ts.isDefaultClause(node)) {
      for (let index = 1; index < node.statements.length; index++) {
        const previous = node.statements[index - 1];
        const currentLine = line(node.statements[index].getStart(source));
        if (line(previous.end - 1) === currentLine) {
          findings.push(`${file}:${currentLine} Put adjacent statements on separate lines.`);
        }
      }
    }
    if (ts.isIfStatement(node) && node.elseStatement) {
      const elseLine = line(node.elseStatement.getStart(source));
      if (line(node.thenStatement.getStart(source)) === elseLine) {
        findings.push(`${file}:${elseLine} Put alternative branches on separate lines.`);
      }
    }
    ts.forEachChild(node, inspect);
  }

  inspect(source);
}

if (findings.length) throw new Error(findings.join('\n'));
console.log(`ClipMentor control flow is readable in ${files.length} core modules.`);
