// A short, true account of why an outfit works, built from its pieces and score parts.
import type { Occasion } from "../shared/types";
import type { Feature, Look } from "./look";
import type { Parts } from "./score";
import { topPiece } from "./score";
import { RAIN_COATS } from "./taxonomy";

const FOR: Record<Occasion, string> = {
  everyday: "an everyday look", work: "work", dinner: "dinner", event: "an event", travel: "travelling",
};

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const a = (words: string) => `${/^[aeiou]/.test(words) ? "an" : "a"} ${words}`;

const SHOES: Record<string, string> = {
  "oxford shoes": "oxfords", derby: "derbies", "leather loafers": "loafers", "suede loafers": "loafers",
  "chelsea boots": "Chelsea boots", "suede chukka": "chukkas", "minimal leather sneakers": "sneakers",
  "running shoes": "running shoes",
};

const suited = (l: Look) => !!l.outer?.needsSet && l.outer.setId === l.bottom!.setId;

function lead(l: Look): string {
  const bottom = l.bottom!;
  const jacket = l.outer;
  if (jacket && suited(l)) {
    const kind = jacket.sub.replace(" jacket", "");
    const suit = `${colourOf(jacket)} ${kind}`;
    return l.coat ? `${capital(colourOf(l.coat))} ${l.coat.sub} over ${a(suit)}` : capital(a(suit));
  }
  const top = topPiece(l)!;
  const name = colourOf(top);
  if (top.palette !== bottom.palette) return `${capital(name)} and ${colourOf(bottom)}`;
  // "Navy on navy" only when nothing between the two is another colour.
  const tonal = [l.base, l.mid, l.outer, l.coat].every((f) => !f || f.palette === bottom.palette);
  return tonal ? `${capital(name)} on ${colourOf(bottom)}` : `${capital(name)} ${top.sub} and ${bottom.sub}`;
}

/** "Indigo denim" is the palette's name for a colour; only jeans and other denim are called that. */
const colourOf = (f: Feature) =>
  f.palette.name === "indigo denim" && f.texture !== "denim" && f.sub !== "jeans" ? "indigo" : f.palette.name;
const shoesOf = (shoes: Feature) => SHOES[shoes.sub] ?? "shoes";

/** What the outfit does for the weather, when that is plainly true of it. `name` is how the sentence opens. */
function weatherRemark(l: Look, parts: Parts): string | null {
  const { tempC, rain } = l.c;
  const { base, mid, outer, coat } = l;
  const shoes = l.shoes!;
  if (rain) {
    // Under a suit a coat is named in the opening, and so is one that is the top piece: neither is named again.
    if (coat && RAIN_COATS.has(coat.sub)) return "the whole outfit is ready for the rain";
    return shoes.texture === "leather" && !shoes.sneaker && !shoes.suede
      ? `the ${colourOf(shoes)} leather ${shoesOf(shoes)} are right for the rain`
      : null;
  }
  // texture 1 means the warmth fits the weather and no fabric is out of season.
  if (parts.texture !== 1) return null;
  if (tempC >= 22) {
    const light = !mid && !outer && !coat && l.bottom!.warmth <= 2 && shoes.warmth <= 2;
    return light ? "everything is cool to wear on a warm day" : null;
  }
  return tempC < 12 && [base, mid, outer, coat].filter(Boolean).length >= 2 ? "the layers are right for a cold day" : null;
}

/**
 * The outfit's name, a comma, then a whole sentence: the screen shows the two apart. The name covers the top and the
 * trousers (or the suit, and a coat over it), so no remark names those again. `pick` (any integer, stable per
 * outfit) varies which of the true remarks is used.
 */
export function reasonFor(l: Look, parts: Parts, occasion: Occasion, pick: number): string {
  const shoes = l.shoes!;
  const remarks: string[] = [];
  const weather = weatherRemark(l, parts);
  if (weather) remarks.push(weather);
  if (l.belt && !shoes.sneaker && l.belt.palette === shoes.palette) {
    remarks.push(`the belt and ${shoesOf(shoes)} are both ${colourOf(shoes)}`);
  }
  if (Math.abs(l.formality - l.c.target) <= 0.5) remarks.push(`the outfit is right for ${FOR[occasion]}`);
  if (parts.harmony === 1) remarks.push(`the ${colourOf(shoes)} ${shoesOf(shoes)} sit easily with the other colours`);
  remarks.push(`the ${colourOf(shoes)} ${shoesOf(shoes)} finish the outfit`);
  return `${lead(l)}, ${remarks[pick % remarks.length]}.`;
}
