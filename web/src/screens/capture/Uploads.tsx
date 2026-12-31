// What is on its way to the server, as tiles. Hundreds may be waiting: only a few are drawn, and every problem.
import { useEffect, useRef } from "react";
import { store, useStore, type UploadView } from "../../data/store";
import { Button } from "../../ui/Button";
import { haptic } from "../../ui/feedback";
import { Progress } from "../../ui/Progress";
import { Thumb } from "../../ui/Thumb";
import { toastError } from "../../ui/toast";
import { plural } from "./ImportReview";

const TILES = 12;
const PROBLEMS_SHOWN = 30;

/** Everything in this run of the queue, kept here so that leaving the screen does not restart the count. */
const run = new Set<string>();

const sayNo = (why: string) => () => {
  toastError(why);
  return false;
};
const retry = (id: string) => store.retryUpload(id).catch(sayNo("That could not be tried again. The photo is kept."));
const drop = (id: string) => {
  run.delete(id);
  return store.removeUpload(id).catch(sayNo("That could not be removed. Try again."));
};
const all = (work: Promise<unknown>[]) => Promise.all(work).then((results) => !results.includes(false));

export function Uploads() {
  const uploads = useStore((s) => s.uploads);
  const garments = useStore((s) => s.garments);
  const online = useStore((s) => s.online);
  const media = useStore((s) => s.media);

  const going = uploads.filter((u) => u.state === "waiting" || u.state === "uploading");
  const problems = uploads.filter((u) => u.state === "failed" || u.state === "duplicate");
  if (!going.length) run.clear();
  going.forEach((u) => run.add(u.id));
  const busy = useRef(false);
  useEffect(() => {
    if (busy.current && !going.length && !problems.length) haptic("uploaded");
    busy.current = going.length > 0;
  }, [going.length, problems.length]);

  if (!going.length && !problems.length) return null;
  const finished = Math.max(0, run.size - going.length - problems.filter((u) => run.has(u.id)).length);
  const done = finished + going.reduce((sum, u) => sum + u.progress, 0);
  const failed = problems.filter((u) => u.state === "failed");
  const repeats = problems.filter((u) => u.state === "duplicate");
  const tiles = going.length > TILES ? going.slice(0, TILES - 1) : going;
  const nameOf = (id?: string) => (id ? garments.find((g) => g.id === id) : undefined);

  const problem = (u: UploadView) => {
    const twin = nameOf(u.duplicateOf);
    const replaced = nameOf(u.replaces);
    return (
      <li key={u.id} className="queue__row">
        <Thumb src={u.preview} alt="Photo to upload" />
        <div className="queue__text">
          {replaced && <p className="meta">New photos for {replaced.name}</p>}
          {u.state === "failed" && <p className="cap-problem">{u.problem ?? "The photo could not be uploaded."}</p>}
          {u.state === "duplicate" && <p>You have already added this photo{twin ? `: ${twin.name}` : ""}.</p>}
          <div className="cap-row cap-row--start">
            {u.state === "failed" && <Button icon="retry" onClick={() => retry(u.id)}>Try again</Button>}
            <Button variant="quiet" onClick={() => drop(u.id)}>Remove</Button>
          </div>
        </div>
        {twin && <Thumb src={twin.images?.thumb} alt={twin.name} retryKey={media} />}
      </li>
    );
  };

  return (
    <section className="cap-section" aria-label="Uploads">
      <header className="cap-section__head">
        <h2 className="name">{!going.length ? "Uploads" : online ? "Uploading" : "Waiting for a connection"}</h2>
        <p className="meta count" role="status">
          {[
            going.length ? `${finished.toLocaleString("en-GB")} of ${run.size.toLocaleString("en-GB")} uploaded` : "",
            failed.length ? `${failed.length} did not upload` : "",
            repeats.length ? `${repeats.length} already added` : "",
          ].filter(Boolean).join(", ")}
        </p>
      </header>
      {going.length > 0 && <Progress value={done / Math.max(1, run.size)} label="All uploads" />}
      {(failed.length > 1 || repeats.length > 1) && (
        <div className="cap-row cap-row--start">
          {failed.length > 1 && <Button onClick={() => all(failed.map((u) => retry(u.id)))}>Try all again</Button>}
          {repeats.length > 1 && <Button onClick={() => all(repeats.map((u) => drop(u.id)))}>Remove repeats</Button>}
        </div>
      )}
      {problems.length > 0 && <ul className="queue">{problems.slice(0, PROBLEMS_SHOWN).map(problem)}</ul>}
      {problems.length > PROBLEMS_SHOWN && <p className="meta count">And {plural(problems.length - PROBLEMS_SHOWN, "more problem")}</p>}
      {going.length > 0 && (
        <ul className="tiles">
          {tiles.map((u, i) => {
            const replaced = nameOf(u.replaces);
            return (
              <li key={u.id} className="tile">
                <Thumb src={u.preview} alt="Photo to upload" />
                {replaced && <span className="tile__note">New photos for {replaced.name}</span>}
                <Progress value={u.progress} label={`Upload ${i + 1}`} />
              </li>
            );
          })}
          {going.length > tiles.length && <li className="tile tile--more">+{(going.length - tiles.length).toLocaleString("en-GB")}</li>}
        </ul>
      )}
      {going.length > tiles.length && <p className="meta">You can close the app: uploads carry on when you open it again.</p>}
    </section>
  );
}
