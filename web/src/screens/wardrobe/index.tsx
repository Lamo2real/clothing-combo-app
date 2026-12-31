import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { navigate, useRoute } from "../../app/nav";
import { store, useStore } from "../../data/store";
import { Button, IconButton } from "../../ui/Button";
import { Empty } from "../../ui/Empty";
import { haptic } from "../../ui/feedback";
import { Chip } from "../../ui/Field";
import { Icon } from "../../ui/icons";
import { Skeleton } from "../../ui/Progress";
import { Tabs } from "../../ui/Segmented";
import { toast } from "../../ui/toast";
import { Detail, removeWithUndo } from "./Detail";
import { Filters } from "./Filters";
import { Grid } from "./Grid";
import { Insights } from "./Insights";
import { Saved } from "./Saved";
import { CATEGORIES, FLAGS, NO_QUERY, select, wearStats, type Flag, type Query } from "./model";
import "./wardrobe.css";

const count = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "piece" : "pieces"}`;

/** The filters and the place in the list stay as they were when you come back from another tab. */
let remembered: Query = NO_QUERY;
type View = "clothes" | "saved";
let rememberedView: View = "clothes";
let rememberedScroll = 0;

/** The open item is a history entry, so the back button closes it. */
function useOpenItem(fromRoute: string | undefined) {
  const [item, setItem] = useState<{ id: string | null; open: boolean }>({ id: fromRoute ?? null, open: !!fromRoute });
  useEffect(() => {
    const back = () => {
      const id = (history.state as { garment?: string } | null)?.garment;
      setItem((old) => (id ? { id, open: true } : { id: old.id, open: false }));
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  const open = useCallback((id: string) => {
    const state = history.state as { garment?: string } | null;
    history[state?.garment ? "replaceState" : "pushState"]({ garment: id, here: true }, "");
    setItem({ id, open: true });
  }, []);
  const close = useCallback(() => {
    const state = history.state as { garment?: string; here?: boolean } | null;
    // Opened from another screen, there is no entry of ours to step back over.
    if (state?.here) history.back();
    else if (state?.garment) history.replaceState({}, "");
    setItem((old) => ({ id: old.id, open: false }));
  }, []);
  return { ...item, show: open, close };
}

/** Coming back from another tab lands where you left, not at the top. */
function useScrollMemory() {
  useEffect(() => {
    const to = rememberedScroll;
    const frame = to ? requestAnimationFrame(() => scrollTo(0, to)) : 0;
    const keep = () => void (rememberedScroll = window.scrollY);
    addEventListener("scroll", keep, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("scroll", keep);
    };
  }, []);
}

export default function Wardrobe() {
  const garments = useStore((s) => s.garments);
  const events = useStore((s) => s.wear);
  const media = useStore((s) => s.media);
  const synced = useStore((s) => s.synced);
  const syncing = useStore((s) => s.syncing);
  const route = useRoute();
  const item = useOpenItem(route.state.garment);
  const [query, setQuery] = useState(remembered);
  const [chosen, setChosen] = useState<ReadonlySet<string>>();
  const [searching, setSearching] = useState(!!remembered.text);
  const [filtering, setFiltering] = useState(false);
  const [insights, setInsights] = useState(false);
  const saved = useStore((s) => s.marks.saved);
  const [view, setView] = useState(rememberedView);
  const head = useRef<HTMLElement>(null);
  /** Set when the field is opened or closed by hand, so focus follows only then. */
  const focusSearch = useRef(false);
  useScrollMemory();
  const look = (next: View) => {
    rememberedView = next;
    setChosen(undefined);
    setView(next);
  };
  const change = (patch: Partial<Query>) => setQuery((old) => ({ ...old, ...patch }));
  useEffect(() => {
    remembered = query;
  }, [query]);
  useEffect(() => {
    if (!focusSearch.current) return;
    focusSearch.current = false;
    head.current?.querySelector<HTMLElement>(searching ? "input" : '[aria-label="Search"]')?.focus();
  }, [searching]);
  const search = (open: boolean) => {
    focusSearch.current = true;
    if (!open) change({ text: "" });
    else look("clothes");
    setSearching(open);
  };

  const wear = useMemo(() => wearStats(events), [events]);
  const text = useDeferredValue(query.text);
  const shown = useMemo(() => select(garments, { ...query, text }, wear), [garments, query, text, wear]);
  const picked = chosen ? garments.filter((g) => chosen.has(g.id)) : [];
  const filtered = !!query.text || query.category !== "all" || query.flags.length > 0;

  const { show } = item;
  const tap = useCallback((id: string) => {
    setChosen((old) => {
      if (!old) return old;
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);
  const choosing = !!chosen;
  const press = choosing ? tap : show;

  const flag = (id: Flag) =>
    change({ flags: query.flags.includes(id) ? query.flags.filter((f) => f !== id) : [...query.flags, id] });

  /** Shows at once; Undo puts back only the pieces that changed. */
  const mark = (ids: string[], key: "unavailable" | "favourite", value: boolean, message: string) => {
    void store.updateGarments(ids, { [key]: value });
    haptic("success");
    toast(message, { action: { label: "Undo", run: () => void store.updateGarments(ids, { [key]: !value }) } });
  };
  const setAll = (key: "unavailable" | "favourite", value: boolean, message: string) => {
    mark(picked.filter((g) => g[key] !== value).map((g) => g.id), key, value, `${message}: ${count(picked.length)}`);
    setChosen(undefined);
  };
  const washed = () => {
    const ids = shown.filter((g) => g.unavailable).map((g) => g.id);
    change({ flags: query.flags.filter((f) => f !== "wash") });
    mark(ids, "unavailable", false, `Clean: ${count(ids.length)}`);
  };
  const favourite = picked.some((g) => !g.favourite);

  if (!garments.length) {
    return (
      <div className="screen wardrobe">
        <header className="wd-head"><h1 className="screen-title">Wardrobe</h1></header>
        {!synced && syncing ? (
          <div className="wd-waiting" aria-busy="true">
            <span className="visually-hidden">Loading your clothes</span>
            {Array.from({ length: 12 }, (_, i) => <Skeleton key={i} ratio="3 / 4" width="100%" radius={0} />)}
          </div>
        ) : (
          <Empty title={synced ? "No clothes yet" : "Your clothes are not on this phone yet"} text={synced ? undefined : "Connect to load them"}>
            <Button variant="primary" onClick={() => navigate("/add")}>Add photos</Button>
          </Empty>
        )}
      </div>
    );
  }

  const tally = filtered ? `${shown.length.toLocaleString("en-GB")} of ${count(garments.length)}` : count(garments.length);

  return (
    <div className={chosen ? "screen wardrobe wardrobe--choosing" : "screen wardrobe"}>
      <header className="wd-head" ref={head}>
        {chosen ? (
          <>
            <IconButton icon="close" label="Done" onClick={() => setChosen(undefined)} />
            <h1 className="screen-title wd-head__title"><span role="status">{picked.length.toLocaleString("en-GB")} selected</span></h1>
            <Button variant="quiet" onClick={() => setChosen(new Set(shown.map((g) => g.id)))}>Select all {shown.length.toLocaleString("en-GB")}</Button>
          </>
        ) : searching ? (
          <>
            <h1 className="visually-hidden">Wardrobe</h1>
            <p className="visually-hidden" role="status">{tally}</p>
            <div className="wd-search">
              <Icon name="search" size={20} />
              <input type="search" aria-label="Search your clothes" placeholder="Search your clothes" autoComplete="off"
                value={query.text} enterKeyHint="search" onChange={(e) => change({ text: e.target.value })}
                onKeyDown={(e) => e.key === "Escape" && search(false)} />
            </div>
            {view === "clothes" && <IconButton icon="select" label="Select" onClick={() => setChosen(new Set())} />}
            <Button variant="quiet" onClick={() => search(false)}>Cancel</Button>
          </>
        ) : (
          <>
            <div className="wd-head__title">
              <h1 className="screen-title">Wardrobe</h1>
              <p className="meta" role="status">{tally}</p>
            </div>
            <IconButton icon="search" label="Search" onClick={() => search(true)} />
            {view === "clothes" && <IconButton icon="select" label="Select" onClick={() => setChosen(new Set())} />}
          </>
        )}
      </header>

      <Tabs<View> label="Show" value={view} onChange={look}
        options={[{ value: "clothes", label: "Clothes" }, { value: "saved", label: "Saved" }]} />

      {view === "saved" ? <Saved outfits={saved} onOpen={show} /> : (
        <div className="wd-clothes" role="tabpanel" aria-label="Clothes">
          <div className="wd-filters">
            <IconButton icon="filter" label="Filter and sort" aria-haspopup="dialog" onClick={() => setFiltering(true)}
              className={query.flags.length || query.sort !== "newest" ? "wd-filters__on" : ""} />
            <div className="chips" role="group" aria-label="Kind of clothing">
              {FLAGS.filter((f) => query.flags.includes(f.id)).map((f) => (
                <Chip key={f.id} pressed onClick={() => flag(f.id)}>
                  <span className="wd-chip">{f.label}<Icon name="close" size={16} /></span>
                </Chip>
              ))}
              {CATEGORIES.map((c) => (
                <Chip key={c.id} pressed={query.category === c.id} onClick={() => change({ category: c.id })}>{c.label}</Chip>
              ))}
            </div>
          </div>

          {query.flags.includes("wash") && !chosen && shown.length > 0 && (
            <Button icon="check" className="wd-clean" onClick={washed}>All of these are clean</Button>
          )}

          {shown.length ? (
            <Grid garments={shown} chosen={chosen} media={media} onOpen={press} />
          ) : (
            <Empty title="No matches">
              <Button onClick={() => { setSearching(false); change({ ...NO_QUERY, sort: query.sort }); }}>Clear filters</Button>
            </Empty>
          )}
        </div>
      )}

      {chosen && (
        <div className="wd-bulk" role="region" aria-label="Selected clothes">
          <div className="wd-bulk__actions">
            <Button variant="quiet" icon="wash" disabled={!picked.length} onClick={() => setAll("unavailable", true, "In the wash")}>To wash</Button>
            <Button variant="quiet" icon="check" disabled={!picked.length} onClick={() => setAll("unavailable", false, "Clean")}>Clean</Button>
            <Button variant="quiet" icon="heart" disabled={!picked.length}
              onClick={() => setAll("favourite", favourite, favourite ? "Added to favourites" : "Removed from favourites")}>
              Favourite
            </Button>
            <Button variant="danger" icon="trash" disabled={!picked.length}
              onClick={() => { removeWithUndo(picked); setChosen(undefined); }}>
              Delete
            </Button>
          </div>
        </div>
      )}

      <Detail open={item.open} id={item.id} wear={wear} onOpen={show} onClose={item.close} />
      <Filters
        open={filtering}
        query={query}
        onChange={change}
        onFlag={flag}
        onClose={() => setFiltering(false)}
        onInsights={() => { setFiltering(false); setInsights(true); }}
      />
      <Insights
        open={insights}
        wear={wear}
        onClose={() => setInsights(false)}
        onOpen={(id) => { setInsights(false); show(id); }}
        onShowUnworn={() => { setInsights(false); look("clothes"); setSearching(false); change({ ...NO_QUERY, sort: query.sort, flags: ["unworn"] }); }}
      />
    </div>
  );
}
