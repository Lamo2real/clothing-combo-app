import type { StyleId } from "../../shared/api";

export const STYLES: readonly { id: StyleId; name: string; text: string; colours: readonly string[] }[] = [
  {
    id: "old-money", name: "Old money", text: "Navy, brown and cream. Knit polos, straight trousers, loafers.",
    colours: ["#1f2a44", "#62432f", "#ede6d3", "#cdb99b"],
  },
  {
    id: "smart-casual", name: "Smart casual", text: "Shirts, chinos and clean sneakers. Neat without trying.",
    colours: ["#46688f", "#cdb99b", "#f7f5f0", "#75787c"],
  },
  {
    id: "relaxed-tailoring", name: "Relaxed tailoring", text: "Soft jackets and easy trousers, worn without a tie.",
    colours: ["#3a3d42", "#b39570", "#5b5b3c", "#ede6d3"],
  },
];
