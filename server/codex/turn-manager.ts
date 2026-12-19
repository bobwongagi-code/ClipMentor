import type {
  CodexAgentToolSpec,
  CodexToolResultRequest,
  CodexTurnRequest,
  CodexTurnStreamEvent,
} from '../../shared/codex-agent.ts';
import { toolFrameMetadata } from '../../src/agent/tool-result-output';
import {
  CODEX_DISABLED_FEATURES,
  CodexAppServerClient,
  CodexProcessError,
  CodexRpcError,
  CodexTimeoutError,
  type CodexNotification,
  type CodexServerRequest,
} from './app-server.ts';

const THREAD_START_TIMEOUT_MS = 20_000;
const TURN_START_TIMEOUT_MS = 20_000;
const CLEANUP_TIMEOUT_MS = 3_000;
const ERROR_SUMMARY_LIMIT = 500;

type StreamSink = (event: CodexTurnStreamEvent) => void;

interface PendingToolCall {
  readonly request: CodexServerRequest;
  readonly name: string;
  readonly args: unknown;
}

interface TurnSession {
  readonly requestId: string;
  readonly client: CodexAppServerClient;
  readonly toolNames: ReadonlySet<string>;
  readonly emit: StreamSink;
  readonly onFinalAnswer?: (text: string) => void;
  readonly completion: Promise<void>;
  readonly finish: (event: Extract<CodexTurnStreamEvent, { type: 'done' | 'error' }>) => boolean;
  readonly pendingTools: Map<string, PendingToolCall>;
  threadStartSent: boolean;
  threadId: string | null;
  turnId: string | null;
  clientAlive: boolean;
  terminal: boolean;
  rejectedToolCalls: number;
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function identifier(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 256 ? value : null;
}

function tokenCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function contextUsageEvent(
  params: Record<string, unknown>,
): Extract<CodexTurnStreamEvent, { type: 'context-usage' }> | null {
  const usage = object(params.tokenUsage);
  // Downstream metrics sum per-request usage. `total` is thread cumulative.
  const last = object(usage?.last);
  const inputTokens = tokenCount(last?.inputTokens);
  const outputTokens = tokenCount(last?.outputTokens);
  const reasoningTokens = tokenCount(last?.reasoningOutputTokens);
  const cacheReadTokens = tokenCount(last?.cachedInputTokens);
  const contextWindowTokens = tokenCount(usage?.modelContextWindow);
  if (inputTokens === null) return null;
  const validCache = cacheReadTokens !== null && cacheReadTokens <= inputTokens
    ? cacheReadTokens : undefined;
  return {
    type: 'context-usage',
    inputTokens,
    ...(contextWindowTokens && contextWindowTokens > 0 ? { contextWindowTokens } : {}),
    ...(outputTokens === null ? {} : { outputTokens }),
    ...(reasoningTokens === null ? {} : { reasoningTokens }),
    ...(validCache === undefined ? {} : {
      cacheReadTokens: validCache,
      noCacheInputTokens: inputTokens - validCache,
    }),
  };
}

function sessionError(error: unknown, threadStartSent: boolean): string {
  if (!threadStartSent && error instanceof CodexProcessError) return 'Codex app-server failed to initialize.';
  if (error instanceof CodexTimeoutError) return 'Codex took too long to start the turn. Try again.';
  if (error instanceof CodexRpcError) return 'Codex could not start this turn. Sign in or choose another model.';
  return 'Codex app-server stopped before the turn completed.';
}

/**
 * Surface a user-facing message from a codex `error` notification. The codex
 * app-server sends `{ error: { message, codexErrorInfo, ... }, willRetry }`;
 * the previous code dropped that detail behind a generic "Try again.", which
 * left users unable to act (e.g. an OpenAI usage-limit). Translate the common
 * fatal reasons into actionable Chinese copy and keep the original detail.
 */
function codexErrorNotificationSummary(params: Record<string, unknown>): string {
  const err = object(params.error);
  const detail = typeof err?.message === 'string' ? err.message.trim().slice(0, ERROR_SUMMARY_LIMIT) : '';
  const reason = typeof err?.codexErrorInfo === 'string' ? err.codexErrorInfo : '';
  if (reason === 'usageLimitExceeded' || /usage limit|quota|credits|billing/i.test(detail)) {
    const base = 'Codex 调用失败：当前 OpenAI Codex 的使用额度已用尽。请前往 chatgpt.com/codex/settings/usage 查看并充值，或等待配额重置后再试；也可以切换到其他模型（如 DeepSeek）。';
    return detail ? `${base}\n（${detail}）` : base;
  }
  if (detail) return `Codex 调用失败：${detail}`;
  return 'Codex 调用失败。请稍后重试，或在模型下拉里切换到其他模型（如 DeepSeek）。';
}

function browserFailureSummary(result: unknown): string {
  if (typeof result === 'string') return result.replace(/\s+/g, ' ').slice(0, ERROR_SUMMARY_LIMIT);
  const shaped = object(result);
  const candidate = shaped?.error ?? shaped?.message ?? shaped?.note;
  if (typeof candidate === 'string') return candidate.replace(/\s+/g, ' ').slice(0, ERROR_SUMMARY_LIMIT);
  return 'OpenChatCut tool execution failed.';
}

function validImagePayload(value: unknown): value is Array<{ base64: string }> {
  return Array.isArray(value) && value.length > 0 && value.every((image) => {
    const shaped = object(image);
    return typeof shaped?.base64 === 'string' && shaped.base64.length > 0;
  });
}

function dynamicToolResult(body: CodexToolResultRequest, directTools: boolean): Record<string, unknown> {
  const shaped = object(body.result);
  if (validImagePayload(shaped?.__images)) {
    if (directTools) return {
      contentItems: [
        { type: 'inputText', text: JSON.stringify(toolFrameMetadata(shaped)) },
        ...shaped.__images.map(image => ({ type: 'inputImage', imageUrl: 'data:image/jpeg;base64,' + image.base64 })),
      ],
      success: body.success,
    };
    // Nested code-mode tools expose a string result, not app-server image
    // attachments. Keep an explicit MCP image envelope for image(block).
    const { __images, ...metadata } = shaped!;
    return {
      contentItems: [{ type: 'inputText', text: JSON.stringify({
        metadata,
        content: ( __images as Array<{ base64: string }>).map((image) => ({
          type: 'image', data: image.base64, mimeType: 'image/jpeg',
        })),
      }) }],
      success: body.success,
    };
  }
  return {
    contentItems: [{ type: 'inputText', text: JSON.stringify(body.result) ?? 'null' }],
    success: body.success,
  };
}

/** Keep object arguments visible to code-mode's schema-to-signature conversion.
 * Cross-field required/not branches remain enforced by the canonical host schema.
 * Do not flatten actual value unions or nested schemas.
 */
export function codexModelInputSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const alternatives = schema.oneOf;
  if (schema.type !== 'object' || !object(schema.properties) || !Array.isArray(alternatives) || !alternatives.length) return schema;
  const requirements = (value: unknown): boolean => {
    const constraint = object(value);
    return !!constraint && Object.keys(constraint).length === 1
      && Array.isArray(constraint.required) && constraint.required.length > 0
      && constraint.required.every((key) => typeof key === 'string');
  };
  if (!alternatives.every((value) => {
    const branch = object(value);
    return !!branch && Object.keys(branch).every((key) => key === 'required' || key === 'not')
      && requirements({ required: branch.required }) && (branch.not === undefined || requirements(branch.not));
  })) return schema;
  const { oneOf: _hostConstraint, ...visible } = schema;
  return visible;
}

