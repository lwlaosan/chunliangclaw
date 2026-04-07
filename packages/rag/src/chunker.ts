/**
 * 文本分块：供入库管线将长文档切为向量检索单元（与 core 中 KBChunk 概念对应，此处为纯文本阶段）
 */

/** 分块策略可调参数 */
export interface ChunkOptions {
  /** 单块最大字符数（近似 token 上限时可由调用方换算） */
  maxChunkSize?: number;
  /** 相邻块重叠字符数，利于跨边界语义连续 */
  overlap?: number;
}

/** 分块结果中的一段文本 */
export interface TextChunk {
  content: string;
  /** 在本文档分块序列中的从 0 开始的序号 */
  index: number;
  metadata?: Record<string, unknown>;
}

/**
 * 文本分块器抽象：输入全文，输出带序号的片段列表
 */
export interface Chunker {
  chunkText(text: string, options?: ChunkOptions): TextChunk[];
}

/** SimpleChunker 默认单块大小 */
const DEFAULT_MAX_CHUNK_SIZE = 800;

/** SimpleChunker 默认重叠（不超过 maxChunkSize 时会自动收缩） */
const DEFAULT_OVERLAP = 120;

/**
 * 简单分块实现：
 * 1. 优先按空行分段（段落）；
 * 2. 单段超过 maxChunkSize 时，再按固定窗口滑动切分并保留 overlap。
 */
export class SimpleChunker implements Chunker {
  chunkText(text: string, options?: ChunkOptions): TextChunk[] {
    const maxChunkSize =
      options?.maxChunkSize ?? DEFAULT_MAX_CHUNK_SIZE;
    const rawOverlap = options?.overlap ?? DEFAULT_OVERLAP;
    const overlap = Math.max(
      0,
      Math.min(rawOverlap, Math.max(0, maxChunkSize - 1)),
    );

    const normalized = text.trim();
    if (!normalized) {
      return [];
    }

    // 按「空行」粗分段落，再对超长段做定长滑动窗口
    const segments = splitParagraphs(normalized);
    const pieces: string[] = [];

    for (const seg of segments) {
      if (seg.length <= maxChunkSize) {
        pieces.push(seg);
      } else {
        pieces.push(...splitWithOverlap(seg, maxChunkSize, overlap));
      }
    }

    return pieces.map((content, index) => ({
      content,
      index,
    }));
  }
}

/**
 * 将文本按连续空行切为段落（单换行保留在同一段内，避免过度碎片化）
 */
function splitParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 0);
}

/**
 * 定长滑动窗口切分；步长为 maxSize - overlap，保证相邻块有重叠
 */
function splitWithOverlap(
  text: string,
  maxSize: number,
  overlap: number,
): string[] {
  if (text.length <= maxSize) {
    return [text];
  }
  const chunks: string[] = [];
  const step = Math.max(1, maxSize - overlap);
  let start = 0;

  while (start < text.length) {
    const end = Math.min(start + maxSize, text.length);
    chunks.push(text.slice(start, end));
    if (end >= text.length) {
      break;
    }
    start += step;
  }

  return chunks;
}
