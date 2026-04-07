/**
 * save_bom：组装 BomDocument 并调用仓储；M1 无真实库时打日志并返回模拟成功
 */

import {
  bomLineItemInputSchema,
  computeAllUsages,
} from '@chunliangclaw/bom-domain';
import type { BomDocument, Principal, ToolDefinition } from '@chunliangclaw/core';
import { BomDocumentStatus } from '@chunliangclaw/core';
import type { BomRepository } from '@chunliangclaw/bom-domain';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

/** 仓储在 services 中的注入键（可选） */
const BOM_REPOSITORY_KEY = 'bomRepository';

const inputSchema = z.object({
  lineItems: z.array(bomLineItemInputSchema),
  notes: z.string().optional(),
});

type SaveBomInput = z.infer<typeof inputSchema>;

/** M1 阶段工具返回体：便于上层展示文档 ID */
export interface SaveBomOutput {
  success: boolean;
  documentId: string;
  message: string;
}

function getRepository(context: {
  services?: Record<string, unknown>;
}): BomRepository | undefined {
  const r = context.services?.[BOM_REPOSITORY_KEY];
  return r as BomRepository | undefined;
}

/**
 * 用当前主体与行项目构造领域文档（草稿态）
 */
function buildBomDocument(input: SaveBomInput, principal: Principal): BomDocument {
  const id = randomUUID();
  const now = new Date();
  const ownerDept = principal.departmentIds[0] ?? '';

  const withDocId = input.lineItems.map((row) => ({
    ...row,
    bomDocumentId: row.bomDocumentId ?? id,
    id: row.id ?? randomUUID(),
  }));
  const lineItems = computeAllUsages(withDocId);

  return {
    id,
    createdBy: principal.internalUserId ?? principal.externalUserId,
    ownerDepartmentId: ownerDept,
    visibleToDepartments: [...principal.departmentIds],
    tenantId: principal.tenantId,
    sourceType: 'text',
    lineItems,
    status: BomDocumentStatus.DRAFT,
    notes: input.notes,
    createdAt: now,
    updatedAt: now,
  };
}

export const saveBomTool: ToolDefinition<SaveBomInput, SaveBomOutput> = {
  id: 'save_bom',
  name: '保存物料清单',
  description: '将物料清单保存到数据库',
  inputSchema,
  requiredPermissions: ['bom:write'],
  async execute(input, context) {
    const doc = buildBomDocument(input, context.principal);
    const repo = getRepository(context);

    if (repo) {
      await repo.saveBomDocument(doc);
      context.logger.info('save_bom: 已通过 BomRepository 持久化', {
        documentId: doc.id,
      });
    } else {
      // M1：无仓储实现时仅记录结构化日志，并返回模拟成功，便于联调 Agent 流程
      context.logger.info('save_bom: M1 模拟保存成功（未注入 bomRepository）', {
        documentId: doc.id,
        lineCount: doc.lineItems.length,
        tenantId: doc.tenantId,
      });
    }

    return {
      success: true,
      documentId: doc.id,
      message: repo ? '物料清单已保存' : 'M1 模拟保存成功，待接入真实仓储',
    };
  },
};
