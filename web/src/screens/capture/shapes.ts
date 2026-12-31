// Plain names and starting places for the points the baker matches between a photo and a garment's shape.
import type { PhotoSide } from "../../shared/api";
import type { Landmarks, TemplateId } from "../../shared/scene";
import type { Garment } from "../../shared/types";

const PARTS: Record<string, string> = {
  collar: "Collar", neck: "neck", shoulder: "shoulder", armpit: "armpit", hem: "hem", cuff: "cuff", waist: "waist",
  hip: "hip", knee: "knee", dial: "dial", crotch: "Crotch", heel: "Heel", top: "Top", toe: "Toe", sole: "Sole",
  left: "Left end", right: "Right end", bottom: "Bottom", buckle: "Buckle", tail: "Tail", knot: "Knot", tip: "Tip",
};

/** "cuffLeftOuter" reads "Left cuff, outer edge". Left is the wearer's left. */
export function pointLabel(name: string): string {
  const [part = name, ...rest] = name.split(/(?=[A-Z])/);
  const side = rest.find((w) => w === "Left" || w === "Right");
  const where = rest.filter((w) => w !== side).map((w) => w.toLowerCase());
  const word = PARTS[part] ?? part;
  const head = side ? `${side} ${word.toLowerCase()}` : word.charAt(0).toUpperCase() + word.slice(1);
  if (!where.length) return head;
  return `${head}, ${where.join(" ")}${where[0] === "outer" || where[0] === "inner" ? " edge" : ""}`;
}

export interface Shape { points: Landmarks; outline: string[] }

/** The flat pattern of the garment's shape, or nothing for a kind that has none. Loaded when first needed. */
export async function shapeFor(garment: Pick<Garment, "sub" | "fit">): Promise<{ template: TemplateId; sides: Partial<Record<PhotoSide, Shape>> } | undefined> {
  const [{ templateFor }, { flatPattern }] = await Promise.all([
    import("../../scene/templates/styles"),
    import("../../scene/templates/pattern"),
  ]);
  const template = templateFor(garment.sub);
  if (!template) return;
  const { panels } = flatPattern(template, garment.fit, { sub: garment.sub });
  return { template, sides: Object.fromEntries(panels.map((p) => [p.side, { points: p.landmarks, outline: p.outline }])) };
}
