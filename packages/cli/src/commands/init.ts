/**
 * init 命令：生成带说明性字段的默认配置模板（JSON 不支持 // 注释，使用 _ 前缀键作为人类可读说明）
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

const CONFIG_FILENAME = 'chunliangclaw.config.json';

/**
 * 默认模板对象：字段与 packages/config 中 Zod schema 对齐；`_` 前缀键在校验时会被忽略
 */
function defaultConfigTemplate(): Record<string, unknown> {
  return {
    _说明:
      '以下以下划线 _ 开头的键仅为文档说明，可删除；其余为有效配置项。敏感连接串请写在实际字段值里，并通过「美元符+花括号+大写环境变量名+反花括号」引用进程环境变量（见下方 apiKey、database.url）。',
    _providers说明:
      '定义 named provider，供 models.*.provider 引用；不要在说明文字里写美元花括号占位符，以免被加载器误解析',
    providers: {
      deepseek: {
        type: 'openai-compatible',
        baseUrl: '${DEEPSEEK_BASE_URL}',
        apiKey: '${DEEPSEEK_API_KEY}',
        timeoutMs: 60000,
        maxRetries: 2,
      },
    },
    _models说明:
      'chat 必填。vision / embedding 可选；无 RAG 向量化时可不写 embedding。若用 OpenAI 等另增 providers 项并写 models.vision / models.embedding。',
    models: {
      chat: {
        provider: 'deepseek',
        model: 'deepseek-chat',
        stream: false,
      },
    },
    _channels说明:
      '默认 channels 为空。启用飞书时请增加 channels.feishu：enabled、appId、appSecret（必填），以及可选 verificationToken、encryptKey。启用企微时请增加 channels.wecom：enabled、corpId、appSecret、token、encodingAesKey、agentId；凡写出该块则各字符串字段须非空。敏感值仍可用「美元花括号+环境变量名」写在正式字段值中。',
    channels: {},
    database: {
      url: '${DATABASE_URL}',
      maxConnections: 10,
      enablePgvector: true,
    },
    _redis说明: '可选；用于会话、限流等（按实际部署填写）',
    redis: {
      url: 'redis://localhost:6379',
      keyPrefix: 'cclaw:',
    },
    rbac: {
      roles: [
        {
          id: 'staff',
          name: '普通员工',
          departmentIds: [],
          allowedSkills: ['*'],
          permissions: ['bom:read', 'bom:write', 'kb:read'],
        },
      ],
      defaultRoleId: 'staff',
    },
    skills: {
      directories: ['./skills'],
    },
    knowledgeBase: {
      watch: false,
      roots: ['./docs'],
      defaultTopK: 5,
    },
    gateway: {
      port: 3000,
      host: '0.0.0.0',
      sessionTtlSeconds: 1800,
      rateLimitPerMinute: 30,
    },
    logLevel: 'info',
  };
}

/**
 * 在当前工作目录写入默认配置文件（若已存在则提示并跳过）
 */
export function runInit(): void {
  const target = path.join(process.cwd(), CONFIG_FILENAME);
  if (fs.existsSync(target)) {
    console.error(`[init] 已存在配置文件，跳过写入: ${target}`);
    process.exitCode = 1;
    return;
  }

  const body = JSON.stringify(defaultConfigTemplate(), null, 2);
  fs.writeFileSync(target, `${body}\n`, 'utf-8');
  console.log(`[init] 已生成: ${target}`);
  console.log('[init] 请根据注释（_ 前缀字段）填写密钥与连接串，并执行 `chunliangclaw config validate` 校验。');
}
