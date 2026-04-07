/**
 * 会话管理：进程内 Map 存储 Session（后续可无缝替换为 Redis 等外部存储）
 */

import type { ChannelType, ConversationTurn, Principal, Session } from '@chunliangclaw/core';

/**
 * 管理多渠道会话生命周期与对话历史
 */
export class SessionManager {
  /** 会话 ID -> Session */
  private readonly sessions = new Map<string, Session>();

  /**
   * @param sessionTtlSeconds 会话空闲 TTL（秒），与配置 gateway.sessionTtlSeconds 一致
   */
  constructor(private readonly sessionTtlSeconds: number) {}

  /**
   * 生成会话主键：channelType:chatId:externalUserId
   * 与 @chunliangclaw/core 中 Session.id 约定一致
   */
  static makeSessionId(channelType: ChannelType, chatId: string, principal: Principal): string {
    return `${channelType}:${chatId}:${principal.externalUserId}`;
  }

  /**
   * 获取已有会话；不存在则创建并写入 Map
   */
  getOrCreateSession(channelType: ChannelType, chatId: string, principal: Principal): Session {
    const id = SessionManager.makeSessionId(channelType, chatId, principal);
    const existing = this.sessions.get(id);
    const now = Date.now();
    const ttlMs = Math.max(1, this.sessionTtlSeconds) * 1000;

    if (existing && existing.expiresAt > now) {
      existing.lastActiveAt = now;
      existing.expiresAt = now + ttlMs;
      existing.principal = principal;
      return existing;
    }

    const session: Session = {
      id,
      channel: channelType,
      chatId,
      principal,
      history: [],
      activeSkills: [],
      state: {},
      createdAt: now,
      lastActiveAt: now,
      expiresAt: now + ttlMs,
    };
    this.sessions.set(id, session);
    return session;
  }

  /**
   * 合并更新会话上的可变字段（浅合并 state）
   */
  updateSession(sessionId: string, updates: Partial<Pick<Session, 'activeSkills' | 'state'>>): void {
    const s = this.sessions.get(sessionId);
    if (!s) return;
    if (updates.activeSkills !== undefined) {
      s.activeSkills = updates.activeSkills;
    }
    if (updates.state !== undefined) {
      s.state = { ...s.state, ...updates.state };
    }
    const now = Date.now();
    s.lastActiveAt = now;
    s.expiresAt = now + Math.max(1, this.sessionTtlSeconds) * 1000;
  }

  /**
   * 追加一轮对话（user / assistant / system / tool）
   */
  addTurn(sessionId: string, turn: ConversationTurn): void {
    const s = this.sessions.get(sessionId);
    if (!s) return;
    s.history.push(turn);
    const now = Date.now();
    s.lastActiveAt = now;
    s.expiresAt = now + Math.max(1, this.sessionTtlSeconds) * 1000;
  }

  /**
   * 按 ID 获取会话（不做续期；仅读取场景使用）
   */
  getSession(sessionId: string): Session | null {
    return this.sessions.get(sessionId) ?? null;
  }

  /**
   * 清理已过期的会话，释放内存
   */
  cleanExpiredSessions(): void {
    const now = Date.now();
    for (const [id, session] of this.sessions) {
      if (session.expiresAt <= now) {
        this.sessions.delete(id);
      }
    }
  }
}
