/**
 * RAG Skill：注册 knowledge_search 工具
 */

import type { SkillModule, SkillRegistrationContext, ToolDefinition } from '@chunliangclaw/core';

import { knowledgeSearchTool } from './tools/knowledge-search.js';

export function register(context: SkillRegistrationContext): void {
  context.registerTool(knowledgeSearchTool as ToolDefinition);
}

const skillModule: SkillModule = { register };
export default skillModule;
