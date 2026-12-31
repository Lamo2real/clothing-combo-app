// The scene without a GPU: a stand-in renderer records what would be drawn, and time is moved by hand.
import { Mesh, MeshStandardMaterial, Texture, type Object3D, type Scene, type Camera, type MeshBasicMaterial } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO } from "../../src/scene/demo";
import { createSceneWith, type Renderer, type SceneEnv } from "../../src/scene/index";
import { SWAP_AFTER_MS } from "../../src/scene/motion";
import type { DeviceSignals } from "../../src/scene/tier";
import type { SceneGarment, SceneHandle, SceneOptions, SwapReport } from "../../src/shared/scene";

const REST = 15;

/** Outfits without atlases, so that nothing waits on an image. */
const plain = (i: number): SceneGarment[] => DEMO[i]!.garments.map((g) => ({ ...g, weaving: undefined, atlasUrl: undefined }));
const withAtlases = (i: number): SceneGarment[] => plain(i).map((g) => ({ ...g, atlasUrl: `/img/${g.id}.webp` }));

function meshesIn(root: Object3D): Mesh[] {
  const found: Mesh[] = [];
  root.traverseVisible((o) => {
    if (o instanceof Mesh) found.push(o);
  });
  return found;
}

function world(settings: { options?: Partial<SceneOptions>; signals?: DeviceSignals; broken?: boolean; slices?: boolean } = {}) {
  let time = 1000;
  let frames = new Map<number, () => void>();
  let nextFrame = 1;
  const idle: (() => void)[] = [];
  const loaded: { url: string; size?: number }[] = [];
  const closed: string[] = [];
  let holding: (() => void)[] | null = null;
  const seen: { scene?: Scene } = {};
  let onScreen: (v: boolean) => void = () => {};
  const page = Object.assign(new EventTarget(), { hidden: false });
  const info = { render: { triangles: 0, calls: 0 } };

  const renderer = {
    info, shadowMap: {}, toneMapping: 0, toneMappingExposure: 0,
    setPixelRatio: vi.fn(), setSize: vi.fn(), compile: vi.fn(), dispose: vi.fn(), initTexture: vi.fn(),
    render(scene: Scene, camera: Camera) {
      seen.scene = scene;
      void camera;
      const meshes = meshesIn(scene);
      info.render.calls = meshes.length;
      info.render.triangles = meshes.reduce((n, m) => n + m.geometry.index!.count / 3, 0);
    },
  } as unknown as Renderer;

  const env: SceneEnv = {
    createRenderer: () => {
      if (settings.broken) throw new Error("no WebGL");
      return renderer;
    },
    environment: vi.fn(() => ({ texture: new Texture(), dispose: vi.fn() })),
    atlasSource: () => ({
      async load(url, size) {
        loaded.push({ url, size });
        if (holding) await new Promise<void>((go) => holding!.push(go));
        return { width: size ?? 1024, height: size ?? 1024, close: () => closed.push(url) } as unknown as ImageBitmap;
      },
      upload: async () => {},
    }),
    signals: () => settings.signals ?? {},
    now: () => time,
    requestFrame: (callback) => {
      frames.set(nextFrame, callback);
      return nextFrame++;
    },
    cancelFrame: (id) => void frames.delete(id),
    idle: (work) => void idle.push(work),
    // Where asked for, each breath lasts until the next frame has had its turn.
    breathe: settings.slices ? () => new Promise<void>((done) => void idle.push(done)) : undefined,
    pixelRatio: () => 3,
    page,
    watchOnScreen: (_canvas, changed) => {
      onScreen = changed;
      return () => {};
    },
  };

  const canvas = Object.assign(new EventTarget(), {
    clientWidth: 390, clientHeight: 700, style: {} as Record<string, string>, setPointerCapture: vi.fn(), animate: vi.fn(),
  });
  const onUnavailable = vi.fn();
  const scene = createSceneWith(canvas as unknown as HTMLCanvasElement, { theme: "dusk", reducedMotion: false, tier: "high", onUnavailable, ...settings.options }, env);

  const microtasks = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  /** Lets `ms` pass, one frame every `step` milliseconds. */
  const run = async (ms: number, step = 16) => {
    for (const end = time + ms; time < end;) {
      time += step;
      await microtasks();
      const due = frames;
      frames = new Map();
      for (const callback of due.values()) callback();
      for (const work of idle.splice(0)) work();
      await microtasks();
    }
  };
  const figure = () => seen.scene!.children[1]!;
  return {
    scene, canvas, renderer, env, page, loaded, closed, onUnavailable, run,
    queued: () => frames.size,
    yaw: () => (figure().rotation.y * 180) / Math.PI,
    /** The cloth colours on the figure, as drawn last. */
    colours: () => new Set(meshesIn(figure()).map((m) => "#" + (m.material as MeshStandardMaterial).color.getHexString())),
    materials: () => meshesIn(figure()).map((m) => m.material as MeshStandardMaterial | MeshBasicMaterial),
    drawnMeshes: () => meshesIn(seen.scene!),
    figureMeshes: () => meshesIn(figure()),
    hold: () => {
      holding = [];
    },
    release: () => {
      const waiting = holding ?? [];
      holding = null;
      waiting.forEach((go) => go());
    },
    show: (onScreenNow: boolean) => onScreen(onScreenNow),
    fire: (type: string, init: object = {}) => {
      const event = Object.assign(new Event(type, { cancelable: true }), init);
      canvas.dispatchEvent(event);
      return event;
    },
    now: () => time,
  };
}

