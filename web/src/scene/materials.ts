// The few materials the figure is drawn with, made once and shared between outfits so that no shader
// is compiled in the middle of a swap.
import { BackSide, Color, DoubleSide, MeshPhysicalMaterial, MeshStandardMaterial, type Texture } from "three";
import type { SceneGarment } from "../shared/scene";
import { fabricFor, grainOf, weaveTexture } from "./fabric";
import type { TierSpec } from "./tier";

/** The white edge light of the theme, from behind on both sides. */
export const rim = { value: new Color() };

/**
 * What the standard shading lacks here, added to every lit surface:
 * a thin white light along the turning edges, which draws navy and charcoal out of the dark;
 * the black level that neutral tone mapping takes away, given mostly back so that dark cloth keeps its
 * colour; and the cloth's grain, seen at a distance.
 */
function finish<T extends MeshStandardMaterial>(material: T, grain = 0): T {
  const amount = { value: grain };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { rimLight: rim, grain: amount });
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 rimLight;\nuniform float grain;")
      .replace("#include <map_fragment>", `#include <map_fragment>
#ifdef USE_NORMALMAP
diffuseColor.rgb *= 1.0 + grain * 2.0 * (texture2D(normalMap, vNormalMapUv * 0.23).a - 0.5);
#endif`)
      .replace("#include <opaque_fragment>", `{
// Navy and charcoal keep so little of the light that the cut of a suit is lost: they are given more of
// it, in proportion, so that the shape shows and the colour stays theirs.
outgoingLight *= 1.0 + 0.5 * (1.0 - smoothstep(0.008, 0.11, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))));
float turned = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0);
outgoingLight += turned * rimLight * (diffuseColor.rgb * 0.75 + 0.03);
float low = max(0.0, min(outgoingLight.r, min(outgoingLight.g, outgoingLight.b)));
outgoingLight += 0.35 * (low < 0.04 ? sqrt(low / 6.25) - low : 0.04);
}
#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => "finish";
  return material;
}

export class Materials {
  private cloths = new Map<string, { material: MeshStandardMaterial; url?: string }>();
  private fixed: MeshStandardMaterial | null = null;
  private metals: MeshStandardMaterial | null = null;
  private bodies = new Map<string, MeshStandardMaterial>();

  constructor(private tier: TierSpec) {}

  setTier(tier: TierSpec) {
    this.dispose();
    this.tier = tier;
  }

  /** `map` is the garment's atlas once it is on the GPU; without it the plain colour shows. */
  cloth(g: SceneGarment, roughness: number, map: Texture | null): MeshStandardMaterial {
    const fabric = fabricFor(g.template, g.sub, g.texture);
    const rough = g.template === "watch" ? 0.3 : fabric.weave === "leather" || fabric.weave === "suede" ? fabric.roughness : roughness;
    const url = map ? g.atlasUrl : undefined;
    const key = [g.hex, fabric.weave, fabric.strength, rough, url].join();
    const known = this.cloths.get(key);
    if (known) {
      this.cloths.delete(key);
      this.cloths.set(key, known);
      return known.material;
    }
    const color = new Color(map ? "#ffffff" : g.hex);
    // Only the far side of the cloth goes into the shadow map: a lit surface then never shades itself,
    // which showed as rings on pale knits.
    const shared = { color, map, roughness: rough, metalness: 0, vertexColors: true, side: DoubleSide, shadowSide: BackSide, fog: false };
    // Nap catches a glancing light: suede most of all. On dark cloth the glint is cooler and brighter, or
    // there is nothing to see it by.
    const own = new Color(g.hex);
    const dark = own.r * 0.2126 + own.g * 0.7152 + own.b * 0.0722 < 0.06;
    const suede = fabric.weave === "suede";
    const main = finish(this.tier.sheen && fabric.sheen
      ? new MeshPhysicalMaterial({
          ...shared, sheen: suede ? 0.8 : 0.45, sheenRoughness: suede ? 0.5 : 0.75,
          sheenColor: own.clone().lerp(new Color(dark ? "#9aa2bd" : "#ffffff"), dark ? 0.22 : suede ? 0.22 : 0.1),
        })
      : new MeshStandardMaterial(shared), grainOf(fabric.weave));
    if (this.tier.normalMaps) {
      main.normalMap = weaveTexture(fabric.weave);
      main.normalScale.setScalar(fabric.strength);
    }
    this.cloths.set(key, { material: main, url });
    if (this.cloths.size > 48) this.drop(this.cloths.keys().next().value!);
    return main;
  }

  /** Buttons, soles, laces and stitching: their colour is in the vertices. */
  detail(): MeshStandardMaterial {
    this.fixed ??= finish(new MeshStandardMaterial({ roughness: 0.58, vertexColors: true, side: DoubleSide, fog: false }));
    return this.fixed;
  }

  metal(): MeshStandardMaterial {
    this.metals ??= new MeshStandardMaterial({ roughness: 0.32, metalness: 0.75, vertexColors: true, side: DoubleSide, fog: false });
    return this.metals;
  }

  body({ color, roughness, metalness }: { color: string; roughness: number; metalness: number }): MeshStandardMaterial {
    let material = this.bodies.get(color);
    if (!material) {
      material = finish(new MeshStandardMaterial({ color, roughness, metalness, fog: false }));
      this.bodies.set(color, material);
    }
    return material;
  }

  /** An atlas has left the GPU: nothing may go on pointing at it. */
  forget(url: string) {
    for (const [key, cloth] of this.cloths) if (cloth.url === url) this.drop(key);
  }

  private drop(key: string) {
    this.cloths.get(key)?.material.dispose();
    this.cloths.delete(key);
  }

  dispose() {
    for (const key of [...this.cloths.keys()]) this.drop(key);
    for (const material of [this.fixed, this.metals, ...this.bodies.values()]) material?.dispose();
    this.fixed = this.metals = null;
    this.bodies.clear();
  }
}
