// The pure parts of the scene: motion, framing, weaves, the atlas cache and the demo atlases.
import { Texture } from "three";
import { describe, expect, it, vi } from "vitest";
import { AtlasCache, type AtlasSource } from "../../src/scene/atlases";
import { DEMO, paintAtlas } from "../../src/scene/demo";
import { fabricFor, weaveNormals, weaveTexture, WEAVE_SIZE, type Weave } from "../../src/scene/fabric";
import { FOV, poseFor, viewWindow } from "../../src/scene/frame";
import { Swing, Turntable } from "../../src/scene/motion";
import { contactShade, environmentScene } from "../../src/scene/stage";
import { buildLook } from "../../src/scene/look";
import { flatPattern, SUBCATEGORIES, templateFor } from "../../src/scene/templates";
import type { SceneGarment } from "../../src/shared/scene";
import type { Slot } from "../../src/shared/types";

const settle = (thing: { step(dt: number): void }, ms: number) => {
  for (let t = 0; t < ms; t += 16) thing.step(16);
};

describe("turntable", () => {
  it("faces a view the short way round", () => {
    const t = new Turntable(350);
    t.faceTo(15, false);
    settle(t, 600);
    expect(t.yaw).toBeCloseTo(375);
    expect(t.moving).toBe(false);
  });

  it("adds up quick button turns", () => {
    const t = new Turntable(0);
    t.rotateBy(45, false);
    t.step(16);
    t.rotateBy(45, false);
    settle(t, 600);
    expect(t.yaw).toBeCloseTo(90);
  });

  it("has no momentum after a finger rests, or without inertia", () => {
    for (const [rest, inertia] of [[200, true], [8, false]] as const) {
      const t = new Turntable(0);
      t.grab(0);
      t.drag(50, 16);
      t.release(16 + rest, inertia);
      expect(t.moving).toBe(false);
    }
  });
});

describe("swing", () => {
  it("returns to where it began even when turned around half way", () => {
    const s = new Swing();
    s.start(1);
    settle(s, 80);
    s.start(-1);
    settle(s, 1500);
    expect(s.offset).toBe(0);
    expect(s.active).toBe(false);
  });

  it("stays steady on very slow frames", () => {
    const s = new Swing();
    s.start(1);
    for (let i = 0; i < 40; i++) {
      s.step(64);
      expect(Math.abs(s.offset)).toBeLessThanOrEqual(30);
    }
    expect(s.active).toBe(false);
  });
});

describe("framing", () => {
  const visible = (distance: number) => 2 * distance * Math.tan((FOV * Math.PI) / 360);

  it("fills about 82 % of the frame height with a 1.85 m figure", () => {
    const pose = poseFor("full", 0.66);
    expect(pose.distance).toBe(5.3);
    expect(1.85 / visible(pose.distance)).toBeCloseTo(0.82, 2);
  });

  it("steps back on a narrow frame so the shoulders still fit", () => {
    const pose = poseFor("full", 0.3);
    expect(visible(pose.distance) * 0.3).toBeGreaterThanOrEqual(0.93);
  });

  it("frames above the sheet by shifting the view, not tilting the camera", () => {
    expect(viewWindow(400, 800, 240)).toEqual({ fullWidth: 400, fullHeight: 560, x: 0, y: 0, width: 400, height: 800, aspect: 400 / 560 });
    expect(viewWindow(400, 800, 790).fullHeight).toBe(320);
  });
});

describe("weaves", () => {
  const all: Weave[] = ["jersey", "pique", "poplin", "oxford", "twill", "denim", "hopsack", "linen", "felt", "tweed", "rib", "knit", "cord", "suede", "leather"];

  it.each(all)("%s is a unit-length normal map with relief", (weave) => {
    const data = weaveNormals(weave, 64);
    let tilted = 0;
    for (let k = 0; k < data.length; k += 4) {
      const [x, y, z] = [data[k]! / 127.5 - 1, data[k + 1]! / 127.5 - 1, data[k + 2]! / 127.5 - 1];
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 1);
      expect(z).toBeGreaterThan(0);
      if (Math.abs(x) + Math.abs(y) > 0.1) tilted++;
    }
    expect(tilted).toBeGreaterThan(200);
  });

  it("is shared and laid over the fabric coordinates in metres", () => {
    const t = weaveTexture("denim");
    expect(weaveTexture("denim")).toBe(t);
    expect(t.channel).toBe(1);
    expect(t.image.width).toBe(WEAVE_SIZE);
    expect(t.repeat.x).toBeCloseTo(1 / 0.04);
  });

  it("gives leather and suede shoes their own surface, whatever the texture field says", () => {
    expect(fabricFor("loafer", "leather loafers", "smooth")).toMatchObject({ weave: "leather", roughness: 0.4 });
    expect(fabricFor("loafer", "suede loafers", "smooth")).toMatchObject({ weave: "suede", roughness: 0.95 });
    for (const sub of SUBCATEGORIES) expect(fabricFor(templateFor(sub)!, sub, "smooth").roughness).toBeGreaterThan(0.3);
  });
});

