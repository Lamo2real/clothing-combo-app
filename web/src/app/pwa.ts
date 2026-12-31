// Registers the service worker and says when a newer app is waiting. The page decides when to switch.

export function registerServiceWorker(onUpdate: (reload: () => void) => void): void {
  if (!("serviceWorker" in navigator)) return;
  const offer = (worker: ServiceWorker) =>
    onUpdate(() => {
      navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
      worker.postMessage({ type: "SKIP_WAITING" });
    });
  const start = async () => {
    const registration = await navigator.serviceWorker.register("/sw.js");
    // The very first install has nothing to replace.
    if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) offer(worker);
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
