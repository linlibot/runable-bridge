export type RunableAspectRatio =
  | '1:1'
  | '4:3'
  | '3:4'
  | '3:2'
  | '2:3'
  | '16:9'
  | '9:16'
  | '5:4'
  | '4:5'
  | '21:9';

export type RunableResolution = '0.5K' | '1K' | '2K' | '4K';

export interface RunableImageModelSpec {
  id: string;
  upstreamId: string;
  displayName: string;
  resolution?: RunableResolution;
  supportedResolutions?: readonly RunableResolution[];
  isEdit?: boolean;
  maxReferences?: number;
}

export interface ResolvedRunableModel {
  requestedId: string;
  upstreamId?: string;
  displayName?: string;
  resolution?: RunableResolution | string;
  isEdit?: boolean;
  isAuto: boolean;
}

export const RUNABLE_SUPPORTED_ASPECT_RATIOS: readonly RunableAspectRatio[] = [
  '1:1',
  '4:3',
  '3:4',
  '3:2',
  '2:3',
  '16:9',
  '9:16',
  '5:4',
  '4:5',
  '21:9'
] as const;

export const RUNABLE_GENERIC_MODEL_IDS = [
  'runable-image',
  'runable-canvas',
  'runable-agent'
] as const;

export const RUNABLE_IMAGE_MODEL_SPECS: readonly RunableImageModelSpec[] = [
  {
    id: 'runable-flux-2-turbo',
    upstreamId: 'fal-ai/flux-2/turbo',
    displayName: 'FLUX.2 Turbo'
  },
  {
    id: 'runable-flux-2-turbo-edit',
    upstreamId: 'fal-ai/flux-2/turbo/edit',
    displayName: 'FLUX.2 Turbo Edit',
    isEdit: true,
    maxReferences: 4
  },
  {
    id: 'runable-gpt-image-2.5-flare',
    upstreamId: 'openai/gpt-image-2.5-flare',
    displayName: 'GPT-Image 2.5 Flare',
    supportedResolutions: ['1K', '2K', '4K'],
    maxReferences: 16
  },
  {
    id: 'runable-gpt-image-2.5-flare-1k',
    upstreamId: 'openai/gpt-image-2.5-flare',
    displayName: 'GPT-Image 2.5 Flare',
    resolution: '1K',
    supportedResolutions: ['1K', '2K', '4K'],
    maxReferences: 16
  },
  {
    id: 'runable-gpt-image-2.5-flare-2k',
    upstreamId: 'openai/gpt-image-2.5-flare',
    displayName: 'GPT-Image 2.5 Flare',
    resolution: '2K',
    supportedResolutions: ['1K', '2K', '4K'],
    maxReferences: 16
  },
  {
    id: 'runable-gpt-image-2.5-flare-4k',
    upstreamId: 'openai/gpt-image-2.5-flare',
    displayName: 'GPT-Image 2.5 Flare',
    resolution: '4K',
    supportedResolutions: ['1K', '2K', '4K'],
    maxReferences: 16
  },
  {
    id: 'runable-gpt-image-2.5-sunburst',
    upstreamId: 'openai/gpt-image-2.5-sunburst',
    displayName: 'GPT-Image 2.5 Sunburst',
    supportedResolutions: ['1K', '2K', '4K'],
    maxReferences: 16
  },
  {
    id: 'runable-gpt-image-2.5-sunburst-1k',
    upstreamId: 'openai/gpt-image-2.5-sunburst',
    displayName: 'GPT-Image 2.5 Sunburst',
    resolution: '1K',
    supportedResolutions: ['1K', '2K', '4K'],
    maxReferences: 16
  },
  {
    id: 'runable-gpt-image-2.5-sunburst-2k',
    upstreamId: 'openai/gpt-image-2.5-sunburst',
    displayName: 'GPT-Image 2.5 Sunburst',
    resolution: '2K',
    supportedResolutions: ['1K', '2K', '4K'],
    maxReferences: 16
  },
  {
    id: 'runable-gpt-image-2.5-sunburst-4k',
    upstreamId: 'openai/gpt-image-2.5-sunburst',
    displayName: 'GPT-Image 2.5 Sunburst',
    resolution: '4K',
    supportedResolutions: ['1K', '2K', '4K'],
    maxReferences: 16
  },
  {
    id: 'runable-nano-banana-2',
    upstreamId: 'google/gemini-3.1-flash-image',
    displayName: 'Nano Banana 2',
    supportedResolutions: ['0.5K', '1K', '2K', '4K'],
    maxReferences: 14
  },
  {
    id: 'runable-nano-banana-2-512',
    upstreamId: 'google/gemini-3.1-flash-image',
    displayName: 'Nano Banana 2',
    resolution: '0.5K',
    supportedResolutions: ['0.5K', '1K', '2K', '4K'],
    maxReferences: 14
  },
  {
    id: 'runable-nano-banana-2-1k',
    upstreamId: 'google/gemini-3.1-flash-image',
    displayName: 'Nano Banana 2',
    resolution: '1K',
    supportedResolutions: ['0.5K', '1K', '2K', '4K'],
    maxReferences: 14
  },
  {
    id: 'runable-nano-banana-2-2k',
    upstreamId: 'google/gemini-3.1-flash-image',
    displayName: 'Nano Banana 2',
    resolution: '2K',
    supportedResolutions: ['0.5K', '1K', '2K', '4K'],
    maxReferences: 14
  },
  {
    id: 'runable-nano-banana-2-4k',
    upstreamId: 'google/gemini-3.1-flash-image',
    displayName: 'Nano Banana 2',
    resolution: '4K',
    supportedResolutions: ['0.5K', '1K', '2K', '4K'],
    maxReferences: 14
  },
  {
    id: 'runable-nano-banana-pro',
    upstreamId: 'google/gemini-3-pro-image',
    displayName: 'Nano Banana Pro',
    supportedResolutions: ['2K', '4K'],
    maxReferences: 14
  },
  {
    id: 'runable-nano-banana-pro-2k',
    upstreamId: 'google/gemini-3-pro-image',
    displayName: 'Nano Banana Pro',
    resolution: '2K',
    supportedResolutions: ['2K', '4K'],
    maxReferences: 14
  },
  {
    id: 'runable-nano-banana-pro-4k',
    upstreamId: 'google/gemini-3-pro-image',
    displayName: 'Nano Banana Pro',
    resolution: '4K',
    supportedResolutions: ['2K', '4K'],
    maxReferences: 14
  },
  {
    id: 'runable-seedream-5-pro',
    upstreamId: 'bytedance/seedream/v5/pro/text-to-image',
    displayName: 'Seedream 5.0 Pro'
  },
  {
    id: 'runable-seedream-5-pro-edit',
    upstreamId: 'bytedance/seedream/v5/pro/edit',
    displayName: 'Seedream 5.0 Pro Edit',
    isEdit: true,
    maxReferences: 10
  }
] as const;

