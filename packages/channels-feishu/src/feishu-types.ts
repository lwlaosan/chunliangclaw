/**
 * 飞书开放平台事件与配置相关的 TypeScript 类型定义
 * 文档参考：事件订阅 2.0、im.message.receive_v1 等
 */

// ---------------------------------------------------------------------------
// 适配器配置
// ---------------------------------------------------------------------------

/**
 * 飞书自建应用凭证与事件回调相关配置（OpenClaw 风格）
 *
 * WebSocket 长连接模式下只需 appId + appSecret，无需 encryptKey / verificationToken。
 * Webhook 模式下需额外配置 encryptKey（签名校验）和可选 verificationToken。
 */
export interface FeishuConfig {
  /** 应用 App ID */
  appId: string;
  /** 应用 App Secret（用于换取 tenant_access_token，请妥善保管） */
  appSecret: string;
  /** 连接模式：websocket（长连接，推荐）或 webhook（需公网） */
  connectionMode?: 'websocket' | 'webhook';
  /** feishu（国内版，默认） 或 lark（国际版） */
  domain?: 'feishu' | 'lark';
  /** 私聊策略 */
  dmPolicy?: 'open' | 'pairing';
  /** 群聊策略 */
  groupPolicy?: 'open' | 'allowlist';
  /** 群聊白名单 */
  allowedGroups?: string[];
  /** 群聊中是否需要 @机器人 才响应 */
  requireMention?: boolean;
  /** 事件订阅 Verification Token（Webhook 模式可选） */
  verificationToken?: string;
  /** 事件订阅 Encrypt Key（Webhook 模式签名校验必需） */
  encryptKey?: string;
}

// ---------------------------------------------------------------------------
// OAuth / Token
// ---------------------------------------------------------------------------

/** 自建应用获取 tenant_access_token 的响应体（auth/v3/tenant_access_token/internal） */
export interface FeishuTenantTokenResponse {
  code: number;
  msg: string;
  tenant_access_token?: string;
  /** 有效期（秒），官方通常返回 7200 */
  expire?: number;
}

/** 内存缓存结构：令牌与绝对过期时间戳（毫秒） */
export interface FeishuTokenCacheEntry {
  token: string;
  /** 建议在此时间之前刷新（已预留安全余量） */
  refreshBefore: number;
}

// ---------------------------------------------------------------------------
// URL 验证（配置请求网址时）
// ---------------------------------------------------------------------------

/** 飞书首次配置回调 URL 时的挑战请求体（明文） */
export interface FeishuUrlVerificationPayload {
  type: 'url_verification';
  token?: string;
  challenge: string;
}

// ---------------------------------------------------------------------------
// 事件 2.0 通用结构
// ---------------------------------------------------------------------------

/** 事件 2.0 顶层 envelope（schema 2.0） */
export interface FeishuEventCallbackV2 {
  schema?: '2.0';
  header: FeishuEventHeaderV2;
  /** 业务事件负载，类型随 event_type 变化 */
  event: Record<string, unknown>;
}

/** 事件 2.0 请求头 */
export interface FeishuEventHeaderV2 {
  event_id: string;
  event_type: string;
  token?: string;
  app_id?: string;
  tenant_key?: string;
  /** 创建时间等，不同版本字段可能扩展 */
  create_time?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// 即时消息：接收消息事件 im.message.receive_v1
// ---------------------------------------------------------------------------

/** 飞书消息发送者 ID 结构 */
export interface FeishuSenderId {
  union_id?: string;
  user_id?: string;
  open_id?: string;
}

export interface FeishuMessageSender {
  sender_id?: FeishuSenderId;
  sender_type?: string;
  tenant_key?: string;
  [key: string]: unknown;
}

/** 单条 IM 消息在事件中的形态（与开放平台文档字段对齐，允许扩展字段） */
export interface FeishuImMessage {
  message_id: string;
  root_id?: string;
  parent_id?: string;
  create_time?: string;
  update_time?: string;
  chat_id: string;
  /** 会话类型：群聊 group / 单聊 p2p */
  chat_type?: string;
  message_type: string;
  /** 消息内容，多为 JSON 字符串，需二次解析 */
  content: string;
  mentions?: unknown[];
  [key: string]: unknown;
}

/**
 * im.message.receive_v1 的 event 字段结构
 * 与 FeishuEventCallbackV2.event 对应
 */
export interface FeishuMessageEvent {
  message: FeishuImMessage;
  sender: FeishuMessageSender;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// 消息 content 解析（text / image / file 等）
// ---------------------------------------------------------------------------

/** text 类型消息的 content JSON */
export interface FeishuTextContent {
  text: string;
}

/** image 类型消息的 content JSON */
export interface FeishuImageContent {
  image_key: string;
}

/** file 类型消息的 content JSON */
export interface FeishuFileContent {
  file_key: string;
  file_name?: string;
}

// ---------------------------------------------------------------------------
// Open API：发送消息、通用响应
// ---------------------------------------------------------------------------

/** 发送消息 API 响应（简化字段） */
export interface FeishuSendMessageResponse {
  code: number;
  msg: string;
  data?: {
    message_id?: string;
    [key: string]: unknown;
  };
}

/**
 * 联合类型：飞书回调可能为 URL 验证、2.0 事件或其它扩展形态
 * 业务侧解析时建议先判别 type === 'url_verification' 再按 schema 处理
 */
export type FeishuEventCallback =
  | FeishuUrlVerificationPayload
  | FeishuEventCallbackV2
  | Record<string, unknown>;
