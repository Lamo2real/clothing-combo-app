// The outfit engine in its worker.
import { createEngineClient } from "../../engine/worker";

export type Engine = ReturnType<typeof createEngineClient>;

export function startEngine(): Engine {
  const worker = new Worker(new URL("../../engine/worker.ts", import.meta.url), { type: "module" });
  const send = createEngineClient(worker);
  // A worker that fails to load answers nothing, so its error has to end every request.
  const failed = new Promise<never>((_, reject) => worker.addEventListener("error", () => reject(new Error("engine"))));
  failed.catch(() => undefined);
  return ((request) => Promise.race([send(request), failed])) as Engine;
}
