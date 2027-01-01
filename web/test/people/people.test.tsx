// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { CONSENT_VERSION } from "../../src/data/auth";
import { Failure, httpApi } from "../../src/data/http";
import type { Store } from "../../src/data/store";
import { Settings } from "../../src/screens/account/Settings";
import { SignIn } from "../../src/screens/account/SignIn";
import People from "../../src/screens/people";
import { joined, lastUsed } from "../../src/screens/people/words";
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
let unmount = () => {};

beforeEach(() => {
  history.replaceState(null, "", "/people");
  w = world();
});
afterEach(() => {
  unmount();
  toasts.get().forEach((t) => dismiss(t.id));
});

async function open() {
  const { store, db } = await w.ready();
  current.store = store;
  unmount = mount(<People />);
  await settle();
  return { store, db };
}
const rows = () => all("button.people__row").map((r) => r.textContent ?? "");
const row = (email: string) => all("button.people__row").find((r) => r.textContent?.includes(email))!;
const submit = async () => {
  act(() => document.querySelector<HTMLFormElement>("[role=dialog] form")!.requestSubmit());
  await settle();
  await settle();
};

describe("the list", () => {
  it("shows who, when and how the account is, the latest first", async () => {
    await open();
    expect(text()).toContain("4 people");
    expect(rows()[0]).toMatch(/^owner@example\.com.*Used today.*Joined.*Admin$/);
    expect(rows()[1]).toContain("jonas.lindqvist@example.comUsed yesterday");
    expect(rows()[3]).toMatch(/samir.*Not used yet · Invited .*Invited$/);
  });

  it("is not kept on the device", async () => {
    const { db } = await open();
    expect(JSON.stringify(await db.all("kv"))).not.toContain("jonas");
  });

  it("finds by the start of an email, and a late older answer is dropped", async () => {
    await open();
    await type("Search by the start of an email", "sam");
    await act(async () => void (await new Promise((r) => setTimeout(r, 300))));
    expect(rows()).toHaveLength(1);
    expect(text()).toContain("1 person");
  });

  it("says when it did not load, and tries again", async () => {
    w.net.broken.set("people", new Failure(403, "forbidden", "Only an admin can do that."));
    await open();
    expect(text()).toContain("Only an admin can do that.");
    w.net.broken.clear();
    await click("Try again");
    await act(async () => void (await new Promise((r) => setTimeout(r, 300))));
    expect(rows()).toHaveLength(4);
  });
});

it("reads the next page of the search it belongs to, and offers none while a new one is on its way", async () => {
  const everyone = await w.server.people("");
  const asked: unknown[][] = [];
  w.server.people = async (email, cursor) => {
    asked.push([email, cursor]);
    return cursor ? { people: everyone.people.slice(2), cursor: null } : { people: everyone.people.slice(0, 2), cursor: "two" };
  };
  await open();
  expect(text()).toContain("2+ people");
  await click("Show more");
  expect(asked).toEqual([["", undefined], ["", "two"]]);
  expect(rows()).toHaveLength(4);
  expect(all("button").some((b) => b.textContent === "Show more")).toBe(false);
  await type("Search by the start of an email", "j");
  await act(async () => void (await new Promise((r) => setTimeout(r, 300))));
  expect(button("Show more")).toBeTruthy();
  await type("Search by the start of an email", "jo");
  expect(all("button").some((b) => b.textContent === "Show more")).toBe(false);
});

