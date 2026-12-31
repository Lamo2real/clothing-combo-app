// Every piece of the kit on one page (/kit, development and demo only), for looking at it in both themes.
import { useState } from "react";
import { store, useStore } from "../data/store";
import {
  Button, Chip, Field, Icon, ICON_NAMES, IconButton, Progress, Segmented, Sheet, Skeleton, SunGlow, Switch, Thumb,
  toast, WearButton,
} from ".";

const THEMES = [{ value: "auto", label: "Auto" }, { value: "dusk", label: "Dusk" }, { value: "linen", label: "Linen" }] as const;
const FILTERS = ["All", "Tops", "Trousers", "Jackets", "Shoes"];

export default function Kit() {
  const settings = useStore((s) => s.me.settings);
  const garments = useStore((s) => s.garments);
  const [filter, setFilter] = useState("All");
  const [wearing, setWearing] = useState(false);
  const [glow, setGlow] = useState(0);
  const [open, setOpen] = useState(false);
  return (
    <div className="screen screen--narrow">
      <header className="screen__head">
        <h1 className="display">Navy and cream</h1>
        <p className="secondary">Cream knit polo, navy wide chinos, brown loafers</p>
      </header>
      <div style={{ position: "relative", background: "var(--sky)", height: 160, borderRadius: 14 }}><SunGlow play={glow} /></div>
      <div className="actions">
        <Button icon="back">Back</Button>
        <WearButton wearing={wearing} onClick={() => { setWearing(!wearing); if (!wearing) setGlow(glow + 1); }} />
        <Button>Next<Icon name="next" size={20} /></Button>
      </div>
      <Segmented label="Theme" options={THEMES} value={settings.theme} onChange={(theme) => void store.updateSettings({ theme })} />
      <div className="chips" role="group" aria-label="Filter">
        {FILTERS.map((f) => <Chip key={f} pressed={filter === f} onClick={() => setFilter(f)}>{f}</Chip>)}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button variant="primary" onClick={() => setOpen(true)}>Open sheet</Button>
        <Button onClick={() => toast("Removed Navy knit polo", { action: { label: "Undo", run: () => toast("Brought back") }, duration: 60_000 })}>Remove</Button>
        <Button variant="quiet">Skip for now</Button>
        <Button variant="danger" icon="trash">Delete</Button>
        <Button disabled>Disabled</Button>
        <IconButton icon="rotateLeft" label="Rotate left" />
        <IconButton icon="rotateRight" label="Rotate right" />
        <IconButton icon="heart" label="Favourite" filled />
      </div>
      <Field label="Name" defaultValue="Navy knit polo" hint="Shown in your wardrobe" />
      <Field label="Email" type="email" defaultValue="name" error="Enter a full email address" />
      <Switch label="Sounds" checked={settings.sounds} onChange={(sounds) => void store.updateSettings({ sounds })} />
      <Switch label="Haptics" hint="Not on iPhone" checked={settings.haptics} onChange={(haptics) => void store.updateSettings({ haptics })} />
      <Progress value={0.62} label="Sending photos" />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
        {garments.slice(2, 4).map((g) => (
          <div key={g.id}><Thumb src={g.images?.thumb} alt={g.name} /><p className="secondary">{g.name}</p></div>
        ))}
        <div><Skeleton ratio="4 / 5" width="100%" radius={14} /><Skeleton width="70%" height={15} /></div>
      </div>
      <ul style={{ display: "flex", flexWrap: "wrap", gap: 16, padding: 0, listStyle: "none" }} aria-label="Icons">
        {ICON_NAMES.map((n) => <li key={n} title={n}><Icon name={n} /></li>)}
      </ul>
      <Sheet open={open} onClose={() => setOpen(false)} title="Navy knit polo">
        <p className="secondary">Navy, knit polo. Worn in 4 outfits.</p>
        <div style={{ display: "grid", gap: 8, marginTop: 16 }}>
          <Button variant="primary" data-autofocus onClick={() => setOpen(false)}>Wear with this</Button>
          <Button icon="edit">Edit</Button>
        </div>
      </Sheet>
    </div>
  );
}
