/**
 * 飞书渠道适配器：实现 core 的 ChannelAdapter，对接事件回调与 Open API
 */

import { createHash, timingSafeEqual, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  ChannelType,
  type ChannelAdapter,
  type ChannelReply,
  type ParsedIncomingMessage,
} from '@chunliangclaw/core';
import type {
  FeishuConfig,
  FeishuEventCallbackV2,
  FeishuMessageEvent,
  FeishuTenantTokenResponse,
  FeishuTokenCacheEntry,
} from './feishu-types.js';

// ---------------------------------------------------------------------------
// 错误类型
// ---------------------------------------------------------------------------

/**
 * 当请求体为飞书「配置请求网址」的 url_verification 时抛出，
 * 网关应捕获后返回 JSON：{ challenge: this.challenge }
 */
export class FeishuUrlVerificationError extends Error {
  constructor(public readonly challenge: string) {
    super('Feishu URL verification challenge');
    this.name = 'FeishuUrlVerificationError';
  }
}

/** 从 headers 中按不区分大小写读取头 */
function getHeader(headers: Record<string, string>, name: string): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** 常量时间比较十六进制字符串，避免时序攻击 */
function timingSafeEqualHex(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a, 'hex');
    const bb = Buffer.from(b, 'hex');
    if (ba.length !== bb.length) return false;
    return timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

/**
 * 计算飞书事件签名（官方算法）
 *
 * 说明：飞书开放平台文档要求对
 * `utf8(timestamp + nonce + encrypt_key)` 与「原始请求 body 字节」拼接后做 **SHA256**，
 * 得到小写十六进制字符串，与 `X-Lark-Signature` 比较。
 * 这与常见的 HMAC-SHA256（crypto.createHmac）不同；若误用 HMAC 将无法通过验签。
 */
function feishuEventSignature(encryptKey: string, timestamp: string, nonce: string, rawBody: string): string {
  const prefix = Buffer.from(`${timestamp}${nonce}${encryptKey}`, 'utf8');
  const bodyBuf = Buffer.from(rawBody, 'utf8');
  return createHash('sha256').update(Buffer.concat([prefix, bodyBuf])).digest('hex');
}

/** 解析消息 content 字段（JSON 字符串） */
function parseMessageContent(contentStr: string): {
  text?: string;
  imageKeys: string[];
  fileKeys: string[];
} {
  const imageKeys: string[] = [];
  const fileKeys: string[] = [];
  let text: string | undefined;
  try {
    const raw = JSON.parse(contentStr) as Record<string, unknown>;
    if (typeof raw.text === 'string') {
      text = raw.text;
    }
    if (typeof raw.image_key === 'string') {
      imageKeys.push(raw.image_key);
    }
    if (typeof raw.file_key === 'string') {
      fileKeys.push(raw.file_key);
    }
  } catch {
    // 非 JSON 或结构异常时忽略
  }
  return { text, imageKeys, fileKeys };
}

/** 将飞书 message_type 映射为 ParsedIncomingMessage.messageType */
function mapFeishuMessageType(feishuType: string): ParsedIncomingMessage['messageType'] {
  switch (feishuType) {
    case 'text':
      return 'text';
    case 'image':
      return 'image';
    case 'file':
      return 'file';
    case 'post':
    case 'interactive':
      return 'interactive';
    default:
      return 'unknown';
  }
}

export class FeishuChannelAdapter implements ChannelAdapter {
  readonly channelType = ChannelType.FEISHU;

  /** tenant_access_token 缓存 */
  private tokenCache: FeishuTokenCacheEntry | null = null;

  constructor(private readonly config: FeishuConfig) {}

  /**
   * 处理飞书 URL 验证回调，返回 challenge 字符串；非此类请求返回 null
   * @internal 供 parseMessage 与网关逻辑使用
   */
  private handleChallenge(raw: unknown): string | null {
    if (!isRecord(raw)) return null;
    if (raw.type !== 'url_verification') return null;
    if (typeof raw.challenge !== 'string') return null;
    return raw.challenge;
  }

