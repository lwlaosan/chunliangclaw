import type { ChunliangclawConfig } from '@chunliangclaw/config';
import type {
  ChatCompletionRequest,
  ChatCompletionResponse,
  ChatMessage,
  EmbeddingRequest,
  EmbeddingResponse,
  LLMProviderClient,
} from './types.js';

/** 与配置中 models.chat 等条目一致 */
type ModelBinding = ChunliangclawConfig['models']['chat'];
type ModelsSection = ChunliangclawConfig['models'];

/** 单次路由尝试：provider 名称 + 模型 id */
type RouteStep = { provider: string; model: string };

/**
 * Chat / Vision 调用时可覆盖的选项（在绑定默认值之上合并）
 */
export type ChatRouteOptions = Partial<
  Pick<ChatCompletionRequest, 'temperature' | 'maxTokens' | 'tools' | 'stream' | 'model'>
>;

/**
 * Embedding 调用可选覆盖
 */
export type EmbedRouteOptions = Partial<Pick<EmbeddingRequest, 'model' | 'dimensions'>>;

/**
 * 按业务场景（聊天 / 多模态 / 向量）选择已注册的 Provider，并支持 fallbacks 降级
 */
export class ModelRouter {
  /**
   * @param providers 名称 -> 已构造好的客户端（通常由 createProvider 批量创建）
   * @param models 全局配置中的 models 段
   */
  constructor(
    private readonly providers: Readonly<Record<string, LLMProviderClient>>,
    private readonly models: ModelsSection
  ) {}

  /**
   * 文本对话：使用 `models.chat` 绑定，失败时按 `fallbacks` 顺序切换
   */
  async chat(
    messages: ChatMessage[],
    options?: ChatRouteOptions
  ): Promise<ChatCompletionResponse> {
    const binding = this.models.chat;
    const chain = this.buildRouteChain(binding, options?.model);
    return this.executeWithFallback(chain, (client, modelId) =>
      client.chatCompletion({
        messages,
        model: modelId,
        temperature: options?.temperature ?? binding.temperature,
        maxTokens: options?.maxTokens ?? binding.maxTokens,
        tools: options?.tools,
        stream: options?.stream ?? binding.stream,
      })
    );
  }

  /**
   * 视觉/多模态对话：使用 `models.vision`（若未配置则抛错）
   */
  async vision(
    messages: ChatMessage[],
    options?: ChatRouteOptions
  ): Promise<ChatCompletionResponse> {
    const binding = this.models.vision;
    if (!binding) {
      throw new Error('配置中未设置 models.vision，无法调用 vision()');
    }
    const chain = this.buildRouteChain(binding, options?.model);
    return this.executeWithFallback(chain, (client, modelId) =>
      client.chatCompletion({
        messages,
        model: modelId,
        temperature: options?.temperature ?? binding.temperature,
        maxTokens: options?.maxTokens ?? binding.maxTokens,
        tools: options?.tools,
        stream: options?.stream ?? binding.stream,
      })
    );
  }

  /**
   * 向量嵌入：使用 `models.embedding`（若未配置则抛错）
   */
  async embed(
    input: string | string[],
    options?: EmbedRouteOptions
  ): Promise<EmbeddingResponse> {
    const binding = this.models.embedding;
    if (!binding) {
      throw new Error('配置中未设置 models.embedding，无法调用 embed()');
    }
    const chain = this.buildRouteChain(binding, options?.model);
    return this.executeWithFallback(chain, (client, modelId) =>
      client.embedding({
        input,
        model: modelId,
        dimensions: options?.dimensions,
      })
    );
  }

  /**
   * 由主绑定 + fallbacks 组成有序链路（主模型可被 options.model 覆盖）
   */
  private buildRouteChain(binding: ModelBinding, modelOverride?: string): RouteStep[] {
    const primary: RouteStep = {
      provider: binding.provider,
      model: modelOverride ?? binding.model,
    };
    const rest =
      binding.fallbacks?.map((fb) => ({
        provider: fb.provider,
        model: fb.model,
      })) ?? [];
    return [primary, ...rest];
  }

  /**
   * 按顺序尝试每一段路由，全部失败则抛出最后一次错误
   */
  private async executeWithFallback<T>(
    chain: RouteStep[],
    run: (client: LLMProviderClient, model: string) => Promise<T>
  ): Promise<T> {
    let lastError: unknown;
    for (const step of chain) {
      const client = this.providers[step.provider];
      if (!client) {
        lastError = new Error(`未找到名为 "${step.provider}" 的 Provider`);
        continue;
      }
      try {
        return await run(client, step.model);
      } catch (e) {
        lastError = e;
      }
    }
    throw lastError ?? new Error('路由链为空或全部失败');
  }
}
