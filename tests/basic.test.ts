import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ALL_RUNABLE_EXPOSED_MODEL_IDS, resolveRunableModel, upgradeModelForEdit } from '../src/models.js';
import { createGatewayApp } from '../src/server.js';

test('runable-bridge starts, saves images, and enforces gateway auth', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'runable-bridge-test-'));
  const app = await createGatewayApp({ dataDir: tmpDir, host: '127.0.0.1', port: 0 });
  const { port } = await app.start();
  const base = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    const hJson = (await health.json()) as { ok: boolean; service: string };
    assert.equal(hJson.ok, true);
    assert.equal(hJson.service, 'runable-bridge');

    const unauth = await fetch(`${base}/v1/models`);
    assert.equal(unauth.status, 401);

    const key = app.store.getConfig().gatewayApiKey;
    const badJson = await fetch(`${base}/v1/images/generations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: '{invalid-json'
    });
    assert.equal(badJson.status, 400);
    const badErr = (await badJson.json()) as { error: { type: string } };
    assert.equal(badErr.error.type, 'invalid_request_error');
    const authModels = await fetch(`${base}/v1/models`, {
      headers: { Authorization: `Bearer ${key}` }
    });
    assert.equal(authModels.status, 200);
    const modelsJson = (await authModels.json()) as { data: Array<{ id: string }> };
    const returnedIds = new Set(modelsJson.data.map((m) => m.id));
    for (const id of ALL_RUNABLE_EXPOSED_MODEL_IDS) {
      assert.ok(returnedIds.has(id), `Expected /v1/models to expose ${id}`);
    }

    const rec = await app.store.saveImage(Buffer.from('fake-png-bytes'), 'image/png');
    const imgRes = await fetch(`${base}/images/${rec.id}`);
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get('content-type'), 'image/png');
  } finally {
    await app.stop();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('runable-bridge handles runable_start_task -> runable_get_task -> runable_get_deliverable resource_link', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'runable-bridge-flow-'));
  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const inputRefPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x01, 0x02, 0x03, 0x04]);
  const startedPrompts: string[] = [];
  let lastRefEcho = '';

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://signed.e2b.app/out.png') {
      return new Response(fakePng, { status: 200, headers: { 'content-type': 'image/png' } });
    }
    if (url === 'https://api.runable.com/api/mcp') {
      const req = JSON.parse(String(init?.body || '{}')) as { id?: number; method: string; params?: { name?: string; arguments?: Record<string, unknown> } };
      if (req.method === 'initialize') {
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: '2025-03-26' } }), {
          status: 200,
          headers: { 'content-type': 'application/json', 'mcp-session-id': 'sess-1' }
        });
      }
      if (req.method === 'notifications/initialized') {
        return new Response('', { status: 204 });
      }
      if (req.method === 'tools/list') {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: req.id,
            result: {
              tools: [
                { name: 'runable_start_task', inputSchema: { type: 'object', properties: { prompt: { type: 'string' } } } },
                { name: 'runable_get_task', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, mode: { type: 'string' } } } },
                { name: 'runable_get_deliverable', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, name: { type: 'string' } } } }
              ]
            }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (req.method === 'tools/call') {
        const name = req.params?.name;
        if (name === 'runable_start_task') {
          const p = String(req.params?.arguments?.prompt ?? '');
          startedPrompts.push(p);
          const m = p.match(/Reference Image 1: (https?:\/\/\S+)/);
          lastRefEcho = m ? m[1] : '';
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: req.id,
              result: {
                content: [{ type: 'text', text: 'Started' }],
                structuredContent: { taskId: 'task-123', status: 'working', working: true, deliverables: [] }
              }
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (name === 'runable_get_task') {
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: req.id,
              result: {
                content: [{ type: 'text', text: 'Done' }],
                structuredContent: {
                  taskId: 'task-123',
                  status: 'completed',
                  working: false,
                  reply: lastRefEcho ? `Downloaded ${lastRefEcho} and created image` : 'Image created',
                  deliverables: [{ name: 'Art Canvas', previewType: 'canvas' }]
                }
              }
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (name === 'runable_get_deliverable') {
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: req.id,
              result: {
                content: [
                  { type: 'text', text: 'art.png is ready.' },
                  { type: 'resource_link', name: 'art.png', uri: 'https://signed.e2b.app/out.png', mimeType: 'image/png' }
                ],
                structuredContent: { filename: 'art.png', mimeType: 'image/png', action: 'download' }
              }
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
      }
    }
    return new Response('not found', { status: 404 });
  };

  const app = await createGatewayApp({ dataDir: tmpDir, host: '127.0.0.1', port: 0, fetchImpl: mockFetch });
  await app.store.mutate((d) => {
    d.accounts.push({
      alias: 'mock-1',
      accessToken: 'tok-1',
      status: 'HEALTHY',
      priority: 1,
      successCount: 0,
      errorCount: 0,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
  });
  const { port } = await app.start();
  const base = `http://127.0.0.1:${port}`;
  const key = app.store.getConfig().gatewayApiKey;

  try {
    const genRes = await fetch(`${base}/v1/images/generations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: 'runable-gpt-image-2.5-sunburst-2k', prompt: 'A cat on the moon' })
    });
    assert.equal(genRes.status, 200);
    const json = JSON.parse((await genRes.text()).trim()) as { data: Array<{ url: string }> };
    assert.equal(startedPrompts.length, 1);
    assert.match(startedPrompts[0], /openai\/gpt-image-2\.5-sunburst/);
    assert.match(startedPrompts[0], /Resolution: 2K/);
    assert.equal(json.data.length, 1);
    assert.ok(json.data[0].url.startsWith(`${base}/images/`));

    const imgRes = await fetch(json.data[0].url);
    assert.equal(imgRes.status, 200);
    assert.deepEqual(Buffer.from(await imgRes.arrayBuffer()), fakePng);

    // 1) Test POST /v1/images/edits with multipart/form-data file upload & input-URL filtering
    const fd = new FormData();
    fd.append('model', 'runable-flux-2-turbo');
    fd.append('prompt', 'Add warm sunset rim light');
    fd.append('image', new Blob([inputRefPng], { type: 'image/png' }), 'input.png');

    const editRes = await fetch(`${base}/v1/images/edits`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: fd
    });
    assert.equal(editRes.status, 200);
    const editJson = JSON.parse((await editRes.text()).trim()) as { data: Array<{ url: string }> };
    assert.equal(editJson.data.length, 1);
    assert.equal(startedPrompts.length, 2);
    assert.match(startedPrompts[1], /fal-ai\/flux-2\/turbo\/edit/);
    const editRefMatch = startedPrompts[1].match(/Reference Image 1: (http:\/\/127\.0\.0\.1:\d+\/images\/[a-f0-9]+\.png)/);
    assert.ok(editRefMatch, 'Expected uploaded reference image to be staged under /images/');
    assert.notEqual(editJson.data[0].url, editRefMatch[1]);
    const editOutFetch = await fetch(editJson.data[0].url);
    assert.equal(editOutFetch.status, 200);
    assert.deepEqual(Buffer.from(await editOutFetch.arrayBuffer()), fakePng);
    const stagedFetch = await fetch(editRefMatch[1]);
    assert.equal(stagedFetch.status, 200);
    assert.deepEqual(Buffer.from(await stagedFetch.arrayBuffer()), inputRefPng);

    // 2) Test POST /v1/chat/completions with base64 data URI image_url + specific model
    const b64Uri = `data:image/png;base64,${fakePng.toString('base64')}`;
    const chatEditRes = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: 'runable-nano-banana-2-2k',
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Turn the background into starry night' },
              { type: 'image_url', image_url: { url: b64Uri } }
            ]
          }
        ]
      })
    });
    assert.equal(chatEditRes.status, 200);
    const chatJson = (await chatEditRes.json()) as { choices: Array<{ message: { content: string } }> };
    assert.match(chatJson.choices[0].message.content, /!\[Generated Image 1\]/);
    assert.equal(startedPrompts.length, 3);
    assert.match(startedPrompts[2], /google\/gemini-3\.1-flash-image/);
    assert.match(startedPrompts[2], /Resolution: 2K/);
    assert.match(startedPrompts[2], /Reference Image 1: http:\/\/127\.0\.0\.1:\d+\/images\/[a-f0-9]+\.png/);

    // 3) Test multi-turn *-edit model inheriting previous generated image URL
    const followRes = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: 'runable-seedream-5-pro-edit',
        messages: [
          { role: 'user', content: 'Generate teacup' },
          { role: 'assistant', content: `![Generated Image 1](${json.data[0].url})` },
          { role: 'user', content: 'Add steam rising' }
        ]
      })
    });
    assert.equal(followRes.status, 200);
    await followRes.json();
    assert.equal(startedPrompts.length, 4);
    assert.match(startedPrompts[3], /bytedance\/seedream\/v5\/pro\/edit/);
    assert.ok(startedPrompts[3].includes(`Reference Image 1: ${json.data[0].url}`));
  } finally {
    await app.stop();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('resolveRunableModel maps selectable IDs, raw upstream IDs, and presets', () => {
  assert.deepEqual(resolveRunableModel('runable-image'), { requestedId: 'runable-image', isAuto: true });
  assert.equal(resolveRunableModel('runable-flux-2-turbo').upstreamId, 'fal-ai/flux-2/turbo');
  assert.equal(resolveRunableModel('runable-flux-2-turbo-edit').upstreamId, 'fal-ai/flux-2/turbo/edit');
  assert.equal(upgradeModelForEdit(resolveRunableModel('runable-flux-2-turbo')).upstreamId, 'fal-ai/flux-2/turbo/edit');
  assert.equal(upgradeModelForEdit(resolveRunableModel('runable-seedream-5-pro')).upstreamId, 'bytedance/seedream/v5/pro/edit');

  const flare4k = resolveRunableModel('runable-gpt-image-2.5-flare-4k');
  assert.equal(flare4k.upstreamId, 'openai/gpt-image-2.5-flare');
  assert.equal(flare4k.resolution, '4K');

  const nano512 = resolveRunableModel('runable-nano-banana-2-512');
  assert.equal(nano512.upstreamId, 'google/gemini-3.1-flash-image');
  assert.equal(nano512.resolution, '0.5K');

  assert.equal(resolveRunableModel('nano-banana-pro-4k').upstreamId, 'google/gemini-3-pro-image');
  assert.equal(resolveRunableModel('bytedance/seedream/v5/pro/edit').upstreamId, 'bytedance/seedream/v5/pro/edit');
  assert.equal(resolveRunableModel('runable-seedream-5-pro').upstreamId, 'bytedance/seedream/v5/pro/text-to-image');
});
