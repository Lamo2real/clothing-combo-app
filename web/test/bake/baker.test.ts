import { describe, expect, it, vi } from "vitest";
import { bakeAtlas, repeatOf, thumbOf, withoutMarks, type RasterInput } from "../../src/bake/atlas";
import { dominantColourOf, toHex } from "../../src/bake/color";
import { guessFromRaster } from "../../src/bake/landmarks";
import { alphaMask, erode, fillFrom, mainPieces, raster, type Raster } from "../../src/bake/raster";
import { hexToOklab } from "../../src/engine/color";
import { templateFor } from "../../src/scene/templates";
import { flatPattern } from "../../src/scene/templates/pattern";
import { ARM_MARK, BACK_MARK, BUTTON, LOGO, errors, fixture, type Fixture, type Kind, type Options, type Rgb } from "./fixtures";

const KINDS: Kind[] = ["tee", "polo", "shirt", "blazer", "trousers", "loafer"];
const NAVY: Rgb = [44, 66, 110];

const input = (front: Fixture, back?: Fixture, pattern: "plain" | "patterned" = "plain"): RasterInput => ({
  template: front.template, fit: "straight", sub: front.sub, pattern,
  front: { photo: front.photo, landmarks: front.truth },
  back: back && { photo: back.photo, landmarks: back.truth },
});

/** Texels of the atlas within `near` of a colour, as [u, v]. */
function find(atlas: Raster, colour: Rgb, near = 60): [number, number][] {
  const out: [number, number][] = [];
  for (let y = 0; y < atlas.height; y++) for (let x = 0; x < atlas.width; x++) {
    const i = (y * atlas.width + x) * 4;
    if (Math.hypot(atlas.data[i]! - colour[0], atlas.data[i + 1]! - colour[1], atlas.data[i + 2]! - colour[2]) < near) {
      out.push([(x + 0.5) / atlas.width, (y + 0.5) / atlas.height]);
    }
  }
  return out;
}

/** Mean colour of a rectangle of the atlas, as "#rrggbb". */
function mean(atlas: Raster, u0: number, u1: number, v0: number, v1: number): string {
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = Math.floor(v0 * atlas.height); y < v1 * atlas.height; y++) {
    for (let x = Math.floor(u0 * atlas.width); x < u1 * atlas.width; x++, n++) {
      for (let k = 0; k < 3; k++) sum[k] = sum[k]! + atlas.data[(y * atlas.width + x) * 4 + k]!;
    }
  }
  return toHex(sum.map((s) => s / n));
}

/** The ground and the light colour of a patterned rectangle: its darkest quarter and its lightest twelfth. */
function tones(atlas: Raster, u0: number, u1: number, v0: number, v1: number): [string, string] {
  const all: number[][] = [];
  for (let y = Math.floor(v0 * atlas.height); y < v1 * atlas.height; y++) {
    for (let x = Math.floor(u0 * atlas.width); x < u1 * atlas.width; x++) all.push(Array.from(atlas.data.subarray((y * atlas.width + x) * 4, (y * atlas.width + x) * 4 + 3)));
  }
  all.sort((a, b) => a[0]! + a[1]! + a[2]! - b[0]! - b[1]! - b[2]!);
  const of = (part: number[][]) => toHex([0, 1, 2].map((k) => part.reduce((s, p) => s + p[k]!, 0) / part.length));
  return [of(all.slice(0, Math.floor(all.length / 4))), of(all.slice(-Math.floor(all.length / 12)))];
}

const apart = (a: string, b: string) => {
  const x = hexToOklab(a), y = hexToOklab(b);
  return Math.hypot(x.L - y.L, x.a - y.a, x.b - y.b);
};

