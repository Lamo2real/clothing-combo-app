// Log in, create an account, confirm it, and get back in after forgetting the password. Plain forms with the right
// names and autocomplete values, so password managers can fill and save.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { navigate } from "../../app/nav";
import { store } from "../../data/store";
import { Button, IconButton } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { Icon } from "../../ui/icons";
import { usePressState } from "../../ui/press";
import { toastError } from "../../ui/toast";
import { Legal, type LegalDoc } from "./Legal";
import { emailProblem, PASSWORD_HINT, PASSWORD_RULES, passwordProblem } from "./password";
import { Submit } from "./Submit";

type Step = "signIn" | "register" | "confirm" | "forgot" | "reset" | "newPassword";
type Work = () => Promise<unknown>;

const TITLES: Record<Step, string> = {
  signIn: "Wardrobe",
  register: "Create account",
  confirm: "Check your email",
  forgot: "Reset password",
  reset: "New password",
  newPassword: "New password",
};

/** After signing in: someone new is shown the way; everyone else stays where they were. */
async function arrive(): Promise<void> {
  await store.sync();
  const { synced, me } = store.getState();
  if (synced && !me.onboarded) navigate("/account", {}, true);
  else if (location.pathname === "/account") navigate("/", {}, true);
}

/** Each step has its own form, so a problem and the button's tick belong to the step they happened on. */
function Form({ label, check, children }: {
  label: string;
  /** Reads and checks the fields: the work to do, or nothing when something is missing. */
  check(value: (name: string) => string): Work | undefined;
  children: ReactNode;
}) {
  const { state, run } = usePressState();
  const [problem, setProblem] = useState<string>();
  const sending = useRef(false);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sending.current) return;
    const data = new FormData(e.currentTarget);
    const work = check((name) => String(data.get(name) ?? ""));
    if (!work) return void run(() => false);
    sending.current = true;
    setProblem(undefined);
    void run(async () => {
      try {
        await work();
        return true;
      } catch (error) {
        setProblem((error as Error).message);
        return false;
      } finally {
        sending.current = false;
      }
    });
  };

  return (
    <form noValidate onSubmit={submit}>
      {children}
      {problem && <p className="acct-problem" role="alert"><Icon name="alert" size={20} />{problem}</p>}
      <Submit state={state}>{label}</Submit>
    </form>
  );
}

function Password(input: Omit<Parameters<typeof Field>[0], "type" | "trailing"> & { passwordrules?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <Field {...input} type={shown ? "text" : "password"} required autoCapitalize="none" spellCheck={false}
      trailing={<IconButton icon={shown ? "eyeOff" : "eye"} label="Show password" aria-pressed={shown} onClick={() => setShown(!shown)} />} />
  );
}

const NewPassword = ({ label, error }: { label: string; error?: string }) => (
  <Password name="password" label={label} autoComplete="new-password" hint={PASSWORD_HINT} error={error} passwordrules={PASSWORD_RULES} />
);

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

