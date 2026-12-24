import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** Rebuilds the same app with another way to save the cache, to compare them. */
function variant(mode: string): Plugin | undefined {
  if (mode !== "docs" && mode !== "redux-persist") return;
  const isReduxPersist = mode === "redux-persist";
  return {
    name: "variant",
    enforce: "pre",
    resolveId(source) {
      if (source === "./persistCache") {
        return file(
          isReduxPersist
            ? "lab/reduxPersist/persistCache.ts"
            : "lab/docsVariant.ts",
        );
      }
      if (isReduxPersist && source === "./store")
        return file("lab/reduxPersist/store.ts");
    },
    transformIndexHtml: {
      order: "pre",
      handler: (html) =>
        isReduxPersist
          ? html.replace("/src/main.tsx", "/lab/reduxPersist/main.tsx")
          : html,
    },
    transform(code, id) {
      if (!id.replaceAll("\\", "/").endsWith("/src/api.ts")) return;
      const defaultLifetime = code.replace("keepUnusedDataFor: Infinity,", "");
      if (!isReduxPersist) return defaultLifetime;
      return defaultLifetime.replace(
        "createApi({",
        `createApi({
          extractRehydrationInfo(action) {
            if (action.type === 'persist/REHYDRATE' && action.key === 'api') {
              return action.payload
            }
          },`,
      );
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [variant(mode), react()],
  build: { outDir: mode === "production" ? "dist" : `dist-${mode}` },
}));
