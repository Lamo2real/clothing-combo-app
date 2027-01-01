// Who uses the app, for an admin: a list, adding someone, and managing an account. Never what they add: the server has
// no way to answer that here (docs/CONTRACTS.md section 4.5).
import { useEffect, useRef, useState, type FormEvent } from "react";
import { navigate } from "../../app/nav";
import { store } from "../../data/store";
import type { Person, PersonAction } from "../../shared/api";
import { Button, IconButton } from "../../ui/Button";
import { Empty } from "../../ui/Empty";
import { Field } from "../../ui/Field";
import { Icon } from "../../ui/icons";
import { usePressState } from "../../ui/press";
import { Skeleton } from "../../ui/Progress";
import { Row, Rows } from "../../ui/Row";
import { Sheet } from "../../ui/Sheet";
import { toast, toastError } from "../../ui/toast";
import { emailProblem } from "../account/password";
import { Submit } from "../account/Submit";
import "../account/account.css";
import { joined, lastUsed, STATUS } from "./words";
import "./people.css";

const TYPING_MS = 250;

/** A form in a sheet: one problem line, and the button shows how it went. */
function useForm(work: () => Promise<unknown>) {
  const { state, run } = usePressState();
  const [problem, setProblem] = useState<string>();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (state === "busy") return;
    setProblem(undefined);
    void run(async () => {
      try {
        await work();
        return true;
      } catch (error) {
        setProblem((error as Error).message);
        return false;
      }
    });
  };
  const alert = problem && <p className="acct-problem" role="alert"><Icon name="alert" size={20} />{problem}</p>;
  return { state, submit, alert };
}

function AddPerson({ onAdded }: { onAdded(person: Person): void }) {
  const [email, setEmail] = useState("");
  const { state, submit, alert } = useForm(async () => {
    const wrong = emailProblem(email);
    if (wrong) throw new Error(wrong);
    const person = await store.invite(email.trim());
    toast("Invitation sent");
    onAdded(person);
  });
  return (
    <form className="acct-stack" noValidate onSubmit={submit}>
      <Field label="Their email" name="invite" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false}
        required data-autofocus value={email} hint="They get a temporary password that works for 7 days"
        onChange={(e) => setEmail(e.target.value)} />
      {alert}
      <Submit state={state}>Send invitation</Submit>
    </form>
  );
}

function DeletePerson({ person, onDeleted, onKeep }: { person: Person; onDeleted(): void; onKeep(): void }) {
  const [password, setPassword] = useState("");
  const { state, submit, alert } = useForm(async () => {
    await store.deletePerson(person.id, password);
    toast("Their account is being deleted");
    onDeleted();
  });
  return (
    <form className="acct-stack" noValidate onSubmit={submit}>
      <p>This removes the account of <strong className="people__whole">{person.email}</strong> with all their photos and clothes. It cannot be undone.</p>
      <Field label="Your password" name="password" type="password" autoComplete="current-password" autoCapitalize="none" spellCheck={false}
        required value={password} onChange={(e) => setPassword(e.target.value)} />
      {alert}
      <Submit state={state} variant="danger" disabled={!password}>Delete their account</Submit>
      <Button variant="quiet" onClick={onKeep}>Keep it</Button>
    </form>
  );
}

function Manage({ person, onChanged, onClose }: { person: Person; onChanged(person: Person): void; onClose(): void }) {
  const [deleting, setDeleting] = useState(false);
  const act = async (action: PersonAction, said: string) => {
    try {
      onChanged(await store.actOn(person.id, action));
      toast(said);
      return true;
    } catch (e) {
      toastError((e as Error).message);
      return false;
    }
  };
  if (deleting) {
    return <DeletePerson person={person} onKeep={() => setDeleting(false)}
      onDeleted={() => (onChanged({ ...person, status: "deleting" }), onClose())} />;
  }
  const leaving = person.status === "deleting";
  return (
    <div className="people__sheet">
      <div>
        <p className="name people__whole">{person.email}</p>
        <p className="meta">{[STATUS[person.status], lastUsed(person), joined(person)].filter(Boolean).join(" · ")}</p>
      </div>
      {person.admin && <p className="secondary">Admin accounts cannot be paused or deleted here</p>}
      {!person.admin && (
        <Rows>
          {person.status === "invited" && (
            <Row icon="retry" label="Send the invitation again" chevron={false} onClick={() => act("invite", "Invitation sent again")} />
          )}
          {leaving ? null : person.status === "paused" ? (
            <Row icon="undo" label="Resume account" hint="They can log in again" chevron={false} onClick={() => act("resume", "Account resumed")} />
          ) : (
            <Row icon="logout" label="Pause account" hint="Logs them out within 15 minutes and keeps everything" chevron={false}
              onClick={() => act("pause", "Account paused")} />
          )}
          <Row icon="trash" label={leaving ? "Delete again" : "Delete account"} danger
            hint={leaving ? "Only if it is still listed after an hour" : undefined} onClick={() => setDeleting(true)} />
        </Rows>
      )}
    </div>
  );
}

