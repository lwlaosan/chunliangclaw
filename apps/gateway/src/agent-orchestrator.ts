/**
 * Agent 编排：会话 → Skill 工具 → 系统提示 → LLM 多轮（含 tool_calls）→ 写回历史
 */

import { filterToolsByPermission } from '@chunliangclaw/auth';
import { buildSystemPrompt, type ToolSummary } from '@chunliangclaw/prompts';
import type {
  ChatMessage,
  ChatToolCall,
  OpenAIFunctionTool,
} from '@chunliangclaw/llm';
import { ModelRouter } from '@chunliangclaw/llm';
import type {
  ConversationTurn,
  Principal,
  ToolDefinition,
  UnifiedMessage,
} from '@chunliangclaw/core';
import type { SkillRegistry } from '@chunliangclaw/skills-runtime';
import type { Logger as PinoLogger } from 'pino';

import { pinoToCoreLogger } from './logger-utils.js';
import type { SessionManager } from './session-manager.js';

/** LLM 函数调用与工具执行最多往返轮数（防止无限循环） */
const MAX_TOOL_ROUNDS = 5;

/**
 * 将已持久化的会话轮次映射为 LLM ChatMessage（当前仅同步 user/assistant/system；tool 轮次留在当次请求内存中）
 */
function historyToChatMessages(turns: ConversationTurn[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const t of turns) {
    if (t.role === 'user' || t.role === 'assistant' || t.role === 'system') {
      out.push({ role: t.role, content: t.content });
    }
  }
  return out;
}

/**
 * 从 UnifiedMessage 恢复 chatId：优先 metadata（网关写入），否则按 sessionId 约定 feishu:chatId:userId 解析
 */
function resolveChatId(message: UnifiedMessage): string {
  const meta = message.metadata?.chatId;
  if (typeof meta === 'string' && meta.length > 0) {
    return meta;
  }
  const segs = message.sessionId.split(':');
  if (segs.length >= 3) {
    return segs.slice(1, -1).join(':');
  }
  return message.sessionId;
}

/**
 * 判断某 Skill 是否对当前 Principal 可见（与 SkillRegistry 内部规则对齐）
 */
function isSkillVisibleForPrincipal(principal: Principal, skillId: string): boolean {
  if (principal.roles.length === 0) return false;
  const unrestricted = principal.roles.some((r) => r.allowedSkills.length === 0);
  if (unrestricted) return true;
  return principal.roles.some((r) => r.allowedSkills.includes(skillId));
}

/**
 * 由 Principal 生成可读的角色摘要，注入系统提示
 */
function formatRoleSummary(principal: Principal): string {
  const rolesLine =
    principal.roles.length > 0
      ? principal.roles.map((r) => `${r.name}(${r.id})`).join('、')
      : '—';
  const dept =
    principal.departmentIds.length > 0 ? principal.departmentIds.join('、') : '（未提供部门）';
  const perm =
    principal.permissions.length > 0 ? principal.permissions.join('、') : '（无权限码）';
  return [
    `租户标识: ${principal.tenantId || '—'}`,
    `渠道用户 ID: ${principal.externalUserId}`,
    `部门 ID: ${dept}`,
    `角色: ${rolesLine}`,
    `合并权限码: ${perm}`,
  ].join('\n');
}

/**
 * 将工具定义转为 OpenAI tools 格式（参数 Schema M1 使用宽松 object，后续可用 zod-to-json-schema 精细化）
 */
function toolsToOpenAIFormat(tools: ToolDefinition[]): OpenAIFunctionTool[] {
  return tools.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: true,
      },
    },
  }));
}

/**
 * 按工具名称建立映射（若重名则后者覆盖，注册时应避免重复 name）
 */
function toolByNameMap(tools: ToolDefinition[]): Map<string, ToolDefinition> {
  const m = new Map<string, ToolDefinition>();
  for (const t of tools) {
    m.set(t.name, t);
  }
  return m;
}

/**
 * Agent 编排器：对接 SessionManager、SkillRegistry、ModelRouter
 */
export class AgentOrchestrator {
  constructor(
    private readonly sessionManager: SessionManager,
    private readonly skillRegistry: SkillRegistry,
    private readonly modelRouter: ModelRouter,
    private readonly log: PinoLogger,
  ) {}

