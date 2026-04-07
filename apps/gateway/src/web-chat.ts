/**
 * Web 聊天 API 路由 + 内嵌 HTML 页面
 * 不依赖任何渠道配置，浏览器访问 http://localhost:3000/ 即可对话
 * 支持文件上传解析物料清单（前端读取文件内容，拼入消息发送给 LLM）
 */

import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { ChannelType, Principal, UnifiedMessage } from '@chunliangclaw/core';
import type { AgentOrchestrator } from './agent-orchestrator.js';

interface ChatRequestBody {
  message: string;
  sessionId?: string;
  /** 附件：文件名 + 文本内容（前端已读取） */
  attachments?: Array<{ fileName: string; content: string; mimeType?: string }>;
}

/**
 * 为 Web 聊天构造一个虚拟 Principal（使用默认角色，不绑定任何渠道）
 */
function makeWebPrincipal(sessionId: string, defaultRoleId: string, roles: Array<{
  id: string; name: string; departmentIds: string[]; allowedSkills: string[]; permissions: string[];
}>): Principal {
  const matchedRole = roles.find((r) => r.id === defaultRoleId) ?? roles[0];
  const resolvedRoles = matchedRole
    ? [{
        id: matchedRole.id,
        name: matchedRole.name,
        allowedSkills: matchedRole.allowedSkills,
        permissions: matchedRole.permissions,
      }]
    : [];
  const permissions = resolvedRoles.flatMap((r) => r.permissions);
  return {
    channel: 'feishu' as ChannelType,
    externalUserId: `web-${sessionId}`,
    tenantId: 'web',
    departmentIds: [],
    roles: resolvedRoles,
    permissions: [...new Set(permissions)],
  };
}

/**
 * 将附件内容拼入消息文本（让 LLM 一起看到文件内容）
 */
function buildMessageWithAttachments(text: string, attachments?: ChatRequestBody['attachments']): string {
  if (!attachments?.length) return text;

  const parts: string[] = [];
  if (text.trim()) parts.push(text.trim());

  for (const att of attachments) {
    parts.push(`\n--- 附件: ${att.fileName} ---\n${att.content}\n--- 附件结束 ---`);
  }

  return parts.join('\n');
}

/**
 * 注册 Web 聊天相关路由
 */
export function registerWebChatRoutes(
  app: FastifyInstance,
  orchestrator: AgentOrchestrator,
  rbacConfig: { roles: Array<{ id: string; name: string; departmentIds: string[]; allowedSkills: string[]; permissions: string[] }>; defaultRoleId: string },
): void {
  /** GET / — 返回聊天页面 */
  app.get('/', async (_request: FastifyRequest, reply: FastifyReply) => {
    await reply.type('text/html; charset=utf-8').send(chatPageHtml());
  });

  /** POST /api/chat — 发送消息（可带附件文本）并获取回复 */
  app.post('/api/chat', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as ChatRequestBody;
    const hasText = !!body?.message?.trim();
    const hasAttachments = !!(body?.attachments?.length);

    if (!hasText && !hasAttachments) {
      await reply.code(400).send({ error: '消息或附件不能同时为空' });
      return;
    }

    const sessionId = body.sessionId || randomUUID();
    const principal = makeWebPrincipal(sessionId, rbacConfig.defaultRoleId, rbacConfig.roles);
    const fullText = buildMessageWithAttachments(body.message || '', body.attachments);

    const message: UnifiedMessage = {
      id: randomUUID(),
      channel: 'feishu' as ChannelType,
      platformMessageId: `web-${randomUUID()}`,
      principal,
      sessionId: `web:web-chat:web-${sessionId}`,
      type: 'text',
      text: fullText,
      timestamp: Date.now(),
      metadata: { chatId: 'web-chat', source: 'web' },
    };

    try {
      const replyText = await orchestrator.handleMessage(message);
      await reply.send({ reply: replyText, sessionId });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      request.log.error({ err: e }, 'Web chat 处理失败');
      await reply.code(500).send({ error: msg });
    }
  });
}

/**
 * 内嵌的聊天页面 HTML（含文件上传、拖拽、预览）
 */
