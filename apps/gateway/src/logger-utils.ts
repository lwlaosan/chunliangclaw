/**
 * 将 pino 日志实例适配为 @chunliangclaw/core 中的 Logger 接口，供 Skill / 工具执行上下文使用
 */

import type { Logger as CoreLogger } from '@chunliangclaw/core';
import type { Logger as PinoLogger } from 'pino';

/**
 * 包装为 core.Logger，字段顺序与 pino 的 (meta, msg) 约定一致
 */
export function pinoToCoreLogger(log: PinoLogger): CoreLogger {
  return {
    debug(message, meta) {
      if (meta && Object.keys(meta).length > 0) log.debug(meta, message);
      else log.debug(message);
    },
    info(message, meta) {
      if (meta && Object.keys(meta).length > 0) log.info(meta, message);
      else log.info(message);
    },
    warn(message, meta) {
      if (meta && Object.keys(meta).length > 0) log.warn(meta, message);
      else log.warn(message);
    },
    error(message, meta) {
      if (meta && Object.keys(meta).length > 0) log.error(meta, message);
      else log.error(message);
    },
  };
}
