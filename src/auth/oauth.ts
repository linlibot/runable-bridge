import crypto from 'node:crypto';
import { StoreManager } from '../store.js';
import { RunableAccount } from '../types.js';
import { FetchLike, UpstreamMcpClient } from '../upstream/mcpClient.js';

export interface RunableOAuthEndpoints {
  registrationEndpoint: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  userinfoEndpoint: string;
  resource: string;
  scope: string;
}

const DEFAULT_ENDPOINTS: RunableOAuthEndpoints = {
  registrationEndpoint:
    process.env.RUNABLE_OAUTH_REGISTER_URL || 'https://api.runable.com/api/auth/oauth2/register',
  authorizationEndpoint:
    process.env.RUNABLE_OAUTH_AUTHORIZE_URL || 'https://api.runable.com/api/auth/oauth2/authorize',
  tokenEndpoint:
    process.env.RUNABLE_OAUTH_TOKEN_URL || 'https://api.runable.com/api/auth/oauth2/token',
  userinfoEndpoint:
    process.env.RUNABLE_OAUTH_USERINFO_URL || 'https://api.runable.com/api/auth/oauth2/userinfo',
  resource: process.env.RUNABLE_MCP_URL || 'https://api.runable.com/api/mcp',
  scope: 'openid email profile offline_access mcp:tasks.read mcp:tasks.write'
};

export class OAuthManager {
  private readonly endpoints: RunableOAuthEndpoints;
  private readonly fetchImpl: FetchLike;
  private readonly refreshInFlight = new Map<string, Promise<string>>();

  constructor(
    private readonly store: StoreManager,
    private readonly mcpClient: UpstreamMcpClient,
    options?: { endpoints?: Partial<RunableOAuthEndpoints>; fetchImpl?: FetchLike }
  ) {
    this.endpoints = { ...DEFAULT_ENDPOINTS, ...options?.endpoints };
    this.fetchImpl = options?.fetchImpl || fetch;
  }

  async ensureRegisteredClient(redirectUri: string): Promise<string> {
    const existing = this.store.getData().oauthClients[redirectUri];
    if (existing?.clientId) return existing.clientId;

    const isLoopback = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(redirectUri);
    const res = await this.fetchImpl(this.endpoints.registrationEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'runable-bridge/1.0'
      },
      body: JSON.stringify({
        client_name: 'runable-bridge',
        redirect_uris: [redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        application_type: isLoopback ? 'native' : 'web'
      })
    });

    const text = await res.text();
    if (!res.ok) {
      throw new Error(`OAuth DCR failed (${res.status}): ${text.slice(0, 300)}`);
    }
    const json = JSON.parse(text) as { client_id?: string };
    if (!json.client_id) {
      throw new Error('OAuth DCR response missing client_id');
    }

