import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

const root = import.meta.dirname;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

/** Writes sw.js with the list of this build's files, so a new deploy installs a new worker. */
function serviceWorker(): Plugin {
  return {
    name: "wardrobe-service-worker",
    apply: "build",
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).map((f) => `/${f}`);
      const sources = files(join(root, "public")).filter((f) => !f.endsWith("config.json"));
      const copied = sources.map((f) => `/${relative(join(root, "public"), f).split("\\").join("/")}`);
      const precache = [...new Set(["/index.html", ...built, ...copied])].sort();
      // Built files carry a hash in their name; the others are read, so any change makes a new shell.
      const hash = createHash("sha256").update(precache.join());
      for (const file of [join(root, "index.html"), ...sources]) hash.update(readFileSync(file));
      const version = hash.digest("hex").slice(0, 12);
      const source = readFileSync(join(root, "sw/sw.js"), "utf8")
        .replace("__VERSION__;", `${JSON.stringify(version)};`)
        .replace("__PRECACHE__;", `${JSON.stringify(precache)};`);
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  build: { target: "es2023", sourcemap: false },
  test: { include: ["test/**/*.test.ts", "test/**/*.test.tsx"] },
});
