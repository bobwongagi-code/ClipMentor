import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import sharp from 'sharp';

const runFile = promisify(execFile);
const FRAME_MARGIN = 12;

type JsonObject = Record<string, unknown>;
type Frame = {unitId: string; frame: number; reason: string; cues: string[]};

function object(value: unknown): JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : undefined;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function pickPlan(audit: JsonObject, task: JsonObject, arm: string): JsonObject {
  const artifact = object(object(object(object(task.completed)?.edit)?.artifact)?.directorPlan);
  if (artifact) return artifact;
  const arms = object(audit.arms);
  const archived = object(arms?.[arm]);
  const plan = object(archived?.plan);
  if (plan) return plan;
  throw new Error('director_plan_missing');
}

export function buildFrames(plan: JsonObject, audit: JsonObject, arm: string) {
  const archived = object(object(audit.arms)?.[arm]);
  const groups = new Map(list(archived?.groups).map(value => {
    const group = object(value);
    return [String(group?.unit_id ?? ''), group];
  }));
  const frames: Frame[] = [];
  const unmatched = new Map<string, {unit_id: string; id: string; seconds: number}>();
  const units = list(plan.units);
  for (const value of units) {
    const unit = object(value);
    const unitId = typeof unit?.unit_id === 'string' ? unit.unit_id : '';
    if (!unitId) continue;
    const group = groups.get(unitId);
    const cueLabels = list(unit?.cue_labels).flatMap(value => {
      const cue = object(value);
      return typeof cue?.text === 'string' ? [cue.text] : [];
    });
    const beats = list(unit?.beats);
    const teachingFrames = list(group?.teachingFrames);
    for (const frame of teachingFrames) {
      const teaching = object(frame);
      if (typeof teaching?.id !== 'string' || !finite(teaching.seconds) || teaching.seconds < 0) continue;
      const matchingBeat = list(group?.beats).map(object).find(beat =>
        list(beat?.frame_ids).includes(teaching.id) && finite(beat?.absoluteFrame) && beat.absoluteFrame >= 0);
      // Source seconds cannot locate a frame on the edited timeline.
      const center = matchingBeat?.absoluteFrame;
      if (!finite(center)) {
        unmatched.set(`${unitId}:${teaching.id}`, {unit_id: unitId, id: teaching.id, seconds: teaching.seconds});
        continue;
      }
      frames.push({unitId, frame: center, reason: 'teaching frame', cues: cueLabels});
    }
    for (const beatValue of beats) {
      const beat = object(beatValue);
      const start = beat?.start_frame;
      const end = beat?.end_frame;
      const grammar = beat?.grammar;
      const isMotion = grammar === 'motion_to_freeze' || Array.isArray(beat?.motion_source_range);
      if (!isMotion || !finite(start) || !finite(end) || end <= start) continue;
      const voiceStart = finite(group?.voiceStart) ? group.voiceStart : 0;
      const center = voiceStart + Math.floor((start + end) / 2);
      frames.push({unitId, frame: center, reason: 'motion segment', cues: cueLabels});
    }
  }
  const unique = new Map<string, Frame>();
  for (const frame of frames) unique.set(`${frame.unitId}:${frame.frame}:${frame.reason}`, frame);
  const selected = [...unique.values()].sort((a, b) => a.frame - b.frame);
  return {
    selected,
    unmatchedTeachingFrames: [...unmatched.values()],
    windows: selected.map(item => ({
      unitId: item.unitId,
      centerFrame: item.frame,
      startFrame: Math.max(0, item.frame - FRAME_MARGIN),
      endFrame: item.frame + FRAME_MARGIN,
      reason: item.reason,
      cues: item.cues,
    })),
  };
}

async function extractFrame(videoPath: string, frame: number, fps: number): Promise<Buffer> {
  const timestamp = frame / fps;
  const {stdout} = await runFile('ffmpeg', [
    '-v', 'error', '-ss', timestamp.toFixed(6), '-i', videoPath,
    '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1',
  ], {encoding: 'buffer', maxBuffer: 8_000_000});
  const bytes = Buffer.from(stdout as unknown as Uint8Array);
  if (bytes.length < 256) throw new Error(`preview_frame_unavailable:${frame}`);
  return bytes;
}

