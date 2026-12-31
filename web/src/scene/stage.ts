// What the figure stands in: the light of a low sun after it has set, a sky to reflect, the wet ground
// and the shadow under the feet (visual-direction.md section 3). The sky itself is CSS behind the canvas.
import {
  AdditiveBlending, BackSide, BufferAttribute, CircleGeometry, Color, DataTexture, DirectionalLight, Fog, Group, HemisphereLight, LinearFilter,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Scene, SphereGeometry,
} from "three";
import { rim, wetness } from "./materials";
import type { TierSpec } from "./tier";

export type Theme = "dusk" | "linen";

interface Look {
  key: [color: string, intensity: number];
  warm: [string, number];
  cool: [string, number];
  fill: [sky: string, ground: string, intensity: number];
  environment: number;
  ground: string;
  groundOpacity: number;
  fog: string;
  shadow: number;
  /** The edge light on cloth and mannequin: warm and cool, and how strong. */
  rim: [warm: string, cool: string, strength: number];
  /** How much of the reflection shows. */
  wet: number;
  /** The low sun's light lying on the floor where the figure stands: colour and strength. */
  pool: [string, number];
  /** The environment's sky, from the zenith to below the horizon. */
  sky: [height: number, color: string][];
  card: string;
}

export const THEMES: Record<Theme, Look> = {
  // The light on the cloth is close to white, so that a garment keeps its colour; the dusk is in the
  // two rims, which only catch edges, and in the sky.
  dusk: {
    key: ["#fff0e4", 3.0], warm: ["#ff9a6e", 3.2], cool: ["#8fa4ff", 3.0], fill: ["#e2e6f4", "#89898e", 1.6],
    rim: ["#ff8a5c", "#7f98ff", 1.15],
    environment: 0.42, ground: "#171522", groundOpacity: 0.84, fog: "#8e6a80", shadow: 0.82, wet: 1.25, pool: ["#ff9c62", 0.17],
    sky: [[1, "#232850"], [0.4, "#6e5a86"], [0.12, "#c9807a"], [0, "#edb48a"], [-0.04, "#2a2233"], [-1, "#10121f"]],
    card: "#ffb070",
  },
  linen: {
    key: ["#fff2e4", 2.65], warm: ["#ff9a6e", 1.4], cool: ["#8fa4ff", 1.1], fill: ["#e6ebfa", "#898684", 1.3],
    rim: ["#ffb795", "#aebdf5", 0.5],
    environment: 0.4, ground: "#cdbba3", groundOpacity: 0.6, fog: "#e4d8ca", shadow: 0.6, wet: 0.55, pool: ["#ffd9a8", 0.1],
    sky: [[1, "#c3cedf"], [0.3, "#e9dacd"], [0, "#f5dfc2"], [-0.04, "#d8cbb8"], [-1, "#b7a891"]],
    card: "#ffe0bc",
  },
};

// Low and well to the side, so that folds, lapels and creases throw light and shade.
export const KEY_POSITION = [3.0, 1.9, 1.7] as const;

