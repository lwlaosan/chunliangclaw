/**
 * Skill 目录扫描：发现 SKILL.md / skill.json，解析清单与正文摘要
 */

import { access, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import matter from 'gray-matter';
import { z } from 'zod';
import type { SkillManifest } from '@chunliangclaw/core';

/** 扫描得到的单个 Skill 元信息（尚未执行动态加载） */
export interface SkillInfo {
  /** 合并后的清单（frontmatter + skill.json） */
  manifest: SkillManifest;
  /** Skill 根目录绝对路径 */
  path: string;
  /** 是否存在可执行入口 index.ts / index.js */
  hasModule: boolean;
  /** SKILL.md 正文前 500 字，用于注入系统提示 */
  summary: string;
}

/** Zod：与 core 中 SkillManifest 字段对齐，用于校验合并后的对象 */
const SkillManifestSchema = z.object({
  id: z.string().min(1, 'Skill id 不能为空'),
  name: z.string().default(''),
  description: z.string().default(''),
  version: z.string().default('0.0.0'),
  dependencies: z.array(z.string()).optional(),
  defaultEnabled: z.boolean().optional(),
  triggerKeywords: z.array(z.string()).optional(),
});

const SKILL_MD = 'SKILL.md';
const SKILL_JSON = 'skill.json';

/**
 * 判断目录下是否存在指定文件（异步可访问）
 */
async function fileExists(dir: string, name: string): Promise<boolean> {
  try {
    await access(join(dir, name));
    return true;
  } catch {
    return false;
  }
}

/**
 * 是否为 Skill 根目录（含 SKILL.md 或 skill.json 之一）
 */
async function isSkillRoot(dir: string): Promise<boolean> {
  return (await fileExists(dir, SKILL_MD)) || (await fileExists(dir, SKILL_JSON));
}

/**
 * 检测是否存在 Node 可加载入口
 * 优先查找编译产物 dist/index.js，其次根目录 index.js
 * （.ts 文件无法被 Node.js 直接 import，仅作为源码存在）
 */
async function hasEntryModule(skillPath: string): Promise<boolean> {
  return (
    (await fileExists(join(skillPath, 'dist'), 'index.js')) ||
    (await fileExists(skillPath, 'index.js'))
  );
}

/**
 * 将 YAML frontmatter / 部分字段合并为 Record，再交给 Zod 归一化
 */
function parseManifestFromRecords(
  fromFrontmatter: Record<string, unknown>,
  fromJson: Record<string, unknown> | null,
): SkillManifest {
  const merged = { ...fromFrontmatter, ...(fromJson ?? {}) };
  return SkillManifestSchema.parse(merged);
}

/**
 * 读取并解析 skill.json
 */
async function readSkillJson(skillPath: string): Promise<Record<string, unknown> | null> {
  const p = join(skillPath, SKILL_JSON);
  if (!(await fileExists(skillPath, SKILL_JSON))) {
    return null;
  }
  const raw = await readFile(p, 'utf8');
  const data = JSON.parse(raw) as unknown;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`${p} 必须是 JSON 对象`);
  }
  return data as Record<string, unknown>;
}

/**
 * 读取 SKILL.md：解析 frontmatter + 正文摘要（前 500 字符）
 */
async function readSkillMd(skillPath: string): Promise<{ data: Record<string, unknown>; summary: string }> {
  const p = join(skillPath, SKILL_MD);
  if (!(await fileExists(skillPath, SKILL_MD))) {
    return { data: {}, summary: '' };
  }
  const content = await readFile(p, 'utf8');
  const parsed = matter(content);
  const data =
    parsed.data !== null && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
      ? (parsed.data as Record<string, unknown>)
      : {};
  const body = typeof parsed.content === 'string' ? parsed.content.trim() : '';
  const summary = body.length <= 500 ? body : body.slice(0, 500);
  return { data, summary };
}

/**
 * 从单个目录构造 SkillInfo（目录本身即为 Skill 根）
 */
async function scanSkillAtPath(skillPath: string): Promise<SkillInfo> {
  const hasMarker = await isSkillRoot(skillPath);
  if (!hasMarker) {
    throw new Error(`目录不是有效的 Skill 根: ${skillPath}`);
  }

  const { data: fmData, summary } = await readSkillMd(skillPath);
  const jsonData = await readSkillJson(skillPath);

  // 无 SKILL.md 且无有效 frontmatter 时，summary 保持空字符串；清单必须可由合并结果解析出合法 id
  const manifest = parseManifestFromRecords(fmData, jsonData);
  const hasModule = await hasEntryModule(skillPath);

  return {
    manifest,
    path: skillPath,
    hasModule,
    summary,
  };
}

/**
 * 枚举某根路径下的「直接子目录」中的 Skill；若根路径本身也是 Skill 根，一并收录
 */
async function collectSkillsUnderRoot(root: string): Promise<SkillInfo[]> {
  const out: SkillInfo[] = [];

  if (await isSkillRoot(root)) {
    out.push(await scanSkillAtPath(root));
  }

  let entries: string[];
  try {
    entries = await readdir(root);
  } catch (e) {
    throw new Error(`无法读取 Skill 扫描目录: ${root} — ${(e as Error).message}`);
  }

  for (const name of entries) {
    const full = join(root, name);
    let st;
    try {
      st = await stat(full);
    } catch {
      continue;
    }
    if (!st.isDirectory()) {
      continue;
    }
    if (await isSkillRoot(full)) {
      out.push(await scanSkillAtPath(full));
    }
  }

  return out;
}

/**
 * 扫描多个根目录，发现所有 Skill（子目录或根目录自身含 SKILL.md/skill.json）
 *
 * @param directories 配置的 Skill 搜索根路径列表
 * @returns 每个发现项的清单、路径、是否有入口模块、正文摘要
 */
export async function scanSkillDirectories(directories: string[]): Promise<SkillInfo[]> {
  const all: SkillInfo[] = [];
  const seenPaths = new Set<string>();

  for (const root of directories) {
    const list = await collectSkillsUnderRoot(root);
    for (const item of list) {
      const norm = item.path;
      if (seenPaths.has(norm)) {
        continue;
      }
      seenPaths.add(norm);
      all.push(item);
    }
  }

  // 同一 id 多路径冲突：提前失败，避免注册阶段不可预期
  const byId = new Map<string, string>();
  for (const s of all) {
    const id = s.manifest.id;
    if (byId.has(id)) {
      throw new Error(`Skill id 重复: "${id}" — ${byId.get(id)} 与 ${s.path}`);
    }
    byId.set(id, s.path);
  }

  return all;
}
