import type { DehydratedStateFromApi } from "@reduxjs/toolkit/query";
import { api } from "./api";
import type { AppStore } from "./store";

type Payload = DehydratedStateFromApi<typeof api>;
type SavedEntry = Extract<Payload["queries"][number], { status: "fulfilled" }>;

// Change this when the shape of any cached data changes
export const STORAGE_KEY = "recipe-book-cache-v2";
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const nameOf = (entry: SavedEntry) =>
  entry.endpointName + JSON.stringify(entry.originalArgs);

const timeOf = (entry: SavedEntry) => entry.fulfilledTimeStamp ?? 0;

const toPayload = (queries: SavedEntry[]): Payload => ({
  version: 1,
  reducerPath: api.reducerPath,
  queries,
});

function readSaved(): SavedEntry[] {
  try {
    const saved: Payload = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "");
    if (saved.version !== 1 || saved.reducerPath !== api.reducerPath) return [];
    return saved.queries.filter(
      (entry): entry is SavedEntry =>
        entry?.status === "fulfilled" &&
        Math.abs(Date.now() - timeOf(entry)) < MAX_AGE_MS,
    );
  } catch {
    return [];
  }
}

/**
 * Adds the cache to what is already saved. The cache alone is not enough: it
 * leaves out queries that are refetching or whose refetch failed, endpoints
 * that are not loaded yet, and everything only another tab has read.
 */
function saveCache(store: AppStore) {
  const { queries } = store.dispatch(api.util.dehydrate());
  const entries = new Map(readSaved().map((entry) => [nameOf(entry), entry]));
  for (const entry of queries) {
    if (entry.status !== "fulfilled") continue;
    const saved = entries.get(nameOf(entry));
    if (!saved || timeOf(saved) <= timeOf(entry)) {
      entries.set(nameOf(entry), entry);
    }
  }
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(toPayload([...entries.values()])),
    );
  } catch {
    // Storage is full or not available
  }
}

function belongsToSomeoneElse(store: AppStore) {
  const { data: profile } = api.endpoints.getProfile.select()(store.getState());
  const saved = readSaved().find(
    (entry) => entry.endpointName === "getProfile",
  );
  const savedId = (saved?.data as { id: number } | null | undefined)?.id;
  return profile !== undefined && profile?.id !== savedId;
}

/**
 * Call it before rendering, after hydrating the data in the page, and again
 * after loading a file that injects endpoints.
 */
export function restoreCache(store: AppStore) {
  if (belongsToSomeoneElse(store)) localStorage.removeItem(STORAGE_KEY);
  store.dispatch(
    api.util.hydrate(toPayload(readSaved()), { retainFor: Infinity }),
  );
}

export function clearCache(store: AppStore) {
  localStorage.removeItem(STORAGE_KEY);
  store.dispatch(api.util.resetApiState());
}

export function saveCacheOnChange(store: AppStore) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(timer);
    timer = undefined;
    saveCache(store);
  };
  store.subscribe(() => {
    timer ??= setTimeout(save, 1000);
  });
  window.addEventListener("pagehide", save);

  // Another tab saved, or signed out
  window.addEventListener("storage", ({ key }) => {
    if (key !== STORAGE_KEY && key !== null) return;
    if (belongsToSomeoneElse(store)) {
      store.dispatch(api.util.resetApiState());
      location.reload();
    } else {
      restoreCache(store);
    }
  });
}
