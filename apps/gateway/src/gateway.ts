/**
 * Fastify 网关工厂：注册路由、初始化渠道适配器、Skill、LLM 路由、会话与 Agent
 */

import path from 'node:path';

import { PrincipalResolver, type RbacConfig } from '@chunliangclaw/auth';
import { bomLineItemSchema } from '@chunliangclaw/bom-domain';
import { FeishuChannelAdapter, FeishuWSClient } from '@chunliangclaw/channels-feishu';
import type { ChunliangclawConfig } from '@chunliangclaw/config';
import { ChannelType, type UnifiedMessage } from '@chunliangclaw/core';
import { createProvider, ModelRouter } from '@chunliangclaw/llm';
import { NoopKnowledgeService } from '@chunliangclaw/rag';
import { loadAllSkills, SkillRegistry } from '@chunliangclaw/skills-runtime';
import Fastify, { type FastifyInstance } from 'fastify';
import Redis from 'ioredis';
import pino from 'pino';

import { AgentOrchestrator } from './agent-orchestrator.js';
import { pinoToCoreLogger } from './logger-utils.js';
import { MessageDeduplicator } from './message-dedup.js';
import { SessionManager } from './session-manager.js';
import { registerWebChatRoutes } from './web-chat.js';
import { handleFeishuWebhook } from './webhook-handler.js';

/** 扩展请求类型：保存原始 JSON 字符串供飞书签名校验 */
declare module 'fastify' {
  interface FastifyRequest {
    /** 与请求体字节一致的 UTF-8 字符串（飞书 SHA256 签名使用） */
    rawBody?: string;
  }
}

/**
 * 将全局配置中的 rbac 段规范化为 PrincipalResolver 所需的 RbacConfig（补全 defaultRoleId）
 */
function toRbacConfig(cfg: ChunliangclawConfig['rbac']): RbacConfig {
  const defaultRoleId = cfg.defaultRoleId ?? cfg.roles[0]?.id;
  if (!defaultRoleId) {
    throw new Error('必须在 rbac 中配置 defaultRoleId，或至少提供一个角色作为默认');
  }
  return {
    roles: cfg.roles.map((r) => ({
      id: r.id,
      name: r.name,
      departmentIds: [...r.departmentIds],
      allowedSkills: [...r.allowedSkills],
      permissions: [...r.permissions],
    })),
    defaultRoleId,
  };
}

/**
 * 创建并配置 Fastify 实例（不含 listen，由入口调用）
 *
 * @param config 已校验的全局配置
 */