  /**
   * 处理统一消息：拉会话 → 选工具 → 调 LLM（含多轮 tool_calls）→ 写历史 → 返回回复文本
   */
  async handleMessage(message: UnifiedMessage): Promise<string> {
    const chatId = resolveChatId(message);
    const sess = this.sessionManager.getOrCreateSession(message.channel, chatId, message.principal);

    if (sess.id !== message.sessionId) {
      this.log.warn(
        { expected: sess.id, got: message.sessionId },
        'UnifiedMessage.sessionId 与推导会话 ID 不一致，以 SessionManager 为准',
      );
    }

    const rawTools = this.skillRegistry.getToolsForPrincipal(message.principal);
    const tools = filterToolsByPermission(rawTools, message.principal);
    const openaiTools: OpenAIFunctionTool[] | undefined =
      tools.length > 0 ? toolsToOpenAIFormat(tools) : undefined;
    const byName = toolByNameMap(tools);

    const skillSummaries = this.skillRegistry
      .getLoadedSkills()
      .filter((s) => isSkillVisibleForPrincipal(message.principal, s.manifest.id))
      .map((s) => (s.summary.trim() ? `${s.manifest.name} (${s.manifest.id}): ${s.summary.trim()}` : ''))
      .filter(Boolean);

    const availableTools: ToolSummary[] = tools.map((t) => ({
      name: t.name,
      description: t.description,
    }));

    const systemContent = buildSystemPrompt({
      roleSummary: formatRoleSummary(message.principal),
      skillSummaries,
      availableTools,
    });

    const userText =
      message.type === 'text'
        ? (message.text ?? '')
        : `[${message.type}] ${message.text ?? ''}`.trim();

    const userTurn: ConversationTurn = {
      role: 'user',
      content: userText,
      timestamp: message.timestamp,
    };
    this.sessionManager.addTurn(sess.id, userTurn);

    const messages: ChatMessage[] = [
      { role: 'system', content: systemContent },
      ...historyToChatMessages(sess.history.slice(0, -1)),
      { role: 'user', content: userText },
    ];

    const coreLog = pinoToCoreLogger(this.log);
    let round = 0;
    let lastAssistantText = '';

    while (round < MAX_TOOL_ROUNDS) {
      round += 1;
      const response = await this.modelRouter.chat(messages, {
        tools: openaiTools,
      });

      lastAssistantText = response.content ?? '';

      if (!response.toolCalls?.length) {
        break;
      }

      messages.push({
        role: 'assistant',
        content: response.content ?? '',
        toolCalls: response.toolCalls,
      });

      for (const call of response.toolCalls) {
        const toolResult = await this.executeToolCall(call, byName, message.principal, sess.id, coreLog);
        messages.push({
          role: 'tool',
          toolCallId: call.id,
          content: toolResult,
        });
      }
    }

    if (round >= MAX_TOOL_ROUNDS && messages[messages.length - 1]?.role !== 'assistant') {
      this.log.warn({ sessionId: sess.id }, '工具调用达到上限，返回最后一次模型输出');
    }

    const assistantTurn: ConversationTurn = {
      role: 'assistant',
      content: lastAssistantText || '（模型未返回文本）',
      timestamp: Date.now(),
    };
    this.sessionManager.addTurn(sess.id, assistantTurn);

    return lastAssistantText || '（模型未返回文本）';
  }

  /**
   * 执行单次 tool_call：校验权限、解析入参、调用 ToolDefinition.execute
   */
  private async executeToolCall(
    call: ChatToolCall,
    byName: Map<string, ToolDefinition>,
    principal: Principal,
    sessionId: string,
    coreLog: ReturnType<typeof pinoToCoreLogger>,
  ): Promise<string> {
    const tool = byName.get(call.name);
    if (!tool) {
      return JSON.stringify({ error: `未知工具: ${call.name}` });
    }

    let parsedInput: unknown;
    try {
      parsedInput = call.arguments ? JSON.parse(call.arguments) : {};
    } catch {
      return JSON.stringify({ error: '工具参数不是合法 JSON' });
    }

    const safe = tool.inputSchema.safeParse(parsedInput);
    if (!safe.success) {
      return JSON.stringify({ error: `参数校验失败: ${safe.error.message}` });
    }

    const start = Date.now();
    try {
      const output = await tool.execute(safe.data, {
        principal,
        sessionId,
        logger: coreLog,
      });
      const durationMs = Date.now() - start;
      this.log.debug({ tool: tool.id, durationMs }, '工具执行成功');
      return typeof output === 'string' ? output : JSON.stringify(output ?? null);
    } catch (e) {
      const durationMs = Date.now() - start;
      const msg = e instanceof Error ? e.message : String(e);
      this.log.warn({ tool: tool.id, durationMs, err: msg }, '工具执行失败');
      return JSON.stringify({ error: msg });
    }
  }
}
