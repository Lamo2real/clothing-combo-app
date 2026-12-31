// Flat drawings of garments, so the demo wardrobe needs no photos and no downloaded images.
import type { Pattern } from "../../shared/types";

export type Shape =
  | "tee" | "polo" | "shirt" | "knit" | "cardigan" | "waistcoat" | "jacket" | "blouson" | "coat"
  | "trousers" | "shorts" | "loafer" | "laceup" | "boot" | "sneaker" | "belt" | "watch" | "tie" | "scarf" | "socks";

const LONG = "M72 34 100 42 128 34 156 48 178 168 156 174 142 100 142 208H58V100L44 174 22 168 44 48Z";

const BODY: Record<Shape, string> = {
  tee: "M72 40 100 48 128 40 168 62 156 98 140 90 140 206H60V90L44 98 32 62Z",
  polo: "M72 40 100 46 128 40 168 62 156 98 140 90 140 206H60V90L44 98 32 62Z",
  shirt: LONG,
  knit: LONG,
  cardigan: LONG,
  waistcoat: "M68 44 82 40 100 110 118 40 132 44 142 88 140 196 112 206 100 196 88 206 60 196 58 88Z",
  jacket: LONG,
  blouson: "M72 36 100 46 128 36 156 50 178 170 156 175 142 104 142 192H58V104L44 175 22 170 44 50Z",
  coat: "M72 24 100 32 128 24 156 40 176 182 156 188 142 92 146 232H54L58 92 44 188 24 182 44 40Z",
  trousers: "M62 24H138L150 228H114L100 90 86 228H50Z",
  shorts: "M60 70H140L152 170H110L100 118 90 170H48Z",
  loafer: "M26 142C50 138 66 120 90 122L118 146C146 150 176 154 176 170V176H26Z",
  laceup: "M26 140C46 136 62 112 88 116L116 144C148 148 176 154 176 170V176H26Z",
  boot: "M44 76H92L104 130C130 144 176 146 176 168V176H44Z",
  sneaker: "M24 138C46 140 66 116 90 120L120 144C150 148 178 154 178 168L172 180H28Z",
  belt: "M22 116H178V140H22Z",
  watch: "M84 36H116L112 92A36 36 0 0 1 112 158L116 214H84L88 158A36 36 0 0 1 88 92Z",
  tie: "M88 28H112L106 50 120 190 100 220 80 190 94 50Z",
  scarf: "M66 30H104L112 218H74ZM108 30 140 40 134 182 112 176Z",
  socks: "M76 40H122V134L96 196C86 214 56 204 62 180L76 144Z",
};

/** Seams, collars, buttons: drawn over the cloth. */
const DETAIL: Partial<Record<Shape, string>> = {
  tee: "M80 43Q100 62 120 43",
  polo: "M72 40 88 64 100 46 112 64 128 40M100 46V104",
  shirt: "M72 34 88 58 100 42 112 58 128 34M100 42V208M58 196H142",
  knit: "M80 37Q100 58 120 37M58 196H142M46 163 25 157M154 163 175 157",
  cardigan: "M76 36 100 112 124 36M100 112V208M58 196H142",
  waistcoat: "M100 110V196M70 150H86M114 150H130",
  jacket: "M72 34 84 86 100 130 116 86 128 34M100 130V208M66 160H86M114 160H134",
  blouson: "M72 36 82 58 100 46 118 58 128 36M100 46V192M58 176H142",
  coat: "M72 24 80 82 100 124 120 82 128 24M100 124V232M66 164H84M116 164H134",
  trousers: "M62 38H138M100 38V90",
  shorts: "M60 84H140M100 84V118",
  loafer: "M74 124 100 150M26 168H176",
  laceup: "M80 118 108 144M88 120 78 134M98 130 88 144M26 168H176",
  boot: "M52 90H94M74 92 78 140 96 132M44 168H176",
  sneaker: "M80 122 110 146M86 124 76 138M96 132 86 146M28 168H176",
  belt: "M40 108H68V148H40ZM54 128H78",
  watch: "M100 125V104M100 125 114 132M82 125a18 18 0 1 0 36 0a18 18 0 1 0-36 0",
  tie: "M90 46H110",
  scarf: "M76 204H110M76 218V228M88 218V228M100 218V228",
  socks: "M76 54H122M76 144 96 196",
};

const DOTS: Partial<Record<Shape, number[][]>> = {
  shirt: [[105, 80], [105, 112], [105, 144], [105, 176]],
  cardigan: [[105, 132], [105, 158], [105, 184]],
  waistcoat: [[105, 126], [105, 148], [105, 170]],
  jacket: [[106, 142], [106, 166]],
  coat: [[108, 140], [108, 170], [92, 140], [92, 170]],
  polo: [[105, 64], [105, 86]],
};

function mix(hex: string, towards: number, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const channel = (shift: number) => Math.round(((n >> shift) & 255) * (1 - amount) + towards * amount);
  return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, "0")}`;
}

function cloth(pattern: Pattern, ink: string): string {
  const line = `fill="none" stroke="${ink}" stroke-width="2" opacity=".55"`;
  const tile = (w: number, h: number, body: string) =>
    `<pattern id="p" width="${w}" height="${h}" patternUnits="userSpaceOnUse">${body}</pattern>`;
  if (pattern === "stripe") return tile(10, 10, `<path d="M5 0V10" ${line}/>`);
  if (pattern === "check") return tile(22, 22, `<path d="M11 0V22M0 11H22" ${line}/>`);
  if (pattern === "herringbone") return tile(12, 8, `<path d="M0 6 6 2 12 6" ${line}/>`);
  if (pattern === "dot") return tile(14, 14, `<circle cx="7" cy="7" r="1.8" fill="${ink}" opacity=".7"/>`);
  return "";
}

export function drawGarment(shape: Shape, hex: string, pattern: Pattern): string {
  const value = parseInt(hex.slice(1), 16);
  const light = ((value >> 16) & 255) * 0.3 + ((value >> 8) & 255) * 0.59 + (value & 255) * 0.11 > 128;
  // Seams have to show on white and on navy alike.
  const ink = mix(hex, light ? 0 : 255, light ? 0.35 : 0.3);
  const weave = cloth(pattern, ink);
  const body = BODY[shape];
  const dots = (DOTS[shape] ?? []).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="${ink}"/>`).join("");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 250" width="400" height="500">${weave ? `<defs>${weave}</defs>` : ""}` +
    `<path d="${body}" fill="${hex}" stroke="${mix(hex, 0, 0.3)}" stroke-width="2" stroke-linejoin="round"/>` +
    (weave ? `<path d="${body}" fill="url(#p)"/>` : "") +
    `<path d="${DETAIL[shape] ?? ""}" fill="none" stroke="${ink}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>${dots}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
