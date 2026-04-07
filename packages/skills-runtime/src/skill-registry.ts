/**
 * Skill 注册表：动态加载入口、聚合已加载 Skill、按 Principal 过滤工具、导出摘要列表
 */

import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  LoadedSkill,
  Principal,
  SkillModule,
  SkillRegistrationContext,
  ToolDefinition,
} from '@chunliangclaw/core';
import type { SkillInfo } from './skill-scanner.js';

/**
 * 解析 Skill 目录下的可加载入口
 * 优先 dist/index.js（编译产物），其次根目录 index.js
 * 不加载 .ts 文件——Node.js 运行时无法直接 import TypeScript
 */
async function resolveSkillEntry(skillPath: string): Promise<string | null> {
  const candidates = [
    join('dist', 'index.js'),
    'index.js',
  ] as const;
  for (const rel of candidates) {
    const full = join(skillPath, rel);
    try {
      await access(full);
      return full;
    } catch {
      /* 尝试下一个 */
    }
  }
  return null;
}

/**
 * 从 Principal 的所有角色中合并允许的 Skill id
 */
function allowedSkillIdsFor(principal: Principal): Set<string> {
  const set = new Set<string>();
  for (const role of principal.roles) {
    for (const id of role.allowedSkills) {
      set.add(id);
    }
  }
  return set;
}

/**
 * Skill 运行时注册中心
 */
export class SkillRegistry {
  /** 供 Skill 模块 register() 使用的上下文 */
  private registrationContext: SkillRegistrationContext;

  /** 已加载 Skill，按 manifest.id 索引 */
  private readonly loadedSkills = new Map<string, LoadedSkill>();

  /**
   * @param registrationContext 初始注册上下文（也可在 loadAllSkills 中通过 setRegistrationContext 覆盖）
   */
  constructor(registrationContext: SkillRegistrationContext) {
    this.registrationContext = registrationContext;
  }

  /**
   * 在批量加载前更新注册上下文（与 loadAllSkills 的 context 参数对齐）
   */
  setRegistrationContext(context: SkillRegistrationContext): void {
    this.registrationContext = context;
  }

  /**
   * 注册单个 Skill：若存在入口文件则 dynamic import 并调用 register；否则仅记录清单与空工具列表
   */
  async register(skillInfo: SkillInfo): Promise<void> {
    const { manifest, path: skillPath, hasModule, summary } = skillInfo;
    const id = manifest.id;

    if (this.loadedSkills.has(id)) {
      throw new Error(`Skill 已注册: ${id}`);
    }

    const tools: ToolDefinition[] = [];

    // 包装 registerTool：既写入全局上下文，又收集到当前 Skill 的 LoadedSkill.tools
    const wrappedContext: SkillRegistrationContext = {
      ...this.registrationContext,
      registerTool: (tool: ToolDefinition) => {
        tools.push(tool);
        this.registrationContext.registerTool(tool);
      },
    };

    if (hasModule) {
      const entry = await resolveSkillEntry(skillPath);
      if (!entry) {
        throw new Error(`Skill "${id}" 标记 hasModule 但未找到 index.js / index.ts: ${skillPath}`);
      }
      const href = pathToFileURL(entry).href;
      const mod = (await import(href)) as { default?: SkillModule } & SkillModule;
      const skillModule: SkillModule = mod.default ?? mod;
      if (typeof skillModule.register !== 'function') {
        throw new Error(`Skill "${id}" 模块未导出 register 函数: ${entry}`);
      }
      await skillModule.register(wrappedContext);
    }

    const loaded: LoadedSkill = {
      manifest,
      path: skillPath,
      tools,
      summary,
    };
    this.loadedSkills.set(id, loaded);
  }

  /**
   * 返回当前已加载的全部 Skill 快照
   */
  getLoadedSkills(): LoadedSkill[] {
    return [...this.loadedSkills.values()];
  }

  /**
   * 根据 Principal 各角色 allowedSkills 的并集，返回其可用的工具定义列表
   */
  getToolsForPrincipal(principal: Principal): ToolDefinition[] {
    const allowed = allowedSkillIdsFor(principal);
    const out: ToolDefinition[] = [];
    for (const loaded of this.loadedSkills.values()) {
      if (allowed.has(loaded.manifest.id)) {
        out.push(...loaded.tools);
      }
    }
    return out;
  }

  /**
   * 返回所有已注册 Skill 的摘要文本（与 getLoadedSkills 顺序一致，无 SKILL.md 正文时可能为空字符串）
   */
  getSkillSummaries(): string[] {
    return [...this.loadedSkills.values()].map((s) => s.summary);
  }
}
