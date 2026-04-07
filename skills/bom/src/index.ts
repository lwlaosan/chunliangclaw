/**
 * BOM Skill：注册 parse_bom / compute_usage / save_bom 三个工具
 */

import type { SkillModule, SkillRegistrationContext, ToolDefinition } from '@chunliangclaw/core';

import { computeUsageTool } from './tools/compute-usage.js';
import { parseBomTool } from './tools/parse-bom.js';
import { saveBomTool } from './tools/save-bom.js';

/**
 * 向运行时注册本 Skill 的全部工具
 * 注：registerTool 形参为 ToolDefinition（unknown 入参），此处做断言以兼容具体 Zod 入参类型
 */
export function register(context: SkillRegistrationContext): void {
  context.registerTool(parseBomTool as ToolDefinition);
  context.registerTool(computeUsageTool as ToolDefinition);
  context.registerTool(saveBomTool as ToolDefinition);
}

const skillModule: SkillModule = { register };
export default skillModule;
