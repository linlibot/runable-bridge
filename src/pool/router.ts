import { OAuthManager } from '../auth/oauth.js';
import { resolveRunableModel, upgradeModelForEdit } from '../models.js';
import { StoreManager } from '../store.js';
import { AccountTier, ImageGenerationResult, McpToolDefinition, ReferenceImageInput, RunableAccount } from '../types.js';
import { ToolCallResult, UpstreamError, UpstreamMcpClient } from '../upstream/mcpClient.js';
import {
  ensureAccountQuota,
  getNextUtcDayResetMs,
  getUtcDateKeys,
  isCreditExhaustedError,
  recordAccountImageUsage,
  TIER_PRESETS
} from './quota.js';

interface DeliverableRef {
  name: string;
  previewType?: string;
}

export class PoolRouter {
  private rrIndex = 0;

  constructor(
    private readonly store: StoreManager,
    private readonly mcpClient: UpstreamMcpClient,
    private readonly oauth: OAuthManager
  ) {}

  async refreshRecoverableAccounts(): Promise<void> {
    const now = Date.now();
    const needsRecovery = this.store
      .getAccounts()
      .some((a) => a.status === 'COOLDOWN' && (!a.cooldownUntil || a.cooldownUntil <= now));
    if (!needsRecovery) return;

    await this.store.mutate((d) => {
      for (const acc of d.accounts) {
        if (acc.status === 'COOLDOWN' && (!acc.cooldownUntil || acc.cooldownUntil <= now)) {
          acc.status = 'HEALTHY';
          acc.cooldownUntil = undefined;
          if (acc.quota) acc.quota.exhaustedAt = undefined;
        }
      }
    });
  }

  async hasHealthyAccount(): Promise<boolean> {
    const candidates = await this.selectCandidates();
    return candidates.length > 0;
  }

  private async callToolWithTokenRefresh(
    account: RunableAccount,
    currentToken: string,
    name: string,
    args: Record<string, unknown>,
    timeoutMs: number
  ): Promise<{ token: string; result: ToolCallResult }> {
    const latestAcc = this.store.getAccounts().find((a) => a.alias === account.alias) ?? account;
    let token = currentToken;
    if (latestAcc.expiresAt && latestAcc.expiresAt - Date.now() < 120_000 && latestAcc.refreshToken) {
      token = await this.oauth.refreshAccessToken(latestAcc.alias);
    }
    try {
      const result = await this.mcpClient.callTool(token, name, args, timeoutMs);
      return { token, result };
    } catch (err: unknown) {
      if (err instanceof UpstreamError && err.httpStatus === 401 && latestAcc.refreshToken) {
        this.mcpClient.clearSession(token);
        const refreshed = await this.oauth.refreshAccessToken(latestAcc.alias);
        const result = await this.mcpClient.callTool(refreshed, name, args, timeoutMs);
        return { token: refreshed, result };
      }
      throw err;
    }
  }

  private async selectCandidates(preferredAlias?: string): Promise<RunableAccount[]> {
    await this.refreshRecoverableAccounts();
    const all = this.store
      .getAccounts()
      .filter((a) => a.status === 'HEALTHY')
      .sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt);

    if (all.length === 0) return [];

    let ordered = [...all];
    if (this.store.getConfig().strategy === 'round_robin' && ordered.length > 1) {
      const idx = this.rrIndex % ordered.length;
      this.rrIndex += 1;
      ordered = [...ordered.slice(idx), ...ordered.slice(0, idx)];
    }

