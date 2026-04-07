/**
 * RAG 知识库核心类型
 */

/**
 * 知识库集合
 */
export interface KBCollection {
  id: string;
  name: string;
  description?: string;
  /** Embedding 模型标识 */
  embeddingModel: string;
  /** 向量维度 */
  embeddingDimensions: number;
  /** 可见部门（ACL） */
  visibleToDepartments?: string[];
  /** 可见角色 */
  visibleToRoles?: string[];
  createdAt: Date;
  updatedAt: Date;
}

/**
 * 知识库文档
 */
export interface KBDocument {
  id: string;
  collectionId: string;
  /** 文件路径或 URL */
  source: string;
  /** 文件哈希（用于增量更新判断） */
  contentHash: string;
  /** 文档标题 */
  title?: string;
  /** 文档状态 */
  status: KBDocumentStatus;
  /** 文档元数据 */
  metadata?: Record<string, unknown>;
  /** chunk 数量 */
  chunkCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export enum KBDocumentStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  READY = 'ready',
  ERROR = 'error',
  DELETED = 'deleted',
}

/**
 * 知识库文本块
 */
export interface KBChunk {
  id: string;
  documentId: string;
  collectionId: string;
  /** 在文档中的序号 */
  chunkIndex: number;
  /** 文本内容 */
  content: string;
  /** Embedding 向量（仅内存/传输用，实际存储在向量库） */
  embedding?: number[];
  /** 嵌入模型标识 */
  embeddingModel: string;
  /** 嵌入模型版本（用于判断是否需要重嵌入） */
  embeddingModelVersion: string;
  /** 元数据（标签、ACL 等） */
  metadata?: Record<string, unknown>;
  createdAt: Date;
}

/**
 * 知识搜索请求
 */
export interface KnowledgeSearchRequest {
  query: string;
  /** 返回结果数量 */
  topK?: number;
  /** 集合过滤 */
  collectionIds?: string[];
  /** 元数据过滤 */
  filters?: Record<string, unknown>;
}

/**
 * 知识搜索结果
 */
export interface KnowledgeSearchResult {
  content: string;
  /** 来源文档标识 */
  source: string;
  /** 相似度分数 */
  score: number;
  /** 元数据 */
  metadata?: Record<string, unknown>;
}
