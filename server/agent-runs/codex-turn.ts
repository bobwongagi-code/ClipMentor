import { recordHandoffDispatch } from '../clipmentor/handoff';
import {createHash} from 'node:crypto';
import type { ModelMessage,UserContent } from 'ai';
import { codexTurnManager } from '../codex/turn-manager';
import { prepareServerCodexDirectTools, runServerCodexTurn } from '../plugins/codex-agent';
import type { CodexTurnRequest, CodexTurnStreamEvent } from '../../shared/codex-agent';
import {
  estimateTextTokens,
  prepareContext,
  serializeMessagesForPrompt,
} from '../../src/agent/context-compaction';
import { summarizeConversation } from '../../src/agent/context-summary';
import type { AgentToolSchema } from '../../src/agent/tool-schema';
import { codexToolHistoryEntry } from '../../src/agent/codex/tool-history';
import { isFailedToolResult, toolFailureReason, structuredToolFailure } from '../../src/agent/toolFailure';
import type { AgentContextUsage } from '../../src/agent/context-compaction';
import {
  persistServerCheckpoint,
  pushRunEvent,
  recordServerContextUsage,
  type ServerRun,
} from './store';
import { executeBrowserTool, flushTextEvents, flushThinkingEvents, serverRunTextMetadata, type ActivationState } from './executor';

const CODEX_IDLE_TIMEOUT_MS = 600_000;

export interface ServerCodexTurnInput {
  readonly run: ServerRun;
  readonly messages: readonly ModelMessage[];
  readonly instructions: string;
  readonly schemas: readonly AgentToolSchema[];
  readonly model: string;
  readonly askOnly: boolean;
  readonly projectId: string;
  readonly maxInputTokens: number;
  readonly maxOutputTokens: number;
  readonly contextWindowTokens: number;
  readonly contextWindowEstimated: boolean;
  readonly signal: AbortSignal;
  readonly activation: ActivationState;
  readonly requestIndex: number;
}

function codexToolSpecs(schemas: readonly AgentToolSchema[]): CodexTurnRequest['tools'] {
  return schemas.map((schema) => ({
    name: schema.name,
    description: schema.description,
    inputSchema: schema.input_schema,
  }));
}

function codexMultipartPrompt(messages:readonly ModelMessage[]):CodexTurnRequest['promptParts']{
  const parts:NonNullable<CodexTurnRequest['promptParts']>[number][]=[];
  for(const message of messages){
    if(message.role!=='user'||!Array.isArray(message.content)){
      parts.push({type:'text',text:serializeMessagesForPrompt([message])});continue;
    }
    let text:Exclude<UserContent,string>=[];
    const flush=()=>{
      if(text.length)parts.push({type:'text',text:serializeMessagesForPrompt([{...message,content:text}])});
      text=[];
    };
    for(const part of message.content){
      if(part.type==='image'&&part.mediaType==='image/jpeg'&&part.image instanceof Uint8Array){
        flush();
        parts.push({type:'image',jpeg:Buffer.from(part.image).toString('base64')});
      }else text.push(part);
    }
    flush();
  }
  return parts.some(part=>part.type==='image')?parts:undefined;
}

function usageFromCodexEvent(
  event: Extract<CodexTurnStreamEvent, { type: 'context-usage' }>,
  prepared: { usage: AgentContextUsage },
  requestIndex: number,
): AgentContextUsage {
  return {
    ...prepared.usage,
    inputTokens: event.inputTokens,
    outputTokens: event.outputTokens,
    reasoningTokens: event.reasoningTokens,
    noCacheInputTokens: event.noCacheInputTokens,
    cacheReadTokens: event.cacheReadTokens,
    requestIndex,
    attemptIndex: 0,
    isEstimated: event.inputTokens === undefined || event.outputTokens === undefined,
  };
}

/** One Codex turn used as the context-summary model call. */
async function summarizeWithCodex(
  input: ServerCodexTurnInput,
  prompt: string,
  maxOutputTokens: number,
  systemPrompt: string,
): Promise<string> {
  const requestId = `summary-${input.run.id}-${input.requestIndex}-${crypto.randomUUID().slice(0, 8)}`;
  const directTools = input.activation.host?.codexDirectTools;
  let text = '';
  await input.activation.host?.beforeRequest();
  const assertDispatch=await recordHandoffDispatch(input.run,'summary',{backend:'codex',system:systemPrompt,prompt,tools:[]},input.signal);
  input.signal.throwIfAborted();
  assertDispatch?.();
  await runServerCodexTurn(
    {
      requestId,
      system: systemPrompt,
      prompt,
      projectId: input.projectId,
      askOnly: true,
      ...(directTools ? { model: input.model } : {}),
      tools: [],
    },
    (event) => {
      if (event.type === 'text-delta') text += event.delta;
    },
    input.signal,
    directTools,
  );
  if (!text.trim()) throw new Error('Codex context summary returned no text.');
  return text.slice(0, maxOutputTokens * 4);
}