const wearing = (colours: Set<string>, garments: SceneGarment[]) => {
  // Shoes under long trousers and socks can be wholly hidden; the big pieces always show.
  for (const g of garments.filter((x) => x.slot === "base" || x.slot === "bottom" || x.slot === "coat" || x.slot === "outer")) {
    expect(colours).toContain(g.hex.toLowerCase());
  }
};

/** A promise's value if it has settled, without waiting for it. */
function peek<T>(promise: Promise<T>): () => T | undefined {
  let value: T | undefined;
  void promise.then((v) => (value = v));
  return () => value;
}

const open: SceneHandle[] = [];
function make(settings?: Parameters<typeof world>[0]) {
  const w = world(settings);
  open.push(w.scene);
  return w;
}
afterEach(() => {
  open.splice(0).forEach((s) => s.dispose());
  vi.useRealTimers();
});

describe("drawing on demand", () => {
  it("draws once for an outfit and then not at all", async () => {
    const w = make();
    const report = peek(w.scene.setOutfit(plain(0), 0));
    await w.run(100);
    expect(report()).toEqual({ ms: 16, pending: [] });
    const drawn = w.scene.stats().frames;
    await w.run(3000);
    expect(w.scene.stats().frames).toBe(drawn);
    expect(w.queued()).toBe(0);
    wearing(w.colours(), plain(0));
    expect(w.yaw()).toBeCloseTo(REST);
  });

  it("stops after a turn, a focus and a drag have settled", async () => {
    const w = make();
    void w.scene.setOutfit(plain(0), 0);
    await w.run(50);
    w.scene.rotateBy(45);
    w.scene.focus("torso");
    w.scene.setBottomInset(200);
    await w.run(1500);
    expect(w.yaw()).toBeCloseTo(REST + 45);
    expect(w.queued()).toBe(0);
    const drawn = w.scene.stats().frames;
    await w.run(2000);
    expect(w.scene.stats().frames).toBe(drawn);
  });

  it("draws nothing while hidden or off screen, answers all the same, and draws on the way back", async () => {
    const w = make();
    void w.scene.setOutfit(plain(0), 0);
    await w.run(50);
    for (const hide of [(v: boolean) => w.show(!v), (v: boolean) => {
      w.page.hidden = v;
      w.page.dispatchEvent(new Event("visibilitychange"));
    }]) {
      hide(true);
      const before = w.scene.stats().frames;
      const report = peek(w.scene.setOutfit(plain(1), 1));
      w.scene.rotateBy(30);
      await w.run(500);
      expect(report()?.pending).toEqual([]);
      expect(w.scene.stats().frames).toBe(before);
      hide(false);
      await w.run(500);
      expect(w.scene.stats().frames).toBe(before + 1);
      wearing(w.colours(), plain(1));
      void w.scene.setOutfit(plain(0), 0);
      await w.run(50);
    }
  });
});

