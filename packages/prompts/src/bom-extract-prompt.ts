/**
 * 从自然语言用户输入中抽取 BOM 行项目的提示词（要求严格 JSON 输出）
 */
import { MaterialUnit } from '@chunliangclaw/core';

/** 所有合法物料单位枚举值，写入提示中约束模型输出 */
const UNIT_ENUM_TEXT = Object.values(MaterialUnit)
  .map((u) => `"${u}"`)
  .join(', ');

/**
 * 构建「BOM 结构化抽取」提示；模型应只输出一个 JSON 对象，无 Markdown 围栏
 *
 * @param userInput 用户原始描述（物料、数量、规格等）
 */
export function buildBomExtractionPrompt(userInput: string): string {
  return `你是一个 BOM（物料清单）信息抽取助手。根据用户输入，提取**一行或多行**物料信息。

## 单位字段 unit 枚举（必须使用下列英文枚举值之一，禁止自造）
${UNIT_ENUM_TEXT}

## 输出要求
1. 仅输出一个 **合法 JSON 对象**，不要 markdown 代码块，不要前后解释文字。
2. 根对象包含键 \`"items"\`，值为数组；数组中每个元素代表一行物料，字段须与下游 Zod 校验一致（**不要**使用 markdown 代码块）：
   - lineNumber: number，整数且从 1 递增的行号（必填）
   - materialName: string，物料名称（必填）
   - materialCode: string，可选，物料编码
   - specification: string，可选，规格型号
   - unit: string，单位，**必须是上述枚举之一**（必填）
   - unitUsage: number，单件用量，≥ 0（必填）
   - quantity: number，件数/批量，≥ 0（必填）
   - color: string，可选
   - supplier: string，可选
   - unitPrice: number，可选，单价
   - notes: string，可选，备注
   - wastageRate: number，可选，损耗率小数（如 0.03 表示 3%）

## 用户输入
"""
${userInput.trim()}
"""

请直接输出 JSON：`;
}
