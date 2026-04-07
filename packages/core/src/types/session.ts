import type { ChannelType } from './channel.js';
import type { Principal } from './principal.js';

/**
 * 会话状态
 * 按「用户/群 + 渠道」隔离对话上下文
 */
export interface Session {
  /** 会话唯一 ID（channelType:chatId:externalUserId 组合） */
  id: string;
  /** 渠道类型 */
  channel: ChannelType;
  /** 聊天 ID（群或单聊） */
  chatId: string;
  /** 发起者身份 */
  principal: Principal;
  /** 对话历史（用于上下文传递给 LLM） */
  history: ConversationTurn[];
  /** 当前激活的 Skill ID 列表 */
  activeSkills: string[];
  /** 会话级别的临时状态 */
  state: Record<string, unknown>;
  /** 创建时间 */
  createdAt: number;
  /** 最后活跃时间 */
  lastActiveAt: number;
  /** 会话过期时间（TTL） */
  expiresAt: number;
}

/**
 * 对话轮次
 */
export interface ConversationTurn {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  /** 工具调用信息（如有） */
  toolCalls?: ToolCallRecord[];
  timestamp: number;
}

/**
 * 工具调用记录
 */
export interface ToolCallRecord {
  id: string;
  toolId: string;
  input: unknown;
  output: unknown;
  durationMs: number;
}
