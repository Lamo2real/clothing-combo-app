import { useId, useState, type ReactNode } from "react";
import { store, useStore } from "../../data/store";
import type { StyleId } from "../../shared/api";
import type { Occasion } from "../../shared/types";
import { Button } from "../../ui/Button";
import { GetAppSection } from "../../ui/GetApp";
import { Switch } from "../../ui/Field";
import { Segmented } from "../../ui/Segmented";
import { Sheet } from "../../ui/Sheet";
import { storedPhotos } from "../capture/drafts";
import { Data, DeleteAccount } from "./Data";
import { Legal, type LegalDoc } from "./Legal";
import { STYLES } from "./styles";
import { WeatherPlace } from "./WeatherPlace";

const THEMES = [{ value: "auto", label: "Auto" }, { value: "dusk", label: "Dusk" }, { value: "linen", label: "Linen" }] as const;
const OCCASIONS: Record<Occasion, string> = {
  everyday: "Everyday", work: "Work", dinner: "Dinner", event: "An event", travel: "Travel",
};

function Pick({ label, value, onChange, children }: { label: string; value: string; onChange(v: string): void; children: ReactNode }) {
  const id = useId();
  return (
    <div className="acct-pick">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>
    </div>
  );
}

function SignOut() {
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
      <Button busy={busy} onClick={() => void ask()}>Sign out</Button>
      <Sheet open={asking} onClose={() => setAsking(false)} title="Sign out now?">
        <div className="acct-stack">
          <p>Not sent yet: {lost}. Signing out now loses them.</p>
          <Button variant="primary" data-autofocus onClick={() => setAsking(false)}>Stay signed in</Button>
          <Button variant="danger" busy={busy} onClick={leave}>Sign out anyway</Button>
        </div>
      </Sheet>
    </>
  );
}

export function Settings() {
  const me = useStore((s) => s.me);
  const pieces = useStore((s) => s.garments.length);
  const { settings } = me;
  const [doc, setDoc] = useState<LegalDoc | null>(null);
  const set = (patch: Partial<typeof settings>) => void store.updateSettings(patch);

  return (
    <div className="screen screen--narrow settings">
      <header className="screen__head">
        <h1 className="display">Account</h1>
        <p className="secondary count">{pieces.toLocaleString("en-GB")} of {me.limits.garments.toLocaleString("en-GB")} pieces</p>
      </header>

      <section aria-labelledby="outfits">
        <h2 id="outfits" className="title">Outfits</h2>
        <Pick label="Style" value={me.style ?? "old-money"} onChange={(v) => void store.setStyle(v as StyleId)}>
          {STYLES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Pick>
        <Pick label="Usual occasion" value={settings.occasion} onChange={(v) => set({ occasion: v as Occasion })}>
          {Object.entries(OCCASIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Pick>
      </section>

      <WeatherPlace />

      <section aria-labelledby="look">
        <h2 id="look" className="title">Look and feel</h2>
        <Segmented label="Theme" options={THEMES} value={settings.theme} onChange={(theme) => set({ theme })} />
        <Switch label="Sounds" checked={settings.sounds} onChange={(sounds) => set({ sounds })} />
        <Switch label="Haptics" hint="Not on iPhone" checked={settings.haptics} onChange={(haptics) => set({ haptics })} />
      </section>

      <GetAppSection />

      <Data onLegal={setDoc} />
      <SignOut />
      <DeleteAccount />
      <Legal doc={doc} onClose={() => setDoc(null)} />
    </div>
  );
}