describe("guessing the points", () => {
  const variants: Options[] = [
    { turn: 0, crumple: 0 }, { turn: 8, cloth: "stripe" }, { turn: -15, cloth: "check", crumple: 1 },
    { turn: 15, light: 0.18, crumple: 0.8, seed: 4 }, { side: "back", turn: -10, seed: 2 }, { halo: true, turn: 5, seed: 7 },
  ];

  it.each(KINDS)("%s: finds them and says so", { timeout: 30_000 }, (kind) => {
    let worst = 0, total = 0, count = 0;
    for (const v of variants) {
      // A shoe keeps its shape.
      const f = fixture(kind, kind === "loafer" ? { ...v, crumple: Math.min(v.crumple ?? 0.3, 0.3), flip: (v.seed ?? 0) > 1 } : v);
      const guess = guessFromRaster(f.template, v.side ?? "front", f.photo);
      expect(Object.keys(guess.landmarks).sort()).toEqual(Object.keys(f.truth).sort());
      expect(guess.confidence, JSON.stringify(v)).toBeGreaterThanOrEqual(0.7);
      for (const e of Object.values(errors(guess.landmarks, f))) {
        worst = Math.max(worst, e);
        total += e;
        count++;
      }
    }
    console.log(`${kind}: landmark error mean ${((100 * total) / count).toFixed(2)} %, worst ${(100 * worst).toFixed(2)} % of the long edge`);
    expect(total / count).toBeLessThan(0.0125);
    expect(worst).toBeLessThan(0.045);
  });

  it("copes with sleeves spread from 34 to 75 degrees", { timeout: 30_000 }, () => {
    for (const kind of ["polo", "shirt", "blazer"] as const) for (const spread of [34, 45, 60, 75]) {
      const f = fixture(kind, { spread });
      const guess = guessFromRaster(f.template, "front", f.photo);
      expect(guess.confidence, `${kind} ${spread}`).toBeGreaterThanOrEqual(0.7);
      expect(Math.max(...Object.values(errors(guess.landmarks, f))), `${kind} ${spread}`).toBeLessThan(0.045);
    }
  });

  it("asks for a check when the sleeves lie against the body", { timeout: 30_000 }, () => {
    for (const kind of ["tee", "polo", "shirt", "blazer"] as const) for (const spread of [6, 14]) {
      const f = fixture(kind, { spread });
      expect(guessFromRaster(f.template, "front", f.photo).confidence, `${kind} ${spread}`).toBeLessThan(0.7);
    }
  });

  it("asks for a check when a shoe is upside down", () => {
    for (const flip of [false, true]) expect(guessFromRaster("loafer", "front", fixture("loafer", { turn: 180, crumple: 0, flip }).photo).confidence).toBeLessThan(0.7);
  });

  it("asks for a check when the photo is not a flat garment", { timeout: 30_000 }, () => {
    const shape = (inside: (x: number, y: number) => boolean) => {
      const r = raster(400, 500);
      for (let y = 0; y < 500; y++) for (let x = 0; x < 400; x++) if (inside(x / 400, y / 500)) r.data.set([90, 90, 90, 255], (y * 400 + x) * 4);
      return r;
    };
    const photos = {
      "nothing": shape(() => false),
      "not cut out": shape(() => true),
      "a ball": shape((x, y) => (x - 0.5) ** 2 + (y - 0.5) ** 2 < 0.13),
      "a folded square": shape((x, y) => x > 0.2 && x < 0.8 && y > 0.2 && y < 0.8),
      "sideways": fixture("shirt", { turn: 90 }).photo,
    };
    for (const [name, photo] of Object.entries(photos)) for (const template of ["shirt", "trousers", "loafer"] as const) {
      const guess = guessFromRaster(template, "front", photo);
      expect(guess.confidence, `${name} as ${template}`).toBeLessThan(0.7);
      expect(Object.values(guess.landmarks).every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)).toBe(true);
    }
  });
});