export const ALL_RUNABLE_EXPOSED_MODEL_IDS: readonly string[] = [
  ...RUNABLE_GENERIC_MODEL_IDS,
  ...RUNABLE_IMAGE_MODEL_SPECS.map((m) => m.id)
];

const SPEC_BY_ID = new Map<string, RunableImageModelSpec>(
  RUNABLE_IMAGE_MODEL_SPECS.map((spec) => [spec.id.toLowerCase(), spec])
);

const BASE_SPEC_BY_UPSTREAM_ID = new Map<string, RunableImageModelSpec>();
for (const spec of RUNABLE_IMAGE_MODEL_SPECS) {
  const key = spec.upstreamId.toLowerCase();
  if (!spec.resolution && !BASE_SPEC_BY_UPSTREAM_ID.has(key)) {
    BASE_SPEC_BY_UPSTREAM_ID.set(key, spec);
  }
}

export function resolveRunableModel(rawModel?: string): ResolvedRunableModel {
  const requested = (rawModel || '').trim();
  if (!requested) {
    return { requestedId: 'runable-image', isAuto: true };
  }

  const lower = requested.toLowerCase();
  if (lower === 'runable-image' || lower === 'runable-canvas') {
    return { requestedId: lower, isAuto: true };
  }

  const direct = SPEC_BY_ID.get(lower);
  if (direct) {
    return {
      requestedId: direct.id,
      upstreamId: direct.upstreamId,
      displayName: direct.displayName,
      resolution: direct.resolution,
      isEdit: direct.isEdit,
      isAuto: false
    };
  }

  const unprefixed = SPEC_BY_ID.get(`runable-${lower}`);
  if (unprefixed) {
    return {
      requestedId: unprefixed.id,
      upstreamId: unprefixed.upstreamId,
      displayName: unprefixed.displayName,
      resolution: unprefixed.resolution,
      isEdit: unprefixed.isEdit,
      isAuto: false
    };
  }

  const byUpstream = BASE_SPEC_BY_UPSTREAM_ID.get(lower);
  if (byUpstream) {
    return {
      requestedId: requested,
      upstreamId: byUpstream.upstreamId,
      displayName: byUpstream.displayName,
      isEdit: byUpstream.isEdit,
      isAuto: false
    };
  }

  return {
    requestedId: requested,
    upstreamId: requested,
    isAuto: false
  };
}

/**
 * Upgrade text-to-image models to their Runable edit counterparts when reference images are supplied.
 */
export function upgradeModelForEdit(resolved: ResolvedRunableModel): ResolvedRunableModel {
  if (resolved.upstreamId === 'fal-ai/flux-2/turbo') {
    return {
      ...resolved,
      upstreamId: 'fal-ai/flux-2/turbo/edit',
      displayName: 'FLUX.2 Turbo Edit',
      isEdit: true
    };
  }
  if (resolved.upstreamId === 'bytedance/seedream/v5/pro/text-to-image') {
    return {
      ...resolved,
      upstreamId: 'bytedance/seedream/v5/pro/edit',
      displayName: 'Seedream 5.0 Pro Edit',
      isEdit: true
    };
  }
  return resolved;
}
