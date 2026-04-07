import * as fs from 'node:fs';
import * as path from 'node:path';
import { configSchema, type ChunliangclawConfig } from './schema.js';
import { validateConfig } from './validator.js';

/**
 * 配置文件搜索路径（优先级从高到低）
 */
const CONFIG_FILE_NAMES = [
  'chunliangclaw.config.json',
  '.chunliangclawrc.json',
];

const HOME_CONFIG_DIR = path.join(
  process.env['HOME'] || process.env['USERPROFILE'] || '~',
  '.chunliangclaw'
);

/**
 * 在环境变量引用（${VAR_NAME}）中替换为实际值
 */
function resolveEnvVars(obj: unknown): unknown {
  if (typeof obj === 'string') {
    return obj.replace(/\$\{([^}]+)\}/g, (_, envName: string) => {
      const val = process.env[envName];
      if (val === undefined) {
        throw new Error(`环境变量 ${envName} 未设置（配置中引用了 \${${envName}}）`);
      }
      return val;
    });
  }
  if (Array.isArray(obj)) {
    return obj.map(resolveEnvVars);
  }
  if (obj !== null && typeof obj === 'object') {
    const resolved: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      resolved[key] = resolveEnvVars(value);
    }
    return resolved;
  }
  return obj;
}

/**
 * 查找配置文件路径
 */
function findConfigFile(cwd: string): string | null {
  for (const name of CONFIG_FILE_NAMES) {
    const filePath = path.join(cwd, name);
    if (fs.existsSync(filePath)) return filePath;
  }
  for (const name of CONFIG_FILE_NAMES) {
    const filePath = path.join(HOME_CONFIG_DIR, name);
    if (fs.existsSync(filePath)) return filePath;
  }
  return null;
}

/**
 * 加载并验证配置
 *
 * @param configPath 配置文件路径（可选，默认自动搜索）
 * @returns 经过验证和环境变量替换的配置对象
 */
export function loadConfig(configPath?: string): ChunliangclawConfig {
  const resolvedPath = configPath || findConfigFile(process.cwd());
  if (!resolvedPath) {
    throw new Error(
      '未找到配置文件。请创建 chunliangclaw.config.json 或运行 `chunliangclaw init`'
    );
  }

  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`配置文件不存在: ${resolvedPath}`);
  }

  const raw = fs.readFileSync(resolvedPath, 'utf-8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`配置文件 JSON 解析失败: ${resolvedPath}`);
  }

  const resolved = resolveEnvVars(parsed);
  return validateConfig(resolved);
}
