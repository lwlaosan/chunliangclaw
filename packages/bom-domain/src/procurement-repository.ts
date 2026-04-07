/**
 * 采购需求仓储接口（M1）
 * 仅定义契约；PostgreSQL 等实现放在后续里程碑。
 */

import type {
  Principal,
  ProcurementNeed,
  ProcurementNeedStatus,
} from '@chunliangclaw/core';

/**
 * 采购需求列表筛选（结构与 BomQueryFilter 类似，状态枚举不同）。
 */
export interface ProcurementQueryFilter {
  tenantId?: string;
  departmentId?: string;
  status?: ProcurementNeedStatus;
  dateRange?: {
    from?: Date;
    to?: Date;
  };
  page?: number;
  pageSize?: number;
}

/**
 * 采购需求持久化抽象。
 */
export interface ProcurementRepository {
  /**
   * 创建一条采购需求记录。
   */
  createProcurementNeed(need: ProcurementNeed): Promise<ProcurementNeed>;

  /**
   * 条件列表；实现须在 SQL 层叠加 principal 的租户、部门过滤。
   */
  listProcurementNeeds(
    filter: ProcurementQueryFilter,
    principal: Principal,
  ): Promise<ProcurementNeed[]>;

  /**
   * 更新采购需求状态；须先鉴权再更新。
   */
  updateProcurementNeedStatus(
    id: string,
    status: ProcurementNeedStatus,
    principal: Principal,
  ): Promise<void>;
}
