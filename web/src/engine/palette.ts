// The 24 palette colours of style.md section 3, with their roles, families and pairing lists.

export type Role = "neutral" | "core" | "accent";
export const FAMILIES = ["white", "grey", "black", "blue", "earth", "green", "wine", "rust", "pink"] as const;
export type Family = (typeof FAMILIES)[number];

export interface PaletteEntry {
  name: string;
  hex: string;
  role: Role;
  family: Family;
  /** "*" pairs with everything that is not a different-family accent. */
  pairs: "*" | readonly string[];
}

const entry = (name: string, hex: string, role: Role, family: Family, pairs: string): PaletteEntry =>
  ({ name, hex, role, family, pairs: pairs === "*" ? "*" : pairs.split(", ") });

export const PALETTE: readonly PaletteEntry[] = [
  entry("white", "#F7F5F0", "neutral", "white", "*"),
  entry("cream", "#EDE6D3", "neutral", "white", "*"),
  entry("stone", "#CBC3B3", "neutral", "earth", "*"),
  entry("light grey", "#B9BBBE", "neutral", "grey", "*"),
  entry("mid grey", "#75787C", "neutral", "grey", "*"),
  entry("charcoal", "#3A3D42", "neutral", "grey", "*"),
  entry("black", "#161616", "neutral", "black", "white, cream, light grey, mid grey, charcoal, stone, camel"),
  entry("navy", "#1F2A44", "neutral", "blue", "*"),
  entry("midnight navy", "#171D2E", "neutral", "blue", "*"),
  entry("mid blue", "#46688F", "core", "blue", "white, cream, stone, light grey, mid grey, charcoal, navy, midnight navy, beige, tan, camel, tobacco, brown, dark brown, olive"),
  entry("light blue", "#AFC6DE", "core", "blue", "white, cream, stone, beige, tan, camel, tobacco, brown, dark brown, light grey, mid grey, charcoal, navy, midnight navy, mid blue, indigo denim, olive, forest green, burgundy"),
  entry("indigo denim", "#2F4361", "core", "blue", "white, cream, stone, beige, tan, camel, tobacco, brown, dark brown, light grey, mid grey, light blue, olive, burgundy, rust, forest green, dusty pink, sage"),
  entry("beige", "#CDB99B", "core", "earth", "white, cream, navy, midnight navy, mid blue, light blue, indigo denim, brown, dark brown, tobacco, olive, forest green, burgundy, charcoal"),
  entry("tan", "#B39570", "core", "earth", "white, cream, navy, midnight navy, mid blue, light blue, indigo denim, dark brown, brown, charcoal, olive, forest green"),
  entry("camel", "#A98055", "core", "earth", "white, cream, navy, midnight navy, mid blue, light blue, indigo denim, charcoal, mid grey, light grey, dark brown, black, forest green, burgundy"),
  entry("tobacco", "#7B5737", "core", "earth", "white, cream, stone, beige, navy, midnight navy, light blue, mid blue, indigo denim, dark brown, light grey, olive"),
  entry("brown", "#62432F", "core", "earth", "white, cream, stone, beige, tan, navy, mid blue, light blue, indigo denim, light grey, mid grey, olive, sage, dusty pink"),
  entry("dark brown", "#402C20", "core", "earth", "white, cream, stone, beige, tan, camel, tobacco, navy, mid blue, light blue, indigo denim, light grey, mid grey, olive, sage"),
  entry("olive", "#5B5B3C", "accent", "green", "white, cream, stone, beige, tan, navy, midnight navy, brown, dark brown, tobacco, light blue, indigo denim, charcoal"),
  entry("sage", "#929C85", "accent", "green", "white, cream, stone, navy, brown, dark brown, indigo denim, charcoal"),
  entry("forest green", "#27422F", "accent", "green", "white, cream, stone, beige, tan, camel, light grey, mid grey, charcoal, brown, dark brown, light blue, indigo denim"),
  entry("burgundy", "#5F222C", "accent", "wine", "white, cream, stone, navy, midnight navy, light blue, indigo denim, light grey, mid grey, charcoal, beige, camel"),
  entry("rust", "#9A5030", "accent", "rust", "white, cream, stone, navy, midnight navy, indigo denim, dark brown, charcoal"),
  entry("dusty pink", "#CBA6A0", "accent", "pink", "white, cream, navy, mid grey, light grey, charcoal, brown, indigo denim, light blue"),
];

/** The brown family for belt and shoe matching (H9). */
export const BROWNS: ReadonlySet<string> = new Set(["brown", "dark brown", "tobacco", "tan", "camel"]);

/** True when either colour lists the other. Black is the exception: only its own list counts. */
export function compatible(a: PaletteEntry, b: PaletteEntry): boolean {
  if (a.role === "accent" && b.role === "accent" && a.family !== b.family) return false;
  if (a.name === "black") return b.name === "black" || a.pairs.includes(b.name);
  if (b.name === "black") return b.pairs.includes(a.name);
  return a.pairs === "*" || b.pairs === "*" || a.pairs.includes(b.name) || b.pairs.includes(a.name);
}