export default function People() {
  const [people, setPeople] = useState<Person[]>();
  /** The next page, and the search it belongs to. */
  const [next, setNext] = useState<{ cursor: string; search: string }>();
  const [search, setSearch] = useState("");
  const [problem, setProblem] = useState<string>();
  const [again, setAgain] = useState(0);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(false);
  /** Each opening starts afresh, even while the last one is still sliding away. */
  const [opening, setOpening] = useState(0);
  const [chosen, setChosen] = useState<string>();
  /** The newest question: an older answer that comes late is dropped. */
  const asked = useRef(0);
  const first = useRef(true);

  useEffect(() => {
    const mine = ++asked.current;
    const wanted = search.trim();
    const read = () => void store.people(wanted).then(
      (page) => {
        if (mine !== asked.current) return;
        setPeople(page.people);
        setNext(page.cursor ? { cursor: page.cursor, search: wanted } : undefined);
        setProblem(undefined);
      },
      (e: unknown) => mine === asked.current && setProblem((e as Error).message),
    );
    const timer = setTimeout(read, first.current ? 0 : TYPING_MS);
    return () => clearTimeout(timer);
  }, [search, again]);
  useEffect(() => void (first.current = false), []);

  const more = async () => {
    if (!next) return true;
    const mine = asked.current;
    try {
      const page = await store.people(next.search, next.cursor);
      if (mine !== asked.current) return true;
      setPeople((now = []) => [...now, ...page.people.filter((p) => !now.some((n) => n.id === p.id))]);
      setNext(page.cursor ? { ...next, cursor: page.cursor } : undefined);
      return true;
    } catch (e) {
      toastError((e as Error).message);
      return false;
    }
  };
  const changed = (person: Person) => setPeople((now) => now?.map((p) => (p.id === person.id ? person : p)));

  // The service has no order of its own: who was here last comes first, then who joined last.
  const shown = people && [...people].sort((a, b) => (b.seenOn ?? "").localeCompare(a.seenOn ?? "") || b.joinedAt.localeCompare(a.joinedAt));
  const person = people?.find((p) => p.id === chosen);
  const count = people?.length ?? 0;

  return (
    <div className="screen screen--narrow people">
      <header className="screen__head">
        <div className="people__head">
          <IconButton icon="back" label="Back to Account" onClick={() => navigate("/account")} />
          <h1 className="screen-title">People</h1>
          <IconButton icon="plus" label="Add person" onClick={() => setAdding(true)} />
        </div>
        <p className="meta" role="status">{people ? `${count}${next ? "+" : ""} ${count === 1 && !next ? "person" : "people"}` : "\u00a0"}</p>
      </header>

      <Field label="Search by the start of an email" name="search" type="search" autoComplete="off" autoCapitalize="none" spellCheck={false}
        value={search} onChange={(e) => setSearch(e.target.value)} />

      {problem ? (
        <Empty title="The list did not load" text={problem}><Button onClick={() => (setProblem(undefined), setAgain(again + 1))}>Try again</Button></Empty>
      ) : !shown ? (
        <div className="acct-wait rows" aria-busy="true">{[0, 1, 2].map((n) => <Skeleton key={n} height={52} radius={12} />)}</div>
      ) : shown.length ? (
        <Rows>
          {shown.map((p) => (
            <Row key={p.id} className="people__row" label={<span className="people__email">{p.email}</span>}
              hint={[lastUsed(p), joined(p)].filter(Boolean).join(" · ")} value={p.admin ? "Admin" : STATUS[p.status]}
              aria-haspopup="dialog" onClick={() => (setChosen(p.id), setOpening(opening + 1), setOpen(true))} />
          ))}
        </Rows>
      ) : (
        <Empty title={search ? "Nobody found" : "Nobody yet"} />
      )}
      {next?.search === search.trim() && !problem && <Button onClick={more}>Show more</Button>}

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add person">
        <AddPerson onAdded={(added) => (setPeople((now = []) => [added, ...now]), setAdding(false))} />
      </Sheet>
      <Sheet open={open && !!person} onClose={() => setOpen(false)} title="Account">
        {person && <Manage key={opening} person={person} onChanged={changed} onClose={() => setOpen(false)} />}
      </Sheet>
    </div>
  );
}
