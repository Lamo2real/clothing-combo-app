// A database that keeps what it is given. The memory one copies with structuredClone, which loses jsdom's files.
import type { Db, StoreName } from "../../src/data/db";

export function plainDb(): Db & { keys(store: StoreName): string[] } {
  const data = new Map<StoreName, Map<string, unknown>>((["garments", "kv", "ops", "uploads"] as const).map((s) => [s, new Map()]));
  const copy = <T>(v: unknown): T =>
    Array.isArray(v) ? (v.map(copy) as T)
    : v && Object.getPrototypeOf(v) === Object.prototype ? (Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) as T)
    : (v as T);
  return {
    all: async <T>(s: StoreName) => [...data.get(s)!.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => copy<T>(v)),
    get: async <T>(s: StoreName, k: string) => copy<T | undefined>(data.get(s)!.get(k)),
    put: async (s, k, v) => void data.get(s)!.set(k, copy(v)),
    del: async (s, k) => void data.get(s)!.delete(k),
    wipe: async () => data.forEach((m) => m.clear()),
    keys: (s) => [...data.get(s)!.keys()],
  };
}