    if (preferredAlias) {
      const prefIdx = ordered.findIndex((a) => a.alias === preferredAlias);
      if (prefIdx > 0) {
        const [pref] = ordered.splice(prefIdx, 1);
        ordered.unshift(pref);
      }
    }
    return ordered;
  }

  private async getFreshToken(account: RunableAccount): Promise<string> {
    if (account.expiresAt && account.expiresAt - Date.now() < 120_000 && account.refreshToken) {
      return await this.oauth.refreshAccessToken(account.alias);
    }
    return account.accessToken;
  }

  private async withAccountFailover<T>(
    preferredAlias: string | undefined,
    fn: (account: RunableAccount, token: string) => Promise<T>
  ): Promise<{ account: RunableAccount; token: string; value: T }> {
    const candidates = await this.selectCandidates(preferredAlias);
    if (candidates.length === 0) {
      throw new Error('No healthy Runable accounts in pool. Please authorize an account in /admin.');
    }

    const errors: string[] = [];
    for (const acc of candidates) {
      try {
        let token = await this.getFreshToken(acc);
        try {
          const value = await fn(acc, token);
          await this.markSuccess(acc.alias);
          return { account: acc, token, value };
        } catch (err: unknown) {
          if (err instanceof UpstreamError && err.httpStatus === 401 && acc.refreshToken) {
            this.mcpClient.clearSession(token);
            token = await this.oauth.refreshAccessToken(acc.alias);
            const value = await fn(acc, token);
            await this.markSuccess(acc.alias);
            return { account: acc, token, value };
          }
          throw err;
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${acc.alias}: ${msg}`);
        const status = err instanceof UpstreamError ? err.httpStatus : undefined;
        await this.markError(acc.alias, msg, status);
      }
    }

    throw new Error(`All Runable accounts failed: ${errors.join(' | ')}`);
  }

  private async markSuccess(alias: string): Promise<void> {
    await this.store.mutate((d) => {
      const acc = d.accounts.find((a) => a.alias === alias);
      if (acc) {
        acc.status = 'HEALTHY';
        acc.successCount += 1;
        acc.lastSuccessAt = Date.now();
        acc.lastError = undefined;
      }
    });
  }

  private async markError(alias: string, message: string, httpStatus?: number): Promise<void> {
    const cooldownMs = this.store.getConfig().cooldownSeconds * 1000;
    const now = Date.now();
    await this.store.mutate((d) => {
      const acc = d.accounts.find((a) => a.alias === alias);
      if (!acc) return;
      acc.errorCount += 1;
      acc.lastError = message;
      acc.lastErrorAt = now;
      if (httpStatus === 401) {
        acc.status = 'NEEDS_REAUTH';
      } else if (isCreditExhaustedError(message, httpStatus)) {
        const quota = ensureAccountQuota(acc);
        acc.status = 'COOLDOWN';
        quota.exhaustedAt = now;
        quota.calibratedRemaining = 0;
        if (quota.dailyLimit > 0) {
          quota.calibratedDayKey = getUtcDateKeys(now).dayKey;
          acc.cooldownUntil = getNextUtcDayResetMs(now);
        } else {
          acc.cooldownUntil = now + Math.max(cooldownMs, 6 * 3600_000);
        }
      } else if (httpStatus === 429) {
        acc.status = 'COOLDOWN';
        acc.cooldownUntil = now + cooldownMs;
      }
    });
  }

  async updateAccountQuota(
    alias: string,
    input: {
      tier?: AccountTier;
      dailyLimit?: number;
      monthlyLimit?: number;
      estCreditsPerImage?: number;
      remainingCredits?: number | null;
    }
  ): Promise<RunableAccount> {
    const cleanAlias = alias.trim();
    if (!cleanAlias) throw new Error('alias is required');
    const now = Date.now();
    return await this.store.mutate((d) => {
      const acc = d.accounts.find((a) => a.alias === cleanAlias);
      if (!acc) throw new Error(`Account "${cleanAlias}" not found`);
      const quota = ensureAccountQuota(acc);

      if (input.tier && input.tier in TIER_PRESETS) {
        quota.tier = input.tier;
        const preset = TIER_PRESETS[input.tier];
        if (input.dailyLimit === undefined) quota.dailyLimit = preset.dailyLimit;
        if (input.monthlyLimit === undefined) quota.monthlyLimit = preset.monthlyLimit;
        if (input.estCreditsPerImage === undefined) quota.estCreditsPerImage = preset.estCreditsPerImage;
      }
      if (typeof input.dailyLimit === 'number' && Number.isFinite(input.dailyLimit) && input.dailyLimit >= 0) {
        quota.dailyLimit = Math.round(input.dailyLimit);
      }
      if (typeof input.monthlyLimit === 'number' && Number.isFinite(input.monthlyLimit) && input.monthlyLimit >= 0) {
        quota.monthlyLimit = Math.round(input.monthlyLimit);
      }
      if (
        typeof input.estCreditsPerImage === 'number' &&
        Number.isFinite(input.estCreditsPerImage) &&
        input.estCreditsPerImage >= 0
      ) {
        quota.estCreditsPerImage = Math.round(input.estCreditsPerImage);
      }

      if (input.remainingCredits === null) {
        quota.calibratedRemaining = undefined;
        quota.calibratedAt = undefined;
        quota.calibratedDayKey = undefined;
      } else if (
        typeof input.remainingCredits === 'number' &&
        Number.isFinite(input.remainingCredits) &&
        input.remainingCredits >= 0
      ) {
        quota.calibratedRemaining = Math.round(input.remainingCredits);
        quota.calibratedAt = now;
        quota.calibratedDayKey = getUtcDateKeys(now).dayKey;
        if (quota.calibratedRemaining > 0 && quota.exhaustedAt) {
          quota.exhaustedAt = undefined;
          if (acc.status === 'COOLDOWN') {
            acc.status = 'HEALTHY';
            acc.cooldownUntil = undefined;
          }
        }
      }

      acc.updatedAt = now;
      return acc;
    });
  }

  async inspectAccountTasks(
    alias: string,
    limit = 10
  ): Promise<{
    alias: string;
    tasks: Array<{ taskId: string; title: string; status: string; url?: string }>;
    rawText: string;
  }> {
    const cleanAlias = alias.trim();
    const account = this.store.getAccounts().find((a) => a.alias === cleanAlias);
    if (!account) throw new Error(`Account "${cleanAlias}" not found`);
    const token = await this.getFreshToken(account);
    const clampedLimit = Math.max(1, Math.min(30, Math.round(limit || 10)));
    const { result } = await this.callToolWithTokenRefresh(
      account,
      token,
      'runable_list_tasks',
      { limit: clampedLimit },
      25_000
    );
    const rawTasks = Array.isArray(result.structuredContent?.tasks)
      ? (result.structuredContent!.tasks as Array<Record<string, unknown>>)
      : [];
    const tasks = rawTasks.map((t) => ({
      taskId: String(t.taskId ?? t.id ?? ''),
      title: String(t.title ?? ''),
      status: String(t.status ?? ''),
      url: typeof t.url === 'string' ? t.url : undefined
    }));
    return { alias: account.alias, tasks, rawText: result.text };
  }

  async inspectUpstreamTools(preferredAlias?: string): Promise<McpToolDefinition[]> {
    const { value: tools } = await this.withAccountFailover(preferredAlias, async (_acc, token) => {
      return await this.mcpClient.listTools(token);
    });
    await this.store.mutate((d) => {
      d.upstreamTools = tools;
      d.upstreamToolsUpdatedAt = Date.now();
    });
    return tools;
  }

  async getUpstreamTools(forceRefresh = false): Promise<McpToolDefinition[]> {
    const cached = this.store.getData().upstreamTools;
    if (!forceRefresh && cached.length > 0) return cached;
    return await this.inspectUpstreamTools();
  }

  async proxyUpstreamTool(
    toolName: string,
    args: Record<string, unknown>,
    preferredAlias?: string
  ): Promise<{ account: string; result: ToolCallResult }> {
    const { account, value } = await this.withAccountFailover(preferredAlias, async (_acc, token) => {
      return await this.mcpClient.callTool(token, toolName, args);
    });
    return { account: account.alias, result: value };
  }

  async runTaskAndWait(options: {
    prompt: string;
    timeoutMs?: number;
    preferredAlias?: string;
    pollIntervalMs?: number;
  }): Promise<{
    text: string;
    taskId?: string;
    toolUsed: string;
    routedAccount: string;
    token: string;
    deliverables: DeliverableRef[];
    imageCandidates: Array<{ url?: string; base64?: string; mimeType?: string; name?: string }>;
    rawResult: unknown;
  }> {
    const tools = await this.getUpstreamTools();
    if (tools.length === 0) {
      throw new Error('Upstream Runable MCP returned 0 tools; cannot invoke task.');
    }

    const startTool = tools.find((t) => t.name === 'runable_start_task') || pickStartTool(tools);
    const getTaskTool = tools.find((t) => t.name === 'runable_get_task') || pickStatusTool(tools);
    const deliverableTool = tools.find((t) => t.name === 'runable_get_deliverable') || pickFilesTool(tools);
    const startArgs = buildPromptArgs(startTool, options.prompt);

    const { account, token: initialToken, value: initialRes } = await this.withAccountFailover(
      options.preferredAlias,
      async (_acc, t) => await this.mcpClient.callTool(t, startTool.name, startArgs, 90_000)
    );
    let activeToken = initialToken;

    let latestStruct = initialRes.structuredContent;
    let replyText = extractReplyText(initialRes);
    const proseCandidates: Array<{ url?: string; base64?: string; mimeType?: string; name?: string }> = [];
    const deliverableCandidates: Array<{ url?: string; base64?: string; mimeType?: string; name?: string }> = [];
    collectImagesFromResult(initialRes, proseCandidates);

    const taskId = extractTaskId(initialRes);
    const timeoutMs = options.timeoutMs ?? 240_000;
    const pollIntervalMs = options.pollIntervalMs ?? 3_500;
    const deadline = Date.now() + timeoutMs;

    if (taskId && getTaskTool && isStillWorking(latestStruct)) {
      // First try blocking `mode: 'complete'` per Runable MCP spec
      try {
        const waitMs = Math.max(15_000, Math.min(timeoutMs, deadline - Date.now()));
        const waitArgs =
          getTaskTool.name === 'runable_get_task'
            ? { taskId, mode: 'complete' }
            : buildTaskIdArgs(getTaskTool, taskId);
        const called = await this.callToolWithTokenRefresh(account, activeToken, getTaskTool.name, waitArgs, waitMs);
        activeToken = called.token;
        const doneRes = called.result;
        latestStruct = doneRes.structuredContent ?? latestStruct;
        replyText = extractReplyText(doneRes) || replyText;
        collectImagesFromResult(doneRes, proseCandidates);
        if (hasFailedState(latestStruct)) {
          throw new Error(`Runable task ${taskId} failed: ${replyText}`);
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.message.startsWith(`Runable task ${taskId} failed:`)) {
          throw err;
        }
        // Fallback to snapshot polling if SSE connection closed early
      }

      // If still working, poll snapshot cleanly until completed or deadline
      while (isStillWorking(latestStruct) && Date.now() < deadline) {
        await sleep(pollIntervalMs);
        const snapArgs =
          getTaskTool.name === 'runable_get_task'
            ? { taskId, mode: 'snapshot' }
            : buildTaskIdArgs(getTaskTool, taskId);
        const called = await this.callToolWithTokenRefresh(account, activeToken, getTaskTool.name, snapArgs, 30_000);
        activeToken = called.token;
        const snapRes = called.result;
        latestStruct = snapRes.structuredContent ?? latestStruct;
        replyText = extractReplyText(snapRes) || replyText;
        collectImagesFromResult(snapRes, proseCandidates);
        if (hasFailedState(latestStruct)) {
          throw new Error(`Runable task ${taskId} failed: ${replyText}`);
        }
      }
    }

    const deliverables = extractDeliverables(latestStruct);
    if (taskId && deliverableTool && deliverables.length > 0) {
      for (const d of deliverables) {
        const called = await this.callToolWithTokenRefresh(
          account,
          activeToken,
          deliverableTool.name,
          { taskId, name: d.name },
          30_000
        ).catch(() => null);
        if (called) {
          activeToken = called.token;
          collectImagesFromResult(called.result, deliverableCandidates);
        }
      }
    }

    const imageCandidates = [...deliverableCandidates, ...proseCandidates];

    return {
      text: replyText,
      taskId,
      toolUsed: startTool.name,
      routedAccount: account.alias,
      token: activeToken,
      deliverables,
      imageCandidates,
      rawResult: latestStruct ?? initialRes.raw
    };
  }

  /**
   * Persist binary/data-URI reference images under /images/ so the remote Runable sandbox can fetch them via HTTPS.
   */
  async stageReferenceImages(baseUrl: string, refs?: ReferenceImageInput[]): Promise<string[]> {
    if (!refs || refs.length === 0) return [];
    const normalizedBase = baseUrl.replace(/\/$/, '');
    const out: string[] = [];
    const seen = new Set<string>();

    for (const ref of refs) {
      let url: string | undefined;
      if (typeof ref === 'string') {
        const trimmed = ref.trim();
        if (!trimmed) continue;
        const dataMatch = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/i);
        if (dataMatch) {
          const mimeType = dataMatch[1].toLowerCase();
          const bytes = Buffer.from(dataMatch[2].replace(/\s+/g, ''), 'base64');
          const rec = await this.store.saveImage(bytes, mimeType);
          url = `${normalizedBase}/images/${rec.id}`;
        } else if (/^https?:\/\//i.test(trimmed)) {
          url = rewriteLocalBridgeImageUrl(trimmed, normalizedBase);
        }
      } else if (ref && Buffer.isBuffer(ref.bytes) && ref.bytes.length > 0) {
        const rec = await this.store.saveImage(ref.bytes, ref.mimeType || 'image/png');
        url = `${normalizedBase}/images/${rec.id}`;
      }

      if (url && !seen.has(url)) {
        seen.add(url);
        out.push(url);
      }
    }
    return out;
  }

  async generateImage(options: {
    prompt: string;
    model?: string;
    size?: string;
    aspectRatio?: string;
    referenceImages?: ReferenceImageInput[];
    timeoutMs?: number;
    preferredAlias?: string;
    baseUrl: string;
    includeBase64?: boolean;
  }): Promise<ImageGenerationResult> {
    const stagedRefs = await this.stageReferenceImages(options.baseUrl, options.referenceImages);
    const baseResolved = resolveRunableModel(options.model);
    const resolved = stagedRefs.length > 0 ? upgradeModelForEdit(baseResolved) : baseResolved;

    const hints: string[] = [];
    if (!resolved.isAuto && resolved.upstreamId) {
      const label = resolved.displayName ? ` (${resolved.displayName})` : '';
      hints.push(`Use exact Runable media generation model ID "${resolved.upstreamId}"${label}`);
    } else if (stagedRefs.length > 0) {
      hints.push(
        'Use an image-editing or reference-capable Runable media model such as "fal-ai/flux-2/turbo/edit", "bytedance/seedream/v5/pro/edit", "openai/gpt-image-2.5-sunburst", or "google/gemini-3.1-flash-image"'
      );
    }
    if (resolved.resolution) {
      hints.push(`Resolution: ${resolved.resolution}`);
    }
    if (options.aspectRatio) hints.push(`Aspect ratio: ${options.aspectRatio}`);
    if (options.size) hints.push(`Resolution/size: ${options.size}`);

    const lines = [
      stagedRefs.length > 0
        ? 'Edit/transform the reference image(s) below: first download ALL Reference Image URL(s) into your sandbox, then pass their downloaded local file paths as reference images to the Runable media generation tool (do NOT generate from scratch ignoring the reference images), and save the finished edited image file as a deliverable in this task (do not ask follow-up questions).'
        : 'Generate the image directly and save the finished image file as a deliverable in this task (do not ask follow-up questions or return only text).',
      hints.length ? hints.join('; ') + '.' : '',
      ...stagedRefs.map((u, idx) => `Reference Image ${idx + 1}: ${u}`),
      `Prompt: ${options.prompt.trim()}`
    ];

    const fullPrompt = lines.filter(Boolean).join('\n');

    const taskOut = await this.runTaskAndWait({
      prompt: fullPrompt,
      timeoutMs: options.timeoutMs ?? 240_000,
      preferredAlias: options.preferredAlias
    });

    const cachedImages: ImageGenerationResult['images'] = [];
    const seenUrls = new Set<string>(stagedRefs);

    for (const cand of taskOut.imageCandidates) {
      if (cand.mimeType && !cand.mimeType.toLowerCase().startsWith('image/')) {
        continue;
      }
      if (cand.base64) {
        const bytes = Buffer.from(cand.base64, 'base64');
        const mimeType = cand.mimeType || 'image/png';
        const rec = await this.store.saveImage(bytes, mimeType);
        cachedImages.push({
          id: rec.id,
          url: `${options.baseUrl.replace(/\/$/, '')}/images/${rec.id}`,
          mimeType,
          b64Json: options.includeBase64 ? cand.base64 : undefined
        });
      } else if (cand.url && !seenUrls.has(cand.url)) {
        seenUrls.add(cand.url);
        try {
          const downloaded = await this.mcpClient.downloadUrl(cand.url, taskOut.token);
          if (!downloaded.mimeType.toLowerCase().startsWith('image/') && !/\.(png|jpe?g|webp|gif)/i.test(cand.name || cand.url)) {
            continue;
          }
          const rec = await this.store.saveImage(downloaded.bytes, downloaded.mimeType, cand.url);
          cachedImages.push({
            id: rec.id,
            url: `${options.baseUrl.replace(/\/$/, '')}/images/${rec.id}`,
            sourceUrl: cand.url,
            mimeType: downloaded.mimeType,
            b64Json: options.includeBase64 ? downloaded.bytes.toString('base64') : undefined
          });
        } catch {
          cachedImages.push({
            id: '',
            url: cand.url,
            sourceUrl: cand.url,
            mimeType: cand.mimeType || 'image/png'
          });
        }
      }
    }

    if (cachedImages.length > 0) {
      const modelKey = resolved.requestedId || options.model || 'runable-image';
      await this.store.mutate((d) => {
        const acc = d.accounts.find((a) => a.alias === taskOut.routedAccount);
        if (acc) recordAccountImageUsage(acc, modelKey);
      });
    }

    return {
      images: cachedImages,
      text: taskOut.text,
      routedAccount: taskOut.routedAccount,
      taskId: taskOut.taskId,
      toolUsed: taskOut.toolUsed
    };
  }
}

function pickStartTool(tools: McpToolDefinition[]): McpToolDefinition {
  return (
    tools.find((t) => /start|create|run/i.test(t.name) && /task/i.test(t.name)) ||
    tools[0]
  );
}

function pickStatusTool(tools: McpToolDefinition[]): McpToolDefinition | undefined {
  return tools.find((t) => /get_task|task_status|check_task/i.test(t.name));
}

function pickFilesTool(tools: McpToolDefinition[]): McpToolDefinition | undefined {
  return tools.find((t) => /deliverable|file|download/i.test(t.name));
}

function buildPromptArgs(tool: McpToolDefinition, prompt: string): Record<string, unknown> {
  const props = (tool.inputSchema?.properties ?? {}) as Record<string, unknown>;
  const keys = Object.keys(props);
  for (const cand of ['prompt', 'message', 'query', 'task', 'instruction', 'instructions', 'description', 'input', 'text']) {
    if (keys.includes(cand)) return { [cand]: prompt };
  }
  return { prompt };
}

function buildTaskIdArgs(tool: McpToolDefinition, taskId: string): Record<string, unknown> {
  const props = (tool.inputSchema?.properties ?? {}) as Record<string, unknown>;
  const keys = Object.keys(props);
  for (const cand of ['taskId', 'task_id', 'id']) {
    if (keys.includes(cand)) return { [cand]: taskId };
  }
  return { taskId };
}

function extractTaskId(res: ToolCallResult): string | undefined {
  const s = res.structuredContent;
  if (s && typeof s.taskId === 'string' && s.taskId) return s.taskId;
  if (s && typeof s.id === 'string' && s.id) return s.id;
  const m = res.text.match(/(?:task[_\s-]?id|id)["':\s=]+([a-zA-Z0-9_-]{8,64})/i);
  return m ? m[1] : undefined;
}

function extractReplyText(res: ToolCallResult): string {
  const s = res.structuredContent;
  if (s && typeof s.reply === 'string' && s.reply.trim()) {
    return s.reply.trim();
  }
  return res.text;
}

function extractDeliverables(struct?: Record<string, unknown>): DeliverableRef[] {
  if (!struct || !Array.isArray(struct.deliverables)) return [];
  const out: DeliverableRef[] = [];
  for (const item of struct.deliverables) {
    if (item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string') {
      const rec = item as Record<string, unknown>;
      out.push({
        name: rec.name as string,
        previewType: typeof rec.previewType === 'string' ? rec.previewType : undefined
      });
    }
  }
  return out;
}

function isStillWorking(struct?: Record<string, unknown>): boolean {
  if (!struct) return true;
  if (struct.working === true) return true;
  if (struct.working === false) return false;
  const st = typeof struct.status === 'string' ? struct.status.toLowerCase() : '';
  return st === 'running' || st === 'working' || st === 'pending' || st === 'queued' || st === 'in_progress';
}

function hasFailedState(struct?: Record<string, unknown>): boolean {
  const st = struct && typeof struct.status === 'string' ? struct.status.toLowerCase() : '';
  return st === 'failed' || st === 'error' || st === 'cancelled' || st === 'canceled';
}

function collectImagesFromResult(
  res: ToolCallResult,
  out: Array<{ url?: string; base64?: string; mimeType?: string; name?: string }>
): void {
  for (const img of res.images) {
    out.push({ base64: img.data, mimeType: img.mimeType });
  }

  for (const link of res.resourceLinks) {
    if (!link.mimeType || link.mimeType.toLowerCase().startsWith('image/') || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(link.name || link.uri)) {
      out.push({ url: link.uri, mimeType: link.mimeType, name: link.name });
    }
  }

  const textSources = [res.text, res.structuredContent ? JSON.stringify(res.structuredContent) : ''].join('\n');

  for (const m of textSources.matchAll(/data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)/g)) {
    out.push({ base64: m[2], mimeType: m[1] });
  }

  for (const m of textSources.matchAll(/https?:\/\/[^\s"'<>)\]]+\.(?:png|jpe?g|webp|gif)(?:\?[^\s"'<>)\]]*)?/gi)) {
    out.push({ url: m[0] });
  }

  for (const m of textSources.matchAll(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/g)) {
    out.push({ url: m[1] });
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rewriteLocalBridgeImageUrl(rawUrl: string, publicBase: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (
      (parsed.hostname === '127.0.0.1' ||
        parsed.hostname === 'localhost' ||
        parsed.hostname === '0.0.0.0' ||
        parsed.hostname === '172.17.0.1' ||
        parsed.hostname === 'runable-bridge') &&
      parsed.pathname.startsWith('/images/')
    ) {
      return `${publicBase}${parsed.pathname}`;
    }
  } catch {
    // preserve raw URL if parsing fails
  }
  return rawUrl;
}
