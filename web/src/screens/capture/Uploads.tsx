// What is on its way to the server. Hundreds may be waiting: only a few are drawn, and every problem.
import { useEffect, useRef, useState } from "react";
import { store, useStore, type UploadView } from "../../data/store";
import { Button } from "../../ui/Button";
import { haptic } from "../../ui/feedback";
import { Progress } from "../../ui/Progress";
import { Thumb } from "../../ui/Thumb";
import { plural } from "./ImportReview";

const SHOWN = 8;
const PROBLEMS_SHOWN = 30;

export function Uploads() {
  const uploads = useStore((s) => s.uploads);
  const garments = useStore((s) => s.garments);
  const online = useStore((s) => s.online);
  const media = useStore((s) => s.media);

  const going = uploads.filter((u) => u.state === "waiting" || u.state === "uploading");
  const problems = uploads.filter((u) => u.state === "failed" || u.state === "duplicate");
  // The largest the queue has been since it was last empty, for one bar over the whole lot.
  const [total, setTotal] = useState(0);
  if (going.length > total || (!going.length && total)) setTotal(going.length);
  const busy = useRef(false);
  useEffect(() => {
    if (busy.current && !going.length && !problems.length) haptic("uploaded");
    busy.current = going.length > 0;
  }, [going.length, problems.length]);

  if (!going.length && !problems.length) return null;
  const done = Math.max(0, total - going.length) + going.reduce((sum, u) => sum + u.progress, 0);
  const failed = problems.filter((u) => u.state === "failed");
  const repeats = problems.filter((u) => u.state === "duplicate");

  const tile = (u: UploadView) => {
    const twin = u.duplicateOf ? garments.find((g) => g.id === u.duplicateOf) : undefined;
    const replaced = u.replaces ? garments.find((g) => g.id === u.replaces) : undefined;
    return (
      <li key={u.id} className="queue__tile">
        <Thumb src={u.preview} alt="Photo to upload" />
        <div className="queue__text">
          {replaced && <p className="caption">New photos for {replaced.name}</p>}
          {u.state === "failed" && <p className="cap-problem">{u.problem ?? "The photo could not be uploaded."}</p>}
          {u.state === "duplicate" && <p>You have already added this photo{twin ? `: ${twin.name}` : ""}.</p>}
          {(u.state === "waiting" || u.state === "uploading") && (
            <>
              <p className="caption">{!online ? "Waiting for a connection" : u.state === "uploading" ? "Uploading" : "Waiting"}</p>
              <Progress value={u.progress} label="Upload" />
            </>
          )}
          {(u.state === "failed" || u.state === "duplicate") && (
            <div className="cap-row cap-row--start">
              {u.state === "failed" && <Button icon="retry" onClick={() => void store.retryUpload(u.id)}>Try again</Button>}
              <Button variant="quiet" onClick={() => void store.removeUpload(u.id)}>Remove</Button>
            </div>
          )}
        </div>
        {twin && <Thumb src={twin.images?.thumb} alt={twin.name} retryKey={media} />}
      </li>
    );
  };

  return (
    <section className="cap-section" aria-labelledby="queue-title">
      <header className="cap-section__head">
        <h2 id="queue-title" className="title">Uploads</h2>
        <p className="secondary count" role="status">
          {[
            going.length ? `${plural(going.length, "item")} ${online ? "uploading" : "waiting"}` : "",
            failed.length ? `${failed.length} did not upload` : "",
            repeats.length ? `${repeats.length} already added` : "",
          ].filter(Boolean).join(", ")}
        </p>
      </header>
      {going.length > 0 && <Progress value={done / Math.max(1, total)} label="All uploads" />}
      {(failed.length > 1 || repeats.length > 1) && (
        <div className="cap-row cap-row--start">
          {failed.length > 1 && <Button onClick={() => failed.forEach((u) => void store.retryUpload(u.id))}>Try all again</Button>}
          {repeats.length > 1 && <Button onClick={() => repeats.forEach((u) => void store.removeUpload(u.id))}>Remove repeats</Button>}
        </div>
      )}
      <ul className="queue">
        {problems.slice(0, PROBLEMS_SHOWN).map(tile)}
        {going.slice(0, SHOWN).map(tile)}
      </ul>
      {(problems.length > PROBLEMS_SHOWN || going.length > SHOWN) && (
        <p className="caption count">
          And {Math.max(0, problems.length - PROBLEMS_SHOWN) + Math.max(0, going.length - SHOWN)} more. You can close the app: uploads carry on when you open it again.
        </p>
      )}
    </section>
  );
}
