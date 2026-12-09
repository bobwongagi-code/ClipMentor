import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, link, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ffmpegBin } from '../media-binaries.ts';
import { planExport } from './export-plan.ts';
import { captureTailReuseInput, captureTailReuseSource, changedEndingFrame, reuseExportTail } from './export-tail-reuse.ts';
import type { ProjectDoc, TimelineItem } from '../../src/editor/types.ts';

const items: TimelineItem[] = [
  { id: 'body', kind: 'image', name: 'body', track: 'V1', startFrame: 0, durationInFrames: 60, src: '/media/uploads/body.png' },
  { id: 'tail', kind: 'image', name: 'tail', track: 'V1', startFrame: 60, durationInFrames: 30, src: '/media/uploads/tail.png', transform: { x: 0, y: 0, scale: 1 } },
  { id: 'voice', kind: 'audio', name: 'voice', track: 'A1', startFrame: 0, durationInFrames: 90, src: '/media/uploads/voice.mp3' },
];
const doc = {
  version: 3, activeTimelineId: 'main', assets: [], mediaFolders: [],
  timelines: [{ id: 'main', name: 'Main', order: 0, fps: 30, width: 720, height: 1280, fit: 'cover', items,
    selectedId: null, trackOrder: ['V1','A1'], tracks: { V1:{ kind:'video' }, A1:{ kind:'audio' } } }],
} satisfies ProjectDoc;
const plan = (project: ProjectDoc) => planExport({ project, state: project.timelines[0], timelineId: 'main', fps: 30 });
const old = plan(doc);
const changed = structuredClone(doc);
changed.timelines[0]!.items[1]!.transform!.x = 32;
assert.equal(changedEndingFrame(old, plan(changed)), 60);
assert.equal(changedEndingFrame(old, {...plan(changed),deliveryProfile:'whatsapp'}),undefined);

const audio = structuredClone(changed);
audio.timelines[0]!.items[2]!.volume = 0.5;
assert.equal(changedEndingFrame(old, plan(audio)), undefined);
const body = structuredClone(changed);
body.timelines[0]!.items[0]!.transform = { x: 1 };
assert.equal(changedEndingFrame(old, plan(body)), undefined);
const duration = structuredClone(changed);
duration.timelines[0]!.items[1]!.durationInFrames -= 1;
assert.equal(changedEndingFrame(old, plan(duration)), undefined);
const media = structuredClone(changed);
media.timelines[0]!.items[1]!.src = '/media/uploads/other.png';
assert.equal(changedEndingFrame(old, plan(media)), undefined);
const scale = structuredClone(changed);
scale.timelines[0]!.items[1]!.transform!.scale = 0.8;
assert.equal(changedEndingFrame(old, plan(scale)), undefined);
console.log('export tail reuse: ending position allowed; body, voice, length, media and scale changes excluded');

