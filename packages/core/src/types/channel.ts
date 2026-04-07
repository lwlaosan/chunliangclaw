/**
 * 渠道类型枚举
 * 当前支持飞书和企业微信，后续可扩展
 */
export enum ChannelType {
  FEISHU = 'feishu',
  WECOM = 'wecom',
}

/**
 * 渠道适配器接口
 * 每个渠道需实现：验签、消息解析、回复发送
 */
export interface ChannelAdapter {
  readonly channelType: ChannelType;

  /** 验证请求签名 */
  verifySignature(headers: Record<string, string>, body: string): boolean;

  /** 将平台原始消息转为统一消息 */
  parseMessage(rawBody: unknown): Promise<ParsedIncomingMessage>;

  /** 将回复发送回平台 */
  sendReply(reply: ChannelReply): Promise<void>;

  /** 下载媒体文件（图片等），返回本地临时路径 */
  downloadMedia(mediaKey: string): Promise<string>;
}

/**
 * 渠道层解析后的入站消息（尚未标准化为 UnifiedMessage）
 */
export interface ParsedIncomingMessage {
  channelType: ChannelType;
  /** 平台侧消息唯一 ID（用于幂等去重） */
  platformMessageId: string;
  /** 发送者在平台上的 ID（飞书 open_id / 企微 UserId） */
  senderExternalId: string;
  /** 发送者所属部门 ID 列表（如渠道可获取） */
  senderDepartmentIds?: string[];
  /** 租户/企业标识 */
  tenantId?: string;
  /** 消息类型 */
  messageType: 'text' | 'image' | 'file' | 'interactive' | 'unknown';
  /** 文本内容 */
  textContent?: string;
  /** 媒体标识（图片 key 等） */
  mediaKeys?: string[];
  /** 会话标识（群聊 chat_id 或单聊标识） */
  chatId: string;
  /** 是否群聊 */
  isGroupChat: boolean;
  /** 原始请求体，供特殊处理 */
  rawBody: unknown;
}

/**
 * 回复消息结构
 */
export interface ChannelReply {
  channelType: ChannelType;
  chatId: string;
  /** 如需回复特定消息 */
  replyToMessageId?: string;
  /** 文本回复 */
  text?: string;
  /** 富文本/卡片（平台特定格式） */
  richContent?: unknown;
}
