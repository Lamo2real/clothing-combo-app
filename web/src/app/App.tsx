import { Component, lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { store, useStore } from "../data/store";
import { Button, IconButton } from "../ui/Button";
import { setFeedback } from "../ui/feedback";
import { Skeleton } from "../ui/Progress";
import { TabBar, type Tab } from "../ui/Segmented";
import { applyTheme } from "../ui/theme";
import { toast, toasts } from "../ui/toast";
import { navigate, useRoute, type Path } from "./nav";
import { registerServiceWorker } from "./pwa";

const LOADERS: Record<Path, () => Promise<{ default: ComponentType }>> = {
  "/": () => import("../screens/today"),
  "/wardrobe": () => import("../screens/wardrobe"),
  "/add": () => import("../screens/capture"),
  "/account": () => import("../screens/account"),
  // The kit page exists only while developing and in the demo.
  "/kit": import.meta.env.DEV || import.meta.env.MODE === "mock" ? () => import("../ui/Kit") : () => import("../screens/today"),
};
const SCREENS = Object.fromEntries(Object.entries(LOADERS).map(([path, load]) => [path, lazy(load)])) as unknown as Record<Path, ComponentType>;
// Drawn on demand, so its code is not part of the first download.
const Toaster = lazy(() => import("../ui/Toaster").then((m) => ({ default: m.Toaster })));

const TABS: Tab[] = [
  { href: "/", label: "Today", icon: "today" },
  { href: "/wardrobe", label: "Wardrobe", icon: "wardrobe" },
  { href: "/add", label: "Add", icon: "add" },
];
const RAIL: Tab[] = [...TABS, { href: "/account", label: "Account", icon: "account" }];

class Boundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div className="screen">
        <h1 className="display">This page did not load</h1>
        <p className="secondary">Check your connection, then reload.</p>
        <div><Button variant="primary" onClick={() => location.reload()}>Reload</Button></div>
      </div>
    );
  }
}

const Waiting = () => (
  <div className="screen" aria-busy="true">
    <span className="visually-hidden">Loading</span>
    <Skeleton width={180} height={32} />
    <Skeleton height={320} radius={14} />
  </div>
);

export function App() {
  const ready = useStore((s) => s.ready);
  const session = useStore((s) => s.session);
  const settings = useStore((s) => s.me.settings);
  const synced = useStore((s) => s.synced);
  const onboarded = useStore((s) => s.me.onboarded);
  const route = useRoute();
  const main = useRef<HTMLElement>(null);
  const shown = useRef(route.path);
  const [reload, setReload] = useState<() => void>();
  const anyToast = useSyncExternalStore(toasts.subscribe, () => toasts.get().length > 0);
  const [toasted, setToasted] = useState(false);
  if (anyToast && !toasted) setToasted(true);

  // Until the settings have been read, keep the choice stored for the first paint.
  useEffect(() => {
    if (ready && synced) applyTheme(settings.theme);
    setFeedback(settings);
  }, [ready, synced, settings]);

  useEffect(() => store.onNotice((message) => toast(message)), []);
  useEffect(() => {
    if (import.meta.env.PROD) registerServiceWorker((go) => setReload(() => go));
  }, []);
  // The other screens are fetched once the first one is up, so changing tabs never waits.
  useEffect(() => {
    if (!ready) return;
    const warm = () => void Promise.all([LOADERS["/"](), LOADERS["/wardrobe"](), LOADERS["/add"]()]).catch(() => undefined);
    const timer = setTimeout(warm, 1500);
    return () => clearTimeout(timer);
  }, [ready]);

  const signedOut = session === "signedOut";
  // Someone new is shown the way wherever they land, once the server has said they are new.
  const mustOnboard = !signedOut && synced && !onboarded && route.path !== "/kit";
  const bare = signedOut || mustOnboard;
  const path: Path = bare ? "/account" : route.path;
  useEffect(() => {
    if (mustOnboard && route.path !== "/account") navigate("/account", {}, true);
  }, [mustOnboard, route.path]);
  useEffect(() => {
    const name = RAIL.find((t) => t.href === path)?.label;
    document.title = name ? `${name} · Wardrobe` : "Wardrobe";
    // Screen readers start at the new screen.
    if (shown.current !== path) main.current?.focus({ preventScroll: true });
    shown.current = path;
  }, [path]);

  if (!ready) return <Waiting />;
  const Screen = SCREENS[path];
  const go = (href: string) => navigate(href as Path);

  return (
    <div className={bare ? "shell shell--bare" : "shell"}>
      {!bare && <div className="shell__rail"><TabBar tabs={RAIL} current={path} vertical onSelect={go} /></div>}
      <main ref={main} className="shell__main" tabIndex={-1}>
        {!bare && path !== "/account" && (
          <IconButton icon="account" label="Account" className="shell__account" onClick={() => go("/account")} />
        )}
        <Boundary key={path}>
          <Suspense fallback={<Waiting />}>
            <div className="shell__screen"><Screen /></div>
          </Suspense>
        </Boundary>
      </main>
      {!bare && <div className="shell__bar"><TabBar tabs={TABS} current={path} onSelect={go} /></div>}
      {toasted && <Suspense fallback={null}><Toaster /></Suspense>}
      {reload && (
        <div className="update" role="status">
          <p>A new version is ready.</p>
          <Button variant="quiet" onClick={reload}>Reload</Button>
          <IconButton icon="close" label="Later" onClick={() => setReload(undefined)} />
        </div>
      )}
    </div>
  );
}
