// Registers the service worker and says when a newer app is waiting. The page decides when to switch.

export function registerServiceWorker(onUpdate: (reload: () => void) => void): void {
  if (!("serviceWorker" in navigator)) return;
  const offer = (worker: ServiceWorker) =>
    onUpdate(() => {
      navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
      worker.postMessage({ type: "SKIP_WAITING" });
    });
  const start = async () => {
    // The first worker replaces nothing. It has to be known now: by the time the page hears that it is installed, it
    // may already have taken over the page.
    let replaces = !!navigator.serviceWorker.controller;
    const registration = await navigator.serviceWorker.register("/sw.js");
    if (registration.waiting && replaces) offer(registration.waiting);
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing;
      const update = replaces;
      replaces = true;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "installed" && update) offer(worker);
      });
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void registration.update().catch(() => undefined);
    });
  };
  const go = () => void start().catch(() => undefined);
  if (document.readyState === "complete") go();
  else addEventListener("load", go, { once: true });
}
