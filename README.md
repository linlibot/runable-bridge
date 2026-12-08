# runable-bridge

Multi-account OAuth 2.1 pool & protocol gateway for [Runable](https://runable.com/) (`https://api.runable.com/api/mcp`), exposing:

- **MCP Server (`/mcp` & `/mcp?profile=full`)**: `generate_image` (with `image_url` / `reference_images`), `run_task`, `list_upstream_tools`, `pool_status`, `pool_control`
- **OpenAI-Compatible Image & Chat APIs**:
  - `GET /v1/models`
  - `POST /v1/images/generations` (supports optional `image` / `image_url` / `reference_images`)
  - `POST /v1/images/edits` (supports `multipart/form-data` binary file uploads & JSON reference URLs / data URIs)
  - `POST /v1/chat/completions` (streaming SSE & non-streaming, including multimodal `image_url` / `input_image` parts and multi-turn `*-edit` image inheritance)
  - Returns HTTP `503` immediately before flushing streaming headers when no healthy account is available in the pool so upstream aggregators (e.g. New API) can fail over cleanly
- **Auto-Pruning Local Image Cache (`/images/<id>.<ext>`)**: Caches Runable deliverable images locally, stages uploaded/base64 reference images over HTTPS for Runable's cloud sandbox, and automatically prunes expired / over-cap files (`RUNABLE_IMAGE_TTL_HOURS`, `RUNABLE_MAX_CACHED_IMAGES`)
- **3D Image Darkroom Atelier Admin Console (`/admin`)**: Interactive 3D floating island console with Day / Night / Darkroom lighting, Sun / Snow / Rain weather particles, live 3D artist easel & hanging Polaroid gallery showing recent cached outputs, OAuth 2.1 DCR + PKCE helper, pool strategy & account controls, per-account daily/monthly usage & estimated quota progress bars with `402` next-UTC-day auto-recovery + on-demand `runable_list_tasks` inspection, 23-model image generation & image-to-image playground, and cache management

## Quick Start (Docker Compose)

```bash
cp .env.example .env
# Edit .env and set RUNABLE_PUBLIC_BASE_URL to your reachable HTTPS base URL
docker compose up -d --build
```

Verify health:

```bash
curl http://127.0.0.1:8788/health
```

Print auto-generated `gatewayApiKey` and `adminPassword`:

```bash
docker exec runable-bridge node dist/src/cli.js print-credentials
```

## Authorize Runable Accounts

1. Open `https://your-domain.example.com/admin` and sign in with `adminPassword`.
2. Open **接入邮筒** (or click the 3D origami postbox on the island) and click **打开 Runable 授权页面** to complete OAuth 2.1 login on `runable.com`.
3. If your browser does not auto-redirect back to `/oauth/callback`, paste the full callback URL (`?code=...&state=...`) in the manual fallback input.

## Usage Examples

### 1. Text-to-Image (`POST /v1/images/generations`)

```bash
curl -X POST https://your-domain.example.com/v1/images/generations \
  -H "Authorization: Bearer <GATEWAY_API_KEY>" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "runable-flux-2-turbo",
    "prompt": "Minimalist studio photo of a glass teacup on warm oak wood, soft morning light",
    "size": "1024x1024"
  }'
```

### 2. Image-to-Image Multipart Upload (`POST /v1/images/edits`)

```bash
curl -X POST https://your-domain.example.com/v1/images/edits \
  -H "Authorization: Bearer <GATEWAY_API_KEY>" \
  -F "model=runable-flux-2-turbo-edit" \
  -F "prompt=Keep the glass teacup on wood, add soft white steam and a green matcha macaron beside it" \
  -F "image=@./input.png;type=image/png"
```

### 3. Multimodal Chat Image Editing (`POST /v1/chat/completions`)

```bash
curl -X POST https://your-domain.example.com/v1/chat/completions \
  -H "Authorization: Bearer <GATEWAY_API_KEY>" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "runable-nano-banana-2-2k",
    "messages": [
      {
        "role": "user",
        "content": [
          { "type": "text", "text": "Turn the background into a rainy Kyoto night street" },
          { "type": "image_url", "image_url": { "url": "https://example.com/photo.png" } }
        ]
      }
    ]
  }'
```

### 4. MCP Client Configuration (`mcp_config.json`)

```json
{
  "mcpServers": {
    "runable-bridge": {
      "serverUrl": "https://your-domain.example.com/mcp",
      "headers": {
        "Authorization": "Bearer <GATEWAY_API_KEY>"
      }
    }
  }
}
```

### 5. New API Channel Setup

- **Channel Type**: `OpenAI`
- **Base URL**: `https://your-domain.example.com`
- **API Key**: `<GATEWAY_API_KEY>`
- **Models**: Fetch from `/v1/models` (23 `runable-*` models)

## Supported Selectable Models

| Gateway Model ID | Runable Upstream Model | Resolution Presets |
| :--- | :--- | :--- |
| `runable-flux-2-turbo` | `fal-ai/flux-2/turbo` | Default (auto-upgrades to `/edit` with references) |
| `runable-flux-2-turbo-edit` | `fal-ai/flux-2/turbo/edit` | Default (up to 4 refs) |
| `runable-gpt-image-2.5-flare` (`-1k`, `-2k`, `-4k`) | `openai/gpt-image-2.5-flare` | `1K`, `2K`, `4K` (up to 16 refs) |
| `runable-gpt-image-2.5-sunburst` (`-1k`, `-2k`, `-4k`) | `openai/gpt-image-2.5-sunburst` | `1K`, `2K`, `4K` (up to 16 refs) |
| `runable-nano-banana-2` (`-512`, `-1k`, `-2k`, `-4k`) | `google/gemini-3.1-flash-image` | `0.5K`, `1K`, `2K`, `4K` (up to 14 refs) |
| `runable-nano-banana-pro` (`-2k`, `-4k`) | `google/gemini-3-pro-image` | `2K`, `4K` (up to 14 refs) |
| `runable-seedream-5-pro` | `bytedance/seedream/v5/pro/text-to-image` | Default (auto-upgrades to `/edit` with references) |
| `runable-seedream-5-pro-edit` | `bytedance/seedream/v5/pro/edit` | Default (up to 10 refs) |
| `runable-image`, `runable-canvas`, `runable-agent` | Auto / General Agent | Default |

Direct `runable-bridge` calls also accept raw upstream Runable IDs (e.g. `fal-ai/flux-2/turbo`) and aspect ratios (`1:1`, `4:3`, `3:4`, `3:2`, `2:3`, `16:9`, `9:16`, `5:4`, `4:5`, `21:9`).

## Development & Tests

```bash
npm install
npm test
```
