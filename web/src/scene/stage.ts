// What the figure stands in: a photo studio. A neutral key and fill, a white rim from behind, a plain room to
// reflect and a soft shadow under the feet (docs/design.md). The backdrop is CSS behind the canvas.
import {
  BackSide, BufferAttribute, Color, DataTexture, DirectionalLight, Group, HemisphereLight, LinearFilter,
  Mesh, MeshBasicMaterial, PlaneGeometry, Scene, SphereGeometry,
} from "three";
import { rim } from "./materials";
import type { TierSpec } from "./tier";

export type Theme = "dusk" | "linen";

// No hue anywhere in the light: a garment keeps the colour it was photographed in, in either theme.
interface Look {
  key: number;
  /** The two lights behind, and the edge light they leave on cloth and mannequin. */
  back: number;
  rim: number;
  fill: [sky: string, ground: string, intensity: number];
  environment: number;
  shadow: number;
  /** The studio's walls, from the ceiling to the floor. */
  room: [height: number, color: string][];
}

export const THEMES: Record<Theme, Look> = {
  dusk: {
    key: 3.0, back: 2.6, rim: 1.0, fill: ["#ffffff", "#8a8a8a", 1.6], environment: 0.42, shadow: 0.82,
    room: [[1, "#6e6e6e"], [0.2, "#a0a0a0"], [-0.04, "#3a3a3a"], [-1, "#181818"]],
  },
  linen: {
    key: 2.65, back: 1.2, rim: 0.45, fill: ["#ffffff", "#8a8a8a", 1.3], environment: 0.4, shadow: 0.5,
    room: [[1, "#d2d2d2"], [0.2, "#e8e8e8"], [-0.04, "#c6c6c6"], [-1, "#a4a4a4"]],
  },
};

// Low and well to the side, so that folds, lapels and creases throw light and shade.
export const KEY_POSITION = [3.0, 1.9, 1.7] as const;

/** A plain room and one softbox, to be turned into the environment map. No HDRI to download. */
export function environmentScene(theme: Theme): Scene {
  const look = THEMES[theme];
  const scene = new Scene();
  const sphere = new SphereGeometry(10, 32, 64);
  const position = sphere.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const c = new Color(), below = new Color();
  for (let i = 0; i < position.count; i++) {
    const h = position.getY(i) / 10;
    const next = Math.max(1, look.room.findIndex(([y]) => y <= h));
    const [y0, c0] = look.room[next - 1]!, [y1, c1] = look.room[next]!;
    c.set(c0).lerp(below.set(c1), Math.min(1, Math.max(0, (y0 - h) / (y0 - y1))));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  sphere.setAttribute("color", new BufferAttribute(colors, 3));
  scene.add(new Mesh(sphere, new MeshBasicMaterial({ vertexColors: true, side: BackSide })));
  const softbox = new Mesh(new PlaneGeometry(5, 3), new MeshBasicMaterial({ color: new Color("#ffffff").multiplyScalar(2.4) }));
  softbox.position.set(KEY_POSITION[0] * 2.5, KEY_POSITION[1], KEY_POSITION[2] * 2.5);
  softbox.lookAt(0, 1, 0);
  scene.add(softbox);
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

export class Stage {
  readonly group = new Group();
  private key = new DirectionalLight();
  private left = new DirectionalLight();
  private right = new DirectionalLight();
  private fill = new HemisphereLight();
  /** Lies under the feet and turns with them. */
  readonly blob: Mesh<PlaneGeometry, MeshBasicMaterial>;

  constructor() {
    this.key.position.set(...KEY_POSITION);
    this.left.position.set(-2.0, 1.8, -2.4);
    this.right.position.set(2.4, 2.6, -2.0);
    this.key.target.position.set(0, 0.95, 0);
    const shadow = this.key.shadow;
    shadow.mapSize.set(1024, 1024);
    Object.assign(shadow.camera, { left: -0.75, right: 0.75, top: 1.2, bottom: -1.2, near: 1.5, far: 6.5 });
    shadow.bias = -0.0004;
    shadow.normalBias = 0.012;
    shadow.radius = 9;
    // A soft shade, not a second hard shape on the cloth.
    shadow.intensity = 0.55;

    this.blob = new Mesh(
      // The texture's first row is at v = 0, which lies at the back once the plane is laid down.
      new PlaneGeometry(BLOB.width, BLOB.depth).rotateX(Math.PI / 2).translate(0, 0.002, BLOB.z),
      new MeshBasicMaterial({ color: "#000000", alphaMap: texture(mask(256, contactShade), 256), transparent: true, depthWrite: false, fog: false, side: BackSide }),
    );
    this.blob.renderOrder = 2;
    this.group.add(this.key, this.key.target, this.left, this.right, this.fill);
  }

  apply(theme: Theme, tier: TierSpec, scene: Scene) {
    const look = THEMES[theme];
    this.key.intensity = look.key;
    this.key.castShadow = tier.shadows;
    this.left.intensity = this.right.intensity = look.back;
    // One more light to work out, so only where there is room for it.
    this.right.visible = tier.coolRim;
    this.fill.color.set(look.fill[0]);
    this.fill.groundColor.set(look.fill[1]);
    this.fill.intensity = look.fill[2];
    this.blob.material.opacity = look.shadow;
    rim.value.setScalar(look.rim);
    scene.environmentIntensity = look.environment;
  }

  dispose() {
    this.key.shadow.dispose();
    this.blob.geometry.dispose();
    this.blob.material.alphaMap?.dispose();
    this.blob.material.dispose();
  }
}
