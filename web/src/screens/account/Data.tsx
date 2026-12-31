// What is yours: a copy of it, the words about it, and removing all of it.
import { useEffect, useState, type FormEvent } from "react";
import { store } from "../../data/store";
import type { ExportJob } from "../../shared/api";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { Sheet } from "../../ui/Sheet";
import { toast } from "../../ui/toast";
import type { LegalDoc } from "./Legal";

const POLL_MS = 3000;

function Export() {
  const [job, setJob] = useState<ExportJob>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    if (job?.status !== "working") return;
    // A failed question is asked again: the new object starts the next wait.
    const timer = setTimeout(() => void store.exportStatus(job.id).then(setJob, () => setJob({ ...job })), POLL_MS);
    return () => clearTimeout(timer);
  }, [job]);

  const start = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      setJob(await store.exportData());
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <>
      <p className="secondary">A zip file with your wardrobe and photos. You can make one a day.</p>
      {job?.status === "ready" && job.url ? (
        <a className="btn btn--outlined" href={job.url} download="wardrobe-export.zip">Download your copy</a>
      ) : (
        <Button busy={busy || job?.status === "working"} onClick={() => void start()}>Get a copy of your data</Button>
      )}
      <p className="secondary" role="status">
        {job?.status === "working" && "Getting your copy ready. This can take a few minutes."}
        {job?.status === "ready" && "Your copy is ready."}
        {job?.status === "failed" && "The copy could not be made. Try again."}
      </p>
      {problem && <p className="acct-problem" role="alert">{problem}</p>}
    </>
  );
}

export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ message: string; signInAgain: boolean }>();

  const close = () => {
    setOpen(false);
    setSure(false);
    setPassword("");
    setProblem(undefined);
  };
  const remove = async (e: FormEvent) => {
    e.preventDefault();
    if (!sure || !password || busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await store.deleteAccount(password);
      toast("Your account is being deleted.");
    } catch (e) {
      setProblem({ message: (e as Error).message, signInAgain: (e as { code?: string }).code === "sign_in_again" });
    }
    setBusy(false);
  };

  return (
    <>
      <Button variant="danger" icon="trash" className="settings__delete" onClick={() => setOpen(true)}>Delete account</Button>
      <Sheet open={open} onClose={close} title="Delete your account?">
        <form className="acct-stack" noValidate onSubmit={(e) => void remove(e)}>
          <p>Your photos, your wardrobe and your sign-in are removed for good. This cannot be undone.</p>
          <p className="secondary">Want to keep a copy? Close this and get your data first.</p>
          <label className="acct-consent">
            <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
            <span>I understand this cannot be undone</span>
          </label>
          <Field label="Your password" name="password" type="password" autoComplete="current-password" autoCapitalize="none"
            spellCheck={false} required value={password} onChange={(e) => setPassword(e.target.value)} />
          {problem && <p className="acct-problem" role="alert">{problem.message}</p>}
          {problem?.signInAgain && <Button onClick={() => void store.signOut()}>Sign out now</Button>}
          <Button variant="danger" type="submit" busy={busy} disabled={!sure || !password}>Delete my account</Button>
          <Button variant="quiet" onClick={close}>Keep my account</Button>
        </form>
      </Sheet>
    </>
  );
}

export function Data({ onLegal }: { onLegal(doc: LegalDoc): void }) {
  return (
    <section aria-labelledby="data">
      <h2 id="data" className="title">Your data</h2>
      <Export />
      <div className="settings__row">
        <Button variant="quiet" onClick={() => onLegal("privacy")}>Privacy notice</Button>
        <Button variant="quiet" onClick={() => onLegal("terms")}>Terms</Button>
      </div>
    </section>
  );
}