function chatPageHtml(): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>chunliangclaw — BOM 助手</title>
<style>
  :root {
    --bg: #f7f8fa;
    --chat-bg: #ffffff;
    --user-bg: #1a73e8;
    --user-text: #fff;
    --bot-bg: #f0f2f5;
    --bot-text: #1d1d1f;
    --border: #e5e7eb;
    --input-bg: #ffffff;
    --shadow: rgba(0,0,0,.08);
    --accent: #1a73e8;
    --danger: #e53935;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #1a1a2e;
      --chat-bg: #16213e;
      --user-bg: #0f3460;
      --user-text: #e0e0e0;
      --bot-bg: #1a1a2e;
      --bot-text: #e0e0e0;
      --border: #2a2a4a;
      --input-bg: #16213e;
      --shadow: rgba(0,0,0,.3);
      --accent: #4a90d9;
      --danger: #ef5350;
    }
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    background: var(--bg);
    height: 100vh;
    display: flex;
    flex-direction: column;
  }
  header {
    background: var(--chat-bg);
    border-bottom: 1px solid var(--border);
    padding: 16px 24px;
    display: flex;
    align-items: center;
    gap: 12px;
    box-shadow: 0 1px 3px var(--shadow);
  }
  header .logo {
    width: 36px; height: 36px;
    border-radius: 8px;
    background: var(--accent);
    display: flex; align-items: center; justify-content: center;
    color: #fff; font-weight: 700; font-size: 18px;
  }
  header h1 { font-size: 18px; font-weight: 600; color: var(--bot-text); }
  header .subtitle { font-size: 12px; color: #888; margin-left: auto; }

  #chat-container {
    flex: 1;
    overflow-y: auto;
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  #chat-container.drag-over {
    background: rgba(26,115,232,.06);
    outline: 2px dashed var(--accent);
    outline-offset: -8px;
  }
  .msg {
    max-width: 720px;
    display: flex;
    gap: 10px;
    animation: fadeIn .25s ease;
  }
  @keyframes fadeIn {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: translateY(0); }
  }
  .msg.user { align-self: flex-end; flex-direction: row-reverse; }
  .msg.bot  { align-self: flex-start; }
  .msg .avatar {
    width: 32px; height: 32px; border-radius: 50%;
    display: flex; align-items: center; justify-content: center;
    font-size: 14px; font-weight: 600; flex-shrink: 0;
  }
  .msg.user .avatar { background: var(--user-bg); color: var(--user-text); }
  .msg.bot  .avatar { background: var(--bot-bg); color: var(--accent); border: 1px solid var(--border); }
  .msg .bubble {
    padding: 10px 16px;
    border-radius: 16px;
    line-height: 1.6;
    font-size: 14px;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .msg.user .bubble {
    background: var(--user-bg);
    color: var(--user-text);
    border-bottom-right-radius: 4px;
  }
  .msg.bot .bubble {
    background: var(--bot-bg);
    color: var(--bot-text);
    border-bottom-left-radius: 4px;
    box-shadow: 0 1px 2px var(--shadow);
  }
  .msg.bot .bubble.thinking { color: #999; font-style: italic; }

  /* 文件预览条 */
  #file-preview {
    display: none;
    background: var(--chat-bg);
    border-top: 1px solid var(--border);
    padding: 8px 24px;
    gap: 8px;
    flex-wrap: wrap;
  }
  #file-preview.has-files { display: flex; }
  .file-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: var(--bot-bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 6px 12px;
    font-size: 13px;
    color: var(--bot-text);
    animation: fadeIn .2s ease;
  }
  .file-chip .file-icon { font-size: 16px; }
  .file-chip .file-name { max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .file-chip .file-size { color: #888; font-size: 11px; }
  .file-chip .remove-file {
    cursor: pointer;
    color: var(--danger);
    font-size: 16px;
    line-height: 1;
    margin-left: 2px;
  }
  .file-chip .remove-file:hover { opacity: .7; }

  #input-area {
    background: var(--chat-bg);
    border-top: 1px solid var(--border);
    padding: 16px 24px;
    display: flex;
    gap: 12px;
    align-items: flex-end;
  }
  #attach-btn {
    width: 44px; height: 44px;
    border-radius: 50%;
    border: 1px solid var(--border);
    background: var(--input-bg);
    color: var(--bot-text);
    cursor: pointer;
    display: flex; align-items: center; justify-content: center;
    transition: background .15s, border-color .15s;
    flex-shrink: 0;
  }
  #attach-btn:hover { border-color: var(--accent); color: var(--accent); }
  #attach-btn svg { width: 20px; height: 20px; }
  #msg-input {
    flex: 1;
    resize: none;
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 12px 16px;
    font-size: 14px;
    font-family: inherit;
    background: var(--input-bg);
    color: var(--bot-text);
    outline: none;
    min-height: 44px;
    max-height: 160px;
    transition: border-color .15s;
  }
  #msg-input:focus { border-color: var(--accent); }
  #send-btn {
    width: 44px; height: 44px;
    border-radius: 50%;
    border: none;
    background: var(--accent);
    color: #fff;
    cursor: pointer;
    display: flex; align-items: center; justify-content: center;
    transition: opacity .15s;
    flex-shrink: 0;
  }
  #send-btn:disabled { opacity: .4; cursor: not-allowed; }
  #send-btn svg { width: 20px; height: 20px; }
  .welcome {
    text-align: center;
    color: #888;
    padding: 40px 20px;
    line-height: 1.8;
  }
  .welcome h2 { color: var(--bot-text); margin-bottom: 8px; font-size: 20px; }
  .welcome .tips { font-size: 13px; margin-top: 16px; }
  .welcome .tips span {
    display: inline-block;
    background: var(--bot-bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 6px 14px;
    margin: 4px;
    cursor: pointer;
    transition: background .15s;
    color: var(--bot-text);
  }
  .welcome .tips span:hover { background: var(--border); }

  /* 拖拽遮罩 */
  #drop-overlay {
    display: none;
    position: fixed; inset: 0;
    background: rgba(26,115,232,.12);
    z-index: 100;
    align-items: center;
    justify-content: center;
    pointer-events: none;
  }
  #drop-overlay.visible { display: flex; }
  #drop-overlay .label {
    background: var(--accent);
    color: #fff;
    padding: 20px 40px;
    border-radius: 16px;
    font-size: 18px;
    font-weight: 600;
    box-shadow: 0 4px 24px rgba(0,0,0,.15);
  }
