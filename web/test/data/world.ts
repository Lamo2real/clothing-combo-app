// A store on a memory database, talking to the mock server. The test decides when the network works.
import { vi } from "vitest";
import type { Auth } from "../../src/data/auth";
import { memoryDb, type Db } from "../../src/data/db";
import { Failure, type Api } from "../../src/data/http";
import { mockBackend } from "../../src/data/mock";
import { createStore, type Env } from "../../src/data/store";

export function world() {
  const server = mockBackend(memoryDb(), 0).api;
  const net = {
    online: true,
    /** null: the sign-in has ended. */
    user: "demo" as string | null,
    /** Fails the named call until removed. */
    broken: new Map<string, Failure>(),
    calls: [] as string[],
    clock: Date.now(),
  };

  let signedOut = () => {};
  const api = new Proxy(server, {
    get(target, name: string) {
      const call = target[name as keyof Api] as (...args: unknown[]) => Promise<unknown>;
      return async (...args: unknown[]) => {
        if (!net.online) throw new Failure(0, "offline", "No connection.");
        if (!net.user) {
          signedOut();
          throw new Failure(401, "signed_out", "Sign in again.");
        }
        const failure = net.broken.get(name);
        if (failure) throw failure;
        net.calls.push(name);
        return call(...args);
      };
    },
  });

  const auth: Auth = {
    signIn: async (email) => ((net.user = email), "done"),
    setNewPassword: async () => "done",
    signUp: async () => {},
    confirmSignUp: async () => {},
    resendCode: async () => {},
    forgotPassword: async () => {},
    resetPassword: async () => {},
    token: async () => (net.user ? "token" : null),
    userId: async () => net.user,
    confirmPassword: vi.fn(async (password: string) => {
      if (password === "wrong") throw Object.assign(new Error("wrong"), { name: "NotAuthorizedException" });
    }),
    signOut: vi.fn(async () => void (net.user = null)),
  };

  const clearDevice = vi.fn(async () => {});

  /** A new store on `db` is the app opened again. */
  function open(db: Db = memoryDb(), extra: Partial<Env> = {}) {
    const store = createStore({
      db,
      backend: async (onSignedOut) => ((signedOut = onSignedOut), { api, auth }),
      clearDevice,
      online: () => net.online,
      // Hidden, so no polling timers run.
      visible: () => false,
      now: () => net.clock,
      resize: async (blob) => ({ blob, sha256: `hash-${blob.size}` }),
      ...extra,
    });
    return { store, db };
  }

  /** An open app that has finished its first sync. */
  async function ready(db?: Db) {
    const app = open(db);
    await app.store.load();
    await app.store.sync();
    net.calls.length = 0;
    return app;
  }

  async function goOffline(store: ReturnType<typeof open>["store"]) {
    net.online = false;
    store.setOnline(false);
  }
  async function goOnline(store: ReturnType<typeof open>["store"]) {
    net.online = true;
    store.setOnline(true);
    await store.sync();
    await store.flush();
  }

  const onServer = async (id: string) => (await server.garments()).garments.find((g) => g.id === id);

  return { server, net, auth, clearDevice, open, ready, goOffline, goOnline, onServer };
}
