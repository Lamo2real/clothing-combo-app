// Turns a tagged garment into its texture and thumbnail on the phone (CONTRACTS.md 4.1, step 4). Loaded only when a
// garment is waiting for it; the baker itself (../bake) is behind the Baker interface.
import { offPalette } from "../engine/color";
import type { BakeInput, BakeResult, LandmarkGuess, Landmarks, TemplateId } from "../shared/scene";
import type { Garment } from "../shared/types";
import type { Api } from "./http";

export const SURE = 0.7;

export interface Baker {
  /** undefined: there is no 3D shape for this kind of garment. */
  templateFor(garment: Garment): TemplateId | undefined;
  guess(image: ImageBitmap, template: TemplateId, side: "front" | "back"): Promise<LandmarkGuess>;
  bake(input: BakeInput): Promise<BakeResult>;
  /** The garment's own colour, measured from its cut-out. */
  colour(image: ImageBitmap): Promise<string>;
  /** Decodes a garment's cut-out. */
  image(url: string): Promise<ImageBitmap>;
}

export type Points = { front?: Landmarks; back?: Landmarks };

/**
 * "check": the garment waits for the user, because the points are not certain enough, because it has a problem the user
 * has to see, or because the palette has nothing close to its colour (asked only until the item is finished). `chosen` are points the user has confirmed; without them the baker guesses from the photo. Points
 * saved on the garment are not reused by themselves: the photo may have been replaced since.
 */
export async function bakeGarment(api: Api, baker: Baker, garment: Garment, chosen?: Points): Promise<Garment | "check"> {
  const images = garment.images;
  const template = baker.templateFor(garment);
  if (!images?.front || !template || (!chosen && garment.problem)) return "check";
  if (!chosen && garment.status !== "ready" && !garment.edited?.includes("hex") && offPalette(garment.hex, garment.sub)) return "check";
  const used: Points = {};
  const bitmaps: ImageBitmap[] = [];
  try {
    const side = async (name: "front" | "back", url: string) => {
      const image = await baker.image(url);
      bitmaps.push(image);
      let landmarks = chosen?.[name];
      if (!landmarks) {
        const guess = await baker.guess(image, template, name);
        if (guess.confidence < SURE) return null;
        landmarks = guess.landmarks;
      }
      used[name] = landmarks;
      return { image, landmarks };
    };
    const front = await side("front", images.front);
    if (!front) return "check";
    const back = images.back ? await side("back", images.back) : undefined;
    if (back === null) return "check";
    const input: BakeInput = {
      template,
      sub: garment.sub,
      fit: garment.fit,
      pattern: garment.pattern === "solid" ? "plain" : "patterned",
      front,
      back,
    };
    const result = await baker.bake(input);
    const upload = await api.bake(garment.id);
    await Promise.all([api.postFile(upload.atlas, result.atlas), api.postFile(upload.thumb, result.thumb)]);
    return await api.baked(garment.id, { bakeId: upload.bakeId, landmarks: used, hex: result.hex });
  } finally {
    bitmaps.forEach((b) => b.close?.());
  }
}