async function prepareCodexContext(
  input: ServerCodexTurnInput,
): Promise<Awaited<ReturnType<typeof prepareContext>>> {
  const prepared = await prepareContext({
    messages: [...input.messages],
    system: input.instructions,
    modelId: input.model,
    contextWindowTokens: input.contextWindowTokens,
    contextWindowEstimated: input.contextWindowEstimated,
    maxInputTokens: input.maxInputTokens,
    maxOutputTokens: input.maxOutputTokens,
    requestOverheadTokens: estimateTextTokens(JSON.stringify(input.schemas)),
    summarize: (messages) => summarizeConversation(
      messages,
      input.contextWindowTokens,
      input.maxInputTokens,
      input.maxOutputTokens,
      (prompt: string, maxOutputTokens: number, systemPrompt?: string) => {
        if (!systemPrompt) throw new Error('Context summary system prompt is unavailable.');
        return summarizeWithCodex(input, prompt, maxOutputTokens, systemPrompt);
      },
    ),
  });
  if (prepared.checkpoint) {
    await persistServerCheckpoint(input.run, prepared.checkpoint);
  }
  return prepared;
}

export interface ServerCodexTurnDeps {
  readonly prepareDirectTools?: typeof prepareServerCodexDirectTools;
  /** Overridable for verification; defaults to the real server Codex runner. */
  readonly runTurn?: (
    request: CodexTurnRequest,
    emit: (event: CodexTurnStreamEvent) => void,
    signal: AbortSignal,
  ) => Promise<void>;
}

/**
 * Run one Agent turn through the server-side Codex executor. The Codex turn
 * manager streams events; text is flushed into run events, tool-start events
 * are bridged into the browser tool claim/result path (same as the AI SDK
 * path), and tool results are settled back into the same Codex turn. Codex
 * owns its tool loop until `done`, so the outer API-style turn loop must not
 * replay a completed Codex turn.
 */
