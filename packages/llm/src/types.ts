/**
 * LLM 调用相关的请求/响应类型与 Provider 客户端接口
 * （与 OpenAI 兼容 API 的字段习惯对齐，便于映射）
 */

/** 单条对话消息的角色 */
export type ChatRole = 'system' | 'user' | 'assistant' | 'tool';

/**
 * Assistant 消息中的工具调用片段（与 OpenAI tool_calls 项对应）
 */
export interface ChatToolCall {
  id: string;
  name: string;
  /** 通常为 JSON 字符串，与上游 API 约定一致 */
  arguments: string;
}

/**
 * 对话消息：支持纯文本与工具调用往返
 */
export interface ChatMessage {
  role: ChatRole;
  content: string;
  /** 部分厂商在多用户/函数场景下使用 */
  name?: string;
  /** role=tool 时用于关联 assistant 的 tool_call id */
  toolCallId?: string;
  /** role=assistant 且模型发起工具调用时携带 */
  toolCalls?: ChatToolCall[];
}

/** OpenAI Chat Completions 的 tools 定义（function calling） */
export interface OpenAIFunctionTool {
  type: 'function';
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

/** Token 用量统计 */
export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

/**
 * Chat Completions 请求（非流式场景下由 Provider 序列化为 HTTP 体）
 */
export interface ChatCompletionRequest {
  messages: ChatMessage[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
  tools?: OpenAIFunctionTool[];
  stream?: boolean;
}

/**
 * Chat Completions 响应（统一抽象，便于多厂商适配）
 */
export interface ChatCompletionResponse {
  content: string;
  toolCalls?: ChatToolCall[];
  usage: TokenUsage;
  model: string;
  finishReason: string;
}

/**
 * Embeddings 请求
 */
export interface EmbeddingRequest {
  input: string | string[];
  model?: string;
  dimensions?: number;
}

/**
 * Embeddings 响应
 */
export interface EmbeddingResponse {
  embeddings: number[][];
  model: string;
  usage: TokenUsage;
}

/**
 * 单个 LLM 接入点的统一客户端接口
 */
export interface LLMProviderClient {
  chatCompletion(req: ChatCompletionRequest): Promise<ChatCompletionResponse>;
  embedding(req: EmbeddingRequest): Promise<EmbeddingResponse>;
}
