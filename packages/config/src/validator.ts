import { configSchema, type ChunliangclawConfig } from './schema.js';

/**
 * 验证配置对象
 * 使用 Zod Schema 做严格校验，失败时抛出详细错误
 */
export function validateConfig(raw: unknown): ChunliangclawConfig {
  const result = configSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - [${issue.path.join('.')}] ${issue.message}`)
      .join('\n');
    throw new Error(`配置验证失败:\n${issues}`);
  }

  const config = result.data;

  // 额外交叉验证：models 引用的 provider 必须存在
  const providerNames = new Set(Object.keys(config.providers));
  for (const [usage, binding] of Object.entries(config.models)) {
    if (!binding) continue;
    if (!providerNames.has(binding.provider)) {
      throw new Error(
        `models.${usage}.provider = "${binding.provider}" 不存在于 providers 中`
      );
    }
    if (binding.fallbacks) {
      for (const fb of binding.fallbacks) {
        if (!providerNames.has(fb.provider)) {
          throw new Error(
            `models.${usage}.fallbacks 中的 provider "${fb.provider}" 不存在于 providers 中`
          );
        }
      }
    }
  }

  // pgvector 维度一致性：如果启用 embedding 模型，数据库应启用 pgvector
  if (config.models.embedding && !config.database.enablePgvector) {
    throw new Error(
      '配置了 embedding 模型但 database.enablePgvector 为 false，请启用 pgvector 支持'
    );
  }

  return config;
}
