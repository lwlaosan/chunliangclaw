/**
 * config validate：加载 JSON 并走 Zod + 交叉规则校验
 */
import * as path from 'node:path';
import * as dotenv from 'dotenv';
import { loadConfig } from '@chunliangclaw/config';

/**
 * @param configPath 显式文件路径；若为空则使用 loader 的自动发现逻辑
 */
export function runValidate(configPath?: string): void {
  // 与 gateway start 一致：先加载工作目录 .env，否则 ${DEEPSEEK_API_KEY} 等无法解析
  dotenv.config({ path: path.resolve(process.cwd(), '.env') });

  try {
    const config = loadConfig(configPath);
    console.log('[validate] 配置验证通过。');
    console.log(`[validate] logLevel=${config.logLevel}`);
    if (config.gateway) {
      console.log(
        `[validate] gateway: ${config.gateway.host}:${config.gateway.port} (sessionTtl=${config.gateway.sessionTtlSeconds}s)`
      );
    }
    const providerKeys = Object.keys(config.providers);
    console.log(`[validate] providers: ${providerKeys.join(', ') || '(无)'}`);
  } catch (err) {
    console.error('[validate] 配置验证失败。');
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  }
}
