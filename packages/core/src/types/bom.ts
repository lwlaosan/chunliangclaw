/**
 * BOM 领域核心类型
 */

/**
 * BOM 文档（一次解析对应一个文档）
 */
export interface BomDocument {
  id: string;
  /** 关联的用户/会话 */
  createdBy: string;
  /** 所属部门 ID（权限过滤用） */
  ownerDepartmentId: string;
  /** 可见部门列表 */
  visibleToDepartments: string[];
  /** 租户 ID */
  tenantId: string;
  /** 来源渠道消息 ID */
  sourceMessageId?: string;
  /** 来源类型 */
  sourceType: 'text' | 'image' | 'file';
  /** 原始输入内容 */
  rawInput?: string;
  /** BOM 行项目 */
  lineItems: BomLineItem[];
  /** 文档状态 */
  status: BomDocumentStatus;
  /** 备注 */
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export enum BomDocumentStatus {
  /** 草稿 / 刚解析 */
  DRAFT = 'draft',
  /** 已确认 */
  CONFIRMED = 'confirmed',
  /** 已生成采购需求 */
  PROCUREMENT_GENERATED = 'procurement_generated',
  /** 已作废 */
  VOIDED = 'voided',
}

/**
 * BOM 行项目（物料明细行）
 */
export interface BomLineItem {
  id: string;
  bomDocumentId: string;
  /** 序号 */
  lineNumber: number;
  /** 物料名称 */
  materialName: string;
  /** 物料编码 */
  materialCode?: string;
  /** 规格说明 */
  specification?: string;
  /** 单位（枚举校验：米、码、厘米、件、卷 等） */
  unit: MaterialUnit;
  /** 单件用量（每件产品所需量） */
  unitUsage: number;
  /** 件数 / 数量 */
  quantity: number;
  /** 计算得出的总用量 = unitUsage × quantity */
  totalUsage: number;
  /** 损耗率（百分比，如 0.03 表示 3%） */
  wastageRate?: number;
  /** 含损耗的总用量 = totalUsage × (1 + wastageRate) */
  totalUsageWithWastage?: number;
  /** 颜色 */
  color?: string;
  /** 供应商 */
  supplier?: string;
  /** 单价 */
  unitPrice?: number;
  /** 备注 */
  notes?: string;
}

/**
 * 物料单位枚举
 * 确定性校验，不依赖 LLM 自由推断
 */
export enum MaterialUnit {
  METER = 'meter',        // 米
  YARD = 'yard',          // 码
  CENTIMETER = 'cm',      // 厘米
  MILLIMETER = 'mm',      // 毫米
  PIECE = 'piece',        // 件
  ROLL = 'roll',          // 卷
  KG = 'kg',              // 千克
  GRAM = 'gram',          // 克
  SQUARE_METER = 'sqm',   // 平方米
  SET = 'set',            // 套
  PAIR = 'pair',          // 双/对
  PACK = 'pack',          // 包
}

/**
 * 采购需求（从 BOM 生成）
 */
export interface ProcurementNeed {
  id: string;
  bomDocumentId: string;
  bomLineItemId: string;
  /** 所属部门 */
  ownerDepartmentId: string;
  tenantId: string;
  /** 物料名称 */
  materialName: string;
  materialCode?: string;
  specification?: string;
  unit: MaterialUnit;
  /** 需采购总量 */
  requiredQuantity: number;
  /** 采购需求状态 */
  status: ProcurementNeedStatus;
  /** 供应商 */
  supplier?: string;
  /** 预估单价 */
  estimatedUnitPrice?: number;
  /** 预估总价 */
  estimatedTotalPrice?: number;
  /** 期望交付日期 */
  expectedDeliveryDate?: Date;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export enum ProcurementNeedStatus {
  /** 待审核 */
  PENDING_REVIEW = 'pending_review',
  /** 已审核 */
  APPROVED = 'approved',
  /** 已下单 */
  ORDERED = 'ordered',
  /** 已到货 */
  DELIVERED = 'delivered',
  /** 已取消 */
  CANCELLED = 'cancelled',
}
