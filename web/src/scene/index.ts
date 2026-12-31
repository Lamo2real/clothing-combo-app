// The dressing room: the mannequin on the wet ground under a dusk sky. Implements SceneHandle
// (shared/scene.ts). It draws only when something changed: idle is zero frames.
import {
  Group, Mesh, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, PMREMGenerator, Scene, WebGLRenderer,
  type BufferGeometry, type Texture,
} from "three";
import type { SceneGarment, SceneHandle, SceneOptions, SwapReport } from "../shared/scene";
import { AtlasCache, type AtlasSource } from "./atlases";
import { loadBodyMesh } from "./body-mesh";
import bodyMeshUrl from "./body-mesh.bin?url";
import { FOV, mixPose, poseFor, viewWindow, type Area, type Pose } from "./frame";
import { attachInput } from "./input";
import { buildLook, lookKey, type Look, type LookPart } from "./look";
import { Materials, type Pair } from "./materials";
import { SWAP_AFTER_MS, Swing, Turntable, easeBoth } from "./motion";
import { Stage, disposeScene, environmentScene, type Theme } from "./stage";
import { atlasSizeOf, outfitSteps } from "./templates";
import { FrameWatch, TIERS, initialTier, type DeviceSignals, type Tier, type TierSpec } from "./tier";

export type Renderer = Pick<
  WebGLRenderer,
  "setPixelRatio" | "setSize" | "render" | "compile" | "dispose" | "info" | "shadowMap" | "toneMapping" | "toneMappingExposure" | "initTexture"
>;

/** Everything the scene takes from the browser, so that it can run without one in a test. */
export interface SceneEnv {
  createRenderer(canvas: HTMLCanvasElement, antialias: boolean): Renderer;
  environment(renderer: Renderer, theme: Theme): { texture: Texture; dispose(): void };
  atlasSource(renderer: Renderer): AtlasSource;
  signals(): DeviceSignals;
  now(): number;
  requestFrame(callback: () => void): number;
  cancelFrame(id: number): void;
  /** Work that can wait for a quiet moment. */
  idle(work: () => void): void;
  /** Fetches the figure's mesh. It settles either way: without it the code-built body is worn. */
  loadBody?(tier: Tier): Promise<unknown>;
  /** Lets a frame or a press through in the middle of long work. Without it, work is done in one go. */
  breathe?(): Promise<void>;
  pixelRatio(): number;
  page: Pick<Document, "hidden" | "addEventListener" | "removeEventListener">;
  /** Reports whether the canvas is on screen; returns how to stop. */
  watchOnScreen(canvas: HTMLCanvasElement, changed: (onScreen: boolean) => void): () => void;
}

/** Degrees the figure is turned for each named view. */
export const VIEWS = { front: 0, threeQuarter: 15, back: 180 } as const;

/** How long a lost context may take to come back before the flat view takes over. */
const RESTORE_MS = 5000;
const LOOKS = 10;
const AHEAD = 6;

/** Only the large clothes throw shadows: the body, shoes and small things would double the triangles for nothing seen. */
const CASTS = new Set<SceneGarment["slot"]>(["base", "mid", "outer", "coat", "bottom"]);

interface Worn {
  part: LookPart;
  garment: SceneGarment;
  mesh: Mesh;
  mirrored: Mesh | null;
}

interface Request {
  garments: SceneGarment[];
  look: Look;
  from: number;
  swapAt: number;
  animated: boolean;
  fade: boolean;
  resolve(report: SwapReport): void;
}

