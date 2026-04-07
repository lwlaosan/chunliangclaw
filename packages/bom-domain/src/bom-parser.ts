/**
 * BOM 解析：从 LLM 结构化 JSON 文本提取行项目，并用 Zod 做严格校验。
 * 用量字段一律由 computeUsage 确定性计算后写入，再进入最终 schema，避免与 LLM 口径不一致。
 */

import { randomUUID } from 'node:crypto';

import type { BomLineItem } from '@chunliangclaw/core';
import { MaterialUnit } from '@chunliangclaw/core';
import { z } from 'zod';

import { computeUsage } from './bom-calculator.js';

/**
 * 单行 BOM 的 Zod 模型：与 @chunliangclaw/core 的 BomLineItem 对齐。
 * unit 必须使用 MaterialUnit 枚举值（确定性校验）。
 */
export const bomLineItemSchema = z
  .object({
    id: z.string().min(1),
    bomDocumentId: z.string(),
    lineNumber: z.number().int().min(1),
    materialName: z.string().min(1),
    materialCode: z.string().optional(),
    specification: z.string().optional(),
    unit: z.nativeEnum(MaterialUnit),
    unitUsage: z.number().nonnegative(),
    quantity: z.number().nonnegative(),
    totalUsage: z.number().nonnegative(),
    wastageRate: z.number().nonnegative().optional(),
    totalUsageWithWastage: z.number().nonnegative().optional(),
    color: z.string().optional(),
    supplier: z.string().optional(),
    unitPrice: z.number().nonnegative().optional(),
    notes: z.string().optional(),
  })
  .strict();

/**
 * 对未知数组做严格校验，成功则返回类型安全的 BomLineItem[]。
 */
export function validateBomLineItems(items: unknown[]): BomLineItem[] {
  // 推断结果与 core 的 BomLineItem 结构一致，对外统一为领域类型
  return z.array(bomLineItemSchema).parse(items) as BomLineItem[];
}

/**
 * LLM 单行输出允许的字段：id / bomDocumentId / 用量类可由服务端补全。
 * 使用 strict，拒绝未约定字段，便于发现提示词或模型跑偏。
 */
const rawLlmBomLineRowSchema = z
  .object({
    id: z.string().min(1).optional(),
    bomDocumentId: z.string().optional(),
    lineNumber: z.number().int().min(1),
    materialName: z.string().min(1),
    materialCode: z.string().optional(),
    specification: z.string().optional(),
    unit: z.nativeEnum(MaterialUnit),
    unitUsage: z.number().nonnegative(),
    quantity: z.number().nonnegative(),
    wastageRate: z.number().nonnegative().optional(),
    color: z.string().optional(),
    supplier: z.string().optional(),
    unitPrice: z.number().nonnegative().optional(),
    notes: z.string().optional(),
  })
  .strict();

/**
 * 工具 / API 入参用的单行物料 Schema（与 LLM 原始行字段一致，不含服务端补全后的 totalUsage 等）
 */
export const bomLineItemInputSchema = rawLlmBomLineRowSchema;

/**
 * 将 JSON 根节点规范为「行数组」：支持顶层数组或 { lineItems | items | data }。
 */
function normalizeRootToRowArray(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) {
    return parsed;
  }
  if (parsed && typeof parsed === 'object') {
    const o = parsed as Record<string, unknown>;
    if (Array.isArray(o.lineItems)) {
      return o.lineItems;
    }
    if (Array.isArray(o.items)) {
      return o.items;
    }
    if (Array.isArray(o.data)) {
      return o.data;
    }
  }
  throw new SyntaxError(
    'BOM JSON 根节点须为数组，或包含 lineItems / items / data 数组字段的对象',
  );
}

/**
 * 将 LLM 输出的单行对象补全为可过 bomLineItemSchema 的候选对象（含确定性用量）。
 */
function enrichRawRowToCandidate(raw: unknown): unknown {
  const row = rawLlmBomLineRowSchema.parse(raw);
  const id = row.id ?? randomUUID();
  const bomDocumentId = row.bomDocumentId ?? '';

  const partial: Partial<BomLineItem> = {
    ...row,
    id,
    bomDocumentId,
  };

  const usage = computeUsage(partial);

  return {
    ...partial,
    ...usage,
  };
}

/**
 * 从 LLM 结构化输出的 JSON 字符串解析 BOM 行列表。
 * 流程：JSON.parse → 规范为数组 → 每行按 LLM 子 schema 解析 → 确定性计算用量 → 最终 strict 校验。
 *
 * @param text LLM 返回的 JSON 文本（UTF-8）
 */
export function parseBomFromText(text: string): BomLineItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new SyntaxError(`parseBomFromText：JSON 解析失败 — ${msg}`);
  }

  const rows = normalizeRootToRowArray(parsed);
  const candidates = rows.map((row) => enrichRawRowToCandidate(row));
  return validateBomLineItems(candidates);
}
