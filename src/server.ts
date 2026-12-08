import http, { IncomingMessage, ServerResponse } from 'node:http';
import { OAuthManager } from './auth/oauth.js';
import { PoolRouter } from './pool/router.js';
import { AdminGateway, inferPublicBaseUrl, safeEqual } from './protocols/admin.js';
import { McpGateway, McpProfile } from './protocols/mcpServer.js';
import { OpenAiGateway, sendJson, sendOpenAiError } from './protocols/openai.js';
import { StoreManager } from './store.js';
import { FetchLike, UpstreamMcpClient } from './upstream/mcpClient.js';

export interface GatewayAppOptions {
  dataDir?: string;
  host?: string;
  port?: number;
  fetchImpl?: FetchLike;
  imageTtlHours?: number;
  maxCachedImages?: number;
}

export async function createGatewayApp(options?: GatewayAppOptions) {
  const store = new StoreManager(options?.dataDir, {
    imageTtlHours: options?.imageTtlHours,
    maxCachedImages: options?.maxCachedImages
  });
  await store.init();

  const mcpClient = new UpstreamMcpClient({ fetchImpl: options?.fetchImpl });
  const oauth = new OAuthManager(store, mcpClient, { fetchImpl: options?.fetchImpl });
  const router = new PoolRouter(store, mcpClient, oauth);
  const mcpGateway = new McpGateway(store, router);
  const openAiGateway = new OpenAiGateway(router);
  const adminGateway = new AdminGateway(store, router, oauth, mcpGateway);

  const httpServer = http.createServer(async (req, res) => {
    try {
      await routeRequest(req, res, store, mcpGateway, openAiGateway, adminGateway);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = err instanceof RequestError ? err.statusCode : 500;
      const errType = status === 413 || status === 400 ? 'invalid_request_error' : 'api_error';
      if (!res.headersSent) sendOpenAiError(res, status, msg, errType);
      else if (!res.writableEnded) res.end();
    }
  });

  httpServer.requestTimeout = 0;
  httpServer.headersTimeout = 60_000;

  return {
    store,
    oauth,
    router,
    httpServer,
    async start() {
      const host = options?.host || process.env.HOST || '0.0.0.0';
      const port = options?.port ?? (Number(process.env.PORT) || 8788);
      await new Promise<void>((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, host, () => {
          httpServer.off('error', reject);
          resolve();
        });
      });
      const addr = httpServer.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      return { host, port: actualPort };
    },
    async stop() {
      store.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  };
}

async function routeRequest(
  req: IncomingMessage,
  res: ServerResponse,
  store: StoreManager,
  mcpGateway: McpGateway,
  openAiGateway: OpenAiGateway,
  adminGateway: AdminGateway
): Promise<void> {
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname;
  const baseUrl = inferPublicBaseUrl(req, store.getConfig().publicBaseUrl);

  if (pathname === '/health' || pathname === '/') {
    const accounts = store.getAccounts();
    return sendJson(res, 200, {
      ok: true,
      service: 'runable-bridge',
      accounts: accounts.length,
      healthy: accounts.filter((a) => a.status === 'HEALTHY').length,
      upstreamTools: store.getData().upstreamTools.length,
      cachedImages: store.getImageCacheStats().count
    });
  }

  if (
    pathname === '/oauth/callback' ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/api/') ||
    pathname.startsWith('/images/')
  ) {
    const body = req.method === 'POST' ? await readJsonBody(req) : undefined;
    return await adminGateway.handleRequest(req, res, pathname, body);
  }

  // Protected gateway endpoints: /mcp, /v1/*
  if (!isGatewayAuthorized(req, url, store.getConfig().gatewayApiKey)) {
    return sendOpenAiError(res, 401, 'Unauthorized: invalid Gateway API Key', 'authentication_error');
  }

  if (pathname === '/mcp') {
    const profile: McpProfile = url.searchParams.get('profile') === 'full' ? 'full' : 'bridge';
    const body = req.method === 'POST' ? await readJsonBody(req) : undefined;
    return await mcpGateway.handleHttpRequest(req, res, body, profile, baseUrl);
  }

  if (pathname === '/v1/models' && req.method === 'GET') {
    return openAiGateway.handleListModels(res);
  }

  if (pathname === '/v1/images/generations' && req.method === 'POST') {
    const body = await readJsonBody(req);
    return await openAiGateway.handleImageGenerations(res, body, baseUrl);
  }

  if (pathname === '/v1/images/edits' && req.method === 'POST') {
    const body = await readImageEditBody(req);
    return await openAiGateway.handleImageEdits(res, body, baseUrl);
  }

  if (pathname === '/v1/chat/completions' && req.method === 'POST') {
    const body = await readJsonBody(req);
    return await openAiGateway.handleChatCompletions(res, body, baseUrl);
  }

  sendJson(res, 404, { error: `Unknown route: ${pathname}` });
}

