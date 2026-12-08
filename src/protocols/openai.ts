import crypto from 'node:crypto';
import { ServerResponse } from 'node:http';
import { ALL_RUNABLE_EXPOSED_MODEL_IDS, resolveRunableModel } from '../models.js';
import { PoolRouter } from '../pool/router.js';
import { ReferenceImageInput } from '../types.js';

export class OpenAiGateway {
  constructor(private readonly router: PoolRouter) {}

  handleListModels(res: ServerResponse): void {
    const nowSec = Math.floor(Date.now() / 1000);
    const models = ALL_RUNABLE_EXPOSED_MODEL_IDS.map((id) => ({
      id,
      object: 'model',
      created: nowSec,
      owned_by: 'runable-bridge'
    }));
    sendJson(res, 200, { object: 'list', data: models });
  }

  async handleImageGenerations(res: ServerResponse, body: unknown, baseUrl: string): Promise<void> {
    if (!body || typeof body !== 'object') {
      return sendOpenAiError(res, 400, 'Request body must be a JSON object', 'invalid_request_error');
    }
    const req = body as Record<string, unknown>;
    const prompt = typeof req.prompt === 'string' ? req.prompt.trim() : '';
    if (!prompt) {
      return sendOpenAiError(res, 400, 'prompt is required', 'invalid_request_error', 'prompt');
    }

    const size = typeof req.size === 'string' ? req.size : undefined;
    const aspectRatio = typeof req.aspect_ratio === 'string' ? req.aspect_ratio : undefined;
    const model = typeof req.model === 'string' && req.model.trim() ? req.model.trim() : undefined;
    const responseFormat = req.response_format === 'b64_json' ? 'b64_json' : 'url';
    const referenceImages = extractRequestReferenceImages(req);

    await this.executeImageResponse(res, {
      prompt,
      model,
      size,
      aspectRatio,
      referenceImages,
      baseUrl,
      responseFormat
    });
  }

  async handleImageEdits(res: ServerResponse, body: unknown, baseUrl: string): Promise<void> {
    if (!body || typeof body !== 'object') {
      return sendOpenAiError(res, 400, 'Request body must be multipart/form-data or JSON object', 'invalid_request_error');
    }
    const req = body as Record<string, unknown>;
    const prompt = typeof req.prompt === 'string' ? req.prompt.trim() : '';
    if (!prompt) {
      return sendOpenAiError(res, 400, 'prompt is required', 'invalid_request_error', 'prompt');
    }

    const size = typeof req.size === 'string' ? req.size : undefined;
    const aspectRatio = typeof req.aspect_ratio === 'string' ? req.aspect_ratio : undefined;
    const model = typeof req.model === 'string' && req.model.trim() ? req.model.trim() : 'runable-flux-2-turbo-edit';
    const responseFormat = req.response_format === 'b64_json' ? 'b64_json' : 'url';
    const referenceImages = extractRequestReferenceImages(req);

    if (referenceImages.length === 0) {
      return sendOpenAiError(
        res,
        400,
        'At least one reference image (file upload `image` or URL/data URI `image_url`/`reference_images`) is required for /v1/images/edits',
        'invalid_request_error',
        'image'
      );
    }

    await this.executeImageResponse(res, {
      prompt,
      model,
      size,
      aspectRatio,
      referenceImages,
      baseUrl,
      responseFormat
    });
  }