    await this.store.mutate((d) => {
      d.oauthClients[redirectUri] = {
        clientId: json.client_id!,
        redirectUri,
        createdAt: Date.now()
      };
    });
    return json.client_id;
  }

  async startOAuthFlow(alias: string, redirectUri: string) {
    const cleanAlias = alias.trim();
    if (!/^[a-zA-Z0-9._-]{1,40}$/.test(cleanAlias)) {
      throw new Error('Account alias must match ^[a-zA-Z0-9._-]{1,40}$');
    }

    const clientId = await this.ensureRegisteredClient(redirectUri);
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    const state = crypto.randomBytes(20).toString('base64url');

    await this.store.mutate((d) => {
      d.pendingOAuth[state] = {
        state,
        alias: cleanAlias,
        codeVerifier,
        redirectUri,
        clientId,
        createdAt: Date.now()
      };
    });

    const url = new URL(this.endpoints.authorizationEndpoint);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('scope', this.endpoints.scope);
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('resource', this.endpoints.resource);

    return { authorizeUrl: url.toString(), state, redirectUri, clientId };
  }

  async completeOAuthFlow(input: {
    callbackUrl?: string;
    state?: string;
    code?: string;
  }): Promise<RunableAccount> {
    let code = input.code?.trim();
    let state = input.state?.trim();

    if (input.callbackUrl?.trim()) {
      const parsed = new URL(input.callbackUrl.trim());
      const err = parsed.searchParams.get('error');
      if (err) {
        throw new Error(`OAuth returned error: ${err} ${parsed.searchParams.get('error_description') || ''}`.trim());
      }
      code = code || parsed.searchParams.get('code') || undefined;
      state = state || parsed.searchParams.get('state') || undefined;
    }

    if (!code || !state) {
      throw new Error('Missing OAuth code or state');
    }

    const pending = this.store.getData().pendingOAuth[state];
    if (!pending) {
      throw new Error('OAuth state not found or expired; please start a new authorization flow');
    }

    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: pending.redirectUri,
      client_id: pending.clientId,
      code_verifier: pending.codeVerifier,
      resource: this.endpoints.resource
    });

    const tokenRes = await this.fetchImpl(this.endpoints.tokenEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'runable-bridge/1.0'
      },
      body: form.toString()
    });

    const tokenBody = await tokenRes.text();
    if (!tokenRes.ok) {
      throw new Error(`OAuth token exchange failed (${tokenRes.status}): ${tokenBody.slice(0, 300)}`);
    }

    const tokens = JSON.parse(tokenBody) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    if (!tokens.access_token) {
      throw new Error('OAuth token response missing access_token');
    }

    const identity = await this.probeIdentity(tokens.access_token);
    const tools = await this.mcpClient.listTools(tokens.access_token).catch(() => []);

    return await this.store.mutate((d) => {
      delete d.pendingOAuth[state!];
      if (tools.length > 0) {
        d.upstreamTools = tools;
        d.upstreamToolsUpdatedAt = Date.now();
      }

      const now = Date.now();
      const expiresAt = tokens.expires_in ? now + tokens.expires_in * 1000 : undefined;
      const existing = d.accounts.find(
        (a) =>
          a.alias === pending.alias ||
          (identity.userId && a.userId === identity.userId) ||
          (identity.email && a.email === identity.email)
      );

      if (existing) {
        existing.accessToken = tokens.access_token;
        existing.refreshToken = tokens.refresh_token || existing.refreshToken;
        existing.expiresAt = expiresAt;
        existing.scope = tokens.scope || existing.scope;
        existing.clientId = pending.clientId;
        existing.redirectUri = pending.redirectUri;
        existing.userId = identity.userId || existing.userId;
        existing.email = identity.email || existing.email;
        existing.name = identity.name || existing.name;
        existing.status = 'HEALTHY';
        existing.cooldownUntil = undefined;
        existing.lastError = undefined;
        existing.updatedAt = now;
        return existing;
      }

      const maxPriority = d.accounts.reduce((acc, a) => Math.max(acc, a.priority), 0);
      const created: RunableAccount = {
        alias: pending.alias,
        userId: identity.userId,
        email: identity.email,
        name: identity.name,
        clientId: pending.clientId,
        redirectUri: pending.redirectUri,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        expiresAt,
        scope: tokens.scope,
        status: 'HEALTHY',
        priority: maxPriority + 1,
        successCount: 0,
        errorCount: 0,
        createdAt: now,
        updatedAt: now
      };
      d.accounts.push(created);
      return created;
    });
  }

  async importDirectToken(input: {
    alias: string;
    accessToken: string;
    refreshToken?: string;
    clientId?: string;
    expiresInSec?: number;
  }): Promise<RunableAccount> {
    const cleanAlias = input.alias.trim();
    const token = input.accessToken.trim();
    if (!cleanAlias || !token) throw new Error('alias and accessToken are required');

    const identity = await this.probeIdentity(token);
    const tools = await this.mcpClient.listTools(token);

    return await this.store.mutate((d) => {
      if (tools.length > 0) {
        d.upstreamTools = tools;
        d.upstreamToolsUpdatedAt = Date.now();
      }
      const now = Date.now();
      const expiresAt = input.expiresInSec ? now + input.expiresInSec * 1000 : undefined;
      const existing = d.accounts.find((a) => a.alias === cleanAlias);
      if (existing) {
        existing.accessToken = token;
        existing.refreshToken = input.refreshToken?.trim() || existing.refreshToken;
        existing.clientId = input.clientId?.trim() || existing.clientId;
        existing.expiresAt = expiresAt;
        existing.userId = identity.userId || existing.userId;
        existing.email = identity.email || existing.email;
        existing.name = identity.name || existing.name;
        existing.status = 'HEALTHY';
        existing.cooldownUntil = undefined;
        existing.lastError = undefined;
        existing.updatedAt = now;
        return existing;
      }

      const maxPriority = d.accounts.reduce((acc, a) => Math.max(acc, a.priority), 0);
      const created: RunableAccount = {
        alias: cleanAlias,
        userId: identity.userId,
        email: identity.email,
        name: identity.name,
        clientId: input.clientId?.trim(),
        accessToken: token,
        refreshToken: input.refreshToken?.trim(),
        expiresAt,
        status: 'HEALTHY',
        priority: maxPriority + 1,
        successCount: 0,
        errorCount: 0,
        createdAt: now,
        updatedAt: now
      };
      d.accounts.push(created);
      return created;
    });
  }

  async refreshAccessToken(alias: string): Promise<string> {
    const existingFlight = this.refreshInFlight.get(alias);
    if (existingFlight) return await existingFlight;

    const promise = (async () => {
      const account = this.store.getAccounts().find((a) => a.alias === alias);
      if (!account) throw new Error(`Account "${alias}" not found`);
      if (!account.refreshToken) {
        await this.store.mutate((d) => {
          const acc = d.accounts.find((a) => a.alias === alias);
          if (acc) {
            acc.status = 'NEEDS_REAUTH';
            acc.lastError = 'No refresh_token available; please re-authorize via /admin';
            acc.lastErrorAt = Date.now();
          }
        });
        throw new Error(`Account "${alias}" has no refresh_token`);
      }

      const clientId =
        account.clientId ||
        (account.redirectUri ? this.store.getData().oauthClients[account.redirectUri]?.clientId : undefined);

      const form = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: account.refreshToken,
        resource: this.endpoints.resource
      });
      if (clientId) {
        form.set('client_id', clientId);
      }

      const res = await this.fetchImpl(this.endpoints.tokenEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'runable-bridge/1.0'
        },
        body: form.toString()
      });
      const text = await res.text();
      if (!res.ok) {
        await this.store.mutate((d) => {
          const acc = d.accounts.find((a) => a.alias === alias);
          if (acc) {
            acc.status = res.status === 400 || res.status === 401 ? 'NEEDS_REAUTH' : 'COOLDOWN';
            acc.lastError = `Token refresh failed (${res.status}): ${text.slice(0, 200)}`;
            acc.lastErrorAt = Date.now();
          }
        });
        throw new Error(`Token refresh failed for ${alias} (${res.status})`);
      }

      const tokens = JSON.parse(text) as {
        access_token: string;
        refresh_token?: string;
        expires_in?: number;
      };
      if (!tokens.access_token) throw new Error(`Refresh response missing access_token for ${alias}`);

      await this.store.mutate((d) => {
        const acc = d.accounts.find((a) => a.alias === alias);
        if (acc) {
          acc.accessToken = tokens.access_token;
          if (tokens.refresh_token) acc.refreshToken = tokens.refresh_token;
          if (tokens.expires_in) acc.expiresAt = Date.now() + tokens.expires_in * 1000;
          acc.status = 'HEALTHY';
          acc.lastError = undefined;
          acc.updatedAt = Date.now();
        }
      });

      return tokens.access_token;
    })();

    this.refreshInFlight.set(alias, promise);
    try {
      return await promise;
    } finally {
      this.refreshInFlight.delete(alias);
    }
  }

  private async probeIdentity(accessToken: string): Promise<{
    userId?: string;
    email?: string;
    name?: string;
  }> {
    try {
      const res = await this.fetchImpl(this.endpoints.userinfoEndpoint, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'User-Agent': 'runable-bridge/1.0'
        }
      });
      if (!res.ok) return {};
      const data = (await res.json()) as Record<string, unknown>;
      return {
        userId: typeof data.sub === 'string' ? data.sub : undefined,
        email: typeof data.email === 'string' ? data.email : undefined,
        name: typeof data.name === 'string' ? data.name : undefined
      };
    } catch {
      return {};
    }
  }
}
