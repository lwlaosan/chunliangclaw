import type { Principal, ToolDefinition } from '@chunliangclaw/core';

/**
 * 权限不足时抛出，name 固定便于上游按类型或 message 识别
 */
export class PermissionDeniedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermissionDeniedError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * 校验 Principal 是否具备 requiredPermissions 中的全部权限
 */
export function assertPermission(principal: Principal, requiredPermissions: string[]): void {
  const owned = new Set(principal.permissions);
  const missing = requiredPermissions.filter((p) => !owned.has(p));
  if (missing.length > 0) {
    throw new PermissionDeniedError(
      `权限不足，缺少: ${missing.join(', ')}（当前主体: ${principal.externalUserId}）`,
    );
  }
}

/**
 * 校验是否允许使用指定 Skill
 *
 * 规则：若任一已解析角色对 Skill 无限制（allowedSkills 为空），则允许任意 Skill；
 * 否则 skillId 须至少出现在某一个角色的 allowedSkills 中。
 */
export function assertSkillAccess(principal: Principal, skillId: string): void {
  if (principal.roles.length === 0) {
    throw new PermissionDeniedError(`无角色信息，无法访问 Skill: ${skillId}`);
  }

  const unrestricted = principal.roles.some((r) => r.allowedSkills.length === 0);
  if (unrestricted) {
    return;
  }

  const allowed = new Set<string>();
  for (const r of principal.roles) {
    for (const s of r.allowedSkills) {
      allowed.add(s);
    }
  }

  if (!allowed.has(skillId)) {
    throw new PermissionDeniedError(
      `无权访问 Skill: ${skillId}（主体: ${principal.externalUserId}）`,
    );
  }
}

/**
 * 仅保留当前 Principal 具备全部所需权限的工具定义
 */
export function filterToolsByPermission(
  tools: ToolDefinition[],
  principal: Principal,
): ToolDefinition[] {
  const owned = new Set(principal.permissions);
  return tools.filter((tool) =>
    tool.requiredPermissions.every((p) => owned.has(p)),
  );
}
