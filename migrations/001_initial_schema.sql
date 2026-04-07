-- ============================================================
-- chunliangclaw 初始数据库 Schema
-- PostgreSQL 15+ / pgvector 扩展
-- ============================================================

-- 启用必要扩展
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgvector";

-- ============================================================
-- 1. 用户与权限
-- ============================================================

-- 用户渠道映射表：外部平台 ID ↔ 内部用户
CREATE TABLE user_channel_mapping (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    internal_user_id UUID NOT NULL,
    channel         VARCHAR(20) NOT NULL,          -- 'feishu' | 'wecom'
    external_user_id VARCHAR(128) NOT NULL,         -- 飞书 open_id / 企微 UserId
    tenant_id       VARCHAR(64) NOT NULL,           -- 企业/租户标识
    department_ids  TEXT[] DEFAULT '{}',             -- 所属部门 ID 列表
    role_ids        TEXT[] DEFAULT '{}',             -- 绑定的角色 ID 列表
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (channel, external_user_id, tenant_id)
);

CREATE INDEX idx_ucm_internal_user ON user_channel_mapping (internal_user_id);
CREATE INDEX idx_ucm_channel_ext ON user_channel_mapping (channel, external_user_id);

-- 审计日志
CREATE TABLE audit_log (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id   VARCHAR(64) NOT NULL,
    user_id     VARCHAR(128) NOT NULL,              -- external_user_id 或 internal_user_id
    channel     VARCHAR(20),
    action      VARCHAR(64) NOT NULL,               -- 如 'bom:create', 'bom:query', 'kb:search'
    resource    VARCHAR(128),                        -- 资源标识
    details     JSONB,                               -- 详情
    ip_address  VARCHAR(45),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_tenant_time ON audit_log (tenant_id, created_at DESC);
CREATE INDEX idx_audit_user ON audit_log (user_id, created_at DESC);

-- ============================================================
-- 2. BOM 领域
-- ============================================================

-- BOM 文档
CREATE TABLE bom_document (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    created_by              VARCHAR(128) NOT NULL,      -- 创建者 external_user_id
    owner_department_id     VARCHAR(64),                -- 所属部门
    visible_to_departments  TEXT[] DEFAULT '{}',         -- 可见部门列表
    tenant_id               VARCHAR(64) NOT NULL,
    source_message_id       VARCHAR(256),               -- 来源渠道消息 ID
    source_type             VARCHAR(20) NOT NULL DEFAULT 'text',  -- 'text' | 'image' | 'file'
    raw_input               TEXT,                       -- 原始输入内容
    status                  VARCHAR(30) NOT NULL DEFAULT 'draft',
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_bom_doc_tenant ON bom_document (tenant_id);
CREATE INDEX idx_bom_doc_dept ON bom_document (owner_department_id);
CREATE INDEX idx_bom_doc_status ON bom_document (status);
CREATE INDEX idx_bom_doc_created_by ON bom_document (created_by);

-- BOM 行项目（物料明细行）
CREATE TABLE bom_line_item (
    id                          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    bom_document_id             UUID NOT NULL REFERENCES bom_document(id) ON DELETE CASCADE,
    line_number                 INT NOT NULL,
    material_name               VARCHAR(256) NOT NULL,
    material_code               VARCHAR(64),
    specification               TEXT,
    unit                        VARCHAR(20) NOT NULL,       -- MaterialUnit 枚举值
    unit_usage                  NUMERIC(18, 6) NOT NULL,    -- 单件用量
    quantity                    NUMERIC(18, 6) NOT NULL,    -- 件数/数量
    total_usage                 NUMERIC(18, 6) NOT NULL,    -- 总用量 = unit_usage × quantity
    wastage_rate                NUMERIC(8, 6),              -- 损耗率（如 0.03 = 3%）
    total_usage_with_wastage    NUMERIC(18, 6),             -- 含损耗总用量
    color                       VARCHAR(64),
    supplier                    VARCHAR(256),
    unit_price                  NUMERIC(18, 4),
    notes                       TEXT,

    UNIQUE (bom_document_id, line_number)
);

CREATE INDEX idx_bom_line_doc ON bom_line_item (bom_document_id);
CREATE INDEX idx_bom_line_material ON bom_line_item (material_name);

-- 采购需求
CREATE TABLE procurement_need (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    bom_document_id         UUID NOT NULL REFERENCES bom_document(id),
    bom_line_item_id        UUID NOT NULL REFERENCES bom_line_item(id),
    owner_department_id     VARCHAR(64),
    tenant_id               VARCHAR(64) NOT NULL,
    material_name           VARCHAR(256) NOT NULL,
    material_code           VARCHAR(64),
    specification           TEXT,
    unit                    VARCHAR(20) NOT NULL,
    required_quantity       NUMERIC(18, 6) NOT NULL,
    status                  VARCHAR(30) NOT NULL DEFAULT 'pending_review',
    supplier                VARCHAR(256),
    estimated_unit_price    NUMERIC(18, 4),
    estimated_total_price   NUMERIC(18, 4),
    expected_delivery_date  DATE,
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_proc_need_tenant ON procurement_need (tenant_id);
CREATE INDEX idx_proc_need_dept ON procurement_need (owner_department_id);
CREATE INDEX idx_proc_need_status ON procurement_need (status);
CREATE INDEX idx_proc_need_bom_doc ON procurement_need (bom_document_id);

-- ============================================================
-- 3. RAG 知识库
-- ============================================================

-- 知识库集合
CREATE TABLE kb_collection (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name                    VARCHAR(128) NOT NULL UNIQUE,
    description             TEXT,
    embedding_model         VARCHAR(128) NOT NULL,          -- 使用的 Embedding 模型标识
    embedding_dimensions    INT NOT NULL,                    -- 向量维度
    visible_to_departments  TEXT[] DEFAULT '{}',
    visible_to_roles        TEXT[] DEFAULT '{}',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 知识库文档
CREATE TABLE kb_document (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    collection_id   UUID NOT NULL REFERENCES kb_collection(id) ON DELETE CASCADE,
    source          TEXT NOT NULL,                           -- 文件路径或 URL
    content_hash    VARCHAR(128) NOT NULL,                   -- 文件内容哈希（增量更新判断）
    title           VARCHAR(512),
    status          VARCHAR(20) NOT NULL DEFAULT 'pending',  -- pending/processing/ready/error/deleted
    metadata        JSONB,
    chunk_count     INT NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_kb_doc_collection ON kb_document (collection_id);
CREATE INDEX idx_kb_doc_status ON kb_document (status);
CREATE INDEX idx_kb_doc_hash ON kb_document (content_hash);

-- 知识库文本块（含向量）
-- 注意：embedding 列的维度需与 kb_collection.embedding_dimensions 一致
-- 此处使用 1536 维作为默认（text-embedding-3-small），实际维度由集合决定
CREATE TABLE kb_chunk (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    document_id             UUID NOT NULL REFERENCES kb_document(id) ON DELETE CASCADE,
    collection_id           UUID NOT NULL REFERENCES kb_collection(id) ON DELETE CASCADE,
    chunk_index             INT NOT NULL,
    content                 TEXT NOT NULL,
    embedding               vector(1536),                   -- pgvector 向量列
    embedding_model         VARCHAR(128) NOT NULL,
    embedding_model_version VARCHAR(64) NOT NULL,           -- 模型版本（用于判断是否需要重嵌入）
    metadata                JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (document_id, chunk_index)
);

CREATE INDEX idx_kb_chunk_doc ON kb_chunk (document_id);
CREATE INDEX idx_kb_chunk_collection ON kb_chunk (collection_id);

-- HNSW 向量索引（用于近似最近邻搜索）
-- cosine 距离适合语义搜索
CREATE INDEX idx_kb_chunk_embedding ON kb_chunk
    USING hnsw (embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);

-- ============================================================
-- 4. 更新时间戳触发器
-- ============================================================

CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_user_channel_mapping_updated
    BEFORE UPDATE ON user_channel_mapping
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_bom_document_updated
    BEFORE UPDATE ON bom_document
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_procurement_need_updated
    BEFORE UPDATE ON procurement_need
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_kb_collection_updated
    BEFORE UPDATE ON kb_collection
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_kb_document_updated
    BEFORE UPDATE ON kb_document
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();