  /**
   * 验证请求是否来自飞书
   * - url_verification：若配置了 verificationToken，则校验 body 内 token 一致
   * - 普通事件：使用 Encrypt Key 与原始 body 按官方算法做 SHA256 签名校验
   */
  verifySignature(headers: Record<string, string>, body: string): boolean {
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      parsed = null;
    }

    if (isRecord(parsed) && parsed.type === 'url_verification') {
      if (this.config.verificationToken !== undefined) {
        return parsed.token === this.config.verificationToken;
      }
      // 未配置 token 时无法校验来源，仅建议用于本地联调
      return true;
    }

    const encryptKey = this.config.encryptKey;
    if (!encryptKey) {
      return false;
    }

    const timestamp = getHeader(headers, 'X-Lark-Request-Timestamp');
    const nonce = getHeader(headers, 'X-Lark-Request-Nonce');
    const signature = getHeader(headers, 'X-Lark-Signature');
    if (!timestamp || !nonce || !signature) {
      return false;
    }

    const expected = feishuEventSignature(encryptKey, timestamp, nonce, body);
    return timingSafeEqualHex(expected, signature.toLowerCase());
  }

  /**
   * 解析飞书事件 JSON
   * - 若为 url_verification，抛出 FeishuUrlVerificationError，由网关返回 challenge
   * - 若为 im.message.receive_v1（schema 2.0），提取统一 ParsedIncomingMessage
   */
  async parseMessage(rawBody: unknown): Promise<ParsedIncomingMessage> {
    const obj =
      typeof rawBody === 'string'
        ? (JSON.parse(rawBody) as unknown)
        : rawBody;

    const challenge = this.handleChallenge(obj);
    if (challenge !== null) {
      throw new FeishuUrlVerificationError(challenge);
    }

    if (!isRecord(obj)) {
      throw new Error('Feishu parseMessage: 请求体不是对象');
    }

    // 事件 2.0
    const header = obj.header as FeishuEventCallbackV2['header'] | undefined;
    const event = obj.event as FeishuMessageEvent | undefined;
    const eventType = header && typeof header.event_type === 'string' ? header.event_type : undefined;

    if (eventType === 'im.message.receive_v1' && event && isRecord(event.message) && isRecord(event.sender)) {
      return this.parseImMessageReceiveV1(
        obj as unknown as FeishuEventCallbackV2,
        event as unknown as FeishuMessageEvent,
      );
    }

    throw new Error(`Feishu parseMessage: 未支持的事件类型 ${eventType ?? '(无 header.event_type)'}`);
  }

  /** 解析 im.message.receive_v1 */
  private parseImMessageReceiveV1(
    envelope: FeishuEventCallbackV2,
    event: FeishuMessageEvent,
  ): ParsedIncomingMessage {
    const msg = event.message;
    const senderId = event.sender.sender_id;
    const openId =
      senderId && typeof senderId.open_id === 'string' ? senderId.open_id : '';
    const { text, imageKeys, fileKeys } = parseMessageContent(msg.content);
    const mediaKeys = [...imageKeys, ...fileKeys];
    const chatType = msg.chat_type;
    const isGroup = chatType === 'group';

    return {
      channelType: ChannelType.FEISHU,
      platformMessageId: msg.message_id,
      senderExternalId: openId,
      tenantId: typeof envelope.header?.tenant_key === 'string' ? envelope.header.tenant_key : undefined,
      messageType: mapFeishuMessageType(msg.message_type),
      textContent: text,
      mediaKeys: mediaKeys.length > 0 ? mediaKeys : undefined,
      chatId: msg.chat_id,
      isGroupChat: isGroup,
      rawBody: envelope,
    };
  }

  /**
   * 通过 Open API 发送消息（需 tenant_access_token）
   * 文档：POST /open-apis/im/v1/messages
   */
  async sendReply(reply: ChannelReply): Promise<void> {
    if (reply.channelType !== ChannelType.FEISHU) {
      throw new Error('sendReply: channelType 必须为 FEISHU');
    }
    const token = await this.getTenantAccessToken();
    const url = new URL('https://open.feishu.cn/open-apis/im/v1/messages');
    url.searchParams.set('receive_id_type', 'chat_id');

    const msgType = reply.richContent !== undefined ? 'interactive' : 'text';
    const content =
      reply.richContent !== undefined
        ? typeof reply.richContent === 'string'
          ? reply.richContent
          : JSON.stringify(reply.richContent)
        : JSON.stringify({ text: reply.text ?? '' });

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        receive_id: reply.chatId,
        msg_type: msgType,
        content,
      }),
    });

    const json = (await res.json()) as { code: number; msg: string };
    if (!res.ok || json.code !== 0) {
      throw new Error(`Feishu sendReply 失败: HTTP ${res.status} ${json.msg ?? ''}`);
    }
  }

  /**
   * 下载图片或文件资源到本地临时目录，返回绝对路径
   * mediaKey 一般为 image_key 或 file_key（与 parseMessage 填入的 mediaKeys 一致）
   */
  async downloadMedia(mediaKey: string): Promise<string> {
    const token = await this.getTenantAccessToken();
    const auth = { Authorization: `Bearer ${token}` };

    // 图片资源
    let res = await fetch(
      `https://open.feishu.cn/open-apis/im/v1/images/${encodeURIComponent(mediaKey)}`,
      { headers: auth },
    );

    // 非图片或失败时尝试文件接口
    if (!res.ok) {
      res = await fetch(
        `https://open.feishu.cn/open-apis/im/v1/files/${encodeURIComponent(mediaKey)}`,
        { headers: auth },
      );
    }

    if (!res.ok) {
      throw new Error(`Feishu downloadMedia 失败: ${res.status} ${mediaKey}`);
    }

    const buf = Buffer.from(await res.arrayBuffer());
    const ext = pickTempExtension(mediaKey, res.headers.get('content-type'));
    const tmpPath = path.join(os.tmpdir(), `feishu-${randomUUID()}${ext}`);
    await fs.promises.writeFile(tmpPath, buf);
    return tmpPath;
  }

  /**
   * 获取 tenant_access_token（自建应用），带内存缓存，在过期前刷新
   */
  private async getTenantAccessToken(): Promise<string> {
    const now = Date.now();
    if (this.tokenCache && now < this.tokenCache.refreshBefore) {
      return this.tokenCache.token;
    }

    const res = await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        app_id: this.config.appId,
        app_secret: this.config.appSecret,
      }),
    });

    const json = (await res.json()) as FeishuTenantTokenResponse;
    if (!res.ok || json.code !== 0 || !json.tenant_access_token || typeof json.expire !== 'number') {
      throw new Error(`Feishu 获取 tenant_access_token 失败: ${json.msg ?? res.statusText}`);
    }

    const expiresAt = Date.now() + json.expire * 1000;
    // 提前 5 分钟刷新，避免边界时刻 401
    const refreshBefore = expiresAt - 5 * 60 * 1000;
    this.tokenCache = {
      token: json.tenant_access_token,
      refreshBefore,
    };
    return json.tenant_access_token;
  }
}

/** 根据 key 或 Content-Type 猜测临时文件扩展名 */
function pickTempExtension(mediaKey: string, contentType: string | null): string {
  const ct = contentType?.split(';')[0]?.trim().toLowerCase() ?? '';
  if (ct.includes('image/png')) return '.png';
  if (ct.includes('image/jpeg') || ct.includes('image/jpg')) return '.jpg';
  if (ct.includes('image/gif')) return '.gif';
  if (ct.includes('image/webp')) return '.webp';
  if (mediaKey.startsWith('img_')) return '.bin';
  return '.bin';
}
