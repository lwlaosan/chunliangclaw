/**
 * 网关包由运行时动态 import，且 CLI 的 tsconfig 仅 project-reference config；
 * 此处提供类型声明以便 tsc 通过（与 @chunliangclaw/gateway 实际导出保持一致）。
 */
declare module '@chunliangclaw/gateway' {
  import type { ChunliangclawConfig } from '@chunliangclaw/config';

  /** Fastify 实例（不透明类型，避免 CLI 依赖 fastify 类型包） */
  export function createGateway(config: ChunliangclawConfig): Promise<{ listen: (...args: unknown[]) => Promise<unknown> }>;
  export function startGateway(config: ChunliangclawConfig): Promise<void>;
}