class DressingRoom implements SceneHandle {
  private scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 1, 0.1, 30);
  private stage = new Stage();
  private figure = new Group();
  private mirror = new Group();
  private worn = new Group();
  private mirrorWorn = new Group();

  private tier: Tier;
  private spec: TierSpec;
  private watch: FrameWatch | null;
  private materials: Materials;
  private atlases: AtlasCache;
  private looks = new Map<string, Look>();
  private shown: { look: Look; parts: Worn[]; garments: SceneGarment[] } | null = null;
  private next: Request | null = null;
  /** An outfit still being built, a slice at a time: `now` finishes it at once. */
  private building: { now(): void; drop(): void } | null = null;
  /** The body still on its way. Only the first outfit waits for it: nothing is on screen before that. */
  private bodyComing: Promise<void> | null = null;
  private drawn: Request[] = [];
  private ahead: SceneGarment[][] = [];
  private fetchingAhead = false;
  /** The outfit last asked for: its atlases are held from the start, not only once it is on. */
  private asked: SceneGarment[] = [];

  private turn = new Turntable(VIEWS.threeQuarter);
  private swing = new Swing();
  private area: Area = "full";
  private pose: Pose = poseFor("full", 1);
  private tween: { from: Pose; t: number } | null = null;
  private inset = 0;

  private theme: Theme;
  private sky: { texture: Texture; dispose(): void } | null = null;

  private frame = 0;
  private last = 0;
  private continuous = false;
  /** Time between the last two frames that followed one another. */
  private pace = 16;
  private dirty = false;
  private shadowDirty = true;
  private fadeNext = false;
  private frames = 0;
  private triangles = 0;
  private drawCalls = 0;

  private onScreen = true;
  private lost = false;
  private losses = 0;
  private lostTimer: ReturnType<typeof setTimeout> | undefined;
  /** The flat view has taken over: nothing more will be drawn. */
  private gaveUp = false;
  private dead = false;
  private off: (() => void)[] = [];

  constructor(private canvas: HTMLCanvasElement, private options: SceneOptions, private env: SceneEnv, private renderer: Renderer, tier: Tier) {
    this.tier = tier;
    this.spec = TIERS[tier];
    this.watch = options.tier ? null : new FrameWatch();
    this.theme = options.theme;
    this.materials = new Materials(this.spec);
    this.atlases = new AtlasCache(env.atlasSource(renderer), (url) => this.materials.forget(url), this.spec.atlasBudget);

    if (env.loadBody) {
      const arrived = () => {
        this.bodyComing = null;
        if (!this.dead) this.fetchAhead();
      };
      this.bodyComing = env.loadBody(tier).then(arrived, arrived);
    }

    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;

    this.figure.add(this.worn, this.stage.blob);
    this.mirror.add(this.mirrorWorn);
    this.mirror.scale.y = -1;
    this.mirror.visible = this.spec.reflection;
    this.scene.add(this.stage.group, this.figure, this.mirror);
    this.light();
    this.listen();
    this.resize();
  }

  // ------------------------------------------------------------------------------------ the handle

  setOutfit(garments: SceneGarment[], direction: -1 | 0 | 1): Promise<SwapReport> {
    const from = this.env.now();
    return new Promise((resolve, reject) => {
      if (this.dead || this.gaveUp) return resolve({ ms: 0, pending: [] });
      const list = garments.map((g) => ({ ...g }));
      // Held before they are loaded: what is on screen may already fill the budget, and an atlas that
      // arrived early was then dropped before the swap, and never asked for again.
      this.asked = list;
      this.hold(this.shown?.garments);
      this.fetchAtlases(list);
      // A newer press answers the one still being built.
      this.building?.drop();
      const moving = direction !== 0 && !this.options.reducedMotion && this.visible && this.shown !== null;
      // A turn already on its way keeps its moment, so that quick presses can never put the swap off.
      const turning = moving && !((this.next?.animated || this.swing.active) && this.swing.direction === direction);
      const fail = (error: unknown) => reject(error instanceof Error ? error : new Error(String(error)));
      const queue = () => {
        let look: Look;
        try {
          look = this.lookFor(list);
        } catch (error) {
          return fail(error);
        }
        const before = this.next;
        this.next = null;
        if (before) before.resolve(this.report(before));
        const animated = moving || (before?.animated ?? false);
        const now = this.env.now();
        this.next = {
          garments: list, look, from, resolve, animated,
          swapAt: before?.animated ? before.swapAt : animated ? Math.max(now, from + SWAP_AFTER_MS) : now,
          fade: direction !== 0 && this.options.reducedMotion && this.shown !== null,
        };
        // Nobody is looking: dress at once and answer; the picture is drawn on the way back.
        if (!this.visible) this.finish();
        else this.invalidate();
      };
      if (turning) this.swing.start(direction as -1 | 1);
      // An outfit not built ahead takes longer than one task should: the turn starts now, and the
      // clothes are cut in slices between its frames.
      const detail = this.spec.detail;
      const coming = this.shown ? null : this.bodyComing;
      if (!coming && (!this.env.breathe || !this.shown || !this.visible || this.looks.has(lookKey(list, detail)))) return queue();
      const job = {
        now: () => {
          this.building = null;
          queue();
        },
        drop: () => {
          this.building = null;
          resolve({ ms: this.env.now() - from, pending: [] });
        },
      };
      this.building = job;
      this.invalidate();
      const built = coming ? coming.then(() => this.building === job) : this.inSlices(list, () => this.building === job);
      void built.then((done) => done && job.now(), (error) => {
        if (this.building !== job) return;
        this.building = null;
        fail(error);
      });
    });
  }

  /** Builds an outfit's geometry with a breath between the pieces; false if it stopped being wanted. */
  private async inSlices(garments: SceneGarment[], wanted: () => boolean): Promise<boolean> {
    const steps = outfitSteps(garments, { detail: this.spec.detail });
    while (!steps.next().done) {
      await this.env.breathe!();
      if (this.dead || !wanted()) return false;
    }
    return wanted();
  }

  prefetch(outfits: SceneGarment[][]) {
    if (this.dead) return;
    this.ahead = outfits.slice(0, AHEAD).map((o) => o.map((g) => ({ ...g })));
    // The likeliest one is asked for last, so it is the last to be dropped.
    for (let i = this.ahead.length - 1; i >= 0; i--) this.fetchAtlases(this.ahead[i]!);
    this.fetchAhead();
  }

  rotateBy(degrees: number) {
    this.turn.rotateBy(degrees, this.options.reducedMotion || !this.visible);
    this.touched();
  }

  faceTo(view: keyof typeof VIEWS) {
    this.turn.faceTo(VIEWS[view], this.options.reducedMotion || !this.visible);
    this.touched();
  }

  focus(area: Area) {
    if (area === this.area) return;
    this.area = area;
    if (this.options.reducedMotion || !this.shown || !this.visible) {
      this.tween = null;
      this.pose = poseFor(area, this.camera.aspect);
    } else this.tween = { from: this.pose, t: 0 };
    this.touched();
  }

  setTheme(theme: Theme) {
    if (theme === this.theme || this.dead) return;
    this.theme = theme;
    this.light();
    this.touched();
  }

  setBottomInset(px: number) {
    if (px === this.inset) return;
    this.inset = px;
    this.resize();
  }

  resize() {
    if (this.dead) return;
    const width = this.canvas.clientWidth, height = this.canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(this.env.pixelRatio(), this.spec.pixelRatio);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    const v = viewWindow(width, height, this.inset);
    this.camera.setViewOffset(v.fullWidth, v.fullHeight, v.x, v.y, v.width, v.height);
    // A camera move under way carries on towards the new framing.
    if (!this.tween) this.pose = poseFor(this.area, v.aspect);
    this.dirty = true;
    // Resizing clears the canvas, so it is drawn again before the browser can show it empty.
    if (this.shown && this.visible && !this.lost) this.draw();
    else this.invalidate();
  }

  stats() {
    return { frames: this.frames, triangles: this.triangles, drawCalls: this.drawCalls, tier: this.tier };
  }

  dispose() {
    if (this.dead) return;
    this.dead = true;
    this.env.cancelFrame(this.frame);
    clearTimeout(this.lostTimer);
    for (const f of this.off) f();
    this.flush();
    this.ahead = [];
    this.atlases.dispose();
    for (const look of this.looks.values()) look.dispose();
    this.looks.clear();
    this.shown = null;
    this.materials.dispose();
    this.stage.dispose();
    this.sky?.dispose();
    this.renderer.dispose();
  }

  // ------------------------------------------------------------------------------------ drawing

  private get visible() {
    return this.onScreen && !this.env.page.hidden;
  }

  /** A build is long enough to be seen as a stutter, so none is made while anything moves. */
  private get inMotion() {
    return this.next !== null || this.building !== null || this.swing.active || this.turn.busy || this.tween !== null;
  }

  private get yaw() {
    return this.turn.yaw + this.swing.offset;
  }

  private touched() {
    this.dirty = true;
    this.shadowDirty = true;
    this.invalidate();
  }

  private invalidate() {
    if (this.frame || this.dead || this.lost || !this.visible) return;
    this.frame = this.env.requestFrame(() => this.tick());
  }

  private tick() {
    this.frame = 0;
    if (this.dead || this.lost || !this.visible) return;
    const now = this.env.now();
    const elapsed = this.last ? now - this.last : 0;
    const dt = this.last ? Math.min(elapsed, 64) : 16;
    const measured = this.continuous;
    if (measured) this.pace += (Math.min(elapsed, 100) - this.pace) / 4;

    // On a slow phone the next frame would come too late, so the clothes change on this one.
    if (this.next && now >= this.next.swapAt - Math.max(0, this.pace - 16)) this.swap();
    const yaw = this.yaw;
    this.turn.step(dt);
    this.swing.step(dt);
    if (this.yaw !== yaw) this.dirty = this.shadowDirty = true;
    if (this.tween) {
      this.tween.t = Math.min(1, this.tween.t + dt / 500);
      this.pose = mixPose(this.tween.from, poseFor(this.area, this.camera.aspect), easeBoth(this.tween.t));
      if (this.tween.t === 1) this.tween = null;
      this.dirty = true;
    }
    if (this.dirty && this.shown) this.draw();

    this.continuous = this.turn.moving || this.swing.active || this.tween !== null || this.next !== null;
    this.last = this.continuous ? now : 0;
    if (this.continuous) this.invalidate();
    // At rest again: the outfits still to be built were waiting for this.
    else this.fetchAhead();
    // Only frames that followed one another say what a frame costs.
    if (measured && this.tier === "high" && this.watch?.add(elapsed)) this.stepDown();
  }

  private draw() {
    const yaw = (this.yaw * Math.PI) / 180;
    this.figure.rotation.y = this.mirror.rotation.y = yaw;
    this.camera.position.set(0, this.pose.eye, this.pose.distance);
    this.camera.lookAt(0, this.pose.y, 0);
    this.renderer.shadowMap.needsUpdate = this.shadowDirty && this.spec.shadows;
    this.renderer.render(this.scene, this.camera);
    this.dirty = this.shadowDirty = false;
    this.frames++;
    this.triangles = this.renderer.info.render.triangles;
    this.drawCalls = this.renderer.info.render.calls;
    if (this.fadeNext) {
      this.fadeNext = false;
      this.canvas.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
    }
    for (const request of this.drawn.splice(0)) request.resolve(this.report(request));
  }

  private report({ from, garments }: Request): SwapReport {
    const pending = garments.filter((g) => g.atlasUrl && !this.atlases.get(g.atlasUrl)).map((g) => g.id);
    return { ms: this.env.now() - from, pending };
  }

  /** Puts the waiting outfit on; its promise is answered once it has been drawn. */
  private swap() {
    const request = this.next;
    if (!request) return;
    this.next = null;
    this.dress(request.look, request.garments);
    this.fadeNext ||= request.fade;
    this.drawn.push(request);
  }

  /** Jumps to the end of all motion and answers everyone, without drawing. */
  private finish() {
    // An outfit waiting for the mannequin's mesh keeps waiting: built now, it would wear the plain figure all session.
    if (!this.bodyComing || this.shown) this.building?.now();
    this.turn.settle();
    this.swing.stop();
    if (this.tween) this.pose = poseFor(this.area, this.camera.aspect);
    this.tween = null;
    this.swap();
    for (const request of this.drawn.splice(0)) request.resolve(this.report(request));
    this.last = 0;
    this.continuous = false;
    this.dirty = this.shadowDirty = true;
  }

  private flush() {
    this.building?.drop();
    const waiting = this.next ? [...this.drawn.splice(0), this.next] : this.drawn.splice(0);
    this.next = null;
    for (const request of waiting) request.resolve(this.report(request));
  }

  // ------------------------------------------------------------------------------------ clothes

  private lookFor(garments: SceneGarment[]): Look {
    const key = lookKey(garments, this.spec.detail);
    let look = this.looks.get(key);
    if (look) this.looks.delete(key);
    else look = buildLook(garments, this.spec.detail);
    this.looks.set(key, look);
    for (const [k, old] of this.looks) {
      if (this.looks.size <= LOOKS) break;
      if (old === look || old === this.shown?.look || old === this.next?.look) continue;
      old.dispose();
      this.looks.delete(k);
    }
    return look;
  }

  private meshes(look: Look, garments: SceneGarment[]): { group: Group; mirrored: Group; parts: Worn[] } {
    const group = new Group(), mirrored = new Group();
    const byId = new Map(garments.map((g) => [g.id, g]));
    const add = (geometry: BufferGeometry, pair: Pair, casts = false) => {
      const mesh = new Mesh(geometry, pair.main);
      mesh.receiveShadow = true;
      mesh.castShadow = casts;
      group.add(mesh);
      const low = look.reflected.get(geometry);
      if (!low) return { mesh, mirrored: null };
      const below = new Mesh(low, pair.reflection);
      below.renderOrder = 3;
      mirrored.add(below);
      return { mesh, mirrored: below };
    };
    add(look.mannequin, this.materials.body(look.mannequinMaterial));
    const parts = look.parts.map((part) => {
      const garment = byId.get(part.garment.id)!;
      return { part, garment, ...add(part.geometry, this.clothFor(part, garment), CASTS.has(garment.slot)) };
    });
    if (look.detail) add(look.detail, this.materials.detail());
    if (look.metal) add(look.metal, this.materials.metal());
    return { group, mirrored, parts };
  }

  private clothFor(part: LookPart, garment: SceneGarment): Pair {
    const map = garment.atlasUrl ? this.atlases.get(garment.atlasUrl) : null;
    return this.materials.cloth(garment, part.cloth.roughness, map);
  }

  /** Keeps the atlases of what is being worn, and of what was asked for last. */
  private hold(worn: SceneGarment[] = []) {
    this.atlases.pin([...worn, ...this.asked].flatMap((g) => g.atlasUrl ?? []));
  }

  private dress(look: Look, garments: SceneGarment[]) {
    this.hold(garments);
    const made = this.meshes(look, garments);
    this.worn.clear();
    this.mirrorWorn.clear();
    if (made.group.children.length) this.worn.add(...made.group.children);
    if (made.mirrored.children.length) this.mirrorWorn.add(...made.mirrored.children);
    this.shown = { look, parts: made.parts, garments };
    this.dirty = this.shadowDirty = true;
  }

  /** Gives each garment on screen the material it should have now, for example once its atlas is in. */
  private repaint() {
    if (this.dead || !this.shown) return;
    for (const worn of this.shown.parts) {
      const pair = this.clothFor(worn.part, worn.garment);
      if (worn.mesh.material === pair.main) continue;
      worn.mesh.material = pair.main;
      if (worn.mirrored) worn.mirrored.material = pair.reflection;
      this.dirty = true;
    }
    if (this.dirty) this.invalidate();
  }

  private fetchAtlases(garments: readonly SceneGarment[]) {
    for (const g of garments) {
      if (!g.atlasUrl) continue;
      const size = atlasSizeOf(g.template) > this.spec.atlas ? this.spec.atlas : undefined;
      void this.atlases.request(g.atlasUrl, size).then((texture) => texture && this.repaint());
    }
  }

  /** Builds the geometry and shaders of the outfits that may come next, one in each quiet moment. */
  private fetchAhead() {
    if (this.fetchingAhead || !this.ahead.length || this.inMotion || this.bodyComing) return;
    this.fetchingAhead = true;
    this.env.idle(() => {
      this.fetchingAhead = false;
      if (this.dead || this.lost) return;
      // Something started to move since this was asked for: the frame that ends it asks again.
      if (this.inMotion) return;
      const garments = this.ahead.shift()!;
      const make = () => {
        try {
          const look = this.lookFor(garments);
          this.renderer.compile(this.meshes(look, garments).group, this.camera, this.scene);
        } catch {
          // An outfit that cannot be built is reported when it is asked for.
        }
        this.fetchAhead();
      };
      if (!this.env.breathe) return make();
      this.fetchingAhead = true;
      const ahead = this.ahead;
      void this.inSlices(garments, () => !this.inMotion && !this.lost).then(
        (done) => {
          this.fetchingAhead = false;
          // Put back what a press interrupted: it is still likely to be asked for.
          if (done) make();
          else if (this.ahead === ahead) ahead.unshift(garments);
        },
        () => {
          this.fetchingAhead = false;
          this.fetchAhead();
        },
      );
    });
  }

  // ------------------------------------------------------------------------------------ surroundings

  private light() {
    this.sky?.dispose();
    this.sky = this.env.environment(this.renderer, this.theme);
    this.scene.environment = this.sky.texture;
    this.stage.apply(this.theme, this.spec, this.scene);
  }

  /** Frames are too slow: keep the outfit and drop what costs most. */
  private stepDown() {
    this.tier = "low";
    this.spec = TIERS.low;
    const garments = this.shown?.garments;
    this.materials.setTier(this.spec);
    this.atlases.limit(this.spec.atlasBudget);
    this.atlases.cap(this.spec.atlas, () => this.repaint());
    this.mirror.visible = false;
    this.stage.apply(this.theme, this.spec, this.scene);
    this.stage.ground.material.needsUpdate = true;
    if (garments) this.dress(this.lookFor(garments), garments);
    if (this.next) this.next.look = this.lookFor(this.next.garments);
    // The full-detail outfits are of no more use: free their memory.
    for (const [key, look] of this.looks) {
      if (look === this.shown?.look || look === this.next?.look) continue;
      look.dispose();
      this.looks.delete(key);
    }
    this.resize();
  }

  private listen() {
    const on = (target: Pick<EventTarget, "addEventListener" | "removeEventListener">, type: string, handler: (e: Event) => void) => {
      target.addEventListener(type, handler);
      this.off.push(() => target.removeEventListener(type, handler));
    };
    const seen = () => {
      if (this.visible) this.touched();
      else {
        this.env.cancelFrame(this.frame);
        this.frame = 0;
        this.finish();
      }
    };
    on(this.env.page, "visibilitychange", seen);
    this.off.push(this.env.watchOnScreen(this.canvas, (onScreen) => {
      if (onScreen === this.onScreen) return;
      this.onScreen = onScreen;
      seen();
    }));
    on(this.canvas, "webglcontextlost", (e) => {
      e.preventDefault();
      this.lost = true;
      this.env.cancelFrame(this.frame);
      this.frame = 0;
      this.last = 0;
      this.continuous = false;
      // A second loss means the phone cannot hold this scene.
      if (++this.losses > 1) this.unavailable();
      else this.lostTimer = setTimeout(() => this.unavailable(), RESTORE_MS);
    });
    on(this.canvas, "webglcontextrestored", () => {
      if (this.gaveUp) return;
      clearTimeout(this.lostTimer);
      this.lost = false;
      // The old environment went with the old context: there is nothing left to free.
      this.sky = null;
      this.light();
      this.touched();
      this.fetchAhead();
    });
    this.off.push(attachInput(this.canvas, {
      grab: () => this.turn.grab(this.env.now()),
      drag: (px) => {
        this.turn.drag(px, this.env.now());
        this.touched();
      },
      release: (inertia) => {
        this.turn.release(this.env.now(), inertia && !this.options.reducedMotion);
        this.invalidate();
      },
    }));
  }

  private unavailable() {
    clearTimeout(this.lostTimer);
    if (this.dead) return;
    this.gaveUp = true;
    this.flush();
    this.options.onUnavailable();
  }
}

