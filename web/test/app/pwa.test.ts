// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerServiceWorker } from "../../src/app/pwa";

class Worker extends EventTarget {
  state = "installing";
  postMessage = vi.fn();
}

function browser(controller: Worker | null) {
  const registration = Object.assign(new EventTarget(), { installing: null as Worker | null, waiting: null as Worker | null, update: async () => undefined });
  const container = Object.assign(new EventTarget(), { controller, register: async () => registration });
  vi.stubGlobal("navigator", { serviceWorker: container });
  /** A worker is found and installed. `claims`: it controls the page before the page hears of it, as a first one may. */
  const install = (claims: boolean) => {
    const worker = (registration.installing = new Worker());
    registration.dispatchEvent(new Event("updatefound"));
    if (claims) container.controller = worker;
    worker.state = "installed";
    worker.dispatchEvent(new Event("statechange"));
    return worker;
  };
  return { install };
}

afterEach(() => vi.unstubAllGlobals());

describe("a new version", () => {
  it("is not announced on the first visit, and is from then on", async () => {
    const { install } = browser(null);
    const offered = vi.fn();
    registerServiceWorker(offered);
    await new Promise((r) => setTimeout(r));
    install(true);
    expect(offered).not.toHaveBeenCalled();
    install(false);
    expect(offered).toHaveBeenCalledTimes(1);
  });

  it("is announced on a later visit and takes over when asked", async () => {
    const { install } = browser(new Worker());
    let reload = () => {};
    registerServiceWorker((go) => (reload = go));
    await new Promise((r) => setTimeout(r));
    const worker = install(false);
    reload();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
  });
});
