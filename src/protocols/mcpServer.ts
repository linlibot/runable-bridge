import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { IncomingMessage, ServerResponse } from 'node:http';
import { computeAccountQuotaSnapshot } from '../pool/quota.js';
import { PoolRouter } from '../pool/router.js';
import { StoreManager } from '../store.js';
import { McpToolDefinition } from '../types.js';

export type McpProfile = 'bridge' | 'full';

const BRIDGE_TOOL_DEFS: McpToolDefinition[] = [
  {
    name: 'generate_image',
    title: 'Generate image via Runable',
    description:
      'Generate an image using Runable (Canvas / Agent) through the multi-account OAuth pool, automatically polling until completion and returning cached public image URLs and image content.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Detailed description of the image to generate.' },
        model: {
          type: 'string',
          description:
            'Optional image model ID or quality preset. Selectable Runable models: runable-flux-2-turbo (fal-ai/flux-2/turbo), runable-flux-2-turbo-edit (fal-ai/flux-2/turbo/edit), runable-gpt-image-2.5-flare / -1k / -2k / -4k (openai/gpt-image-2.5-flare), runable-gpt-image-2.5-sunburst / -1k / -2k / -4k (openai/gpt-image-2.5-sunburst), runable-nano-banana-2 / -512 / -1k / -2k / -4k (google/gemini-3.1-flash-image), runable-nano-banana-pro / -2k / -4k (google/gemini-3-pro-image), runable-seedream-5-pro (bytedance/seedream/v5/pro/text-to-image), runable-seedream-5-pro-edit (bytedance/seedream/v5/pro/edit), or runable-image (auto).'
        },
        size: { type: 'string', description: 'Optional size/resolution hint (e.g. 0.5K, 1K, 2K, 4K, 1024x1024).' },
        aspect_ratio: {
          type: 'string',
          description: 'Optional aspect ratio: 1:1, 4:3, 3:4, 3:2, 2:3, 16:9, 9:16, 5:4, 4:5, 21:9.'
        },
        image_url: {
          type: 'string',
          description: 'Optional single reference image URL or data:image/...;base64,... URI for image-to-image editing.'
        },
        reference_images: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of reference image URLs or data:image/...;base64,... URIs for image-to-image editing.'
        },
        preferred_account: { type: 'string', description: 'Optional account alias in the pool.' },
        timeout_sec: { type: 'number', minimum: 10, maximum: 600, description: 'Max wait time in seconds (default 240).' }
      },
      required: ['prompt']
    }
  },
  {
    name: 'run_task',
    title: 'Run a Runable task',
    description: 'Start a general Runable task via upstream MCP and wait for output text/files.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Task prompt or instruction for Runable.' },
        preferred_account: { type: 'string', description: 'Optional account alias in the pool.' },
        timeout_sec: { type: 'number', minimum: 10, maximum: 600 }
      },
      required: ['prompt']
    }
  },
  {
    name: 'list_upstream_tools',
    title: 'Inspect upstream Runable MCP tools',
    description: 'Fetch and return the raw MCP tools exposed by https://api.runable.com/api/mcp.',
    inputSchema: {
      type: 'object',
      properties: {
        refresh: { type: 'boolean', description: 'Force refresh tools/list from upstream Runable MCP.' }
      }
    }
  },
  {
    name: 'pool_status',
    title: 'Inspect Runable account pool status',
    description: 'Show all authorized Runable accounts, token health, and routing configuration.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'pool_control',
    title: 'Control Runable account pool',
    description: 'Enable/disable accounts, clear cooldowns, or switch routing strategy.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['enable_account', 'disable_account', 'reset_cooldown', 'set_strategy']
        },
        alias: { type: 'string' },
        strategy: { type: 'string', enum: ['round_robin', 'sequential_drain'] }
      },
      required: ['action']
    }
  }
];

const BRIDGE_TOOL_NAMES = new Set(BRIDGE_TOOL_DEFS.map((t) => t.name));

export class McpGateway {
  constructor(
    private readonly store: StoreManager,
    private readonly router: PoolRouter
  ) {}

