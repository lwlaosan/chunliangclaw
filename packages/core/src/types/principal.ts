import { ChannelType } from './channel.js';

/**
 * 身份主体
 * 每条会话绑定已解析的用户标识 + 角色/部门，供鉴权与数据过滤
 */
export interface Principal {
  /** 来源渠道 */
  channel: ChannelType;
  /** 平台侧用户 ID（飞书 open_id / 企微 UserId） */
  externalUserId: string;
  /** 内部用户 ID（关联到 user_channel_mapping） */
  internalUserId?: string;
  /** 租户 ID */
  tenantId: string;
  /** 所属部门 ID 列表 */
  departmentIds: string[];
  /** 用户角色列表 */
  roles: Role[];
  /** 用户拥有的权限集合（从角色合并而来） */
  permissions: string[];
}

/**
 * 角色定义
 */
export interface Role {
  /** 角色标识，如 'admin' / 'design' / 'procurement' */
  id: string;
  /** 角色名称 */
  name: string;
  /** 允许的 Skill ID 列表 */
  allowedSkills: string[];
  /** 允许的权限列表，如 ['bom:read', 'bom:write', 'procurement_order:read'] */
  permissions: string[];
}

/**
 * 用户渠道映射（外部 ID ↔ 内部用户）
 */
export interface UserChannelMapping {
  id: string;
  internalUserId: string;
  channel: ChannelType;
  externalUserId: string;
  tenantId: string;
  departmentIds: string[];
  roleIds: string[];
  createdAt: Date;
  updatedAt: Date;
}
