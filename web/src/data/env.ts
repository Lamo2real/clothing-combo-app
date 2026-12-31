// What the store needs from the browser.
import { cognitoAuth } from "./auth";
import { idbDb } from "./db";
import { httpApi } from "./http";
import { resizer } from "./resize";
import type { Env, Store } from "./store";

/** Cached images, web storage and tokens. The precached app itself holds nothing personal and stays. */
export async function clearDevice(keepTokens = false): Promise<void> {
  const mine = keepTokens ? /^wardrobe\./ : /^(wardrobe\.|CognitoIdentityServiceProvider\.|amplify)/;
  navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_USER" });
  if (typeof caches !== "undefined") {
    for (const key of await caches.keys()) if (!key.startsWith("wardrobe-shell-")) await caches.delete(key);
  }
  for (const kind of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[kind];
      for (const key of Object.keys(storage)) {
        if (mine.test(key)) storage.removeItem(key);
      }
    } catch {
      // Storage is blocked, so there is nothing in it.
    }
  }
}

function tabs(): Env["channel"] {
  if (typeof window === "undefined" || typeof BroadcastChannel !== "function") return undefined;
  const channel = new BroadcastChannel("wardrobe");
  return {
    send: (message) => channel.postMessage(message),
    listen: (receive) => channel.addEventListener("message", (e) => receive(e.data)),
  };
}

export function browserEnv(): Env {
  return {
    db: idbDb(),
    async backend(signedOut) {
      // Written out in full so that production builds drop the mock entirely.
      if (import.meta.env.MODE === "mock") return (await import("./mock")).mockBackend();
      const auth = cognitoAuth();
      return { auth, api: httpApi((fresh) => auth.token(fresh), signedOut) };
    },
    clearDevice,
    online: () => navigator.onLine !== false,
    visible: () => typeof document === "undefined" || document.visibilityState !== "hidden",
    now: Date.now,
    resize: resizer(),
    baker: async () => (await import("./baker")).loadBaker(),
    channel: tabs(),
  };
}

/** Sync when the connection returns or the app comes back to the screen. */
export function connect(store: Store): void {
  addEventListener("online", () => store.setOnline(true));
  addEventListener("offline", () => store.setOnline(false));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && store.getState().session === "signedIn") void store.sync();
  });
}
