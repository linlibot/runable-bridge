import crypto from 'node:crypto';
import { IncomingMessage, ServerResponse } from 'node:http';
import { OAuthManager } from '../auth/oauth.js';
import { PoolRouter } from '../pool/router.js';
import { StoreManager } from '../store.js';
import { McpGateway } from './mcpServer.js';
import { sendJson } from './openai.js';

const COOKIE_NAME = 'rmb_admin_session';

export class AdminGateway {
  constructor(
    private readonly store: StoreManager,
    private readonly router: PoolRouter,
    private readonly oauth: OAuthManager,
    private readonly mcpGateway: McpGateway
  ) {}

  isAuthenticated(req: IncomingMessage): boolean {
    const cfg = this.store.getConfig();
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ') && safeEqual(auth.slice(7).trim(), cfg.adminPassword)) {
      return true;
    }
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[COOKIE_NAME];
    if (!token) return false;
    return verifySessionToken(token, cfg.sessionSecret);
  }

  async handleRequest(req: IncomingMessage, res: ServerResponse, pathname: string, body: unknown): Promise<void> {
    if (pathname === '/oauth/callback' && req.method === 'GET') {
      return await this.handleOAuthCallback(req, res);
    }

    if (pathname.startsWith('/images/') && req.method === 'GET') {
      const id = pathname.slice('/images/'.length);
      const found = await this.store.readImage(id);
      if (!found) {
        return sendJson(res, 404, { error: 'Image not found' });
      }
      res.writeHead(200, {
        'Content-Type': found.record.mimeType,
        'Content-Length': String(found.bytes.length),
        'Cache-Control': 'public, max-age=86400'
      });
      res.end(found.bytes);
      return;
    }

    if (pathname === '/admin' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderAdminHtml());
      return;
    }

    if (pathname === '/admin/api/login' && req.method === 'POST') {
      const pw = body && typeof body === 'object' ? String((body as Record<string, unknown>).password ?? '') : '';
      const cfg = this.store.getConfig();
      if (!safeEqual(pw, cfg.adminPassword)) {
        return sendJson(res, 401, { ok: false, error: 'Invalid admin password' });
      }
      const token = signSessionToken(cfg.sessionSecret);
      res.setHeader('Set-Cookie', `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800`);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/admin/api/logout' && req.method === 'POST') {
      res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
      return sendJson(res, 200, { ok: true });
    }

    if (!this.isAuthenticated(req)) {
      return sendJson(res, 401, { ok: false, error: 'Admin authentication required' });
    }

    const baseUrl = inferPublicBaseUrl(req, this.store.getConfig().publicBaseUrl);

    if (pathname === '/admin/api/state' && req.method === 'GET') {
      const pool = await this.mcpGateway.buildPoolStatus();
      return sendJson(res, 200, {
        ok: true,
        baseUrl,
        gatewayApiKey: this.store.getConfig().gatewayApiKey,
        defaultOAuthRedirectUri: `${baseUrl}/oauth/callback`,
        nextAlias: this.nextAlias(),
        upstreamTools: this.store.getData().upstreamTools,
        upstreamToolsUpdatedAt: this.store.getData().upstreamToolsUpdatedAt ?? null,
        pool
      });
    }

    if (pathname === '/admin/api/oauth/start' && req.method === 'POST') {
      try {
        const obj = (body ?? {}) as Record<string, unknown>;
        const alias = String(obj.alias ?? '').trim() || this.nextAlias();
        const redirectUri = typeof obj.redirectUri === 'string' && obj.redirectUri.trim() ? obj.redirectUri.trim() : `${baseUrl}/oauth/callback`;
        const flow = await this.oauth.startOAuthFlow(alias, redirectUri);
        return sendJson(res, 200, { ok: true, alias, ...flow });
      } catch (err: unknown) {
        return sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (pathname === '/admin/api/oauth/complete' && req.method === 'POST') {
      try {
        const obj = (body ?? {}) as Record<string, unknown>;
        const account = await this.oauth.completeOAuthFlow({
          callbackUrl: typeof obj.callbackUrl === 'string' ? obj.callbackUrl : undefined,
          state: typeof obj.state === 'string' ? obj.state : undefined,
          code: typeof obj.code === 'string' ? obj.code : undefined
        });
        return sendJson(res, 200, { ok: true, account: { alias: account.alias, email: account.email, status: account.status } });
      } catch (err: unknown) {
        return sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (pathname === '/admin/api/account/import' && req.method === 'POST') {
      try {
        const obj = (body ?? {}) as Record<string, unknown>;
        const account = await this.oauth.importDirectToken({
          alias: String(obj.alias ?? '').trim() || this.nextAlias(),
          accessToken: String(obj.accessToken ?? ''),
          refreshToken: typeof obj.refreshToken === 'string' ? obj.refreshToken : undefined,
          clientId: typeof obj.clientId === 'string' ? obj.clientId : undefined
        });
        return sendJson(res, 200, { ok: true, account: { alias: account.alias, email: account.email, status: account.status } });
      } catch (err: unknown) {
        return sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (pathname === '/admin/api/tools/refresh' && req.method === 'POST') {
      try {
        const tools = await this.router.inspectUpstreamTools();
        return sendJson(res, 200, { ok: true, tools });
      } catch (err: unknown) {
        return sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (pathname === '/admin/api/test-image' && req.method === 'POST') {
      try {
        const obj = (body ?? {}) as Record<string, unknown>;
        const prompt = String(obj.prompt ?? '').trim();
        if (!prompt) throw new Error('prompt is required');
        const out = await this.router.generateImage({ prompt, baseUrl });
        return sendJson(res, 200, { ok: true, result: out });
      } catch (err: unknown) {
        return sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (pathname === '/admin/api/account/delete' && req.method === 'POST') {
      const obj = (body ?? {}) as Record<string, unknown>;
      const alias = String(obj.alias ?? '').trim();
      await this.store.mutate((d) => {
        d.accounts = d.accounts.filter((a) => a.alias !== alias);
      });
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { ok: false, error: 'Not found' });
  }

  private async handleOAuthCallback(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const fullUrl = new URL(req.url || '/', 'http://localhost');
      const err = fullUrl.searchParams.get('error');
      if (err) {
        throw new Error(`${err}: ${fullUrl.searchParams.get('error_description') || ''}`.trim());
      }
      const code = fullUrl.searchParams.get('code') || '';
      const state = fullUrl.searchParams.get('state') || '';
      const account = await this.oauth.completeOAuthFlow({ code, state });

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><body style="font-family:sans-serif;background:#0f172a;color:#e2e8f0;padding:40px">
        <h2>Runable 账号授权成功</h2>
        <p>别名：<b>${escapeHtml(account.alias)}</b> | 邮箱：<b>${escapeHtml(account.email || '-')}</b></p>
        <p>已抓取上游工具数：<b>${this.store.getData().upstreamTools.length}</b></p>
        <p><a href="/admin" style="color:#38bdf8">返回管理台 (/admin)</a></p>
      </body></html>`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><body style="font-family:sans-serif;background:#0f172a;color:#fecaca;padding:40px">
        <h2>Runable 授权失败</h2>
        <pre>${escapeHtml(msg)}</pre>
        <p><a href="/admin" style="color:#38bdf8">返回管理台 (/admin)</a></p>
      </body></html>`);
    }
  }

  private nextAlias(): string {
    const existing = new Set(this.store.getAccounts().map((a) => a.alias));
    let n = 1;
    while (existing.has(`runable-${n}`)) n++;
    return `runable-${n}`;
  }
}

export function inferPublicBaseUrl(req: IncomingMessage, configured?: string): string {
  if (configured) return configured.replace(/\/$/, '');
  const protoHeader = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
  const hostHeader = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() || req.headers.host || '127.0.0.1:8788';
  const proto = protoHeader || (hostHeader.includes('.sandboxes-cloud.docker.com') ? 'https' : 'http');
  return `${proto}://${hostHeader}`;
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function parseCookies(raw?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

function signSessionToken(secret: string): string {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + 7 * 86400_000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string, secret: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const expected = crypto.createHmac('sha256', secret).update(parts[0]).digest('base64url');
  if (!safeEqual(parts[1], expected)) return false;
  try {
    const obj = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as { exp?: number };
    return Boolean(obj.exp && obj.exp > Date.now());
  } catch {
    return false;
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

function renderAdminHtml(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>Runable Bridge 管理台</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0b1220; color: #e2e8f0; max-width: 960px; margin: 32px auto; padding: 0 16px; }
    .card { background: #111a2e; border: 1px solid #24324f; border-radius: 10px; padding: 18px; margin-bottom: 18px; }
    input, textarea { width: 100%; box-sizing: border-box; background: #0b1220; color: #e2e8f0; border: 1px solid #334155; border-radius: 6px; padding: 8px 10px; margin: 6px 0 12px; }
    button { background: #2563eb; color: #fff; border: 0; border-radius: 6px; padding: 9px 14px; cursor: pointer; font-weight: 600; margin-right: 8px; }
    button.sec { background: #334155; }
    button.red { background: #dc2626; }
    pre { background: #060a14; padding: 12px; border-radius: 8px; overflow: auto; font-size: 12px; border: 1px solid #1e293b; }
    .hidden { display: none; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { border-bottom: 1px solid #1e293b; padding: 8px; text-align: left; }
    code { background: #1e293b; padding: 2px 6px; border-radius: 4px; }
  </style>
</head>
<body>
  <h1>Runable Bridge Console</h1>
  <div id="loginBox" class="card">
    <h3>管理员登录</h3>
    <input id="pw" type="password" placeholder="输入 Admin Password" />
    <button onclick="login()">登录</button>
    <div id="loginMsg"></div>
  </div>
  <div id="app" class="hidden">
    <div class="card">
      <h3>接入配置（Antigravity MCP & OpenAI / New API）</h3>
      <div>MCP URL: <code id="mcpUrl"></code></div>
      <div style="margin-top:6px">OpenAI Base URL: <code id="oaiUrl"></code></div>
      <div style="margin-top:6px">Gateway API Key: <code id="apiKey"></code></div>
    </div>
    <div class="card">
      <h3>连接 Runable 账号 (OAuth 2.1)</h3>
      <input id="alias" placeholder="账号别名 (留空自动生成 runable-1)" />
      <button onclick="startOAuth()">打开 Runable 授权页面</button>
      <button class="sec" onclick="refreshState()">刷新状态</button>
      <div id="oauthBox" style="margin-top:10px"></div>
      <div style="margin-top:12px">
        <input id="cbUrl" placeholder="如未自动跳回，可粘贴回调完整 URL (?code=...&state=...)" />
        <button class="sec" onclick="completeOAuth()">手动完成回调</button>
      </div>
    </div>
    <div class="card">
      <h3>已连接账号池</h3>
      <table><thead><tr><th>别名</th><th>邮箱</th><th>状态</th><th>成功/失败</th><th>操作</th></tr></thead><tbody id="accBody"></tbody></table>
    </div>
    <div class="card">
      <h3>上游 Runable MCP Tools (<span id="toolCount">0</span>)</h3>
      <button class="sec" onclick="refreshTools()">重新拉取 tools/list</button>
      <pre id="toolsPre">[]</pre>
    </div>
    <div class="card">
      <h3>快速测试生图</h3>
      <input id="testPrompt" placeholder="例如：A serene cyberpunk Kyoto street in rain, cinematic lighting" />
      <button onclick="testImage()">运行生图测试</button>
      <pre id="testOut"></pre>
      <div id="testImg"></div>
    </div>
  </div>
  <script>
    async function api(url, method='GET', body=null) {
      const r = await fetch(url, { method, headers: body ? {'Content-Type':'application/json'} : {}, body: body ? JSON.stringify(body) : null });
      return { status: r.status, data: await r.json() };
    }
    async function login() {
      const r = await api('/admin/api/login', 'POST', { password: document.getElementById('pw').value });
      if (r.data.ok) { await refreshState(); } else { document.getElementById('loginMsg').textContent = r.data.error; }
    }
    async function refreshState() {
      const r = await api('/admin/api/state');
      if (r.status === 401) { document.getElementById('loginBox').classList.remove('hidden'); document.getElementById('app').classList.add('hidden'); return; }
      document.getElementById('loginBox').classList.add('hidden');
      document.getElementById('app').classList.remove('hidden');
      const d = r.data;
      document.getElementById('mcpUrl').textContent = d.baseUrl + '/mcp';
      document.getElementById('oaiUrl').textContent = d.baseUrl + '/v1';
      document.getElementById('apiKey').textContent = d.gatewayApiKey;
      document.getElementById('toolCount').textContent = d.upstreamTools.length;
      document.getElementById('toolsPre').textContent = JSON.stringify(d.upstreamTools, null, 2);
      const tbody = document.getElementById('accBody');
      tbody.innerHTML = '';
      for (const a of d.pool.accounts) {
        const tr = document.createElement('tr');
        const cells = [a.alias, a.email || '-', a.status, a.successCount + '/' + a.errorCount];
        for (const text of cells) {
          const td = document.createElement('td');
          td.textContent = String(text);
          tr.appendChild(td);
        }
        const actionTd = document.createElement('td');
        const delBtn = document.createElement('button');
        delBtn.className = 'red';
        delBtn.textContent = '删除';
        delBtn.addEventListener('click', () => delAcc(a.alias));
        actionTd.appendChild(delBtn);
        tr.appendChild(actionTd);
        tbody.appendChild(tr);
      }
    }
    async function startOAuth() {
      const r = await api('/admin/api/oauth/start', 'POST', { alias: document.getElementById('alias').value });
      if (r.data.ok) {
        document.getElementById('oauthBox').innerHTML = '请在新窗口完成登录与授权：<a target="_blank" style="color:#38bdf8" href="'+r.data.authorizeUrl+'">点击前往 Runable 授权</a>';
        window.open(r.data.authorizeUrl, '_blank');
      } else alert(r.data.error);
    }
    async function completeOAuth() {
      const r = await api('/admin/api/oauth/complete', 'POST', { callbackUrl: document.getElementById('cbUrl').value });
      if (r.data.ok) { alert('授权成功'); await refreshState(); } else alert(r.data.error);
    }
    async function refreshTools() {
      const r = await api('/admin/api/tools/refresh', 'POST', {});
      if (r.data.ok) await refreshState(); else alert(r.data.error);
    }
    async function delAcc(alias) {
      await api('/admin/api/account/delete', 'POST', { alias });
      await refreshState();
    }
    async function testImage() {
      document.getElementById('testOut').textContent = '生成中...';
      document.getElementById('testImg').innerHTML = '';
      const r = await api('/admin/api/test-image', 'POST', { prompt: document.getElementById('testPrompt').value });
      document.getElementById('testOut').textContent = JSON.stringify(r.data, null, 2);
      if (r.data.ok && r.data.result.images.length) {
        document.getElementById('testImg').innerHTML = r.data.result.images.map(i => '<img src="'+i.url+'" style="max-width:480px;margin-top:10px;border-radius:8px"/>').join('');
      }
    }
    refreshState();
  </script>
</body>
</html>`;
}
