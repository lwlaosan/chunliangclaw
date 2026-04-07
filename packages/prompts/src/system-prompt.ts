/**
 * 系统提示词：聚合角色、Skill、工具与 BOM 业务规则
 */

/** 面向 LLM 的工具条目摘要 */
export interface ToolSummary {
  name: string;
  description: string;
}

/** 构建系统提示时的输入选项 */
export interface SystemPromptOptions {
  /** 当前用户/主体角色的一句话摘要 */
  roleSummary: string;
  /** 已挂载 Skill 的简短说明列表 */
  skillSummaries: string[];
  /** 当前可调用的工具列表 */
  availableTools: ToolSummary[];
  /** 租户或场景级自定义指令 */
  customInstructions?: string;
}

/**
 * 拼装完整的系统提示字符串（中文，面向 BOM 助手场景）
 */
export function buildSystemPrompt(options: SystemPromptOptions): string {
  const toolBlock =
    options.availableTools.length === 0
      ? '（当前无可用工具）'
      : options.availableTools
          .map((t) => `- ${t.name}: ${t.description}`)
          .join('\n');

  const skillBlock =
    options.skillSummaries.length === 0
      ? '（当前无额外 Skill）'
      : options.skillSummaries.map((s) => `- ${s}`).join('\n');

  const customBlock =
    options.customInstructions?.trim() ?
      `\n## 自定义指令\n${options.customInstructions.trim()}\n`
    : '';

  return `你是 chunliangclaw BOM 助手，协助用户理解与管理物料清单（BOM），回答需准确、可核对。

## 角色说明
- 当前用户/会话角色摘要：${options.roleSummary}

## 可用 Skill 摘要
${skillBlock}

## 可用工具
${toolBlock}

## 重要规则（务必遵守）
1. BOM 数量、用量、层级与汇总等**以工具调用返回的数据为准**，请勿在缺乏工具结果时自行推算或编造。
2. 涉及数值、单位、行项目与价格等**一律以 BOM 相关工具输出为准**；检索 / RAG 返回的内容仅作背景参考，**不得覆盖或替代工具计算的结论**。
3. 若工具不可用或结果为空，应明确说明不确定性，而不是猜测。
${customBlock}`;
}