describe("next and back", () => {
  it.each([1, -1] as const)("turns 30 degrees (%i), changes clothes under 100 ms in and comes to rest", async (direction) => {
    const w = make();
    void w.scene.setOutfit(plain(0), 0);
    await w.run(50);
    const report = peek(w.scene.setOutfit(plain(1), direction));
    let furthest = 0, changedAt: number | undefined;
    const start = w.now();
    for (let i = 0; i < 90; i++) {
      await w.run(16);
      const offset = w.yaw() - REST;
      if (Math.abs(offset) > Math.abs(furthest)) furthest = offset;
      if (report() && changedAt === undefined) changedAt = w.now() - start;
    }
    expect(furthest * direction).toBeGreaterThan(28);
    expect(Math.abs(furthest)).toBeLessThanOrEqual(30.5);
    expect(report()!.ms).toBeGreaterThanOrEqual(SWAP_AFTER_MS);
    expect(report()!.ms).toBeLessThan(100);
    expect(changedAt).toBeLessThan(100);
    expect(w.yaw()).toBeCloseTo(REST, 5);
    expect(w.queued()).toBe(0);
    wearing(w.colours(), plain(1));
  });

  it("changes clothes at once when frames are slow", async () => {
    const w = make();
    void w.scene.setOutfit(plain(0), 0);
    await w.run(50);
    void w.scene.setOutfit(plain(1), 1);
    await w.run(1500, 90);
    const report = peek(w.scene.setOutfit(plain(2), 1));
    await w.run(90, 90);
    expect(report()!.ms).toBe(90);
  });

  it("ends on the last outfit however fast the presses come, and answers every one", async () => {
    const w = make();
    void w.scene.setOutfit(plain(0), 0);
    await w.run(50);
    const reports: (() => SwapReport | undefined)[] = [];
    const order = [1, 2, 3, 4, 3, 5, 6, 7];
    const directions = [1, 1, 1, 1, -1, 1, 1, 1] as const;
    for (const [i, look] of order.entries()) {
      reports.push(peek(w.scene.setOutfit(plain(look), directions[i]!)));
      await w.run(16);
    }
    await w.run(2000);
    expect(reports.every((r) => r() !== undefined)).toBe(true);
    wearing(w.colours(), plain(7));
    expect(w.yaw()).toBeCloseTo(REST, 5);
    expect(w.queued()).toBe(0);
  });

  it("does not let a stream of presses put the change off for ever", async () => {
    const w = make();
    void w.scene.setOutfit(plain(0), 0);
    await w.run(50);
    let changes = 0, before = "";
    for (let i = 0; i < 20; i++) {
      void w.scene.setOutfit(plain(1 + (i % 6)), 1);
      await w.run(32);
      const now = [...w.colours()].sort().join();
      if (now !== before) changes++;
      before = now;
    }
    expect(changes).toBeGreaterThan(3);
  });

  it("keeps its moment when the same outfit is sent again during the turn", async () => {
    const w = make();
    void w.scene.setOutfit(plain(0), 0);
    await w.run(50);
    void w.scene.setOutfit(plain(1), 1);
    await w.run(16);
    const report = peek(w.scene.setOutfit(plain(1), 0));
    await w.run(1500);
    expect(report()!.ms).toBeLessThan(100);
    wearing(w.colours(), plain(1));
  });

  it("does not turn or coast with reduced motion, and fades the canvas instead", async () => {
    const w = make({ options: { reducedMotion: true } });
    void w.scene.setOutfit(plain(0), 0);
    await w.run(50);
    const before = w.scene.stats().frames;
    const report = peek(w.scene.setOutfit(plain(1), 1));
    await w.run(500);
    expect(report()!.ms).toBe(16);
    expect(w.scene.stats().frames).toBe(before + 1);
    expect(w.yaw()).toBeCloseTo(REST);
    expect(w.canvas.animate).toHaveBeenCalledWith([{ opacity: 0 }, { opacity: 1 }], expect.objectContaining({ duration: 160 }));
    w.scene.faceTo("back");
    await w.run(16);
    expect(w.yaw()).toBeCloseTo(180);
    expect(w.queued()).toBe(0);
  });
});

