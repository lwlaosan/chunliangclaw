import type { ParsedIncomingMessage, Principal, Role } from '@chunliangclaw/core';

import type { RbacConfig, RbacRoleConfig } from './types.js';

/**
 * 根据入站解析消息与静态 RBAC 配置，构造带角色与权限并集的 Principal
 */
export class PrincipalResolver {
  /**
   * 从渠道解析结果中提取用户标识与部门，再按「角色-部门」映射解析角色；
   * 多角色时 permissions 取并集，allowedSkills 在 rbac-guard 中按角色规则校验。
   *
   * 字段对应关系（core 命名）：
   * - externalUserId ← ParsedIncomingMessage.senderExternalId
   * - departmentIds ← senderDepartmentIds（缺省为 []）
   * - tenantId ← tenantId（缺省为空字符串）
   */
  resolve(parsedMsg: ParsedIncomingMessage, config: RbacConfig): Principal {
    const externalUserId = parsedMsg.senderExternalId;
    const departmentIds = parsedMsg.senderDepartmentIds ?? [];
    const tenantId = parsedMsg.tenantId ?? '';

    const matchedByDept = config.roles.filter((role) =>
      this.roleMatchesDepartments(role, departmentIds),
    );

    const effectiveRoles: RbacRoleConfig[] =
      matchedByDept.length > 0
        ? matchedByDept
        : [this.findRoleById(config, config.defaultRoleId)].filter(
            (r): r is RbacRoleConfig => r !== undefined,
          );

    const roles: Role[] = effectiveRoles.map((r) => ({
      id: r.id,
      name: r.name,
      allowedSkills: [...r.allowedSkills],
      permissions: [...r.permissions],
    }));

    const permissions = this.unionStrings(effectiveRoles.flatMap((r) => r.permissions));

    return {
      channel: parsedMsg.channelType,
      externalUserId,
      tenantId,
      departmentIds,
      roles,
      permissions,
    };
  }

  /**
   * 角色部门规则：departmentIds 为空则视为「不限部门」；否则与用户部门至少有一个交集即命中
   */
  private roleMatchesDepartments(role: RbacRoleConfig, userDepartmentIds: string[]): boolean {
    if (role.departmentIds.length === 0) {
      return true;
    }
    if (userDepartmentIds.length === 0) {
      return false;
    }
    const userSet = new Set(userDepartmentIds);
    return role.departmentIds.some((id) => userSet.has(id));
  }

  private findRoleById(config: RbacConfig, id: string): RbacRoleConfig | undefined {
    return config.roles.find((r) => r.id === id);
  }

  /** 字符串列表去重并保持稳定顺序（先出现者优先） */
  private unionStrings(values: string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const v of values) {
      if (!seen.has(v)) {
        seen.add(v);
        out.push(v);
      }
    }
    return out;
  }
}
