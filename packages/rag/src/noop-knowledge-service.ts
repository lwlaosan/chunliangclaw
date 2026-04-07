/**
 * M1 占位实现：不访问真实存储，便于上层在未接入向量库前完成联调
 */

import type {
  KnowledgeSearchRequest,
  KnowledgeSearchResult,
  Principal,
} from '@chunliangclaw/core';

import type { KnowledgeService } from './knowledge-service.js';

/** M1 阶段统一提示文案 */
const M1_PLACEHOLDER_MSG = '知识库功能将在 M1.5 阶段实现';

/**
 * 空操作知识库服务：所有写操作无持久化，检索恒为空数组
 */
export class NoopKnowledgeService implements KnowledgeService {
  /**
   * 占位检索：始终返回空列表，并记录日志
   */
  async search(
    _request: KnowledgeSearchRequest,
    _principal: Principal,
  ): Promise<KnowledgeSearchResult[]> {
    // M1 占位：通过标准输出提示，避免静默失败
    console.info(`[NoopKnowledgeService.search] ${M1_PLACEHOLDER_MSG}`);
    return [];
  }

  /**
   * 占位入库：不读取文件、不写库
   */
  async ingest(
    filePath: string,
    collectionId: string,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    console.info(
      `[NoopKnowledgeService.ingest] ${M1_PLACEHOLDER_MSG}`,
      { filePath, collectionId, metadata },
    );
  }

  /**
   * 占位删除
   */
  async deleteDocument(documentId: string): Promise<void> {
    console.info(
      `[NoopKnowledgeService.deleteDocument] ${M1_PLACEHOLDER_MSG}`,
      { documentId },
    );
  }

  /**
   * 占位同步
   */
  async sync(collectionId?: string): Promise<void> {
    console.info(`[NoopKnowledgeService.sync] ${M1_PLACEHOLDER_MSG}`, {
      collectionId,
    });
  }
}
