import { McpToolDefinition } from '../types.js';

export type FetchLike = typeof fetch;

export interface ResourceLinkItem {
  name?: string;
  uri: string;
  mimeType?: string;
}

export interface ToolCallResult {
  raw: Record<string, unknown>;
  text: string;
  structuredContent?: Record<string, unknown>;
  images: Array<{ data: string; mimeType: string }>;
  resourceLinks: ResourceLinkItem[];
  isError: boolean;
}

export class UpstreamError extends Error {
  readonly httpStatus?: number;
  readonly wwwAuthenticate?: string;
  readonly retryAfter?: string;

  constructor(
    message: string,
    options?: {
      httpStatus?: number;
      wwwAuthenticate?: string;
      retryAfter?: string;
    }
  ) {
    super(message);
    this.name = 'UpstreamError';
    this.httpStatus = options?.httpStatus;
    this.wwwAuthenticate = options?.wwwAuthenticate;
    this.retryAfter = options?.retryAfter;
  }
}

export interface UpstreamClientOptions {
  mcpUrl?: string;
  fetchImpl?: FetchLike;
}

export class UpstreamMcpClient {
  readonly mcpUrl: string;
  private readonly fetchImpl: FetchLike;
  private reqSeq = 1;
  private readonly sessionIds = new Map<string, string>();

  constructor(options?: UpstreamClientOptions) {
    this.mcpUrl = options?.mcpUrl || process.env.RUNABLE_MCP_URL || 'https://api.runable.com/api/mcp';
    this.fetchImpl = options?.fetchImpl || fetch;
  }

  clearSession(accessToken: string): void {
    this.sessionIds.delete(accessToken);
  }

  private async ensureSession(accessToken: string, timeoutMs: number): Promise<string | undefined> {
    if (this.sessionIds.has(accessToken)) {
      return this.sessionIds.get(accessToken);
    }

    const { sessionId } = await this.rawRpc(
      accessToken,
      'initialize',
      {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'runable-bridge', version: '1.0.0' }
      },
      Math.min(timeoutMs, 20_000),
      undefined
    );

