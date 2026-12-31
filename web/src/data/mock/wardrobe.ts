// The demo wardrobe for mock mode: colours from the style.md palette, drawn in code.
import type { Fit, Garment, Pattern, Slot, Texture } from "../../shared/types";
import { drawGarment, type Shape } from "./art";

const WHITE = "#F7F5F0", CREAM = "#EDE6D3", STONE = "#CBC3B3", MID_GREY = "#75787C", CHARCOAL = "#3A3D42", BLACK = "#161616";
const NAVY = "#1F2A44", MID_BLUE = "#46688F", LIGHT_BLUE = "#AFC6DE", INDIGO = "#2F4361";
const BEIGE = "#CDB99B", TAN = "#B39570", CAMEL = "#A98055", TOBACCO = "#7B5737", BROWN = "#62432F", DARK_BROWN = "#402C20";
const OLIVE = "#5B5B3C", FOREST = "#27422F", BURGUNDY = "#5F222C";

type Row = [string, Slot, string, string, number, number, Shape, Texture, Partial<{ pattern: Pattern; fit: Fit; setId: string }>?];

const ROWS: Row[] = [
  ["White T-shirt", "base", "t-shirt", WHITE, 1, 1, "tee", "smooth"],
  ["Navy T-shirt", "base", "t-shirt", NAVY, 1, 1, "tee", "smooth"],
  ["Cream knit polo", "base", "knit polo", CREAM, 3, 1, "polo", "knit"],
  ["Navy knit polo", "base", "knit polo", NAVY, 3, 1, "polo", "knit"],
  ["Brown long-sleeve polo", "base", "long-sleeve knit polo", BROWN, 3, 2, "knit", "knit"],
  ["Burgundy piqué polo", "base", "pique polo", BURGUNDY, 2, 1, "polo", "pique"],
  ["White oxford shirt", "base", "oxford shirt", WHITE, 3, 1, "shirt", "smooth"],
  ["Blue striped oxford", "base", "oxford shirt", LIGHT_BLUE, 3, 1, "shirt", "smooth", { pattern: "stripe" }],
  ["White dress shirt", "base", "dress shirt", WHITE, 4, 1, "shirt", "smooth"],
  ["Pale blue linen shirt", "base", "linen shirt", LIGHT_BLUE, 2, 0, "shirt", "linen"],
  ["Beige linen shirt", "base", "linen shirt", BEIGE, 2, 0, "shirt", "linen"],
  ["Brown check flannel shirt", "base", "flannel shirt", TOBACCO, 2, 2, "shirt", "flannel", { pattern: "check" }],
  ["Navy crew jumper", "mid", "fine knit sweater", NAVY, 3, 2, "knit", "knit"],
  ["Camel crew jumper", "mid", "fine knit sweater", CAMEL, 3, 2, "knit", "knit"],
  ["Forest green jumper", "mid", "fine knit sweater", FOREST, 3, 2, "knit", "knit"],
  ["Cream cable knit", "mid", "heavy knit sweater", CREAM, 2, 3, "knit", "heavy knit"],
  ["Grey cardigan", "mid", "cardigan", MID_GREY, 3, 2, "cardigan", "knit"],
  ["Charcoal waistcoat", "mid", "waistcoat", CHARCOAL, 4, 1, "waistcoat", "wool"],
  ["Olive overshirt", "mid", "overshirt", OLIVE, 2, 2, "shirt", "flannel"],
  ["Tobacco overshirt", "mid", "overshirt", TOBACCO, 2, 2, "shirt", "corduroy"],
  ["Navy unstructured blazer", "outer", "unstructured blazer", NAVY, 3, 2, "jacket", "hopsack"],
  ["Brown herringbone sport coat", "outer", "sport coat", BROWN, 3, 2, "jacket", "tweed", { pattern: "herringbone" }],
  ["Navy suit jacket", "outer", "suit jacket", NAVY, 4, 2, "jacket", "wool", { setId: "suit-navy" }],
  ["Charcoal suit jacket", "outer", "suit jacket", CHARCOAL, 4, 2, "jacket", "flannel", { setId: "suit-charcoal" }],
  ["Beige linen suit jacket", "outer", "linen suit jacket", BEIGE, 3, 1, "jacket", "linen", { setId: "suit-linen" }],
  ["Olive cotton suit jacket", "outer", "casual suit jacket", OLIVE, 3, 2, "jacket", "smooth", { setId: "suit-olive" }],
  ["Tan suede blouson", "outer", "blouson", TAN, 2, 2, "blouson", "suede"],
  ["Stone trench coat", "coat", "trench coat", STONE, 3, 2, "coat", "smooth"],
  ["Navy mac", "coat", "mac", NAVY, 3, 2, "coat", "smooth"],
  ["Camel overcoat", "coat", "wool overcoat", CAMEL, 4, 4, "coat", "heavy wool"],
  ["Charcoal overcoat", "coat", "wool overcoat", CHARCOAL, 4, 4, "coat", "heavy wool"],
  ["Wide indigo jeans", "bottom", "jeans", INDIGO, 2, 2, "trousers", "denim", { fit: "wide" }],
  ["Mid blue jeans", "bottom", "jeans", MID_BLUE, 2, 2, "trousers", "denim"],
  ["Beige chinos", "bottom", "chinos", BEIGE, 3, 2, "trousers", "smooth"],
  ["Navy wide chinos", "bottom", "chinos", NAVY, 3, 2, "trousers", "smooth", { fit: "wide" }],
  ["Olive chinos", "bottom", "chinos", OLIVE, 3, 2, "trousers", "smooth"],
  ["Grey flannel trousers", "bottom", "flannel trousers", MID_GREY, 4, 3, "trousers", "flannel"],
  ["Brown flannel trousers", "bottom", "flannel trousers", DARK_BROWN, 4, 3, "trousers", "flannel", { fit: "relaxed" }],
  ["Navy suit trousers", "bottom", "suit trousers", NAVY, 4, 2, "trousers", "wool", { setId: "suit-navy" }],
  ["Charcoal suit trousers", "bottom", "suit trousers", CHARCOAL, 4, 2, "trousers", "flannel", { setId: "suit-charcoal" }],
  ["Beige linen trousers", "bottom", "linen trousers", BEIGE, 3, 0, "trousers", "linen", { setId: "suit-linen" }],
  ["Olive cotton suit trousers", "bottom", "casual suit trousers", OLIVE, 3, 2, "trousers", "smooth", { setId: "suit-olive" }],
  ["Brown corduroys", "bottom", "corduroy trousers", BROWN, 2, 3, "trousers", "corduroy"],
  ["Stone tailored shorts", "bottom", "tailored shorts", STONE, 2, 0, "shorts", "smooth"],
  ["Black oxford shoes", "shoes", "oxford shoes", BLACK, 5, 2, "laceup", "leather"],
  ["Dark brown derbies", "shoes", "derby", DARK_BROWN, 4, 2, "laceup", "leather"],
  ["Brown leather loafers", "shoes", "leather loafers", DARK_BROWN, 3, 1, "loafer", "leather"],
  ["Black leather loafers", "shoes", "leather loafers", BLACK, 3, 1, "loafer", "leather"],
  ["Tobacco suede loafers", "shoes", "suede loafers", TOBACCO, 3, 1, "loafer", "suede"],
  ["Brown chelsea boots", "shoes", "chelsea boots", DARK_BROWN, 3, 3, "boot", "leather"],
  ["Tan suede chukkas", "shoes", "suede chukka", TAN, 2, 2, "boot", "suede"],
  ["White leather sneakers", "shoes", "minimal leather sneakers", WHITE, 2, 1, "sneaker", "leather"],
  ["Brown leather belt", "belt", "leather belt", DARK_BROWN, 3, 0, "belt", "leather"],
  ["Black leather belt", "belt", "leather belt", BLACK, 3, 0, "belt", "leather"],
  ["Tobacco suede belt", "belt", "suede belt", TOBACCO, 2, 0, "belt", "suede"],
  ["Dress watch", "watch", "dress watch", DARK_BROWN, 4, 0, "watch", "leather"],
  ["Sports watch", "watch", "sports watch", CHARCOAL, 2, 0, "watch", "smooth"],
  ["Navy knit tie", "accessory", "knit tie", NAVY, 3, 0, "tie", "knit"],
  ["Burgundy dotted tie", "accessory", "tie", BURGUNDY, 4, 0, "tie", "silk", { pattern: "dot" }],
  ["Camel scarf", "accessory", "scarf", CAMEL, 3, 2, "scarf", "wool"],
  ["Navy socks", "socks", "socks", NAVY, 3, 0, "socks", "smooth"],
  ["Cream socks", "socks", "socks", CREAM, 3, 0, "socks", "smooth"],
  ["Brown socks", "socks", "socks", BROWN, 3, 0, "socks", "smooth"],
];

export function demoWardrobe(now = Date.now()): Garment[] {
  return ROWS.map(([name, slot, sub, hex, formality, warmth, shape, texture, extra], i) => {
    const pattern = extra?.pattern ?? "solid";
    const picture = drawGarment(shape, hex, pattern);
    const at = new Date(now - i * 3600_000).toISOString();
    return {
      id: `demo-${String(i + 1).padStart(2, "0")}`,
      name, slot, sub, hex, formality, warmth, texture, pattern,
      fit: extra?.fit ?? "straight",
      setId: extra?.setId,
      status: "ready",
      unavailable: false,
      favourite: i === 2 || i === 20,
      createdAt: at,
      updatedAt: at,
      version: 1,
      images: { front: picture, thumb: picture },
    };
  });
}
