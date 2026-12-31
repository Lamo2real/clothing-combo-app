// Every piece of the kit on one page (/kit, development and demo only), for looking at it in both themes.
import { useState } from "react";
import { store, useStore } from "../data/store";
import {
  Button, Chip, Field, Icon, ICON_NAMES, IconButton, PressLabel, Progress, Row, Rows, Segmented, Sheet, Skeleton, Switch, Tabs,
  Thumb, toast, toastError, usePressState, WearButton,
} from ".";

const THEMES = [{ value: "auto", label: "Auto" }, { value: "dusk", label: "Dark" }, { value: "linen", label: "Light" }] as const;
const VIEWS = [{ value: "clothes", label: "Clothes" }, { value: "saved", label: "Saved" }] as const;
const FILTERS = ["All", "Tops", "Trousers", "Jackets", "Shoes"];
const soon = () => new Promise<void>((done) => setTimeout(done, 800));
const never = async () => {
  await soon();
  toastError("Not saved. Check your connection");
  return false;
};

export default function Kit() {
  const settings = useStore((s) => s.me.settings);
  const garments = useStore((s) => s.garments);
  const [filter, setFilter] = useState("All");
  const [view, setView] = useState<(typeof VIEWS)[number]["value"]>("clothes");
  const [wearing, setWearing] = useState(false);
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState(false);
  const { state, run } = usePressState();
  return (
    <div className="screen screen--narrow">
      <header className="screen__head">
        <h1 className="screen-title">Kit</h1>
      </header>
      <p className="name">Cream sweater, blue jeans</p>
      <p className="meta">18° and dry · Everyday</p>
      <div className="actions">
        <IconButton icon="back" label="Back" />
        <WearButton wearing={wearing} onClick={() => setWearing(!wearing)} />
        <IconButton icon="next" label="Next" />
      </div>
      <Tabs label="Show" options={VIEWS} value={view} onChange={(next) => setView(next)} />
      <Segmented label="Theme" options={THEMES} value={settings.theme} onChange={(theme) => void store.updateSettings({ theme })} />
      <div className="chips" role="group" aria-label="Filter">
        {FILTERS.map((f) => <Chip key={f} pressed={filter === f} onClick={() => setFilter(f)}>{f}</Chip>)}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button variant="primary" onClick={() => setOpen(true)}>Open sheet</Button>
        <Button onClick={() => void toast("Removed Navy knit polo", { action: { label: "Undo", run: () => void toast("Brought back") }, duration: 60_000 })}>Remove</Button>
        <Button doneLabel="Saved" onClick={soon}>Save</Button>
        <Button onClick={never}>Fail</Button>
        <Button variant="quiet">Skip</Button>
        <Button variant="danger" icon="trash">Delete</Button>
        <Button disabled>Disabled</Button>
        <button type="button" className="btn" data-press="" onClick={() => void run(soon)}><PressLabel state={state} busy="Sending">Send</PressLabel></button>
        <IconButton icon="heart" label="Like" filled />
        <IconButton icon="bookmark" label="Save for later" />
        <IconButton icon="more" label="More" />
      </div>
      <Field label="Name" defaultValue="Navy knit polo" hint="Shown in your wardrobe" />
      <Field label="Email" type="email" defaultValue="name" error="Enter a full email address" />
      <Field label="Password" type={shown ? "text" : "password"} defaultValue="example"
        trailing={<IconButton icon={shown ? "eyeOff" : "eye"} label="Show password" aria-pressed={shown} onClick={() => setShown(!shown)} />} />
      <Rows title="Settings">
        <Row icon="today" label="Style" value="Old money" onClick={() => setOpen(true)} />
        <Row icon="download" label="Get a copy of your data" onClick={soon} />
        <Row icon="info" label="Version" value="1.0" />
        <Switch label="Sounds" checked={settings.sounds} onChange={(sounds) => store.updateSettings({ sounds })} />
        <Row icon="soundOn" label="Haptics" hint="Not on iPhone" checked={settings.haptics} onChange={(haptics) => store.updateSettings({ haptics })} />
        <Row icon="trash" label="Delete" danger onClick={() => setOpen(true)} />
      </Rows>
      <Progress value={0.62} label="Sending photos" />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 1 }}>
        {garments.slice(2, 4).map((g) => <Thumb key={g.id} src={g.images?.thumb} alt={g.name} />)}
        <Skeleton ratio="3 / 4" width="100%" radius={0} />
      </div>
      <ul style={{ display: "flex", flexWrap: "wrap", gap: 16, padding: 0, listStyle: "none" }} aria-label="Icons">
        {ICON_NAMES.map((n) => <li key={n} title={n}><Icon name={n} /></li>)}
        {(["today", "wardrobe", "add", "account", "heart", "bookmark"] as const).map((n) => <li key={`on-${n}`} title={`${n} filled`}><Icon name={n} filled /></li>)}
      </ul>
      <Sheet open={open} onClose={() => setOpen(false)} title="Navy knit polo">
        <Thumb src={garments[2]?.images?.thumb} alt="" />
        <Rows>
          <Row icon="today" label="Wear with this" data-autofocus onClick={() => setOpen(false)} />
          <Row icon="wash" label="Put in the wash" onClick={() => setOpen(false)} />
        </Rows>
      </Sheet>
    </div>
  );
}
