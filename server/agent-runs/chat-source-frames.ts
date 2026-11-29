import type { ModelMessage, ToolResultPart, UserContent } from 'ai';
import { estimateContextTokens } from '../../src/agent/context-compaction';

const sourceTools = new Set(['view_asset_frames', 'observe_clipmentor_source']);

function isSourceImage(part: Extract<ToolResultPart['output'], { type: 'content' }>['value'][number]) {
  return part.type === 'file' && part.mediaType === 'image/jpeg' && part.data.type === 'data';
}

function withoutSourceImages(result: ToolResultPart): ToolResultPart {
  if (!sourceTools.has(result.toolName) || result.output.type !== 'content') return result;
  const text = result.output.value.filter(part => !isSourceImage(part));
  return { ...result, output: { ...result.output, value: text } };
}

function toolBatchStart(messages: readonly ModelMessage[]) {
  let index = messages.length;
  while (messages[index - 1]?.role === 'tool') index--;
  return index;
}

/** Chat tool messages are text-only. Put the current batch's JPEGs after all tool replies. */
export function chatSourceFrameContext(messages: readonly ModelMessage[]) {
  const batchStart = toolBatchStart(messages);

  const current = new Map<string, ToolResultPart>();
  const history = messages.map((message, index) => {
    if (message.role !== 'tool') return message;
    return {
      ...message,
      content: message.content.map(result => {
        if (result.type !== 'tool-result') return result;
        const metadata = withoutSourceImages(result);
        if (index >= batchStart && result.output.type === 'content'
            && metadata.output.type === 'content' && metadata.output.value.length < result.output.value.length) {
          current.set(result.toolCallId, result);
        }
        return metadata;
      }),
    };
  });

  function outgoing(prepared: ModelMessage[], project?: (messages: ModelMessage[]) => ModelMessage[]): ModelMessage[] {
    if (!current.size) return project?.(prepared) ?? prepared;
    const currentStart = toolBatchStart(prepared);
    const restored = prepared.map((message, index) => {
      if (index < currentStart || message.role !== 'tool') return message;
      return { ...message, content: message.content.map(result => {
        if (result.type !== 'tool-result') return result;
        const original = current.get(result.toolCallId);
        return original?.toolName === result.toolName ? original : result;
      }) };
    });
    const attachments: Exclude<UserContent, string> = [];
    const replies = (project?.(restored) ?? restored).map((message, index) => {
      if (index < currentStart || message.role !== 'tool') return message;
      return {
        ...message,
        content: message.content.map(result => {
          if (result.type !== 'tool-result' || current.get(result.toolCallId)?.toolName !== result.toolName
              || result.output.type !== 'content') return result;
          for (const part of result.output.value) {
            if (part.type !== 'file' || part.mediaType !== 'image/jpeg' || part.data.type !== 'data') continue;
            attachments.push(
              { type: 'text', text: `Tool ${result.toolName} (${result.toolCallId}) — ${part.filename ?? 'source frame'}` },
              { type: 'file', data: part.data.data, mediaType: part.mediaType, filename: part.filename },
            );
          }
          return withoutSourceImages(result);
        }),
      };
    });
    return attachments.length ? [...replies, { role: 'user', content: attachments }] : replies;
  }

  function mediaTokens(messages: readonly ModelMessage[], project?: (messages: ModelMessage[]) => ModelMessage[]) {
    if (!current.size) return 0;
    const before = estimateContextTokens(messages);
    return Math.max(0, estimateContextTokens(outgoing([...messages], project)) - before);
  }

  return { history, outgoing, mediaTokens };
}
