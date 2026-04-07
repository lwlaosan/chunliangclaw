/**
 * 飞书 WebSocket 长连接客户端（OpenClaw 风格）
 *
 * 使用 @larksuiteoapi/node-sdk 的 WSClient 建立 WebSocket 全双工通道，
 * 接收飞书事件（im.message.receive_v1）并通过 Client API 发送回复。
 * 无需公网 IP、无需 ngrok、无需 Webhook 回调地址。
 */

import * as Lark from '@larksuiteoapi/node-sdk';
import type { FeishuConfig } from './feishu-types.js';

/** 消息处理器：接收解析后的消息数据，返回回复文本 */
export type FeishuMessageHandler = (params: {
  chatId: string;
  messageId: string;
  senderId: string;
  senderType: string;
  chatType: string;
  messageType: string;
  textContent: string;
  tenantKey: string;
  rawEvent: unknown;
}) => Promise<string>;

export interface FeishuWSClientOptions {
  config: FeishuConfig;
  /** 业务消息处理回调 */
  onMessage: FeishuMessageHandler;
  /** 日志输出（可选） */
  logger?: {
    info: (msg: string, ...args: unknown[]) => void;
    warn: (msg: string, ...args: unknown[]) => void;
    error: (msg: string, ...args: unknown[]) => void;
    debug: (msg: string, ...args: unknown[]) => void;
  };
}

/**
 * 从飞书消息 content JSON 字符串中提取纯文本
 * 处理 text 类型消息中 @机器人 的 at 标签：`@_user_1` 等
 */
function extractTextContent(content: string, messageType: string): string {
  try {
    const parsed = JSON.parse(content) as Record<string, unknown>;
    if (messageType === 'text' && typeof parsed.text === 'string') {
      // 去除 @机器人 的占位符（格式：@_user_N ）
      return (parsed.text as string).replace(/@_user_\d+\s*/g, '').trim();
    }
    return typeof parsed.text === 'string' ? parsed.text : content;
  } catch {
    return content;
  }
}

/**
 * 飞书 WebSocket 长连接客户端
 *
 * 用法：
 * ```ts
 * const ws = new FeishuWSClient({ config, onMessage: handler });
 * await ws.start();
 * // ... 应用退出时
 * ws.stop();
 * ```
 */
export class FeishuWSClient {
  private client: Lark.Client;
  private wsClient: Lark.WSClient;
  private readonly config: FeishuConfig;
  private readonly onMessage: FeishuMessageHandler;
  private readonly logger: NonNullable<FeishuWSClientOptions['logger']>;
  private running = false;

  /** 已处理的 message_id 集合（防止重复处理），自动过期清理 */
  private readonly processedMessages = new Map<string, number>();
  private readonly DEDUP_TTL_MS = 5 * 60 * 1000; // 5 分钟后过期

  constructor(opts: FeishuWSClientOptions) {
    this.config = opts.config;
    this.onMessage = opts.onMessage;
    this.logger = opts.logger ?? {
      info: console.log,
      warn: console.warn,
      error: console.error,
      debug: () => {},
    };

    const domain = this.config.domain === 'lark' ? Lark.Domain.Lark : Lark.Domain.Feishu;
    const baseConfig = {
      appId: this.config.appId,
      appSecret: this.config.appSecret,
      domain,
    };

    this.client = new Lark.Client(baseConfig);
    this.wsClient = new Lark.WSClient({
      ...baseConfig,
      loggerLevel: Lark.LoggerLevel.info,
    });
  }

  /**
   * 启动 WebSocket 长连接，开始接收飞书事件
   */
  async start(): Promise<void> {
    if (this.running) {
      this.logger.warn('飞书 WebSocket 客户端已在运行中');
      return;
    }

    this.logger.info(
      `飞书 WebSocket 长连接启动中... (appId=${this.config.appId}, domain=${this.config.domain ?? 'feishu'})`,
    );

    const eventDispatcher = new Lark.EventDispatcher({}).register({
      'im.message.receive_v1': async (data: Record<string, unknown>) => {
        try {
          await this.handleImMessage(data);
        } catch (err) {
          this.logger.error('处理飞书消息异常', err);
        }
      },
    });

    await this.wsClient.start({ eventDispatcher });
    this.running = true;
    this.logger.info('飞书 WebSocket 长连接已建立，等待消息...');
  }

  /**
   * 检查 message_id 是否已处理过，同时清理过期条目
   */
  private isDuplicate(messageId: string): boolean {
    const now = Date.now();

    // 定期清理过期记录（每次检查时顺便清理）
    if (this.processedMessages.size > 100) {
      for (const [id, ts] of this.processedMessages) {
        if (now - ts > this.DEDUP_TTL_MS) {
          this.processedMessages.delete(id);
        }
      }
    }

    if (this.processedMessages.has(messageId)) {
      return true;
    }
    this.processedMessages.set(messageId, now);
    return false;
  }

