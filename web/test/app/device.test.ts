import { describe, expect, it } from "vitest";
import { detectOs, iosWay, isInstalled, parseManifest, planFor } from "../../src/app/device";

const UA = {
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1",
  crios: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1",
  android: "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36",
};
const manifest = parseManifest({ files: { mac: { path: "/downloads/Wardrobe.dmg", size: 9 }, windows: { path: "/downloads/Wardrobe-Setup.exe" } } });

describe("which device", () => {
  it("tells the systems apart, an iPad that says Mac included", () => {
    expect(detectOs({ userAgent: UA.mac })).toBe("mac");
    expect(detectOs({ userAgent: UA.mac, maxTouchPoints: 5 })).toBe("ios");
    expect(detectOs({ userAgent: UA.windows })).toBe("windows");
    expect(detectOs({ userAgent: UA.iphone })).toBe("ios");
    expect(detectOs({ userAgent: UA.android })).toBe("android");
    expect(detectOs({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)" })).toBe("other");
  });
  it("knows where the iPhone steps start", () => {
    expect(iosWay(UA.iphone)).toBe("safari");
    expect(iosWay(UA.crios)).toBe("chrome");
    expect(iosWay(`${UA.iphone} Instagram 300`)).toBe("elsewhere");
  });
});

describe("installed", () => {
  const none = { matches: () => false, userAgent: UA.mac };
  it("is true in a standalone window, the desktop app, or once remembered", () => {
    expect(isInstalled(none)).toBe(false);
    expect(isInstalled({ ...none, matches: (q) => q === "(display-mode: standalone)" })).toBe(true);
    expect(isInstalled({ ...none, iosStandalone: true })).toBe(true);
    expect(isInstalled({ ...none, desktopFlag: true })).toBe(true);
    expect(isInstalled({ ...none, userAgent: `${UA.mac} WardrobeDesktop/1.2.0` })).toBe(true);
    expect(isInstalled({ ...none, installedFlag: "1" })).toBe(true);
  });
});

describe("what is offered", () => {
  it("never links outside /downloads/", () => {
    for (const path of ["https://evil.test/x.dmg", "//evil.test/x.dmg", "/downloads/../x", "/downloads/..", "/x.dmg", 7]) {
      expect(parseManifest({ files: { mac: { path } } }).files).toEqual({});
    }
    expect(parseManifest(null).files).toEqual({});
  });
  it("gives each computer its own file", () => {
    expect(planFor("mac", manifest, true, UA.mac)).toMatchObject({ kind: "download", file: { path: "/downloads/Wardrobe.dmg" } });
    expect(planFor("windows", manifest, false, UA.windows)).toMatchObject({ kind: "download", file: { path: "/downloads/Wardrobe-Setup.exe" } });
  });
  it("shows no dead link: the browser's own install, or nothing", () => {
    expect(planFor("mac", null, true, UA.mac)).toEqual({ kind: "prompt" });
    expect(planFor("mac", parseManifest({}), false, UA.mac)).toBeNull();
    expect(planFor("other", manifest, false, "")).toBeNull();
  });
  it("gives phones the Home Screen", () => {
    expect(planFor("ios", manifest, false, UA.iphone)).toEqual({ kind: "ios-steps", way: "safari" });
    expect(planFor("android", manifest, false, UA.android)).toEqual({ kind: "android-steps", samsung: false });
    expect(planFor("android", manifest, true, UA.android)).toEqual({ kind: "prompt" });
  });
});
