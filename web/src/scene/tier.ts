// The two quality tiers of visual-direction.md section 3.

export type Tier = "high" | "low";

export interface TierSpec {
  pixelRatio: number;
  antialias: boolean;
  coolRim: boolean;
  shadows: boolean;
  reflection: boolean;
  normalMaps: boolean;
  sheen: boolean;
  /** Longest edge of an atlas on the GPU. */
  atlas: number;
  /** Texels of atlases kept on the GPU. With mipmaps each costs 5.3 bytes. */
  atlasBudget: number;
  detail: "high" | "low";
}

export const TIERS: Record<Tier, TierSpec> = {
  high: { pixelRatio: 1.75, antialias: true, coolRim: true, shadows: true, reflection: true, normalMaps: true, sheen: true, atlas: 1024, atlasBudget: 9 * 1024 * 1024, detail: "high" },
  low: { pixelRatio: 1, antialias: false, coolRim: false, shadows: false, reflection: false, normalMaps: false, sheen: false, atlas: 512, atlasBudget: 3 * 1024 * 1024, detail: "low" },
};

export interface DeviceSignals {
  deviceMemory?: number;
  saveData?: boolean;
  /** The WebGL renderer's name, where the browser tells. */
  gpu?: string;
}

export function initialTier({ deviceMemory, saveData, gpu }: DeviceSignals): Tier {
  if ((deviceMemory !== undefined && deviceMemory <= 4) || saveData) return "low";
  return gpu && /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu) ? "low" : "high";
}

const SAMPLES = 30;
const LIMIT_MS = 22;

/** Watches the first rotating frames and says once when they are too slow. */
export class FrameWatch {
  private times: number[] = [];
  private done = false;
  add(ms: number): boolean {
    // A long gap is a stall elsewhere (a tab switch, a garbage collection), not the cost of a frame.
    if (this.done || ms > 250) return false;
    this.times.push(ms);
    if (this.times.length < SAMPLES) return false;
    this.done = true;
    return this.times.reduce((a, b) => a + b, 0) / SAMPLES > LIMIT_MS;
  }
}
