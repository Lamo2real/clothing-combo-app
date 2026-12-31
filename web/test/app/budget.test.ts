// @vitest-environment node
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "vite";
import { describe, expect, it, vi } from "vitest";

describe("first download", () => {
  it("is under 90 kB of JavaScript, gzipped, without the mock, three.js or Amplify", async () => {
    // Vite takes NODE_ENV from the test run, which would bundle React's development build.
    vi.stubEnv("NODE_ENV", "production");
    const result = await build({ root: join(import.meta.dirname, "../.."), mode: "production", logLevel: "silent", build: { write: false } });
    vi.unstubAllEnvs();
    const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => ("output" in r ? r.output : []));
    const chunks = outputs.filter((o) => o.type === "chunk");
    const byName = new Map(chunks.map((c) => [c.fileName, c]));
    // The entry and everything it imports without import().
    const first = new Set(chunks.filter((c) => c.isEntry && c.name === "index").map((c) => c.fileName));
    for (const name of first) for (const dep of byName.get(name)!.imports) first.add(dep);
    expect(first.size).toBeGreaterThan(0);
    const code = [...first].map((name) => byName.get(name)!.code).join("");
    expect(gzipSync(code).length).toBeLessThan(90_000);
    expect(code).not.toContain("Cream knit polo");
    expect(code).not.toContain("InitiateAuth");
    expect(code).not.toContain("WebGLRenderer");
  }, 30_000);
});