  private async executeImageResponse(
    res: ServerResponse,
    params: {
      prompt: string;
      model?: string;
      size?: string;
      aspectRatio?: string;
      referenceImages: ReferenceImageInput[];
      baseUrl: string;
      responseFormat: 'url' | 'b64_json';
    }
  ): Promise<void> {
    if (!(await this.router.hasHealthyAccount())) {
      return sendOpenAiError(
        res,
        503,
        'No healthy Runable accounts available in pool. Authorize or re-enable an account in /admin.',
        'service_unavailable_error'
      );
    }

    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache',
      'X-Accel-Buffering': 'no'
    });
    res.write(' ');
    const keepalive = setInterval(() => {
      try {
        res.write(' ');
      } catch {
        // ignore closed socket
      }
    }, 8_000);

    try {
      const result = await this.router.generateImage({
        prompt: params.prompt,
        model: params.model,
        size: params.size,
        aspectRatio: params.aspectRatio,
        referenceImages: params.referenceImages,
        baseUrl: params.baseUrl,
        includeBase64: params.responseFormat === 'b64_json'
      });
      clearInterval(keepalive);

      if (result.images.length === 0) {
        res.end(
          JSON.stringify({
            error: {
              message: `Runable task finished without returning an image file. Output: ${result.text.slice(0, 500)}`,
              type: 'upstream_error'
            }
          })
        );
        return;
      }

      const data = result.images.map((img) =>
        params.responseFormat === 'b64_json' && img.b64Json
          ? { b64_json: img.b64Json, revised_prompt: params.prompt }
          : { url: img.url, revised_prompt: params.prompt }
      );

      res.end(
        JSON.stringify({
          created: Math.floor(Date.now() / 1000),
          data,
          runable_meta: {
            account: result.routedAccount,
            task_id: result.taskId,
            tool_used: result.toolUsed
          }
        })
      );
    } catch (err: unknown) {
      clearInterval(keepalive);
      const msg = err instanceof Error ? err.message : String(err);
      res.end(JSON.stringify({ error: { message: msg, type: 'upstream_error' } }));
    }
  }

  async handleChatCompletions(res: ServerResponse, body: unknown, baseUrl: string): Promise<void> {
    if (!body || typeof body !== 'object') {
      return sendOpenAiError(res, 400, 'Request body must be a JSON object', 'invalid_request_error');
    }
    const req = body as Record<string, unknown>;
    const model = typeof req.model === 'string' && req.model.trim() ? req.model.trim() : 'runable-image';
    const rawMessages = Array.isArray(req.messages) ? req.messages : [];
    const { prompt, referenceImages } = extractLastUserInput(rawMessages, Boolean(resolveRunableModel(model).isEdit));
    if (!prompt) {
      return sendOpenAiError(res, 400, 'messages must contain user text content', 'invalid_request_error', 'messages');
    }

    if (!(await this.router.hasHealthyAccount())) {
      return sendOpenAiError(
        res,
        503,
        'No healthy Runable accounts available in pool. Authorize or re-enable an account in /admin.',
        'service_unavailable_error'
      );
    }

    const stream = req.stream === true;
    const isAgent = model === 'runable-agent';
    const size = typeof req.size === 'string' ? req.size : undefined;
    const aspectRatio = typeof req.aspect_ratio === 'string' ? req.aspect_ratio : undefined;

    const runChatTurn = async (): Promise<string> => {
      if (isAgent) {
        const staged = await this.router.stageReferenceImages(baseUrl, referenceImages);
        const agentPrompt = staged.length
          ? `${staged.map((u, idx) => `Reference Image ${idx + 1}: ${u}`).join('\n')}\n\n${prompt}`
          : prompt;
        return (await this.router.runTaskAndWait({ prompt: agentPrompt })).text;
      }
      return formatImageMarkdown(await this.router.generateImage({ prompt, model, size, aspectRatio, referenceImages, baseUrl }));
    };

    if (!stream) {
      try {
        const replyText = await runChatTurn();

        return sendJson(res, 200, {
          id: `chatcmpl-${crypto.randomBytes(10).toString('hex')}`,
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: replyText },
              finish_reason: 'stop'
            }
          ],
          usage: { prompt_tokens: prompt.length, completion_tokens: replyText.length, total_tokens: prompt.length + replyText.length }
        });
      } catch (err: unknown) {
        return sendOpenAiError(res, 502, err instanceof Error ? err.message : String(err), 'upstream_error');
      }
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });

    const id = `chatcmpl-${crypto.randomBytes(10).toString('hex')}`;
    const created = Math.floor(Date.now() / 1000);
    writeSseChunk(res, { id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }] });

    const ping = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        // ignore
      }
    }, 8_000);

    try {
      const replyText = await runChatTurn();
      clearInterval(ping);
      writeSseChunk(res, { id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { content: replyText }, finish_reason: null }] });
      writeSseChunk(res, { id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
      res.write('data: [DONE]\n\n');
      res.end();
    } catch (err: unknown) {
      clearInterval(ping);
      const msg = err instanceof Error ? err.message : String(err);
      writeSseChunk(res, { id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { content: `Error: ${msg}` }, finish_reason: 'stop' }] });
      res.write('data: [DONE]\n\n');
      res.end();
    }
  }
}

