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

test('empty pool returns 503 preflight, image cache prunes by TTL/cap, and admin 3D APIs work', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'runable-bridge-ops-'));
  const app = await createGatewayApp({ dataDir: tmpDir, host: '127.0.0.1', port: 0, maxCachedImages: 2, imageTtlHours: 72 });
  const { port } = await app.start();
  const base = `http://127.0.0.1:${port}`;
  const key = app.store.getConfig().gatewayApiKey;
  const adminPw = app.store.getConfig().adminPassword;

  try {
    // 1) Pre-flight 503 when pool has no healthy accounts
    const img503 = await fetch(`${base}/v1/images/generations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ prompt: 'A red fox' })
    });
    assert.equal(img503.status, 503);
    const chat503 = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: 'runable-image', messages: [{ role: 'user', content: 'A red fox' }] })
    });
    assert.equal(chat503.status, 503);

    // 2) Image cache cap eviction (maxCachedImages = 2)
    const r1 = await app.store.saveImage(Buffer.from('img-1'), 'image/png');
    await new Promise((r) => setTimeout(r, 15));
    const r2 = await app.store.saveImage(Buffer.from('img-2'), 'image/png');
    await new Promise((r) => setTimeout(r, 15));
    const r3 = await app.store.saveImage(Buffer.from('img-3'), 'image/png');
    const pruned = await app.store.pruneExpiredImages();
    assert.equal(pruned.remaining, 2);
    assert.equal(await app.store.readImage(r1.id), null);
    assert.notEqual(await app.store.readImage(r2.id), null);
    assert.notEqual(await app.store.readImage(r3.id), null);

    // 3) 3D Image Darkroom Admin UI + HEAD /admin + State / Pool Control / Cache Prune APIs
    const headAdmin = await fetch(`${base}/admin`, { method: 'HEAD' });
    assert.equal(headAdmin.status, 200);
    const adminHtml = await fetch(`${base}/admin`);
    assert.equal(adminHtml.status, 200);
    const html = await adminHtml.text();
    assert.match(html, /IMAGE DARKROOM/);
    assert.match(html, /mountPaperCraftAdmin/);
    assert.match(html, /setGalleryImages/);

    await app.store.mutate((d) => {
      d.accounts.push({
        alias: 'ops-1',
        accessToken: 'tok-ops',
        status: 'HEALTHY',
        priority: 1,
        successCount: 0,
        errorCount: 0,
        createdAt: Date.now(),
        updatedAt: Date.now()
      });
    });

    const stateRes = await fetch(`${base}/admin/api/state`, {
      headers: { Authorization: `Bearer ${adminPw}` }
    });
    assert.equal(stateRes.status, 200);
    const st = (await stateRes.json()) as {
      cache: { count: number };
      recentImages: Array<{ id: string; url: string }>;
      models: { allIds: string[] };
      pool: { strategy: string };
    };
    assert.equal(st.cache.count, 2);
    assert.equal(st.recentImages.length, 2);
    assert.equal(st.models.allIds.length, ALL_RUNABLE_EXPOSED_MODEL_IDS.length);

    const ctrlRes = await fetch(`${base}/admin/api/pool/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminPw}` },
      body: JSON.stringify({ action: 'set_strategy', strategy: 'sequential_drain' })
    });
    assert.equal(ctrlRes.status, 200);
    assert.equal(app.store.getConfig().strategy, 'sequential_drain');

    const pruneRes = await fetch(`${base}/admin/api/cache/prune`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminPw}` },
      body: JSON.stringify({ clearAll: true })
    });
    assert.equal(pruneRes.status, 200);
    const pruneJson = (await pruneRes.json()) as { ok: boolean; removed: number; remaining: number };
    assert.equal(pruneJson.ok, true);
    assert.equal(pruneJson.removed, 2);
    assert.equal(pruneJson.remaining, 0);
  } finally {
    await app.stop();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('mid-task 401 on runable_get_task refreshes OAuth token and succeeds', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'runable-bridge-refresh-'));
  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let refreshedOnce = false;

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization || '';

    if (url === 'https://api.runable.com/api/auth/oauth2/token') {
      refreshedOnce = true;
      return new Response(JSON.stringify({ access_token: 'tok-fresh', refresh_token: 'ref-2', expires_in: 3600 }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }
    if (url === 'https://signed.e2b.app/refreshed.png') {
      return new Response(fakePng, { status: 200, headers: { 'content-type': 'image/png' } });
    }
    if (url === 'https://api.runable.com/api/mcp') {
      const req = JSON.parse(String(init?.body || '{}')) as { id?: number; method: string; params?: { name?: string } };
      if (req.method === 'initialize') {
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: '2025-03-26' } }), {
          status: 200,
          headers: { 'content-type': 'application/json', 'mcp-session-id': 'sess-r' }
        });
      }
      if (req.method === 'notifications/initialized') return new Response('', { status: 204 });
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
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: req.id,
              result: {
                content: [{ type: 'text', text: 'Started' }],
                structuredContent: { taskId: 'task-r1', status: 'working', working: true, deliverables: [] }
              }
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (name === 'runable_get_task') {
          if (auth !== 'Bearer tok-fresh') {
            return new Response(JSON.stringify({ error: 'token expired' }), { status: 401, headers: { 'content-type': 'application/json' } });
          }
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: req.id,
              result: {
                content: [{ type: 'text', text: 'Done' }],
                structuredContent: {
                  taskId: 'task-r1',
                  status: 'completed',
                  working: false,
                  reply: 'Done after refresh',
                  deliverables: [{ name: 'out.png', previewType: 'canvas' }]
                }
              }
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (name === 'runable_get_deliverable') {
          assert.equal(auth, 'Bearer tok-fresh');
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: req.id,
              result: {
                content: [{ type: 'resource_link', name: 'out.png', uri: 'https://signed.e2b.app/refreshed.png', mimeType: 'image/png' }]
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
      alias: 'refresh-1',
      accessToken: 'tok-old',
      refreshToken: 'ref-1',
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
    const res = await fetch(`${base}/v1/images/generations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ prompt: 'Golden sunrise over mountains' })
    });
    assert.equal(res.status, 200);
    const json = JSON.parse((await res.text()).trim()) as { data: Array<{ url: string }> };
    assert.equal(refreshedOnce, true);
    assert.equal(json.data.length, 1);
    assert.equal(app.store.getAccounts()[0].accessToken, 'tok-fresh');
  } finally {
    await app.stop();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('usage tracking, quota calibration, 402 next-day exhaustion failover, and account task lookup', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'runable-bridge-quota-'));
  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization || '';
    if (url === 'https://signed.e2b.app/q.png') {
      return new Response(fakePng, { status: 200, headers: { 'content-type': 'image/png' } });
    }
    if (url === 'https://api.runable.com/api/mcp') {
      const req = JSON.parse(String(init?.body || '{}')) as { id?: number; method: string; params?: { name?: string } };
      if (req.method === 'initialize') {
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: '2025-03-26' } }), {
          status: 200,
          headers: { 'content-type': 'application/json', 'mcp-session-id': 'sess-q' }
        });
      }
      if (req.method === 'notifications/initialized') return new Response('', { status: 204 });
      if (req.method === 'tools/list') {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: req.id,
            result: {
              tools: [
                { name: 'runable_start_task', inputSchema: { type: 'object', properties: { prompt: { type: 'string' } } } },
                { name: 'runable_get_task', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, mode: { type: 'string' } } } },
                { name: 'runable_get_deliverable', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, name: { type: 'string' } } } },
                { name: 'runable_list_tasks', inputSchema: { type: 'object', properties: { limit: { type: 'number' } } } }
              ]
            }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (req.method === 'tools/call') {
        const name = req.params?.name;
        if (name === 'runable_list_tasks') {
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: req.id,
              result: {
                content: [{ type: 'text', text: 't-1 — Studio Test (completed)' }],
                structuredContent: {
                  tasks: [{ taskId: 't-1', title: 'Studio Test', status: 'completed', url: 'https://runable.com/chat/t-1' }]
                }
              }
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (name === 'runable_start_task') {
          // Account q-1 hits 402 credit exhaustion; failover routes to q-2
          if (auth === 'Bearer tok-q1') {
            return new Response(JSON.stringify({ error: 'Insufficient credits' }), {
              status: 402,
              headers: { 'content-type': 'application/json' }
            });
          }
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: req.id,
              result: {
                content: [{ type: 'text', text: 'Started' }],
                structuredContent: {
                  taskId: 'task-q2',
                  status: 'completed',
                  working: false,
                  reply: 'Done',
                  deliverables: [{ name: 'q.png', previewType: 'canvas' }]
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
                content: [{ type: 'resource_link', name: 'q.png', uri: 'https://signed.e2b.app/q.png', mimeType: 'image/png' }]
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
    d.config.strategy = 'sequential_drain';
    d.accounts.push(
      {
        alias: 'q-1',
        accessToken: 'tok-q1',
        status: 'HEALTHY',
        priority: 1,
        successCount: 0,
        errorCount: 0,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        alias: 'q-2',
        accessToken: 'tok-q2',
        status: 'HEALTHY',
        priority: 2,
        successCount: 0,
        errorCount: 0,
        createdAt: Date.now() + 1,
        updatedAt: Date.now() + 1
      }
    );
  });
  const { port } = await app.start();
  const base = `http://127.0.0.1:${port}`;
  const key = app.store.getConfig().gatewayApiKey;
  const adminPw = app.store.getConfig().adminPassword;

  try {
    // Calibrate q-2 to 1200 remaining credits, 150 est credits/image
    const calRes = await fetch(`${base}/admin/api/account/quota`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminPw}` },
      body: JSON.stringify({ alias: 'q-2', tier: 'free', remainingCredits: 1200, estCreditsPerImage: 150 })
    });
    assert.equal(calRes.status, 200);

    // Run image generation -> q-1 gets 402 exhausted, fails over to q-2 and succeeds!
    const genRes = await fetch(`${base}/v1/images/generations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: 'runable-flux-2-turbo', prompt: 'Minimal clockwork lantern' })
    });
    assert.equal(genRes.status, 200);
    const genJson = JSON.parse((await genRes.text()).trim()) as { runable_meta: { account: string }; data: Array<{ url: string }> };
    assert.equal(genJson.runable_meta.account, 'q-2');
    assert.equal(genJson.data.length, 1);

    // Inspect admin state: q-1 exhausted until next UTC reset; q-2 remaining decremented 1200 -> 1050
    const stRes = await fetch(`${base}/admin/api/state`, {
      headers: { Authorization: `Bearer ${adminPw}` }
    });
    const st = (await stRes.json()) as {
      pool: {
        summary: { todayRequests: number; exhaustedCount: number };
        accounts: Array<{
          alias: string;
          status: string;
          usage: { todayRequests: number; byModel: Record<string, number> };
          quota: { exhausted: boolean; estimatedRemaining: number; nextResetAt: string | null };
        }>;
      };
    };
    assert.equal(st.pool.summary.todayRequests, 1);
    assert.equal(st.pool.summary.exhaustedCount, 1);
    const q1 = st.pool.accounts.find((a) => a.alias === 'q-1')!;
    const q2 = st.pool.accounts.find((a) => a.alias === 'q-2')!;
    assert.equal(q1.status, 'COOLDOWN');
    assert.equal(q1.quota.exhausted, true);
    assert.equal(q1.quota.estimatedRemaining, 0);
    assert.ok(q1.quota.nextResetAt && Date.parse(q1.quota.nextResetAt) > Date.now());
    assert.equal(q2.usage.todayRequests, 1);
    assert.equal(q2.usage.byModel['runable-flux-2-turbo'], 1);
    assert.equal(q2.quota.estimatedRemaining, 1050);

    // Inspect remote tasks via official runable_list_tasks
    const tasksRes = await fetch(`${base}/admin/api/account/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminPw}` },
      body: JSON.stringify({ alias: 'q-2', limit: 5 })
    });
    assert.equal(tasksRes.status, 200);
    const tasksJson = (await tasksRes.json()) as { ok: boolean; tasks: Array<{ taskId: string; title: string }> };
    assert.equal(tasksJson.ok, true);
    assert.equal(tasksJson.tasks.length, 1);
    assert.equal(tasksJson.tasks[0].taskId, 't-1');
  } finally {
    await app.stop();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
