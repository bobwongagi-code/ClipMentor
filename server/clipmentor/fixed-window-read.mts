/** Local fixed-window Malay auditions. Produce an audio file only for an accepted take. */
import {execFileSync} from 'node:child_process';
import {constants, copyFileSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {wordCount} from '../../src/clipmentor/blueprint-lint';

function readWords(file: string) {
  const words = readFileSync(file, 'utf8').trim();
  if (!wordCount(words) || words.includes('[[')) throw new Error('Expected plain spoken text in ' + file);
  return words;
}

function streamSeconds(file: string, stream: 'a:0' | 'v:0') {
  const duration = Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', stream,
    '-show_entries', 'stream=duration', '-of', 'csv=p=0', file], {encoding: 'utf8'}).trim());
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Could not measure ' + stream + ' in ' + file);
  return duration;
}

function synthesize(words: string, voice: string, file: string) {
  execFileSync('say', ['-v', voice, '-o', file, '-f', '-'], {input: words});
  return streamSeconds(file, 'a:0');
}

export function audition(argv: string[], speak = synthesize) {
  const {values: args} = parseArgs({args:argv, options: {
    seconds: {type:'string'}, picture: {type:'string'}, entry: {type:'string'}, reference: {type:'string'}, voice: {type:'string', default:'Amira'},
    original: {type:'string'}, span: {type:'string'}, candidate: {type:'string'}, out: {type:'string'},
  }});
  const pictureDuration = args.picture ? streamSeconds(args.picture, 'v:0') : undefined;
  const entry = Number(args.entry ?? 0);
  const seconds = pictureDuration === undefined ? Number(args.seconds) : pictureDuration - entry;
  if ((args.picture && args.seconds !== undefined) || (args.entry !== undefined && !args.picture) ||
      !Number.isFinite(entry) || entry < 0 || (args.entry !== undefined && !args.entry.trim())) {
    throw new Error('Use a fixed picture and voice entry, or a usable duration in seconds');
  }
  if (!Number.isFinite(seconds) || seconds <= 0 || !args.reference || !args.voice ||
      Boolean(args.original) !== Boolean(args.span) || Boolean(args.candidate) !== Boolean(args.out)) {
    throw new Error('Usage: (--picture <fixed.mp4> [--entry <seconds>] | --seconds <usable time>) --reference <sample.txt> [--voice Amira] ' +
      '[--original <original.txt> --span <unique wording>] [--candidate <whole-line.txt> --out <new.mp4 for picture, otherwise new.aiff>]');
  }
  const reference = readWords(args.reference);
  const original = args.original ? readWords(args.original) : undefined;
  const span = args.span?.trim();
  const parts = original && span ? original.split(span) : undefined;
  if (original && parts?.length !== 2) throw new Error('Choose a nonempty span appearing once in the original');
  const scratch = mkdtempSync(join(tmpdir(), 'clipmentor-fixed-read-'));
  try {
    const referenceAudio = join(scratch,'reference.aiff');
    const referenceSeconds = speak(reference, args.voice, referenceAudio);
    const referenceWords = wordCount(reference);
    const windowWords = Math.floor(seconds * referenceWords / referenceSeconds);
    const maxWords = original ? Math.min(wordCount(original), windowWords) : windowWords;
    const instruction = original
      ? 'Replace only the quoted wording “' + span + '”. Preserve the filming choice and what fans can judge. ' +
        'Keep the rest verbatim. Return the whole line in at most ' + maxWords + ' words; do not append an explanation. Original: ' + original
      : 'Write the Malay voiceover in at most ' + maxWords + ' words for this fixed window.';
    const budget = {voice:args.voice, seconds, referenceWords, referenceSeconds, windowWords, maxWords, instruction};
    if (!args.candidate || !args.out) return budget;
    const candidate = readWords(args.candidate);
    const words = wordCount(candidate);
    if (parts && (!candidate.startsWith(parts[0]) || !candidate.endsWith(parts[1]) ||
        !wordCount(candidate.slice(parts[0].length, candidate.length - parts[1].length)))) {
      return {...budget, words, accepted:false, reason:'outside_selected_span'};
    }
    if (words > maxWords) return {...budget, words, accepted:false, reason:'word_limit'};
    const file = candidate === reference ? referenceAudio : join(scratch, 'candidate.aiff');
    const measuredSeconds = candidate === reference ? referenceSeconds : speak(candidate, args.voice, file);
    if (measuredSeconds > seconds) return {...budget, words, measuredSeconds, accepted:false, reason:'speech_over_window'};
    let output = file;
    if (args.picture && pictureDuration !== undefined) {
      // Entry is on the output clock. Delay by samples to avoid rounding short slots to milliseconds.
      output = join(scratch, 'replay.mp4');
      execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', args.picture, '-i', file,
        '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-ar', '48000',
        '-af', 'aresample=48000,adelay=' + Math.round(entry * 48000) + 'S:all=1,apad',
        '-t', String(pictureDuration), '-map_metadata', '-1', '-movflags', '+faststart', output]);
    }
    copyFileSync(output, args.out, constants.COPYFILE_EXCL);
    return {...budget, words, measuredSeconds, accepted:true, output:args.out};
  } finally {
    rmSync(scratch,{recursive:true,force:true});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result = audition(process.argv.slice(2));
    console.log(JSON.stringify(result));
    if ('accepted' in result && !result.accepted) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
