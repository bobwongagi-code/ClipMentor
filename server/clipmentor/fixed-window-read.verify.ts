import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {audition} from './fixed-window-read.mts';

const dir = mkdtempSync(join(tmpdir(), 'fixed-voice-check-'));
try {
  const original = 'Ikut muncung sepanjang celah tu.';
  const reference = join(dir, 'reference.txt');
  const candidate = join(dir, 'candidate.txt');
  const output = join(dir, 'take.aiff');
  writeFileSync(reference, original);
  const args = ['--seconds', '2.5', '--reference', reference];
  const edit = [...args, '--original', reference, '--span', 'celah tu'];
  function read(text: string, seconds: number, request = edit) {
    writeFileSync(candidate, text);
    const result = audition([...request, '--candidate', candidate, '--out', output], (spoken, _voice, file) => {
      writeFileSync(file, spoken);
      return spoken === original ? 2.5 : seconds;
    });
    assert('accepted' in result);
    return 'reason' in result ? result.reason : result.accepted;
  }
  assert.equal(read('Ikut muncung sepanjang celah di kaki dinding.', 2), 'word_limit');
  assert.equal(read('Kejar muncung sepanjang celah tu.', 2), 'outside_selected_span');
  const sameWords = 'Ikut muncung sepanjang celah dinding.';
  assert.equal(read(sameWords, 2.51), 'speech_over_window');
  assert.equal(read(sameWords, 2.51, args), 'speech_over_window');
  assert.equal(existsSync(output), false);
  assert.equal(read(sameWords, 2.5), true);
  assert.equal(readFileSync(output, 'utf8'), sameWords);
} finally {
  rmSync(dir, {recursive:true, force:true});
}
console.log('PASS fixed-window speech budget, scoped replacement and measured release');
