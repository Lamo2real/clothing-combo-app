// The app's drafts, kept through the store, and retakes, which put new photos on the item that is there.
import { useSyncExternalStore } from "react";
import { memoryDb } from "../../data/db";
import { store, type NewPhotos } from "../../data/store";
import { toast } from "../../ui/toast";
import { createDrafts, type DraftDeps, type Drafts, type DraftState } from "./drafts";
import { readPhoto } from "./files";

// Asked for at each use, so loading this module does not touch the store.
const db: DraftDeps["db"] = {
  get: (kv, key) => store.drafts.get(kv as "kv", key),
  put: (kv, key, value) => store.drafts.put(kv as "kv", key, value),
  del: (kv, key) => store.drafts.del(kv as "kv", key),
};
export const drafts = createDrafts({ db, read: readPhoto, handOver: (photos) => store.addPhotos(photos) });

export function useDrafts<T>(select: (state: DraftState) => T, source: Drafts = drafts): T {
  const read = () => select(source.getState());
  return useSyncExternalStore(source.subscribe, read, read);
}

export async function replaceItem(id: string, photos: NewPhotos): Promise<void> {
  try {
    await store.replacePhotos(id, photos);
    toast("New photos are uploading. The item keeps its favourite mark and history.");
  } catch (e) {
    toast("The new photos could not be saved. The old ones are kept.");
    throw e;
  }
}

/** For one retake: nothing is stored until both sides are taken. */
export function retakeDrafts(item: string, done: () => void): Drafts {
  return createDrafts({
    db: memoryDb(),
    read: readPhoto,
    keep: 0,
    handOver: async ([photos]) => {
      await replaceItem(item, photos!);
      done();
    },
  });
}

let signedIn = false;
function follow(): void {
  const { session } = store.getState();
  if (signedIn && session === "signedOut") drafts.drop();
  if (!signedIn && session === "signedIn") {
    // Items finished on the camera just before the app was closed are sent now, whichever screen is open.
    void drafts.load().then(() => drafts.sendHeld());
  }
  signedIn = session === "signedIn";
}
store.subscribe(follow);
follow();
