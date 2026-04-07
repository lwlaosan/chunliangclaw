/**
 * knowledge_search：委托 KnowledgeService.search；未注入时使用 NoopKnowledgeService（M1 恒为空）
 */

import type { KnowledgeSearchResult, ToolDefinition } from '@chunliangclaw/core';
import type { KnowledgeService } from '@chunliangclaw/rag';
import { NoopKnowledgeService } from '@chunliangclaw/rag';
import { z } from 'zod';

/** 网关注入知识库服务时使用的 services 键名 */
const KNOWLEDGE_SERVICE_KEY = 'knowledgeService';

const inputSchema = z.object({
  query: z.string().min(1, 'query 不能为空'),
  topK: z.number().int().positive().optional(),
});

type KnowledgeSearchInput = z.infer<typeof inputSchema>;

/**
 * 解析 KnowledgeService：优先上下文注入，否则使用 M1 空实现
 */
function resolveKnowledgeService(context: {
  services?: Record<string, unknown>;
}): KnowledgeService {
  const raw = context.services?.[KNOWLEDGE_SERVICE_KEY];
  if (raw && typeof (raw as KnowledgeService).search === 'function') {
    return raw as KnowledgeService;
  }
  return new NoopKnowledgeService();
}

export const knowledgeSearchTool: ToolDefinition<
  KnowledgeSearchInput,
  KnowledgeSearchResult[]
> = {
  id: 'knowledge_search',
  name: '知识库搜索',
  description: '搜索企业知识库获取相关文档信息',
  inputSchema,
  requiredPermissions: ['kb:read'],
  async execute(input, context) {
    const svc = resolveKnowledgeService(context);
    context.logger.debug('knowledge_search: 执行检索', {
      queryPreview: input.query.slice(0, 120),
      topK: input.topK,
    });
    return svc.search(
      {
        query: input.query,
        topK: input.topK,
      },
      context.principal,
    );
  },
};