function dynamicTools(tools: readonly CodexAgentToolSpec[]): unknown[] {
  return tools.map((tool) => ({
    type: 'function',
    name: tool.name,
    description: tool.description ?? tool.name,
    inputSchema: codexModelInputSchema(tool.inputSchema),
  }));
}

function baseInstructions(request: CodexTurnRequest, directTools: boolean): string {
  const mode = request.askOnly
    ? [
        'Answer the user without changing the project.',
        'You may call the provided read-only OpenChatCut tools when current skill or project evidence is needed.',
      ].join(' ')
    : [
        'Use only the provided OpenChatCut editor tools when the task needs project reads or changes.',
        'Their results come from the existing OpenChatCut proposal workflow; never claim a change succeeded before its tool result confirms success.',
      ].join(' ');
  return [
    request.system.trim(),
    'OpenChatCut runtime rules:',
    `The requested project id is ${JSON.stringify(request.projectId)}. Do not switch to another project.`,
    mode,
    'Shell, direct filesystem edits, web search, image-view, and multi-agent tools are disabled.',
    ...(directTools ? ['Call the editor tools directly by name. Read the pictures in the tool attachments. Keep current revision and IDs from the readback.'] : [
    'functions.exec runs isolated JavaScript, not Node.js or a browser. structuredClone is not available in functions.exec; do not use it while preparing tool arguments. For JSON-only tool data, copy with JSON.parse(JSON.stringify(value)); this is not a general clone for non-JSON values. Read tools may return JSON strings: parse those once before accessing fields. Keep current revision and IDs from the readback; copying data does not authorize changes or approval.',
    'JSON clone example: const copy = JSON.parse(JSON.stringify(value));',
    'Image tool results in functions.exec are JSON strings containing {metadata, content:[{type:"image",data,mimeType}]}. Parse a string result with JSON.parse; call image(block) for each image content block and text(result.metadata) for coordinates. Never text/JSON.stringify the image payload or claim you saw it without emitting it. This applies to all editor tools returning pictures.',
    ]),
  ].filter(Boolean).join('\n\n');
}

