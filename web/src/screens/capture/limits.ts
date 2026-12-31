// How much room is left, counting what is on its way. The server has the last word.
import type { Me } from "../../shared/api";
import type { UploadView } from "../../data/store";
import type { Garment } from "../../shared/types";

export interface Room { items: number; photos: number }

export function room(me: Me, garments: readonly Garment[], uploads: readonly UploadView[], held = 0): Room {
  const known = new Set(garments.map((g) => g.id));
  const coming = held + uploads.filter((u) => (u.state === "waiting" || u.state === "uploading" || u.state === "sent") && !known.has(u.id)).length;
  return {
    items: Math.max(0, me.limits.garments - Math.max(me.usage.garments, garments.length) - coming),
    photos: Math.max(0, me.limits.photosPerDay - me.usage.photosToday - coming),
  };
}

const n = (value: number) => value.toLocaleString("en-GB");

/** Why nothing more can be added, or nothing. */
export function fullMessage(me: Me, left: Room): string | undefined {
  if (!left.items) return `Your wardrobe is full (${n(me.limits.garments)} items). Delete one to add another.`;
  if (!left.photos) return `You can add ${n(me.limits.photosPerDay)} photos a day. Try again tomorrow.`;
}

/** How many of the waiting items fit, from the front, and why not the rest. */
export function fitting(me: Me, left: Room, photos: readonly number[]): { count: number; message?: string } {
  let used = 0;
  let count = 0;
  while (count < photos.length && count < left.items && used + photos[count]! <= left.photos) used += photos[count++]!;
  if (count === photos.length) return { count };
  const message = count === left.items
    ? `Your wardrobe holds ${n(me.limits.garments)} items and has room for ${n(left.items)} more.`
    : `You can add ${n(me.limits.photosPerDay)} photos a day, and ${n(left.photos)} more today. The rest stay here for tomorrow.`;
  return { count, message };
}
