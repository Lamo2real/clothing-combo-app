// Sign-in straight against the Cognito user pool. Amplify does the SRP exchange (the password never leaves the
// device) and token refresh, and is loaded only when first needed.
import type { RuntimeConfig } from "../shared/api";
import { prefs } from "./util";

export type SignInStep = "done" | "newPassword" | "confirm";

export interface Auth {
  signIn(email: string, password: string): Promise<SignInStep>;
  /** First sign-in of an invited account: replace the temporary password. */
  setNewPassword(password: string): Promise<SignInStep>;
  /** Only called after the consent box was ticked: the consent is sent with it. */
  signUp(email: string, password: string): Promise<void>;
  confirmSignUp(email: string, code: string): Promise<void>;
  resendCode(email: string): Promise<void>;
  forgotPassword(email: string): Promise<void>;
  resetPassword(email: string, code: string, password: string): Promise<void>;
  /** null: the sign-in has ended. Throws when the network or the service failed. */
  token(fresh?: boolean): Promise<string | null>;
  userId(): Promise<string | null>;
  /**
   * A real sign-in of the current user with their password, so the next token carries a new auth_time. Throws when the
   * password is wrong, and the sign-in there was stays.
   */
  confirmPassword(password: string): Promise<void>;
  signOut(): Promise<void>;
}

/** The version of the words on the sign-up screen. The PreSignUp trigger (api signup.py) accepts only this one. */
export const CONSENT_VERSION = "2027-01-01";

/** The codes the sign-up triggers refuse with, which Cognito passes on inside its error message. */
const REFUSALS: Record<string, string> = {
  SIGNUP_FULL: "No more new accounts can be made today. Try again tomorrow.",
  SIGNUP_BUSY: "Too many people have tried to sign up today. Try again tomorrow.",
  SIGNUP_CLOSED: "New accounts are closed for now.",
  SIGNUP_NO_CONSENT: "The terms have changed. Reload the app, then agree to them again.",
  SIGNUP_ERROR: "Your account could not be made just now. Try again in a few minutes.",
};

/** Plain words for Cognito's errors. The raw message is never shown: it can name the user pool. */
export function authProblem(e: unknown): string {
  const { name = "", message = "" } = (e ?? {}) as { name?: string; message?: string };
  const refusal = Object.keys(REFUSALS).find((code) => message.includes(code));
  if (refusal) return REFUSALS[refusal]!;
  if (message.includes("PreSignUp")) return "New accounts are closed for now. Try again another day.";
  switch (name) {
    case "NotAuthorizedException":
    case "UserNotFoundException":
      return "That email or password is not right.";
    case "UsernameExistsException":
      return "That email already has an account. Sign in instead.";
    case "InvalidPasswordException":
      return "Use a longer password with letters, numbers and a symbol.";
    case "InvalidParameterException":
      return "Check the email and password, then try again.";
    case "CodeMismatchException":
      return "That code is not right. Check the newest email.";
    case "ExpiredCodeException":
      return "That code is old. Ask for a new one.";
    case "LimitExceededException":
    case "TooManyRequestsException":
    case "TooManyFailedAttemptsException":
      return "Too many tries. Wait a few minutes, then try again.";
    default:
      return "That did not work. Check your connection and try again.";
  }
}

const SESSION_GONE = /^(NotAuthorized|TokenRevoked|UserNotFound|PasswordResetRequired|UserNotConfirmed|RefreshTokenReuse|UserUnAuthenticated)/;

async function loadConfig(): Promise<RuntimeConfig> {
  try {
    const res = await fetch("/config.json", { cache: "no-store" });
    if (res.ok) {
      const config = (await res.json()) as RuntimeConfig;
      prefs.set("config", JSON.stringify(config));
      return config;
    }
  } catch {
    // Offline: use the last copy.
  }
  const saved = prefs.get("config");
  if (saved) return JSON.parse(saved) as RuntimeConfig;
  throw new Error("The app is not set up yet.");
}

