import { z } from 'zod';

/**
 * LLM Provider 配置
 */
const providerSchema = z.object({
  type: z.enum(['openai-compatible', 'anthropic', 'custom']).default('openai-compatible'),
  baseUrl: z.string().url(),
  apiKey: z.string().min(1, 'API Key 不能为空（可使用 ${ENV_VAR} 引用环境变量）'),
  defaultHeaders: z.record(z.string()).optional(),
  organization: z.string().optional(),
  timeoutMs: z.number().positive().default(30000),
  maxRetries: z.number().int().min(0).default(2),
  httpProxy: z.string().optional(),
});

/**
 * 模型绑定配置（按用途指定 provider + model）
 */
const modelBindingSchema = z.object({
  provider: z.string().min(1, '必须指定 provider 名称'),
  model: z.string().min(1, '必须指定 model 标识'),
  /** 降级链路 */
  fallbacks: z
    .array(
      z.object({
        provider: z.string(),
        model: z.string(),
      })
    )
    .optional(),
  /** 是否开启流式输出 */
  stream: z.boolean().default(false),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().positive().optional(),
});

/**
 * 飞书渠道配置（OpenClaw 风格：默认 WebSocket 长连接，无需公网 IP）
 */
const feishuChannelSchema = z.object({
  enabled: z.boolean().default(false),
  appId: z.string().min(1),
  appSecret: z.string().min(1),
  /** websocket = 长连接（推荐，无需公网），webhook = 传统回调 */
  connectionMode: z.enum(['websocket', 'webhook']).default('websocket'),
  /** feishu = 国内版（默认），lark = 国际版 */
  domain: z.enum(['feishu', 'lark']).default('feishu'),
  /** 私聊策略：open = 所有人可用，pairing = 需配对码授权 */
  dmPolicy: z.enum(['open', 'pairing']).default('open'),
  /** 群聊策略：open = 所有群，allowlist = 仅白名单群 */
  groupPolicy: z.enum(['open', 'allowlist']).default('open'),
  /** 群聊白名单（groupPolicy=allowlist 时生效），填写群 chat_id */
  allowedGroups: z.array(z.string()).default([]),
  /** 群聊中是否需要 @机器人 才响应 */
  requireMention: z.boolean().default(true),
  /** Webhook 模式下的 Verification Token（WebSocket 模式不需要） */
  verificationToken: z.string().optional(),
  /** Webhook 模式下的 Encrypt Key（WebSocket 模式不需要） */
  encryptKey: z.string().optional(),
});

/**
 * 企业微信渠道配置
 */
const wecomChannelSchema = z.object({
  enabled: z.boolean().default(false),
  corpId: z.string().min(1),
  appSecret: z.string().min(1),
  token: z.string().min(1),
  encodingAesKey: z.string().min(1),
  agentId: z.number().int().positive(),
});

/**
 * 数据库配置
 */
const databaseSchema = z.object({
  url: z.string().min(1, '数据库连接字符串不能为空'),
  maxConnections: z.number().int().positive().default(10),
  /** 是否启用 pgvector 扩展 */
  enablePgvector: z.boolean().default(true),
});

/**
 * Redis 配置
 */
const redisSchema = z.object({
  url: z.string().default('redis://localhost:6379'),
  /** key 前缀 */
  keyPrefix: z.string().default('cclaw:'),
});

/**
 * RBAC 配置
 */
const rbacRoleSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** 绑定到该角色的飞书/企微部门 ID */
  departmentIds: z.array(z.string()).default([]),
  allowedSkills: z.array(z.string()).default([]),
  permissions: z.array(z.string()).default([]),
});

const rbacSchema = z.object({
  roles: z.array(rbacRoleSchema).min(1, '至少需要配置一个角色'),
  /** 默认角色（未匹配到部门映射时使用） */
  defaultRoleId: z.string().optional(),
});

/**
 * Skill 目录配置
 */
const skillsSchema = z.object({
  directories: z.array(z.string()).default(['./skills']),
});

/**
 * 知识库配置
 */
const knowledgeBaseSchema = z.object({
  /** 是否启用文件监听热加载 */
  watch: z.boolean().default(false),
  /** 知识库文件根目录 */
  roots: z.array(z.string()).default([]),
  /** 默认 topK */
  defaultTopK: z.number().int().positive().default(5),
});

/**
 * 网关配置
 */
const gatewaySchema = z.object({
  port: z.number().int().positive().default(3000),
  host: z.string().default('0.0.0.0'),
  /** 会话 TTL（秒） */
  sessionTtlSeconds: z.number().int().positive().default(1800),
  /** 限流：每用户每分钟最大请求数 */
  rateLimitPerMinute: z.number().int().positive().default(30),
});

/**
 * chunliangclaw 完整配置 Schema
 */
export const configSchema = z.object({
  /** LLM 提供商列表 */
  providers: z.record(providerSchema),
  /** 模型按用途绑定 */
  models: z.object({
    chat: modelBindingSchema,
    vision: modelBindingSchema.optional(),
    embedding: modelBindingSchema.optional(),
  }),
  /** 渠道配置 */
  channels: z.object({
    feishu: feishuChannelSchema.optional(),
    wecom: wecomChannelSchema.optional(),
  }),
  /** 数据库 */
  database: databaseSchema,
  /** Redis */
  redis: redisSchema.optional(),
  /** RBAC */
  rbac: rbacSchema,
  /** Skill 目录 */
  skills: skillsSchema.optional(),
  /** 知识库 */
  knowledgeBase: knowledgeBaseSchema.optional(),
  /** 网关 */
  gateway: gatewaySchema.optional(),
  /** 日志级别 */
  logLevel: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

export type ChunliangclawConfig = z.infer<typeof configSchema>;