/** The handle where there is no WebGL: it accepts everything and draws nothing. */
function nothing(tier: Tier): SceneHandle {
  return {
    setOutfit: () => Promise.resolve({ ms: 0, pending: [] }),
    prefetch() {}, rotateBy() {}, faceTo() {}, focus() {}, setTheme() {}, setBottomInset() {}, resize() {}, dispose() {},
    stats: () => ({ frames: 0, triangles: 0, drawCalls: 0, tier }),
  };
}

export function createSceneWith(canvas: HTMLCanvasElement, options: SceneOptions, env: SceneEnv): SceneHandle {
  const tier = options.tier ?? initialTier(env.signals());
  try {
    return new DressingRoom(canvas, options, env, env.createRenderer(canvas, TIERS[tier].antialias), tier);
  } catch {
    queueMicrotask(() => options.onUnavailable());
    return nothing(tier);
  }
}

// ---------------------------------------------------------------------------------------- browser

const quiet = (work: () => void) => {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => work(), { timeout: 120 });
  else setTimeout(work, 16);
};

function probeSignals(): DeviceSignals {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const gl = document.createElement("canvas").getContext("webgl2");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  const gpu = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : undefined;
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return { deviceMemory: nav.deviceMemory, saveData: nav.connection?.saveData, gpu };
}

