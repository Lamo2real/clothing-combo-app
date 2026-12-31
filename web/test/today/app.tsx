// Today on a memory database and the mock server, with the real engine run in this thread instead of a worker.
import { vi } from "vitest";
import type { Api } from "../../src/data/http";
import type { Env } from "../../src/data/store";
import type { SceneFactory } from "../../src/screens/today/scene";

export interface Setup {
  /** The stand-in for the 3D scene. Without it there is only the flat view. */
  scene?: SceneFactory;
  /** Changes to the mock server before the app first reads it. */
  server?(api: Api): void | Promise<void>;
}

export async function openToday(setup: Setup = {}) {
  vi.resetModules();
  const hoisted = { env: null as Env | null };
  vi.doMock("../../src/data/env", () => ({ browserEnv: () => hoisted.env }));
  vi.doMock("../../src/screens/today/engine", async () => {
    const { createEngineClient, createHandler } = await import("../../src/engine/worker");
    return {
      startEngine: () => {
        const handle = createHandler();
        let listen: (event: { data: ReturnType<typeof handle> }) => void = () => {};
        return createEngineClient({
          postMessage: (message) => queueMicrotask(() => listen({ data: handle(message) })),
          addEventListener: (_type, listener) => void (listen = listener),
        });
      },
    };
  });
  vi.doMock("../../src/screens/today/scene", async (original) => ({
    ...(await original<typeof import("../../src/screens/today/scene")>()),
    loadScene: async () => setup.scene ?? null,
  }));

  const { memoryDb } = await import("../../src/data/db");
  const { mockBackend } = await import("../../src/data/mock");
  const backend = mockBackend(memoryDb(), 0);
  await setup.server?.(backend.api);
  hoisted.env = {
    db: memoryDb(),
    backend: async () => backend,
    clearDevice: async () => {},
    online: () => true,
    visible: () => false,
    now: Date.now,
    resize: async (blob) => ({ blob, sha256: "hash" }),
  };

  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { store } = await import("../../src/data/store");
  const nav = await import("../../src/app/nav");
  const { toasts } = await import("../../src/ui/toast");
  const { default: Today } = await import("../../src/screens/today");

  nav.navigate("/", {}, true);
  await store.load();
  await store.sync();
  const host = Object.assign(document.createElement("div"), { id: "root" });
  document.body.appendChild(host);
  const root = createRoot(host);

  /** Lets the engine answer and React draw. */
  const settle = (ms = 30) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
  act(() => root.render(<Today />));
  await settle();

  const find = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => (b.getAttribute("aria-label") ?? b.textContent) === name,
    );
  const button = (name: string) => {
    const found = find(name);
    if (!found) throw new Error(`No button "${name}"`);
    return found;
  };

  return {
    store, nav, toasts, act, settle, find, button,
    click: (name: string) => act(() => button(name).click()),
    key: (key: string, target: EventTarget = document.body) =>
      act(() => void target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))),
    title: () => document.querySelector("h1")?.textContent ?? "",
    pieces: () => [...document.querySelectorAll<HTMLButtonElement>(".pieces__chip")].map((b) => b.title),
    text: () => document.body.textContent ?? "",
    close() {
      act(() => root.unmount());
      document.body.innerHTML = "";
    },
  };
}

export type App = Awaited<ReturnType<typeof openToday>>;