describe("baking", () => {
  it.each(["tee", "shirt", "blazer"] as const)("%s: left stays left, front and back", (kind) => {
    const back = fixture(kind, { side: "back", turn: -6 });
    const { atlas } = bakeAtlas(input(fixture(kind, { turn: 9 }), back));
    const logo = find(atlas, LOGO);
    expect(logo.length).toBeGreaterThan(200);
    // On the body, on the wearer's left of the front centre.
    expect(logo.every(([u, v]) => u > 0.5 && u < 0.75 && v < 0.645)).toBe(true);
    // The "L" reads the right way round. Chest cloth may lean, so the upright is followed down as a line
    // and the foot has to lie on its left-side (higher u) flank, not the other.
    const rows = logo.map((p) => p[1]).sort((a, b) => a - b);
    const low = rows[0]!, tall = rows[rows.length - 1]! - low;
    const upright = logo.filter(([, v]) => v < low + tall * 0.6), foot = logo.filter(([, v]) => v > low + tall * 0.85);
    const avg = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;
    const mu = avg(upright.map((p) => p[0])), mv = avg(upright.map((p) => p[1]));
    const slope = upright.reduce((a, [u, v]) => a + (u - mu) * (v - mv), 0) / upright.reduce((a, [, v]) => a + (v - mv) ** 2, 0);
    expect(avg(foot.map(([u, v]) => u - (mu + slope * (v - mv))))).toBeGreaterThan(0.008);
    const mark = find(atlas, BACK_MARK);
    expect(mark.length).toBeGreaterThan(200);
    expect(mark.every(([u, v]) => u > 0.75 && v < 0.645)).toBe(true);
    const arm = find(atlas, ARM_MARK).filter(([u]) => Math.abs(u - 0.5) > 0.006);
    expect(arm.length).toBeGreaterThan(100);
    expect(arm.every(([u, v]) => u > 0.5 && v > 0.645)).toBe(true);
  });

  it("trousers: left stays left, front and back", () => {
    const { atlas } = bakeAtlas(input(fixture("trousers", { turn: -7 }), fixture("trousers", { side: "back" })));
    // Legs are below 0.245, the wearer's left one on the right of the atlas.
    const logo = find(atlas, LOGO);
    expect(logo.length).toBeGreaterThan(100);
    expect(logo.every(([u, v]) => u > 0.62 && u < 0.88 && v > 0.245)).toBe(true);
    // Both photos show the shin mark, so it goes round the left leg, and only that one.
    const shin = find(atlas, ARM_MARK);
    expect(shin.length).toBeGreaterThan(100);
    expect(shin.every(([u, v]) => u > 0.495 && v > 0.235)).toBe(true);
    // The gutter between the legs (u 0.495 to 0.505) is padding and may hold either neighbour.
    const mark = find(atlas, BACK_MARK).filter(([u]) => Math.abs(u - 0.5) > 0.006);
    expect(mark.length).toBeGreaterThan(100);
    expect(mark.every(([u]) => u > 0.88 || (u > 0.505 && u < 0.62))).toBe(true);
  });

  it.each(["tee", "polo", "shirt", "blazer", "trousers"] as const)("%s without a back photo: no second logo or placket", { timeout: 30_000 }, (kind) => {
    for (const cloth of ["plain", "stripe", "check"] as const) {
      const f = fixture(kind, { cloth, turn: 6 });
      const { atlas } = bakeAtlas(input(f, undefined, cloth === "plain" ? "plain" : "patterned"));
      // Only texels the garment draws: the gutters between regions are padding.
      const { regions } = flatPattern(f.template, "straight", { sub: f.sub });
      // The back half of every region: beyond the side seams of the body, sleeves and legs.
      const behind = (u: number, v: number) => regions.some((r) => {
        const turn = (u - r.u0) / (r.u1 - r.u0);
        return u >= r.u0 && u <= r.u1 && v >= r.v0 && v <= r.v1 && (turn < 0.22 || turn > 0.78);
      });
      const placket: Rgb = [NAVY[0] * 0.55, NAVY[1] * 0.55, NAVY[2] * 0.55];
      for (const [what, colour, near] of [["logo", LOGO, 70], ["button", BUTTON, 25], ["placket", placket, 14], ["sleeve mark", ARM_MARK, 70]] as const) {
        // A cream stripe is as pale as a button.
        if (what === "button" && cloth !== "plain") continue;
        expect(find(atlas, colour as Rgb, near).filter(([u, v]) => behind(u, v)), `${cloth} ${what}`).toHaveLength(0);
      }
    }
  });

  it("keeps a sleeve that is meant to be another colour", () => {
    const sleeve = new Uint8ClampedArray(40 * 40 * 3).map((_, i) => [200, 30, 30][i % 3]!);
    const before = sleeve.slice();
    withoutMarks(sleeve, 40, 40, [NAVY]);
    expect(sleeve).toEqual(before);
  });

  it("joins the halves at the side seams", { timeout: 30_000 }, () => {
    for (const kind of ["tee", "shirt", "blazer"] as const) for (const cloth of ["plain", "stripe", "check"] as const) for (const two of [false, true]) {
      const o = { cloth, marks: false, turn: 4 };
      const { atlas } = bakeAtlas(input(
        fixture(kind, o),
        two ? fixture(kind, { ...o, side: "back", turn: -3, seed: 3 }) : undefined,
        cloth === "plain" ? "plain" : "patterned",
      ));
      const name = `${kind} ${cloth} ${two ? "two photos" : "front only"}`;
      // Lower body, where neither collar nor armhole is in the way: the same tones either side.
      for (const u of [0.25, 0.75]) {
        const left = [u - 0.12, u - 0.02, 0.38, 0.58] as const, right = [u + 0.02, u + 0.12, 0.38, 0.58] as const;
        if (cloth === "plain") {
          expect(apart(mean(atlas, ...left), mean(atlas, ...right)), `${name} at ${u}`).toBeLessThan(0.015);
          continue;
        }
        // How much of each colour a window holds depends on where it starts; the colours themselves must not.
        const a = tones(atlas, ...left), b = tones(atlas, ...right);
        expect(apart(a[0], b[0]), `${name} ground at ${u}`).toBeLessThan(0.045);
        expect(apart(a[1], b[1]), `${name} light at ${u}`).toBeLessThan(0.045);
      }
      if (cloth !== "plain") continue;
      // No step anywhere across the two seams or the wrap behind.
      const column = (x: number) => mean(atlas, x / atlas.width, (x + 1) / atlas.width, 0.38, 0.58);
      for (let x = 230; x < 282; x++) expect(apart(column(x), column(x + 1)), `${name} column ${x}`).toBeLessThan(0.012);
      for (let x = 742; x < 794; x++) expect(apart(column(x), column(x + 1)), `${name} column ${x}`).toBeLessThan(0.012);
      expect(apart(column(0), column(atlas.width - 1)), `${name} wrap`).toBeLessThan(0.012);
    }
  });

  it("brings a back photo with another exposure to the front's colour", () => {
    for (const cast of [[0.75, 0.75, 0.75], [1.18, 1.05, 0.9]] as Rgb[]) {
      const f = fixture("shirt", { marks: false });
      const b = fixture("shirt", { marks: false, side: "back", cast });
      const { atlas } = bakeAtlas(input(f, b));
      expect(apart(mean(atlas, 0.45, 0.55, 0.3, 0.5), mean(atlas, 0.95, 1, 0.3, 0.5))).toBeLessThan(0.03);
    }
  });

  it("puts a shoe's heel first whichever way the toe points", () => {
    const [right, left] = [false, true].map((flip) => bakeAtlas(input(fixture("loafer", { flip, cloth: "stripe", crumple: 0, light: 0 }))).atlas);
    expect(right!.width).toBe(512);
    // The same cloth, mirrored: the stripes need not align, the colours must, end by end.
    for (const [u0, u1] of [[0, 0.3], [0.3, 0.7], [0.7, 1]] as const) {
      expect(apart(mean(right!, u0, u1, 0, 1), mean(left!, u0, u1, 0, 1))).toBeLessThan(0.04);
    }
  });

  it("fills the whole atlas, opaque, and still bakes with points missing", { timeout: 30_000 }, () => {
    for (const kind of KINDS) {
      const f = fixture(kind, { size: 500, marks: false });
      const { atlas } = bakeAtlas({ ...input(f), front: { photo: f.photo, landmarks: {} } });
      expect(atlas.width).toBe(flatPattern(f.template, "straight").atlasSize);
      for (let i = 3; i < atlas.data.length; i += 4) if (atlas.data[i] !== 255) throw new Error(`${kind}: clear texel`);
      // Nothing but cloth: no background, no black holes.
      expect(find(atlas, [0, 0, 0], 20).length / (atlas.width * atlas.height), kind).toBeLessThan(0.001);
    }
  });

  it("bakes a 1600 px pair in under 1.5 s", { timeout: 30_000 }, () => {
    for (const kind of ["shirt", "trousers", "blazer"] as const) {
      const o = { size: 1600, cloth: "check" as const };
      const pair = input(fixture(kind, o), fixture(kind, { ...o, side: "back" }), "patterned");
      const alone = input(fixture(kind, o), undefined, "patterned");
      for (const [what, job] of [["pair", pair], ["front only", alone]] as const) {
        const start = performance.now();
        bakeAtlas(job);
        const ms = performance.now() - start;
        console.log(`${kind} ${what}: ${ms.toFixed(0)} ms`);
        expect(ms).toBeLessThan(1500);
      }
    }
  });
});

