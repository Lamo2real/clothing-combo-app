// What is yours: a copy of it, the words about it, and removing all of it.
import { useEffect, useState, type FormEvent } from "react";
import { store } from "../../data/store";
import type { ExportJob } from "../../shared/api";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { Icon } from "../../ui/icons";
import { usePressState } from "../../ui/press";
import { Row, Rows } from "../../ui/Row";
import { Sheet } from "../../ui/Sheet";
import { toast, toastError } from "../../ui/toast";
import type { LegalDoc } from "./Legal";
import { Submit } from "./Submit";

const POLL_MS = 3000;

function Export() {
  const [job, setJob] = useState<ExportJob>();

  useEffect(() => {
    if (job?.status === "failed") toastError("The copy could not be made. Try again");
    if (job?.status !== "working") return;
    // A failed question is asked again: the new object starts the next wait.
    const timer = setTimeout(() => void store.exportStatus(job.id).then(setJob, () => setJob({ ...job })), POLL_MS);
    return () => clearTimeout(timer);
  }, [job]);

  const start = async () => {
    try {
      setJob(await store.exportData());
      return true;
    } catch (e) {
      toastError((e as Error).message);
      return false;
    }
  };
  const working = job?.status === "working";

  return (
    <>
      {job?.status === "ready" && job.url ? (
        <a className="row" data-press="" href={job.url} download="wardrobe-export.zip">
          <Icon name="download" />
          <span className="row__text">Download your copy</span>
          <span className="row__end"><Icon name="download" size={20} /></span>
        </a>
      ) : (
        <Row icon="download" label="Get a copy of your data" chevron busy={working} onClick={start} />
      )}
      <p className="meta" role="status">
        {working ? "Getting your copy ready. This can take a few minutes"
          : job?.status === "ready" ? "Your copy is ready" : "Your wardrobe and photos in a zip file, one a day"}
      </p>
    </>
  );
}

export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Row icon="trash" label="Delete account" danger chevron onClick={() => setOpen(true)} />
      <Sheet open={open} onClose={close} title="Delete your account?">
        <DeleteForm onKeep={close} />
      </Sheet>
    </>
  );
}

/** Mounted with the sheet, so it starts empty every time. */
function DeleteForm({ onKeep }: { onKeep(): void }) {
  const [sure, setSure] = useState(false);
  const [password, setPassword] = useState("");
  const { state, run } = usePressState();
  const [problem, setProblem] = useState<{ message: string; signInAgain: boolean }>();

  const remove = (e: FormEvent) => {
    e.preventDefault();
    if (!sure || !password || state === "busy") return;
    setProblem(undefined);
    void run(async () => {
      try {
        await store.deleteAccount(password);
        toast("Your account is being deleted");
        return true;
      } catch (e) {
        setProblem({ message: (e as Error).message, signInAgain: (e as { code?: string }).code === "sign_in_again" });
        return false;
      }
    });
  };

  return (
    <form className="acct-stack" noValidate onSubmit={remove}>
      <p>Your photos, your wardrobe and your sign-in are removed for good. This cannot be undone.</p>
      <p className="secondary">Want to keep a copy? Close this and get your data first.</p>
      <label className="acct-consent">
        <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
        <span>I understand this cannot be undone</span>
      </label>
      <Field label="Your password" name="password" type="password" autoComplete="current-password" autoCapitalize="none"
        spellCheck={false} required value={password} onChange={(e) => setPassword(e.target.value)} />
      {problem && <p className="acct-problem" role="alert"><Icon name="alert" size={20} />{problem.message}</p>}
      {problem?.signInAgain && <Button onClick={() => store.signOut()}>Log out now</Button>}
      <Submit state={state} variant="danger" disabled={!sure || !password}>Delete my account</Submit>
      <Button variant="quiet" onClick={onKeep}>Keep my account</Button>
    </form>
  );
}

export function Data({ onLegal }: { onLegal(doc: LegalDoc): void }) {
  return (
    <Rows title="Your data">
      <Export />
      <Row icon="eye" label="Privacy notice" onClick={() => onLegal("privacy")} />
      <Row icon="document" label="Terms" onClick={() => onLegal("terms")} />
    </Rows>
  );
}
