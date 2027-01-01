import { useState } from "react";
import { navigate } from "../../app/nav";
import { store, useStore } from "../../data/store";
import type { StyleId } from "../../shared/api";
import type { Occasion } from "../../shared/types";
import { Button } from "../../ui/Button";
import { GetAppSection } from "../../ui/GetApp";
import { Icon, type IconName } from "../../ui/icons";
import { Row, Rows } from "../../ui/Row";
import { Segmented } from "../../ui/Segmented";
import { Sheet } from "../../ui/Sheet";
import { storedPhotos } from "../capture/drafts";
import { Data, DeleteAccount } from "./Data";
import { Legal, type LegalDoc } from "./Legal";
import { STYLES } from "./styles";
import { WeatherPlace } from "./WeatherPlace";

// Stored as dusk and linen; read as Dark and Light.
const THEMES = [{ value: "auto", label: "Auto" }, { value: "dusk", label: "Dark" }, { value: "linen", label: "Light" }] as const;
const STYLE_CHOICES = STYLES.map((s) => ({ value: s.id, label: s.name, hint: s.text }));
const OCCASIONS: { value: Occasion; label: string }[] = [
  { value: "everyday", label: "Everyday" },
  { value: "work", label: "Work" },
  { value: "dinner", label: "Dinner" },
  { value: "event", label: "An event" },
  { value: "travel", label: "Travel" },
];

/** A row that shows its value and opens the choices. */
function Pick<T extends string>({ icon, label, value, options, onChange }: {
  icon: IconName;
  label: string;
  value: T;
  options: readonly { value: T; label: string; hint?: string }[];
  onChange(value: T): void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Row icon={icon} label={label} value={options.find((o) => o.value === value)?.label} aria-haspopup="dialog" onClick={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <div className="rows">
          {options.map((o) => (
            <Row key={o.value} label={o.label} hint={o.hint} chevron={false} aria-pressed={o.value === value}
              data-autofocus={o.value === value || undefined}
              value={o.value === value ? <Icon name="check" /> : undefined}
              onClick={() => {
                onChange(o.value);
                setOpen(false);
              }} />
          ))}
        </div>
      </Sheet>
    </>
  );
}

function LogOut() {
  const pending = useStore((s) => s.pending);
  const unsent = useStore((s) => s.uploads).filter((u) => u.state !== "sent" && u.state !== "duplicate").length;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [drafted, setDrafted] = useState(0);
  const leave = () => {
    setBusy(true);
    void store.signOut();
  };
  const ask = async () => {
    // Photos under review or on the camera's tray are not in the queue, and signing out removes them too.
    const kept = await storedPhotos(store.drafts).catch(() => 0);
    if (!pending && !unsent && !kept) return leave();
    setDrafted(kept);
    setAsking(true);
  };
  const photos = unsent + drafted;
  const lost = [
    pending && `${pending} ${pending === 1 ? "change" : "changes"}`,
    photos && `${photos} ${photos === 1 ? "photo" : "photos"}`,
  ].filter(Boolean).join(" and ");

  return (
    <>
      <Row icon="logout" label="Log out" busy={busy} chevron onClick={() => void ask()} />
      <Sheet open={asking} onClose={() => setAsking(false)} title="Log out now?">
        <div className="acct-stack">
          <p>Not sent yet: {lost}. Logging out now loses them.</p>
          <Button variant="primary" data-autofocus onClick={() => setAsking(false)}>Stay logged in</Button>
          <Button variant="danger" busy={busy} onClick={leave}>Log out anyway</Button>
        </div>
      </Sheet>
    </>
  );
}

/** iPhones cannot vibrate from a web page, and a computer that says it can has nothing to shake. */
const canVibrate = () => typeof navigator.vibrate === "function" && !(typeof matchMedia === "function" && matchMedia("(pointer: fine)").matches);

export function Settings() {
  const me = useStore((s) => s.me);
  const pieces = useStore((s) => s.garments.length);
  const { settings } = me;
  const [doc, setDoc] = useState<LegalDoc | null>(null);
  const set = (patch: Partial<typeof settings>) => void store.updateSettings(patch);

  return (
    <div className="screen screen--narrow settings">
      <header className="screen__head">
        <h1 className="screen-title">Account</h1>
        <p className="meta count">{pieces.toLocaleString("en-GB")} of {me.limits.garments.toLocaleString("en-GB")} pieces</p>
      </header>

      <Rows title="Outfits">
        <Pick<StyleId> icon="today" label="Style" value={me.style ?? "old-money"} options={STYLE_CHOICES} onChange={(v) => void store.setStyle(v)} />
        <Pick icon="calendar" label="Usual occasion" value={settings.occasion} options={OCCASIONS} onChange={(occasion) => set({ occasion })} />
      </Rows>

      <WeatherPlace />

      <Rows title="Appearance and sound">
        <div className="settings__theme">
          <Segmented label="Theme" options={THEMES} value={settings.theme} onChange={(theme) => set({ theme })} />
        </div>
        <Row icon={settings.sounds ? "soundOn" : "soundOff"} label="Sounds" checked={settings.sounds} onChange={(sounds) => set({ sounds })} />
        {canVibrate() && <Row icon="vibrate" label="Haptics" checked={settings.haptics} onChange={(haptics) => set({ haptics })} />}
      </Rows>

      <GetAppSection />

      <Data onLegal={setDoc} />

      {me.admin && (
        <Rows title="Admin">
          <Row icon="people" label="People" chevron onClick={() => navigate("/people")} />
        </Rows>
      )}

      <section className="rows settings__leave" aria-label="Log out or delete">
        <LogOut />
        <DeleteAccount />
      </section>
      <Legal doc={doc} onClose={() => setDoc(null)} />
    </div>
  );
}
