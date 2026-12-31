// The first outfit waits for the mannequin's mesh; nothing after it does.
import { Texture } from "three";
import { describe, expect, it, vi } from "vitest";
import { DEMO } from "../../src/scene/demo";
import { createSceneWith, type Renderer, type SceneEnv } from "../../src/scene/index";
import type { SceneGarment } from "../../src/shared/scene";

const plain = (i: number): SceneGarment[] => DEMO[i]!.garments.map((g) => ({ ...g, weaving: undefined, atlasUrl: undefined }));

function world() {
  const frames: (() => void)[] = [];
  let arrive = () => {};
  const body = new Promise<void>((done) => {
    arrive = done;
  });
  const renderer = {
    info: { render: { triangles: 0, calls: 0 } }, shadowMap: {}, toneMapping: 0, toneMappingExposure: 0,
    setPixelRatio: vi.fn(), setSize: vi.fn(), compile: vi.fn(), dispose: vi.fn(), initTexture: vi.fn(), render: vi.fn(),
  } as unknown as Renderer;
  const page = Object.assign(new EventTarget(), { hidden: false });
  const env: SceneEnv = {
    createRenderer: () => renderer,
    environment: () => ({ texture: new Texture(), dispose: vi.fn() }),
    atlasSource: () => ({ load: () => new Promise(() => {}), upload: async () => {} }),
    signals: () => ({}),
    now: () => 0,
    requestFrame: (callback) => frames.push(callback),
    cancelFrame: () => {},
    idle: () => {},
    loadBody: () => body,
    pixelRatio: () => 1,
    page,
    watchOnScreen: () => () => {},
  };
  const canvas = Object.assign(new EventTarget(), { clientWidth: 390, clientHeight: 700, style: {} });
  const scene = createSceneWith(canvas as unknown as HTMLCanvasElement, { theme: "dusk", reducedMotion: true, tier: "high", onUnavailable: vi.fn() }, env);
  const run = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
    frames.splice(0).forEach((f) => f());
  };
  const hide = (hidden: boolean) => {
    page.hidden = hidden;
    page.dispatchEvent(new Event("visibilitychange"));
  };
  return { scene, renderer, arrive, run, hide };
}

describe("the first outfit and the mannequin's mesh", () => {
  it("is drawn once the mesh has settled, and later ones do not wait", async () => {
    const { scene, renderer, arrive, run } = world();
    let first = false;
    void scene.setOutfit(plain(0), 0).then(() => (first = true));
    await run();
    expect(first).toBe(false);
    expect(renderer.render).not.toHaveBeenCalled();
    arrive();
    await run();
    await run();
    expect(first).toBe(true);
    let next = false;
    void scene.setOutfit(plain(1), 1).then(() => (next = true));
    await run();
    expect(next).toBe(true);
    scene.dispose();
  });

  it("answers an outfit that was overtaken while waiting", async () => {
    const { scene, arrive, run } = world();
    const answers: number[] = [];
    void scene.setOutfit(plain(0), 0).then(() => answers.push(0));
    void scene.setOutfit(plain(1), 1).then(() => answers.push(1));
    await run();
    expect(answers).toEqual([0]);
    arrive();
    await run();
    await run();
    expect(answers).toEqual([0, 1]);
    scene.dispose();
  });

  it("still waits when the page is hidden meanwhile, so the mesh is not lost to the plain figure", async () => {
    const { scene, renderer, arrive, run, hide } = world();
    let first = false;
    void scene.setOutfit(plain(0), 0).then(() => (first = true));
    await run();
    hide(true);
    await run();
    expect(first).toBe(false);
    arrive();
    await run();
    await run();
    expect(first).toBe(true);
    hide(false);
    await run();
    expect(renderer.render).toHaveBeenCalled();
    scene.dispose();
  });
});
