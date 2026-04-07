/**
 * 知识库服务契约（M1 仅定义接口；具体向量库、Embedding、ACL 过滤等在 M1.5 实现）
 */

import type {
  KnowledgeSearchRequest,
  KnowledgeSearchResult,
  Principal,
} from '@chunliangclaw/core';

/**
 * 知识库领域服务：检索、入库、删除与增量同步
 */
export interface KnowledgeService {
  /**
   * 按语义检索知识库，并根据 Principal 的部门/角色等做 ACL 过滤（实现侧在 M1.5）
   */
  search(
    request: KnowledgeSearchRequest,
    principal: Principal,
  ): Promise<KnowledgeSearchResult[]>;

  /**
   * 将本地/挂载路径下的文档解析、分块、嵌入后写入指定集合
   * @param filePath 源文件路径
   * @param collectionId 目标集合 ID
   * @param metadata 可选业务元数据（标签、来源等）
   */
  ingest(
    filePath: string,
    collectionId: string,
    metadata?: Record<string, unknown>,
  ): Promise<void>;

  /**
   * 删除文档及其下属全部 chunk（向量索引一并清理，由实现侧保证）
   */
  deleteDocument(documentId: string): Promise<void>;

  /**
   * 增量同步：对比已登记文件的 content hash，新增/更新/删除不一致项
   * @param collectionId 若省略则同步全部集合（实现侧定义范围）
   */
  sync(collectionId?: string): Promise<void>;
}
