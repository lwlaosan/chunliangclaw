/**
 * 全局 CLI 选项（--config / --log-level）的解析与环境应用
 */
import type { Command } from 'commander';

/** 与 @chunliangclaw/config schema 中 logLevel 枚举保持一致 */
export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export type RootCliOpts = { config?: string; logLevel?: LogLevel };

/**
 * 从任意子命令向上查找根 Command，读取在 program 上声明的全局选项
 */
export function rootOpts(cmd: Command): RootCliOpts {
  let c: Command | undefined = cmd;
  while (c?.parent) {
    c = c.parent;
  }
  const root = c ?? cmd;
  return root.opts() as RootCliOpts;
}

/**
 * 将 --log-level 同步到环境变量，便于与配置默认值或后续日志模块对接
 */
export function applyLogLevel(level?: string): void {
  if (!level) return;
  if (!LOG_LEVELS.includes(level as LogLevel)) {
    console.warn(`[cli] 未知日志级别 "${level}"，已忽略（可选: ${LOG_LEVELS.join(', ')})`);
    return;
  }
  process.env['CHUNLIANGCLAW_LOG_LEVEL'] = level;
}
