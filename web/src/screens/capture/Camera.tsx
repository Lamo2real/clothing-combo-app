// The full-screen camera: front, back, a side for shoes, next item. The preview is the camera's own picture, with no
// filter over it, so colours stay true.
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import { ulid } from "../../data/util";
import { Button, IconButton } from "../../ui/Button";
import { haptic } from "../../ui/feedback";
import { Chip } from "../../ui/Field";
import { reducedMotion, spring } from "../../ui/motion";
import { trapTab } from "../../ui/Sheet";
import { Thumb } from "../../ui/Thumb";
import { KINDS, nextSide, type Drafts, type Held, type Kind, type Shot, type Side } from "./drafts";
import { readPhoto } from "./files";
import { Guide } from "./guides";
import { useDrafts } from "./session";

const KIND_LABELS: Record<Kind, string> = { top: "Top", jacket: "Jacket", trousers: "Trousers", shoes: "Shoes", other: "Other" };
const SIDE_LABELS: Record<Side, string> = { front: "Front", back: "Back", side: "Side" };
const SKIP_LABELS: Record<Side, string> = { front: "", back: "Skip back", side: "Skip side" };

type Status = "starting" | "live" | "refused" | "none" | "busy" | "unavailable" | "stopped";
const PROBLEMS: Record<Exclude<Status, "live" | "starting">, string> = {
  refused: "Camera access was refused. Allow it in your browser settings, or add photos another way.",
  none: "No camera was found. Add photos another way.",
  busy: "Another app is using the camera. Close it and try again.",
  unavailable: "The camera is not available in this browser. Add photos another way.",
  stopped: "The camera stopped.",
};
const problemOf = (e: unknown): Status => {
  const name = e instanceof Error || e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "refused";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "none";
  if (name === "NotReadableError" || name === "AbortError") return "busy";
  return "unavailable";
};

/** Runs while the camera is on screen and the app is in front. */
function useCameraStream() {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>("starting");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let stream: MediaStream | undefined;
    let gone = false;
    const stop = () => {
      stream?.getTracks().forEach((t) => t.stop());
      if (video.current) video.current.srcObject = null;
    };
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setStatus("unavailable");
      try {
        const found = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 2048 }, height: { ideal: 1536 } },
          audio: false,
        });
        if (gone || document.visibilityState === "hidden") return found.getTracks().forEach((t) => t.stop());
        stream = found;
        found.getTracks().forEach((t) => t.addEventListener("ended", () => !gone && setStatus("stopped")));
        const el = video.current!;
        // The shutter opens with the first frame, not before: there is nothing to take until then.
        const live = () => !gone && setStatus("live");
        el.addEventListener("loadedmetadata", live, { once: true });
        el.srcObject = found;
        void el.play()?.catch(() => undefined);
        if (el.videoWidth) live();
      } catch (e) {
        if (!gone) setStatus(problemOf(e));
      }
    };
    // The camera light goes out when the app is put away.
    const seen = () => {
      stop();
      stream = undefined;
      setStatus("starting");
      if (document.visibilityState !== "hidden") void start();
    };
    void start();
    document.addEventListener("visibilitychange", seen);
    return () => {
      gone = true;
      stop();
      document.removeEventListener("visibilitychange", seen);
    };
  }, [attempt]);
  const retry = () => {
    setStatus("starting");
    setAttempt((n) => n + 1);
  };
  return { video, status, retry };
}

/** The frame as a JPEG, exactly as the camera sees it. */
function grab(video: HTMLVideoElement): Promise<Blob> {
  const canvas = Object.assign(document.createElement("canvas"), { width: video.videoWidth, height: video.videoHeight });
  return new Promise((resolve, reject) => {
    if (!canvas.width) return reject(new Error("no picture yet"));
    canvas.getContext("2d")!.drawImage(video, 0, 0);
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode failed"))), "image/jpeg", 0.92);
  });
}

