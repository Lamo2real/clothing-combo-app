// Written by scripts/build-shoes.mjs; do not edit by hand. A compact shoe last: a few normalised curves
// from heel (0) to toe (1), measured from CC0 reference shoes. No reference geometry is copied.
// Sources, all released as CC0: MakeHuman system assets "shoes01" and "shoes03" (Data Collection AB,
// Joel Palmius, Jonas Hauquier), and "Boots_Ankle_Male" by MRT (MakeHuman asset pack "shoes01").
export const PLAN: readonly (readonly [number, number])[] = [
  [0.015, 0.383], [0.05, 0.511], [0.1, 0.685], [0.17, 0.804], [0.25, 0.85], [0.33, 0.861], [0.42, 0.881], [0.5, 0.925], [0.58, 0.975], [0.66, 1], [0.74, 0.971], [0.82, 0.884], [0.88, 0.755], [0.93, 0.611], [0.965, 0.469], [0.99, 0.353],
];
export const BEND: readonly (readonly [number, number])[] = [
  [0.015, 0], [0.05, 0.028], [0.1, 0.09], [0.17, 0.231], [0.25, 0.438], [0.33, 0.649], [0.42, 0.856], [0.5, 0.996], [0.58, 1], [0.66, 0.885], [0.74, 0.737], [0.82, 0.588], [0.88, 0.432], [0.93, 0.276], [0.965, 0.11], [0.99, 0],
];
export const VAMP: readonly (readonly [number, number])[] = [
  [0.015, 0.492], [0.05, 0.751], [0.1, 0.94], [0.17, 0.97], [0.25, 0.984], [0.33, 1], [0.42, 0.957], [0.5, 0.837], [0.58, 0.682], [0.66, 0.566], [0.74, 0.49], [0.82, 0.424], [0.88, 0.364], [0.93, 0.301], [0.965, 0.231], [0.99, 0.176],
];
export const TOPLINE: readonly (readonly [number, number])[] = [
  [0.015, 0.65], [0.05, 0.843], [0.1, 0.933], [0.17, 0.897], [0.25, 0.872], [0.33, 0.925], [0.42, 1], [0.5, 0.958], [0.58, 0.812], [0.66, 0.682], [0.74, 0.609], [0.82, 0.576], [0.88, 0.55], [0.93, 0.498], [0.965, 0.411], [0.99, 0.334],
];
export const NX: readonly (readonly [number, number])[] = [
  [0.015, 2.425], [0.05, 2.6], [0.1, 2.867], [0.17, 3], [0.25, 3.075], [0.33, 3.017], [0.42, 2.675], [0.5, 2.325], [0.58, 2.15], [0.66, 2.167], [0.74, 2.383], [0.82, 2.642], [0.88, 2.758], [0.93, 2.567], [0.965, 2.383], [0.99, 2.6],
];
export const NY: readonly (readonly [number, number])[] = [
  [0.015, 2.6], [0.05, 2.35], [0.1, 2.3], [0.17, 2.417], [0.25, 2.467], [0.33, 2.467], [0.42, 2.442], [0.5, 2.408], [0.58, 2.433], [0.66, 2.525], [0.74, 2.575], [0.82, 2.517], [0.88, 2.467], [0.93, 2.3], [0.965, 2.133], [0.99, 2.3],
];
/** Where the heel block ends, and how far the welt stands out on a 29 cm shoe, in metres. */
export const HEEL_BREAST = 0.29;
export const WELT = 0.0055;
