// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { clearDevice } from "../../src/data/env";

describe("clearing the device", () => {
  const fill = () => {
    localStorage.setItem("wardrobe.config", "1");
    localStorage.setItem("CognitoIdentityServiceProvider.x.refreshToken", "1");
    localStorage.setItem("other", "1");
  };

  it("removes cached images, web storage and tokens, and keeps the app itself", async () => {
    const deleted: string[] = [];
    vi.stubGlobal("caches", { keys: async () => ["wardrobe-shell-a", "wardrobe-img", "wardrobe-runtime"], delete: async (k: string) => deleted.push(k) });
    fill();
    await clearDevice();
    expect(deleted).toEqual(["wardrobe-img", "wardrobe-runtime"]);
    expect(Object.keys(localStorage)).toEqual(["other"]);
    vi.unstubAllGlobals();
  });

  it("can keep the tokens of the user who just signed in", async () => {
    localStorage.clear();
    fill();
    await clearDevice(true);
    expect(Object.keys(localStorage).sort()).toEqual(["CognitoIdentityServiceProvider.x.refreshToken", "other"]);
  });
});
