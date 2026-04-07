import type { ChunliangclawConfig } from '@chunliangclaw/config';
import type {
  ChatCompletionRequest,
  ChatCompletionResponse,
  ChatMessage,
  ChatToolCall,
  EmbeddingRequest,
  EmbeddingResponse,
  LLMProviderClient,
  TokenUsage,
} from './types.js';

/** 从完整配置中取出单个 provider 条目的类型 */
type ProviderConfig = ChunliangclawConfig['providers'][string];

/**
 * 判断 HTTP 状态是否适合重试（限流、网关错误）
 */
function isRetriableStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

/** 短暂退避，避免惊群 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 将内部 ChatMessage 转为 OpenAI Chat Completions 的 message JSON
 */
function toOpenAIMessage(msg: ChatMessage): Record<string, unknown> {
  const row: Record<string, unknown> = {
    role: msg.role,
    content: msg.content,
  };
  if (msg.name) row['name'] = msg.name;
  if (msg.role === 'tool' && msg.toolCallId) {
    row['tool_call_id'] = msg.toolCallId;
  }
  if (msg.toolCalls?.length) {
    row['tool_calls'] = msg.toolCalls.map((tc) => ({
      id: tc.id,
      type: 'function',
      function: {
        name: tc.name,
        arguments: tc.arguments,
      },
    }));
  }
  return row;
}

/**
 * 解析 OpenAI 兼容响应中的 tool_calls
 */
function parseToolCalls(raw: unknown): ChatToolCall[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: ChatToolCall[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const o = item as Record<string, unknown>;
    const id = typeof o['id'] === 'string' ? o['id'] : '';
    const fn = o['function'];
    if (typeof fn !== 'object' || fn === null) continue;
    const f = fn as Record<string, unknown>;
    const name = typeof f['name'] === 'string' ? f['name'] : '';
    const args = f['arguments'];
    const argumentsStr = typeof args === 'string' ? args : JSON.stringify(args ?? {});
    if (id && name) out.push({ id, name, arguments: argumentsStr });
  }
  return out.length ? out : undefined;
}

function mapUsage(u: Record<string, unknown> | undefined): TokenUsage {
  if (!u) {
    return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  }
  const prompt = Number(u['prompt_tokens'] ?? 0);
  const completion = Number(u['completion_tokens'] ?? 0);
  const total = Number(u['total_tokens'] ?? prompt + completion);
  return {
    promptTokens: Number.isFinite(prompt) ? prompt : 0,
    completionTokens: Number.isFinite(completion) ? completion : 0,
    totalTokens: Number.isFinite(total) ? total : 0,
  };
}

/**
 * 规范化 baseUrl：去掉末尾斜杠，便于拼接 /chat/completions
 */
function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

/**
 * OpenAI 兼容 API 客户端（fetch + 超时 + 重试）
 *
 * 说明：`ProviderConfig.httpProxy` 需由运行环境或后续代理层处理，此处不内置 undici 代理。
 */
export class OpenAICompatibleClient implements LLMProviderClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly defaultHeaders: Record<string, string>;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;

  constructor(config: ProviderConfig) {
    this.baseUrl = normalizeBaseUrl(config.baseUrl);
    this.apiKey = config.apiKey;
    this.timeoutMs = config.timeoutMs;
    this.maxRetries = config.maxRetries;
    this.defaultHeaders = { ...(config.defaultHeaders ?? {}) };
  }

  /**
   * 构造请求头：Bearer + 可选 OpenAI-Organization
   */
  private buildHeaders(extra?: Record<string, string>): Headers {
    const h = new Headers({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.apiKey}`,
      ...this.defaultHeaders,
      ...extra,
    });
    return h;
  }

  /**
   * 带超时与重试的 POST JSON
   */
  private async postJson<T>(path: string, body: unknown): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    let lastError: unknown;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: this.buildHeaders(),
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          const err = new Error(
            `OpenAI 兼容 API 错误 ${res.status}: ${text.slice(0, 500)}`
          );
          if (isRetriableStatus(res.status) && attempt < this.maxRetries) {
            lastError = err;
            await sleep(200 * Math.pow(2, attempt));
            continue;
          }
          throw err;
        }

        return (await res.json()) as T;
      } catch (e) {
        clearTimeout(timer);
        const retriable =
          e instanceof Error &&
          (e.name === 'AbortError' ||
            e.message.includes('fetch failed') ||
            e.message.includes('ECONNRESET'));
        if (retriable && attempt < this.maxRetries) {
          lastError = e;
          await sleep(200 * Math.pow(2, attempt));
          continue;
        }
        throw e;
      }
    }

    throw lastError ?? new Error('请求失败：已超过最大重试次数');
  }

  async chatCompletion(req: ChatCompletionRequest): Promise<ChatCompletionResponse> {
    if (req.stream) {
      throw new Error(
        'OpenAICompatibleClient 当前仅支持非流式 chatCompletion；请将 stream 设为 false 或使用流式专用实现'
      );
    }
    if (!req.model) {
      throw new Error('chatCompletion 缺少 model（应由 ModelRouter 或调用方注入）');
    }

    const body: Record<string, unknown> = {
      model: req.model,
      messages: req.messages.map(toOpenAIMessage),
      stream: false,
    };
    if (req.temperature !== undefined) body['temperature'] = req.temperature;
    if (req.maxTokens !== undefined) body['max_tokens'] = req.maxTokens;
    if (req.tools?.length) body['tools'] = req.tools;

    const json = await this.postJson<Record<string, unknown>>('/chat/completions', body);
    const choices = json['choices'];
    if (!Array.isArray(choices) || choices.length === 0) {
      throw new Error('chat/completions 响应缺少 choices');
    }
    const first = choices[0] as Record<string, unknown>;
    const message = first['message'] as Record<string, unknown> | undefined;
    const content =
      message && typeof message['content'] === 'string' ? message['content'] : '';
    const toolCalls = message ? parseToolCalls(message['tool_calls']) : undefined;
    const finishReason =
      typeof first['finish_reason'] === 'string' ? first['finish_reason'] : 'stop';
    const model = typeof json['model'] === 'string' ? json['model'] : req.model;
    const usage = mapUsage(json['usage'] as Record<string, unknown> | undefined);

    return {
      content,
      toolCalls,
      usage,
      model,
      finishReason,
    };
  }

  async embedding(req: EmbeddingRequest): Promise<EmbeddingResponse> {
    if (!req.model) {
      throw new Error('embedding 缺少 model（应由 ModelRouter 或调用方注入）');
    }

    const body: Record<string, unknown> = {
      model: req.model,
      input: req.input,
    };
    if (req.dimensions !== undefined) body['dimensions'] = req.dimensions;

    const json = await this.postJson<Record<string, unknown>>('/embeddings', body);
    const data = json['data'];
    if (!Array.isArray(data)) {
      throw new Error('embeddings 响应缺少 data 数组');
    }

    const embeddings: number[][] = [];
    for (const row of data) {
      if (typeof row !== 'object' || row === null) continue;
      const emb = (row as Record<string, unknown>)['embedding'];
      if (Array.isArray(emb) && emb.every((x) => typeof x === 'number')) {
        embeddings.push(emb as number[]);
      }
    }

    const model = typeof json['model'] === 'string' ? json['model'] : req.model;
    const u = json['usage'] as Record<string, unknown> | undefined;
    const usage: TokenUsage = {
      promptTokens: Number(u?.['prompt_tokens'] ?? 0),
      completionTokens: 0,
      totalTokens: Number(u?.['total_tokens'] ?? u?.['prompt_tokens'] ?? 0),
    };

    return { embeddings, model, usage };
  }
}
