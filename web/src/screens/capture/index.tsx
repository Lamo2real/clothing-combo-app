// Adding clothes, quickly, for hundreds of them: the camera, a bulk import with a review grid, the upload queue and
// "Check these". Everything taken is stored on the device at once.
import { lazy, Suspense, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { navigate, useRoute } from "../../app/nav";
import { store, useStore } from "../../data/store";
import type { Garment, Slot } from "../../shared/types";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/icons";
import { Thumb } from "../../ui/Thumb";
import type { Drafts, Kind } from "./drafts";
import { ImportReview, plural } from "./ImportReview";
import { fullMessage, room } from "./limits";
import { drafts, retakeDrafts, useDrafts } from "./session";
import { Uploads } from "./Uploads";
import "./capture.css";

const Camera = lazy(() => import("./Camera"));
const CheckSheet = lazy(() => import("./CheckSheet"));

const CHECK_PAGE = 24;
const KIND_OF: Partial<Record<Slot, Kind>> = { base: "top", mid: "top", outer: "jacket", coat: "jacket", bottom: "trousers", shoes: "shoes" };

export default function Capture() {
  const me = useStore((s) => s.me);
  const garments = useStore((s) => s.garments);
  const uploads = useStore((s) => s.uploads);
  const online = useStore((s) => s.online);
  const media = useStore((s) => s.media);
  const held = useDrafts((s) => s.camera.held.length);
  const current = useDrafts((s) => !!s.camera.current.front);
  const refused = useDrafts((s) => s.refused);
  const notice = useDrafts((s) => s.notice);
  const route = useRoute();
  const [camera, setCamera] = useState<{ drafts: Drafts; title?: string }>();
  const [checking, setChecking] = useState<string | undefined>(route.state.garment);
  const [sheetOpen, setSheetOpen] = useState(!!route.state.garment);
  const [shown, setShown] = useState(CHECK_PAGE);
  const library = useRef<HTMLInputElement>(null);

  const left = room(me, garments, uploads, held);
  const full = fullMessage(me, left);
  const toCheck = garments.filter((g) => g.status === "review" || g.status === "failed");
  const preparing = garments.filter((g) => g.status === "processing").length;
  // The sheet keeps its last item while it closes.
  const subject = garments.find((g) => g.id === checking);

  useEffect(() => {
    void drafts.load();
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
        <h1 className="display">Add clothes</h1>
        <p className="secondary">Lay each piece flat in daylight, on a plain floor of another colour.</p>
      </header>

      {!online && (
        <p className="cap-note" role="status"><Icon name="alert" size={20} />You are offline. Photos are kept on this device and upload later.</p>
      )}
      {full && <p className="cap-note" role="alert"><Icon name="alert" size={20} />{full}</p>}
      {!full && left.items <= me.limits.garments / 10 && <p className="caption count">Room for {plural(left.items, "more item")}.</p>}

      <div className="cap-ways">
        <Button variant="primary" icon="camera" disabled={!!full} onClick={() => setCamera({ drafts })}>
          {held || current ? "Carry on with the camera" : "Use camera"}
        </Button>
        <Button icon="photos" disabled={!!full} onClick={() => library.current?.click()}>Choose from library</Button>
        <input ref={library} type="file" accept="image/jpeg,image/png" multiple hidden aria-label="Photos from your library" onChange={picked} />
      </div>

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
      {preparing > 0 && <p className="secondary count" role="status">{plural(preparing, "item")} being prepared.</p>}

      {toCheck.length > 0 && (
        <section className="cap-section" aria-labelledby="check-title">
          <header className="cap-section__head">
            <h2 id="check-title" className="title">Check these</h2>
            <p className="secondary count">{plural(toCheck.length, "item")}</p>
          </header>
          <Button onClick={() => check(toCheck[0]!.id)}>Check them one by one</Button>
          <ul className="check-grid">
            {toCheck.slice(0, shown).map((g) => (
              <li key={g.id}>
                <button type="button" className="check-grid__item" onClick={() => check(g.id)}>
                  <Thumb src={g.images?.thumb ?? g.images?.front} alt="" retryKey={media} onError={() => void store.renewImages()} />
                  <span>{g.name}</span>
                  {g.status === "failed" && <span className="caption cap-problem">Did not work</span>}
                </button>
              </li>
            ))}
          </ul>
          {toCheck.length > shown && <Button onClick={() => setShown(shown + CHECK_PAGE)}>Show more</Button>}
        </section>
      )}

      {!toCheck.length && !uploads.length && garments.length > 0 && (
        <Button variant="quiet" onClick={() => navigate("/wardrobe")}>See your wardrobe</Button>
      )}

      <Suspense fallback={null}>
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
      </Suspense>
    </div>
  );
}
