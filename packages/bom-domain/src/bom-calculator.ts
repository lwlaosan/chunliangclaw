/**
 * BOM 用量计算器
 * 所有数值均为确定性算术，不调用 LLM，保证可审计、可复现。
 */

import type { BomLineItem } from '@chunliangclaw/core';

/**
 * 校验数值为有限数字（排除 NaN / Infinity）
 */
function assertFinite(name: string, value: unknown): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} 必须为有限数值`);
  }
}

/**
 * 根据单行（可部分字段）计算总用量及含损耗用量。
 *
 * 规则：
 * - totalUsage = unitUsage × quantity
 * - 若存在 wastageRate，则 totalUsageWithWastage = totalUsage × (1 + wastageRate)
 *
 * @param lineItem 行项目（至少需包含可计算的 unitUsage、quantity）
 */
export function computeUsage(lineItem: Partial<BomLineItem>): {
  totalUsage: number;
  totalUsageWithWastage?: number;
} {
  const { unitUsage, quantity, wastageRate } = lineItem;
  assertFinite('unitUsage', unitUsage);
  assertFinite('quantity', quantity);

  const totalUsage = unitUsage * quantity;

  if (wastageRate !== undefined && wastageRate !== null) {
    assertFinite('wastageRate', wastageRate);
    return {
      totalUsage,
      totalUsageWithWastage: totalUsage * (1 + wastageRate),
    };
  }

  return { totalUsage };
}

/** computeAllUsages 所需的 BOM 行必填字段（除用量计算结果外） */
const REQUIRED_FOR_COMPLETE_LINE: (keyof BomLineItem)[] = [
  'id',
  'bomDocumentId',
  'lineNumber',
  'materialName',
  'unit',
  'unitUsage',
  'quantity',
];

/**
 * 批量计算每行的 totalUsage / totalUsageWithWastage，并返回结构完整的行项目。
 * 不依赖 Zod，避免与 bom-parser 循环引用；若缺少必填维度则抛出明确错误。
 *
 * @param items 部分字段的行列表（须已具备除 totalUsage 系外的业务必填项）
 */
export function computeAllUsages(items: Partial<BomLineItem>[]): BomLineItem[] {
  return items.map((item, index) => {
    const usage = computeUsage(item);
    const merged: Partial<BomLineItem> = { ...item, ...usage };

    for (const key of REQUIRED_FOR_COMPLETE_LINE) {
      const v = merged[key];
      if (v === undefined || v === null) {
        throw new Error(
          `computeAllUsages：第 ${index + 1} 行缺少或未填写必填字段「${String(key)}」`,
        );
      }
      // id 不允许空串；bomDocumentId 允许暂空（落库前由调用方填充）
      if (key === 'id' && typeof v === 'string' && v.length === 0) {
        throw new Error(`computeAllUsages：第 ${index + 1} 行 id 不能为空字符串`);
      }
    }

    // totalUsage 已由 computeUsage 写入 merged
    if (merged.totalUsage === undefined) {
      throw new Error(`computeAllUsages：第 ${index + 1} 行未能得到 totalUsage`);
    }

    return merged as BomLineItem;
  });
}
