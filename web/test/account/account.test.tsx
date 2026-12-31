// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Failure } from "../../src/data/http";
import type { Store } from "../../src/data/store";
import Account from "../../src/screens/account";
import { passwordProblem } from "../../src/screens/account/password";
import { dismiss, toasts } from "../../src/ui/toast";
import { world } from "../data/world";
import { all, button, click, field, mount, settle, text, type } from "../wardrobe/screen";

const current = vi.hoisted(() => ({ store: null as unknown }));
vi.mock("../../src/data/store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/data/store")>();
  const { useSyncExternalStore } = await import("react");
  const store = () => current.store as Store;
  return {
    ...actual,
    store: new Proxy({}, { get: (_, key) => store()[key as keyof Store] }),
    useStore: <T,>(select: (s: ReturnType<Store["getState"]>) => T) => useSyncExternalStore(store().subscribe, () => select(store().getState())),
  };
});

let w: ReturnType<typeof world>;
let store: Store;
let unmount = () => {};

beforeEach(async () => {
  history.replaceState(null, "", "/account");
  w = world();
});
afterEach(() => {
  unmount();
  toasts.get().forEach((t) => dismiss(t.id));
});

async function signedIn() {
  store = (await w.ready()).store;
  current.store = store;
  unmount = mount(<Account />);
  await settle();
}
async function signedOut() {
  w.net.user = null;
  store = w.open().store;
  await store.load();
  current.store = store;
  unmount = mount(<Account />);
  await settle();
}
const submit = async () => {
  act(() => document.querySelector("form")!.requestSubmit());
  await settle();
  await settle();
};
const alerts = () => all("[role=alert]").map((a) => a.textContent);

describe("signing in", () => {
  it("is filled in by password managers", async () => {
    await signedOut();
    expect(field("Email").autocomplete).toBe("username");
    expect(field("Password").autocomplete).toBe("current-password");
    await click("Create account");
    expect(field("Password").autocomplete).toBe("new-password");
    expect(field("Password").getAttribute("passwordrules")).toContain("minlength: 10");
  });

  it("says plainly when the password is wrong", async () => {
    await signedOut();
    w.auth.signIn = async () => {
      throw Object.assign(new Error("raw"), { name: "NotAuthorizedException" });
    };
    await type("Email", "someone@example.com");
    await type("Password", "nope-nope-1");
    await submit();
    expect(alerts()).toContain("That email or password is not right.");
  });

  it("can show the password", async () => {
    await signedOut();
    expect(field("Password").type).toBe("password");
    await click("Show password");
    expect(field("Password").type).toBe("text");
    expect(button("Show password").getAttribute("aria-pressed")).toBe("true");
  });

  it("opens the privacy notice", async () => {
    await signedOut();
    await click("Privacy notice");
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("What is kept");
    // The reminder that it is a draft is for us, not for the person reading it.
    expect(document.querySelector("[role=dialog]")?.textContent).not.toContain("Draft");
  });
});

describe("creating an account", () => {
  it("needs a good password and consent before anything is sent", async () => {
    await signedOut();
    const signUp = vi.fn(async () => {});
    w.auth.signUp = signUp;
    await click("Create account");
    await type("Email", "someone@example.com");
    await type("Password", "short");
    await submit();
    expect(alerts()).toEqual(["Use at least 10 characters.", "Tick the box to create an account."]);
    expect(signUp).not.toHaveBeenCalled();
  });

  it("confirms the code, signs in and starts the introduction for someone new", async () => {
    await w.server.patchMe({ onboarded: false });
    await signedOut();
    const confirmSignUp = vi.fn(async () => {});
    w.auth.confirmSignUp = confirmSignUp;
    await click("Create account");
    await type("Email", "someone@example.com");
    await type("Password", "linen-jacket-7");
    await click(document.querySelector("input[type=checkbox]")!);
    await submit();
    expect(text()).toContain("Check your email");
    expect(field("Code from the email").autocomplete).toBe("one-time-code");
    expect(document.activeElement).toBe(field("Code from the email"));
    await type("Code from the email", "123456");
    await submit();
    await settle();
    expect(confirmSignUp).toHaveBeenCalledWith("someone@example.com", "123456");
    expect(text()).toContain("Pick your style");
  });

  it("resets a forgotten password and signs in with the new one", async () => {
    await signedOut();
    const reset = vi.fn(async () => {});
    w.auth.resetPassword = reset;
    await type("Email", "someone@example.com");
    await click("Forgot password?");
    await submit();
    await type("Code from the email", "123456");
    await type("New password", "linen-jacket-7");
    await submit();
    expect(reset).toHaveBeenCalledWith("someone@example.com", "123456", "linen-jacket-7");
    expect(store.getState().session).toBe("signedIn");
  });

  it("checks the password the way the user pool does", () => {
    expect(passwordProblem("linen-jacket")).toBe("Add a number.");
    expect(passwordProblem("LINEN-JACKET-7")).toBe("Add a lowercase letter.");
    expect(passwordProblem("linenjacket77")).toBe("Add a symbol, such as ! or -.");
    expect(passwordProblem("linen-jacket-7")).toBeUndefined();
  });
});