describe("atlases", () => {
  it("shows the plain colour until the atlas arrives, then draws it", async () => {
    const w = make();
    w.hold();
    const report = peek(w.scene.setOutfit(withAtlases(0), 0));
    await w.run(50);
    expect(report()!.pending).toEqual(withAtlases(0).map((g) => g.id));
    expect(w.materials().every((m) => !m.map)).toBe(true);
    const before = w.scene.stats().frames;
    w.release();
    await w.run(100);
    expect(w.scene.stats().frames).toBeGreaterThan(before);
    expect(w.materials().filter((m) => m.map).length).toBeGreaterThan(3);
    expect(w.queued()).toBe(0);
  });

  it("has a prefetched outfit ready: atlases on the GPU, shaders compiled, nothing pending", async () => {
    const w = make();
    void w.scene.setOutfit(plain(0), 0);
    await w.run(50);
    w.scene.prefetch([withAtlases(1), withAtlases(2)]);
    await w.run(200);
    expect(w.renderer.compile).toHaveBeenCalledTimes(2);
    const loads = w.loaded.length, drawn = w.scene.stats().frames;
    await w.run(500);
    expect(w.scene.stats().frames).toBe(drawn);
    const report = peek(w.scene.setOutfit(withAtlases(1), 1));
    await w.run(600);
    expect(report()!.pending).toEqual([]);
    expect(report()!.ms).toBeLessThan(100);
    expect(w.loaded.length).toBe(loads);
  });

  it("builds nothing ahead while the figure moves, and catches up once it rests", async () => {
    for (const move of [(w: ReturnType<typeof make>) => w.scene.focus("torso"), (w: ReturnType<typeof make>) => w.scene.rotateBy(90)]) {
      const w = make();
      void w.scene.setOutfit(plain(0), 0);
      await w.run(50);
      move(w);
      w.scene.prefetch([plain(1)]);
      await w.run(150);
      expect(w.renderer.compile).not.toHaveBeenCalled();
      await w.run(600);
      expect(w.renderer.compile).toHaveBeenCalledTimes(1);
      expect(w.queued()).toBe(0);
      vi.mocked(w.renderer.compile).mockClear();
    }
  });

  it("asks for half-size copies on the low tier", async () => {
    const w = make({ options: { tier: "low" } });
    void w.scene.setOutfit(withAtlases(0), 0);
    await w.run(50);
    const shirt = withAtlases(0)[0]!, watch = withAtlases(0).find((g) => g.slot === "watch")!;
    expect(w.loaded.find((l) => l.url === shirt.atlasUrl)!.size).toBe(512);
    expect(w.loaded.find((l) => l.url === watch.atlasUrl)!.size).toBeUndefined();
  });

  /** An outfit whose atlases no other outfit shares, as with real wardrobes. */
  const own = (i: number): SceneGarment[] => plain(i).map((g) => ({ ...g, atlasUrl: `/img/${i}/${g.id}.webp` }));
  const stillPlain = (w: ReturnType<typeof make>, garments: SceneGarment[]) =>
    garments.filter((g) => w.colours().has(g.hex.toLowerCase())).map((g) => g.sub);

  it("keeps the next outfit's atlases while the one on screen fills the budget", async () => {
    // Two seven-piece outfits come to more than the low tier's allowance.
    const w = make({ options: { tier: "low" } });
    void w.scene.setOutfit(own(10), 0);
    await w.run(200);
    const report = peek(w.scene.setOutfit(own(6), 1));
    await w.run(2000);
    expect(report()!.pending).toEqual([]);
    expect(stillPlain(w, own(6))).toEqual([]);
  });

  it("loads atlases again at half size after stepping down, and dresses the next outfit fully", async () => {
    const w = make({ options: { tier: undefined } });
    void w.scene.setOutfit(own(6), 0);
    await w.run(100, 30);
    for (let i = 0; i < 6; i++) {
      w.scene.rotateBy(90);
      await w.run(600, 30);
    }
    expect(w.scene.stats().tier).toBe("low");
    const big = own(6).filter((g) => g.slot === "base" || g.slot === "bottom" || g.slot === "coat").map((g) => g.atlasUrl);
    for (const url of big) expect(w.loaded.filter((l) => l.url === url).at(-1)!.size).toBe(512);
    expect(stillPlain(w, own(6))).toEqual([]);
    const report = peek(w.scene.setOutfit(own(3), 1));
    await w.run(2000);
    expect(report()!.pending).toEqual([]);
    expect(stillPlain(w, own(3))).toEqual([]);
  });

  it("drops the oldest atlases after many outfits and frees them all on dispose", async () => {
    const w = make();
    for (let i = 0; i < DEMO.length; i++) {
      void w.scene.setOutfit(withAtlases(i), 0);
      await w.run(50);
    }
    const unique = new Set(w.loaded.map((l) => l.url));
    expect(w.closed.length).toBeGreaterThan(0);
    w.scene.dispose();
    expect(new Set(w.closed)).toEqual(unique);
  });
});

