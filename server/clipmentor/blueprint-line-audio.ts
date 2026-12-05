import {execFile} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {readBlueprint} from '../../src/clipmentor/blueprint-lint';
import type {ProjectDoc} from '../../src/editor/types';

const run = promisify(execFile);

// A shared replay does not give each of its sentences the whole playback time.
export function exclusiveLineWindow(doc:ProjectDoc,unitId:string,lineId:string) {
  const blueprint=readBlueprint(doc);
  const selected=blueprint.selectedPlans.find(plan=>plan.unit.unit_id===unitId);
  if(!selected?.resolved||selected.resolved.legacy)return;
  // A source range measures original footage, not how long a planned hold or detail
  // will play. Only an explicit output duration can promise the editor a fixed window.
  const matches=blueprint.groups.filter(group=>group.path.startsWith(selected.path+'.')&&group.line_ids.includes(lineId));
  if(matches.length!==1||matches[0].line_ids.length!==1||!matches[0].allDurationsAssigned)return;
  const seconds=matches[0].capacity;
  return typeof seconds==='number'&&seconds>0&&Number.isFinite(seconds)?seconds:undefined;
}

async function speak(text:string) {
  // The local Malay reading is an audition. Production still uses the project's selected voice.
  if (!text.trim() || text.length > 4000 || text.includes('[[')) throw Error('这句暂时无法试听。');
  const dir = await mkdtemp(join(tmpdir(), 'cm-spoken-line-'));
  try {
    const source = join(dir, 'line.txt');
    const wav = join(dir, 'line.wav');
    await writeFile(source, text, {mode:0o600});
    if (process.platform === 'darwin') {
      await run('/usr/bin/say', ['-v','Amira','-f',source,'-o',wav,'--file-format','WAVE','--data-format','LEI16@22050'], {timeout:20000});
    } else {
      await run('espeak-ng', ['-v','ms','-f',source,'-w',wav], {timeout:20000});
    }
    const bytes = await readFile(wav);
    if (bytes.length <= 44 || bytes.toString('ascii',0,4) !== 'RIFF') throw Error('empty audio');
    return bytes;
  } finally {
    await rm(dir, {recursive:true,force:true});
  }
}

// Button clicks only. Share simultaneous auditions of identical text; bound work and memory.
export function createLineAudition() {
  const pending = new Map<string,Promise<Buffer>>();
  let last:{text:string;bytes:Buffer}|undefined;
  return async (text:string) => {
    if (last?.text === text) return last.bytes;
    const running = pending.get(text);
    if (running) return running;
    if (pending.size >= 2) throw Error('正在准备其他试听，请稍后再试。');
    const result = speak(text).then(bytes => {
      last = {text,bytes};
      return bytes;
    }).finally(() => pending.delete(text));
    pending.set(text,result);
    return result;
  };
}
