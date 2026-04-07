/**
 * 飞书 / 企微等平台消息幂等：基于 message_id 的短期去重（进程内 Map，后续可换 Redis）
 */

/** 默认去重记录保留时长（毫秒）：5 分钟 */
const DEFAULT_TTL_MS = 5 * 60 * 1000;

/** 定期清理过期条目的间隔（毫秒） */
const DEFAULT_SWEEP_INTERVAL_MS = 60 * 1000;

/**
 * 消息去重器：同一 message_id 在 TTL 内视为重复，避免平台重试导致重复处理
 */
export class MessageDeduplicator {
  /** message_id -> 过期时间戳（毫秒） */
  private readonly seen = new Map<string, number>();

  private sweepTimer: ReturnType<typeof setInterval> | undefined;

  /**
   * @param ttlMs 单条记录存活时间，默认 5 分钟
   * @param sweepIntervalMs 后台清理周期；若 <=0 则不启动定时器，仅靠调用时惰性清理
   */
  constructor(
    private readonly ttlMs: number = DEFAULT_TTL_MS,
    sweepIntervalMs: number = DEFAULT_SWEEP_INTERVAL_MS,
  ) {
    if (sweepIntervalMs > 0) {
      this.sweepTimer = setInterval(() => this.sweepExpired(), sweepIntervalMs);
      this.sweepTimer.unref?.();
    }
  }

  /**
   * 若 messageId 在 TTL 内已处理过则返回 true
   */
  isDuplicate(messageId: string): boolean {
    this.sweepExpired();
    const exp = this.seen.get(messageId);
    if (exp === undefined) return false;
    if (exp <= Date.now()) {
      this.seen.delete(messageId);
      return false;
    }
    return true;
  }

  /**
   * 将 messageId 标记为已处理（从当前时刻起保留 ttlMs）
   */
  mark(messageId: string): void {
    this.seen.set(messageId, Date.now() + this.ttlMs);
  }

  /**
   * 移除已过期的条目，防止 Map 无限增长
   */
  private sweepExpired(): void {
    const now = Date.now();
    for (const [id, exp] of this.seen) {
      if (exp <= now) {
        this.seen.delete(id);
      }
    }
  }

  /**
   * 优雅退出时停止定时器（可选调用）
   */
  dispose(): void {
    if (this.sweepTimer !== undefined) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = undefined;
    }
  }
}
