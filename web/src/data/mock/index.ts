// Mock mode (npm run dev:mock): the whole server, in the browser. Its "database" lives apart from the app's own, so
// signing out empties the app and signing in brings everything back, as with the real thing.
import type { Me, NewGarment, OutfitMarks, Person, PresignedPost } from "../../shared/api";
import type { Garment, WearEvent } from "../../shared/types";
import type { Auth } from "../auth";
import { idbDb, type Db } from "../db";
import { Failure, type Api } from "../http";
import { applyMark, applyWear } from "../outbox";
import type { Backend } from "../store";
import { demoWardrobe } from "./wardrobe";

interface Server {
  seq: number;
  /** Change number of each garment, for delta sync. */
  changed: Record<string, number>;
  garments: Record<string, Garment>;
  deleted: Record<string, number>;
  /** Uploads still to arrive and when processing finishes. */
  jobs: Record<string, { waiting: string[]; readyAt?: number }>;
  me: Me;
  marks: OutfitMarks;
  wear: WearEvent[];
  people?: Person[];
}

const daysAgo = (days: number) => new Date(Date.now() - days * 86400_000).toISOString();
const person = (name: string, joined: number, seen: number | null, rest: Partial<Person> = {}): Person => ({
  id: name, email: `${name}@example.com`, status: "active", admin: false, joinedAt: daysAgo(joined),
  seenOn: seen === null ? null : daysAgo(seen).slice(0, 10), ...rest,
});
const demoPeople = () => [
  person("owner", 90, 0, { id: "demo", admin: true }),
  person("jonas.lindqvist", 41, 1),
  person("marcus.oyelaran.the.third", 30, 12, { status: "paused" }),
  person("samir", 3, null, { status: "invited" }),
];

const PROCESSING_MS = 2500;
const SIGNED_OUT = "mock.signedOut";

function fresh(): Server {
  const garments = demoWardrobe();
  // Two that need attention, so those states can be seen.
  Object.assign(garments[14]!, { status: "review", problem: "Check the points on this one." });
  Object.assign(garments[17]!, { status: "failed", problem: "No clothing was found. Try again on a plain floor.", images: undefined });
  return {
    seq: 1,
    changed: Object.fromEntries(garments.map((g) => [g.id, 1])),
    garments: Object.fromEntries(garments.map((g) => [g.id, g])),
    deleted: {},
    jobs: {},
    me: {
      userId: "demo", admin: true, style: "old-money", onboarded: true,
      settings: { theme: "auto", sounds: true, haptics: true, occasion: "everyday", place: null },
      usage: { garments: garments.length, photosToday: 0 },
      limits: { garments: 1500, photosPerDay: 800 },
    },
    marks: { liked: [], disliked: [], saved: [] },
    wear: [],
  };
}

