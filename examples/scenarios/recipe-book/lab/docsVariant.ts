import { api } from "../src/api";
import type { AppStore } from "../src/store";

export { restoreCache, saveCacheOnChange } from "./docsRecipe";

/** What the docs say to do on logout */
export const clearCache = (store: AppStore) =>
  store.dispatch(api.util.resetApiState());