function threadStartParams(request: CodexTurnRequest, directTools: boolean): Record<string, unknown> {
  return {
    ...(request.model?.trim() ? { model: request.model.trim() } : {}),
    cwd: null,
    approvalPolicy: 'never',
    sandbox: 'read-only',
    ephemeral: true,
    baseInstructions: baseInstructions(request, directTools),
    dynamicTools: dynamicTools(request.tools),
    config: {
      features: {
        ...Object.fromEntries(CODEX_DISABLED_FEATURES.map((feature) => [feature, false])),
        code_mode_host: !directTools,
      },
      tools: { view_image: false },
      web_search: 'disabled',
    },
  };
}

function turnStartParams(threadId: string, request: CodexTurnRequest): Record<string, unknown> {
  return {
    threadId,
    input: request.promptParts?.map(part=>part.type==='text'
      ?{type:'text',text:part.text,text_elements:[]}
      :{type:'image',url:'data:image/jpeg;base64,'+part.jpeg})
      ??[{ type: 'text', text: request.prompt, text_elements: [] }],
    approvalPolicy: 'never',
    ...(request.reasoningEffort?.trim() ? { effort: request.reasoningEffort.trim() } : {}),
  };
}

function createSession(request: CodexTurnRequest, client: CodexAppServerClient, emit: StreamSink,
  onFinalAnswer?: (text: string) => void): TurnSession {
  const { promise: completion, resolve: resolveCompletion } = Promise.withResolvers<void>();
  let session: TurnSession;
  session = {
    requestId: request.requestId,
    client,
    toolNames: new Set(request.tools.map((tool) => tool.name)),
    emit,
    onFinalAnswer,
    completion,
    pendingTools: new Map<string, PendingToolCall>(),
    threadStartSent: false,
    threadId: null,
    turnId: null,
    clientAlive: true,
    terminal: false,
    rejectedToolCalls: 0,
    finish: (event) => {
      if (session.terminal) return false;
      session.terminal = true;
      session.emit(event);
      resolveCompletion();
      return true;
    },
  };
  return session;
}

