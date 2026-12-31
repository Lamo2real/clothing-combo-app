// The one place that knows the baker's and the templates' modules (CONTRACTS.md section 7). Both are loaded on
// demand. A baker that is missing or does not load is an error with plain words, never a silent nothing: garments
// then wait under "Check these", and the screens say why.
import type { BakeInput, BakeResult, LandmarkGuess, TemplateId } from "../shared/scene";
import type { Baker } from "./bake";
import { NO_BAKER } from "./util";

export interface BakeModule {
  guessLandmarks?(template: TemplateId, side: "front" | "back", image: ImageBitmap): LandmarkGuess | Promise<LandmarkGuess>;
  bakeGarment?(input: BakeInput): Promise<BakeResult>;
  dominantColour?(image: ImageBitmap): string | Promise<string>;
}

// A glob, so the app builds with or without the folder.
const modules = import.meta.glob<BakeModule>("../bake/index.ts");

export async function loadBaker(load = modules["../bake/index.ts"]): Promise<Baker> {
  try {
    if (!load) throw new Error("src/bake/index.ts is not part of this build");
    const [bake, { templateFor }] = await Promise.all([load(), import("../scene/templates/styles")]);
    const { guessLandmarks, bakeGarment, dominantColour } = bake;
    if (!guessLandmarks || !bakeGarment || !dominantColour) {
      throw new Error("src/bake/index.ts does not export guessLandmarks, bakeGarment and dominantColour");
    }
    return {
      templateFor: (garment) => templateFor(garment.sub),
      guess: async (image, template, side) => guessLandmarks(template, side, image),
      bake: bakeGarment,
      colour: async (image) => dominantColour(image),
      async image(url) {
        const res = await fetch(url);
        if (!res.ok) throw new Error("image missing");
        const blob = await res.blob();
        try {
          return await createImageBitmap(blob);
        } catch (e) {
          // A drawn (SVG) picture, as in the demo, only decodes through an image element.
          if (!blob.type.startsWith("image/svg")) throw e;
          const img = new Image();
          img.src = url;
          await img.decode();
          return createImageBitmap(img);
        }
      },
    };
  } catch (e) {
    console.error("The baker could not be loaded.", e);
    throw new Error(NO_BAKER, { cause: e });
  }
}
