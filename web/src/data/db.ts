// The local copy of the wardrobe. A tiny key-value layer over IndexedDB, with a memory version for tests and for
// browsers that refuse storage.

export type StoreName = "garments" | "kv" | "ops" | "uploads";
const STORES: StoreName[] = ["garments", "kv", "ops", "uploads"];

export interface Db {
  all<T>(store: StoreName): Promise<T[]>;
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  put(store: StoreName, key: string, value: unknown): Promise<void>;
  del(store: StoreName, key: string): Promise<void>;
  wipe(): Promise<void>;
}

export function memoryDb(): Db {
  const data = new Map(STORES.map((s) => [s, new Map<string, unknown>()]));
  const at = (s: StoreName) => data.get(s)!;
  return {
    async all<T>(store: StoreName) {
      return [...at(store).entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => structuredClone(v) as T);
    },
    async get<T>(store: StoreName, key: string) {
      return structuredClone(at(store).get(key)) as T | undefined;
    },
    async put(store, key, value) {
      at(store).set(key, structuredClone(value));
    },
    async del(store, key) {
      at(store).delete(key);
    },
    async wipe() {
      for (const s of STORES) at(s).clear();
    },
  };
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// WebKit refuses to store a Blob in some modes (private browsing among them). There the bytes are stored instead,
// and turned back into a Blob when read, so photos waiting to be sent still survive closing the app.
const BYTES = "__bytes";
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;

export async function pack(value: unknown): Promise<unknown> {
  if (value instanceof Blob) return { [BYTES]: await value.arrayBuffer(), type: value.type };
  if (Array.isArray(value)) return Promise.all(value.map(pack));
  if (!plain(value)) return value;
  return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await pack(v)])));
}

export function unpack(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(unpack);
  if (!plain(value)) return value;
  if (value[BYTES] instanceof ArrayBuffer) return new Blob([value[BYTES]], { type: value.type as string });
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unpack(v)]));
}

export function idbDb(name = "wardrobe"): Db {
  let opened: Promise<IDBDatabase | null> | null = null;
  const fallback = memoryDb();
  // Opened on first use, so importing the store never touches IndexedDB.
  const open = () =>
    (opened ??= new Promise((resolve) => {
      try {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => {
          for (const s of STORES) request.result.createObjectStore(s);
        };
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => db.close();
          resolve(db);
        };
        request.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    }));

  async function run<T>(store: StoreName, mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = (await open())!;
    const tx = db.transaction(store, mode);
    const result = done(act(tx.objectStore(store)));
    if (mode === "readonly") return result;
    const committed = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
    // Both are listened to, so a refused write is one failure and not also a stray one.
    const [value] = await Promise.all([result, committed]);
    return value;
  }

  return {
    async all<T>(store: StoreName) {
      if (!(await open())) return fallback.all<T>(store);
      return unpack(await run(store, "readonly", (s) => s.getAll())) as T[];
    },
    async get<T>(store: StoreName, key: string) {
      if (!(await open())) return fallback.get<T>(store, key);
      return unpack(await run(store, "readonly", (s) => s.get(key))) as T | undefined;
    },
    async put(store, key, value) {
      if (!(await open())) return fallback.put(store, key, value);
      try {
        await run(store, "readwrite", (s) => s.put(value, key));
      } catch {
        // Packed first: a transaction closes if it is left waiting.
        const packed = await pack(value);
        await run(store, "readwrite", (s) => s.put(packed, key));
      }
    },
    async del(store, key) {
      if (!(await open())) return fallback.del(store, key);
      await run(store, "readwrite", (s) => s.delete(key));
    },
    async wipe() {
      const db = await open();
      if (!db) return fallback.wipe();
      const tx = db.transaction(STORES, "readwrite");
      for (const s of STORES) tx.objectStore(s).clear();
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    },
  };
}