function isGatewayAuthorized(req: IncomingMessage, url: URL, expectedKey: string): boolean {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ') && safeEqual(auth.slice(7).trim(), expectedKey)) return true;
  const xKey = req.headers['x-api-key'];
  if (typeof xKey === 'string' && safeEqual(xKey.trim(), expectedKey)) return true;
  const qKey = url.searchParams.get('key');
  if (qKey && safeEqual(qKey.trim(), expectedKey)) return true;
  return false;
}

const MAX_BODY_BYTES = 25 * 1024 * 1024;

class RequestError extends Error {
  constructor(
    readonly statusCode: number,
    message: string
  ) {
    super(message);
  }
}

async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const c of req) {
    const buf = c as Buffer;
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new RequestError(413, `Request body exceeds ${MAX_BODY_BYTES} bytes limit`);
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function parseJsonOrThrow(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new RequestError(400, 'Malformed JSON request body');
  }
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const buf = await readRawBody(req);
  if (buf.length === 0) return undefined;
  const raw = buf.toString('utf8').trim();
  if (!raw) return undefined;
  return parseJsonOrThrow(raw);
}

function inferImageMime(fileName: string, reportedType: string): string {
  const clean = reportedType.toLowerCase().split(';')[0].trim();
  if (clean.startsWith('image/')) return clean;
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/png';
}

async function readImageEditBody(req: IncomingMessage): Promise<unknown> {
  const ct = String(req.headers['content-type'] || '');
  const buf = await readRawBody(req);
  if (!ct.toLowerCase().includes('multipart/form-data')) {
    const raw = buf.toString('utf8').trim();
    return raw ? parseJsonOrThrow(raw) : undefined;
  }

  let fd: FormData;
  try {
    fd = await new Response(new Uint8Array(buf), {
      headers: { 'content-type': ct }
    }).formData();
  } catch {
    throw new RequestError(400, 'Malformed multipart/form-data body');
  }

  const fields: Record<string, unknown> = {};
  const uploadedFiles: Array<{ bytes: Buffer; mimeType: string; filename?: string }> = [];
  const textRefs: string[] = [];

  for (const [key, value] of fd.entries()) {
    if (typeof value === 'string') {
      if (key === 'image' || key === 'image[]' || key === 'images' || key === 'image_url' || key === 'image_urls' || key === 'reference_images') {
        if (value.trim()) textRefs.push(value.trim());
      } else {
        fields[key] = value;
      }
      continue;
    }
    const bytes = Buffer.from(await value.arrayBuffer());
    if (bytes.length > 0 && (key === 'image' || key === 'image[]' || key === 'images' || key === 'reference_images' || key === 'mask')) {
      uploadedFiles.push({
        bytes,
        mimeType: inferImageMime(value.name || '', value.type || ''),
        filename: value.name || undefined
      });
    }
  }

  return {
    ...fields,
    uploadedFiles,
    ...(textRefs.length > 0 ? { reference_images: textRefs } : {})
  };
}
