// The words and orders this screen uses.
import type { Occasion, Slot } from "../../shared/types";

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

/** The engine's sentence reads "Navy and beige, with ...": the first part names the outfit, the rest says why. */
export function nameAndWhy(reason: string): { name: string; why: string } {
  const at = reason.indexOf(", ");
  if (at < 0) return { name: reason.replace(/\.$/, "") || "Today's outfit", why: "" };
  const rest = reason.slice(at + 2);
  return { name: reason.slice(0, at), why: rest.charAt(0).toUpperCase() + rest.slice(1) };
}

export const dateLine = (day: string) =>
  new Date(`${day}T12:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