describe("colour", () => {
  const COLOURS: Rgb[] = [[44, 66, 110], [24, 24, 28], [232, 228, 218], [122, 92, 62], [120, 122, 126], [96, 30, 44], [150, 164, 120]];

  it("names the cloth, not the background, the shadow or the logo", { timeout: 30_000 }, () => {
    let worst = 0;
    for (const colour of COLOURS) for (const kind of ["shirt", "trousers"] as const) {
      const f = fixture(kind, { colour, light: 0.18, halo: true, size: 600 });
      const { hex } = bakeAtlas(input(f));
      worst = Math.max(worst, apart(hex, toHex(colour)));
    }
    console.log(`dominant colour: worst error ${worst.toFixed(4)} in Oklab`);
    expect(worst).toBeLessThan(0.03);
  });

  it("takes the commonest colour of a stripe", () => {
    const f = fixture("tee", { cloth: "stripe", marks: false, size: 600 });
    const mask = erode(mainPieces(alphaMask(f.photo)), 2);
    expect(apart(dominantColourOf(f.photo, mask), toHex(NAVY))).toBeLessThan(0.05);
  });

  it("keeps plain cloth true in the atlas", { timeout: 30_000 }, () => {
    for (const colour of COLOURS) {
      const { atlas } = bakeAtlas(input(fixture("tee", { colour, marks: false, light: 0.15, size: 600 })));
      expect(apart(mean(atlas, 0, 1, 0, 0.645), toHex(colour)), toHex(colour)).toBeLessThan(0.035);
    }
  });
});

