import { EXPORT_FPS_OPTIONS } from '../../../export/mediaSettings';
import type { AgentToolSchema } from '../../tool-schema';

const MAX_WAIT_SECONDS = 3600;

export const EXPORT_TOOL_SCHEMAS: AgentToolSchema[] = [
  {
    name: 'submit_render_job',
    description:
      'Render the active timeline ASYNCHRONOUSLY as MP4/WebM video or MP3/WAV audio. Returns immediately with a renderId; the job also appears in the editor top-right export queue with progress and cancellation. Poll track_export for status/progress and the download URL. Prefer this over the synchronous submit_export for long timelines. Optional frame boundaries use a half-open [startFrame, endFrameExclusive) range.',
    input_schema: {
      type: 'object',
      properties: {
        format: { type: 'string', enum: ['video', 'audio'], description: 'Defaults to video.' },
        codec: { type: 'string', enum: ['h264', 'vp8', 'mp3', 'wav'], description: 'Video: h264 (default) or vp8. Audio: mp3 (default) or wav.' },
        resolution: { type: 'string', enum: ['480p', '720p', '1080p'], description: 'Video only. Scale by the short side; omit to use the timeline size.' },
        fps: { type: 'integer', enum: [...EXPORT_FPS_OPTIONS], description: 'Video only. Omit to use the timeline fps.' },
        videoBitrate: { type: 'integer', minimum: 1_000_000, maximum: 80_000_000, description: 'Video only. Exact output bitrate in bits per second; omit for the renderer default.' },
        name: { type: 'string', description: 'Download filename.' },
        startFrame: { type: 'integer', minimum: 0 },
        endFrameExclusive: { type: 'integer', minimum: 1 },
        startSeconds: { type: 'number', minimum: 0, description: 'Legacy; prefer startFrame.' },
        endSeconds: { type: 'number', minimum: 0, description: 'Legacy; prefer endFrameExclusive.' },
        saveToMediaPool: {
          type: 'boolean',
          description: 'When true, keep the completed file in My Media and record its source Sequence and source asset ranges. Defaults to false.',
        },
      },
    },
  },
  {
    name: 'track_export',
    description:
      'Inspect render/export jobs started by submit_render_job. action=status reads the current status. action=wait polls until terminal or timeoutSeconds elapses. If waitExpired or waitCancelled is true, report the last observed status (unknown if none) and end the turn. Use the same renderId for later status checks. Pass renderIds when available. If omitted, latest defaults to true. A completed job can return downloadUrl and mediaPoolStatus.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['status', 'wait'], description: 'status or wait' },
        renderIds: { type: 'string', description: 'Comma-separated render job IDs or prefixes returned by submit_render_job.' },
        latest: { type: 'boolean', description: 'When true, read the newest matching render job. Defaults to true when renderIds is omitted.' },
        onlyActive: { type: 'boolean', description: 'When latest=true, return only currently rendering jobs. Use false/omit to include recently completed or failed renders.' },
        timelineId: { type: 'string', description: 'Optional timeline ID or prefix to narrow latest lookup.' },
        timeoutSeconds: { type: 'number', minimum: 0, maximum: MAX_WAIT_SECONDS, description: 'Maximum seconds for action=wait, including status requests. Defaults to 20. Use 0 only when the caller owns a sufficiently long tool deadline.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'read_export_history',
    description:
      'List recent finished exports (most recent first): filename, format, codec, size, frame range, and time. Use to remind the user what they have already exported this session and earlier. Read-only; does not export anything.',
    input_schema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max records to return; defaults to 20.' },
      },
    },
  },
];

export const EXPORT_TOOL_NAMES = new Set(EXPORT_TOOL_SCHEMAS.map((t) => t.name));
