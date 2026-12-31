// Sign in, create an account, confirm it, and get back in after forgetting the password. Plain forms with the right
// names and autocomplete values, so password managers can fill and save.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { navigate } from "../../app/nav";
import { store } from "../../data/store";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { Legal, type LegalDoc } from "./Legal";
import { emailProblem, PASSWORD_HINT, PASSWORD_RULES, passwordProblem } from "./password";

type Step = "signIn" | "register" | "confirm" | "forgot" | "reset" | "newPassword";

/** After signing in: someone new is shown the way; everyone else stays where they were. */
async function arrive(): Promise<void> {
  await store.sync();
  const { synced, me } = store.getState();
  if (synced && !me.onboarded) navigate("/account", {}, true);
  else if (location.pathname === "/account") navigate("/", {}, true);
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(false);
  };
  return { busy, problem, run };
}

const read = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const data = new FormData(e.currentTarget);
  return (name: string) => String(data.get(name) ?? "");
};

function NewPassword({ name = "password", label, error }: { name?: string; label: string; error?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <Password name={name} label={label} shown={shown} onShow={() => setShown(!shown)} autoComplete="new-password"
      hint={PASSWORD_HINT} error={error} passwordrules={PASSWORD_RULES} />
  );
}

function Password({ shown, onShow, ...input }: Omit<Parameters<typeof Field>[0], "type"> & {
  shown: boolean;
  onShow(): void;
  passwordrules?: string;
}) {
  return (
    <div className="acct-password">
      <Field {...input} type={shown ? "text" : "password"} required autoCapitalize="none" spellCheck={false} />
      <button type="button" className="acct-password__show" aria-pressed={shown} onClick={onShow}>Show password</button>
    </div>
  );
}

function CurrentPassword({ error }: { error?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <Password name="password" label="Password" autoComplete="current-password" shown={shown}
      onShow={() => setShown(!shown)} error={error} />
  );
}

/** The account name beside a password field, for password managers. */
const Username = ({ email }: { email: string }) => (
  <input className="visually-hidden" name="username" autoComplete="username" value={email} readOnly tabIndex={-1} aria-hidden="true" />
);

const Email = ({ value, error, onChange }: { value: string; error?: string; onChange(email: string): void }) => (
  <Field label="Email" name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
    required value={value} error={error} onChange={(e) => onChange(e.target.value)} />
);

const Code = () => (
  <Field label="Code from the email" name="code" inputMode="numeric" autoComplete="one-time-code" required autoFocus />
);

const Problem = ({ children }: { children?: ReactNode }) => (children ? <p className="acct-problem" role="alert">{children}</p> : null);

