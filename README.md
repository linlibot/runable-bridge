# runable-bridge

Multi-account OAuth 2.1 pool & protocol gateway for [Runable](https://runable.com/) (`https://api.runable.com/api/mcp`), exposing:

- **MCP Server (`/mcp` & `/mcp?profile=full`)**: `generate_image`, `run_task`, `list_upstream_tools`, `pool_status`, `pool_control`
- **OpenAI-Compatible Image & Chat APIs**:
  - `GET /v1/models`
  - `POST /v1/images/generations` (supports optional `image` / `image_url` / `reference_images`)
  - `POST /v1/images/edits` (supports `multipart/form-data` binary file uploads & JSON reference URLs / data URIs)
  - `POST /v1/chat/completions` (streaming SSE & non-streaming, including multimodal `image_url` / `input_image` parts and multi-turn `*-edit` image inheritance)
- **Local Public Image Cache (`/images/<id>.<ext>`)**: Downloads Runable deliverable images locally and stages uploaded/base64 reference images over HTTPS so Runable's cloud sandbox can fetch them directly.
- **Web Admin Console (`/admin`)**: OAuth 2.1 DCR + PKCE authorization helper, pool management, and quick test panel.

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
2. Click **打开 Runable 授权页面** to complete OAuth 2.1 login on `runable.com`.
3. Paste the callback URL (`?code=...&state=...`) if not redirected automatically, or let `/oauth/callback` finish automatically when hosted under your `RUNABLE_PUBLIC_BASE_URL`.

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

Direct `runable-bridge` calls also accept raw upstream Runable IDs (e.g., `fal-ai/flux-2/turbo`) and aspect ratios (`1:1`, `4:3`, `3:4`, `3:2`, `2:3`, `16:9`, `9:16`, `5:4`, `4:5`, `21:9`).

## Development & Tests

```bash
npm install
npm test
```
