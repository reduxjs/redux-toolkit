declare module "redux-persist/es/storage/createWebStorage" {
  import type { WebStorage } from "redux-persist";
  export default function createWebStorage(
    type: "local" | "session",
  ): WebStorage;
}
declare module "redux-persist/es/integration/react" {
  export { PersistGate } from "redux-persist/integration/react";
}
