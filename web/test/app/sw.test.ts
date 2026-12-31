import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type Handler = (event: Record<string, unknown>) => void;

/** Runs sw.js against a fake worker scope. */
function worker() {
  const stores = new Map<string, Map<string, Response>>();
  const key = (request: Request | string) => (typeof request === "string" ? request : new URL(request.url).pathname);
  const caches = {
    async open(name: string) {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return {
        match: async (r: Request) => store.get(key(r))?.clone(),
        put: async (r: Request, res: Response) => void store.set(key(r), res),
        keys: async () => [...store.keys()],
        delete: async (k: string) => store.delete(k),
      };
    },
    match: async (r: Request | string) => [...stores.values()].map((s) => s.get(key(r))).find(Boolean)?.clone(),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const handlers: Record<string, Handler> = {};
  const self = { location: { origin: "https://app.test" }, addEventListener: (type: string, h: Handler) => (handlers[type] = h) };
  const net = { status: 200, fetched: [] as string[] };
  const fetch = async (r: Request) => {
    net.fetched.push(new URL(r.url).pathname);
    return new Response("x", { status: net.status });
  };
  const source = readFileSync(join(import.meta.dirname, "../../sw/sw.js"), "utf8")
    .replace("__VERSION__;", '"v1";')
    .replace("__PRECACHE__;", '["/index.html"];');
  new Function("self", "caches", "fetch", source)(self, caches, fetch);

  async function request(path: string): Promise<Response | undefined> {
    let answer: Promise<Response> | undefined;
    const waits: Promise<unknown>[] = [];
    handlers.fetch!({
      request: new Request(`https://app.test${path}`),
      respondWith: (p: Promise<Response>) => (answer = p),
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    const response = await answer;
    await Promise.all(waits);
    return response;
  }
  async function message(type: string) {
    const waits: Promise<unknown>[] = [];
    handlers.message!({ data: { type }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  }
  return { stores, net, request, message };
}

describe("service worker", () => {
  it("never touches the API", async () => {
    const sw = worker();
    expect(await sw.request("/v1/garments")).toBeUndefined();
    expect(sw.stores.size).toBe(0);
  });

  it("serves a picture from the cache the second time and forgets them at sign-out", async () => {
    const sw = worker();
    await sw.request("/img/u/g/front-1.webp");
    await sw.request("/img/u/g/front-1.webp");
    expect(sw.net.fetched).toHaveLength(1);
    await sw.message("CLEAR_USER");
    expect(sw.stores.has("wardrobe-img")).toBe(false);
  });

  it("does not keep a refused picture", async () => {
    const sw = worker();
    sw.net.status = 403;
    await sw.request("/img/u/g/front-1.webp");
    expect(sw.stores.get("wardrobe-img")?.size).toBe(0);
  });
});