describe("low tier draw calls", () => {
  it("stays within fifteen with everything on, floor and shadow included", () => {
    const piece = (sub: string, slot: Slot): SceneGarment => ({ id: sub, sub, slot, template: templateFor(sub)!, fit: "straight", texture: "smooth", hex: "#557799" });
    const all = [
      piece("oxford shirt", "base"), piece("cardigan", "mid"), piece("sport coat", "outer"), piece("trench coat", "coat"), piece("chinos", "bottom"),
      piece("derby", "shoes"), piece("leather belt", "belt"), piece("dress watch", "watch"), piece("tie", "accessory"), piece("scarf", "accessory"),
      piece("baseball cap", "accessory"), piece("socks", "socks"),
    ];
    const look = buildLook(all, "low");
    // The body, each cloth, buttons and buckles, then the floor and the shadow under the feet.
    expect(1 + look.parts.length + (look.detail ? 1 : 0) + (look.metal ? 1 : 0) + 2).toBeLessThanOrEqual(15);
    expect(look.parts.map((p) => p.garment.sub)).toContain("oxford shirt");
    look.dispose();
  });
});

describe("atlas cache", () => {
  const bitmap = () => ({ width: 1024, height: 1024, close: vi.fn() });
  function source(fail = new Set<string>()) {
    const made = new Map<string, ReturnType<typeof bitmap>>();
    const value: AtlasSource = {
      async load(url) {
        if (fail.delete(url)) throw new Error("offline");
        const b = bitmap();
        made.set(url, b);
        return b as unknown as ImageBitmap;
      },
      upload: async () => {},
    };
    return { value, made };
  }

  it("drops the least recently used, never a pinned one, and frees what it drops", async () => {
    const { value, made } = source();
    const evicted = vi.fn();
    const cache = new AtlasCache(value, evicted, 3 * 1024 * 1024);
    for (const url of ["a", "b", "c"]) await cache.request(url);
    cache.pin(["a"]);
    cache.get("b");
    const disposed = vi.fn();
    cache.get("c")!.addEventListener("dispose", disposed);
    cache.get("b");
    await cache.request("d");
    expect(cache.size).toBe(3);
    expect(cache.get("c")).toBeNull();
    expect(cache.get("a")).toBeInstanceOf(Texture);
    expect(evicted).toHaveBeenCalledWith("c");
    expect(disposed).toHaveBeenCalled();
    expect(made.get("c")!.close).toHaveBeenCalled();
  });

  it("loads once, keeps the image orientation and tries again after a failure", async () => {
    const { value } = source(new Set(["a"]));
    const cache = new AtlasCache(value);
    expect(await cache.request("a")).toBeNull();
    const [one, two] = await Promise.all([cache.request("a"), cache.request("a")]);
    expect(one).toBe(two);
    expect(one!.flipY).toBe(false);
  });

  it("closes an image that arrives after disposal", async () => {
    const { value, made } = source();
    const cache = new AtlasCache(value);
    const coming = cache.request("a");
    cache.dispose();
    expect(await coming).toBeNull();
    expect(made.get("a")!.close).toHaveBeenCalled();
  });
});

describe("surroundings", () => {
  it("shades under the feet and fades out before the edge of the blob", () => {
    expect(contactShade(0.25, 0)).toBeGreaterThan(0.8);
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) expect(contactShade(x, y)).toBe(0);
  });

  it("builds a small sky with a warm card for the environment map", () => {
    expect(environmentScene("dusk").children).toHaveLength(2);
    expect(environmentScene("linen").children).toHaveLength(2);
  });
});

describe("demo outfits", () => {
  it("are at least twelve, with stripes, checks and weaves drawn for them", () => {
    expect(DEMO.length).toBeGreaterThanOrEqual(12);
    expect(new Set(DEMO.map((d) => d.name)).size).toBe(DEMO.length);
    const kinds = new Set(DEMO.flatMap((d) => d.garments.flatMap((g) => g.weaving?.kind ?? [])));
    for (const kind of ["stripe", "check", "herringbone", "hopsack", "denim"] as const) expect(kinds).toContain(kind);
    for (const d of DEMO) expect(new Set(d.garments.map((g) => g.id)).size).toBe(d.garments.length);
  });

  it("paints an atlas that keeps the garment's colour, patterned inside its regions", () => {
    const g = DEMO.flatMap((d) => d.garments).find((x) => x.weaving?.kind === "check")!;
    const size = 256;
    const data = paintAtlas(g, size);
    const base = [1, 3, 5].map((i) => parseInt(g.hex.slice(i, i + 2), 16));
    let cloth = 0, lines = 0;
    const region = flatPattern(g.template, g.fit, { sub: g.sub }).regions[0]!;
    for (let j = 0; j < region.v1 * size; j++) {
      for (let i = 0; i < size; i++) {
        const k = (j * size + i) * 4;
        expect(data[k + 3]).toBe(255);
        const away = Math.max(...base.map((c, n) => Math.abs(data[k + n]! - c)));
        if (away < 20) cloth++;
        else if (away > 40) lines++;
      }
    }
    expect(cloth).toBeGreaterThan(lines * 3);
    expect(lines).toBeGreaterThan(1000);
  });
});
