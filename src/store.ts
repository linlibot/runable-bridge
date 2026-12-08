import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { CachedImageRecord, StoreData } from './types.js';

const DEFAULT_DATA_DIR = process.env.RUNABLE_BRIDGE_DATA_DIR || path.resolve(process.cwd(), 'data');

export class StoreManager {
  readonly dataDir: string;
  readonly storePath: string;
  readonly imagesDir: string;
  readonly imageTtlHours: number;
  readonly maxCachedImages: number;
  private data: StoreData;
  private writeChain: Promise<void> = Promise.resolve();
  private pruneTimer?: ReturnType<typeof setInterval>;

  constructor(
    dataDir?: string,
    options?: {
      imageTtlHours?: number;
      maxCachedImages?: number;
    }
  ) {
    this.dataDir = dataDir || DEFAULT_DATA_DIR;
    this.storePath = path.join(this.dataDir, 'store.json');
    this.imagesDir = path.join(this.dataDir, 'images');
    this.imageTtlHours = parseNonNegNumber(options?.imageTtlHours ?? process.env.RUNABLE_IMAGE_TTL_HOURS, 72);
    this.maxCachedImages = parseNonNegNumber(options?.maxCachedImages ?? process.env.RUNABLE_MAX_CACHED_IMAGES, 500);
    this.data = this.createDefaultStore();
  }

  private createDefaultStore(): StoreData {
    return {
      version: 1,
      config: {
        gatewayApiKey: process.env.RUNABLE_GATEWAY_API_KEY || `rmb_${crypto.randomBytes(24).toString('base64url')}`,
        adminPassword: process.env.RUNABLE_ADMIN_PASSWORD || crypto.randomBytes(12).toString('hex'),
        sessionSecret: crypto.randomBytes(32).toString('hex'),
        strategy: 'round_robin',
        cooldownSeconds: Number(process.env.RUNABLE_COOLDOWN_SECONDS || 300),
        publicBaseUrl: process.env.RUNABLE_PUBLIC_BASE_URL || undefined
      },
      oauthClients: {},
      pendingOAuth: {},
      accounts: [],
      upstreamTools: [],
      images: {}
    };
  }

  async init(): Promise<void> {
    await fs.mkdir(this.dataDir, { recursive: true });
    await fs.mkdir(this.imagesDir, { recursive: true });

    try {
      const raw = await fs.readFile(this.storePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      const defaults = this.createDefaultStore();
      this.data = {
        version: 1,
        config: {
          ...defaults.config,
          ...(parsed.config ?? {})
        },
        oauthClients: parsed.oauthClients ?? {},
        pendingOAuth: parsed.pendingOAuth ?? {},
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
        upstreamTools: Array.isArray(parsed.upstreamTools) ? parsed.upstreamTools : [],
        upstreamToolsUpdatedAt: parsed.upstreamToolsUpdatedAt,
        images: parsed.images ?? {}
      };
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err;
      }
      await this.flush();
    }

    await this.pruneExpiredImages();
    this.pruneTimer = setInterval(() => {
      void this.pruneExpiredImages().catch(() => undefined);
    }, 30 * 60_000);
    this.pruneTimer.unref();
  }

  close(): void {
    if (this.pruneTimer) {
      clearInterval(this.pruneTimer);
      this.pruneTimer = undefined;
    }
  }

  getData(): StoreData {
    return this.data;
  }

  getConfig() {
    return this.data.config;
  }

  getAccounts() {
    return this.data.accounts;
  }

  async mutate<T>(fn: (data: StoreData) => T | Promise<T>): Promise<T> {
    const prev = this.writeChain;
    let release!: () => void;
    this.writeChain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      const res = await fn(this.data);
      this.pruneOldState();
      await this.flush();
      return res;
    } finally {
      release();
    }
  }

  private pruneOldState(): void {
    const now = Date.now();
    for (const [state, flow] of Object.entries(this.data.pendingOAuth)) {
      if (now - flow.createdAt > 30 * 60_000) {
        delete this.data.pendingOAuth[state];
      }
    }
  }

  private async flush(): Promise<void> {
    const tmpPath = `${this.storePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(this.data, null, 2), { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tmpPath, this.storePath);
  }

  async saveImage(bytes: Buffer, mimeType: string, sourceUrl?: string): Promise<CachedImageRecord> {
    const ext = mimeToExt(mimeType);
    const id = crypto.randomBytes(12).toString('hex');
    const fileName = `${id}.${ext}`;
    await fs.writeFile(path.join(this.imagesDir, fileName), bytes);
    const record: CachedImageRecord = {
      id: fileName,
      fileName,
      mimeType,
      sourceUrl,
      sizeBytes: bytes.length,
      createdAt: Date.now()
    };
    await this.mutate((d) => {
      d.images[fileName] = record;
    });
    void this.pruneExpiredImages().catch(() => undefined);
    return record;
  }

  getImageCacheStats(): { count: number; totalBytes: number; ttlHours: number; maxCount: number } {
    const entries = Object.values(this.data.images);
    const totalBytes = entries.reduce((sum, rec) => sum + (rec.sizeBytes || 0), 0);
    return {
      count: entries.length,
      totalBytes,
      ttlHours: this.imageTtlHours,
      maxCount: this.maxCachedImages
    };
  }

  listRecentImages(limit = 8): CachedImageRecord[] {
    return Object.values(this.data.images)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);
  }

  async pruneExpiredImages(options?: {
    maxAgeMs?: number;
    maxCount?: number;
    clearAll?: boolean;
  }): Promise<{ removed: number; remaining: number; totalBytes: number }> {
    const maxAgeMs = options?.maxAgeMs ?? (this.imageTtlHours > 0 ? this.imageTtlHours * 3600_000 : 0);
    const maxCount = options?.maxCount ?? this.maxCachedImages;
    const clearAll = Boolean(options?.clearAll);
    const now = Date.now();

    const toDelete: string[] = [];
    await this.mutate((d) => {
      const entries = Object.values(d.images).sort((a, b) => b.createdAt - a.createdAt);
      const keep = new Set<string>();
      for (const rec of entries) {
        if (clearAll) {
          toDelete.push(rec.id);
          continue;
        }
        const expired = maxAgeMs > 0 && now - rec.createdAt > maxAgeMs;
        const overCap = maxCount > 0 && keep.size >= maxCount;
        if (expired || overCap) {
          toDelete.push(rec.id);
        } else {
          keep.add(rec.id);
        }
      }
      for (const id of toDelete) {
        delete d.images[id];
      }
    });

    for (const id of toDelete) {
      await fs.rm(path.join(this.imagesDir, id), { force: true }).catch(() => undefined);
    }

    const stats = this.getImageCacheStats();
    return { removed: toDelete.length, remaining: stats.count, totalBytes: stats.totalBytes };
  }

  async readImage(id: string): Promise<{ record: CachedImageRecord; bytes: Buffer } | null> {
    if (!/^[a-f0-9]+\.[a-z0-9]+$/i.test(id)) return null;
    const record = this.data.images[id];
    if (!record) return null;
    try {
      const bytes = await fs.readFile(path.join(this.imagesDir, record.fileName));
      return { record, bytes };
    } catch {
      return null;
    }
  }
}

function parseNonNegNumber(raw: unknown, fallback: number): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function mimeToExt(mime: string): string {
  const clean = mime.toLowerCase().split(';')[0].trim();
  if (clean === 'image/jpeg' || clean === 'image/jpg') return 'jpg';
  if (clean === 'image/webp') return 'webp';
  if (clean === 'image/gif') return 'gif';
  return 'png';
}
