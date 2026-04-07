import type { ZodSchema } from 'zod';
import type { Principal } from './principal.js';

/**
 * 工具定义
 * Agent 可调用的工具，每个工具声明入参 Schema 和所需权限
 */
export interface ToolDefinition<TInput = unknown, TOutput = unknown> {
  /** 工具唯一 ID */
  id: string;
  /** 工具名称（给 LLM 看） */
  name: string;
  /** 工具描述（给 LLM 看） */
  description: string;
  /** 入参 Zod Schema（用于验证和生成 JSON Schema） */
  inputSchema: ZodSchema<TInput>;
  /** 所需权限列表，执行前校验 Principal */
  requiredPermissions: string[];
  /** 工具执行函数 */
  execute: (input: TInput, context: ToolExecutionContext) => Promise<TOutput>;
}

/**
 * 工具执行上下文
 */
export interface ToolExecutionContext {
  /** 当前会话的身份主体 */
  principal: Principal;
  /** 会话 ID */
  sessionId: string;
  /** 日志记录器 */
  logger: Logger;
  /** 可选的数据库连接 */
  db?: unknown;
  /**
   * 运行时注入的服务（如 modelRouter、bomRepository、knowledgeService），由网关在调用工具前写入
   */
  services?: Record<string, unknown>;
}

/**
 * 简化的日志接口
 */
export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

/**
 * 工具调用结果
 */
export interface ToolCallResult {
  toolId: string;
  success: boolean;
  output?: unknown;
  error?: string;
  /** 执行耗时（ms） */
  durationMs: number;
}