function browserEnv(): SceneEnv {
  return {
    createRenderer: (canvas, antialias) => new WebGLRenderer({ canvas, antialias, alpha: true, powerPreference: "default" }),
    environment(renderer, theme) {
      const pmrem = new PMREMGenerator(renderer as WebGLRenderer);
      const sky = environmentScene(theme);
      const target = pmrem.fromScene(sky, 0.04);
      disposeScene(sky);
      pmrem.dispose();
      return { texture: target.texture, dispose: () => target.dispose() };
    },
    atlasSource: (renderer) => ({
      async load(url, size) {
        const answer = await fetch(url, { credentials: "same-origin" });
        if (!answer.ok) throw new Error(`atlas ${answer.status}`);
        return createImageBitmap(await answer.blob(), {
          premultiplyAlpha: "none",
          colorSpaceConversion: "none",
          ...(size ? { resizeWidth: size, resizeHeight: size, resizeQuality: "high" as const } : {}),
        });
      },
      upload: (texture) => new Promise((done) => quiet(() => {
        renderer.initTexture(texture);
        done();
      })),
    }),
    signals: probeSignals,
    now: () => performance.now(),
    requestFrame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (id) => cancelAnimationFrame(id),
    idle: quiet,
    loadBody: (tier) => loadBodyMesh(bodyMeshUrl, tier),
    breathe: () => new Promise((done) => setTimeout(done, 0)),
    pixelRatio: () => window.devicePixelRatio || 1,
    page: document,
    watchOnScreen(canvas, changed) {
      if (typeof IntersectionObserver !== "function") return () => {};
      const observer = new IntersectionObserver((entries) => changed(entries[entries.length - 1]!.isIntersecting));
      observer.observe(canvas);
      return () => observer.disconnect();
    },
  };
}

export function createScene(canvas: HTMLCanvasElement, options: SceneOptions): SceneHandle {
  return createSceneWith(canvas, options, browserEnv());
}
