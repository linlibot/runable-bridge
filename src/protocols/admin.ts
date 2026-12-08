import crypto from 'node:crypto';
import { IncomingMessage, ServerResponse } from 'node:http';
import { OAuthManager } from '../auth/oauth.js';
import {
  ALL_RUNABLE_EXPOSED_MODEL_IDS,
  RUNABLE_IMAGE_MODEL_SPECS,
  RUNABLE_SUPPORTED_ASPECT_RATIOS
} from '../models.js';
import { PoolRouter } from '../pool/router.js';
import { StoreManager } from '../store.js';
import { AccountTier } from '../types.js';
import { renderAdminHtml } from './adminUi.js';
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

    if (pathname.startsWith('/images/') && (req.method === 'GET' || req.method === 'HEAD')) {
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
      res.end(req.method === 'HEAD' ? undefined : found.bytes);
      return;
    }

    if (pathname === '/admin' && (req.method === 'GET' || req.method === 'HEAD')) {
      const html = renderAdminHtml();
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(req.method === 'HEAD' ? undefined : html);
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
        cache: this.store.getImageCacheStats(),
        recentImages: this.store.listRecentImages(8).map((img) => ({
          id: img.id,
          url: `${baseUrl}/images/${img.id}`,
          mimeType: img.mimeType,
          sizeBytes: img.sizeBytes,
          createdAt: img.createdAt
        })),
        models: {
          allIds: ALL_RUNABLE_EXPOSED_MODEL_IDS,
          specs: RUNABLE_IMAGE_MODEL_SPECS,
          aspectRatios: RUNABLE_SUPPORTED_ASPECT_RATIOS
        },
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
        const referenceImages = Array.isArray(obj.referenceImages)
          ? obj.referenceImages.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          : undefined;
        const out = await this.router.generateImage({
          prompt,
          model: typeof obj.model === 'string' && obj.model.trim() ? obj.model.trim() : undefined,
          aspectRatio: typeof obj.aspectRatio === 'string' && obj.aspectRatio.trim() ? obj.aspectRatio.trim() : undefined,
          size: typeof obj.size === 'string' && obj.size.trim() ? obj.size.trim() : undefined,
          referenceImages,
          baseUrl
        });
        return sendJson(res, 200, { ok: true, result: out });
      } catch (err: unknown) {
        return sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (pathname === '/admin/api/pool/control' && req.method === 'POST') {
      try {
        const obj = (body ?? {}) as Record<string, unknown>;
        const out = await this.mcpGateway.handlePoolControl(obj);
        return sendJson(res, 200, out);
      } catch (err: unknown) {
        return sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (pathname === '/admin/api/cache/prune' && req.method === 'POST') {
      try {
        const obj = (body ?? {}) as Record<string, unknown>;
        const stats = await this.store.pruneExpiredImages({ clearAll: obj.clearAll === true });
        return sendJson(res, 200, { ok: true, ...stats });
      } catch (err: unknown) {
        return sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (pathname === '/admin/api/account/quota' && req.method === 'POST') {
      try {
        const obj = (body ?? {}) as Record<string, unknown>;
        const alias = String(obj.alias ?? '').trim();
        const tier =
          obj.tier === 'free' || obj.tier === 'pro' || obj.tier === 'max' || obj.tier === 'custom'
            ? (obj.tier as AccountTier)
            : undefined;
        const parseOptNum = (v: unknown) =>
          v === '' || v === undefined ? undefined : v === null ? null : Number(v);
        const dailyLimit = parseOptNum(obj.dailyLimit);
        const monthlyLimit = parseOptNum(obj.monthlyLimit);
        const estCreditsPerImage = parseOptNum(obj.estCreditsPerImage);
        const remainingCredits = parseOptNum(obj.remainingCredits);

        await this.router.updateAccountQuota(alias, {
          tier,
          dailyLimit: typeof dailyLimit === 'number' ? dailyLimit : undefined,
          monthlyLimit: typeof monthlyLimit === 'number' ? monthlyLimit : undefined,
          estCreditsPerImage: typeof estCreditsPerImage === 'number' ? estCreditsPerImage : undefined,
          remainingCredits: remainingCredits === null || typeof remainingCredits === 'number' ? remainingCredits : undefined
        });
        return sendJson(res, 200, { ok: true, alias });
      } catch (err: unknown) {
        return sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (pathname === '/admin/api/account/tasks' && req.method === 'POST') {
      try {
        const obj = (body ?? {}) as Record<string, unknown>;
        const alias = String(obj.alias ?? '').trim();
        const limit = typeof obj.limit === 'number' ? obj.limit : 10;
        const out = await this.router.inspectAccountTasks(alias, limit);
        return sendJson(res, 200, { ok: true, ...out });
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
