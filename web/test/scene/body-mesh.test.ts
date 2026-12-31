// The display mannequin's packed mesh: sound, small, inside the body the clothes are cut from, and
// replaced by the code-built body when it cannot be had.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { ARM_LENGTH, bodyGrid, bodyParts, segCoords, SEGS } from "../../src/scene/body";
import { decodeMannequin } from "../../src/scene/body-mesh";

const file = readFileSync(resolve(import.meta.dirname, "../../src/scene/body-mesh.bin"));
const unpacked = () => {
  const b = gunzipSync(file);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const high = decodeMannequin(unpacked(), "high");
const low = decodeMannequin(unpacked(), "low");
const position = high.geometry.getAttribute("position");
const at = (i: number): [number, number, number] => [position.getX(i), position.getY(i), position.getZ(i)];
const triangles = (g: typeof high.geometry) => {
  const index = g.index!.array;
  return Array.from({ length: index.length / 3 }, (_, t) => [index[t * 3]!, index[t * 3 + 1]!, index[t * 3 + 2]!] as const);
};

describe("the mannequin's mesh", () => {
  it("is small, on the file and on the screen", () => {
    expect(file.length).toBeLessThanOrEqual(90_000);
    expect(triangles(high.geometry).length).toBeLessThanOrEqual(14_000);
    expect(triangles(low.geometry).length).toBeLessThanOrEqual(7_000);
  });

  it.each([["high", high], ["low", low]] as const)("is closed and faces outward at the %s level", (_, man) => {
    const edges = new Set<string>();
    let volume = 0;
    for (const [a, b, c] of triangles(man.geometry)) {
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        expect(edges.has(`${p},${q}`)).toBe(false);
        edges.add(`${p},${q}`);
      }
      const [ax, ay, az] = at(a), [bx, by, bz] = at(b), [cx, cy, cz] = at(c);
      volume += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
    }
    for (const edge of edges) expect(edges.has(edge.split(",").reverse().join(","))).toBe(true);
    expect(volume).toBeGreaterThan(0.04);
  });

  it("stands 1.85 m tall with unit normals", () => {
    const ys = Array.from({ length: position.count }, (_, i) => position.getY(i));
    expect(Math.abs(Math.min(...ys))).toBeLessThan(0.008);
    expect(Math.abs(Math.max(...ys) - 1.85)).toBeLessThan(0.008);
    const n = high.geometry.getAttribute("normal");
    for (let i = 0; i < n.count; i++) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4);
  });

  it("stays inside the body wherever clothes are cut close to it", () => {
    const grid = bodyGrid().body;
    let checked = 0;
    const out: string[] = [];
    for (let i = 0; i < position.count; i++) {
      const seg = SEGS[high.seg[i]!];
      if (!seg) continue;
      const { m, th, r } = segCoords(seg, at(i));
      const covered = seg === "torso" ? m > 1.02 && m < 1.4 : seg.startsWith("arm") ? m > 0.12 && m < ARM_LENGTH - 0.03 : m > 0.15 && m < 0.75;
      if (!covered) continue;
      checked++;
      if (r > grid[seg].get(m, th) + 0.001) out.push(`${seg} ${m.toFixed(2)} ${th.toFixed(2)} by ${((r - grid[seg].get(m, th)) * 1000).toFixed(1)} mm`);
    }
    expect(checked).toBeGreaterThan(800);
    expect(out).toEqual([]);
  });

  it("keeps its feet inside the form the shoes are made on", () => {
    const { footL, footR } = bodyParts();
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = at(i);
      if (y < 0.06) expect((x > 0 ? footL : footR).d(x, y, z)).toBeLessThan(0.003);
    }
  });

  it("refuses a damaged file", () => {
    expect(() => decodeMannequin(new ArrayBuffer(8), "high")).toThrow();
    expect(() => decodeMannequin(unpacked().slice(0, 5000), "high")).toThrow();
  });
});

/** A fresh copy of the modules: a body, once in use, stays for the session. */
async function fresh() {
  vi.resetModules();
  return { ...(await import("../../src/scene/body")), ...(await import("../../src/scene/body-mesh")) };
}

const answer = (body: Uint8Array | null, status = 200) => (() => Promise.resolve(new Response(body as BodyInit | null, { status }))) as typeof fetch;

describe("loading the mannequin", () => {
  it("puts the file's figure in the code-built one's place", async () => {
    const { loadBodyMesh, buildMannequin } = await fresh();
    expect(await loadBodyMesh("/body.bin", "high", answer(file))).toBe(true);
    expect(buildMannequin().geometry.getAttribute("position").count).toBe(position.count);
  });

  it.each([
    ["the network fails", (() => Promise.reject(new TypeError("offline"))) as typeof fetch],
    ["the file is missing", answer(null, 404)],
    ["the file is not a mannequin", answer(new TextEncoder().encode("<!doctype html><title>x</title>"))],
  ])("wears the code-built body when %s", async (_, get) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { loadBodyMesh, buildMannequin } = await fresh();
    expect(await loadBodyMesh("/body.bin", "high", get)).toBe(false);
    const built = buildMannequin().geometry;
    expect(built.index!.count / 3).toBeGreaterThan(14_000);
    vi.restoreAllMocks();
  });

  it("does not change a body that is already in use", async () => {
    const { loadBodyMesh, buildMannequin } = await fresh();
    const built = buildMannequin();
    expect(await loadBodyMesh("/body.bin", "high", answer(file))).toBe(false);
    expect(buildMannequin()).toBe(built);
  });
});