</style>
</head>
<body>
<header>
  <div class="logo">C</div>
  <h1>chunliangclaw BOM 助手</h1>
  <span class="subtitle">Web 调试控制台</span>
</header>

<div id="drop-overlay"><div class="label">松开即可上传文件</div></div>

<div id="chat-container">
  <div class="welcome">
    <h2>欢迎使用 chunliangclaw</h2>
    <p>我是 BOM 物料清单助手，可以帮你解析物料、计算用量、查询知识库。</p>
    <p style="margin-top:8px;font-size:13px;color:#999">支持上传 Excel (.xlsx/.xls) / .csv / .txt / .json 文件，或直接拖拽文件到窗口</p>
    <div class="tips">试试发送：
      <span onclick="quickSend(this)">帮我解析物料清单</span>
      <span onclick="quickSend(this)">计算一下用量</span>
      <span onclick="quickSend(this)">你有什么功能？</span>
    </div>
  </div>
</div>

<div id="file-preview"></div>

<div id="input-area">
  <button id="attach-btn" title="上传文件">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path>
    </svg>
  </button>
  <input type="file" id="file-input" multiple accept=".txt,.csv,.json,.md,.tsv,.xml,.log,.ini,.yaml,.yml,.xlsx,.xls" style="display:none">
  <textarea id="msg-input" rows="1" placeholder="输入消息… (Enter 发送, Shift+Enter 换行)" autocomplete="off"></textarea>
  <button id="send-btn" title="发送">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <line x1="22" y1="2" x2="11" y2="13"></line>
      <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
    </svg>
  </button>
</div>

<!-- SheetJS：浏览器端解析 Excel (.xlsx/.xls) 为 CSV -->
<script src="https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js"></script>
<script>
const chatEl = document.getElementById('chat-container');
const inputEl = document.getElementById('msg-input');
const sendBtn = document.getElementById('send-btn');
const attachBtn = document.getElementById('attach-btn');
const fileInput = document.getElementById('file-input');
const filePreview = document.getElementById('file-preview');
const dropOverlay = document.getElementById('drop-overlay');

let sessionId = null;
let busy = false;
let pendingFiles = []; // { fileName, content, size }

// ---- 文件处理 ----
attachBtn.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  handleFiles(fileInput.files);
  fileInput.value = '';
});

function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(1) + ' MB';
}

function fileIcon(name) {
  const ext = name.split('.').pop().toLowerCase();
  const icons = { csv: '📊', json: '📋', txt: '📄', md: '📝', xlsx: '📗', xls: '📗', xml: '📰', yaml: '⚙️', yml: '⚙️' };
  return icons[ext] || '📎';
}

const EXCEL_EXTS = new Set(['xlsx', 'xls']);

function getExt(name) {
  return (name.split('.').pop() || '').toLowerCase();
}

async function handleFiles(fileList) {
  for (const file of fileList) {
    if (file.size > 10 * 1024 * 1024) {
      alert('文件 ' + file.name + ' 超过 10MB 限制，已跳过');
      continue;
    }
    try {
      const ext = getExt(file.name);
      let content;
      if (EXCEL_EXTS.has(ext)) {
        content = await readExcelAsCSV(file);
      } else {
        content = await readFileAsText(file);
      }
      if (content.length > 200000) {
        content = content.slice(0, 200000) + '\\n... (内容过长，已截断前 200000 字符)';
      }
      pendingFiles.push({ fileName: file.name, content, size: file.size });
    } catch (e) {
      alert('无法读取文件 ' + file.name + ': ' + e.message);
    }
  }
  renderFilePreview();
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('读取失败'));
    reader.readAsText(file, 'UTF-8');
  });
}

function readFileAsArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('读取失败'));
    reader.readAsArrayBuffer(file);
  });
}