  createServer(profile: McpProfile, baseUrl: string): Server {
    const server = new Server(
      { name: 'runable-bridge', version: '1.0.0' },
      { capabilities: { tools: {} } }
    );

    server.setRequestHandler(ListToolsRequestSchema, async () => {
      if (profile === 'bridge') {
        return { tools: BRIDGE_TOOL_DEFS };
      }
      const upstream = await this.router.getUpstreamTools().catch(() => []);
      const extra = upstream.filter((t) => !BRIDGE_TOOL_NAMES.has(t.name));
      return { tools: [...BRIDGE_TOOL_DEFS, ...extra] };
    });

    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const name = request.params.name;
      const args = (request.params.arguments ?? {}) as Record<string, unknown>;

      try {
        if (name === 'generate_image') {
          const prompt = String(args.prompt ?? '').trim();
          if (!prompt) throw new Error('prompt is required');
          const referenceImages: string[] = [];
          if (typeof args.image_url === 'string' && args.image_url.trim()) {
            referenceImages.push(args.image_url.trim());
          }
          if (Array.isArray(args.reference_images)) {
            for (const item of args.reference_images) {
              if (typeof item === 'string' && item.trim()) referenceImages.push(item.trim());
            }
          }
          const res = await this.router.generateImage({
            prompt,
            model: typeof args.model === 'string' ? args.model : undefined,
            size: typeof args.size === 'string' ? args.size : undefined,
            aspectRatio: typeof args.aspect_ratio === 'string' ? args.aspect_ratio : undefined,
            referenceImages,
            preferredAlias: typeof args.preferred_account === 'string' ? args.preferred_account : undefined,
            timeoutMs: typeof args.timeout_sec === 'number' ? args.timeout_sec * 1000 : undefined,
            baseUrl,
            includeBase64: true
          });

          const content: Array<Record<string, unknown>> = [];
          const urls = res.images.map((img, i) => `Image ${i + 1}: ${img.url}`).join('\n');
          const summary = [
            urls || 'No image URL detected in response; see raw output below.',
            res.text ? `\nRunable Output:\n${res.text}` : '',
            `\n[account=${res.routedAccount} | tool=${res.toolUsed || 'auto'}${res.taskId ? ` | taskId=${res.taskId}` : ''}]`
          ]
            .filter(Boolean)
            .join('\n');
          content.push({ type: 'text', text: summary });

          for (const img of res.images) {
            if (img.b64Json) {
              content.push({
                type: 'image',
                data: img.b64Json,
                mimeType: img.mimeType || 'image/png'
              });
            }
          }

          return {
            content,
            structuredContent: {
              ...res,
              images: res.images.map(({ b64Json: _omit, ...rest }) => rest)
            }
          };
        }

        if (name === 'run_task') {
          const prompt = String(args.prompt ?? '').trim();
          if (!prompt) throw new Error('prompt is required');
          const out = await this.router.runTaskAndWait({
            prompt,
            preferredAlias: typeof args.preferred_account === 'string' ? args.preferred_account : undefined,
            timeoutMs: typeof args.timeout_sec === 'number' ? args.timeout_sec * 1000 : undefined
          });
          return {
            content: [
              {
                type: 'text',
                text: `${out.text}\n\n[account=${out.routedAccount} | tool=${out.toolUsed}${out.taskId ? ` | taskId=${out.taskId}` : ''}]`
              }
            ],
            structuredContent: {
              taskId: out.taskId,
              toolUsed: out.toolUsed,
              routedAccount: out.routedAccount,
              imageCandidates: out.imageCandidates
            }
          };
        }

        if (name === 'list_upstream_tools') {
          const tools = await this.router.getUpstreamTools(args.refresh === true);
          return {
            content: [{ type: 'text', text: JSON.stringify({ count: tools.length, tools }, null, 2) }],
            structuredContent: { count: tools.length, tools }
          };
        }

        if (name === 'pool_status') {
          const status = await this.buildPoolStatus();
          return {
            content: [{ type: 'text', text: JSON.stringify(status, null, 2) }],
            structuredContent: status
          };
        }

        if (name === 'pool_control') {
          const out = await this.handlePoolControl(args);
          return {
            content: [{ type: 'text', text: JSON.stringify(out, null, 2) }],
            structuredContent: out
          };
        }

        if (profile !== 'full') {
          throw new Error(`Tool "${name}" requires ?profile=full`);
        }

        const proxied = await this.router.proxyUpstreamTool(name, args);
        return {
          content: proxied.result.raw.content ?? [{ type: 'text', text: proxied.result.text }],
          ...(proxied.result.structuredContent ? { structuredContent: proxied.result.structuredContent } : {}),
          isError: false
        };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: 'text', text: `Error: ${message}` }],
          isError: true
        };
      }
    });

    return server;
  }

  async handleHttpRequest(
    req: IncomingMessage,
    res: ServerResponse,
    parsedBody: unknown,
    profile: McpProfile,
    baseUrl: string
  ): Promise<void> {
    const origAccept = (req.headers.accept || '').toLowerCase();
    const wantsSse = origAccept.includes('text/event-stream');
    if (req.method === 'POST' && (!origAccept.includes('application/json') || !wantsSse)) {
      req.headers.accept = 'application/json, text/event-stream';
    }

    const server = this.createServer(profile, baseUrl);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: !wantsSse,
      keepAliveMs: 10_000
    });

    res.on('close', () => {
      void transport.close();
      void server.close();
    });

    await server.connect(transport);
    await transport.handleRequest(req, res, parsedBody);
  }

  async buildPoolStatus(): Promise<Record<string, unknown>> {
    await this.router.refreshRecoverableAccounts();
    const now = Date.now();
    const cfg = this.store.getConfig();
    const accounts = this.store.getAccounts().map((a) => {
      const snap = computeAccountQuotaSnapshot(a, now);
      return {
        alias: a.alias,
        status: a.status,
        email: a.email ?? null,
        name: a.name ?? null,
        userId: a.userId ?? null,
        hasRefreshToken: Boolean(a.refreshToken),
        expiresInSec: a.expiresAt ? Math.max(0, Math.floor((a.expiresAt - now) / 1000)) : null,
        successCount: a.successCount,
        errorCount: a.errorCount,
        cooldownRemainingSec: a.cooldownUntil && a.cooldownUntil > now ? Math.ceil((a.cooldownUntil - now) / 1000) : 0,
        lastError: a.lastError ?? null,
        lastSuccessAt: a.lastSuccessAt ? new Date(a.lastSuccessAt).toISOString() : null,
        usage: snap.usage,
        quota: snap.quota
      };
    });

    const summary = {
      todayRequests: accounts.reduce((s, a) => s + a.usage.todayRequests, 0),
      monthRequests: accounts.reduce((s, a) => s + a.usage.monthRequests, 0),
      todayEstimatedCredits: accounts.reduce((s, a) => s + a.usage.todayEstimatedCredits, 0),
      totalEstimatedRemaining: accounts.reduce((s, a) => s + (a.quota.estimatedRemaining ?? 0), 0),
      exhaustedCount: accounts.filter((a) => a.quota.exhausted).length
    };

    return {
      strategy: cfg.strategy,
      total: accounts.length,
      healthy: accounts.filter((a) => a.status === 'HEALTHY').length,
      upstreamToolsCount: this.store.getData().upstreamTools.length,
      summary,
      accounts
    };
  }

  async handlePoolControl(args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const action = String(args.action ?? '');
    const alias = typeof args.alias === 'string' ? args.alias.trim() : undefined;

    if (action === 'set_strategy') {
      const strategy = args.strategy === 'sequential_drain' ? 'sequential_drain' : 'round_robin';
      await this.store.mutate((d) => {
        d.config.strategy = strategy;
      });
      return { ok: true, strategy };
    }

    if (action === 'reset_cooldown') {
      await this.store.mutate((d) => {
        for (const acc of d.accounts) {
          if (!alias || acc.alias === alias) {
            if (acc.status === 'COOLDOWN') acc.status = 'HEALTHY';
            acc.cooldownUntil = undefined;
            acc.lastError = undefined;
            if (acc.quota) acc.quota.exhaustedAt = undefined;
          }
        }
      });
      return { ok: true, alias: alias ?? 'all' };
    }

    if (action === 'enable_account' || action === 'disable_account') {
      if (!alias) throw new Error('alias is required');
      await this.store.mutate((d) => {
        const acc = d.accounts.find((a) => a.alias === alias);
        if (!acc) throw new Error(`Account "${alias}" not found`);
        acc.status = action === 'enable_account' ? 'HEALTHY' : 'DISABLED';
      });
      return { ok: true, alias, status: action === 'enable_account' ? 'HEALTHY' : 'DISABLED' };
    }

    throw new Error(`Unknown action: ${action}`);
  }
}
