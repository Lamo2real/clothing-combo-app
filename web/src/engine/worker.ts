// Runs the engine in a Web Worker with typed messages:
//   const engine = createEngineClient(new Worker(new URL("./engine/worker.ts", import.meta.url), { type: "module" }));
//   await engine({ type: "open", wardrobe, ctx });
//   const outfit = await engine({ type: "first" });
import type { Garment, Outfit, OutfitContext, OutfitGap, Piece } from "../shared/types";
import { createOutfitSession, evaluate, type OutfitSession } from "./index";

export type EngineRequest =
  | { type: "open"; wardrobe: Garment[]; ctx: OutfitContext }
  | { type: "first" | "next" | "back" | "current" | "gap" }
  | { type: "peek"; n: number }
  | { type: "evaluate"; pieces: Piece[]; ctx: Pick<OutfitContext, "occasion" | "weather"> };

export interface EngineResults {
  open: null;
  first: Outfit | null;
  next: Outfit | null;
  back: Outfit | null;
  current: Outfit | null;
  gap: OutfitGap | null;
  peek: Outfit[];
  evaluate: ReturnType<typeof evaluate>;
}

export type WorkerRequest = EngineRequest & { id: number };
export type WorkerResponse =
  | { id: number; ok: true; result: EngineResults[keyof EngineResults] }
  | { id: number; ok: false; error: string };

/** The worker side without the worker: one session per handler. */
export function createHandler(): (request: WorkerRequest) => WorkerResponse {
  let session: OutfitSession | undefined;
  const run = (request: WorkerRequest): EngineResults[keyof EngineResults] => {
    if (request.type === "evaluate") return evaluate(request.pieces, request.ctx);
    if (request.type === "open") {
      session = createOutfitSession(request.wardrobe, request.ctx);
      return null;
    }
    if (!session) throw new Error("No outfit session is open");
    return request.type === "peek" ? session.peek(request.n) : session[request.type]();
  };
  return (request) => {
    try {
      return { id: request.id, ok: true, result: run(request) };
    } catch (error) {
      return { id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

interface Port {
  postMessage(message: WorkerRequest): void;
  addEventListener(type: "message", listener: (event: { data: WorkerResponse }) => void): void;
}

/** The page side: send a request, get a promise of the matching result. */
export function createEngineClient(port: Port) {
  let lastId = 0;
  const waiting = new Map<number, (response: WorkerResponse) => void>();
  port.addEventListener("message", ({ data }) => {
    waiting.get(data.id)?.(data);
    waiting.delete(data.id);
  });
  return <R extends EngineRequest>(request: R) =>
    new Promise<EngineResults[R["type"]]>((resolve, reject) => {
      const id = ++lastId;
      waiting.set(id, (response) => {
        if (response.ok) resolve(response.result as EngineResults[R["type"]]);
        else reject(new Error(response.error));
      });
      port.postMessage({ ...request, id });
    });
}

// Listen only when actually running inside a dedicated worker.
if (typeof DedicatedWorkerGlobalScope !== "undefined" && globalThis instanceof DedicatedWorkerGlobalScope) {
  const scope = globalThis as unknown as DedicatedWorkerGlobalScope;
  const handle = createHandler();
  scope.addEventListener("message", (event: MessageEvent<WorkerRequest>) => scope.postMessage(handle(event.data)));
}