export async function executeServerCodexTurn(
  input: ServerCodexTurnInput,
  deps: ServerCodexTurnDeps = {},
): Promise<{
  messages: ModelMessage[];
  text: string;
  continued: boolean;
  followupText: string | null;
  hitMaxTokens: boolean;
}> {
  input.signal.throwIfAborted();
  const directTools = input.activation.host?.codexDirectTools;
  if (directTools) {
    await (deps.prepareDirectTools ?? prepareServerCodexDirectTools)(input.model, input.signal);
  }
  const schemas = input.activation.current.allSchemas();
  const modelSchemas = schemas.map(schema=>input.activation.host?.modelSchema?.(schema)??schema);
  const prepared = await prepareCodexContext({ ...input, schemas:modelSchemas });
  const requestId = `run-${input.run.id}-${input.requestIndex}`;
  pushRunEvent(input.run, 'text-start', {});
  let text = '';
  let pending = '';
  let pendingThinking = '';
  let done = false;
  let errorMessage: string | null = null;
  const toolHistory: ModelMessage[] = [];
  // Codex owns many model/tool steps inside one turn. Bound inactivity, not
  // total productive editing time; executeRun still owns the task deadline.
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watchdogReject: (error: unknown) => void = () => undefined;
  const watchdog = new Promise<never>((_resolve, reject) => { watchdogReject = reject; });
  void watchdog.catch(() => undefined); // cancellation may arrive during dispatch persistence
  const activeTools = new Set<string>();
  let closed = false;
  const fail = (error: unknown) => {
    if (closed) return;
    controller.abort(error);
    watchdogReject(error);
  };
  const arm = () => {
    if (timer) clearTimeout(timer);
    if (closed || activeTools.size) return;
    timer = setTimeout(() => fail(Object.assign(
      new Error(`Codex inactive turn timed out after ${CODEX_IDLE_TIMEOUT_MS / 1000}s.`),
      { code: 'codex_idle_timeout', timeoutMs: CODEX_IDLE_TIMEOUT_MS },
    )), CODEX_IDLE_TIMEOUT_MS);
  };
  const onAbort = () => fail(input.signal.reason ?? new Error('Codex turn cancelled.'));
  input.signal.addEventListener('abort', onAbort, {once:true});

  const settle = (
    callId: string,
    success: boolean,
    result: unknown,
  ): void => {
    if (closed) return;
    activeTools.delete(callId);
    arm();
    void codexTurnManager.settleToolResult({
      requestId,
      callId,
      success,
      result: result ?? null,
    });
  };

  const bridgeToolCall = (event: Extract<CodexTurnStreamEvent, { type: 'tool-start' }>): void => {
    activeTools.add(event.callId);
    arm();
    void (async () => {
      try {
        const schema = schemas.find((candidate) => candidate.name === event.name);
        if (!schema) {
          const failure = { error: `Unknown tool: ${event.name}` };
          input.activation.toolFailures.record(event.name, { success: false, result: failure });
          toolHistory.push(codexToolHistoryEntry(
            { name: event.name, args: event.args },
            { success: false, result: failure },
          ));
          settle(event.callId, false, failure);
          return;
        }
        const delivered = await executeBrowserTool(
          input.run,
          schema,
          (event.args ?? {}) as Record<string, unknown>,
          event.callId,
          input.activation,
        );
        const success = !isFailedToolResult(delivered);
        toolHistory.push(codexToolHistoryEntry(
          { name: event.name, args: event.args },
          { success, result: delivered },
        ));
        settle(event.callId, success, delivered ?? null);
      } catch (error) {
        const message = toolFailureReason(error);
        const result = structuredToolFailure(error) ?? { error: message };
        toolHistory.push(codexToolHistoryEntry(
          { name: event.name, args: event.args },
          { success: false, result },
        ));
        settle(event.callId, false, result);
      }
    })();
  };

  const emit = (event: CodexTurnStreamEvent): void => {
    if (closed || controller.signal.aborted) return;
    arm();
    switch (event.type) {
      case 'text-delta':
        text += event.delta;
        pending = flushTextEvents(input.run, pending + event.delta, false);
        break;
      case 'thinking-delta':
        pendingThinking = flushThinkingEvents(input.run, pendingThinking + event.delta, false);
        break;
      case 'tool-start':
        bridgeToolCall(event);
        break;
      case 'context-usage':
        recordServerContextUsage(
          input.run,
          usageFromCodexEvent(event, prepared, input.requestIndex),
          modelSchemas.length,
          JSON.stringify(modelSchemas).length,
        );
        break;
      case 'error':
        errorMessage = event.message;
        break;
      case 'done':
        done = true;
        break;
      default:
        break;
    }
  };

  let turnError: unknown = null;
  const runTurn = deps.runTurn ?? runServerCodexTurn;
  try {
    input.signal.throwIfAborted();
    await input.activation.host?.beforeRequest();
    const promptParts=codexMultipartPrompt(prepared.messages);
    const prompt=serializeMessagesForPrompt(prepared.messages);
    const assertDispatch=await recordHandoffDispatch(input.run,'author',{backend:'codex',model:input.model,system:input.instructions,prompt,tools:codexToolSpecs(modelSchemas),
      ...(directTools?{toolMode:'direct'}:{}),
      ...(promptParts?{promptParts:promptParts.map(part=>part.type==='text'?part:
        {type:'image',sha256:createHash('sha256').update(part.jpeg,'base64').digest('hex')})}:{})},input.signal);
    input.signal.throwIfAborted();
    assertDispatch?.();
    arm();
    if (input.signal.aborted) onAbort();
    await Promise.race([watchdog, runTurn(
      {
        requestId,
        system: input.instructions,
        prompt,
        ...(promptParts?{promptParts}:{}),
        projectId: input.projectId,
        askOnly: input.askOnly,
        model: input.model,
        tools: codexToolSpecs(modelSchemas),
      },
      emit,
      controller.signal,
      directTools,
    )]);
  } catch (error) {
    turnError = error;
  } finally {
    closed = true;
    if (timer) clearTimeout(timer);
    input.signal.removeEventListener('abort', onAbort);
  }
  flushTextEvents(input.run, pending, true);
  flushThinkingEvents(input.run, pendingThinking, true);
  pushRunEvent(input.run, 'text-end', serverRunTextMetadata(text));
  if (turnError) throw turnError;
  if (errorMessage) {
    throw new Error(errorMessage);
  }
  if (!done) {
    throw new Error('Codex turn ended without a terminal event.');
  }
  const messages: ModelMessage[] = [
    ...prepared.messages,
    ...(text ? [{ role: 'assistant', content: text } as ModelMessage] : []),
    ...toolHistory,
  ];
  return {
    messages,
    text,
    continued: false,
    followupText: input.activation.followupText,
    hitMaxTokens: false,
  };
}