export class CodexTurnManager {
  private readonly sessions = new Map<string, TurnSession>();

  hasRequest(requestId: string): boolean {
    return this.sessions.has(requestId);
  }

  async run(
    client: CodexAppServerClient,
    request: CodexTurnRequest,
    emit: StreamSink,
    signal: AbortSignal,
    onFinalAnswer?: (text: string) => void,
  ): Promise<void> {
    if (this.sessions.has(request.requestId)) throw new Error('requestId is already active');
    const session = createSession(request, client, emit, onFinalAnswer);
    this.sessions.set(request.requestId, session);
    const subscriptions = this.subscribe(session);
    const onAbort = () => session.finish({ type: 'error', message: 'Codex turn cancelled.' });
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
    try {
      await this.startTurn(session, request, signal);
      await session.completion;
    } catch (error) {
      session.finish({ type: 'error', message: sessionError(error, session.threadStartSent) });
    } finally {
      signal.removeEventListener('abort', onAbort);
      await this.cleanup(session, signal.aborted);
      subscriptions.forEach((unsubscribe) => unsubscribe());
      this.sessions.delete(session.requestId);
    }
  }

  settleToolResult(body: CodexToolResultRequest): 'ok' | 'unknown-request' | 'unknown-call' {
    const session = this.sessions.get(body.requestId);
    if (!session || session.terminal) return 'unknown-request';
    const pending = session.pendingTools.get(body.callId);
    if (!pending) return 'unknown-call';
    session.pendingTools.delete(body.callId);
    if (!pending.request.respond(dynamicToolResult(body, session.client.directTools))) return 'unknown-call';
    session.emit({
      type: 'tool-end',
      callId: body.callId,
      name: pending.name,
      args: pending.args,
      result: body.success ? null : browserFailureSummary(body.result),
      success: body.success,
    });
    return 'ok';
  }

  private subscribe(session: TurnSession): Array<() => void> {
    return [
      session.client.onNotification((notification) => this.notification(session, notification)),
      session.client.onServerRequest((request) => this.serverRequest(session, request)),
      session.client.onExit(() => {
        session.clientAlive = false;
        session.finish({ type: 'error', message: 'Codex app-server stopped before the turn completed.' });
      }),
    ];
  }

  private async startTurn(session: TurnSession, request: CodexTurnRequest, signal: AbortSignal): Promise<void> {
    if (session.terminal || signal.aborted) return;
    const threadResponse = object(await session.client.request(
      'thread/start',
      threadStartParams(request, session.client.directTools),
      { timeoutMs: THREAD_START_TIMEOUT_MS, restartOnTimeout: true, signal,
        onSent: () => { session.threadStartSent = true; } },
    ));
    session.threadId = identifier(object(threadResponse?.thread)?.id);
    if (!session.threadId) throw new Error('Codex did not return a thread id.');
    if (session.terminal || signal.aborted) return;
    const turnResponse = object(await session.client.request(
      'turn/start',
      turnStartParams(session.threadId, request),
      { timeoutMs: TURN_START_TIMEOUT_MS, restartOnTimeout: true, signal },
    ));
    session.turnId = identifier(object(turnResponse?.turn)?.id) ?? session.turnId;
    if (!session.turnId) throw new Error('Codex did not return a turn id.');
  }

