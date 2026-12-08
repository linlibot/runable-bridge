export type AccountStatus = 'HEALTHY' | 'COOLDOWN' | 'NEEDS_REAUTH' | 'DISABLED';

export type PoolStrategy = 'round_robin' | 'sequential_drain';

export interface McpToolDefinition {
  name: string;
  title?: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

export interface RunableAccount {
  alias: string;
  userId?: string;
  email?: string;
  name?: string;
  clientId?: string;
  redirectUri?: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  scope?: string;
  status: AccountStatus;
  priority: number;
  successCount: number;
  errorCount: number;
  cooldownUntil?: number;
  lastError?: string;
  lastErrorAt?: number;
  lastSuccessAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface OAuthClientRegistration {
  clientId: string;
  redirectUri: string;
  createdAt: number;
}

export interface OAuthPendingFlow {
  state: string;
  alias: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
  createdAt: number;
}

export interface CachedImageRecord {
  id: string;
  fileName: string;
  mimeType: string;
  sourceUrl?: string;
  sizeBytes: number;
  createdAt: number;
}

export interface GatewayConfig {
  gatewayApiKey: string;
  adminPassword: string;
  sessionSecret: string;
  strategy: PoolStrategy;
  cooldownSeconds: number;
  publicBaseUrl?: string;
}

export interface StoreData {
  version: number;
  config: GatewayConfig;
  oauthClients: Record<string, OAuthClientRegistration>;
  pendingOAuth: Record<string, OAuthPendingFlow>;
  accounts: RunableAccount[];
  upstreamTools: McpToolDefinition[];
  upstreamToolsUpdatedAt?: number;
  images: Record<string, CachedImageRecord>;
}

export type ReferenceImageInput =
  | string
  | {
      bytes: Buffer;
      mimeType: string;
      filename?: string;
    };

export interface ImageGenerationResult {
  images: Array<{
    id: string;
    url: string;
    sourceUrl?: string;
    mimeType: string;
    b64Json?: string;
  }>;
  text: string;
  routedAccount: string;
  taskId?: string;
  toolUsed?: string;
}
