import type { Person } from "../../shared/api";

/** Active says nothing: it is what everyone is. */
export const STATUS: Record<Person["status"], string | undefined> = {
  active: undefined, paused: "Paused", invited: "Invited", unconfirmed: "Email not confirmed", deleting: "Being deleted",
};

const DAY_MS = 86400_000;
const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The server keeps UTC days, so they are compared as UTC days. */
export function lastUsed({ seenOn }: Pick<Person, "seenOn">, now = Date.now()): string {
  if (!seenOn) return "Not used yet";
  const ago = Math.round((Date.parse(new Date(now).toISOString().slice(0, 10)) - Date.parse(seenOn)) / DAY_MS);
  return ago <= 0 ? "Used today" : ago === 1 ? "Used yesterday" : `Used ${date.format(Date.parse(seenOn))}`;
}

export const joined = ({ joinedAt, status }: Pick<Person, "joinedAt" | "status">): string =>
  `${status === "invited" ? "Invited" : "Joined"} ${date.format(Date.parse(joinedAt))}`;
