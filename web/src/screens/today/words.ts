// The words and orders this screen uses.
import { nearestPalette } from "../../engine/color";
import type { Garment, Occasion, Slot } from "../../shared/types";
import { toastError } from "../../ui/toast";

export const OCCASIONS: Record<Occasion, string> = {
  everyday: "Everyday", work: "Work", dinner: "Dinner", event: "Event", travel: "Travel",
};

export const WEATHERS = [
  { label: "Hot", tempC: 27 },
  { label: "Warm", tempC: 21 },
  { label: "Mild", tempC: 15 },
  { label: "Cool", tempC: 9 },
  { label: "Cold", tempC: 3 },
  { label: "Freezing", tempC: -4 },
];

/** Top to bottom, the way an outfit is read. */
export const ORDER: Slot[] = ["coat", "outer", "mid", "base", "bottom", "shoes", "belt", "watch", "accessory", "socks"];

export const SLOT_NAMES: Record<Slot, string> = {
  coat: "Coat", outer: "Jacket", mid: "Layer", base: "Top", bottom: "Trousers", shoes: "Shoes",
  belt: "Belt", watch: "Watch", accessory: "Accessory", socks: "Socks",
};

const cap = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * The engine writes "Navy and beige, the ... are right for the rain.". Only a remark that can be checked against the
 * clothes or the weather is worth a line on screen, as a short fragment; the rest is left out.
 */
export function factOf(reason: string): string {
  const why = reason.slice(reason.indexOf(", ") + 2);
  if (why.includes("ready for the rain")) return "Ready for the rain";
  if (why.includes("right for the rain")) return "Leather for the rain";
  if (why.includes("warm day")) return "Cool for a warm day";
  if (why.includes("cold day")) return "Layered for the cold";
  const [, shoes, colour] = /^the belt and (.+) are both (.+)\.$/.exec(why) ?? [];
  return colour ? `${cap(colour)} belt and ${shoes}` : "";
}

/** A garment's colour in one word where one will do. */
const shortColour = (g: Garment) => {
  const name = nearestPalette(g.hex, g.sub).entry.name;
  if (name === "indigo denim") return g.sub === "jeans" ? "blue" : "indigo";
  return name.replace(/^(mid|light|dark|midnight|forest) /, "");
};

/** The kind of garment in one word; the type's last word unless that says too little. */
const KINDS: Record<string, string> = {
  "t-shirt": "T-shirt", "fine knit sweater": "knit", "heavy knit sweater": "knit", "unstructured blazer": "blazer",
  "sport coat": "jacket", "trench coat": "trench", "wool overcoat": "overcoat", "corduroy trousers": "corduroys",
  "tailored shorts": "shorts",
};
const kindOf = (sub: string) => KINDS[sub] ?? sub.split(" ").at(-1)!;

/** An outfit by what is seen first, the outermost top and the trousers: "Cream knit, blue jeans". */
export function outfitName(pieces: Garment[]): string {
  const top = (["coat", "outer", "mid", "base"] as Slot[]).flatMap((slot) => pieces.find((g) => g.slot === slot) ?? [])[0];
  const bottom = pieces.find((g) => g.slot === "bottom");
  if (top?.setId && top.setId === bottom?.setId) return `${cap(shortColour(top))} suit`;
  const words = [top, bottom].flatMap((g) => (g ? `${shortColour(g)} ${kindOf(g.sub)}` : []));
  return words.length ? cap(words.join(", ")) : "Today's outfit";
}

/** The one line under a garment's name: "T-shirt, white, straight". Fit is left out where it means nothing. */
export function metaOf(g: Garment): string {
  const kind = g.sub === "t-shirt" ? "T-shirt" : cap(g.sub);
  const fitted = ["base", "mid", "outer", "coat", "bottom"].includes(g.slot);
  return [kind, nearestPalette(g.hex, g.sub).entry.name, ...(fitted ? [g.fit] : [])].join(", ");
}

/** For the shared button feedback: false, and a plain reason, when the work could not be done. */
export const attempt = (work: Promise<unknown>, problem: string): Promise<boolean> =>
  // False without a word of its own: the store has already said that it could not be written down.
  work.then((stored) => stored !== false, () => {
    toastError(problem);
    return false;
  });

export const dateLine = (day: string) =>
  new Date(`${day}T12:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
