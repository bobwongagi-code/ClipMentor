import {REVIEW_R2_VERIFIED_BYTES} from '../../shared/clipmentor-preview-deadline';
import { execFile } from 'node:child_process';
import { mkdtemp, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { ffmpegBin, ffprobeBin } from '../media-binaries';
import { runOwnedProcess } from '../owned-render-process';

export const WHATSAPP_TARGET_BYTES = 31_500_000;
export const WHATSAPP_MAX_BYTES = 32_000_000;
const audioBitrate = 128_000;
const probe = promisify(execFile);

export function whatsappVideoBitrate(seconds: number, targetBytes = WHATSAPP_TARGET_BYTES): number {
  const bitrate = Math.floor(targetBytes * 8 * 0.97 / seconds - audioBitrate);
  if (!Number.isFinite(bitrate) || seconds <= 0 || bitrate <= 0) {
    throw Error('成片时长无法满足 WhatsApp 体积预算');
  }
  return bitrate;
}

export function assertWhatsappDeliveryBytes(size: unknown): asserts size is number {
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0) {
    throw Error('无法核对 WhatsApp 成片的文件大小');
  }
  if (size > WHATSAPP_MAX_BYTES) throw Error(`成片 ${size} 字节，超过 WhatsApp 32 MB 上限`);
}
export async function fitWhatsappBudget(seconds: number, encode: (bitrate: number) => Promise<number>,
  targetBytes = WHATSAPP_TARGET_BYTES) {
  const bitrate = whatsappVideoBitrate(seconds, targetBytes);
  let size = await encode(bitrate);
  if (size > targetBytes) size = await encode(Math.floor(bitrate * 0.95));
  assertWhatsappDeliveryBytes(size);
  if (targetBytes < WHATSAPP_TARGET_BYTES && size > targetBytes) throw Error('review_url_size_unverified');
  return size;
}

export async function fitWhatsappMp4(path: string, signal?: AbortSignal): Promise<boolean> {
  if ((await stat(path)).size <= REVIEW_R2_VERIFIED_BYTES) return false;
  const { stdout } = await probe(ffprobeBin(), [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', path,
  ], { signal, timeout: 10_000 });
  const scratch = await mkdtemp(join(dirname(path), '.whatsapp-'));
  const output = join(scratch, 'delivery.mp4');
  try {
    await fitWhatsappBudget(Number(stdout.trim()), async bitrate => {
      const video = ['-hide_banner', '-loglevel', 'error', '-y', '-i', path, '-map', '0:v:0',
        '-c:v', 'libx264', '-preset', 'medium', '-b:v', String(bitrate),
        '-vf', 'scale=out_range=tv,format=yuv420p', '-color_range', 'tv', '-pix_fmt', 'yuv420p',
        '-passlogfile', join(scratch, 'stats')];
      const run = (args: string[]) => runOwnedProcess({
        command: ffmpegBin(), args: [...video, ...args], signal, timeoutMs: 600_000,
      });
      await run(['-pass', '1', '-an', '-f', 'null', '-']);
      await run(['-pass', '2', '-map', '0:a:0?', '-c:a', 'aac', '-b:a', String(audioBitrate),
        '-movflags', '+faststart', output]);
      const { size } = await stat(output);
      if (!size) throw Error('WhatsApp 压制未生成 MP4');
      return size;
    }, REVIEW_R2_VERIFIED_BYTES);
    signal?.throwIfAborted();
    await rename(output, path);
    return true;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