describe("pixel helpers", () => {
  it("fills from the nearest known pixel", () => {
    const r = raster(9, 1);
    r.data.set([10, 0, 0, 255], 0);
    r.data.set([200, 0, 0, 255], 8 * 4);
    fillFrom(r, Uint8Array.from([1, 0, 0, 0, 0, 0, 0, 0, 1]));
    expect([1, 2, 6, 7].map((x) => r.data[x * 4])).toEqual([10, 10, 200, 200]);
    expect(r.data[3 * 4 + 3]).toBe(255);
  });

  it("finds how often a stripe repeats, and none in plain cloth", () => {
    const noise = (i: number) => (Math.imul(i ^ (i >>> 7), 2654435761) >>> 24) % 11;
    const make = (period: number) => Float32Array.from({ length: 90 * 60 * 3 }, (_, i) => (period && ((i / 3) | 0) % 90 % period < period / 2 ? 200 : 40) + noise(i));
    expect(repeatOf(make(14), 90, 60, 0)).toBeCloseTo(14, 0);
    expect(repeatOf(make(14), 90, 60, 1)).toBe(0);
    expect(repeatOf(make(0), 90, 60, 0)).toBe(0);
  });

  it("cuts a square thumbnail with a clear background", () => {
    const thumb = thumbOf(fixture("trousers", { size: 1600 }).photo);
    expect([thumb.width, thumb.height]).toEqual([256, 256]);
    expect(thumb.data[3]).toBe(0);
    // Between the legs stays clear, the waist is opaque.
    expect(thumb.data[(225 * 256 + 128) * 4 + 3]).toBe(0);
    expect(thumb.data[(20 * 256 + 128) * 4 + 3]).toBe(255);
  });
});

