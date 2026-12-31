import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { navigate, useRoute } from "../../app/nav";
import { store, useStore } from "../../data/store";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Field";
import { Icon } from "../../ui/icons";
import { Skeleton } from "../../ui/Progress";
import { Segmented } from "../../ui/Segmented";
import { toast } from "../../ui/toast";
import { Detail, removeWithUndo } from "./Detail";
import { Grid } from "./Grid";
import { Insights } from "./Insights";
import { Saved } from "./Saved";
import { CATEGORIES, FLAGS, NO_QUERY, select, SORTS, wearStats, type Flag, type Query, type Sort } from "./model";
import "./wardrobe.css";

const count = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "piece" : "pieces"}`;

/** The filters stay as they were when you come back from another tab. */
let remembered: Query = NO_QUERY;
type View = "clothes" | "saved";
let rememberedView: View = "clothes";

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
  const [insights, setInsights] = useState(false);
  const saved = useStore((s) => s.marks.saved);
  const [view, setView] = useState(rememberedView);
  const look = (next: View) => {
    rememberedView = next;
    setChosen(undefined);
    setView(next);
  };
  const change = (patch: Partial<Query>) => setQuery((old) => ({ ...old, ...patch }));
  useEffect(() => {
    remembered = query;
  }, [query]);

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

  const setAll = (patch: { unavailable?: boolean; favourite?: boolean }, message: string) => {
    const differing = picked.filter((g) => Object.entries(patch).some(([k, v]) => g[k as keyof typeof patch] !== v));
    void store.updateGarments(differing.map((g) => g.id), patch);
    toast(`${message}: ${count(picked.length)}`);
    setChosen(undefined);
  };

  const washed = () => {
    void store.updateGarments(shown.filter((g) => g.unavailable).map((g) => g.id), { unavailable: false });
    change({ flags: query.flags.filter((f) => f !== "wash") });
  };

  if (!garments.length) {
    return (
      <div className="screen">
        <header className="screen__head"><h1 className="display">Wardrobe</h1></header>
        {!synced && syncing ? (
          <div className="wardrobe__waiting" aria-busy="true">
            <span className="visually-hidden">Loading your clothes</span>
            <Skeleton ratio="4 / 5" radius={14} />
            <Skeleton ratio="4 / 5" radius={14} />
          </div>
        ) : (
          <div className="wd-empty">
            <Icon name="wardrobe" size={64} />
            <p>{synced ? "Your wardrobe is empty." : "Your clothes are not on this phone yet. Connect to load them."}</p>
            <Button variant="primary" icon="camera" onClick={() => navigate("/add")}>Photograph your first piece</Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={chosen ? "screen wardrobe wardrobe--choosing" : "screen wardrobe"}>
      <header className="screen__head">
        <h1 className="display">Wardrobe</h1>
        <p className="secondary count" role="status">
          {filtered ? `${shown.length} of ${count(garments.length)}` : count(garments.length)}
        </p>
      </header>

      <Segmented<View> label="Show" value={view} onChange={look}
        options={[{ value: "clothes", label: "Clothes" }, { value: "saved", label: "Saved outfits" }]} />

      {view === "saved" ? <Saved outfits={saved} /> : (
        <>
        <div className="wardrobe__tools">
          <div className="wd-search">
            <Icon name="search" size={20} />
            <input type="search" aria-label="Search your clothes" placeholder="Search"
              value={query.text} enterKeyHint="search" onChange={(e) => change({ text: e.target.value })} />
          </div>
          <Button onClick={() => setChosen(chosen ? undefined : new Set())}>{chosen ? "Done" : "Select"}</Button>
        </div>

        <div className="chips" role="group" aria-label="Kind of clothing">
          {CATEGORIES.map((c) => (
            <Chip key={c.id} pressed={query.category === c.id} onClick={() => change({ category: c.id })}>{c.label}</Chip>
          ))}
        </div>
        <div className="wardrobe__more">
          <div className="chips" role="group" aria-label="Show only">
            {FLAGS.map((f) => (
              <Chip key={f.id} pressed={query.flags.includes(f.id)} onClick={() => flag(f.id)}>{f.label}</Chip>
            ))}
          </div>
          <div className="wardrobe__order">
            <select aria-label="Sort by" value={query.sort} onChange={(e) => change({ sort: e.target.value as Sort })}>
              {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <Button variant="quiet" onClick={() => setInsights(true)}>Worth knowing</Button>
          </div>
        </div>

        {query.flags.includes("wash") && !chosen && shown.length > 0 && (
          <div><Button icon="check" onClick={washed}>All of these are clean</Button></div>
        )}

        {shown.length ? (
          <Grid garments={shown} chosen={chosen} media={media} onOpen={press} />
        ) : (
          <div className="wd-empty">
            <p>Nothing matches.</p>
            <Button onClick={() => change({ ...NO_QUERY, sort: query.sort })}>Clear filters</Button>
          </div>
        )}
        </>
      )}

      {chosen && (
        <div className="wd-bulk" role="region" aria-label="Selected clothes">
          <div className="wd-bulk__head">
            <p className="count" role="status">{picked.length} selected</p>
            <Button variant="quiet" onClick={() => setChosen(new Set(shown.map((g) => g.id)))}>Select all {shown.length}</Button>
          </div>
          <div className="wd-bulk__actions">
            <Button disabled={!picked.length} onClick={() => setAll({ unavailable: true }, "In the wash")}>To wash</Button>
            <Button disabled={!picked.length} onClick={() => setAll({ unavailable: false }, "Clean")}>Clean</Button>
            <Button disabled={!picked.length} aria-label="Favourite"
              onClick={() => setAll({ favourite: picked.some((g) => !g.favourite) }, picked.some((g) => !g.favourite) ? "Added to favourites" : "Removed from favourites")}>
              <Icon name="heart" size={20} />
            </Button>
            <Button variant="danger" disabled={!picked.length} aria-label="Delete"
              onClick={() => { removeWithUndo(picked); setChosen(undefined); }}>
              <Icon name="trash" size={20} />
            </Button>
          </div>
        </div>
      )}

      <Detail open={item.open} id={item.id} wear={wear} onOpen={show} onClose={item.close} />
      <Insights
        open={insights}
        wear={wear}
        onClose={() => setInsights(false)}
        onOpen={(id) => { setInsights(false); show(id); }}
        onShowUnworn={() => { setInsights(false); change({ ...NO_QUERY, sort: query.sort, flags: ["unworn"] }); }}
      />
    </div>
  );
}