/** A tiny sky and one warm card, to be turned into the environment map. No HDRI to download. */
export function environmentScene(theme: Theme): Scene {
  const look = THEMES[theme];
  const scene = new Scene();
  const sphere = new SphereGeometry(10, 32, 64);
  const position = sphere.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const c = new Color(), below = new Color();
  for (let i = 0; i < position.count; i++) {
    const h = position.getY(i) / 10;
    const next = Math.max(1, look.sky.findIndex(([y]) => y <= h));
    const [y0, c0] = look.sky[next - 1]!, [y1, c1] = look.sky[next]!;
    c.set(c0).lerp(below.set(c1), Math.min(1, Math.max(0, (y0 - h) / (y0 - y1))));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  sphere.setAttribute("color", new BufferAttribute(colors, 3));
  scene.add(new Mesh(sphere, new MeshBasicMaterial({ vertexColors: true, side: BackSide })));
  const card = new Mesh(new PlaneGeometry(5, 3), new MeshBasicMaterial({ color: new Color(look.card).multiplyScalar(3) }));
  card.position.set(KEY_POSITION[0] * 2.5, KEY_POSITION[1], KEY_POSITION[2] * 2.5);
  card.lookAt(0, 1, 0);
  scene.add(card);
  return scene;
}

export function disposeScene(scene: Scene) {
  scene.traverse((o) => {
    if (o instanceof Mesh) {
      o.geometry.dispose();
      (o.material as MeshBasicMaterial).dispose();
    }
  });
}

/** A square single-channel-in-effect mask: `f` gives 0 to 1 for x and y from -1 to 1. */
export function mask(size: number, f: (x: number, y: number) => number): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const v = Math.round(255 * Math.min(1, Math.max(0, f((2 * (i + 0.5)) / size - 1, (2 * (j + 0.5)) / size - 1))));
      data.fill(v, (j * size + i) * 4, (j * size + i) * 4 + 4);
    }
  }
  return data;
}

