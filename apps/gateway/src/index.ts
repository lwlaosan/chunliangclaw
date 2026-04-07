/**
 * 网关包入口：
 * - 导出 createGateway / startGateway 供 CLI 或其它加载器动态 import
 * - 在通过 `node dist/index.js` 直接启动时读取配置并监听端口
 */

import 'dotenv/config';

import type { ChunliangclawConfig } from '@chunliangclaw/config';
import { loadConfig } from '@chunliangclaw/config';

import { createGateway } from './gateway.js';

export { createGateway } from './gateway.js';

/**
 * 创建 Fastify 实例并监听 HTTP（与 CLI `gateway start` 行为一致）
 */
export async function startGateway(config: ChunliangclawConfig): Promise<void> {
  const app = await createGateway(config);
  const gw = config.gateway;
  const port = gw?.port ?? 3000;
  const host = gw?.host ?? '0.0.0.0';
  await app.listen({ port, host });
  app.log.info({ port, host }, '网关已启动');
}

/** 被 node 直接执行本文件时走此分支（对应 package.json 的 start 脚本） */
function isDirectExecution(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  const normalized = entry.replace(/\\/g, '/');
  return normalized.endsWith('/index.js') || normalized.endsWith('/dist/index.js');
}

if (isDirectExecution()) {
  startGateway(loadConfig()).catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
