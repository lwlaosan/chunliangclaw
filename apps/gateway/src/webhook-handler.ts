/**
 * 飞书 Webhook：验签 → 幂等 → 解析 → Principal → UnifiedMessage → Agent → 回发消息
 */

import type { FastifyReply, FastifyRequest } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import type { PrincipalResolver, RbacConfig } from '@chunliangclaw/auth';
import {
  FeishuUrlVerificationError,
  type FeishuChannelAdapter,
} from '@chunliangclaw/channels-feishu';
import type { ChannelReply, MessageAttachment, UnifiedMessage } from '@chunliangclaw/core';
import { ChannelType } from '@chunliangclaw/core';
import type { Logger as PinoLogger } from 'pino';

import type { AgentOrchestrator } from './agent-orchestrator.js';
import type { MessageDeduplicator } from './message-dedup.js';
import { SessionManager } from './session-manager.js';

/**
 * 将 Fastify 请求头转为普通对象，便于适配器验签读取
 */
function normalizeHeaders(raw: FastifyRequest['headers']): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    out[key] = Array.isArray(value) ? value.join(',') : value;
  }
  return out;
}

/**
 * 处理飞书事件回调：支持 URL challenge、im.message.receive_v1 文本消息
 *
 * @param request Fastify 请求（需已通过自定义 parser 附带 rawBody 字符串）
 * @param reply Fastify 响应
 * @param adapter 飞书 ChannelAdapter 实例
 * @param orchestrator Agent 编排器
 * @param principalResolver RBAC Principal 解析器
 * @param rbacConfig 与配置 rbac 段一致的结构（含 defaultRoleId）
 * @param deduplicator 消息幂等去重器
 * @param log 网关日志
 */
export async function handleFeishuWebhook(
  request: FastifyRequest,
  reply: FastifyReply,
  adapter: FeishuChannelAdapter,
  orchestrator: AgentOrchestrator,
  principalResolver: PrincipalResolver,
  rbacConfig: RbacConfig,
  deduplicator: MessageDeduplicator,
  log: PinoLogger,
): Promise<void> {
  const rawBody =
    typeof request.rawBody === 'string'
      ? request.rawBody
      : typeof request.body === 'string'
        ? request.body
        : JSON.stringify(request.body ?? {});

  const headers = normalizeHeaders(request.headers);

  if (!adapter.verifySignature(headers, rawBody)) {
    log.warn('飞书 Webhook 验签失败');
    await reply.code(401).send({ error: 'invalid signature' });
    return;
  }

  let parsed;
  try {
    parsed = await adapter.parseMessage(request.body);
  } catch (e) {
    if (e instanceof FeishuUrlVerificationError) {
      log.info('飞书 URL 校验 challenge 响应');
      await reply.code(200).send({ challenge: e.challenge });
      return;
    }
    log.error({ err: e }, '飞书消息解析失败');
    await reply.code(400).send({ error: 'parse error' });
    return;
  }

  if (deduplicator.isDuplicate(parsed.platformMessageId)) {
    log.debug({ messageId: parsed.platformMessageId }, '重复消息，跳过处理');
    await reply.code(200).send({ ok: true, deduped: true });
    return;
  }
  deduplicator.mark(parsed.platformMessageId);

  const principal = principalResolver.resolve(parsed, rbacConfig);
  const sessionId = SessionManager.makeSessionId(ChannelType.FEISHU, parsed.chatId, principal);

  const attachments: MessageAttachment[] = [];
  if (parsed.mediaKeys?.length) {
    for (const key of parsed.mediaKeys) {
      try {
        const localPath = await adapter.downloadMedia(key);
        attachments.push({
          type: parsed.messageType === 'image' ? 'image' : 'file',
          localPath,
          fileName: key,
        });
      } catch (err) {
        log.warn({ err, key }, '飞书媒体下载失败，继续仅文本流程');
      }
    }
  }

  const unified: UnifiedMessage = {
    id: uuidv4(),
    channel: ChannelType.FEISHU,
    platformMessageId: parsed.platformMessageId,
    principal,
    sessionId,
    type: parsed.messageType === 'unknown' ? 'text' : parsed.messageType,
    text: parsed.textContent,
    attachments: attachments.length > 0 ? attachments : undefined,
    timestamp: Date.now(),
    metadata: {
      chatId: parsed.chatId,
      isGroupChat: parsed.isGroupChat,
      rawEnvelope: parsed.rawBody,
    },
  };

  let replyText: string;
  try {
    replyText = await orchestrator.handleMessage(unified);
  } catch (err) {
    log.error({ err, sessionId }, 'Agent 处理失败');
    await reply.code(500).send({ error: 'agent error' });
    return;
  }

  const channelReply: ChannelReply = {
    channelType: ChannelType.FEISHU,
    chatId: parsed.chatId,
    replyToMessageId: parsed.platformMessageId,
    text: replyText,
  };

  try {
    await adapter.sendReply(channelReply);
  } catch (err) {
    log.error({ err, sessionId }, '飞书发送回复失败');
    await reply.code(502).send({ error: 'send reply failed' });
    return;
  }

  await reply.code(200).send({ ok: true });
}