describe("an outfit that was not built ahead", () => {
  // Colours of their own, so that no earlier test has left the geometry in memory.
  const fresh = (i: number, hex: string) => plain(i).map((g) => ({ ...g, hex }));

  it("is built in slices while the figure turns, then drawn, and after that nothing", async () => {
    const w = world({ slices: true });
    void w.scene.setOutfit(plain(0), 0);
    await w.run(400);
    const next = fresh(8, "#123456");
    const report = peek(w.scene.setOutfit(next, 1));
    await w.run(32);
    expect(report()).toBeUndefined();
    expect(w.yaw()).toBeGreaterThan(REST + 1);
    await w.run(2000);
    expect(report()).toBeDefined();
    wearing(w.colours(), next);
    const drawn = w.scene.stats().frames;
    await w.run(500);
    expect(w.scene.stats().frames).toBe(drawn);
    expect(w.queued()).toBe(0);
  });

  it("is given up for a newer press, which is answered too", async () => {
    const w = world({ slices: true });
    void w.scene.setOutfit(plain(0), 0);
    await w.run(400);
    const first = peek(w.scene.setOutfit(fresh(8, "#234567"), 1));
    await w.run(32);
    const last = fresh(3, "#345678");
    const second = peek(w.scene.setOutfit(last, 1));
    await w.run(3000);
    expect(first()).toBeDefined();
    expect(second()).toBeDefined();
    wearing(w.colours(), last);
  });

  it("is finished at once when the figure goes off screen", async () => {
    const w = world({ slices: true });
    void w.scene.setOutfit(plain(0), 0);
    await w.run(400);
    const next = fresh(6, "#456789");
    const report = peek(w.scene.setOutfit(next, 1));
    w.show(false);
    await w.run(32);
    expect(report()).toBeDefined();
  });
});

describe("budgets", () => {
  it.each(["high", "low"] as const)("keeps every demo outfit within the %s tier's triangles and draw calls", async (tier) => {
    const w = make({ options: { tier } });
    const [triangles, calls] = tier === "high" ? [80_000, 30] : [35_000, 15];
    expect(DEMO.length).toBeGreaterThanOrEqual(12);
    for (let i = 0; i < DEMO.length; i++) {
      void w.scene.setOutfit(plain(i), 0);
      await w.run(32);
      // On the high tier the key light draws the large clothes once more for their shadows.
      const shadows = tier === "high" ? w.figureMeshes().filter((m) => m.castShadow) : [];
      const stats = w.scene.stats();
      const total = stats.triangles + shadows.reduce((n, m) => n + m.geometry.index!.count / 3, 0);
      expect(total, DEMO[i]!.name).toBeLessThanOrEqual(triangles);
      expect(stats.drawCalls + shadows.length, DEMO[i]!.name).toBeLessThanOrEqual(calls);
    }
  }, 30_000);

  it("steps down once when the first rotating frames are slow, and keeps the outfit", async () => {
    const w = make({ options: { tier: undefined } });
    expect(w.scene.stats().tier).toBe("high");
    void w.scene.setOutfit(plain(0), 0);
    await w.run(100, 30);
    const full = w.scene.stats().triangles;
    for (let i = 0; i < 6; i++) {
      w.scene.rotateBy(90);
      await w.run(600, 30);
    }
    expect(w.scene.stats().tier).toBe("low");
    expect(w.scene.stats().triangles).toBeLessThan(full);
    wearing(w.colours(), plain(0));
  });

  it.each<[string, DeviceSignals]>([
    ["little memory", { deviceMemory: 4 }],
    ["data saving", { saveData: true }],
    ["a software renderer", { gpu: "Google SwiftShader" }],
  ])("starts low on %s", (_why, signals) => {
    expect(make({ options: { tier: undefined }, signals }).scene.stats().tier).toBe("low");
  });
});