describe("the public functions", () => {
  it("hand the work on as the contract names them", async () => {
    const guess = vi.fn(async () => ({ landmarks: {}, confidence: 1 }));
    const bake = vi.fn(async () => ({})), colour = vi.fn(async () => "#000000");
    vi.doMock("../../src/bake/run", () => ({ guess, bake, colour }));
    const api = await import("../../src/bake");
    const image = {} as ImageBitmap, work = { sub: "parka" } as never;
    await api.guessLandmarks("tee", "back", image);
    await api.bakeGarment(work);
    await api.dominantColour(image);
    expect(guess).toHaveBeenCalledWith("tee", "back", image);
    expect(bake).toHaveBeenCalledWith(work);
    expect(colour).toHaveBeenCalledWith(image);
    vi.doUnmock("../../src/bake/run");
  });
});

describe("photos that cannot make a garment", () => {
  const photo = (width: number, height: number, alpha: (x: number, y: number) => number): Raster => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([30, 40, 90, alpha(x / width, y / height)], (y * width + x) * 4);
    return { data, width, height };
  };
  const good = fixture("tee");
  const bake = (p: Raster, landmarks = good.truth) => () => bakeAtlas({ template: "tee", fit: "straight", pattern: "plain", front: { photo: p, landmarks } });
  const moved = (to: (p: { x: number; y: number }) => { x: number; y: number }) => Object.fromEntries(Object.entries(good.truth).map(([k, p]) => [k, to(p)]));

  it("are refused in plain words", () => {
    expect(bake(photo(1, 1, () => 255))).toThrow("too small");
    expect(bake(photo(300, 400, () => 0))).toThrow("no garment");
    expect(bake(photo(300, 400, (x, y) => (Math.hypot(x - 0.5, y - 0.5) < 0.004 ? 255 : 0)))).toThrow("no garment");
    expect(bake(photo(300, 400, () => 255))).toThrow("background");
  });

  it("are refused when the points are off the photo, not numbers or all in one place", () => {
    expect(bake(good.photo, moved(() => ({ x: 50, y: -9 })))).toThrow("not valid");
    expect(bake(good.photo, moved((p) => ({ x: NaN, y: p.y })))).toThrow("not valid");
    expect(bake(good.photo, moved(() => ({ x: 0.5, y: 0.5 })))).toThrow("too close");
  });
});

describe("the flat pattern's own outline", () => {
  // A photo drawn exactly as the template lies flat must be read back point for point.
  it.each(["t-shirt", "knit polo", "oxford shirt"])("%s: every point is found again", { timeout: 30_000 }, (sub) => {
    const template = templateFor(sub)!;
    const panel = flatPattern(template, "straight", { sub }).panels[0]!;
    const width = 600, height = 800, k = Math.min((width * 0.85) / panel.widthM, (height * 0.85) / panel.heightM);
    const at = (p: { x: number; y: number }) => ({ x: width / 2 + (p.x - 0.5) * panel.widthM * k, y: height / 2 + (p.y - 0.5) * panel.heightM * k });
    const outline = panel.outline.map((n) => at(panel.landmarks[n]!));
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      const cuts = outline.flatMap((a, i) => {
        const b = outline[(i + 1) % outline.length]!;
        return a.y > y + 0.5 === b.y > y + 0.5 ? [] : [a.x + ((y + 0.5 - a.y) / (b.y - a.y)) * (b.x - a.x)];
      }).sort((a, b) => a - b);
      for (let j = 0; j + 1 < cuts.length; j += 2) {
        for (let x = Math.ceil(cuts[j]! - 0.5); x < cuts[j + 1]! - 0.5; x++) data.set([50, 70, 90, 255], (y * width + x) * 4);
      }
    }
    const guess = guessFromRaster(template, "front", { data, width, height });
    expect(guess.confidence).toBeGreaterThanOrEqual(0.7);
    for (const [name, p] of Object.entries(guess.landmarks)) {
      const true_ = at(panel.landmarks[name]!);
      expect(Math.hypot(p.x - true_.x / width, p.y - true_.y / height), name).toBeLessThan(0.04);
    }
  });
});
