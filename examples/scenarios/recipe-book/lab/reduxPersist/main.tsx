import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { PersistGate } from "redux-persist/es/integration/react";
import { App } from "../../src/App";
import { hydrateFromPage } from "../../src/hydrateFromPage";
import { persistor } from "./persistCache";
import { store } from "./store";

void navigator.serviceWorker.register("/sw.js");

createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <PersistGate
      persistor={persistor}
      onBeforeLift={() => hydrateFromPage(store)}
    >
      <App />
    </PersistGate>
  </Provider>,
);