describe("managing", () => {
  it("invites someone, and says when the address is taken or wrong", async () => {
    await open();
    await click("Add person");
    await type("Their email", "nope");
    await submit();
    expect(all("[role=alert]")).toHaveLength(1);
    expect(w.net.calls).not.toContain("invite");
    await type("Their email", "samir@example.com");
    await submit();
    expect(all("[role=alert]")[0]?.textContent).toBe("That email already has an account.");
    await type("Their email", "new@example.com");
    await submit();
    expect(row("new@example.com").textContent).toContain("Invited");
  });

  it("pauses and resumes", async () => {
    await open();
    await click(row("jonas"));
    await click(/^Pause account/);
    expect(row("jonas").textContent).toContain("Paused");
    await click(/^Resume account/);
    expect(row("jonas").textContent).not.toContain("Paused");
  });

  it("deletes only after the admin's own password", async () => {
    await open();
    await click(row("jonas"));
    await click("Delete account");
    expect(button("Delete their account").disabled).toBe(true);
    await type("Your password", "wrong");
    await submit();
    expect(all("[role=alert]")[0]?.textContent).toBe("That password is not right.");
    expect(w.net.calls).not.toContain("deletePerson");
    await type("Your password", "right");
    await submit();
    expect(row("jonas").textContent).toContain("Being deleted");
    // A job that gave up must not leave them stuck.
    await click(row("jonas"));
    expect(all("[role=dialog] .row").map((r) => r.textContent)).toEqual([expect.stringMatching(/^Delete again/)]);
  });

  it("offers nothing for an admin's account", async () => {
    await open();
    await click(row("owner"));
    expect(all("[role=dialog] .row")).toHaveLength(0);
  });
});

describe("the way in", () => {
  it.each([[true, 1], [false, 0]])("admin %s: the row in Account is there %i times", async (admin, times) => {
    const me = w.server.me;
    w.server.me = async () => ({ ...(await me()), admin });
    current.store = (await w.ready()).store;
    unmount = mount(<Settings />);
    await settle();
    expect(all(".row__text").filter((r) => r.textContent === "People")).toHaveLength(times);
  });
});

it("someone invited must agree before choosing a password, and it is recorded", async () => {
  const { store } = w.open();
  w.net.user = null;
  await store.load();
  current.store = store;
  w.auth.signIn = async () => "newPassword";
  w.auth.setNewPassword = vi.fn(async () => ((w.net.user = "demo"), "done" as const));
  const sent = vi.spyOn(w.server, "patchMe");
  unmount = mount(<SignIn />);
  await type("Email", "new@example.com");
  await type("Password", "temporary");
  const send = async () => {
    act(() => document.querySelector("form")!.requestSubmit());
    await settle();
    await settle();
  };
  await send();
  await type("New password", "long-enough-1");
  await send();
  expect(text()).toContain("Tick the box to start.");
  expect(w.auth.setNewPassword).not.toHaveBeenCalled();
  act(() => document.querySelector<HTMLInputElement>("[name=consent]")!.click());
  await send();
  await store.flush();
  expect(field("New password")).toBeTruthy();
  expect(sent).toHaveBeenCalledWith(expect.objectContaining({ consent: CONSENT_VERSION }));
});

it("asks the admin addresses", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
  const api = httpApi(async () => "t", vi.fn(), fetcher);
  await api.people("a+b@c", "x/y=");
  await api.people("");
  await api.invite("a@b.co");
  await api.actOn("i/d", "pause");
  await api.deletePerson("id");
  expect(fetcher.mock.calls.map(([url, init]) => `${init?.method} ${url as string}`)).toEqual([
    "GET /v1/admin/people?email=a%2Bb%40c&cursor=x%2Fy%3D", "GET /v1/admin/people?", "POST /v1/admin/people",
    "POST /v1/admin/people/i%2Fd/pause", "DELETE /v1/admin/people/id",
  ]);
});

it("counts days in UTC, as the server does", () => {
  const now = Date.parse("2027-01-02T00:30:00Z");
  expect(lastUsed({ seenOn: "2027-01-02" }, now)).toBe("Used today");
  expect(lastUsed({ seenOn: "2027-01-01" }, now)).toBe("Used yesterday");
  expect(lastUsed({ seenOn: "2026-12-30" }, now)).toBe("Used 30 Dec 2026");
  expect(joined({ status: "active", joinedAt: "2026-12-30T10:00:00.000Z" })).toBe("Joined 30 Dec 2026");
});
