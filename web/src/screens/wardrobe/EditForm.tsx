import { useId, useState, type FormEvent, type ReactNode } from "react";
import { navigate } from "../../app/nav";
import { store } from "../../data/store";
import type { Change } from "../../data/store";
import { PALETTE } from "../../engine/palette";
import { templateFor } from "../../scene/templates/styles";
import { subDefaults, TAXONOMY } from "../../engine/taxonomy";
import type { Garment, Pattern, Scale, Slot, Texture } from "../../shared/types";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { toast } from "../../ui/toast";
import { capital, colourName } from "./model";

const SLOT_NAMES: Record<Slot, string> = {
  base: "Tops", mid: "Knitwear and layers", outer: "Jackets", coat: "Coats", bottom: "Trousers",
  shoes: "Shoes", belt: "Belts", watch: "Watches", accessory: "Accessories", socks: "Socks",
};
const PATTERNS: Pattern[] = ["solid", "stripe", "check", "herringbone", "dot", "print", "other"];
const SCALES: Scale[] = ["small", "medium", "large"];
const TEXTURES: Texture[] = [
  "smooth", "pique", "knit", "heavy knit", "hopsack", "linen", "flannel", "tweed", "corduroy", "denim", "wool",
  "heavy wool", "suede", "leather", "silk",
];
const WARMTH = ["Very light", "Light", "Medium", "Warm", "Very warm", "Heaviest"];
const FORMALITY = ["Very casual", "Casual", "Smart casual", "Smart", "Formal"];

const word = (value: string) => (value === "solid" ? "Plain" : value === "pique" ? "Piqué" : capital(value));

function Choice({ label, value, onChange, children, swatch }: {
  label: string;
  value: string;
  onChange(value: string): void;
  children: ReactNode;
  swatch?: string;
}) {
  const id = useId();
  return (
    <div className="wd-choice">
      <label htmlFor={id}>{label}</label>
      <span className="wd-choice__box">
        {swatch && <span className="wd-dot" style={{ background: swatch }} aria-hidden="true" />}
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>
      </span>
    </div>
  );
}

const options = <T extends string>(values: readonly T[]) => values.map((v) => <option key={v} value={v}>{word(v)}</option>);

/** Only the fields that were really changed are sent: a sent field is no longer filled in from the photo. */
export function changes(before: Garment, after: Garment): Change {
  const keys = ["name", "slot", "sub", "hex", "fit", "pattern", "scale", "texture", "warmth", "formality"] as const;
  return Object.fromEntries(keys.filter((k) => before[k] !== after[k] && after[k] !== undefined).map((k) => [k, after[k]])) as Change;
}

/**
 * The 3D picture is drawn for one type, fit and pattern: the type sets the lengths too, not only the shape. When those
 * change on a finished item it is made again, and if that cannot happen now the user is told that the old one is still
 * showing.
 */
async function save(before: Garment, patch: Change): Promise<void> {
  await store.updateGarment(before.id, patch);
  const shape = templateFor(patch.sub ?? before.sub);
  const reshaped = shape !== templateFor(before.sub);
  if (before.status !== "ready" || !before.images?.front || !shape) return;
  if (patch.sub === undefined && patch.fit === undefined && patch.pattern === undefined) return;
  await store.flush();
  // The same shape keeps the points that were right for it.
  const made = await store.bakeWith(before.id, reshaped ? undefined : before.landmarks).catch(() => false);
  if (!made) {
    toast("Your change is saved. The 3D picture still has the old shape until it can be made again.", {
      action: { label: "Update it", run: () => navigate("/add", { garment: before.id }) },
    });
  }
}

export function EditForm({ garment, onDone }: { garment: Garment; onDone(): void }) {
  // What the form opened with. A sync while editing must not turn untouched fields into changes.
  const [before] = useState(garment);
  const [draft, setDraft] = useState(garment);
  const set = (patch: Partial<Garment>) => setDraft((d) => ({ ...d, ...patch }));
  const fits = subDefaults(draft.sub)?.fits ?? [];
  const measured = PALETTE.every((p) => p.hex.toLowerCase() !== before.hex.toLowerCase());
  const colour = PALETTE.find((p) => p.hex.toLowerCase() === draft.hex.toLowerCase())?.hex ?? draft.hex;

  const type = (sub: string) => {
    const d = subDefaults(sub)!;
    const fit = !d.fits.length ? "straight" : d.fits.includes(draft.fit) ? draft.fit : d.fits[0]!;
    set({ sub, slot: d.slot, warmth: d.warmth, formality: d.formality, texture: d.texture, fit });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const name = draft.name.trim();
    if (!name) return;
    const patch = changes(before, { ...draft, name });
    if (Object.keys(patch).length) void save(before, patch);
    onDone();
  };

  return (
    <form className="wd-edit" onSubmit={submit}>
      <Field label="Name" value={draft.name} maxLength={80} required autoComplete="off" onChange={(e) => set({ name: e.target.value })} />
      <Choice label="Type" value={draft.sub} onChange={type}>
        {!subDefaults(draft.sub) && <option value={draft.sub}>{capital(draft.sub)}</option>}
        {(Object.keys(SLOT_NAMES) as Slot[]).map((slot) => (
          <optgroup key={slot} label={SLOT_NAMES[slot]}>{options(TAXONOMY.filter((t) => t.slot === slot).map((t) => t.sub))}</optgroup>
        ))}
      </Choice>
      <Choice label="Colour" value={colour} swatch={draft.hex} onChange={(hex) => set({ hex: hex.toLowerCase() })}>
        {measured && <option value={before.hex}>As photographed ({colourName(before.hex, before.sub)})</option>}
        {PALETTE.map((p) => <option key={p.name} value={p.hex}>{capital(p.name)}</option>)}
      </Choice>
      <div className="wd-edit__pair">
        {fits.length > 0 && (
          <Choice label="Fit" value={draft.fit} onChange={(fit) => set({ fit: fit as Garment["fit"] })}>
            {!fits.includes(draft.fit) && <option value={draft.fit}>{capital(draft.fit)}</option>}
            {options(fits)}
          </Choice>
        )}
        <Choice label="Fabric" value={draft.texture} onChange={(texture) => set({ texture: texture as Texture })}>
          {options(TEXTURES)}
        </Choice>
        <Choice label="Pattern" value={draft.pattern} onChange={(pattern) => set({ pattern: pattern as Pattern })}>
          {options(PATTERNS)}
        </Choice>
        {draft.pattern !== "solid" && (
          <Choice label="Pattern size" value={draft.scale ?? "medium"} onChange={(scale) => set({ scale: scale as Scale })}>
            {options(SCALES)}
          </Choice>
        )}
        <Choice label="Warmth" value={String(draft.warmth)} onChange={(v) => set({ warmth: Number(v) })}>
          {WARMTH.map((w, i) => <option key={w} value={i}>{w}</option>)}
        </Choice>
        <Choice label="Dressiness" value={String(draft.formality)} onChange={(v) => set({ formality: Number(v) })}>
          {FORMALITY.map((f, i) => <option key={f} value={i + 1}>{f}</option>)}
        </Choice>
      </div>
      <div className="wd-edit__actions">
        <Button onClick={onDone}>Cancel</Button>
        <Button variant="primary" type="submit">Save</Button>
      </div>
    </form>
  );
}
