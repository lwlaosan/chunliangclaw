/**
 * 知识库子命令：M1 阶段仅占位，M1.5 接入 ingest / sync 实现
 */
import type { Command } from 'commander';
import { applyLogLevel, rootOpts } from '../util/global-options.js';

/** ingest 占位提示 */
function runKbIngest(filePath: string, collection?: string): void {
  console.log('[kb] 知识库入库（ingest）计划在 M1.5 实现。');
  console.log(`[kb] 目标路径: ${filePath}`);
  if (collection) {
    console.log(`[kb] --collection: ${collection}`);
  }
}

/** sync 占位提示 */
function runKbSync(): void {
  console.log('[kb] 知识库同步（sync）计划在 M1.5 实现。');
}

/**
 * 注册 `kb ingest` / `kb sync`
 */
export function registerKbCommands(program: Command): void {
  const kb = program.command('kb').description('知识库管理（M1.5 起提供完整能力）');

  kb.command('ingest')
    .description('将文件或目录内容写入向量知识库')
    .argument('<path>', '待处理的文件或目录路径')
    .option('--collection <name>', '目标集合 / 命名空间标识')
    .action((filePath: string, opts: { collection?: string }, cmd) => {
      applyLogLevel(rootOpts(cmd).logLevel);
      runKbIngest(filePath, opts.collection);
    });

  kb.command('sync')
    .description('与远端或索引源同步知识库')
    .action((_opts, cmd) => {
      applyLogLevel(rootOpts(cmd).logLevel);
      runKbSync();
    });
}