export function cognitoAuth(): Auth {
  let ready: Promise<typeof import("aws-amplify/auth")> | null = null;
  const amplify = () =>
    (ready ??= (async () => {
      const [{ Amplify }, auth, config] = await Promise.all([import("aws-amplify"), import("aws-amplify/auth"), loadConfig()]);
      Amplify.configure({ Auth: { Cognito: { userPoolId: config.userPoolId, userPoolClientId: config.userPoolClientId } } });
      return auth;
    })().catch((e: unknown) => {
      ready = null;
      throw e;
    }));

  const username = (email: string) => email.trim().toLowerCase();
  const step = (next: string): SignInStep => {
    if (next === "DONE") return "done";
    if (next === "CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED") return "newPassword";
    if (next === "CONFIRM_SIGN_UP") return "confirm";
    throw new Error("unsupported sign-in step");
  };
  /** While a password is being checked the token store is swapped out, so token reads wait. */
  let checking: Promise<unknown> | null = null;
  const session = async (fresh = false) => {
    await checking?.catch(() => undefined);
    try {
      return await (await amplify()).fetchAuthSession({ forceRefresh: fresh });
    } catch (e) {
      if (SESSION_GONE.test((e as { name?: string }).name ?? "")) return null;
      throw e;
    }
  };

  return {
    async signIn(email, password) {
      const a = await amplify();
      // A half-finished earlier attempt must not get in the way.
      await a.signOut().catch(() => undefined);
      const out = await a.signIn({ username: username(email), password, options: { authFlowType: "USER_SRP_AUTH" } });
      return step(out.nextStep.signInStep);
    },
    async setNewPassword(password) {
      return step((await (await amplify()).confirmSignIn({ challengeResponse: password })).nextStep.signInStep);
    },
    async signUp(email, password) {
      const userAttributes = { email: username(email), "custom:consent": CONSENT_VERSION };
      await (await amplify()).signUp({ username: username(email), password, options: { userAttributes } });
    },
    async confirmSignUp(email, code) {
      await (await amplify()).confirmSignUp({ username: username(email), confirmationCode: code.replace(/\s+/g, "") });
    },
    async resendCode(email) {
      await (await amplify()).resendSignUpCode({ username: username(email) });
    },
    async forgotPassword(email) {
      await (await amplify()).resetPassword({ username: username(email) });
    },
    async resetPassword(email, code, password) {
      await (await amplify()).confirmResetPassword({
        username: username(email),
        confirmationCode: code.replace(/\s+/g, ""),
        newPassword: password,
      });
    },
    async token(fresh) {
      return (await session(fresh))?.tokens?.accessToken.toString() ?? null;
    },
    async userId() {
      return (await session())?.userSub ?? null;
    },
    async confirmPassword(password) {
      const email = (await session())?.tokens?.idToken?.payload.email;
      if (typeof email !== "string") throw new Error("not signed in");
      const run = async () => {
        const [a, { cognitoUserPoolsTokenProvider }, { defaultStorage }] = await Promise.all([
          amplify(), import("aws-amplify/auth/cognito"), import("aws-amplify/utils"),
        ]);
        // Amplify will not sign in over a sign-in, and signing out first would lose it on a typing mistake. So the
        // check goes to an empty token store, and only a success is copied into the real one.
        const kept = new Map<string, string>();
        cognitoUserPoolsTokenProvider.setKeyValueStorage({
          getItem: async (key) => kept.get(key) ?? null,
          setItem: async (key, value) => void kept.set(key, value),
          removeItem: async (key) => void kept.delete(key),
          clear: async () => kept.clear(),
        });
        try {
          const out = await a.signIn({ username: username(email), password, options: { authFlowType: "USER_SRP_AUTH" } });
          if (out.nextStep.signInStep !== "DONE") throw new Error("unsupported sign-in step");
        } finally {
          cognitoUserPoolsTokenProvider.setKeyValueStorage(defaultStorage);
        }
        for (const [key, value] of kept) await defaultStorage.setItem(key, value);
      };
      const work = run();
      checking = work;
      try {
        await work;
      } finally {
        checking = null;
      }
    },
    async signOut() {
      await (await amplify()).signOut();
    },
  };
}
