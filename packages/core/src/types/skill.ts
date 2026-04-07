import type { ToolDefinition } from './tool.js';
import type { Logger } from './tool.js';

/**
 * Skill 清单（skill.json 对应结构）
 */
export interface SkillManifest {
  /** Skill 唯一标识 */
  id: string;
  /** Skill 名称 */
  name: string;
  /** Skill 描述 */
  description: string;
  /** 版本号 */
  version: string;
  /** 依赖的其他 Skill ID */
  dependencies?: string[];
  /** 是否默认启用 */
  defaultEnabled?: boolean;
  /** 触发意图关键词（辅助路由） */
  triggerKeywords?: string[];
}

/**
 * Skill 注册上下文
 * Skill 的 register() 函数接收此上下文以注册工具
 */
export interface SkillRegistrationContext {
  /** 注册工具 */
  registerTool: (tool: ToolDefinition) => void;
  /** 日志记录器 */
  logger: Logger;
  /** 数据库连接（如需要） */
  db?: unknown;
  /** 全局配置 */
  config?: unknown;
}

/**
 * Skill 模块导出接口
 * 每个 Skill 的 index.ts 需默认导出此接口
 */
export interface SkillModule {
  /** 注册函数，网关启动时调用 */
  register: (context: SkillRegistrationContext) => void | Promise<void>;
}

/**
 * 已加载的 Skill 运行时信息
 */
export interface LoadedSkill {
  manifest: SkillManifest;
  /** Skill 目录路径 */
  path: string;
  /** 该 Skill 注册的工具列表 */
  tools: ToolDefinition[];
  /** SKILL.md 中的摘要（注入系统提示用） */
  summary: string;
}
