import { useSyncExternalStore } from "react";

const subscribeTo =
  (...events: string[]) =>
  (listener: () => void) => {
    events.forEach((event) => window.addEventListener(event, listener));
    return () =>
      events.forEach((event) => window.removeEventListener(event, listener));
  };

const subscribeToPath = subscribeTo("popstate");
const subscribeToConnection = subscribeTo("online", "offline");

export const usePath = () =>
  useSyncExternalStore(subscribeToPath, () => location.pathname);

export const useIsOnline = () =>
  useSyncExternalStore(subscribeToConnection, () => navigator.onLine);

export function navigate(path: string) {
  history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