async function readExcelAsCSV(file) {
  if (typeof XLSX === 'undefined') {
    throw new Error('Excel 解析库未加载，请刷新页面重试');
  }
  const ab = await readFileAsArrayBuffer(file);
  const wb = XLSX.read(ab, { type: 'array' });
  const parts = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const csv = XLSX.utils.sheet_to_csv(ws);
    if (csv.trim()) {
      if (wb.SheetNames.length > 1) {
        parts.push('=== Sheet: ' + name + ' ===\\n' + csv);
      } else {
        parts.push(csv);
      }
    }
  }
  return parts.join('\\n\\n') || '(空工作簿)';
}

function renderFilePreview() {
  filePreview.innerHTML = '';
  if (pendingFiles.length === 0) {
    filePreview.classList.remove('has-files');
    return;
  }
  filePreview.classList.add('has-files');
  pendingFiles.forEach((f, i) => {
    const chip = document.createElement('div');
    chip.className = 'file-chip';
    chip.innerHTML =
      '<span class="file-icon">' + fileIcon(f.fileName) + '</span>' +
      '<span class="file-name">' + escapeHtml(f.fileName) + '</span>' +
      '<span class="file-size">(' + formatSize(f.size) + ')</span>' +
      '<span class="remove-file" data-idx="' + i + '">✕</span>';
    chip.querySelector('.remove-file').addEventListener('click', () => {
      pendingFiles.splice(i, 1);
      renderFilePreview();
    });
    filePreview.appendChild(chip);
  });
}

// ---- 拖拽上传 ----
let dragCounter = 0;
document.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragCounter++;
  dropOverlay.classList.add('visible');
});
document.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dragCounter--;
  if (dragCounter <= 0) { dragCounter = 0; dropOverlay.classList.remove('visible'); }
});
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  dragCounter = 0;
  dropOverlay.classList.remove('visible');
  if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
});

// ---- 输入与发送 ----
function autoResize() {
  inputEl.style.height = 'auto';
  inputEl.style.height = Math.min(inputEl.scrollHeight, 160) + 'px';
}
inputEl.addEventListener('input', autoResize);
inputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
});
sendBtn.addEventListener('click', send);

function quickSend(el) {
  inputEl.value = el.textContent;
  send();
}

function appendMsg(role, text, extra) {
  const welcome = chatEl.querySelector('.welcome');
  if (welcome) welcome.remove();

  const div = document.createElement('div');
  div.className = 'msg ' + role;
  const avatarChar = role === 'user' ? 'U' : 'C';
  let html = '<div class="avatar">' + avatarChar + '</div><div class="bubble">';
  if (extra) html += '<div style="margin-bottom:6px">' + extra + '</div>';
  html += escapeHtml(text) + '</div>';
  div.innerHTML = html;
  chatEl.appendChild(div);
  chatEl.scrollTop = chatEl.scrollHeight;
  return div;
}

function escapeHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

async function send() {
  const text = inputEl.value.trim();
  const files = [...pendingFiles];
  if ((!text && files.length === 0) || busy) return;

  busy = true;
  sendBtn.disabled = true;
  inputEl.value = '';
  autoResize();
  pendingFiles = [];
  renderFilePreview();

  // 用户消息展示
  let displayText = text;
  let extraHtml = '';
  if (files.length > 0) {
    const names = files.map(f => fileIcon(f.fileName) + ' ' + f.fileName).join('、');
    extraHtml = '<span style="font-size:12px;opacity:.8">📎 ' + escapeHtml(names) + '</span>';
    if (!displayText) displayText = '请帮我解析这些文件中的物料清单';
  }
  appendMsg('user', displayText, extraHtml);

  const thinkDiv = appendMsg('bot', '思考中…');
  thinkDiv.querySelector('.bubble').classList.add('thinking');

  // 构造请求：如果有文件但没有文字，自动添加解析指令
  let msgToSend = text;
  if (files.length > 0 && !text) {
    msgToSend = '请帮我解析以下附件中的物料清单，提取所有物料信息并计算用量。';
  } else if (files.length > 0 && text) {
    msgToSend = text;
  }

  const body = {
    message: msgToSend,
    sessionId,
    attachments: files.length > 0 ? files.map(f => ({ fileName: f.fileName, content: f.content })) : undefined,
  };

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '请求失败');
    sessionId = data.sessionId;
    thinkDiv.querySelector('.bubble').textContent = data.reply;
    thinkDiv.querySelector('.bubble').classList.remove('thinking');
  } catch (e) {
    thinkDiv.querySelector('.bubble').textContent = '出错了: ' + e.message;
    thinkDiv.querySelector('.bubble').classList.remove('thinking');
  } finally {
    busy = false;
    sendBtn.disabled = false;
    inputEl.focus();
    chatEl.scrollTop = chatEl.scrollHeight;
  }
}
inputEl.focus();
</script>
</body>
</html>`;
}
