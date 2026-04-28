/**
 * Streaming chat analyst edge function — Pro only.
 *
 * POST /api/chat-analyst
 * Body: { history: {role,content}[], query: string, domainFocus?: string, geoContext?: string }
 *
 * Returns text/event-stream SSE:
 *   data: {"meta":{"sources":["Brief","Risk",...],"degraded":false}}  — always first event
 *   data: {"action":{"type":"suggest-widget","label":"...","prefill":"..."}}  — optional, visual queries only
 *   data: {"delta":"..."}    — one per content token
 *   data: {"done":true}      — terminal event
 *   data: {"error":"..."}    — on auth/llm failure
 */

export const config = { runtime: 'edge', regions: ['iad1', 'lhr1', 'fra1', 'sfo1'] };

// @ts-expect-error — JS module, no declaration file
import { getCorsHeaders } from './_cors.js';
import { checkRateLimit } from '../server/_shared/rate-limit';
import { assembleAnalystContext } from '../server/worldmonitor/intelligence/v1/chat-analyst-context';
import { buildAnalystSystemPrompt } from '../server/worldmonitor/intelligence/v1/chat-analyst-prompt';
import { buildActionEvents } from '../server/worldmonitor/intelligence/v1/chat-analyst-actions';
import { callLlmReasoningStream } from '../server/_shared/llm';
import { sanitizeForPrompt } from '../server/_shared/llm-sanitize.js';

const MAX_QUERY_LEN = 500;
const MAX_HISTORY_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 800;
const MAX_GEO_LEN = 2;
const VALID_DOMAINS = new Set(['all', 'geo', 'market', 'military', 'economic']);

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface ChatAnalystRequestBody {
  history?: unknown[];
  query?: unknown;
  domainFocus?: unknown;
  geoContext?: unknown;
}

function json(body: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...cors },
  });
}

function prependSseEvents(events: Array<Record<string, unknown>>, stream: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  const prefixes = events.map((e) => enc.encode(`data: ${JSON.stringify(e)}\n\n`));
  let innerReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const p of prefixes) controller.enqueue(p);
      innerReader = stream.getReader();
      while (true) {
        const { done, value } = await innerReader.read();
        if (done) { controller.close(); return; }
        controller.enqueue(value);
      }
    },
    cancel() { innerReader?.cancel(); },
  });
}


function hasConfiguredLlm(): boolean {
  return Boolean(
    (process.env.LLM_API_URL && process.env.LLM_API_KEY)
    || process.env.GROQ_API_KEY
    || process.env.OPENROUTER_API_KEY
    || process.env.OLLAMA_API_URL
  );
}

function compactBlock(title: string, value?: string, maxLines = 5): string {
  if (!value) return '';
  const lines = value.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, maxLines);
  return lines.length ? `### ${title}\n${lines.join('\n')}` : '';
}

function buildPrivateAnalystFallback(
  context: Awaited<ReturnType<typeof assembleAnalystContext>>,
  query: string,
  domainFocus: string,
): string {
  const sections = [
    compactBlock('态势摘要 / Situation', context.worldBrief || context.liveHeadlines, 6),
    compactBlock('风险国家 / Risk', context.riskScores, 5),
    compactBlock('市场影响 / Markets', context.marketImplications || context.marketData, 5),
    compactBlock('宏观与能源 / Macro & Energy', [context.macroSignals, context.energyExposure, context.gasStorage, context.energyIntelligence].filter(Boolean).join('\n'), 6),
    compactBlock('预测 / Forecasts', context.forecasts || context.predictionMarkets, 5),
    compactBlock('相关文章 / Relevant Articles', context.relevantArticles, 5),
  ].filter(Boolean);
  const note = context.degraded
    ? '⚠️ 部分上游数据源降级；以上为 VXZ 私有规则分析兜底，不依赖原站 PRO 云端。'
    : '以上为 VXZ 私有规则分析兜底；接入 LLM key 后会自动切回流式 AI 分析。';
  return `## VXZ Analyst\n查询：${query}\n范围：${domainFocus}\n\n${sections.join('\n\n') || '当前暂无足够缓存数据，但 VXZ Analyst 面板已可用。'}\n\n_${note}_`;
}

