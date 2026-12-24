import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { App } from "./App";
import { hydrateFromPage } from "./hydrateFromPage";
import { restoreCache, saveCacheOnChange } from "./persistCache";
import { store } from "./store";

hydrateFromPage(store);
restoreCache(store);
saveCacheOnChange(store);

if ("serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/sw.js");
}

createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <App />
  </Provider>,
);