function formatImageMarkdown(res: Awaited<ReturnType<PoolRouter['generateImage']>>): string {
  if (res.images.length === 0) {
    return res.text || 'Runable completed without returning an image URL.';
  }
  const imgs = res.images.map((img, i) => `![Generated Image ${i + 1}](${img.url})`).join('\n\n');
  return res.text ? `${imgs}\n\n${res.text}` : imgs;
}

function extractRequestReferenceImages(req: Record<string, unknown>): ReferenceImageInput[] {
  const out: ReferenceImageInput[] = [];
  if (Array.isArray(req.uploadedFiles)) {
    for (const item of req.uploadedFiles) {
      if (item && typeof item === 'object' && Buffer.isBuffer((item as { bytes?: unknown }).bytes)) {
        const rec = item as { bytes: Buffer; mimeType?: string; filename?: string };
        out.push({ bytes: rec.bytes, mimeType: rec.mimeType || 'image/png', filename: rec.filename });
      }
    }
  }
  const fields = ['image', 'image[]', 'images', 'image_url', 'image_urls', 'reference_images'];
  for (const field of fields) {
    const val = req[field];
    if (typeof val === 'string' && val.trim()) {
      out.push(val.trim());
    } else if (Array.isArray(val)) {
      for (const elem of val) {
        if (typeof elem === 'string' && elem.trim()) out.push(elem.trim());
      }
    }
  }
  return out;
}

function extractImageUrlsFromContent(content: unknown): string[] {
  const urls: string[] = [];
  if (typeof content === 'string') {
    for (const m of content.matchAll(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/g)) {
      urls.push(m[1]);
    }
    return urls;
  }
  if (!Array.isArray(content)) return urls;

  for (const part of content) {
    if (!part || typeof part !== 'object') continue;
    const p = part as Record<string, unknown>;
    if ((p.type === 'image_url' || p.type === 'input_image') && p.image_url) {
      if (typeof p.image_url === 'string' && p.image_url.trim()) {
        urls.push(p.image_url.trim());
      } else if (typeof p.image_url === 'object' && typeof (p.image_url as { url?: unknown }).url === 'string') {
        urls.push((p.image_url as { url: string }).url.trim());
      }
    } else if (p.type === 'input_image' && typeof p.url === 'string' && p.url.trim()) {
      urls.push(p.url.trim());
    } else if (p.type === 'image' && p.source && typeof p.source === 'object') {
      const src = p.source as Record<string, unknown>;
      if (src.type === 'base64' && typeof src.data === 'string' && src.data.trim()) {
        const media = typeof src.media_type === 'string' ? src.media_type : 'image/png';
        urls.push(`data:${media};base64,${src.data.trim()}`);
      } else if (typeof src.url === 'string' && src.url.trim()) {
        urls.push(src.url.trim());
      }
    }
  }
  return urls;
}

function extractLastUserInput(
  messages: unknown[],
  fallbackToHistoryImages: boolean
): { prompt: string; referenceImages: string[] } {
  let prompt = '';
  let lastUserIdx = -1;
  let referenceImages: string[] = [];

  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m || typeof m !== 'object') continue;
    const rec = m as Record<string, unknown>;
    if (rec.role !== 'user') continue;
    lastUserIdx = i;
    if (typeof rec.content === 'string') {
      prompt = rec.content.trim();
      referenceImages = extractImageUrlsFromContent(rec.content);
    } else if (Array.isArray(rec.content)) {
      const texts = rec.content
        .map((p) => (p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string' ? (p as { text: string }).text : ''))
        .filter(Boolean);
      prompt = texts.join('\n').trim();
      referenceImages = extractImageUrlsFromContent(rec.content);
    }
    break;
  }

  // Only inherit prior-turn images when caller explicitly chose an *-edit model without attaching a new image.
  if (fallbackToHistoryImages && referenceImages.length === 0 && lastUserIdx > 0) {
    for (let i = lastUserIdx - 1; i >= 0; i--) {
      const m = messages[i];
      if (!m || typeof m !== 'object') continue;
      const found = extractImageUrlsFromContent((m as Record<string, unknown>).content);
      if (found.length > 0) {
        referenceImages = found;
        break;
      }
    }
  }

  return { prompt, referenceImages };
}

function writeSseChunk(res: ServerResponse, payload: unknown): void {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

export function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

export function sendOpenAiError(
  res: ServerResponse,
  status: number,
  message: string,
  type = 'api_error',
  param?: string
): void {
  sendJson(res, status, {
    error: {
      message,
      type,
      ...(param ? { param } : {})
    }
  });
}
