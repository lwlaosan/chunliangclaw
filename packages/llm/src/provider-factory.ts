import type { ChunliangclawConfig } from '@chunliangclaw/config';
import { OpenAICompatibleClient } from './openai-compatible-client.js';
import type { LLMProviderClient } from './types.js';

/**
 * 单个 LLM Provider 的配置形态（与全局配置 providers 记录值一致）
 */
export type ProviderConfig = ChunliangclawConfig['providers'][string];

/**
 * 根据配置中的 type 构造对应的 {@link LLMProviderClient}
 *
 * - `openai-compatible`：使用 fetch 访问 `/v1/chat/completions` 与 `/v1/embeddings`（baseUrl 需含 /v1 前缀）
 * - 其他类型：预留扩展，当前抛出明确错误
 */
export function createProvider(config: ProviderConfig): LLMProviderClient {
  switch (config.type) {
    case 'openai-compatible':
      return new OpenAICompatibleClient(config);
    case 'anthropic':
      throw new Error(
        '[@chunliangclaw/llm] anthropic 类型 Provider 尚未实现，请暂时使用 openai-compatible'
      );
    case 'custom':
      throw new Error(
        '[@chunliangclaw/llm] custom 类型 Provider 尚未实现，请注入自定义 LLMProviderClient'
      );
    default:
      throw new Error(`未知 Provider 类型: ${String((config as ProviderConfig).type)}`);
  }
}
