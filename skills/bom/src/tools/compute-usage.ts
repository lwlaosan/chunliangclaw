/**
 * compute_usage：对结构化行批量调用 computeAllUsages（确定性算术）
 */

import { bomLineItemInputSchema, computeAllUsages } from '@chunliangclaw/bom-domain';
import type { BomLineItem, ToolDefinition } from '@chunliangclaw/core';
import { z } from 'zod';

/** 入参：多行物料（与 LLM 行 schema 一致） */
const inputSchema = z.object({
  lineItems: z.array(bomLineItemInputSchema),
});

type ComputeUsageInput = z.infer<typeof inputSchema>;

export const computeUsageTool: ToolDefinition<ComputeUsageInput, BomLineItem[]> = {
  id: 'compute_usage',
  name: '计算物料用量',
  description: '计算物料清单的总用量（含损耗）',
  inputSchema,
  requiredPermissions: ['bom:read'],
  async execute(input, _context) {
    // computeAllUsages 接受部分字段行，内部补全 totalUsage / totalUsageWithWastage
    return computeAllUsages(input.lineItems);
  },
};