export function SignIn() {
  const [step, setStep] = useState<Step>("signIn");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState<string>();
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [doc, setDoc] = useState<LegalDoc | null>(null);
  const { busy, problem, run } = useAction();
  /** Kept only in memory, to sign straight in once the code is confirmed. */
  const password = useRef("");
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const [quiet, setQuiet] = useState(false);

  // Screen readers start at the new step, unless a field on it has already taken the focus.
  useEffect(() => {
    if (moved.current && !heading.current?.parentElement?.contains(document.activeElement)) heading.current?.focus();
  }, [step]);

  const go = (to: Step, message?: string) => {
    moved.current = true;
    setErrors({});
    setNote(message);
    setQuiet(true);
    setStep(to);
  };
  /** A problem belongs to the step it happened on. */
  const act = (work: () => Promise<unknown>) => {
    setQuiet(false);
    setNote(undefined);
    return run(work);
  };
  const valid = (found: Record<string, string | undefined>) => {
    setErrors(found);
    return !Object.values(found).some(Boolean);
  };

  const signIn = (e: FormEvent<HTMLFormElement>) => {
    const value = read(e);
    if (!valid({ email: emailProblem(email), password: value("password") ? undefined : "Enter your password." })) return;
    void act(async () => {
      password.current = value("password");
      const next = await store.signIn(email, password.current);
      if (next === "newPassword") go("newPassword");
      else if (next === "confirm") {
        await store.resendCode(email);
        go("confirm", "Your email is not confirmed yet. We sent you a new code.");
      } else await arrive();
    });
  };
  const register = (e: FormEvent<HTMLFormElement>) => {
    const value = read(e);
    if (!valid({
      email: emailProblem(email),
      password: passwordProblem(value("password")),
      consent: value("consent") ? undefined : "Tick the box to create an account.",
    })) return;
    void act(async () => {
      password.current = value("password");
      await store.signUp(email, password.current);
      go("confirm", "We sent a code to your email.");
    });
  };
  const confirm = (e: FormEvent<HTMLFormElement>) => {
    const value = read(e);
    void act(async () => {
      await store.confirmSignUp(email, value("code"));
      if (password.current && (await store.signIn(email, password.current)) === "done") await arrive();
      else go("signIn", "Your email is confirmed. Sign in.");
    });
  };
  const forgot = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!valid({ email: emailProblem(email) })) return;
    void act(async () => {
      await store.forgotPassword(email);
      go("reset", "If that email has an account, a code is on its way.");
    });
  };
  const reset = (e: FormEvent<HTMLFormElement>) => {
    const value = read(e);
    if (!valid({ password: passwordProblem(value("password")) })) return;
    void act(async () => {
      await store.resetPassword(email, value("code"), value("password"));
      if ((await store.signIn(email, value("password"))) === "done") await arrive();
      else go("signIn", "Your password is changed. Sign in.");
    });
  };
  const replace = (e: FormEvent<HTMLFormElement>) => {
    const value = read(e);
    if (!valid({ password: passwordProblem(value("password")) })) return;
    void act(async () => {
      if ((await store.setNewPassword(value("password"))) === "done") await arrive();
    });
  };

  const TITLES: Record<Step, string> = {
    signIn: "Dressed for the day.",
    register: "Create your account",
    confirm: "Check your email",
    forgot: "Forgotten password",
    reset: "Choose a new password",
    newPassword: "Choose your password",
  };
  const link = (label: string, to: Step) => <Button variant="quiet" onClick={() => go(to)}>{label}</Button>;
  const terms = (
    <span className="acct-auth__legal">
      <Button variant="quiet" onClick={() => setDoc("privacy")}>Privacy notice</Button>
      <Button variant="quiet" onClick={() => setDoc("terms")}>Terms</Button>
    </span>
  );
  const submit = (label: string) => <Button variant="primary" type="submit" busy={busy}>{label}</Button>;
  const alert = <Problem>{quiet ? undefined : problem}</Problem>;

  return (
    <div className="acct-auth">
      <div className="acct-auth__sky" aria-hidden="true">
        <svg viewBox="0 0 200 240" preserveAspectRatio="xMidYMax meet" focusable="false">
          {/* A tailor's form on its stand. */}
          <path d="M91 22h18v16c0 5 6 8 17 12 14 5 22 10 22 26 0 20-12 30-14 46-1 12 6 24 8 44-13 7-27 9-42 9s-29-2-42-9c2-20 9-32 8-44-2-16-14-26-14-46 0-16 8-21 22-26 11-4 17-7 17-12z" />
          <path d="M97 174h6v52h-6zM74 232c6-8 46-8 52 0z" />
        </svg>
      </div>
      <div className="acct-auth__panel">
        <h1 key={step} ref={heading} tabIndex={-1} className="display">{TITLES[step]}</h1>
        {note && <p className="secondary" role="status">{note}</p>}

        {step === "signIn" && (
          <form noValidate onSubmit={signIn}>
            <Email value={email} error={errors.email} onChange={setEmail} />
            <CurrentPassword error={errors.password} />
            {alert}
            {submit("Sign in")}
            <div className="acct-auth__links">
              {link("Create account", "register")}
              {link("Forgot password?", "forgot")}
            </div>
            {terms}
          </form>
        )}

        {step === "register" && (
          <form noValidate onSubmit={register}>
            <Email value={email} error={errors.email} onChange={setEmail} />
            <NewPassword label="Password" error={errors.password} />
            {/* These words are version CONSENT_VERSION in api/src/wardrobe_api/signup.py: change the two together. */}
            <label className="acct-consent">
              <input type="checkbox" name="consent" required aria-invalid={errors.consent ? true : undefined}
                aria-describedby={errors.consent ? "consent-problem" : undefined} />
              <span>I agree to the terms and the privacy notice, and to my photos being processed to build my wardrobe.</span>
            </label>
            {errors.consent && <p id="consent-problem" className="acct-problem" role="alert">{errors.consent}</p>}
            {terms}
            {alert}
            {submit("Create account")}
            <div className="acct-auth__links">{link("I have an account", "signIn")}</div>
          </form>
        )}

        {step === "confirm" && (
          <form noValidate onSubmit={confirm}>
            <p className="secondary">Enter the code sent to {email.trim()}.</p>
            <Username email={email} />
            <Code />
            {alert}
            {submit("Confirm")}
            <div className="acct-auth__links">
              <Button variant="quiet" disabled={busy}
                onClick={() => void act(async () => { await store.resendCode(email); setNote("A new code is on its way."); })}>
                Send a new code
              </Button>
              {link("Back", "signIn")}
            </div>
          </form>
        )}

        {step === "forgot" && (
          <form noValidate onSubmit={forgot}>
            <p className="secondary">We will email you a code to set a new one.</p>
            <Email value={email} error={errors.email} onChange={setEmail} />
            {alert}
            {submit("Send code")}
            <div className="acct-auth__links">{link("Back", "signIn")}</div>
          </form>
        )}

        {step === "reset" && (
          <form noValidate onSubmit={reset}>
            <Username email={email} />
            <Code />
            <NewPassword label="New password" error={errors.password} />
            {alert}
            {submit("Save password")}
            <div className="acct-auth__links">
              {link("Send another code", "forgot")}
              {link("Back", "signIn")}
            </div>
          </form>
        )}

        {step === "newPassword" && (
          <form noValidate onSubmit={replace}>
            <p className="secondary">Replace the temporary password you were given.</p>
            <Username email={email} />
            <NewPassword label="New password" error={errors.password} />
            {alert}
            {submit("Save password")}
          </form>
        )}
      </div>
      <Legal doc={doc} onClose={() => setDoc(null)} />
    </div>
  );
}