    if (sessionId) {
      this.sessionIds.set(accessToken, sessionId);
      await this.rawNotify(accessToken, 'notifications/initialized', {}, sessionId).catch(() => undefined);
    }
    return sessionId;
  }

  async listTools(accessToken: string, timeoutMs = 25_000): Promise<McpToolDefinition[]> {
    const resp = await this.rpcWithSessionRetry(accessToken, 'tools/list', {}, timeoutMs);
    const tools = Array.isArray((resp as { tools?: unknown }).tools)
      ? ((resp as { tools: McpToolDefinition[] }).tools)
      : [];
    return tools;
  }

  async callTool(
    accessToken: string,
    name: string,
    args: Record<string, unknown>,
    timeoutMs = 240_000
  ): Promise<ToolCallResult> {
    const raw = (await this.rpcWithSessionRetry(
      accessToken,
      'tools/call',
      { name, arguments: args },
      timeoutMs
    )) as Record<string, unknown>;

    const content = Array.isArray(raw.content) ? raw.content : [];
    const texts: string[] = [];
    const images: Array<{ data: string; mimeType: string }> = [];
    const resourceLinks: ResourceLinkItem[] = [];

    for (const part of content) {
      if (!part || typeof part !== 'object') continue;
      const obj = part as Record<string, unknown>;
      if (obj.type === 'text' && typeof obj.text === 'string') {
        texts.push(obj.text);
      } else if (obj.type === 'image' && typeof obj.data === 'string') {
        images.push({
          data: obj.data,
          mimeType: typeof obj.mimeType === 'string' ? obj.mimeType : 'image/png'
        });
      } else if (obj.type === 'resource_link' && typeof obj.uri === 'string') {
        resourceLinks.push({
          name: typeof obj.name === 'string' ? obj.name : undefined,
          uri: obj.uri,
          mimeType: typeof obj.mimeType === 'string' ? obj.mimeType : undefined
        });
      } else if (obj.type === 'resource' && obj.resource && typeof obj.resource === 'object') {
        const resObj = obj.resource as Record<string, unknown>;
        if (typeof resObj.blob === 'string') {
          images.push({
            data: resObj.blob,
            mimeType: typeof resObj.mimeType === 'string' ? resObj.mimeType : 'image/png'
          });
        } else if (typeof resObj.uri === 'string') {
          resourceLinks.push({
            uri: resObj.uri,
            mimeType: typeof resObj.mimeType === 'string' ? resObj.mimeType : undefined
          });
        }
      } else if (typeof obj.text === 'string') {
        texts.push(obj.text);
      }
    }

    const structuredContent =
      raw.structuredContent && typeof raw.structuredContent === 'object'
        ? (raw.structuredContent as Record<string, unknown>)
        : undefined;
    const text = texts.join('\n').trim() || (structuredContent ? JSON.stringify(structuredContent) : '');
    const isError = Boolean(raw.isError);

    if (isError) {
      throw new UpstreamError(text || `Upstream tool ${name} returned error`);
    }

    return { raw, text, structuredContent, images, resourceLinks, isError };
  }

  async downloadUrl(
    url: string,
    accessToken?: string,
    timeoutMs = 45_000
  ): Promise<{ bytes: Buffer; mimeType: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const parsed = new URL(url);
      const headers: Record<string, string> = {
        'User-Agent': 'runable-bridge/1.0'
      };
      if (accessToken && (parsed.hostname === 'runable.com' || parsed.hostname.endsWith('.runable.com'))) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
      const res = await this.fetchImpl(url, { headers, signal: controller.signal });
      if (!res.ok) {
        throw new UpstreamError(`Failed to download deliverable (${res.status})`, { httpStatus: res.status });
      }
      const ab = await res.arrayBuffer();
      const mimeType = res.headers.get('content-type') || 'image/png';
      return { bytes: Buffer.from(ab), mimeType };
    } finally {
      clearTimeout(timer);
    }
  }

  private async rpcWithSessionRetry(
    accessToken: string,
    method: string,
    params: Record<string, unknown>,
    timeoutMs: number
  ): Promise<unknown> {
    let sessionId = await this.ensureSession(accessToken, timeoutMs).catch(() => undefined);
    try {
      const { result } = await this.rawRpc(accessToken, method, params, timeoutMs, sessionId);
      return result;
    } catch (err: unknown) {
      if (err instanceof UpstreamError && (err.httpStatus === 400 || err.httpStatus === 404)) {
        this.clearSession(accessToken);
        sessionId = await this.ensureSession(accessToken, timeoutMs).catch(() => undefined);
        const { result } = await this.rawRpc(accessToken, method, params, timeoutMs, sessionId);
        return result;
      }
      throw err;
    }
  }

  private async rawNotify(
    accessToken: string,
    method: string,
    params: Record<string, unknown>,
    sessionId?: string
  ): Promise<void> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${accessToken}`,
      'User-Agent': 'runable-bridge/1.0'
    };
    if (sessionId) {
      headers['Mcp-Session-Id'] = sessionId;
    }
    await this.fetchImpl(this.mcpUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', method, params })
    });
  }

  private async rawRpc(
    accessToken: string,
    method: string,
    params: Record<string, unknown>,
    timeoutMs: number,
    sessionId?: string
  ): Promise<{ result: unknown; sessionId?: string }> {
    const id = this.reqSeq++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${accessToken}`,
        'User-Agent': 'runable-bridge/1.0'
      };
      if (sessionId) {
        headers['Mcp-Session-Id'] = sessionId;
      }

      const res = await this.fetchImpl(this.mcpUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        signal: controller.signal
      });

      const returnedSession = res.headers.get('mcp-session-id') ?? undefined;
      const wwwAuthenticate = res.headers.get('www-authenticate') ?? undefined;
      const retryAfter = res.headers.get('retry-after') ?? undefined;
      const bodyText = await res.text();

      if (!res.ok) {
        const msg = extractErrorMessage(bodyText) || `HTTP ${res.status} from Runable MCP`;
        throw new UpstreamError(msg, { httpStatus: res.status, wwwAuthenticate, retryAfter });
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const parsed = contentType.includes('text/event-stream')
        ? parseSseJsonRpc(bodyText, id)
        : (JSON.parse(bodyText) as Record<string, unknown>);

      if (parsed.error && typeof parsed.error === 'object') {
        const errObj = parsed.error as { code?: number; message?: string };
        const msg = errObj.message || JSON.stringify(errObj);
        const mappedStatus =
          errObj.code === -32001 ? 401 : errObj.code === -32002 ? 402 : errObj.code === -32029 ? 429 : undefined;
        throw new UpstreamError(msg, { httpStatus: mappedStatus, wwwAuthenticate, retryAfter });
      }

      return { result: parsed.result ?? {}, sessionId: returnedSession ?? sessionId };
    } catch (err: unknown) {
      if (err instanceof UpstreamError) throw err;
      throw new UpstreamError(err instanceof Error ? err.message : String(err));
    } finally {
      clearTimeout(timer);
    }
  }
}

function extractErrorMessage(body: string): string {
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    if (typeof parsed.error === 'string') return parsed.error;
    if (parsed.error && typeof parsed.error === 'object') {
      const e = parsed.error as Record<string, unknown>;
      if (typeof e.message === 'string') return e.message;
    }
    if (typeof parsed.message === 'string') return parsed.message;
    if (typeof parsed.error_description === 'string') return parsed.error_description;
  } catch {
    // non-json body
  }
  return body.slice(0, 500).trim();
}

function parseSseJsonRpc(sseText: string, expectedId: number): Record<string, unknown> {
  const frames = sseText.split(/\r?\n\r?\n/);
  let fallbackResponse: Record<string, unknown> | null = null;
  for (const frame of frames) {
    const dataLines = frame
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim());
    if (dataLines.length === 0) continue;
    const raw = dataLines.join('\n');
    if (raw === '[DONE]') continue;
    try {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      if (obj.id === expectedId) return obj;
      if (obj.id !== undefined && (obj.result !== undefined || obj.error !== undefined)) {
        fallbackResponse = obj;
      }
    } catch {
      // ignore keepalive comments
    }
  }
  if (fallbackResponse) return fallbackResponse;
  throw new Error('SSE stream ended without a matching JSON-RPC response');
}
