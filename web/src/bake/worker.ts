import { bake, colour, guess } from "./run";

const jobs = { bake, colour, guess };
export type Jobs = typeof jobs;

addEventListener("message", ({ data }: MessageEvent<{ id: number; job: keyof Jobs; args: unknown[] }>) => {
  (jobs[data.job] as (...args: unknown[]) => Promise<unknown>)(...data.args).then(
    (result) => postMessage({ id: data.id, result }),
    (error: unknown) => postMessage({ id: data.id, error: error instanceof Error ? error.message : "bake failed" }),
  );
});