function texture(data: Uint8Array, size: number) {
  const t = new DataTexture(data, size, size);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/** Size of the baked blob under the feet, in metres, and where its middle lies. */
const BLOB = { width: 0.9, depth: 0.7, z: 0.04 };

/** Darkest under each sole, with a soft pool round both. x and y are -1 to 1 over the blob. */
export function contactShade(x: number, y: number): number {
  const mx = (x * BLOB.width) / 2, mz = BLOB.z + (y * BLOB.depth) / 2;
  const sole = (side: number) => Math.exp(-(((mx - side * 0.112) / 0.058) ** 2 + ((mz - 0.04) / 0.14) ** 2) * 1.6);
  const pool = Math.exp(-((mx / 0.27) ** 2 + ((mz - 0.01) / 0.2) ** 2));
  const edge = smooth((1 - Math.abs(x)) * 4) * smooth((1 - Math.abs(y)) * 4);
  return Math.min(1, sole(1) + sole(-1) + 0.55 * pool) * edge;
}

/** The long shadow on the floor: its size, and how far it starts behind the feet. */
const CAST = { width: 0.9, length: 1.9, lead: 0.12 };

/** A figure's shadow drawn out by a low sun: x across it, y from the feet (-1) to the head (1). */
export function castShade(x: number, y: number): number {
  const along = (y + 1) / 2, across = (x * CAST.width) / 2;
  const soft = 0.07 + 0.14 * along;
  const band = (centre: number, half: number) => smooth((half + soft - Math.abs(across - centre)) / (2 * soft));
  const legs = band(0, 0.13) * smooth((0.56 - along) / 0.14);
  const trunk = band(0, 0.2) * smooth((along - 0.4) / 0.14) * smooth((0.8 - along) / 0.1);
  const head = band(0, 0.08) * smooth((along - 0.75) / 0.08) * smooth((0.94 - along) / 0.1);
  return Math.min(1, legs + trunk + head) * (1 - 0.75 * along) * smooth(along / 0.06) * smooth((1 - Math.abs(x)) * 5);
}

export class Stage {
  private cast: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private pool: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly group = new Group();
  private key = new DirectionalLight();
  private warm = new DirectionalLight();
  private cool = new DirectionalLight();
  private fill = new HemisphereLight();
  readonly ground: Mesh<CircleGeometry, MeshStandardMaterial>;
  /** Lies under the feet and turns with them. */
  readonly blob: Mesh<PlaneGeometry, MeshBasicMaterial>;

  constructor() {
    this.key.position.set(...KEY_POSITION);
    this.warm.position.set(-2.0, 1.8, -2.4);
    this.cool.position.set(2.4, 2.6, -2.0);
    this.key.target.position.set(0, 0.95, 0);
    const shadow = this.key.shadow;
    shadow.mapSize.set(1024, 1024);
    Object.assign(shadow.camera, { left: -0.75, right: 0.75, top: 1.2, bottom: -1.2, near: 1.5, far: 6.5 });
    shadow.bias = -0.0004;
    shadow.normalBias = 0.012;
    shadow.radius = 9;
    // A soft shade, not a second hard shape on the cloth.
    shadow.intensity = 0.55;

    const radial = texture(mask(128, (x, y) => smooth((1 - Math.hypot(x, y)) / 0.9) ** 1.7), 128);
    this.ground = new Mesh(
      new CircleGeometry(3, 64).rotateX(-Math.PI / 2),
      new MeshStandardMaterial({ roughness: 0.35, metalness: 0, alphaMap: radial, transparent: true, depthWrite: false }),
    );
    this.ground.renderOrder = 1;
    this.blob = new Mesh(
      // The texture's first row is at v = 0, which lies at the back once the plane is laid down.
      new PlaneGeometry(BLOB.width, BLOB.depth).rotateX(Math.PI / 2).translate(0, 0.002, BLOB.z),
      new MeshBasicMaterial({ color: "#000000", alphaMap: texture(mask(256, contactShade), 256), transparent: true, depthWrite: false, fog: false, side: BackSide }),
    );
    this.blob.renderOrder = 2;
    // Laid away from the key light; it stays where it falls while the figure turns.
    const away = Math.atan2(-KEY_POSITION[0], -KEY_POSITION[2]);
    this.cast = new Mesh(
      new PlaneGeometry(CAST.width, CAST.length).rotateX(Math.PI / 2).translate(0, 0.0015, CAST.length / 2 - CAST.lead).rotateY(away),
      new MeshBasicMaterial({ color: "#000000", alphaMap: texture(mask(128, castShade), 128), transparent: true, depthWrite: false, fog: false, side: BackSide }),
    );
    this.cast.renderOrder = 2;
    // Under the shadows, so that they are cut out of the light.
    this.pool = new Mesh(
      new PlaneGeometry(3.2, 2.2).rotateX(-Math.PI / 2).translate(-0.25, 0.001, -0.1),
      new MeshBasicMaterial({ alphaMap: radial, transparent: true, depthWrite: false, fog: false, blending: AdditiveBlending }),
    );
    this.pool.renderOrder = 1.5;
    this.group.add(this.key, this.key.target, this.warm, this.cool, this.fill, this.ground, this.pool, this.cast);
  }

  apply(theme: Theme, tier: TierSpec, scene: Scene) {
    const look = THEMES[theme];
    this.key.color.set(look.key[0]);
    this.key.intensity = look.key[1];
    this.key.castShadow = tier.shadows;
    this.warm.color.set(look.warm[0]);
    this.warm.intensity = look.warm[1];
    this.cool.color.set(look.cool[0]);
    this.cool.intensity = look.cool[1];
    this.cool.visible = tier.coolRim;
    this.fill.color.set(look.fill[0]);
    this.fill.groundColor.set(look.fill[1]);
    this.fill.intensity = look.fill[2];
    this.ground.material.color.set(look.ground);
    this.ground.material.opacity = tier.reflection ? look.groundOpacity : Math.min(1, look.groundOpacity + 0.08);
    this.blob.material.opacity = look.shadow;
    this.cast.material.opacity = look.shadow * 0.5;
    this.cast.visible = tier.reflection;
    this.pool.material.color.set(look.pool[0]);
    this.pool.material.opacity = look.pool[1];
    // One more draw call each, so only where there is room for them.
    this.pool.visible = tier.reflection;
    wetness.value = look.wet;
    rim.warm.value.set(look.rim[0]).multiplyScalar(look.rim[2]);
    rim.cool.value.set(look.rim[1]).multiplyScalar(look.rim[2]);
    scene.fog = new Fog(look.fog, 6.5, 13);
    scene.environmentIntensity = look.environment;
  }

  dispose() {
    this.key.shadow.dispose();
    for (const m of [this.ground, this.pool, this.blob, this.cast]) {
      m.geometry.dispose();
      m.material.alphaMap?.dispose();
      m.material.dispose();
    }
  }
}
