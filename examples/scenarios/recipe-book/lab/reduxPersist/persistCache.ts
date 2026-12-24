import { persistStore } from "redux-persist";
import { api } from "../../src/api";
import { store } from "./store";

export const persistor = persistStore(store);

export const restoreCache = () => {};

export const clearCache = () => {
  store.dispatch(api.util.resetApiState());
  void persistor.purge();
};
