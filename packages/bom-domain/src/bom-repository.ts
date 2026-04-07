/**
 * BOM 文档仓储接口（M1）
 * 仅定义契约；具体 SQL / PostgreSQL 实现在后续里程碑接入。
 * 查询侧约定：实现类必须在 WHERE 中合并 principal 的租户、部门等条件，防止越权。
 */

import type { BomDocument, BomDocumentStatus, Principal } from '@chunliangclaw/core';

/**
 * BOM 文档列表 / 筛选条件。
 * 实现层应将 tenantId、departmentId 与 principal 做交集或强制一致，避免注入式拼接 raw SQL。
 */
export interface BomQueryFilter {
  /** 租户 ID（列表常与安全上下文一致） */
  tenantId?: string;
  /** 部门 ID（数据归属或可见范围） */
  departmentId?: string;
  /** 按文档状态过滤 */
  status?: BomDocumentStatus;
  /** 创建或更新时间范围（实现类映射到列名） */
  dateRange?: {
    from?: Date;
    to?: Date;
  };
  /** 页码，从 1 开始（可选，由实现约定） */
  page?: number;
  /** 每页条数 */
  pageSize?: number;
}

/**
 * BOM 文档持久化与查询抽象。
 */
export interface BomRepository {
  /**
   * 持久化 BOM 文档（新建或更新由实现约定）。
   */
  saveBomDocument(doc: BomDocument): Promise<BomDocument>;

  /**
   * 按主键查询；必须按 principal 过滤（租户 / 部门 / 可见列表），无权限或不存在时返回 null。
   */
  findBomDocumentById(id: string, principal: Principal): Promise<BomDocument | null>;

  /**
   * 条件列表；WHERE 须合并 filter 与 principal 的部门、租户隔离条件。
   */
  listBomDocuments(filter: BomQueryFilter, principal: Principal): Promise<BomDocument[]>;

  /**
   * 更新文档状态；须校验 principal 对目标文档有写权限后再执行。
   */
  updateBomDocumentStatus(
    id: string,
    status: BomDocumentStatus,
    principal: Principal,
  ): Promise<void>;
}
