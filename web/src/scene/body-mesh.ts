// The display mannequin that is seen: a human mesh, fitted to the body grid and packed into
// body-mesh.bin by scripts/build-mannequin.mjs (which also defines the format).
//
// Source: "male_generic" proxy mesh of the MakeHuman system assets, makehumancommunity.org, CC0 1.0,
// (C) 2020 Data Collection AB, Joel Palmius, Jonas Hauquier. Changed: brow, eyes and lips redrawn as a
// shop mannequin's, posed, fitted, head subdivided, and reduced.
//
// It comes with the scene chunk. Without it, body.ts builds its own figure in code.
import { BufferAttribute, BufferGeometry } from "three";
import { NONE, SEGS, segCoords, wearMannequin, type Mannequin } from "./body";
import type { Tier } from "./tier";

/** Positions are stored in quarters of a millimetre. */
const UNITS = 4000;
/**
 * How long the first outfit may wait for the file before the code-built body is worn. The clock also runs
 * while the page is busy starting up, so it is generous; after the first visit the file is in the cache.
 */
const PATIENCE_MS = 4000;

/** Reads the unpacked file. The "low" tier takes the coarser triangle list. */
export function decodeMannequin(buffer: ArrayBuffer, tier: Tier): Mannequin {
  const bytes = new Uint8Array(buffer);
  const header = new DataView(buffer);
  if (bytes.length < 16 || String.fromCharCode(...bytes.subarray(0, 4)) !== "MQB1") throw new Error("not a mannequin file");
  const count = header.getUint32(4, true), high = header.getUint32(8, true), low = header.getUint32(12, true);
  if (bytes.length !== 16 + count * 11 + high * 6 || !count || count > 0xffff) throw new Error("the mannequin file is cut short");

  let at = 16;
  /** Sixteen-bit numbers stored as all their low bytes, then all their high bytes. */
  const planes = (n: number) => {
    const out = new Uint16Array(n);
    for (let i = 0; i < n; i++) out[i] = bytes[at + i]! | (bytes[at + n + i]! << 8);
    at += n * 2;
    return out;
  };
  const signed = (v: number) => (v >>> 1) ^ -(v & 1);

  const position = new Float32Array(count * 3);
  for (let axis = 0; axis < 3; axis++) {
    const deltas = planes(count);
    for (let i = 0, value = 0; i < count; i++) {
      value += signed(deltas[i]!);
      position[i * 3 + axis] = value / UNITS;
    }
  }

  const normal = new Float32Array(count * 3);
  const octahedral = new Int8Array(buffer, at, count * 2);
  for (let i = 0; i < count; i++) {
    let x = octahedral[i]! / 127, y = octahedral[count + i]! / 127;
    const z = 1 - Math.abs(x) - Math.abs(y);
    if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x >= 0 ? 1 : -1), (1 - Math.abs(x)) * (y >= 0 ? 1 : -1)];
    const l = Math.hypot(x, y, z);
    normal.set([x / l, y / l, z / l], i * 3);
  }
  at += count * 2;

  const seg = new Int8Array(buffer.slice(at, at + count));
  at += count;
  const onto = planes(count);
  const codes = planes(high * 3);
  const fine = new Uint16Array(high * 3);
  for (let i = 0, next = 0; i < codes.length; i++) {
    const index = (next - codes[i]!) & 0xffff;
    if (index >= count) throw new Error("the mannequin file is damaged");
    if (index === next) next++;
    fine[i] = index;
  }

  let index = fine;
  if (tier === "low") {
    const coarse: number[] = [];
    for (let t = 0; t < fine.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => {
        const i = fine[t + k]!;
        return i + signed(onto[i]!);
      }) as [number, number, number];
      if (a !== b && b !== c && c !== a) coarse.push(a, b, c);
    }
    if (coarse.length !== low * 3) throw new Error("the mannequin file is damaged");
    index = Uint16Array.from(coarse);
  }

  const m = new Float32Array(count), th = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const code = seg[i]!;
    if (code === NONE) continue;
    const name = SEGS[code];
    if (name) {
      const c = segCoords(name, [position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!]);
      m[i] = c.m;
      th[i] = c.th;
    } else m[i] = position[i * 3 + 1]!;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("normal", new BufferAttribute(normal, 3));
  geometry.setIndex(new BufferAttribute(index, 1));
  return { geometry, seg, m, th };
}

/** The file's bytes, unpacked. A server that already unpacked it on the way is taken at its word. */
async function unpack(packed: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(packed, 0, Math.min(2, packed.byteLength));
  if (head[0] !== 0x1f || head[1] !== 0x8b) return packed;
  return new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

/**
 * Fetches the figure and puts it in the code-built one's place. Never rejects: false means the code-built
 * body stays, because the file did not come in time, was damaged, or a body was already in use.
 */
export async function loadBodyMesh(url: string, tier: Tier, get: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await get(url, { signal: AbortSignal.timeout(PATIENCE_MS) });
    if (!response.ok) throw new Error(`answered ${response.status}`);
    return wearMannequin(decodeMannequin(await unpack(await response.arrayBuffer()), tier));
  } catch (error) {
    console.warn("The mannequin's mesh could not be read; wearing the built one.", error);
    return false;
  }
}
