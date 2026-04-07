import { ChannelType } from './channel.js';
import { Principal } from './principal.js';

/**
 * 统一消息格式
 * 所有渠道消息经适配器转换后进入此结构，下游 Agent/工具使用此格式
 */
export interface UnifiedMessage {
  /** 内部消息 ID（UUID） */
  id: string;
  /** 来源渠道 */
  channel: ChannelType;
  /** 平台侧消息 ID（用于幂等去重） */
  platformMessageId: string;
  /** 已解析的身份主体 */
  principal: Principal;
  /** 会话标识（用户/群 + 渠道维度） */
  sessionId: string;
  /** 消息类型 */
  type: 'text' | 'image' | 'file' | 'interactive';
  /** 文本内容 */
  text?: string;
  /** 附件列表（已下载到临时存储） */
  attachments?: MessageAttachment[];
  /** 消息时间戳 */
  timestamp: number;
  /** 元数据（可扩展） */
  metadata?: Record<string, unknown>;
}

/**
 * 消息附件
 */
export interface MessageAttachment {
  /** 附件类型 */
  type: 'image' | 'file';
  /** 本地临时文件路径 */
  localPath: string;
  /** 原始文件名 */
  fileName?: string;
  /** MIME 类型 */
  mimeType?: string;
  /** 文件大小（字节） */
  size?: number;
}
