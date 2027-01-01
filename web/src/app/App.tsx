import { Component, lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { store, useStore } from "../data/store";
import { Button, IconButton } from "../ui/Button";
import { setFeedback } from "../ui/feedback";
import { Skeleton } from "../ui/Progress";
import { TabBar, type Tab } from "../ui/TabBar";
import { applyTheme } from "../ui/theme";
import { toastError, toasts } from "../ui/toast";
import { navigate, useRoute, type Path } from "./nav";
import { registerServiceWorker } from "./pwa";
import { loadScreen, SLOW_MS, useScreen, type Shown } from "./screens";

// Drawn on demand, so its code is not part of the first download. Nothing is shown in its place.
const Toaster = lazy(() => import("../ui/Toaster").then((m) => ({ default: m.Toaster })));

// The bar at the bottom of a phone (icons only) and the rail on a computer (with words) hold the same four places.
const TABS: Tab[] = [
  { href: "/", label: "Today", icon: "today" },
  { href: "/wardrobe", label: "Wardrobe", icon: "wardrobe" },
  { href: "/add", label: "Add", icon: "add" },
  { href: "/account", label: "Account", icon: "account" },
];

class Boundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div className="screen">
        <h1 className="screen-title">This page did not load</h1>
        <p className="secondary">Check your connection, then reload</p>
        <div><Button variant="primary" onClick={() => location.reload()}>Reload</Button></div>
      </div>
    );
  }
}

/** Placeholders in the shape of what is coming. */
function Waiting({ path }: { path: Path }) {
  return (
    <div className={path === "/" ? "screen waiting--today" : "screen"} aria-busy="true">
      <span className="visually-hidden">Loading</span>
      {path === "/" ? (
        <>
          <Skeleton />
          <Skeleton width={200} height={22} />
          <Skeleton height={48} radius={24} />
        </>
      ) : (
        <>
          <Skeleton width={160} height={28} />
          {path === "/wardrobe" ? (
            <div className="waiting__grid">{Array.from({ length: 12 }, (_, i) => <Skeleton key={i} ratio="3 / 4" width="100%" radius={0} />)}</div>
          ) : Array.from({ length: 5 }, (_, i) => <Skeleton key={i} height={48} radius={12} />)}
        </>
      )}
    </div>
  );
}

/** Nothing for a second, then the placeholders: for the moment the local copy is being read. */
function WhenSlow({ path }: { path: Path }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return slow ? <Waiting path={path} /> : null;
}

function Body({ shown: { path, Screen, slow, error } }: { shown: Shown }) {
  if (error) throw error;
  if (!Screen) return slow ? <Waiting path={path} /> : null;
  return <Screen />;
}

export function App() {
  const ready = useStore((s) => s.ready);
  const session = useStore((s) => s.session);
  const settings = useStore((s) => s.me.settings);
  const synced = useStore((s) => s.synced);
  const onboarded = useStore((s) => s.me.onboarded);
  const admin = useStore((s) => s.me.admin);
  const route = useRoute();
  const main = useRef<HTMLElement>(null);
  const focused = useRef(route.path);
  const [reload, setReload] = useState<() => void>();
  const anyToast = useSyncExternalStore(toasts.subscribe, () => toasts.get().length > 0);
  const [toasted, setToasted] = useState(false);
  if (anyToast && !toasted) setToasted(true);

  // Until the settings have been read, keep the choice stored for the first paint.
  useEffect(() => {
    if (ready && synced) applyTheme(settings.theme);
    setFeedback(settings);
  }, [ready, synced, settings]);

  // What the store has to say on its own is that something did not work.
  useEffect(() => store.onNotice((message) => toastError(message)), []);
  useEffect(() => {
    if (import.meta.env.PROD) registerServiceWorker((go) => setReload(() => go));
  }, []);
  // The other screens are fetched once the first one is up, so changing tabs never waits.
  useEffect(() => {
    if (!ready) return;
    const warm = () => TABS.forEach((t) => void loadScreen(t.href as Path).catch(() => undefined));
    const timer = setTimeout(warm, 1500);
    return () => clearTimeout(timer);
  }, [ready]);

  const signedOut = session === "signedOut";
  // Someone new is shown the way wherever they land, once the server has said they are new.
  const mustOnboard = !signedOut && synced && !onboarded && route.path !== "/kit";
  const bare = signedOut || mustOnboard;
  const path: Path = bare || (route.path === "/people" && !admin) ? "/account" : route.path;
  // People is a page of Account.
  const tab = path === "/people" ? "/account" : path;
  // A screen for someone signed in never stays up once they are not.
  const shown = useScreen(path, !bare);
  const there = shown.Screen ? shown.path : undefined;
  useEffect(() => {
    if (mustOnboard && route.path !== "/account") navigate("/account", {}, true);
  }, [mustOnboard, route.path]);
  useEffect(() => {
    if (!there) return;
    const name = there === "/people" ? "People" : TABS.find((t) => t.href === there)?.label;
    document.title = name ? `${name} · Wardrobe` : "Wardrobe";
    // Screen readers start at the new screen.
    if (focused.current !== there) main.current?.focus({ preventScroll: true });
    focused.current = there;
  }, [there]);

  if (!ready) return <WhenSlow path={route.path} />;
  const go = (href: string) => navigate(href as Path);
  const intent = (href: string) => void loadScreen(href as Path).catch(() => undefined);

  return (
    <div className={bare ? "shell shell--bare" : "shell"}>
      {!bare && <div className="shell__rail"><TabBar tabs={TABS} current={tab} vertical onSelect={go} onIntent={intent} /></div>}
      <main ref={main} className="shell__main" tabIndex={-1}>
        <Boundary key={shown.path}>
          <Body shown={shown} />
        </Boundary>
      </main>
      {!bare && <div className="shell__bar"><TabBar tabs={TABS} current={tab} onSelect={go} onIntent={intent} /></div>}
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
