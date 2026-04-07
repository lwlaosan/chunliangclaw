/**
 * parse_bom：调用 LLM 将自然语言转为 JSON，再经 parseBomFromText 严格校验
 */

import { parseBomFromText } from '@chunliangclaw/bom-domain';
import type { BomLineItem, ToolDefinition, ToolExecutionContext } from '@chunliangclaw/core';
import { buildBomExtractionPrompt } from '@chunliangclaw/prompts';
import type { ModelRouter } from '@chunliangclaw/llm';
import { z } from 'zod';

/** 工具入参：用户原始文本 */
const inputSchema = z.object({
  text: z.string().min(1, 'text 不能为空'),
});

type ParseBomInput = z.infer<typeof inputSchema>;

/** 网关注入 LLM 路由时使用的 services 键名 */
const MODEL_ROUTER_KEY = 'modelRouter';

/**
 * 从 Assistant 回复中尽量取出纯 JSON 串（兼容 ```json 代码块）
 */
function extractJsonPayload(content: string): string {
  const trimmed = content.trim();
  // 模型常在 JSON 前后加说明或 Markdown 围栏，取第一段 ``` 代码块内容
  const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(trimmed);
  if (fence?.[1]) {
    return fence[1].trim();
  }
  return trimmed;
}

/**
 * 从工具执行上下文读取 ModelRouter（由网关在 services 中注入）
 */
function getModelRouter(context: ToolExecutionContext): ModelRouter {
  const raw = context.services?.[MODEL_ROUTER_KEY];
  if (!raw || typeof (raw as ModelRouter).chat !== 'function') {
    throw new Error(
      `parse_bom 需要执行上下文提供 services.${MODEL_ROUTER_KEY}（ModelRouter 实例），请检查网关装配`,
    );
  }
  return raw as ModelRouter;
}

/**
 * 工具定义：解析物料清单
 */
export const parseBomTool: ToolDefinition<ParseBomInput, BomLineItem[]> = {
  id: 'parse_bom',
  name: '解析物料清单',
  description: '从用户输入的文本中提取物料清单结构化数据',
  inputSchema,
  requiredPermissions: ['bom:read'],
  async execute(input, context) {
    const router = getModelRouter(context);
    // 使用 prompts 包内统一模板，约束 JSON 形状与 bom-domain 解析器一致
    const userPrompt = buildBomExtractionPrompt(input.text);
    const res = await router.chat([{ role: 'user', content: userPrompt }], {
      temperature: 0.2,
    });
    const jsonText = extractJsonPayload(res.content);
    context.logger.debug('parse_bom: LLM 原始 JSON 片段', {
      preview: jsonText.slice(0, 500),
    });
    return parseBomFromText(jsonText);
  },
};
