#!/usr/bin/env node
/**
 * chunliangclaw CLI 入口：注册子命令与全局选项
 */
import { Command } from 'commander';
import { runInit } from './commands/init.js';
import { runValidate } from './commands/validate.js';
import { runGatewayStart } from './commands/gateway-start.js';
import { registerKbCommands } from './commands/kb.js';
import { applyLogLevel, rootOpts } from './util/global-options.js';

const program = new Command();

program
  .name('chunliangclaw')
  .description('飞书/企微 BOM 助手 — chunliangclaw 命令行')
  .option('-c, --config <path>', '配置文件路径（默认自动搜索工作目录与用户目录）')
  .option('--log-level <level>', '日志级别: debug | info | warn | error');

program
  .command('init')
  .description('在当前目录生成默认 chunliangclaw.config.json 模板')
  .action((_opts, cmd) => {
    applyLogLevel(rootOpts(cmd).logLevel);
    runInit();
  });

const gateway = program.command('gateway').description('网关相关子命令');

gateway
  .command('start')
  .description('加载 .env 与配置后启动网关（动态加载 @chunliangclaw/gateway）')
  .action(async (_opts, cmd) => {
    const { config, logLevel } = rootOpts(cmd);
    applyLogLevel(logLevel);
    await runGatewayStart({ configPath: config, logLevel });
  });

const configCmd = program.command('config').description('配置文件工具');

configCmd
  .command('validate')
  .argument('[path]', '要校验的 JSON 配置文件路径（可省略，使用自动发现规则）')
  .description('加载并校验配置文件，打印结果')
  .action((pathArg: string | undefined, _opts, cmd) => {
    const { config, logLevel } = rootOpts(cmd);
    applyLogLevel(logLevel);
    runValidate(pathArg ?? config);
  });

registerKbCommands(program);

program.parseAsync(process.argv).catch((err) => {
  console.error(err);
  process.exit(1);
});
