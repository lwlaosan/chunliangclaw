# 飞书机器人接入详细指南

本文档详细说明如何将 chunliangclaw BOM 助手接入飞书，使团队成员可以通过飞书聊天窗口与机器人对话。

---

## 目录

1. [整体流程概览](#整体流程概览)
2. [前置条件](#前置条件)
3. [第一步：创建飞书企业自建应用](#第一步创建飞书企业自建应用)
4. [第二步：配置机器人能力](#第二步配置机器人能力)
5. [第三步：获取应用凭证](#第三步获取应用凭证)
6. [第四步：配置事件订阅](#第四步配置事件订阅)
7. [第五步：配置 chunliangclaw](#第五步配置-chunliangclaw)
8. [第六步：启动网关并验证](#第六步启动网关并验证)
9. [第七步：申请权限并发布应用](#第七步申请权限并发布应用)
10. [安全加固（签名校验）](#安全加固签名校验)
11. [部署到生产环境](#部署到生产环境)
12. [常见问题排查](#常见问题排查)
13. [消息处理流程详解](#消息处理流程详解)

---

## 整体流程概览

```
飞书用户发消息
    ↓
飞书服务器 ──POST──→ 你的服务器 /webhook/feishu
    ↓
验签 → 去重 → 解析消息 → 识别用户身份(Principal)
    ↓
Agent 编排（LLM + 工具调用）
    ↓
调用飞书 Open API 回发消息给用户
```

**核心原理**：飞书通过「事件订阅」机制，在用户给机器人发消息时，向你配置的回调 URL（`https://你的域名/webhook/feishu`）POST 一个 JSON 请求。chunliangclaw 网关接收并处理这个请求，再通过飞书 Open API 将回复发回去。

---

## 前置条件

| 条件 | 说明 |
|------|------|
| 飞书管理员权限 | 需要在飞书开放平台创建应用（或让管理员协助） |
| 公网可访问的服务器 | 飞书服务器要能访问你的回调 URL；本地开发可用内网穿透 |
| chunliangclaw 已安装并可运行 | `pnpm install && pnpm run build` 已完成 |
| LLM API Key | 如 DeepSeek API Key 已配置且有效 |

---

## 第一步：创建飞书企业自建应用

1. 打开 [飞书开放平台](https://open.feishu.cn/)，登录企业管理员账号
2. 点击右上角 **「创建应用」** → 选择 **「企业自建应用」**
3. 填写基本信息：
   - **应用名称**：`BOM 物料助手`（或你喜欢的名字）
   - **应用描述**：`解析物料清单、计算用量、查询知识库`
   - **应用图标**：上传一个图标（可选）
4. 点击 **「创建」**

---

## 第二步：配置机器人能力

1. 进入应用详情页，左侧菜单点击 **「添加应用能力」**
2. 找到 **「机器人」**，点击 **「添加」**
3. 此时应用就具备了接收和发送消息的能力

---

## 第三步：获取应用凭证

进入应用详情页 → **「凭证与基础信息」**，记录以下信息：

| 字段 | 说明 | 对应环境变量 |
|------|------|-------------|
| **App ID** | 应用唯一标识 | `FEISHU_APP_ID` |
| **App Secret** | 应用密钥（点击显示） | `FEISHU_APP_SECRET` |

> ⚠️ **App Secret 是敏感信息**，请妥善保管，不要写入代码仓库。

---

## 第四步：配置事件订阅

### 4.1 设置请求网址（Webhook URL）

1. 左侧菜单 → **「事件订阅」**
2. **「请求网址」** 填写：

```
https://你的域名/webhook/feishu
```

> **本地开发**时可使用内网穿透工具（如 ngrok、frp、localtunnel）：
> ```bash
> # 示例：使用 ngrok
> ngrok http 3000
> # 会得到类似 https://abc123.ngrok-free.app
> # 填入：https://abc123.ngrok-free.app/webhook/feishu
> ```

3. 点击 **「保存」** 后，飞书会向该 URL 发送一个 `url_verification` 请求（包含 `challenge` 字段）
4. chunliangclaw 会自动响应 `{ "challenge": "..." }` 完成验证

> ⚠️ **前提**：你的网关必须已经在运行，否则飞书无法收到 challenge 响应。请先按[第六步](#第六步启动网关并验证)启动网关。

### 4.2 获取安全校验信息

在 **「事件订阅」** 页面还会看到：

| 字段 | 说明 | 对应环境变量 |
|------|------|-------------|
| **Verification Token** | 令牌校验（明文模式） | `FEISHU_VERIFICATION_TOKEN` |
| **Encrypt Key** | 签名校验（推荐模式） | `FEISHU_ENCRYPT_KEY` |

建议两个都记录，后续配置到 `.env` 中。

### 4.3 订阅事件

在事件列表中搜索并勾选以下事件：

| 事件名称 | Event Key | 说明 |
|----------|-----------|------|
| **接收消息** | `im.message.receive_v1` | 用户发送消息时触发（**必须**） |

点击 **「保存」**。

---

## 第五步：配置 chunliangclaw

### 5.1 编辑 `.env` 文件

在项目根目录的 `.env` 中填入飞书凭证：

```ini
# ---- 飞书 (Feishu / Lark) ----
FEISHU_APP_ID=cli_a1234567890b
FEISHU_APP_SECRET=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
FEISHU_VERIFICATION_TOKEN=yyyyyyyyyyyyyyyy
FEISHU_ENCRYPT_KEY=zzzzzzzzzzzzzzzzzzzz
```

### 5.2 编辑 `chunliangclaw.config.json`

在 `channels` 段中启用飞书渠道：

```json
{
  "channels": {
    "feishu": {
      "enabled": true,
      "appId": "${FEISHU_APP_ID}",
      "appSecret": "${FEISHU_APP_SECRET}",
      "verificationToken": "${FEISHU_VERIFICATION_TOKEN}",
      "encryptKey": "${FEISHU_ENCRYPT_KEY}"
    }
  }
}
```

> `${...}` 语法会在启动时自动替换为 `.env` 中的对应值。

### 5.3 完整配置示例

```json
{
  "providers": {
    "deepseek": {
      "type": "openai-compatible",
      "baseUrl": "${DEEPSEEK_BASE_URL}",
      "apiKey": "${DEEPSEEK_API_KEY}",
      "timeoutMs": 60000,
      "maxRetries": 2
    }
  },
  "models": {
    "chat": {
      "provider": "deepseek",
      "model": "deepseek-chat",
      "stream": false
    }
  },
  "channels": {
    "feishu": {
      "enabled": true,
      "appId": "${FEISHU_APP_ID}",
      "appSecret": "${FEISHU_APP_SECRET}",
      "verificationToken": "${FEISHU_VERIFICATION_TOKEN}",
      "encryptKey": "${FEISHU_ENCRYPT_KEY}"
    }
  },
  "database": {
    "url": "${DATABASE_URL}",
    "maxConnections": 10,
    "enablePgvector": true
  },
  "rbac": {
    "roles": [
      {
        "id": "staff",
        "name": "普通员工",
        "departmentIds": [],
        "allowedSkills": ["*"],
        "permissions": ["bom:read", "bom:write", "kb:read"]
      }
    ],
    "defaultRoleId": "staff"
  },
  "skills": {
    "directories": ["./skills"]
  },
  "gateway": {
    "port": 3000,
    "host": "0.0.0.0",
    "sessionTtlSeconds": 1800,
    "rateLimitPerMinute": 30
  },
  "logLevel": "info"
}
```

### 5.4 验证配置

```powershell
pnpm exec chunliangclaw config validate
```

应输出：
```
[validate] 配置验证通过。
[validate] providers: deepseek
```

---

## 第六步：启动网关并验证

### 6.1 启动网关

```powershell
pnpm exec chunliangclaw gateway start
```

正常输出：
```
{"msg":"Server listening at http://0.0.0.0:3000"}
{"msg":"网关已启动","port":3000,"host":"0.0.0.0"}
```

### 6.2 验证飞书 Webhook 可达

如果使用内网穿透，确保穿透正在运行：

```bash
# ngrok 示例
ngrok http 3000
```

在飞书开放平台的 **「事件订阅」** 页面重新保存请求网址，观察网关日志是否出现：

```
飞书 URL 校验 challenge 响应
```

如果出现，说明飞书已成功连通你的网关。

### 6.3 测试发消息

1. 在飞书中搜索你创建的应用名称
2. 发送一条测试消息，如 `你好`
3. 如果一切正常，机器人会回复

---

## 第七步：申请权限并发布应用

### 7.1 添加 API 权限

进入应用详情页 → **「权限管理」**，搜索并开通以下权限：

| 权限 | 权限标识 | 用途 |
|------|---------|------|
| 获取与发送单聊、群组消息 | `im:message` | 接收和回复消息 |
| 获取用户发给机器人的单聊消息 | `im:message.receive_v1` | 事件订阅 |
| 获取群组信息 | `im:chat:readonly` | 群聊场景（可选） |
| 获取用户基本信息 | `contact:user.base:readonly` | 识别用户部门（RBAC 场景，可选） |
| 获取通讯录基本信息 | `contact:contact:readonly_as_app` | 通过通讯录查部门映射（可选） |
| 获取与上传图片或文件资源 | `im:resource` | 图片/文件消息场景（可选） |

### 7.2 发布应用

- **测试阶段**：可在 **「版本管理与发布」** 中创建测试版本，仅对指定测试人员可见
- **正式发布**：填写版本说明 → 提交审核 → 管理员审批通过后全企业可用

### 7.3 机器人可见范围

进入 **「应用发布」→「使用范围」**：
- 选择 **全部员工** 或指定部门/人员
- 只有在可见范围内的用户才能找到并使用这个机器人

---

## 安全加固（签名校验）

chunliangclaw 支持两种飞书安全校验方式：

### 方式一：Encrypt Key 签名校验（推荐）

飞书每次发事件时会在请求头中附带签名信息：

| Header | 说明 |
|--------|------|
| `X-Lark-Request-Timestamp` | 请求时间戳 |
| `X-Lark-Request-Nonce` | 随机数 |
| `X-Lark-Signature` | SHA256 签名 |

chunliangclaw 按飞书官方算法校验：
```
SHA256( timestamp + nonce + encrypt_key + raw_body )
```
结果与 `X-Lark-Signature` 比对（常量时间），不一致则返回 `401`。

**配置方法**：在 `.env` 中填写 `FEISHU_ENCRYPT_KEY`，并在 `chunliangclaw.config.json` 中设置 `channels.feishu.encryptKey`。

### 方式二：Verification Token 校验（仅 URL 验证时）

飞书在 `url_verification` 请求中带 `token` 字段，chunliangclaw 与配置的 `verificationToken` 比对。

> ⚠️ 此方式仅用于配置回调 URL 时的验证，普通事件消息建议使用 Encrypt Key。

### 安全建议

- 生产环境 **务必配置 Encrypt Key**，否则任何人都可以伪造请求
- 回调 URL 使用 **HTTPS**
- 考虑在反向代理层增加 IP 白名单（飞书服务器 IP 段）

---

## 部署到生产环境

### 方案一：Docker 部署（推荐）

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY . .
RUN npm install -g pnpm && pnpm install && pnpm run build
EXPOSE 3000
CMD ["node", "packages/cli/dist/cli.js", "gateway", "start"]
```

配合 Nginx 反向代理：

```nginx
server {
    listen 443 ssl;
    server_name bot.yourdomain.com;

    ssl_certificate     /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;

    location /webhook/feishu {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        # 飞书要求 5s 内响应，LLM 可能较慢时需增大 timeout
        proxy_read_timeout 60s;
    }

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
    }
}
```

飞书开放平台中填写：`https://bot.yourdomain.com/webhook/feishu`

### 方案二：直接运行

```bash
# 安装 PM2 做进程管理
npm install -g pm2

# 启动
pm2 start packages/cli/dist/cli.js --name chunliangclaw -- gateway start

# 查看日志
pm2 logs chunliangclaw

# 重启
pm2 restart chunliangclaw
```

### 方案三：使用内网穿透（仅开发测试）

```bash
# ngrok
ngrok http 3000

# frp（需自行配置 frpc.ini）
frpc -c frpc.ini
```

---

## 常见问题排查

### Q1: 飞书保存回调 URL 时提示失败

**原因**：飞书向你的 URL 发送 `url_verification`，但未收到正确响应。

**排查**：
1. 确认网关已启动并监听 3000 端口
2. 确认内网穿透正在运行（本地开发时）
3. 查看网关日志中是否有 `飞书 URL 校验 challenge 响应`
4. 确认 URL 路径为 `/webhook/feishu`（注意没有尾部斜杠）

### Q2: 用户发消息后机器人不回复

**排查**：
1. 查看网关日志是否收到请求（有 `incoming request` 日志）
2. 如果有 `验签失败`：检查 `FEISHU_ENCRYPT_KEY` 是否正确
3. 如果有 `重复消息，跳过处理`：飞书重试了同一条消息，属正常
4. 如果有 `Agent 处理失败`：检查 LLM API Key 是否有效
5. 如果有 `飞书发送回复失败`：检查应用是否已获得 `im:message` 权限
6. 确认事件订阅中勾选了 `im.message.receive_v1`

### Q3: 验签失败（401）

**原因**：Encrypt Key 配置不一致。

**排查**：
1. 在飞书开放平台 → 事件订阅 → 查看 Encrypt Key
2. 复制到 `.env` 的 `FEISHU_ENCRYPT_KEY`
3. 确认 `chunliangclaw.config.json` 中有 `"encryptKey": "${FEISHU_ENCRYPT_KEY}"`
4. 重启网关

### Q4: 飞书提示「请求超时」

**原因**：飞书要求 3~5 秒内返回 HTTP 200，但 LLM 调用耗时较长。

**当前行为**：chunliangclaw M1 版本是同步处理（等 LLM 回复后才返回 200）。

**解决方案**（M2 实现）：
- 使用 BullMQ 异步队列：先返回 200 给飞书，再异步处理并主动调 API 回复
- 当前临时方案：增大 `providers.deepseek.timeoutMs`，选择更快的模型

### Q5: 群聊中机器人不响应

**可能原因**：
1. 群聊中需要 **@机器人** 才会触发消息事件（飞书默认行为）
2. 确认应用有群聊相关权限

### Q6: 如何区分不同用户的权限

chunliangclaw 通过飞书消息中的 `open_id`（用户标识）和部门信息来构建 `Principal`，结合 `rbac` 配置实现权限控制。

在 `chunliangclaw.config.json` 中可配置多角色：

```json
{
  "rbac": {
    "roles": [
      {
        "id": "design",
        "name": "设计部",
        "departmentIds": ["od-design-dept-id"],
        "allowedSkills": ["bom", "rag"],
        "permissions": ["bom:read", "bom:write", "kb:read"]
      },
      {
        "id": "procurement",
        "name": "采购部",
        "departmentIds": ["od-procurement-dept-id"],
        "allowedSkills": ["rag"],
        "permissions": ["procurement_order:read", "kb:read"]
      }
    ],
    "defaultRoleId": "design"
  }
}
```

---

## 消息处理流程详解

用户在飞书中发送消息后，chunliangclaw 内部的处理流程如下：

```
1. POST /webhook/feishu 收到飞书事件请求
   ↓
2. [验签] FeishuChannelAdapter.verifySignature()
   使用 Encrypt Key + 请求头中的 timestamp/nonce 做 SHA256 校验
   ↓ 通过
3. [解析] FeishuChannelAdapter.parseMessage()
   提取 chat_id, open_id, message_type, content, media_keys
   转为统一的 ParsedIncomingMessage
   ↓
4. [去重] MessageDeduplicator.isDuplicate(message_id)
   防止飞书重试导致重复处理
   ↓ 非重复
5. [身份] PrincipalResolver.resolve()
   open_id → 查部门映射 → 匹配角色 → 合并权限 → 构建 Principal
   ↓
6. [会话] SessionManager.getOrCreateSession()
   按 feishu:chatId:userId 维度隔离，保持对话上下文
   ↓
7. [编排] AgentOrchestrator.handleMessage()
   ├─ 构建系统提示（含用户角色 + Skill 摘要 + 工具列表）
   ├─ 组装对话历史 + 当前消息
   ├─ 调用 LLM（DeepSeek / 其他）
   ├─ 如果 LLM 返回 tool_calls → 执行工具 → 结果回传 LLM
   ├─ 循环最多 5 轮工具调用
   └─ 得到最终文本回复
   ↓
8. [回复] FeishuChannelAdapter.sendReply()
   POST https://open.feishu.cn/open-apis/im/v1/messages
   使用 tenant_access_token（自动缓存和刷新）
   ↓
9. 返回 HTTP 200 给飞书 ✓
```

---

## 附录：飞书开放平台相关链接

| 资源 | 链接 |
|------|------|
| 开放平台控制台 | https://open.feishu.cn/app |
| 事件订阅指南 | https://open.feishu.cn/document/server-docs/event-subscription-guide |
| 消息事件文档 | https://open.feishu.cn/document/server-docs/im-v1/message/events/receive |
| 发送消息 API | https://open.feishu.cn/document/server-docs/im-v1/message/create |
| 签名校验说明 | https://open.feishu.cn/document/server-docs/event-subscription-guide/event-subscription-configure-/encrypt-key-encryption-configuration-case |
| API 调试工具 | https://open.feishu.cn/api-explorer |
