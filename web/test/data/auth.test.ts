import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authProblem, cognitoAuth, CONSENT_VERSION } from "../../src/data/auth";

const real = new Map<string, string>([["token", "old"]]);
const defaultStorage = { setItem: async (k: string, v: string) => void real.set(k, v) };
type Storage = { setItem(k: string, v: string): Promise<void>; getItem(k: string): Promise<string | null> };
let store: Storage = defaultStorage as unknown as Storage;

const amplify = {
  signUp: vi.fn(async () => {}),
  signIn: vi.fn(async ({ password }: { password: string }) => {
    // Amplify refuses to sign in while its store holds a sign-in.
    expect(store).not.toBe(defaultStorage);
    if (password === "wrong") throw Object.assign(new Error("raw"), { name: "NotAuthorizedException" });
    await store.setItem("token", "new");
    return { nextStep: { signInStep: "DONE" } };
  }),
  fetchAuthSession: vi.fn(async () => ({ userSub: "u", tokens: { idToken: { payload: { email: "A@Example.com" } } } })),
};

vi.mock("aws-amplify", () => ({ Amplify: { configure: () => {} } }));
vi.mock("aws-amplify/auth", () => amplify);
vi.mock("aws-amplify/auth/cognito", () => ({ cognitoUserPoolsTokenProvider: { setKeyValueStorage: (s: Storage) => void (store = s) } }));
vi.mock("aws-amplify/utils", () => ({ defaultStorage }));

beforeEach(() => {
  real.clear();
  real.set("token", "old");
  store = defaultStorage as unknown as Storage;
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ region: "eu-north-1", userPoolId: "p", userPoolClientId: "c" })));
});

describe("signing up", () => {
  it("sends the consent version the API expects", async () => {
    await cognitoAuth().signUp(" A@Example.com ", "Secret-pass-1");
    expect(amplify.signUp).toHaveBeenCalledWith({
      username: "a@example.com",
      password: "Secret-pass-1",
      options: { userAttributes: { email: "a@example.com", "custom:consent": CONSENT_VERSION } },
    });
    const python = readFileSync(join(import.meta.dirname, "../../../api/src/wardrobe_api/signup.py"), "utf8");
    expect(python).toContain(`CONSENT_VERSION = "${CONSENT_VERSION}"`);
  });

  it("has its own words for every refusal", () => {
    const refusal = (code: string) =>
      authProblem({ name: "UserLambdaValidationException", message: `PreSignUp failed with error ${code}.` });
    const words = ["SIGNUP_FULL", "SIGNUP_BUSY", "SIGNUP_CLOSED", "SIGNUP_NO_CONSENT", "SIGNUP_ERROR"].map(refusal);
    expect(new Set(words).size).toBe(5);
    expect(words).not.toContain(authProblem({ message: "PreSignUp failed with error SOMETHING_ELSE." }));
    expect(words.join(" ")).not.toContain("SIGNUP");
  });
});

describe("asking for the password again", () => {
  it("keeps the new sign-in when the password is right", async () => {
    await cognitoAuth().confirmPassword("Secret-pass-1");
    expect(real.get("token")).toBe("new");
    expect(store).toBe(defaultStorage);
  });

  it("keeps the old sign-in when it is wrong", async () => {
    await expect(cognitoAuth().confirmPassword("wrong")).rejects.toMatchObject({ name: "NotAuthorizedException" });
    expect(real.get("token")).toBe("old");
    expect(store).toBe(defaultStorage);
  });
});