export async function createGateway(config: ChunliangclawConfig): Promise<FastifyInstance> {
  const log = pino({ level: config.logLevel });

  // Fastify v5：自定义 Pino 实例须用 loggerInstance；logger 仅接受配置对象
  const app = Fastify({
    loggerInstance: log,
    trustProxy: true,
    bodyLimit: 5 * 1024 * 1024, // 5MB，Web 聊天上传文件内容以 JSON 传递
  });

  // 解析 JSON 的同时保留 rawBody，满足飞书事件签名算法对「原始 body 字符串」的要求
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    try {
      req.rawBody = body as string;
      const json = JSON.parse(body as string) as unknown;
      done(null, json);
    } catch (e) {
      done(e as Error, undefined);
    }
  });

  const gatewayCfg = config.gateway ?? {
    port: 3000,
    host: '0.0.0.0',
    sessionTtlSeconds: 1800,
    rateLimitPerMinute: 30,
  };

  /** 可选 Redis：用于 /ready 探针与后续分布式去重/会话 */
  let redis: Redis | undefined;
  if (config.redis?.url) {
    redis = new Redis(config.redis.url, {
      keyPrefix: config.redis.keyPrefix ?? 'cclaw:',
    });
  }

  const deduplicator = new MessageDeduplicator();
  const sessionManager = new SessionManager(gatewayCfg.sessionTtlSeconds);
  const principalResolver = new PrincipalResolver();
  const rbacConfig = toRbacConfig(config.rbac);

  const providers: Record<string, ReturnType<typeof createProvider>> = {};
  for (const [name, pconf] of Object.entries(config.providers)) {
    providers[name] = createProvider(pconf);
  }
  const modelRouter = new ModelRouter(providers, config.models);

  const skillLogger = pinoToCoreLogger(log.child({ module: 'skills' }));
  const noopKnowledge = new NoopKnowledgeService();
  const skillRegistrationConfig = {
    chunliangclaw: config,
    knowledge: noopKnowledge,
    bomLineItemSchema,
  };

  const registry = new SkillRegistry({
    registerTool: () => {
      /* 实际注册在 loadAllSkills 写入的 context 中完成 */
    },
    logger: skillLogger,
    config: skillRegistrationConfig,
  });

  const directories = (config.skills?.directories ?? ['./skills']).map((d) =>
    path.isAbsolute(d) ? d : path.resolve(process.cwd(), d),
  );

  try {
    await loadAllSkills(directories, registry, {
      registerTool: () => {},
      logger: skillLogger,
      config: skillRegistrationConfig,
    });
  } catch (e) {
    log.warn({ err: e }, 'Skill 目录加载失败（例如目录不存在），网关以当前已扫描结果继续启动');
  }

  const orchestrator = new AgentOrchestrator(sessionManager, registry, modelRouter, log);

  /** 飞书适配器/WebSocket 客户端：根据 connectionMode 选择 */
  let feishuAdapter: FeishuChannelAdapter | undefined;
  let feishuWSClient: FeishuWSClient | undefined;
  const feishuCfg = config.channels.feishu;

  if (feishuCfg?.enabled) {
    const connectionMode = feishuCfg.connectionMode ?? 'websocket';

    if (connectionMode === 'websocket') {
      // OpenClaw 风格：WebSocket 长连接模式，无需公网 IP
      feishuWSClient = new FeishuWSClient({
        config: {
          appId: feishuCfg.appId,
          appSecret: feishuCfg.appSecret,
          connectionMode: 'websocket',
          domain: feishuCfg.domain,
          dmPolicy: feishuCfg.dmPolicy,
          groupPolicy: feishuCfg.groupPolicy,
          allowedGroups: feishuCfg.allowedGroups,
          requireMention: feishuCfg.requireMention,
        },
        onMessage: async (params) => {
          const principal = principalResolver.resolve(
            {
              channelType: ChannelType.FEISHU,
              platformMessageId: params.messageId,
              senderExternalId: params.senderId,
              tenantId: params.tenantKey,
              messageType: params.messageType as 'text',
              textContent: params.textContent,
              chatId: params.chatId,
              isGroupChat: params.chatType === 'group',
              rawBody: params.rawEvent,
            },
            rbacConfig,
          );

          const sessionId = SessionManager.makeSessionId(
            ChannelType.FEISHU,
            params.chatId,
            principal,
          );

          const unified: UnifiedMessage = {
            id: `feishu-ws-${params.messageId}`,
            channel: ChannelType.FEISHU,
            platformMessageId: params.messageId,
            principal,
            sessionId,
            type: 'text',
            text: params.textContent,
            timestamp: Date.now(),
            metadata: {
              chatId: params.chatId,
              isGroupChat: params.chatType === 'group',
              rawEnvelope: params.rawEvent,
            },
          };

          return orchestrator.handleMessage(unified);
        },
        logger: {
          info: (msg, ...args) => log.info({ args }, msg),
          warn: (msg, ...args) => log.warn({ args }, msg),
          error: (msg, ...args) => log.error({ args }, msg),
          debug: (msg, ...args) => log.debug({ args }, msg),
        },
      });

      // 启动 WebSocket 长连接
      feishuWSClient
        .start()
        .catch((err) => log.error({ err }, '飞书 WebSocket 长连接启动失败'));
    } else {
      // 传统 Webhook 回调模式
      feishuAdapter = new FeishuChannelAdapter({
        appId: feishuCfg.appId,
        appSecret: feishuCfg.appSecret,
        verificationToken: feishuCfg.verificationToken,
        encryptKey: feishuCfg.encryptKey,
      });
    }
  }

  // Web 聊天页面 + /api/chat 接口（不依赖任何渠道配置）
  registerWebChatRoutes(app as unknown as FastifyInstance, orchestrator, rbacConfig);

  app.post('/webhook/feishu', async (request, reply) => {
    if (!feishuAdapter) {
      await reply.code(503).send({ error: 'feishu channel disabled' });
      return;
    }
    await handleFeishuWebhook(
      request,
      reply,
      feishuAdapter,
      orchestrator,
      principalResolver,
      rbacConfig,
      deduplicator,
      log,
    );
  });

  app.post('/webhook/wecom', async (_request, reply) => {
    await reply.code(501).send({ error: '企业微信 Webhook 尚未实现' });
  });

  app.get('/health', async (_request, reply) => {
    await reply.send({ status: 'ok' });
  });

  app.get('/ready', async (_request, reply) => {
    try {
      if (redis) {
        await redis.ping();
      }
      await reply.send({ status: 'ready' });
    } catch (e) {
      log.error({ err: e }, '就绪检查失败');
      await reply.code(503).send({ status: 'not ready' });
    }
  });

  const sweep = setInterval(() => {
    sessionManager.cleanExpiredSessions();
  }, 60_000);
  sweep.unref?.();

  app.addHook('onClose', async () => {
    clearInterval(sweep);
    deduplicator.dispose();
    feishuWSClient?.stop();
    if (redis) {
      await redis.quit().catch(() => {});
    }
  });

  // pino 作 loggerInstance 时与 FastifyInstance 默认 Logger 泛型不完全一致，双断言满足编译
  return app as unknown as FastifyInstance;
}