const signal = AbortSignal.timeout(30_000);
const directory = await mkdtemp(join(tmpdir(), 'export-tail-reuse-test-'));
const encode = promisify(execFile);
try {
  const uploads = join(directory, 'media', 'uploads');
  await mkdir(uploads, { recursive: true });
  for (const name of ['body.png', 'alternate.png', 'tail.png', 'voice.mp3']) {
    await writeFile(join(uploads, name), name);
  }
  const alternate = structuredClone(doc);
  alternate.timelines.push({ ...alternate.timelines[0]!, id: 'alternate', name: 'Alternate',
    items: structuredClone(items) });
  const alternateBody = alternate.timelines[1]!.items[0]!;
  alternateBody.src = '/media/uploads/alternate.png';
  const alternatePlan = () => planExport({ project: alternate, state: alternate.timelines[0], timelineId: 'alternate' });
  const selected = await captureTailReuseInput(alternatePlan(), uploads);
  assert(selected);
  assert.deepEqual(selected.files.map(file => file.path), ['alternate.png', 'tail.png', 'voice.mp3']
    .map(name => join(uploads, name)));
  await writeFile(join(uploads, 'alternate.png'), 'replacement');
  assert.notDeepEqual((await captureTailReuseInput(alternatePlan(), uploads))?.files, selected.files);
  alternateBody.src = '/media/uploads/body%2Epng';
  await writeFile(join(uploads, 'body%2Epng'), 'literal different path');
  assert.equal(await captureTailReuseInput(alternatePlan(), uploads), undefined);

  const template: TimelineItem = {
    id: 'background', name: 'Background', track: 'V1', kind: 'motion-graphic', startFrame: 0, durationInFrames: 60,
    code: 'const Background = ({item}) => <Img src={item.props.bgImage} />;',
    props: { bgImage: '/media/uploads/body.png' },
  };
  alternate.timelines[1]!.items[0] = template;
  assert.equal(await captureTailReuseInput(alternatePlan(), uploads), undefined,
    'template code can read a file outside the media manifest');
  assert(await captureTailReuseInput(plan(alternate), uploads),
    'a template on an unselected timeline must not disable reuse');

  const solid: TimelineItem = {
    id: 'fill', kind: 'solid', name: 'Fill', track: 'V1', startFrame: 0, durationInFrames: 60,
    props: { color: 'url("/media/uploads/body.png")' },
  };
  alternate.timelines[1]!.items[0] = solid;
  assert.equal(await captureTailReuseInput(alternatePlan(), uploads), undefined,
    'a CSS background can load an untracked file too');
  solid.props = { color: 'rgba(15, 25, 35, 0.5)' };
  assert(await captureTailReuseInput(alternatePlan(), uploads), 'a plain fill is safe to reuse');

  const baseline = join(directory, 'before.mp4');
  const suffix = join(directory, 'tail.mp4');
  const output = join(directory, 'after.mp4');
  const args = ['-nostdin', '-v', 'error', '-y'];
  const codec = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '30', '-bf', '0', '-threads', '1'];
  await encode(ffmpegBin(), [...args, '-f', 'lavfi', '-i', 'color=red:size=128x128:rate=30:duration=3',
    '-f', 'lavfi', '-i', 'sine=440:sample_rate=48000:duration=3', ...codec, '-c:a', 'aac', baseline], { signal });
  await encode(ffmpegBin(), [...args, '-f', 'lavfi', '-i', 'color=green:size=128x128:rate=30:duration=1',
    ...codec, suffix], { signal });
  const saved = await captureTailReuseSource({ plan: old, files: [] }, 'fixture', baseline, signal);
  assert(saved);
  await link(baseline, join(directory, 'download.mp4'));
  let calls = 0;
  const render = async (cut: number, path: string) => {
    assert.equal(cut, 60);
    calls++;
    await copyFile(suffix, path);
    return undefined;
  };
  const next = { plan: plan(changed), files: [] };
  assert.equal((await reuseExportTail(saved, next, output, signal, render))?.cut, 60);
  assert.equal(calls, 1, 'download publication by hard link must not block reuse');

  await rm(output);
  const malformedTail = join(directory, 'gapped-tail.mp4');
  await encode(ffmpegBin(), [...args, '-i', suffix, '-c', 'copy', '-bsf:v',
    'setts=pts=PTS+if(eq(N\\,10)\\,128\\,0):dts=DTS+if(eq(N\\,10)\\,128\\,0)', malformedTail], { signal });
  assert.equal(await reuseExportTail(saved, next, output, signal, async (_cut, path) => {
    await copyFile(malformedTail, path);
    return undefined;
  }), undefined, 'a tail with unchanged frame count and duration can still have packet gaps');
  assert((await readFile(output)).length > 0, 'the check must reject an assembled output, not the input encoder');

  await assert.rejects(reuseExportTail(saved, next, output, AbortSignal.abort(), render),
    { name: 'AbortError' });
  assert.equal(calls, 1, 'cancelled reuse must not start the suffix render');

  const bytes = await readFile(baseline);
  bytes[0]! ^= 1;
  await writeFile(baseline, bytes);
  assert.equal(await reuseExportTail(saved, next, output, signal, render), undefined);
  assert.equal(calls, 1, 'same-size modification must not reuse the earlier export');
} finally { await rm(directory, { recursive: true, force: true }); }
console.log('selected media, continuous remux, cancellation, hard link and same-size mutation checks passed');
