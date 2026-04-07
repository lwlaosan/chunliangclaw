/**
 * RBAC 模块本地配置类型
 * 与 @chunliangclaw/core 中的 Principal / Role 配合使用，描述如何从部门映射到角色
 */

/**
 * 单条角色配置：通过 departmentIds 与用户的部门求交，命中则赋予该角色
 */
export interface RbacRoleConfig {
  /** 角色唯一标识，写入 Principal.roles[].id */
  id: string;
  /** 角色展示名称 */
  name: string;
  /** 该角色生效的部门 ID 列表；为空表示匹配任意用户（不按部门限制） */
  departmentIds: string[];
  /** 该角色允许使用的 Skill ID；某条角色若为空数组，表示该角色不对 Skill 做白名单限制 */
  allowedSkills: string[];
  /** 该角色携带的权限码列表 */
  permissions: string[];
}

/**
 * 完整 RBAC 配置：角色列表 + 未命中任何角色时的兜底角色 ID
 */
export interface RbacConfig {
  /** 全部角色定义 */
  roles: RbacRoleConfig[];
  /** 当用户部门无法匹配任一角色时，回退使用该 id 对应的角色（须在 roles 中存在） */
  defaultRoleId: string;
}
