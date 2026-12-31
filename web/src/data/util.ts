export const isMock = import.meta.env.MODE === "mock";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A ULID: 10 characters of time, then 16 random ones. Sorts by creation time. */
export function ulid(now = Date.now()): string {
  let time = "";
  for (let i = 0, t = now; i < 10; i++, t = Math.floor(t / 32)) time = ALPHABET.charAt(t % 32) + time;
  const random = crypto.getRandomValues(new Uint8Array(16));
  return time + Array.from(random, (b) => ALPHABET.charAt(b % 32)).join("");
}

/** The local calendar day, YYYY-MM-DD. */
export function localDay(at = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** Exponential backoff with jitter: about 1 s, 2 s, 4 s and so on, never more than a minute. */
export function backoff(attempt: number, random = Math.random()): number {
  return Math.min(60_000, 1000 * 2 ** Math.max(0, attempt - 1)) * (0.5 + random / 2);
}

export function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** Web storage that never throws (private mode, blocked storage). */
export const prefs = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(`wardrobe.${key}`);
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null): void {
    try {
      if (value === null) localStorage.removeItem(`wardrobe.${key}`);
      else localStorage.setItem(`wardrobe.${key}`, value);
    } catch {
      // Nothing to do: the preference is only a convenience.
    }
  },
};

/** How long the server waits for a photo and its processing before the item offers a way out. */
export const STUCK_MS = 15 * 60_000;

export const NO_BAKER = "The 3D picture cannot be done on this device yet.";
