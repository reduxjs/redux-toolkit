import {
  test as base,
  expect,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

type SavedEntry = {
  endpointName: string;
  originalArgs?: unknown;
  status: string;
  data?: unknown;
  startedTimeStamp?: number;
  fulfilledTimeStamp?: number;
};
type Saved = { version: number; reducerPath: string; queries: SavedEntry[] };

declare global {
  interface Window {
    /** Every distinct text the app has shown since the page loaded */
    seen: string[];
  }
}

export const STORAGE_KEY =
  process.env.APP_DIST === "dist-redux-persist"
    ? "persist:api"
    : "recipe-book-cache-v2";

export class Server {
  readonly request: APIRequestContext;
  constructor(request: APIRequestContext) {
    this.request = request;
  }
  async settings(settings: object) {
    await this.request.post("/test/settings", { data: settings });
  }
  async changeRecipe(change: object) {
    await this.request.post("/test/recipe", { data: change });
  }
  async calls() {
    const response = await this.request.get("/test/log");
    const log: { method: string; path: string }[] = await response.json();
    return log.map(
      ({ method, path }) => `${method} ${path.replace("/api/", "")}`,
    );
  }
}

export function watch(page: Page, problems: string[]) {
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  page.on("console", (message) => {
    const isFailedRequest = message
      .text()
      .startsWith("Failed to load resource");
    if (["error", "warning"].includes(message.type()) && !isFailedRequest) {
      problems.push(`${message.type()}: ${message.text()}`);
    }
  });
  return page.addInitScript(() => {
    window.seen = [];
    new MutationObserver(() => {
      const text = document.getElementById("root")?.innerText ?? "";
      if (window.seen.at(-1) !== text) window.seen.push(text);
    }).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  });
}

export const test = base.extend<{ server: Server; problems: string[] }>({
  server: [
    async ({ request, context }, use) => {
      await request.post("/test/reset");
      await context.addCookies([
        { name: "user", value: "1", url: "http://localhost:4360" },
      ]);
      await use(new Server(request));
    },
    { auto: true },
  ],
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      await watch(page, problems);
      await use(problems);
      expect(problems, "console errors, warnings and uncaught errors").toEqual(
        [],
      );
    },
    { auto: true },
  ],
});

export const seen = async (page: Page) =>
  (await page.evaluate(() => window.seen)).join("\n---\n");

/** redux-persist saves each part of the slice as a JSON string in a JSON object */
const isReduxPersist = process.env.APP_DIST === "dist-redux-persist";

function fromText(text: string): Saved | null {
  const value = JSON.parse(text);
  if (!isReduxPersist || !value) return value;
  const queries: Record<string, SavedEntry> = JSON.parse(value.queries);
  return {
    version: 1,
    reducerPath: "api",
    queries: Object.values(queries).filter((entry) => entry.data !== undefined),
  };
}

/** `previous` supplies the parts of the slice that `Saved` leaves out */
function toText(saved: Saved, previous: string) {
  if (!isReduxPersist) return JSON.stringify(saved);
  const queries = saved.queries.map((entry) => [
    `${entry.endpointName}(${JSON.stringify(entry.originalArgs)})`,
    { requestId: "saved", ...entry },
  ]);
  return JSON.stringify({
    ...JSON.parse(previous),
    queries: JSON.stringify(Object.fromEntries(queries)),
  });
}

const readText = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key) ?? "null", STORAGE_KEY);

export const readSaved = async (page: Page) => fromText(await readText(page));

/** For example `getRecipe(3)` */
export async function savedNames(page: Page) {
  const saved = await readSaved(page);
  return (saved?.queries ?? [])
    .map(
      ({ endpointName, originalArgs }) =>
        `${endpointName}(${originalArgs ?? ""})`,
    )
    .sort();
}

export async function savedTitle(page: Page, id: number) {
  const saved = await readSaved(page);
  const entry = saved?.queries.find(
    (query) => query.endpointName === "getRecipe" && query.originalArgs === id,
  );
  return (entry?.data as { title: string } | undefined)?.title;
}

/** Leaves the app, changes the saved data, and stays outside the app. */
export async function changeSaved(
  page: Page,
  change: (saved: Saved) => unknown,
) {
  await page.goto("/test/log");
  const previous = await readText(page);
  const saved = fromText(previous);
  if (!saved) throw new Error("Nothing is saved");
  const value = change(saved);
  await page.evaluate(
    ([key, text]) => localStorage.setItem(key, text),
    [STORAGE_KEY, typeof value === "string" ? value : toText(saved, previous)],
  );
}

/** Makes the saved data look as if it was loaded earlier. */
export const ageSaved = (page: Page, seconds: number) =>
  changeSaved(page, (saved) => {
    for (const entry of saved.queries) {
      if (entry.startedTimeStamp) entry.startedTimeStamp -= seconds * 1000;
      if (entry.fulfilledTimeStamp) entry.fulfilledTimeStamp -= seconds * 1000;
    }
  });

export const offlineReady = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller !== null);

export const waitForSave = (page: Page) => page.waitForTimeout(1300);

export { expect };