  /**
   * 处理 im.message.receive_v1 事件
   */
  private async handleImMessage(data: Record<string, unknown>): Promise<void> {
    const message = data.message as Record<string, unknown> | undefined;
    const sender = data.sender as Record<string, unknown> | undefined;

    if (!message || !sender) {
      this.logger.warn('收到不完整的 im.message.receive_v1 事件', data);
      return;
    }

    const chatId = message.chat_id as string;
    const messageId = message.message_id as string;
    const chatType = (message.chat_type as string) ?? 'p2p';
    const messageType = (message.message_type as string) ?? 'text';
    const content = (message.content as string) ?? '{}';

    const senderId = sender.sender_id as Record<string, string> | undefined;
    const openId = senderId?.open_id ?? '';
    const senderType = (sender.sender_type as string) ?? 'user';
    const tenantKey = (sender.tenant_key as string) ?? '';

    // ★ 过滤机器人自己发出的消息，避免无限循环
    if (senderType !== 'user') {
      this.logger.debug(`忽略非用户消息 (sender_type=${senderType}, messageId=${messageId})`);
      return;
    }

    // ★ 消息去重：同一个 message_id 只处理一次
    if (this.isDuplicate(messageId)) {
      this.logger.debug(`重复消息，跳过 (messageId=${messageId})`);
      return;
    }

    // 群聊中检查是否需要 @机器人
    if (chatType === 'group' && this.config.requireMention !== false) {
      const mentions = message.mentions as Array<Record<string, unknown>> | undefined;
      const mentioned = mentions?.some(
        (m) => m.id?.toString() === this.config.appId || m.key === '@_user_1',
      );
      if (!mentioned) {
        this.logger.debug(`群聊消息未 @机器人，忽略 (chatId=${chatId})`);
        return;
      }
    }

    // 群聊白名单检查
    if (
      chatType === 'group' &&
      this.config.groupPolicy === 'allowlist' &&
      this.config.allowedGroups?.length
    ) {
      if (!this.config.allowedGroups.includes(chatId)) {
        this.logger.debug(`群聊不在白名单内，忽略 (chatId=${chatId})`);
        return;
      }
    }

    const textContent = extractTextContent(content, messageType);

    this.logger.info(
      `收到飞书消息: chatType=${chatType}, sender=${openId}, text="${textContent.slice(0, 50)}..."`,
    );

    // ★ 异步处理：立即返回让 SDK 确认事件，后台执行 LLM + 回复
    this.processAndReply(chatId, messageId, openId, senderType, chatType, messageType, textContent, tenantKey, data)
      .catch((err) => this.logger.error(`消息处理失败 (messageId=${messageId})`, err));
  }

  /**
   * 异步处理消息并回复（不阻塞事件确认）
   */
  private async processAndReply(
    chatId: string,
    messageId: string,
    senderId: string,
    senderType: string,
    chatType: string,
    messageType: string,
    textContent: string,
    tenantKey: string,
    rawEvent: unknown,
  ): Promise<void> {
    const replyText = await this.onMessage({
      chatId,
      messageId,
      senderId,
      senderType,
      chatType,
      messageType,
      textContent,
      tenantKey,
      rawEvent,
    });

    await this.sendReply(chatId, replyText);
  }

  /**
   * 通过官方 SDK 发送文本消息到指定会话
   */
  async sendReply(chatId: string, text: string): Promise<void> {
    try {
      await this.client.im.v1.message.create({
        params: { receive_id_type: 'chat_id' },
        data: {
          receive_id: chatId,
          msg_type: 'text',
          content: JSON.stringify({ text }),
        },
      });
      this.logger.debug(`飞书消息回复成功 (chatId=${chatId})`);
    } catch (err) {
      this.logger.error(`飞书消息回复失败 (chatId=${chatId})`, err);
      throw err;
    }
  }

  /**
   * 通过官方 SDK 发送卡片/富文本消息
   */
  async sendInteractiveReply(chatId: string, card: Record<string, unknown>): Promise<void> {
    try {
      await this.client.im.v1.message.create({
        params: { receive_id_type: 'chat_id' },
        data: {
          receive_id: chatId,
          msg_type: 'interactive',
          content: JSON.stringify(card),
        },
      });
    } catch (err) {
      this.logger.error(`飞书卡片消息发送失败 (chatId=${chatId})`, err);
      throw err;
    }
  }

  /** 当前是否正在运行 */
  get isRunning(): boolean {
    return this.running;
  }

  /**
   * 停止 WebSocket 连接（graceful shutdown）
   */
  stop(): void {
    this.running = false;
    this.logger.info('飞书 WebSocket 长连接已关闭');
  }
}