function sseTextResponse(events: Array<Record<string, unknown>>, text: string): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const e of events) controller.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`));
      const chunks = text.match(/[\s\S]{1,240}/g) ?? [''];
      for (const chunk of chunks) controller.enqueue(enc.encode(`data: ${JSON.stringify({ delta: chunk })}\n\n`));
      controller.enqueue(enc.encode(`data: ${JSON.stringify({ done: true })}\n\n`));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-store',
      'X-Accel-Buffering': 'no',
    },
  });
}

export default async function handler(req: Request): Promise<Response> {
  const corsHeaders = getCorsHeaders(req) as Record<string, string>;

  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...corsHeaders,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-WorldMonitor-Key, X-Api-Key',
      },
    });
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  // VXZ private build: upstream PRO gate removed. Billing can be reintroduced at VXZ layer later.
  const rateLimitResponse = await checkRateLimit(req, corsHeaders);
  if (rateLimitResponse) return rateLimitResponse;

  let body: ChatAnalystRequestBody;
  try {
    body = (await req.json()) as ChatAnalystRequestBody;
  } catch {
    return json({ error: 'Invalid JSON body' }, 400, corsHeaders);
  }

  const rawQuery = typeof body.query === 'string' ? body.query.trim().slice(0, MAX_QUERY_LEN) : '';
  if (!rawQuery) return json({ error: 'query is required' }, 400, corsHeaders);

  const query = sanitizeForPrompt(rawQuery);
  if (!query) return json({ error: 'query is required' }, 400, corsHeaders);

  // Validate domainFocus against the fixed domain set to prevent prompt injection
  const rawDomain = typeof body.domainFocus === 'string' ? body.domainFocus.trim() : '';
  const domainFocus = VALID_DOMAINS.has(rawDomain) ? rawDomain : 'all';

  const geoContext = typeof body.geoContext === 'string'
    ? body.geoContext.trim().toUpperCase().slice(0, MAX_GEO_LEN)
    : undefined;

  const rawHistory = Array.isArray(body.history) ? body.history : [];
  const history: ChatMessage[] = rawHistory
    .filter((m): m is ChatMessage => {
      if (!m || typeof m !== 'object') return false;
      const msg = m as Record<string, unknown>;
      return (msg.role === 'user' || msg.role === 'assistant') && typeof msg.content === 'string';
    })
    .slice(-MAX_HISTORY_MESSAGES)
    .map((m) => {
      const sanitized = sanitizeForPrompt(m.content.slice(0, MAX_MESSAGE_CHARS)) ?? '';
      return { role: m.role, content: sanitized };
    })
    .filter((m) => m.content.length > 0);

  // Build retrieval query with current turn FIRST so its keywords fill the
  // extraction cap before prior-turn terms. This ensures pivot words like
  // "Germany" in "What about Germany?" are never crowded out by a long
  // previous question. Prior turn backfills remaining slots for topic continuity.
  const prevUserTurn = history.filter((m) => m.role === 'user').slice(-1)[0]?.content ?? '';
  const retrievalQuery = prevUserTurn ? `${query} ${prevUserTurn}` : query;

  const context = await assembleAnalystContext(geoContext, domainFocus, retrievalQuery);
  const systemPrompt = buildAnalystSystemPrompt(context, domainFocus);

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history,
    { role: 'user', content: query },
  ];

  const leadingEvents = [
    { meta: { sources: context.activeSources, degraded: context.degraded } },
    ...buildActionEvents(query).map((a) => ({ action: a })),
  ];

  if (!hasConfiguredLlm()) {
    const fallback = buildPrivateAnalystFallback(context, query, domainFocus);
    const resp = sseTextResponse(leadingEvents, fallback);
    const headers = new Headers(resp.headers);
    for (const [k, v] of Object.entries(corsHeaders)) headers.set(k, v);
    return new Response(resp.body, { status: 200, headers });
  }

  const llmStream = callLlmReasoningStream({
    messages,
    maxTokens: 600,
    temperature: 0.35,
    timeoutMs: 25_000,
    signal: req.signal,
  });

  // Always prepend a meta event so the client knows which sources are live
  // and whether context is degraded — before the first token arrives.
  // Optionally follows with an action event for visual/chart queries.
  const stream = prependSseEvents(leadingEvents, llmStream);

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-store',
      'X-Accel-Buffering': 'no',
      ...corsHeaders,
    },
  });
}