export function SignIn() {
  const [step, setStep] = useState<Step>("signIn");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState<string>();
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [doc, setDoc] = useState<LegalDoc | null>(null);
  /** Kept only in memory, to sign straight in once the code is confirmed. */
  const password = useRef("");
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // Screen readers start at the new step, unless a field on it has already taken the focus.
  useEffect(() => {
    if (moved.current && !heading.current?.parentElement?.contains(document.activeElement)) heading.current?.focus();
  }, [step]);

  const go = (to: Step, message?: string) => {
    moved.current = true;
    setErrors({});
    setNote(message);
    setStep(to);
  };
  /** The work, unless a field is wrong. */
  const unless = (found: Record<string, string | undefined>, work: Work): Work | undefined => {
    setErrors(found);
    if (Object.values(found).some(Boolean)) return undefined;
    setNote(undefined);
    return work;
  };

  const signIn = (value: (name: string) => string) =>
    unless({ email: emailProblem(email), password: value("password") ? undefined : "Enter your password." }, async () => {
      password.current = value("password");
      const next = await store.signIn(email, password.current);
      if (next === "newPassword") go("newPassword");
      else if (next === "confirm") {
        await store.resendCode(email);
        go("confirm", "Your email is not confirmed yet. We sent you a new code.");
      } else await arrive();
    });
  const register = (value: (name: string) => string) =>
    unless({
      email: emailProblem(email),
      password: passwordProblem(value("password")),
      consent: value("consent") ? undefined : "Tick the box to create an account.",
    }, async () => {
      password.current = value("password");
      await store.signUp(email, password.current);
      go("confirm");
    });
  const confirm = (value: (name: string) => string) =>
    unless({}, async () => {
      await store.confirmSignUp(email, value("code"));
      if (password.current && (await store.signIn(email, password.current)) === "done") await arrive();
      else go("signIn", "Your email is confirmed. Log in");
    });
  const forgot = () =>
    unless({ email: emailProblem(email) }, async () => {
      await store.forgotPassword(email);
      go("reset", "If that email has an account, a code is on its way");
    });
  const reset = (value: (name: string) => string) =>
    unless({ password: passwordProblem(value("password")) }, async () => {
      await store.resetPassword(email, value("code"), value("password"));
      if ((await store.signIn(email, value("password"))) === "done") await arrive();
      else go("signIn", "Your password is changed. Log in");
    });
  const replace = (value: (name: string) => string) =>
    unless({ password: passwordProblem(value("password")), consent: value("consent") ? undefined : "Tick the box to start." }, async () => {
      if ((await store.setNewPassword(value("password"))) === "done") await arrive();
    });
  const resend = async () => {
    try {
      await store.resendCode(email);
      setNote("A new code is on its way");
      return true;
    } catch (e) {
      toastError((e as Error).message);
      return false;
    }
  };

  const link = (label: string, to: Step) => <Button variant="quiet" onClick={() => go(to)}>{label}</Button>;
  /** A link inside the consent sentence: pressing it opens the words and leaves the box as it is. */
  const words = (label: string, which: LegalDoc) => (
    <button type="button" data-press="" className="acct-link" aria-haspopup="dialog" onClick={() => setDoc(which)}>{label}</button>
  );
  // These words are version CONSENT_VERSION in api/src/wardrobe_api/signup.py: change the two together.
  const consent = (
    <>
      <label className="acct-consent">
        <input type="checkbox" name="consent" required aria-invalid={errors.consent ? true : undefined}
          aria-describedby={errors.consent ? "consent-problem" : undefined} />
        <span>
          I agree to the {words("terms", "terms")} and the {words("privacy notice", "privacy")}, and to my photos being processed to
          build my wardrobe.
        </span>
      </label>
      {errors.consent && <p id="consent-problem" className="acct-problem" role="alert">{errors.consent}</p>}
    </>
  );
  const terms = (
    <div className="acct-auth__legal">
      <Button variant="quiet" onClick={() => setDoc("privacy")}>Privacy notice</Button>
      <Button variant="quiet" onClick={() => setDoc("terms")}>Terms</Button>
    </div>
  );

  return (
    <div className={`acct-auth${step === "signIn" ? " acct-auth--first" : ""}`}>
      <div className="acct-auth__panel">
        {(step === "register" || step === "confirm" || step === "forgot" || step === "reset") && (
          <IconButton className="acct-auth__back" icon="back" label="Back" onClick={() => go("signIn")} />
        )}
        <h1 key={step} ref={heading} tabIndex={-1} className="screen-title">{TITLES[step]}</h1>
        {note && <p className="acct-auth__note" role="status">{note}</p>}

        {step === "signIn" && (
          <>
            <Form label="Log in" check={signIn}>
              <Email value={email} error={errors.email} onChange={setEmail} />
              <Password name="password" label="Password" autoComplete="current-password" error={errors.password} />
            </Form>
            {link("Forgot password?", "forgot")}
            <div className="acct-auth__foot">
              <Button onClick={() => go("register")}>Create account</Button>
              {terms}
            </div>
          </>
        )}

        {step === "register" && (
          <>
            <Form label="Create account" check={register}>
              <Email value={email} error={errors.email} onChange={setEmail} />
              <NewPassword label="Password" error={errors.password} />
              {consent}
            </Form>
            <div className="acct-auth__foot">{link("I have an account", "signIn")}</div>
          </>
        )}

        {step === "confirm" && (
          <>
            <p className="acct-auth__note">Enter the code sent to {email.trim()}</p>
            <Form label="Confirm" check={confirm}>
              <Username email={email} />
              <Code />
            </Form>
            <Button variant="quiet" onClick={resend}>Send a new code</Button>
          </>
        )}

        {step === "forgot" && (
          <>
            <p className="acct-auth__note">We will email you a code to set a new one</p>
            <Form label="Send code" check={forgot}>
              <Email value={email} error={errors.email} onChange={setEmail} />
            </Form>
          </>
        )}

        {step === "reset" && (
          <>
            <Form label="Save password" check={reset}>
              <Username email={email} />
              <Code />
              <NewPassword label="New password" error={errors.password} />
            </Form>
            {link("Send another code", "forgot")}
          </>
        )}

        {step === "newPassword" && (
          <>
            <p className="acct-auth__note">Replace the temporary password you were given</p>
            <Form label="Save password" check={replace}>
              <Username email={email} />
              <NewPassword label="New password" error={errors.password} />
              {consent}
            </Form>
          </>
        )}
      </div>
      <Legal doc={doc} onClose={() => setDoc(null)} />
    </div>
  );
}