describe("the introduction", () => {
  it("offers old money first, saves the style and goes to the camera", async () => {
    await w.server.patchMe({ onboarded: false });
    await signedIn();
    const styles = all<HTMLInputElement>("input[name=style]");
    expect(styles.map((s) => s.value)).toEqual(["old-money", "smart-casual", "relaxed-tailoring"]);
    expect(styles[0]!.checked).toBe(true);
    await click(styles[2]!);
    await click("Continue");
    await click("Add photos");
    await store.flush();
    expect(location.pathname).toBe("/add");
    expect(await w.server.me()).toMatchObject({ onboarded: true, style: "relaxed-tailoring" });
  });
});

describe("settings", () => {
  it("shows the themes as Dark and Light and stores the same ids as before", async () => {
    await signedIn();
    await click("Light");
    expect(store.getState().me.settings.theme).toBe("linen");
    await click("Dark");
    expect(store.getState().me.settings.theme).toBe("dusk");
  });

  it("changes the style and the usual occasion", async () => {
    await signedIn();
    await click(/^Usual occasion/);
    await click("Work");
    expect(store.getState().me.settings.occasion).toBe("work");
    await click(/^Style/);
    await click(/^Smart casual/);
    expect(store.getState().me.style).toBe("smart-casual");
  });

  it("asks for the place only on a tap, and keeps one decimal", async () => {
    const getCurrentPosition = vi.fn((ok: PositionCallback) => ok({ coords: { latitude: 59.3293, longitude: 18.0686 } } as GeolocationPosition));
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition } }));
    await signedIn();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    await click(/^Use my location/);
    expect(store.getState().me.settings.place).toEqual({ lat: 59.3, lon: 18.1 });
    // The same switch turns it off again.
    await click(/^Use my location/);
    expect(store.getState().me.settings.place).toBeNull();
    vi.unstubAllGlobals();
  });

  it("says when location is blocked", async () => {
    const getCurrentPosition = (_: PositionCallback, fail: PositionErrorCallback) => fail({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition } }));
    await signedIn();
    await click(/^Use my location/);
    expect(toasts.get()).toEqual([expect.objectContaining({ error: true, message: expect.stringContaining("Location is blocked") })]);
    expect(store.getState().me.settings.place).toBeNull();
    vi.unstubAllGlobals();
  });

  it("offers the download once the copy is ready", async () => {
    await signedIn();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    act(() => button("Get a copy of your data").click());
    await tick(50);
    expect(text()).toContain("Getting your copy ready.");
    await tick(3100);
    const copy = document.querySelector("a[download]")!;
    expect(copy.textContent).toContain("Download your copy");
    expect(copy.getAttribute("href")).toContain("data:");
    vi.useRealTimers();
  });

  it("deletes the account only after the box is ticked and the password given again", async () => {
    await signedIn();
    await click("Delete account");
    expect(button("Delete my account").disabled).toBe(true);
    await click(document.querySelector("[role=dialog] input[type=checkbox]")!);
    expect(button("Delete my account").disabled).toBe(true);
    await type("Your password", "right-pass-1");
    await click("Delete my account");
    await settle();
    expect(w.auth.confirmPassword).toHaveBeenCalledWith("right-pass-1");
    expect(w.net.calls).toContain("deleteAccount");
    expect(store.getState().session).toBe("signedOut");
  });

  it("deletes nothing when the password is wrong", async () => {
    await signedIn();
    await click("Delete account");
    await click(document.querySelector("[role=dialog] input[type=checkbox]")!);
    await type("Your password", "wrong");
    await click("Delete my account");
    expect(alerts()).toContain("That password is not right.");
    expect(w.net.calls).not.toContain("deleteAccount");
    expect(store.getState().session).toBe("signedIn");
  });

  it("offers to sign in again when the server asks for a fresh sign-in", async () => {
    await signedIn();
    w.net.broken.set("deleteAccount", new Failure(403, "sign_in_again", "Sign in again, then delete your account."));
    await click("Delete account");
    await click(document.querySelector("[role=dialog] input[type=checkbox]")!);
    await type("Your password", "right-pass-1");
    await click("Delete my account");
    expect(alerts()).toContain("Sign in again, then delete your account.");
    expect(button("Log out now")).toBeTruthy();
    expect(store.getState().session).toBe("signedIn");
  });

  it("warns before signing out with photos that were taken but not added", async () => {
    await signedIn();
    // Two pairs under review, one photo not yet paired, and one item on the camera's tray.
    await store.drafts.put("kv", "capture.index", { items: [{ front: "a", back: "b" }, { front: "c" }], loose: ["d"], single: false, unread: 0 });
    await store.drafts.put("kv", "capture.camera", { kind: "top", current: {}, skippedBack: false, held: [{ id: "h", front: {}, back: {} }] });
    await click("Log out");
    expect(text()).toContain("Not sent yet: 6 photos.");
    expect(store.getState().session).toBe("signedIn");
    await click("Log out anyway");
    await settle();
    expect(store.getState().session).toBe("signedOut");
  });

  it("warns before signing out with unsent changes", async () => {
    await signedIn();
    await act(async () => {
      await w.goOffline(store);
      await store.updateSettings({ sounds: false });
    });
    await click("Log out");
    expect(text()).toContain("Not sent yet: 1 change.");
    expect(store.getState().session).toBe("signedIn");
    await click("Log out anyway");
    await settle();
    expect(store.getState().session).toBe("signedOut");
  });
});
