/**
 * Skill 批量加载：扫描目录 → 依赖拓扑排序 → 按序注册到 SkillRegistry
 */

import type { SkillRegistrationContext } from '@chunliangclaw/core';
import type { SkillInfo } from './skill-scanner.js';
import { scanSkillDirectories } from './skill-scanner.js';
import type { SkillRegistry } from './skill-registry.js';

/**
 * 根据 manifest.dependencies 构建有向图并做 Kahn 拓扑排序。
 * 边含义：dep → skillId，表示 dep 必须先于 skillId 注册。
 *
 * @throws 未知依赖 id、或存在环路时抛出明确错误
 */
export function topologicalSortSkills(skills: SkillInfo[]): SkillInfo[] {
  const idToSkill = new Map<string, SkillInfo>();
  for (const s of skills) {
    idToSkill.set(s.manifest.id, s);
  }

  const ids = [...idToSkill.keys()];
  /** 邻接表：某 Skill 被哪些后续 Skill 依赖（完成后可解锁这些节点） */
  const adj = new Map<string, string[]>();
  /** 入度：该 Skill 仍有多少个「必须先完成」的依赖（在扫描集合内） */
  const inDegree = new Map<string, number>();

  for (const id of ids) {
    adj.set(id, []);
    inDegree.set(id, 0);
  }

  for (const skill of skills) {
    const sid = skill.manifest.id;
    const deps = skill.manifest.dependencies ?? [];
    for (const d of deps) {
      if (!idToSkill.has(d)) {
        throw new Error(`Skill "${sid}" 声明了未知依赖 "${d}"（当前扫描结果中不存在该 Skill）`);
      }
      adj.get(d)!.push(sid);
      inDegree.set(sid, (inDegree.get(sid) ?? 0) + 1);
    }
  }

  /** 入度为 0 的节点可立即注册 */
  const queue: string[] = [];
  for (const id of ids) {
    if (inDegree.get(id) === 0) {
      queue.push(id);
    }
  }

  const orderedIds: string[] = [];
  while (queue.length > 0) {
    const u = queue.shift()!;
    orderedIds.push(u);
    for (const v of adj.get(u) ?? []) {
      const next = (inDegree.get(v) ?? 0) - 1;
      inDegree.set(v, next);
      if (next === 0) {
        queue.push(v);
      }
    }
  }

  if (orderedIds.length !== ids.length) {
    throw new Error('Skill 依赖存在环路，无法确定加载顺序，请检查 manifest.dependencies');
  }

  return orderedIds.map((id) => idToSkill.get(id)!);
}

/**
 * 完整加载流程：扫描目录 → 拓扑排序 → 依次调用 registry.register
 *
 * @param directories Skill 根目录列表
 * @param registry 注册表实例
 * @param context 本次加载使用的注册上下文（会写入 registry）
 */
export async function loadAllSkills(
  directories: string[],
  registry: SkillRegistry,
  context: SkillRegistrationContext,
): Promise<void> {
  registry.setRegistrationContext(context);
  const scanned = await scanSkillDirectories(directories);
  const ordered = topologicalSortSkills(scanned);
  for (const info of ordered) {
    await registry.register(info);
  }
}
