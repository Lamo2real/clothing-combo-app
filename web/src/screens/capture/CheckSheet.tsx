// "Needs a look": what was found, on one sheet. One tap confirms the type, colour, fit, fabric and points.
import { useEffect, useId, useState } from "react";
import { Failure } from "../../data/http";
import { store, useStore, type Change, type Points } from "../../data/store";
import { NO_BAKER } from "../../data/util";
import { nearestPalette, offPalette } from "../../engine/color";
import { PALETTE } from "../../engine/palette";
import { subDefaults, TAXONOMY } from "../../engine/taxonomy";
import type { Garment, Slot, Texture } from "../../shared/types";
import { Button } from "../../ui/Button";
import { Choice } from "../../ui/Choice";
import { Icon } from "../../ui/icons";
import { Row } from "../../ui/Row";
import { Segmented, Tabs } from "../../ui/Segmented";
import { Sheet } from "../../ui/Sheet";
import { Thumb } from "../../ui/Thumb";
import { toast } from "../../ui/toast";
import { PointEditor } from "./Points";
import { shapeFor, type Shape } from "./shapes";

const SLOT_LABELS: Record<Slot, string> = {
  base: "Tops", mid: "Layers", outer: "Jackets", coat: "Coats", bottom: "Trousers", shoes: "Shoes", belt: "Belts",
  watch: "Watches", accessory: "Accessories", socks: "Socks",
};
const FABRICS: Texture[] = [
  "smooth", "pique", "knit", "heavy knit", "hopsack", "linen", "flannel", "tweed", "corduroy", "denim", "wool",
  "heavy wool", "suede", "leather", "silk",
];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const autoName = (hex: string, sub: string) => cap(`${nearestPalette(hex, sub).entry.name} ${sub}`);

type Fields = Pick<Garment, "sub" | "hex" | "fit" | "texture">;

/** What changed, including what follows from a new type. A name the app made up follows along. */
export function changes(garment: Garment, fields: Fields): Change {
  const patch: Change = {};
  const info = subDefaults(fields.sub);
  if (fields.sub !== garment.sub && info) {
    Object.assign(patch, { sub: info.sub, slot: info.slot, formality: info.formality, warmth: info.warmth });
    if (garment.name === "New item" || garment.name === "New piece" || garment.name.toLowerCase().endsWith(garment.sub)) {
      patch.name = autoName(fields.hex, info.sub);
    }
  }
  if (fields.hex.toLowerCase() !== garment.hex.toLowerCase()) patch.hex = fields.hex;
  if (fields.fit !== garment.fit) patch.fit = fields.fit;
  if (fields.texture !== garment.texture) patch.texture = fields.texture;
  return patch;
}

const SIDES = ["front", "back"] as const;
type PhotoSide = (typeof SIDES)[number];