describe("turning by hand", () => {
  const touch = (x: number, y: number) => ({ pointerId: 1, pointerType: "touch", button: 0, clientX: x, clientY: y });

  it("follows a sideways drag, coasts and stops", async () => {
    const w = make();
    void w.scene.setOutfit(plain(0), 0);
    await w.run(50);
    w.fire("pointerdown", touch(100, 300));
    for (let x = 112; x <= 196; x += 12) {
      w.fire("pointermove", touch(x, 302));
      await w.run(16);
    }
    const held = w.yaw();
    expect(held).toBeGreaterThan(REST + 30);
    w.fire("pointerup", touch(196, 302));
    await w.run(3000);
    expect(w.yaw()).toBeGreaterThan(held + 10);
    expect(w.queued()).toBe(0);
  });

  it("leaves a vertical swipe to the page", async () => {
    const w = make();
    void w.scene.setOutfit(plain(0), 0);
    await w.run(50);
    expect(w.canvas.style.touchAction).toBe("pan-y");
    w.fire("pointerdown", touch(100, 300));
    w.fire("pointermove", touch(103, 340));
    w.fire("pointermove", touch(200, 380));
    w.fire("pointerup", touch(200, 380));
    await w.run(100);
    expect(w.yaw()).toBeCloseTo(REST);
    const wheel = (deltaX: number, deltaY: number) => w.fire("wheel", { deltaX, deltaY, deltaMode: 0, shiftKey: false });
    expect(wheel(0, 120).defaultPrevented).toBe(false);
    expect(wheel(-60, 4).defaultPrevented).toBe(true);
    await w.run(50);
    expect(w.yaw()).toBeCloseTo(REST + 36 * 0.45);
  });
});

describe("when WebGL goes away", () => {
  it("draws again after the context is restored", async () => {
    const w = make();
    void w.scene.setOutfit(plain(0), 0);
    await w.run(50);
    expect(w.fire("webglcontextlost").defaultPrevented).toBe(true);
    const before = w.scene.stats().frames;
    const report = peek(w.scene.setOutfit(plain(1), 0));
    await w.run(500);
    expect(w.scene.stats().frames).toBe(before);
    w.fire("webglcontextrestored");
    await w.run(100);
    expect(report()).toBeDefined();
    wearing(w.colours(), plain(1));
    expect(w.env.environment).toHaveBeenCalledTimes(2);
    expect(w.onUnavailable).not.toHaveBeenCalled();
  });

  it("gives up after a second loss", async () => {
    const w = make();
    void w.scene.setOutfit(plain(0), 0);
    await w.run(50);
    w.fire("webglcontextlost");
    w.fire("webglcontextrestored");
    w.fire("webglcontextlost");
    expect(w.onUnavailable).toHaveBeenCalledTimes(1);
    // Whoever asks for another outfit afterwards is answered at once, not left waiting.
    await expect(w.scene.setOutfit(plain(1), 1)).resolves.toEqual({ ms: 0, pending: [] });
  });

  it("gives up when the context does not come back", async () => {
    const w = make();
    vi.useFakeTimers();
    w.fire("webglcontextlost");
    vi.advanceTimersByTime(6000);
    expect(w.onUnavailable).toHaveBeenCalledTimes(1);
  });

  it("says so and stays quiet where there is no WebGL at all", async () => {
    const w = make({ broken: true });
    await expect(w.scene.setOutfit(plain(0), 1)).resolves.toEqual({ ms: 0, pending: [] });
    w.scene.rotateBy(10);
    expect(w.onUnavailable).toHaveBeenCalledTimes(1);
    expect(w.queued()).toBe(0);
  });

  it("answers what is waiting when disposed, and draws no more", async () => {
    const w = make();
    void w.scene.setOutfit(plain(0), 0);
    await w.run(50);
    const report = peek(w.scene.setOutfit(plain(1), 1));
    w.scene.dispose();
    await w.run(200);
    expect(report()).toBeDefined();
    expect(w.queued()).toBe(0);
    expect(w.renderer.dispose).toHaveBeenCalled();
  });
});
