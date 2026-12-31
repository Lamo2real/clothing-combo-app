// The browser asks early, sometimes before the screen that offers the app has been downloaded. In the entry, so that
// question is kept until someone wants it.

export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export const INSTALLED_KEY = "wardrobe-installed";

export const asked: { event: InstallPromptEvent | null; changed?(installed: boolean): void } = { event: null };

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    asked.event = event as InstallPromptEvent;
    asked.changed?.(false);
  });
  window.addEventListener("appinstalled", () => {
    asked.event = null;
    try {
      localStorage.setItem(INSTALLED_KEY, "1");
    } catch {
      // Storage is blocked.
    }
    asked.changed?.(true);
  });
}
