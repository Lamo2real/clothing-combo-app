// The baked garment atlases on the GPU: loaded off the main path, the least recently used dropped and
// disposed (mannequin-3d.md 5.9 and 5.10).
import { SRGBColorSpace, Texture } from "three";

export interface AtlasSource {
  /** Fetches and decodes, away from the main thread. `size` asks for a smaller copy. */
  load(url: string, size?: number): Promise<ImageBitmap>;
  /** Sends a texture to the GPU ahead of the first draw that needs it. */
  upload(texture: Texture): Promise<void>;
}

/**
 * Nine 1024 px atlases, or thirty-six of 512: 48 MB with mipmaps, which leaves room for the shadow map and
 * the sky inside the 64 MB of visual-direction.md section 7. The low tier asks for less (tier.ts).
 */
export const ATLAS_BUDGET = 9 * 1024 * 1024;

interface Entry { texture: Texture | null; texels: number; loading: Promise<Texture | null> }

function textureOf(bitmap: ImageBitmap) {
  const texture = new Texture(bitmap);
  texture.flipY = false;
  texture.premultiplyAlpha = false;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function release(texture: Texture) {
  texture.dispose();
  (texture.image as ImageBitmap).close();
}

export class AtlasCache {
  /** In order of last use, the oldest first. */
  private entries = new Map<string, Entry>();
  private pinned = new Set<string>();
  private disposed = false;
  /** No atlas may stay wider than this. */
  private largest = Infinity;

  constructor(private source: AtlasSource, private onEvict: (url: string) => void = () => {}, private budget = ATLAS_BUDGET) {}

  /** A smaller allowance takes effect at once. */
  limit(budget: number) {
    this.budget = budget;
    this.trim();
  }

  /**
   * A smaller size from now on, for a phone that has stepped down: the atlases already here are loaded
   * again at that size and swapped in place, so that nothing goes plain in the meantime.
   */
  cap(size: number, changed: () => void) {
    this.largest = size;
    for (const [url, e] of this.entries) if (e.texture) void this.reduce(url, e, changed);
  }

  /** The uploaded texture, or null while it is on its way. */
  get(url: string): Texture | null {
    const e = this.entries.get(url);
    if (!e) return null;
    this.entries.delete(url);
    this.entries.set(url, e);
    return e.texture;
  }

  /** Starts loading unless it is already here. Resolves null where the image cannot be had. */
  request(url: string, size?: number): Promise<Texture | null> {
    const known = this.entries.get(url);
    if (known) {
      this.get(url);
      return known.loading;
    }
    const entry: Entry = { texture: null, texels: 0, loading: Promise.resolve(null) };
    this.entries.set(url, entry);
    entry.loading = (async () => {
      let bitmap: ImageBitmap | null = null;
      try {
        bitmap = await this.source.load(url, size);
        if (this.entries.get(url) !== entry) return this.drop(bitmap);
        const texture = textureOf(bitmap);
        await this.source.upload(texture);
        if (this.entries.get(url) !== entry) {
          texture.dispose();
          return this.drop(bitmap);
        }
        entry.texture = texture;
        entry.texels = bitmap.width * bitmap.height;
        // Asked for before the step down, arrived after it.
        if (bitmap.width > this.largest) await this.reduce(url, entry, () => {});
        this.trim();
        return entry.texture;
      } catch {
        // Forgotten, so that the next outfit that wants it tries again.
        if (this.entries.get(url) === entry) this.entries.delete(url);
        bitmap?.close();
        return null;
      }
    })();
    return entry.loading;
  }

  private async reduce(url: string, entry: Entry, changed: () => void) {
    const old = entry.texture!;
    if ((old.image as ImageBitmap).width <= this.largest) return;
    try {
      const bitmap = await this.source.load(url, this.largest);
      const texture = textureOf(bitmap);
      await this.source.upload(texture);
      if (this.entries.get(url) !== entry || entry.texture !== old) {
        texture.dispose();
        this.drop(bitmap);
        return;
      }
      entry.texture = texture;
      entry.texels = bitmap.width * bitmap.height;
      this.onEvict(url);
      release(old);
      changed();
    } catch {
      // The larger one stays: it is still the right picture.
    }
  }

  /** The atlases on screen, and those of the outfit on its way there, are never dropped. */
  pin(urls: Iterable<string>) {
    this.pinned = new Set(urls);
    this.trim();
  }

  get size() {
    return [...this.entries.values()].filter((e) => e.texture).length;
  }

  private drop(bitmap: ImageBitmap) {
    bitmap.close();
    return null;
  }

  private remove(url: string, entry: Entry) {
    this.entries.delete(url);
    if (!entry.texture) return;
    this.onEvict(url);
    release(entry.texture);
  }

  private trim() {
    if (this.disposed) return;
    let total = 0;
    for (const e of this.entries.values()) total += e.texels;
    for (const [url, e] of this.entries) {
      if (total <= this.budget) return;
      if (!e.texture || this.pinned.has(url)) continue;
      total -= e.texels;
      this.remove(url, e);
    }
  }

  dispose() {
    this.disposed = true;
    for (const [url, e] of [...this.entries]) this.remove(url, e);
  }
}