function labelSvg(text: string, width: number): Buffer {
  const safe = text.replace(/[<>&"']/gu, '');
  return Buffer.from(`<svg width="${width}" height="42"><rect width="100%" height="100%" fill="#111" opacity=".9"/><text x="12" y="28" fill="white" font-size="18" font-family="Arial">${safe}</text></svg>`);
}

export async function createDirectorAuditPreview(
  auditPath: string,
  taskPath: string,
  videoPath: string,
  outputDirectory: string,
  arm = 'existing_partner',
) {
  const audit = object(JSON.parse(await readFile(auditPath, 'utf8')));
  const task = object(JSON.parse(await readFile(taskPath, 'utf8')));
  if (!audit || !task) throw new Error('director_audit_input_invalid');
  const plan = pickPlan(audit, task, arm);
  const fpsValue = object(audit.arms)?.[arm];
  const fps = finite(object(fpsValue)?.fps) ? object(fpsValue)!.fps as number : 30;
  const {selected, windows, unmatchedTeachingFrames} = buildFrames(plan, audit, arm);
  if (!selected.length) throw new Error('director_audit_has_no_preview_frames');

  const previews: Buffer[] = [];
  for (const item of selected) {
    const image = await extractFrame(videoPath, item.frame, fps);
    const resized = await sharp(image).rotate().resize({width: 360, height: 640, fit: 'inside'}).jpeg({quality: 82}).toBuffer();
    const metadata = await sharp(resized).metadata();
    const width = metadata.width ?? 360;
    const height = metadata.height ?? 640;
    const label = `${item.unitId} · ${item.reason} · F${item.frame}`;
    previews.push(await sharp({
      create: {width, height: height + 42, channels: 3, background: '#111'},
    }).composite([
      {input: resized, top: 42, left: 0},
      {input: labelSvg(label, width), top: 0, left: 0},
    ]).jpeg({quality: 84}).toBuffer());
  }
  const columns = Math.min(3, previews.length);
  const rows = Math.ceil(previews.length / columns);
  const tiles = await Promise.all(previews.map(async (input, index) => {
    const metadata = await sharp(input).metadata();
    return {
      input,
      left: (index % columns) * (metadata.width ?? 360),
      top: Math.floor(index / columns) * (metadata.height ?? 682),
    };
  }));
  const output = resolve(outputDirectory);
  await mkdir(output, {recursive: true});
  const previewPath = `${output}/preview-frames.jpg`;
  const auditOutputPath = `${output}/preview-director-audit.json`;
  const contactWidth = Math.max(...await Promise.all(previews.map(async image => (await sharp(image).metadata()).width ?? 360)));
  const contactHeight = Math.max(...await Promise.all(previews.map(async image => (await sharp(image).metadata()).height ?? 682)));
  await sharp({
    create: {width: contactWidth * columns, height: contactHeight * rows, channels: 3, background: '#202020'},
  }).composite(tiles).jpeg({quality: 86}).toFile(previewPath);
  const archivedGroups = list(object(object(audit.arms)?.[arm])?.groups);
  const result = {
    sample: audit.sample ?? null,
    arm,
    fps,
    framesPerSecond: fps,
    cues: list(plan.units).flatMap(value => {
      const unit = object(value);
      return list(unit?.cue_labels).map(cue => ({unit_id: unit?.unit_id, ...object(cue)}));
    }),
    teachingFrames: [...new Map(archivedGroups.flatMap(value => {
      const group = object(value);
      return list(group?.teachingFrames).map(frame => ({unit_id: group?.unit_id, ...object(frame)}));
    }).map(value => [`${value.unit_id}:${object(value)?.id}`, value])).values()],
    motion: list(plan.units).flatMap(value => {
      const unit = object(value);
      return list(unit?.beats).filter(beat => {
        const row = object(beat);
        return row?.grammar === 'motion_to_freeze' || Array.isArray(row?.motion_source_range);
      }).map(beat => ({unit_id: unit?.unit_id, ...object(beat)}));
    }),
    unmatchedTeachingFrames,
    previewFrames: windows,
    previewPath,
  };
  await writeFile(auditOutputPath, `${JSON.stringify(result, null, 2)}\n`);
  return {auditPath: auditOutputPath, previewPath, frameCount: selected.length};
}

async function main() {
  const [auditPath, taskPath, videoPath, outputDirectory, arm] = process.argv.slice(2);
  if (!auditPath || !taskPath || !videoPath || !outputDirectory) {
    throw new Error('usage: tsx preview-director-audit.ts <director-audit.json> <production-task.json> <video.mp4> <output-dir> [arm]');
  }
  await createDirectorAuditPreview(auditPath, taskPath, videoPath, outputDirectory, arm);
}

if (process.argv[1]?.endsWith('preview-director-audit.ts')) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
