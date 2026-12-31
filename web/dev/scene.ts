// A harness for the 3D scene alone: npx vite, then /dev/scene.html. Never part of a build.
// Query: tier=high|low, theme=dusk|linen, reduced=1, look=<n>, bare=1, inset=<px>.
import "../src/ui/tokens.css";
import { DEMO, paintAtlas, type DemoGarment } from "../src/scene/demo";
import { createScene } from "../src/scene/index";
import { atlasSizeOf } from "../src/scene/templates";
import type { SceneGarment } from "../src/shared/scene";

const query = new URLSearchParams(location.search);
let theme: "dusk" | "linen" = query.get("theme") === "linen" ? "linen" : "dusk";
document.documentElement.dataset.theme = theme;
if (query.has("bare")) document.body.classList.add("bare");

const canvas = document.querySelector("canvas")!;
const tier = query.get("tier");
const errors: string[] = [];
const scene = createScene(canvas, {
  theme,
  reducedMotion: query.has("reduced") || matchMedia("(prefers-reduced-motion: reduce)").matches,
  tier: tier === "high" || tier === "low" ? tier : undefined,
  onUnavailable: () => errors.push("unavailable"),
});

const atlases = new Map<string, Promise<string>>();

/** Draws an atlas once and hands the scene its address, as a baked one would arrive. */
function atlasUrl(g: DemoGarment): Promise<string> {
  let url = atlases.get(g.id);
  if (!url) {
    const size = atlasSizeOf(g.template);
    const sheet = document.createElement("canvas");
    sheet.width = sheet.height = size;
    sheet.getContext("2d")!.putImageData(new ImageData(paintAtlas(g, size), size, size), 0, 0);
    url = new Promise((done) => sheet.toBlob((blob) => done(URL.createObjectURL(blob!)), "image/webp", 0.92));
    atlases.set(g.id, url);
  }
  return url;
}

const count = DEMO.length;
const wrap = (i: number) => ((i % count) + count) % count;
const outfit = (i: number): Promise<SceneGarment[]> =>
  Promise.all(DEMO[wrap(i)]!.garments.map(async (g) => (g.weaving ? { ...g, atlasUrl: await atlasUrl(g) } : g)));

let index = wrap(Number(query.get("look") ?? 0));
const ready: SceneGarment[][] = await Promise.all(DEMO.map((_, i) => outfit(i)));

function show(i: number, direction: -1 | 0 | 1) {
  index = wrap(i);
  document.querySelector("#name")!.textContent = `${index + 1}/${count} ${DEMO[index]!.name}`;
  const report = scene.setOutfit(ready[index]!, direction);
  void report.then(() => scene.prefetch([ready[wrap(index + 1)]!, ready[wrap(index - 1)]!]));
  return report;
}

const stage = document.querySelector<HTMLElement>("#stage")!;
function setInset(px: number) {
  stage.style.setProperty("--inset", `${px}px`);
  scene.setBottomInset(px);
}
setInset(Number(query.get("inset") ?? (query.has("bare") ? 0 : 110)));
new ResizeObserver(() => scene.resize()).observe(stage);

let back = false;
const areas = ["full", "torso", "legs", "feet"] as const;
let area = 0;
document.querySelector("nav")!.addEventListener("click", (e) => {
  const act = (e.target as HTMLElement).dataset.act;
  if (act === "next") void show(index + 1, 1);
  if (act === "back") void show(index - 1, -1);
  if (act === "left") scene.rotateBy(-45);
  if (act === "right") scene.rotateBy(45);
  if (act === "around") {
    back = !back;
    scene.faceTo(back ? "back" : "front");
  }
  if (act === "focus") scene.focus(areas[(area = (area + 1) % areas.length)]!);
  if (act === "theme") {
    theme = theme === "dusk" ? "linen" : "dusk";
    document.documentElement.dataset.theme = theme;
    scene.setTheme(theme);
  }
});

const harness = { scene, show, setInset, ready, errors, names: DEMO.map((d) => d.name), first: show(index, 0) };
Object.assign(window, { harness });
declare global {
  interface Window { harness: typeof harness }
}
