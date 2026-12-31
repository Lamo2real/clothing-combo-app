// The store on the mock server. The api is a plain object: the helper in test/data answers to any name, "then"
// included, so the upload queue cannot await it.
import { vi } from "vitest";
import { memoryDb, type Db } from "../../src/data/db";
import { Failure, type Api } from "../../src/data/http";
import { mockBackend } from "../../src/data/mock";
import { createStore } from "../../src/data/store";

export async function world(db: Db) {
  const backend = mockBackend(memoryDb(), 0);
  const server = backend.api;
  const net = { online: true, broken: new Map<string, Failure>(), calls: [] as string[] };
  const api = Object.fromEntries(
    Object.entries(server).map(([name, call]) => [name, async (...args: unknown[]) => {
      if (!net.online) throw new Failure(0, "offline", "No connection.");
      const failure = net.broken.get(name);
      if (failure) throw failure;
      net.calls.push(name);
      return (call as (...a: unknown[]) => unknown)(...args);
    }]),
  ) as unknown as Api;
  const store = createStore({
    db,
    backend: async () => ({ api, auth: { ...backend.auth, userId: async () => "demo", token: async () => "token", signOut: async () => {} } }),
    clearDevice: vi.fn(async () => {}),
    online: () => net.online,
    visible: () => false,
    // Looked up at each call, so a test can move the clock.
    now: () => Date.now(),
    resize: async (blob) => ({ blob, sha256: `hash-${blob.size}` }),
  });
  await store.load();
  await store.sync();
  net.calls.length = 0;

  return {
    server,
    api,
    net,
    store,
    goOffline() {
      net.online = false;
      store.setOnline(false);
    },
    async goOnline() {
      net.online = true;
      store.setOnline(true);
      await store.sync();
      await store.flush();
    },
    onServer: async (id: string) => (await server.garments()).garments.find((g) => g.id === id),
  };
}