  private notification(session: TurnSession, notification: CodexNotification): void {
    const params = notification.params;
    if (!this.matchesThread(session, params)) return;
    const turn = object(params.turn);
    const turnId = identifier(params.turnId) ?? identifier(turn?.id);
    if (turnId && !session.turnId) session.turnId = turnId;
    if (turnId && session.turnId !== turnId) return;
    if (notification.method === 'item/completed' && turnId && !session.terminal) {
      const item = object(params.item);
      if (item?.type === 'agentMessage' && item.phase === 'final_answer' && typeof item.text === 'string')
        session.onFinalAnswer?.(item.text);
      return;
    }
    if (notification.method === 'item/agentMessage/delta' && typeof params.delta === 'string') {
      session.emit({ type: 'text-delta', delta: params.delta });
      return;
    }
    if ((notification.method === 'item/reasoning/summaryTextDelta' || notification.method === 'item/reasoning/textDelta')
      && typeof params.delta === 'string') {
      session.emit({ type: 'thinking-delta', delta: params.delta });
      return;
    }
    if (notification.method === 'thread/tokenUsage/updated') {
      const usage = contextUsageEvent(params);
      if (usage) session.emit(usage);
      return;
    }
    if (notification.method === 'error' && params.willRetry !== true) {
      session.finish({ type: 'error', message: codexErrorNotificationSummary(params) });
      return;
    }
    if (notification.method === 'turn/completed') this.completeTurn(session, turn);
  }

  private matchesThread(session: TurnSession, params: Record<string, unknown>): boolean {
    const threadId = identifier(params.threadId);
    return Boolean(session.threadId && threadId === session.threadId);
  }

  private completeTurn(session: TurnSession, turn: Record<string, unknown> | null): void {
    if (turn?.status === 'completed') session.finish({ type: 'done' });
    else if (turn?.status === 'interrupted') session.finish({ type: 'error', message: 'Codex turn was interrupted.' });
    else session.finish({ type: 'error', message: 'Codex turn failed. Try again.' });
  }

  private serverRequest(session: TurnSession, request: CodexServerRequest): boolean {
    if (request.method !== 'item/tool/call') return false;
    const threadId = identifier(request.params.threadId);
    if (!session.threadId || threadId !== session.threadId) return false;
    const turnId = identifier(request.params.turnId);
    if (turnId && !session.turnId) session.turnId = turnId;
    if (!turnId || session.turnId !== turnId) return false;
    const callId = identifier(request.params.callId);
    const name = identifier(request.params.tool);
    if (!callId || !name || !session.toolNames.has(name) || session.pendingTools.has(callId)) {
      const message = 'This OpenChatCut tool call is unavailable. It was not part of this request (stale tool list, duplicate call, or malformed id). Tell the user to open the project and retry; if it persists, start a new run.'
      session.rejectedToolCalls += 1;
      session.emit({
        type: 'tool-end',
        callId: `rejected:${session.requestId}:${session.rejectedToolCalls}`,
        name: name || 'unknown_tool',
        args: request.params.arguments ?? {},
        result: { error: message },
        success: false,
      });
      request.respond({
        contentItems: [{ type: 'inputText', text: message }],
        success: false,
      });
      return true;
    }
    const args = request.params.arguments ?? {};
    session.pendingTools.set(callId, { request, name, args });
    session.emit({ type: 'tool-start', callId, name, args });
    return true;
  }

  private async cleanup(session: TurnSession, aborted: boolean): Promise<void> {
    this.abortPendingTools(session);
    if (!session.clientAlive || !session.threadStartSent) return;
    if (!session.threadId) {
      session.client.restart('Codex turn ended before thread cleanup was possible.');
      return;
    }
    if (aborted && session.turnId) {
      await session.client.request(
        'turn/interrupt',
        { threadId: session.threadId, turnId: session.turnId },
        { timeoutMs: CLEANUP_TIMEOUT_MS },
      ).catch(() => {});
    }
    await session.client.request(
      'thread/delete',
      { threadId: session.threadId },
      { timeoutMs: CLEANUP_TIMEOUT_MS, restartOnTimeout: true },
    ).catch(() => {});
  }

  private abortPendingTools(session: TurnSession): void {
    for (const pending of session.pendingTools.values()) {
      pending.request.respond({
        contentItems: [{ type: 'inputText', text: 'OpenChatCut cancelled this tool call.' }],
        success: false,
      });
    }
    session.pendingTools.clear();
  }
}

export const codexTurnManager = new CodexTurnManager();
