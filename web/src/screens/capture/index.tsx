// Adding clothes, quickly, for hundreds of them: the camera, a bulk import with a review grid, the upload queue and
// "Needs a look". Everything taken is stored on the device at once.
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { navigate, useRoute } from "../../app/nav";
import { useStore } from "../../data/store";
import type { Garment, Slot } from "../../shared/types";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/icons";
import { Progress } from "../../ui/Progress";
import { Row } from "../../ui/Row";
import { Thumb } from "../../ui/Thumb";
import type { Drafts, Kind } from "./drafts";
import { ImportReview, plural } from "./ImportReview";
import { fullMessage, room } from "./limits";
import { part } from "./part";
import { drafts, retakeDrafts, useDrafts } from "./session";
import { Uploads } from "./Uploads";
import "./capture.css";

const Camera = part(() => import("./Camera"));
const CheckSheet = part(() => import("./CheckSheet"));

const KIND_OF: Partial<Record<Slot, Kind>> = { base: "top", mid: "top", outer: "jacket", coat: "jacket", bottom: "trousers", shoes: "shoes" };

const PAGE = 24;
const TILES = 12;
/** Kept here, so that leaving the screen for a moment loses neither. */
const seen = new Set<string>();
const previews = new Map<string, Blob>();

export default function Capture() {
  const me = useStore((s) => s.me);
  const garments = useStore((s) => s.garments);
  const uploads = useStore((s) => s.uploads);
  const online = useStore((s) => s.online);
  const held = useDrafts((s) => s.camera.held.length);
  const current = useDrafts((s) => !!s.camera.current.front);
  const refused = useDrafts((s) => s.refused);
  const notice = useDrafts((s) => s.notice);
  const media = useStore((s) => s.media);
  const reviewing = useDrafts((s) => s.items.length > 0);
  const route = useRoute();
  const [camera, setCamera] = useState<{ drafts: Drafts; title?: string }>();
  const [checking, setChecking] = useState<string | undefined>(route.state.garment);
  const [sheetOpen, setSheetOpen] = useState(!!route.state.garment);
  const library = useRef<HTMLInputElement>(null);

  const left = room(me, garments, uploads, held);
  const full = fullMessage(me, left);
  // Those with something to confirm come first, then those that did not work.
  const failed = garments.filter((g) => g.status === "failed");
  const toCheck = [...garments.filter((g) => g.status === "review"), ...failed];
  // What has reached the server and is not ready yet, then what became ready while this screen was looked at.
  const going = new Set(uploads.filter((u) => u.state !== "sent").map((u) => u.id));
  const preparing = garments.filter((g) => (g.status === "processing" || g.status === "queued") && !going.has(g.id));
  for (const g of preparing) seen.add(g.id);
  // The photo on this device stands in until the server has a picture to show.
  for (const id of previews.keys()) if (!uploads.some((u) => u.id === id) && !preparing.some((g) => g.id === id)) previews.delete(id);
  for (const u of uploads) if (u.preview && (previews.has(u.id) || previews.size < TILES)) previews.set(u.id, u.preview);
  const tiles = [...preparing, ...garments.filter((g) => g.status === "ready" && seen.has(g.id))].slice(0, TILES);
  const recent = garments.filter((g) => g.status === "ready").sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8);
  const [listed, setListed] = useState(PAGE);
  const open = (id: string) => navigate("/wardrobe", { garment: id });
  // The sheet keeps its last item while it closes.
  const subject = garments.find((g) => g.id === checking);

  useEffect(() => {
    void drafts.load();
    Camera.preload();
    CheckSheet.preload();
  }, []);
  const importFiles = (files: File[]) => {
    if (files.length) void drafts.importFiles(files);
  };
  const picked = (e: ChangeEvent<HTMLInputElement>) => {
    importFiles([...(e.target.files ?? [])]);
    e.target.value = "";
  };
  const dropped = (e: DragEvent) => {
    e.preventDefault();
    if (!full) importFiles([...e.dataTransfer.files]);
  };
  const check = (id: string) => {
    setChecking(id);
    setSheetOpen(true);
  };
  const next = () => {
    const at = toCheck.findIndex((g) => g.id === checking);
    const after = [...toCheck.slice(at + 1), ...toCheck.slice(0, Math.max(0, at))].find((g) => g.id !== checking && g.status !== "processing");
    // Once round is enough: "Later" on the last one closes.
    if (after && toCheck.indexOf(after) > at) setChecking(after.id);
    else setSheetOpen(false);
  };
  const retake = (garment: Garment) => {
    setSheetOpen(false);
    const session = retakeDrafts(garment.id, () => setCamera(undefined));
    void session.setKind(KIND_OF[garment.slot] ?? "other");
    setCamera({ drafts: session, title: `Retake ${garment.name}` });
  };

  return (
    <div className="screen screen--narrow capture" onDragOver={(e) => e.preventDefault()} onDrop={dropped}>
      <header className="screen__head">
        <h1 className="screen-title">Add clothes</h1>
      </header>

      <div className="cap-drop">
        <div className="cap-ways">
          <Button
            variant={reviewing ? "outlined" : "primary"}
            icon="camera"
            disabled={!!full}
            aria-label={held || current ? "Carry on with the camera" : undefined}
            onClick={() => setCamera({ drafts })}
          >
            {held || current ? "Carry on" : "Take photos"}
          </Button>
          <Button icon="photos" disabled={!!full} onClick={() => library.current?.click()}>Choose photos</Button>
          <input ref={library} type="file" accept="image/jpeg,image/png" multiple hidden aria-label="Photos from your library" onChange={picked} />
        </div>
        <p className="meta cap-drop__hint">Or drop photos here</p>
      </div>

      {!online && (
        <p className="cap-note" role="status"><Icon name="alert" size={20} />You are offline. Photos upload later</p>
      )}
      {full && <p className="cap-note" role="alert"><Icon name="alert" size={20} />{full}</p>}
      {!full && left.items <= me.limits.garments / 10 && <p className="meta count">Room for {plural(left.items, "more item")}</p>}

      {(notice || refused.length > 0) && (
        <div className="cap-note cap-note--stack" role="alert">
          {notice && <p>{notice}</p>}
          {refused.length > 0 && (
            <ul>
              {refused.slice(0, 5).map((r, i) => <li key={i}><strong>{r.name}</strong>: {r.problem}</li>)}
              {refused.length > 5 && <li>And {refused.length - 5} more that could not be used.</li>}
            </ul>
          )}
          <Button variant="quiet" onClick={() => drafts.dismissProblems()}>Dismiss</Button>
        </div>
      )}

      <ImportReview me={me} left={left} />
      <Uploads />
      {tiles.length > 0 && (
        <section className="cap-section" aria-label="Being prepared">
          {preparing.length > 0 && <p className="meta count" role="status">{plural(preparing.length, "item")} being prepared</p>}
          <ul className="tiles">
            {tiles.map((g) => (
              <li key={g.id} className="tile">
                <button type="button" data-press="" className="tile__open" aria-label={`Open ${g.name}`} onClick={() => open(g.id)}>
                  <Thumb src={g.images?.thumb ?? previews.get(g.id)} alt="" retryKey={media} />
                </button>
                {g.status === "ready"
                  ? <span className="tile__done" role="img" aria-label="Ready"><Icon name="check" size={16} /></span>
                  : <Progress value={g.status === "queued" ? 0.33 : 0.66} label={`Preparing ${g.name}`} />}
              </li>
            ))}
          </ul>
        </section>
      )}
      {toCheck.length > 0 && (
        <div className="cap-rows">
          <Row
            icon="alert"
            label="Needs a look"
            hint={failed.length ? `${failed.length.toLocaleString("en-GB")} did not work` : undefined}
            value={toCheck.length.toLocaleString("en-GB")}
            onClick={() => check(toCheck[0]!.id)}
          />
          <ul className="cap-list" aria-label="Pieces to check">
            {toCheck.slice(0, listed).map((g) => (
              <li key={g.id}>
                <button type="button" data-press="" className="row" aria-haspopup="dialog" onClick={() => check(g.id)}>
                  <span className="cap-mini"><Thumb src={g.images?.thumb ?? g.images?.front} alt="" retryKey={media} /></span>
                  <span className="row__text">
                    {g.name}
                    {g.status === "failed" && <span className="row__hint">Did not work</span>}
                  </span>
                  <span className="row__end"><Icon name="next" size={20} /></span>
                </button>
              </li>
            ))}
          </ul>
          {toCheck.length > listed && <Button variant="quiet" onClick={() => setListed(listed + PAGE)}>Show more</Button>}
        </div>
      )}
      {!toCheck.length && !uploads.length && garments.length > 0 && (
        <div className="cap-rows">
          <Row icon="wardrobe" label="See your wardrobe" onClick={() => navigate("/wardrobe")} />
        </div>
      )}
      {recent.length > 0 && (
        <section className="cap-recent" aria-label="Recently added">
          <h2 className="rows__title">Recently added</h2>
          <ul>
            {recent.map((g) => (
              <li key={g.id}>
                <button type="button" data-press="" className="tile__open" aria-label={`Open ${g.name}`} onClick={() => open(g.id)}>
                  <Thumb src={g.images?.thumb} alt="" retryKey={media} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

        {subject && (
          <CheckSheet
            open={sheetOpen}
            garment={subject}
            position={toCheck.length > 1 && toCheck.includes(subject) ? `${toCheck.indexOf(subject) + 1} of ${toCheck.length}` : undefined}
            onClose={() => setSheetOpen(false)}
            onNext={next}
            onRetake={retake}
          />
        )}
        {camera && (
          <Camera
            drafts={camera.drafts}
            title={camera.title}
            full={camera.drafts === drafts ? full : undefined}
            onClose={() => setCamera(undefined)}
            onLibrary={camera.drafts === drafts ? importFiles : undefined}
            cancels={camera.drafts !== drafts}
          />
        )}
    </div>
  );
}
