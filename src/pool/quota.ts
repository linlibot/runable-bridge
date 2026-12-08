import { AccountQuotaConfig, AccountTier, AccountUsageStats, RunableAccount } from '../types.js';

export const TIER_PRESETS: Record<AccountTier, { dailyLimit: number; monthlyLimit: number; estCreditsPerImage: number }> = {
  free: { dailyLimit: 1500, monthlyLimit: 15000, estCreditsPerImage: 100 },
  pro: { dailyLimit: 0, monthlyLimit: 20000, estCreditsPerImage: 100 },
  max: { dailyLimit: 0, monthlyLimit: 100000, estCreditsPerImage: 100 },
  custom: { dailyLimit: 0, monthlyLimit: 0, estCreditsPerImage: 100 }
};

export function getUtcDateKeys(now = Date.now()): { dayKey: string; monthKey: string } {
  const iso = new Date(now).toISOString();
  return {
    dayKey: iso.slice(0, 10),
    monthKey: iso.slice(0, 7)
  };
}

/** Next UTC 00:05:00 timestamp so Runable's daily credit grant has settled before resuming. */
export function getNextUtcDayResetMs(now = Date.now()): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 5, 0, 0);
}

export function isCreditExhaustedError(message: string, httpStatus?: number): boolean {
  if (httpStatus === 402) return true;
  return /insufficient\s+credits?|out\s+of\s+credits?|credit\s+limit|quota\s+exceeded|payment\s+required/i.test(message);
}

export function ensureAccountQuota(acc: RunableAccount): AccountQuotaConfig {
  if (!acc.quota) {
    acc.quota = {
      tier: 'free',
      ...TIER_PRESETS.free
    };
  }
  return acc.quota;
}

export function ensureAccountUsage(acc: RunableAccount, now = Date.now()): AccountUsageStats {
  const { dayKey, monthKey } = getUtcDateKeys(now);
  if (!acc.usage) {
    acc.usage = {
      dayKey,
      monthKey,
      todayRequests: 0,
      monthRequests: 0,
      todayEstimatedCredits: 0,
      monthEstimatedCredits: 0,
      byModel: {}
    };
    return acc.usage;
  }

  if (acc.usage.dayKey !== dayKey) {
    acc.usage.dayKey = dayKey;
    acc.usage.todayRequests = 0;
    acc.usage.todayEstimatedCredits = 0;
    if (acc.quota && acc.quota.dailyLimit > 0 && acc.quota.calibratedDayKey && acc.quota.calibratedDayKey !== dayKey) {
      acc.quota.calibratedRemaining = undefined;
      acc.quota.calibratedDayKey = undefined;
    }
  }
  if (acc.usage.monthKey !== monthKey) {
    acc.usage.monthKey = monthKey;
    acc.usage.monthRequests = 0;
    acc.usage.monthEstimatedCredits = 0;
  }
  if (!acc.usage.byModel || typeof acc.usage.byModel !== 'object') {
    acc.usage.byModel = {};
  }
  return acc.usage;
}

export function recordAccountImageUsage(acc: RunableAccount, modelId: string, now = Date.now()): void {
  const quota = ensureAccountQuota(acc);
  const usage = ensureAccountUsage(acc, now);
  const cost = Math.max(0, quota.estCreditsPerImage || 0);

  usage.todayRequests += 1;
  usage.monthRequests += 1;
  usage.todayEstimatedCredits += cost;
  usage.monthEstimatedCredits += cost;
  const key = (modelId || 'runable-image').trim() || 'runable-image';
  usage.byModel[key] = (usage.byModel[key] || 0) + 1;

  if (typeof quota.calibratedRemaining === 'number') {
    quota.calibratedRemaining = Math.max(0, quota.calibratedRemaining - cost);
  }
  quota.exhaustedAt = undefined;
}

export function computeAccountQuotaSnapshot(acc: RunableAccount, now = Date.now()) {
  const quota = acc.quota ? { ...acc.quota } : { tier: 'free' as AccountTier, ...TIER_PRESETS.free };
  const { dayKey, monthKey } = getUtcDateKeys(now);
  const rawUsage = acc.usage;
  const sameDay = rawUsage?.dayKey === dayKey;
  const sameMonth = rawUsage?.monthKey === monthKey;

  const usage: AccountUsageStats = {
    dayKey,
    monthKey,
    todayRequests: sameDay ? rawUsage!.todayRequests : 0,
    monthRequests: sameMonth ? rawUsage!.monthRequests : 0,
    todayEstimatedCredits: sameDay ? rawUsage!.todayEstimatedCredits : 0,
    monthEstimatedCredits: sameMonth ? rawUsage!.monthEstimatedCredits : 0,
    byModel: rawUsage?.byModel ? { ...rawUsage.byModel } : {}
  };

  const isDailyBased = quota.dailyLimit > 0;
  const exhausted = Boolean(
    acc.status === 'COOLDOWN' &&
      quota.exhaustedAt &&
      (!acc.cooldownUntil || acc.cooldownUntil > now)
  );

  const hasValidCalibration =
    typeof quota.calibratedRemaining === 'number' &&
    (!isDailyBased || !quota.calibratedDayKey || quota.calibratedDayKey === dayKey);

  const effectiveBudget = isDailyBased ? quota.dailyLimit : quota.monthlyLimit;
  let estimatedRemaining: number | null = null;
  if (exhausted) {
    estimatedRemaining = 0;
  } else if (hasValidCalibration) {
    estimatedRemaining = Math.max(0, Math.round(quota.calibratedRemaining!));
  } else if (effectiveBudget > 0) {
    const spent = isDailyBased ? usage.todayEstimatedCredits : usage.monthEstimatedCredits;
    estimatedRemaining = Math.max(0, Math.round(effectiveBudget - spent));
  }

  let usedPercent = 0;
  if (exhausted) {
    usedPercent = 100;
  } else if (effectiveBudget > 0 && estimatedRemaining !== null) {
    usedPercent = Math.max(0, Math.min(100, Math.round(((effectiveBudget - estimatedRemaining) / effectiveBudget) * 100)));
  }

  const nextResetMs = exhausted && acc.cooldownUntil
    ? acc.cooldownUntil
    : isDailyBased
      ? getNextUtcDayResetMs(now)
      : undefined;

  return {
    usage,
    quota: {
      tier: quota.tier,
      dailyLimit: quota.dailyLimit,
      monthlyLimit: quota.monthlyLimit,
      estCreditsPerImage: quota.estCreditsPerImage,
      effectiveBudget,
      estimatedRemaining,
      usedPercent,
      calibratedAt: quota.calibratedAt ? new Date(quota.calibratedAt).toISOString() : null,
      exhausted,
      nextResetAt: nextResetMs ? new Date(nextResetMs).toISOString() : null
    }
  };
}