/** The taken picture flashes once, shrinks and flies to the tray. */
function Flight({ photo, onDone }: { photo: Blob; onDone(): void }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = ref.current!;
    const url = URL.createObjectURL(photo);
    img.src = url;
    const tray = document.querySelector(".cam__tray")?.getBoundingClientRect();
    const from = img.getBoundingClientRect();
    const to = tray && from.width
      ? { x: tray.left + 28 - (from.left + from.width / 2), y: tray.top + 32 - (from.top + from.height / 2), scale: 0.12, opacity: 0 }
      : { opacity: 0 };
    void spring(img, to, { from: { scale: reducedMotion() ? 1 : 0.92, opacity: 1 } }).then(onDone);
    // A spring can be left unfinished in a hidden tab.
    const timer = setTimeout(onDone, 900);
    return () => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    };
    // onDone is new on every render but always does the same thing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo]);
  return (
    <>
      <img ref={ref} className="cam__flight" alt="" />
      <span className="cam__flash" aria-hidden="true" />
    </>
  );
}

export default function Camera({ drafts, title = "Add clothes", full, onClose, onLibrary, cancels }: {
  drafts: Drafts;
  title?: string;
  /** Why nothing more can be added. */
  full?: string;
  onClose(): void;
  onLibrary?(files: File[]): void;
  /** A retake: closing drops what was taken, and only Done uses it. */
  cancels?: boolean;
}) {
  const camera = useDrafts((s) => s.camera, drafts);
  const notice = useDrafts((s) => s.notice, drafts);
  const { video, status, retry } = useCameraStream();
  const root = useRef<HTMLDivElement>(null);
  const shutter = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [flight, setFlight] = useState<{ photo: Blob; n: number }>();
  const [open, setOpen] = useState<string>();
  const [again, setAgain] = useState<{ id: string; side: Side }>();

  const side = again?.side ?? nextSide(camera) ?? "front";
  const item = camera.held.find((h) => h.id === open);
  const starting = side === "front" && !again;
  const blocked = starting ? full : undefined;

  useEffect(() => {
    void drafts.load();
    const before = document.activeElement as HTMLElement | null;
    const app = document.getElementById("root");
    if (app) app.inert = true;
    document.documentElement.classList.add("no-scroll");
    root.current?.focus();
    // A sheet still closing behind us gives focus back to the page: take it again.
    const keep = (e: FocusEvent) => {
      const to = e.target as Element;
      if (!root.current || root.current.contains(to) || to.closest(".toaster")) return;
      if (app) app.inert = true;
      root.current.focus();
    };
    document.addEventListener("focusin", keep);
    return () => {
      document.removeEventListener("focusin", keep);
      if (app) app.inert = false;
      document.documentElement.classList.remove("no-scroll");
      before?.focus?.({ preventScroll: true });
    };
  }, [drafts]);
  useEffect(() => {
    if (status === "live") shutter.current?.focus();
  }, [status]);

  const take = useCallback(
    async (file: Blob, name: string) => {
      setBusy(true);
      setProblem(undefined);
      try {
        const read = await readPhoto(file, name, Date.now());
        if ("problem" in read) return setProblem(read.problem);
        const shot: Shot = { id: ulid(), blob: file, thumb: read.thumb, name, time: Date.now() };
        setFlight((f) => ({ photo: read.thumb, n: (f?.n ?? 0) + 1 }));
        haptic("captured");
        if (again) {
          drafts.retake(again.id, again.side, shot);
          setAgain(undefined);
        } else await drafts.shoot(shot);
      } finally {
        setBusy(false);
      }
    },
    [again, drafts],
  );
  const shootVideo = async () => {
    if (busy || blocked) return;
    setBusy(true);
    try {
      await take(await grab(video.current!), "camera.jpg");
    } catch {
      setProblem("That photo did not work. Try again.");
      setBusy(false);
    }
  };
  const picked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void take(file, file.name);
  };
  const finish = () => {
    onClose();
    void drafts.done();
  };
  // Adding never throws a photo away.
  const close = cancels ? onClose : finish;

  const step = again ? `Retake ${SIDE_LABELS[side].toLowerCase()}` : SIDE_LABELS[side];
  return createPortal(
    <div
      ref={root}
      className="cam"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          if (item) setOpen(undefined);
          else close();
        } else trapTab(e, root.current!);
      }}
    >
      <header className="cam__top">
        <IconButton icon="close" label="Close camera" onClick={close} />
        <p className="cam__step" role="status">
          <strong>{step}</strong>
          <span>{camera.held.length ? `${camera.held.length} on the tray` : "Lay it flat in daylight"}</span>
        </p>
        <Button variant="quiet" onClick={finish}>Done</Button>
      </header>
      <div className="cam__kinds chips" role="group" aria-label="Outline">
        {KINDS.map((k) => (
          <Chip key={k} pressed={camera.kind === k} onClick={() => void drafts.setKind(k)}>{KIND_LABELS[k]}</Chip>
        ))}
      </div>

      <div className="cam__stage">
        <video ref={video} muted playsInline autoPlay aria-label="Camera preview" />
        {status === "live" && <Guide kind={camera.kind} side={side} />}
        {status === "starting" && <p className="cam__message">We use the camera only to photograph your clothes.</p>}
        {status !== "live" && status !== "starting" && (
          <div className="cam__message" role="alert">
            <p>{PROBLEMS[status]}</p>
            {(status === "stopped" || status === "busy" || status === "refused") && <Button onClick={retry}>Try again</Button>}
            <label className="btn btn--outlined cam__file">
              Use the phone camera
              <input type="file" accept="image/jpeg,image/png" capture="environment" className="visually-hidden" disabled={!!blocked} onChange={picked} />
            </label>
            {onLibrary && (
              <label className="btn btn--outlined cam__file">
                Choose from library
                <input type="file" accept="image/jpeg,image/png" multiple className="visually-hidden" onChange={(e) => {
                  const files = [...(e.target.files ?? [])];
                  if (!files.length) return;
                  close();
                  onLibrary(files);
                }} />
              </label>
            )}
          </div>
        )}
        {flight && <Flight key={flight.n} photo={flight.photo} onDone={() => setFlight(undefined)} />}
      </div>

      {(blocked || problem || notice) && <p className="cam__problem" role="alert">{blocked ?? problem ?? notice}</p>}

      <ul className="cam__tray" aria-label="Taken">
        {camera.current.front && !again && (
          <li>
            <button type="button" className="cam__shot cam__shot--now" aria-label="Take the front again" onClick={() => drafts.redoFront()}>
              <Thumb src={camera.current.front.thumb} alt="" />
              <span aria-hidden="true"><span className="cam__redo">Redo</span></span>
            </button>
          </li>
        )}
        {[...camera.held].reverse().map((h, i) => (
          <li key={h.id}>
            <button type="button" className="cam__shot" aria-label={`Item ${camera.held.length - i}: retake or remove`} onClick={() => setOpen(h.id)}>
              <Thumb src={h.front.thumb} alt="" />
              {h.back && <Thumb src={h.back.thumb} alt="" />}
            </button>
          </li>
        ))}
      </ul>
      <div className="cam__bar">
        <button
          ref={shutter}
          type="button"
          className="cam__shutter"
          aria-label={`Take ${SIDE_LABELS[side].toLowerCase()} photo`}
          disabled={status !== "live" || !!blocked}
          aria-busy={busy || undefined}
          onClick={() => void shootVideo()}
        />
        <div className="cam__skip">
          {!again && SKIP_LABELS[side] && <Button onClick={() => void drafts.skip()}>{SKIP_LABELS[side]}</Button>}
          {again && <Button onClick={() => setAgain(undefined)}>Cancel</Button>}
        </div>
      </div>

      {item && (
        <HeldPanel
          item={item}
          onClose={() => setOpen(undefined)}
          onRetake={(s) => {
            setAgain({ id: item.id, side: s });
            setOpen(undefined);
          }}
          onRemove={() => {
            drafts.removeHeld(item.id);
            setOpen(undefined);
          }}
        />
      )}
    </div>,
    document.body,
  );
}

function HeldPanel({ item, onClose, onRetake, onRemove }: { item: Held; onClose(): void; onRetake(side: Side): void; onRemove(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const sides = (["front", "back", "side"] as const).filter((s) => s !== "side" || item.side);
  return (
    <div ref={ref} className="cam__panel" role="group" aria-label="Item on the tray" tabIndex={-1}>
      <span className="cam__grip" aria-hidden="true" />
      <ul className="cam__sides">
        {sides.map((s) => (
          <li key={s}>
            <Thumb src={item[s]?.thumb} alt={item[s] ? `${SIDE_LABELS[s]} photo` : `No ${s} photo`} />
            <Button onClick={() => onRetake(s)}>{item[s] ? "Retake" : "Add"} {s}</Button>
          </li>
        ))}
      </ul>
      <div className="cam__panel-actions">
        <Button variant="danger" icon="trash" onClick={onRemove}>Remove item</Button>
        <Button variant="primary" onClick={onClose}>Keep it</Button>
      </div>
    </div>
  );
}
