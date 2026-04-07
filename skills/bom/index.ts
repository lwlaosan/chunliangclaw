/**
 * Skill 加载入口：skills-runtime 在 Skill 根目录查找 index.ts / index.js
 * 实现逻辑在 src/ 下，便于与 package main 对齐
 */

export { register } from './src/index.js';
import skill from './src/index.js';
export default skill;
