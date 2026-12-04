// Read-only preflight except for refreshing the Git remote-tracking ref.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

export function isClipMentorRemote(url) {
  return /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)bobwongagi-code\/ClipMentor(?:\.git)?$/iu.test(url);
}

export function mainlineStatus(cwd) {
  if (git(['branch', '--show-current'], cwd) !== 'main') throw Error('Use the checkout holding main (git worktree list).');
  for (const flags of [[], ['--push']]) {
    const urls = git(['remote', 'get-url', ...flags, '--all', 'rootify'], cwd).split('\n');
    if (urls.length !== 1 || !isClipMentorRemote(urls[0])) throw Error('Check the rootify repository URL.');
  }
  git(['fetch', 'rootify', '+refs/heads/main:refs/remotes/rootify/main'], cwd);
  const [ahead, behind] = git(['rev-list', '--left-right', '--count', 'main...rootify/main'], cwd).split(/\s+/).map(Number);
  return { commit: git(['rev-parse', 'HEAD'], cwd), ahead, behind, dirty: Boolean(git(['status', '--porcelain'], cwd)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = mainlineStatus(process.cwd());
  console.log(JSON.stringify(result));
  if (result.ahead || result.behind || result.dirty) process.exitCode = 1;
}