/** Points to start from for each photo: the saved ones, else the baker's guess, else the shape's own. */
function usePoints(garment: Garment, sub: string, fit: Garment["fit"]) {
  const [shapes, setShapes] = useState<Partial<Record<PhotoSide, Shape>>>();
  const [points, setPoints] = useState<Points>({});
  const front = garment.images?.front;
  const back = garment.images?.back;
  // Until the points for this very type, fit and photos are in, the old ones are not to be confirmed.
  const wanted = [garment.id, sub, fit, front, back].join(" ");
  const [loaded, setLoaded] = useState("");
  useEffect(() => {
    let gone = false;
    const run = async () => {
      const same = sub === garment.sub && fit === garment.fit;
      const [shape, guess] = await Promise.all([
        shapeFor({ sub, fit }).catch(() => undefined),
        // A guess is made for the saved type, so it does not fit a corrected one.
        same && front ? store.guessPoints(garment.id).catch((): Points => ({})) : Promise.resolve<Points>({}),
      ]);
      if (gone) return;
      const next: Points = {};
      for (const side of SIDES) {
        if (!garment.images?.[side]) continue;
        // An item waiting for a check may have new photos, which the saved points do not belong to.
        const saved = same ? garment.landmarks?.[side] : undefined;
        const start = (garment.status === "review" ? guess[side] ?? saved : saved ?? guess[side]) ?? shape?.sides[side]?.points;
        if (start) next[side] = start;
      }
      setShapes(shape?.sides ?? {});
      setPoints(next);
      setLoaded(wanted);
    };
    void run();
    return () => {
      gone = true;
    };
    // Sync replaces the garment object often; only a new type, fit or photo starts the points over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [garment.id, sub, fit, front, back]);
  return { shapes, points, setPoints, loading: loaded !== wanted };
}

export interface CheckProps {
  open: boolean;
  garment: Garment;
  /** "2 of 12". */
  position?: string;
  onClose(): void;
  onNext(): void;
  onRetake(garment: Garment): void;
}

/** Reasons that only repeat that there is something to check, which the sheet already says. */
const SAYS_NOTHING = /^(We are not sure about this one|Check the points)/;

export default function CheckSheet(props: CheckProps) {
  const title = props.garment.status === "failed" ? "This one did not work" : "Check this one";
  return (
    <Sheet open={props.open} onClose={props.onClose} title={props.position ? `${title} · ${props.position}` : title}>
      <Check key={props.garment.id} {...props} />
    </Sheet>
  );
}

function Check({ garment, onNext, onRetake }: CheckProps) {
  const id = useId();
  const online = useStore((s) => s.online);
  const media = useStore((s) => s.media);
  const [edits, setEdits] = useState<Partial<Fields>>({});
  const fields: Fields = {
    sub: edits.sub ?? garment.sub, hex: (edits.hex ?? garment.hex).toLowerCase(), fit: edits.fit ?? garment.fit,
    texture: edits.texture ?? garment.texture,
  };
  const edit = (next: Partial<Fields>) => setEdits((e) => ({ ...e, ...next }));
  const { shapes, points, setPoints, loading } = usePoints(garment, fields.sub, fields.fit);
  const [side, setSide] = useState<PhotoSide>("front");
  const [choosingColour, setChoosingColour] = useState(false);
  const [problem, setProblem] = useState<string>();

  const remove = () => {
    const undo = store.deleteGarment(garment.id);
    toast(`${garment.name} removed`, { action: { label: "Undo", run: () => void undo() }, closed: undo.hold() });
    onNext();
  };

  /** False when it did not work: the button nudges. */
  const confirm = async () => {
    setProblem(undefined);
    let kept = "";
    try {
      const patch = changes(garment, fields);
      if (Object.keys(patch).length) {
        await store.updateGarment(garment.id, patch);
        await store.flush();
        kept = "Your changes are saved. ";
      }
      if (!garment.images?.front) return onNext();
      if (await store.bakeWith(garment.id, points)) onNext();
      else {
        setProblem(`${kept}The points did not work. Move them and try again.`);
        return false;
      }
    } catch (e) {
      const offline = !store.getState().online || e instanceof TypeError;
      const why = offline ? "No connection. Try again when you are online."
        : e instanceof Failure || e instanceof Error ? e.message : "That did not work. Try again.";
      // Without a baker the type, colour, fit and fabric still count; only the 3D picture waits.
      const waits = why === NO_BAKER ? " This piece waits under Needs a look until it can." : "";
      setProblem(`${kept}${why}${waits}`);
      return false;
    }
  };

  const actions = (
    <div>
      <Row icon="camera" label="Retake photos" onClick={() => onRetake(garment)} />
      <Row icon="trash" label="Delete" danger onClick={remove} />
    </div>
  );

  if (garment.status === "failed") {
    return (
      <div className="check">
        <div className="check__photo"><Thumb src={garment.images?.thumb ?? garment.images?.front} alt={garment.name} retryKey={media} /></div>
        <p>{garment.problem ?? "This photo could not be processed."}</p>
        {actions}
        <div className="check__confirm">
          <div className="cap-row">
            <Button onClick={onNext}>Later</Button>
            <Button
              variant="primary"
              icon="retry"
              onClick={() => {
                const asked = store.retryGarment(garment.id);
                onNext();
                return asked;
              }}
            >
              Try again
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const url = garment.images?.[side];
  const sidePoints = points[side];
  const info = subDefaults(fields.sub);
  const measured = garment.hex.toLowerCase();
  const colours = [
    { name: "as photographed", hex: measured },
    ...PALETTE.map((p) => ({ name: p.name, hex: p.hex.toLowerCase() })).filter((p) => p.hex !== measured),
  ];
  const slots = [...new Set(TAXONOMY.map((t) => t.slot))];
  const colourName = fields.hex === measured ? "as photographed" : nearestPalette(fields.hex, fields.sub).entry.name;

  return (
    <div className="check">
      {garment.problem && !SAYS_NOTHING.test(garment.problem) && <p className="meta">{garment.problem}</p>}
      {garment.images?.back && (
        <Tabs<PhotoSide>
          label="Photo"
          options={[{ value: "front", label: "Front" }, { value: "back", label: "Back" }] as const}
          value={side}
          onChange={setSide}
        />
      )}
      <div className="check__photo">
        {url && sidePoints && (
          <PointEditor
            key={side}
            src={url}
            points={sidePoints}
            outline={shapes?.[side]?.outline ?? []}
            onChange={(next) => setPoints((p) => ({ ...p, [side]: next }))}
            onError={() => void store.renewImages()}
          />
        )}
        {(!url || !sidePoints) && <Thumb src={url ?? garment.images?.thumb} alt={garment.name} retryKey={media} />}
      </div>
      {url && loading && <p className="meta" role="status">Finding the points</p>}
      {url && sidePoints && (
        <p className="meta">Drag each point onto its place. Left is the wearer&apos;s left.</p>
      )}

      <div>
        <Choice
          label="Type"
          value={fields.sub}
          onChange={(value) => {
            const next = subDefaults(value)!;
            edit({
              sub: next.sub,
              texture: next.sub === garment.sub ? garment.texture : next.texture,
              fit: !next.fits.length ? "straight" : next.fits.includes(fields.fit) ? fields.fit : next.fits[0]!,
            });
          }}
        >
          {!info && <option value={fields.sub}>{cap(fields.sub)}</option>}
          {slots.map((slot) => (
            <optgroup key={slot} label={SLOT_LABELS[slot]}>
              {TAXONOMY.filter((t) => t.slot === slot).map((t) => <option key={t.sub} value={t.sub}>{cap(t.sub)}</option>)}
            </optgroup>
          ))}
        </Choice>
        <button type="button" data-press="" className="row" aria-expanded={choosingColour} aria-controls={`${id}-colours`}
          onClick={() => setChoosingColour(!choosingColour)}>
          <span className="row__text">Colour</span>
          <span className="dot" style={{ background: fields.hex }} aria-hidden="true" />
          <span className="row__value">{cap(colourName)}</span>
          <span className="row__end"><Icon name={choosingColour ? "up" : "down"} size={20} /></span>
        </button>
        <div id={`${id}-colours`} className="swatches" role="group" aria-label="Colour" hidden={!choosingColour}>
          {colours.map((c) => (
            <button
              key={c.name}
              type="button"
              className="swatch"
              style={{ backgroundColor: c.hex }}
              aria-label={cap(c.name)}
              title={cap(c.name)}
              aria-pressed={c.hex === fields.hex}
              onClick={() => edit({ hex: c.hex })}
            />
          ))}
          <input type="color" className="swatch swatch--pick" aria-label="Another colour" value={fields.hex} onChange={(e) => edit({ hex: e.target.value })} />
        </div>
        {offPalette(fields.hex, fields.sub) && (
          <p className="meta">
            The palette has nothing close to this colour, so outfits treat it as {nearestPalette(fields.hex, fields.sub).entry.name}. Pick a nearer colour if the photo got it wrong.
          </p>
        )}
        <Choice label="Fabric" value={fields.texture} onChange={(texture) => edit({ texture: texture as Texture })}>
          {FABRICS.map((f) => <option key={f} value={f}>{cap(f)}</option>)}
        </Choice>
      </div>

      {!!info?.fits.length && (
        <div className="field">
          <span className="check__label">Fit</span>
          <Segmented
            label="Fit"
            options={[...new Set([...info.fits, fields.fit])].map((f) => ({ value: f, label: cap(f) }))}
            value={fields.fit}
            onChange={(fit) => edit({ fit })}
          />
        </div>
      )}

      {actions}
      <div className="check__confirm">
        {problem && <p className="cap-problem" role="alert">{problem}</p>}
        {!online && !problem && <p className="meta">You are offline. Changes to the details are saved and sent later.</p>}
        <div className="cap-row">
          <Button onClick={onNext}>Later</Button>
          <Button variant="primary" disabled={!!url && loading} onClick={confirm}>Looks right</Button>
        </div>
      </div>
    </div>
  );
}
