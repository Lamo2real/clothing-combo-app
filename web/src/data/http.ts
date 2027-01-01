// The HTTP API of docs/CONTRACTS.md section 4. Same origin, so there is no base address and no CORS.
import type {
  ApiError, BakeUpload, BatchResult, ExportJob, GarmentPatch, Me, NewGarment, OutfitMarks, PeoplePage, Person, PersonAction,
  PhotoSide, PresignedPost,
  Settings, StyleId, SyncPage, WearPage, WeatherNow,
} from "../shared/api";
import type { Garment, Outfit, WearEvent } from "../shared/types";
import type { Landmarks } from "../shared/scene";

export type Opinion = "liked" | "disliked";
/** PUT /v1/outfits/marks/{key}. Liked and disliked exclude each other; saved is separate. */
export interface MarkChange { opinion?: Opinion | null; saved?: boolean; outfit?: Outfit }
export interface MePatch { style?: StyleId; onboarded?: boolean; settings?: Settings; consent?: string }
export interface Baked { bakeId: string; landmarks: { front?: Landmarks; back?: Landmarks }; hex: string }

/** status 0: the request never got an answer. */
export class Failure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** The current garment, sent with a 409. */
    readonly garment?: Garment,
  ) {
    super(message);
    this.name = "Failure";
  }
}

/** Worth trying again later: no answer, a busy or broken server, or a sign-in that has to be renewed. */
export function isTransient(e: unknown): boolean {
  return !(e instanceof Failure) || e.status === 0 || e.status === 401 || e.status === 408 || e.status === 429 || e.status >= 500;
}

export interface Api {
  me(): Promise<Me>;
  patchMe(body: MePatch): Promise<Me>;
  startMedia(): Promise<void>;
  stopMedia(): Promise<void>;
  register(garments: NewGarment[]): Promise<BatchResult>;
  signUploads(id: string, sides: NewGarment["sides"]): Promise<{ uploads: { side: PhotoSide; post: PresignedPost }[] }>;
  postFile(post: PresignedPost, file: Blob): Promise<void>;
  /** Stop waiting for photos that have not arrived; the item goes back to the previous ones. */
  dropUploads(id: string): Promise<Garment>;
  garments(cursor?: string): Promise<SyncPage>;
  patchGarment(id: string, patch: GarmentPatch): Promise<Garment>;
  bake(id: string): Promise<BakeUpload>;
  baked(id: string, body: Baked): Promise<Garment>;
  retry(id: string): Promise<Garment>;
  remove(id: string): Promise<void>;
  marks(): Promise<OutfitMarks>;
  putMark(key: string, change: MarkChange): Promise<void>;
  wear(from: string): Promise<WearPage>;
  putWear(day: string, pieceIds: string[]): Promise<WearEvent>;
  deleteWear(day: string): Promise<void>;
  weather(lat: number, lon: number): Promise<WeatherNow>;
  startExport(): Promise<ExportJob>;
  exportJob(id: string): Promise<ExportJob>;
  deleteAccount(): Promise<void>;
  people(email: string, cursor?: string): Promise<PeoplePage>;
  invite(email: string): Promise<Person>;
  actOn(person: string, action: PersonAction): Promise<Person>;
  deletePerson(person: string): Promise<void>;
}

const OFFLINE = "No connection. Try again when you are online.";

export function httpApi(
  token: (fresh?: boolean) => Promise<string | null>,
  signedOut: () => void,
  fetcher: typeof fetch = (...a) => fetch(...a),
): Api {
  async function send(method: string, path: string, body: unknown, fresh: boolean): Promise<Response> {
    let bearer: string | null;
    try {
      bearer = await token(fresh);
    } catch {
      throw new Failure(0, "offline", OFFLINE);
    }
    if (!bearer) {
      signedOut();
      throw new Failure(401, "signed_out", "Sign in again.");
    }
    const headers: Record<string, string> = { authorization: `Bearer ${bearer}` };
    if (body !== undefined) headers["content-type"] = "application/json";
    try {
      return await fetcher(`/v1${path}`, {
        method,
        headers,
        cache: "no-store",
        credentials: "same-origin",
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Failure(0, "offline", OFFLINE);
    }
  }

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res = await send(method, path, body, false);
    // The token may have expired between the check and the request: renew it once.
    if (res.status === 401) res = await send(method, path, body, true);
    if (res.status === 204) return undefined as T;
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      if (res.status === 401) signedOut();
      const { error, garment } = (data ?? {}) as Partial<ApiError>;
      throw new Failure(res.status, error?.code ?? "internal", error?.message ?? "Something went wrong. Try again.", garment);
    }
    if (data === null) throw new Failure(502, "internal", "Something went wrong. Try again.");
    return data as T;
  }

  const id = encodeURIComponent;
  return {
    me: () => call("GET", "/me"),
    patchMe: (body) => call("PATCH", "/me", body),
    startMedia: () => call("POST", "/session/media"),
    stopMedia: () => call("DELETE", "/session/media"),
    register: (garments) => call("POST", "/garments/batch", { garments }),
    signUploads: (garment, sides) => call("POST", `/garments/${id(garment)}/uploads`, { sides }),
    async postFile(post, file) {
      const form = new FormData();
      for (const [k, v] of Object.entries(post.fields)) form.append(k, v);
      // S3 ignores every field after the file.
      form.append("file", file);
      let res: Response;
      try {
        res = await fetcher(post.url, { method: "POST", body: form });
      } catch {
        throw new Failure(0, "offline", OFFLINE);
      }
      if (!res.ok) throw new Failure(res.status, res.status === 403 ? "expired" : "upload", "The photo could not be uploaded.");
    },
    dropUploads: (garment) => call("DELETE", `/garments/${id(garment)}/uploads`),
    garments: (cursor) => call("GET", cursor ? `/garments?cursor=${id(cursor)}` : "/garments"),
    patchGarment: (garment, patch) => call("PATCH", `/garments/${id(garment)}`, patch),
    bake: (garment) => call("POST", `/garments/${id(garment)}/bake`),
    baked: (garment, body) => call("POST", `/garments/${id(garment)}/baked`, body),
    retry: (garment) => call("POST", `/garments/${id(garment)}/retry`),
    remove: (garment) => call("DELETE", `/garments/${id(garment)}`),
    marks: () => call("GET", "/outfits/marks"),
    // The outfit goes only with a save: it is what gets listed under saved outfits.
    putMark: (key, { opinion, saved, outfit }) =>
      call("PUT", `/outfits/marks/${id(key)}`, { opinion, saved, outfit: saved ? outfit : undefined }),
    wear: (from) => call("GET", `/wear?from=${id(from)}`),
    putWear: (day, pieceIds) => call("PUT", `/wear/${id(day)}`, { pieceIds }),
    deleteWear: (day) => call("DELETE", `/wear/${id(day)}`),
    weather: (lat, lon) => call("GET", `/weather?lat=${lat.toFixed(1)}&lon=${lon.toFixed(1)}`),
    startExport: () => call("POST", "/export"),
    exportJob: (job) => call("GET", `/export/${id(job)}`),
    deleteAccount: () => call("DELETE", "/account"),
    people: (email, cursor) =>
      call("GET", `/admin/people?${new URLSearchParams({ ...(email && { email }), ...(cursor && { cursor }) }).toString()}`),
    invite: (email) => call("POST", "/admin/people", { email }),
    actOn: (person, action) => call("POST", `/admin/people/${id(person)}/${action}`),
    deletePerson: (person) => call("DELETE", `/admin/people/${id(person)}`),
  };
}
