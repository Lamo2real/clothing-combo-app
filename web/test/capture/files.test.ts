import { afterEach, describe, expect, it, vi } from "vitest";
import { exifTime, isHeic, MAX_FILE_BYTES, readPhoto } from "../../src/screens/capture/files";

/** The smallest JPEG start with a capture time in it, little-endian. */
function jpeg(taken: string, sub = "25"): ArrayBuffer {
  const tiff = new Uint8Array(8 + 18 + 30 + 20);
  const v = new DataView(tiff.buffer);
  v.setUint16(0, 0x4949);
  v.setUint16(2, 42, true);
  v.setUint32(4, 8, true);
  const entry = (at: number, tag: number, type: number, count: number, value: number) => {
    v.setUint16(at, tag, true);
    v.setUint16(at + 2, type, true);
    v.setUint32(at + 4, count, true);
    v.setUint32(at + 8, value, true);
  };
  v.setUint16(8, 1, true);
  entry(10, 0x8769, 4, 1, 26);
  v.setUint16(26, 2, true);
  entry(28, 0x9003, 2, 20, 56);
  entry(40, 0x9291, 2, 3, 0);
  tiff.set([...sub].map((c) => c.charCodeAt(0)), 48);
  tiff.set([...taken].map((c) => c.charCodeAt(0)), 56);
  const head = [0xff, 0xd8, 0xff, 0xe1, 0, tiff.length + 8, 0x45, 0x78, 0x69, 0x66, 0, 0];
  return new Uint8Array([...head, ...tiff]).buffer;
}

describe("capture time", () => {
  it("is read from a JPEG, with fractions of a second", () => {
    expect(exifTime(jpeg("2026:05:04 10:20:30"))).toBe(Date.UTC(2026, 4, 4, 10, 20, 30, 250));
  });

  it("is absent for anything else, without failing", () => {
    expect(exifTime(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer)).toBeUndefined();
    expect(exifTime(new ArrayBuffer(0))).toBeUndefined();
    expect(exifTime(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 4, 0, 0]).buffer)).toBeUndefined();
    expect(exifTime(jpeg("2026:05:04 10:20:30").slice(0, 40))).toBeUndefined();
  });
});

describe("reading a chosen file", () => {
  afterEach(() => vi.unstubAllGlobals());
  const broken = () => vi.stubGlobal("createImageBitmap", vi.fn(() => Promise.reject(new Error("no"))));

  it("says what is wrong in plain words", async () => {
    broken();
    expect(await readPhoto(new Blob(["x"]), "a.jpg", 0)).toEqual({ problem: "This file could not be read. Choose a JPEG or PNG photo." });
    expect(await readPhoto(new Blob(["x"]), "a.HEIC", 0)).toEqual({
      problem: "This browser cannot open HEIC photos. Save it as JPEG, or add it from your iPhone.",
    });
    expect(isHeic("x", "image/heif")).toBe(true);
  });

  it("refuses a huge file without decoding it", async () => {
    broken();
    const huge = { size: MAX_FILE_BYTES + 1 } as Blob;
    expect(await readPhoto(huge, "a.jpg", 0)).toEqual({ problem: "This photo is larger than 40 MB. Export a smaller copy." });
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it("refuses a picture too small to use", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({ width: 20, height: 900, close: () => {} }));
    expect(await readPhoto(new Blob(["x"]), "a.jpg", 0)).toEqual({ problem: "This photo is too small." });
  });
});
