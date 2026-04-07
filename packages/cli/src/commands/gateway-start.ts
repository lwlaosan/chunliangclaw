/**
 * gateway start：加载环境变量与配置，动态导入网关包并启动（避免 CLI 与网关编译期硬耦合）
 */
import * as path from 'node:path';
import * as dotenv from 'dotenv';
import { loadConfig } from '@chunliangclaw/config';

export type GatewayStartOptions = {
  /** 配置文件路径（与全局 --config 一致） */
  configPath?: string;
  /** CLI 传入的日志级别（与 config schema 中 logLevel 取值一致） */
  logLevel?: string;
};

export async function runGatewayStart(options: GatewayStartOptions): Promise<void> {
  // 优先加载工作目录 .env，便于本地开发
  dotenv.config({ path: path.resolve(process.cwd(), '.env') });

  const config = loadConfig(options.configPath);

  if (options.logLevel) {
    process.env['CHUNLIANGCLAW_LOG_LEVEL'] = options.logLevel;
  }

  const gateway = await import('@chunliangclaw/gateway');
  await gateway.startGateway(config);
}