const post = (id: string, name: string): PresignedPost => ({
  url: `mock:${id}/${name}`, fields: {}, expiresAt: new Date(Date.now() + 600_000).toISOString(),
});

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function mockBackend(db: Db = idbDb("wardrobe-mock"), delay = 120): Backend {
  let loaded: Promise<Server> | null = null;
  const load = () => (loaded ??= db.get<Server>("kv", "server").then((s) => s ?? fresh()));

  async function server<T>(work: (s: Server) => T): Promise<T> {
    await new Promise((r) => setTimeout(r, delay));
    const s = await load();
    const result = work(s);
    await db.put("kv", "server", s);
    return structuredClone(result);
  }

  function touch(s: Server, g: Garment): Garment {
    g.version++;
    g.updatedAt = new Date().toISOString();
    s.changed[g.id] = ++s.seq;
    return g;
  }
  const find = (s: Server, id: string) => {
    const g = s.garments[id];
    if (!g) throw new Failure(404, "not_found", "That item is gone.");
    return g;
  };

  /** Finishes processing that has had its time. */
  function advance(s: Server) {
    for (const [id, job] of Object.entries(s.jobs)) {
      const g = s.garments[id];
      if (!g || !job.readyAt || job.readyAt > Date.now()) continue;
      delete s.jobs[id];
      // Like the tagger: no problem unless it was unsure, so a confident baker can finish the item by itself.
      touch(s, Object.assign(g, { status: "review", problem: undefined }));
    }
  }

  const people = (s: Server) => (s.people ??= demoPeople());
  const someone = (s: Server, id: string) => {
    const found = people(s).find((p) => p.id === id);
    if (!found) throw new Failure(404, "not_found", "That person no longer has an account.");
    return found;
  };

  const api: Api = {
    me: () => server((s) => ({ ...s.me, usage: { ...s.me.usage, garments: Object.keys(s.garments).length } })),
    patchMe: (body) => server((s) => Object.assign(s.me, body)),
    startMedia: async () => undefined,
    stopMedia: async () => undefined,
    register: (garments: NewGarment[]) =>
      server((s) => ({
        results: garments.map((n) => {
          const now = new Date().toISOString();
          s.garments[n.id] = {
            id: n.id, name: "New piece", slot: "base", sub: "t-shirt", hex: "#75787C", formality: 2, warmth: 1,
            fit: "straight", pattern: "solid", texture: "smooth", ...n.given, status: "queued",
            unavailable: false, favourite: false, createdAt: now, updatedAt: now, version: 1,
          };
          s.changed[n.id] = ++s.seq;
          s.jobs[n.id] = { waiting: n.sides.map((x) => x.side) };
          return { id: n.id, ok: true as const, uploads: n.sides.map((x) => ({ side: x.side, post: post(n.id, x.side) })) };
        }),
      })),
    signUploads: (id, sides) =>
      server((s) => {
        const g = find(s, id);
        // A new or replaced photo sends the item back to the start.
        if (!s.jobs[id]?.waiting.length) {
          s.jobs[id] = { waiting: sides.map((x) => x.side) };
          touch(s, Object.assign(g, { status: "queued", problem: undefined }));
        }
        return { uploads: sides.map((x) => ({ side: x.side, post: post(id, x.side) })) };
      }),
    async postFile(target, file) {
      const [id = "", name = ""] = target.url.slice("mock:".length).split("/");
      const url = await dataUrl(file);
      await server((s) => {
        const g = find(s, id);
        const job = s.jobs[id];
        if (name === "atlas" || name === "thumb" || !job) {
          g.images = { ...g.images, [name]: url };
          return;
        }
        g.images = { ...g.images, [name]: url, ...(name === "front" ? { thumb: url } : {}) };
        job.waiting = job.waiting.filter((side) => side !== name);
        if (!job.waiting.length) {
          job.readyAt = Date.now() + PROCESSING_MS;
          touch(s, Object.assign(g, { status: "processing" }));
        }
      });
    },
    dropUploads: (id) =>
      server((s) => {
        const g = find(s, id);
        if (!s.jobs[id]?.waiting.length) return g;
        delete s.jobs[id];
        return touch(s, Object.assign(g, { status: g.images?.front ? "ready" : "failed", problem: undefined }));
      }),
    garments: (cursor) =>
      server((s) => {
        advance(s);
        const after = Number(cursor ?? 0);
        return {
          garments: Object.values(s.garments).filter((g) => (s.changed[g.id] ?? 0) > after),
          deleted: cursor ? Object.keys(s.deleted).filter((id) => s.deleted[id]! > after) : [],
          cursor: String(s.seq),
          more: false,
        };
      }),
    patchGarment: (id, { version, ...patch }) =>
      server((s) => {
        const g = find(s, id);
        if (g.version !== version) throw new Failure(409, "stale", "This item changed.", structuredClone(g));
        g.edited = [...new Set([...(g.edited ?? []), ...Object.keys(patch)])];
        return touch(s, Object.assign(g, patch));
      }),
    bake: async (id) => ({ bakeId: `bake-${id}`, atlas: post(id, "atlas"), thumb: post(id, "thumb") }),
    baked: (id, { landmarks, hex }) =>
      server((s) => touch(s, Object.assign(find(s, id), { status: "ready", problem: undefined, landmarks, hex }))),
    retry: (id) =>
      server((s) => {
        const g = find(s, id);
        s.jobs[id] = { waiting: [], readyAt: Date.now() + PROCESSING_MS };
        return touch(s, Object.assign(g, { status: "processing", problem: undefined }));
      }),
    remove: (id) =>
      server((s) => {
        delete s.garments[id];
        delete s.jobs[id];
        s.deleted[id] = ++s.seq;
      }),
    marks: () => server((s) => s.marks),
    putMark: (key, change) => server((s) => void (s.marks = applyMark(s.marks, key, change))),
    wear: (from) => server((s) => ({ events: s.wear.filter((e) => e.day >= from) })),
    putWear: (day, pieceIds) => server((s) => ((s.wear = applyWear(s.wear, day, pieceIds)), { day, pieceIds })),
    deleteWear: (day) => server((s) => void (s.wear = applyWear(s.wear, day, null))),
    weather: async () => ({ tempC: 14, rain: false, source: "met-norway", at: new Date().toISOString(), attribution: "Weather from MET Norway" }),
    startExport: async () => ({ id: "demo", status: "working" }),
    exportJob: async (id) => ({ id, status: "ready", url: "data:text/plain,Demo%20export" }),
    deleteAccount: async () => {
      loaded = Promise.resolve(fresh());
      await db.wipe();
    },
    people: (email) => server((s) => ({ people: people(s).filter((p) => p.email.startsWith(email.trim().toLowerCase())), cursor: null })),
    invite: (email) =>
      server((s) => {
        if (people(s).some((p) => p.email === email.toLowerCase())) throw new Failure(409, "exists", "That email already has an account.");
        const made = person(email, 0, null, { email: email.toLowerCase(), status: "invited" });
        people(s).push(made);
        return made;
      }),
    actOn: (id, action) =>
      server((s) => {
        const found = someone(s, id);
        if (action !== "invite") found.status = action === "pause" ? "paused" : "active";
        return found;
      }),
    deletePerson: (id) => server((s) => void (someone(s, id).status = "deleting")),
  };

  const signedOut = () => sessionStorage.getItem(SIGNED_OUT) === "1";
  const signIn = () => sessionStorage.removeItem(SIGNED_OUT);
  const auth: Auth = {
    async signIn(_email, password) {
      if (password === "wrong") throw Object.assign(new Error("wrong"), { name: "NotAuthorizedException" });
      signIn();
      return "done";
    },
    setNewPassword: async () => (signIn(), "done"),
    signUp: async () => undefined,
    confirmSignUp: async () => undefined,
    resendCode: async () => undefined,
    forgotPassword: async () => undefined,
    resetPassword: async () => undefined,
    token: async () => (signedOut() ? null : "mock"),
    userId: async () => (signedOut() ? null : "demo"),
    async confirmPassword(password) {
      if (password === "wrong") throw Object.assign(new Error("wrong"), { name: "NotAuthorizedException" });
    },
    signOut: async () => sessionStorage.setItem(SIGNED_OUT, "1"),
  };

  return { api, auth };
}
